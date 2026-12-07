import re
from pathlib import Path
import fitz  # PyMuPDF
import numpy as np
from sentence_transformers import SentenceTransformer
from sqlalchemy.orm import Session
from transformers import pipeline
from app.models import OccupationSkill, Skill

BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
EMBEDDINGS_PATH = BACKEND_DIR / "data" / "esco_embeddings.npy"

SKILL_NER_MODEL = "jjzha/jobbert_skill_extraction"
KNOWLEDGE_NER_MODEL = "jjzha/jobbert_knowledge_extraction"
EMBEDDING_MODEL = "all-MiniLM-L6-v2"

# Stricter thresholds so competing frameworks (e.g., TensorFlow vs PyTorch) do not cross-match
EXACT_THRESHOLD = 0.78
ROLE_SCOPED_PARTIAL_THRESHOLD = 0.66
GLOBAL_STRICT_THRESHOLD = 0.76
DEDUP_SIMILARITY_THRESHOLD = 0.72
MAX_EXTRACTED_SKILLS = 22

# Suppress generic/redundant ESCO umbrella labels when a specific tool or custom canonical skill is matched
SUBSUMED_BY_SPECIFIC: dict[str, set[str]] = {
    "relational databases (postgresql)": {
        "database",
        "sql",
        "postgresql",
        "mysql",
        "operate relational database management system",
        "relational database management system",
        "database management systems",
    },
    "postgresql": {
        "database",
        "operate relational database management system",
        "relational database management system",
        "database management systems",
    },
    "mysql": {
        "database",
        "operate relational database management system",
        "relational database management system",
        "database management systems",
    },
    "sql": {
        "database",
        "operate relational database management system",
        "relational database management system",
        "database management systems",
    },
    "pandas & numpy": {
        "pandas",
        "numpy",
        "perform data analysis",
        "data analysis",
    },
    "data visualization & bi": {
        "visual presentation techniques",
        "deliver visual presentation of data",
        "data visualisation software",
        "business intelligence",
        "business analytics",
    },
    "perform data cleansing": {"normalise data"},
    "normalise data": {"perform data cleansing"},
    "visual presentation techniques": {
        "deliver visual presentation of data",
        "data visualisation software",
    },
    "business analytics": {"business intelligence"},
}

BLOCKED_TERMS_PATTERN = re.compile(
    r"\b(illegal|illicit|counterfeit|malware|ransomware|money laundering|drug trafficking|smuggling|hitman|weapon manufacturing)\b",
    re.IGNORECASE,
)

# Filter out overly generic soft-skill / behavioral / non-technical ESCO filler labels
NOISY_LABEL_PATTERN = re.compile(
    r"\b(communication|teamwork|leadership|time management|problem solving|enthusiasm|public space|artificial light|plant trees|set constructions|corporate structure|pose questions|academic english|ict help|implement a management system|think analytically|deliver visual presentation|data science|digital marketing)\b",
    re.IGNORECASE,
)


def validate_safe_text(text: str) -> None:
    """Blocks non-legal or harmful occupation/skill inputs before processing."""
    if not text or not text.strip():
        raise ValueError("Input text cannot be empty.")
    match = BLOCKED_TERMS_PATTERN.search(text)
    if match:
        raise ValueError(
            f"Input blocked by safety policy: restricted term '{match.group(0)}' detected."
        )


def extract_text_from_pdf(pdf_bytes: bytes) -> str:
    """Extracts text in reading order across multi-column PDF resumes using PyMuPDF."""
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    pages_text: list[str] = []
    for page in doc:
        pages_text.append(page.get_text("text", sort=True))
    doc.close()
    full_text = "\n".join(pages_text).strip()
    validate_safe_text(full_text)
    return full_text


class NLPEngine:
    def __init__(self) -> None:
        self._loaded = False
        self.embeddings: np.ndarray | None = None
        self.idx_to_skill: dict[int, dict] = {}
        self.uri_to_idx: dict[str, int] = {}
        self.embedder: SentenceTransformer | None = None
        self.skill_ner = None
        self.knowledge_ner = None

    def load(self, db: Session) -> None:
        if self._loaded:
            return

        if not EMBEDDINGS_PATH.exists():
            raise FileNotFoundError(
                f"Missing {EMBEDDINGS_PATH}. Run scripts/ingest_esco.py first."
            )

        self.embeddings = np.load(EMBEDDINGS_PATH).astype(np.float32)

        skills = db.query(
            Skill.uri, Skill.preferred_label, Skill.skill_type, Skill.embedding_idx
        ).all()
        self.idx_to_skill = {
            row.embedding_idx: {
                "uri": row.uri,
                "label": row.preferred_label,
                "skill_type": row.skill_type,
            }
            for row in skills
        }
        self.uri_to_idx = {row.uri: row.embedding_idx for row in skills}

        self.embedder = SentenceTransformer(EMBEDDING_MODEL)
        self.skill_ner = pipeline(
            "token-classification",
            model=SKILL_NER_MODEL,
            aggregation_strategy="simple",
        )
        self.knowledge_ner = pipeline(
            "token-classification",
            model=KNOWLEDGE_NER_MODEL,
            aggregation_strategy="simple",
        )
        self._loaded = True

    def _chunk_text(
        self, text: str, max_words: int = 120, max_chars: int = 800
    ) -> list[str]:
        words = text.split()
        if not words:
            return []
        chunks: list[str] = []
        current_words: list[str] = []
        current_len = 0

        for word in words:
            if current_words and (
                len(current_words) >= max_words
                or current_len + len(word) + 1 > max_chars
            ):
                chunks.append(" ".join(current_words))
                current_words = [word]
                current_len = len(word)
            else:
                current_words.append(word)
                current_len += len(word) + 1

        if current_words:
            chunks.append(" ".join(current_words))
        return chunks

    def extract_raw_phrases(self, text: str) -> list[str]:
        raw_phrases: set[str] = set()
        for chunk in self._chunk_text(text):
            skill_entities = self.skill_ner(chunk)
            knowledge_entities = self.knowledge_ner(chunk)
            for ent in skill_entities + knowledge_entities:
                phrase = ent.get("word", "").strip(" ,.;:-•|/\\()[]{}")
                if len(phrase) >= 2:
                    raw_phrases.add(phrase)

        # Capture skill lists formatted with commas, pipes, colons, bullets, or parentheses
        for line in text.splitlines():
            clean_line = line.strip(" -•*\t")
            if 3 <= len(clean_line) <= 220:
                for part in re.split(r"[,|/:()•]", clean_line):
                    token = part.strip(" .;-–—")
                    if 2 <= len(token) <= 45 and len(token.split()) <= 5:
                        raw_phrases.add(token)

        return sorted(raw_phrases)

    def _deduplicate_semantic(self, candidates: list[dict]) -> list[dict]:
        """Drops semantic duplicates and redundant umbrella labels when specific tools exist."""
        # Pre-collect all umbrellas triggered by any matched specific skill so order doesn't leak duplicates
        blocked_umbrellas: set[str] = set()
        for item in candidates:
            label_lower = item["preferred_label"].strip().lower()
            if label_lower in SUBSUMED_BY_SPECIFIC:
                blocked_umbrellas.update(SUBSUMED_BY_SPECIFIC[label_lower])

        kept: list[dict] = []
        kept_indices: list[int] = []

        for item in candidates:
            label_lower = item["preferred_label"].strip().lower()
            if label_lower in blocked_umbrellas:
                continue

            idx = self.uri_to_idx.get(item["skill_uri"])
            if (
                idx is not None
                and idx < len(self.embeddings)
                and kept_indices
            ):
                cand_vec = self.embeddings[idx]
                kept_vecs = self.embeddings[kept_indices]
                if float(np.max(kept_vecs @ cand_vec)) >= DEDUP_SIMILARITY_THRESHOLD:
                    continue

            kept.append(item)
            if idx is not None and idx < len(self.embeddings):
                kept_indices.append(idx)

        return kept

    def normalize_to_esco(
        self,
        phrases: list[str],
        allowed_role_uris: set[str] | None = None,
        max_skills: int = MAX_EXTRACTED_SKILLS,
    ) -> list[dict]:
        """Maps raw extracted phrases to canonical ESCO skills with role-scoped filtering."""
        if not phrases:
            return []

        query_vecs = self.embedder.encode(
            phrases,
            convert_to_numpy=True,
            normalize_embeddings=True,
        ).astype(np.float32)

        sim_matrix = query_vecs @ self.embeddings.T
        best_indices = np.argmax(sim_matrix, axis=1)
        best_scores = sim_matrix[np.arange(len(phrases)), best_indices]

        matched_by_uri: dict[str, dict] = {}
        for phrase, idx, score in zip(phrases, best_indices, best_scores):
            score_val = float(score)
            skill_meta = self.idx_to_skill.get(int(idx))
            if not skill_meta:
                continue

            label = skill_meta["label"]
            uri = skill_meta["uri"]

            if NOISY_LABEL_PATTERN.search(label):
                continue

            in_target_role = bool(allowed_role_uris and uri in allowed_role_uris)
            min_required = (
                ROLE_SCOPED_PARTIAL_THRESHOLD
                if in_target_role
                else GLOBAL_STRICT_THRESHOLD
            )
            phrase_clean = phrase.strip().lower()
            label_clean = label.strip().lower()
            label_base = re.sub(r"\s*\([^)]*\)", "", label_clean).strip()
            is_lexical_exact = (
                phrase_clean in (label_clean, label_base)
                or (len(label_base) >= 4 and label_base in phrase_clean.split())
            )

            if not is_lexical_exact and score_val < min_required:
                continue

            effective_score = 1.0 if is_lexical_exact else score_val
            match_tier = (
                "exact"
                if (is_lexical_exact or effective_score >= EXACT_THRESHOLD)
                else "partial"
            )
            credit = 1.0 if match_tier == "exact" else 0.5

            if (
                uri not in matched_by_uri
                or effective_score > matched_by_uri[uri]["similarity"]
            ):
                matched_by_uri[uri] = {
                    "skill_uri": uri,
                    "preferred_label": label,
                    "skill_type": skill_meta["skill_type"],
                    "extracted_from": phrase,
                    "similarity": round(effective_score, 3),
                    "match_tier": match_tier,
                    "credit": credit,
                    "in_target_role": in_target_role,
                }
        ranked = sorted(
            matched_by_uri.values(),
            key=lambda x: (x["similarity"], x["in_target_role"]),
            reverse=True,
        )
        deduped = self._deduplicate_semantic(ranked)
        return deduped[:max_skills]

    def analyze_text(
        self,
        text: str,
        db: Session,
        target_role_uris: list[str] | None = None,
        max_skills: int = MAX_EXTRACTED_SKILLS,
    ) -> dict:
        self.load(db)

        allowed_role_uris: set[str] | None = None
        if target_role_uris:
            rows = (
                db.query(OccupationSkill.skill_uri)
                .filter(OccupationSkill.occupation_uri.in_(target_role_uris))
                .all()
            )
            allowed_role_uris = {r.skill_uri for r in rows}

        raw_phrases = self.extract_raw_phrases(text)
        normalized = self.normalize_to_esco(
            raw_phrases,
            allowed_role_uris=allowed_role_uris,
            max_skills=max_skills,
        )
        return {
            "raw_extracted_count": len(raw_phrases),
            "matched_skills": normalized,
        }


nlp_engine = NLPEngine()