import sys
from pathlib import Path
import numpy as np
import pandas as pd
from sentence_transformers import SentenceTransformer
from sqlalchemy.dialects.postgresql import insert

# Allow importing app.database and app.models when run from backend/
BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.database import Base, SessionLocal, engine
from app.models import Occupation, OccupationSkill, Skill, SkillPrerequisite

RAW_DIR = BACKEND_DIR / "data" / "raw_esco"
EMBEDDINGS_OUT = BACKEND_DIR / "data" / "esco_embeddings.npy"
BATCH_SIZE = 2000


def find_csv(keyword: str) -> Path:
    matches = [
        f for f in RAW_DIR.glob("*.csv") if keyword.lower() in f.name.lower()
    ]
    if not matches:
        raise FileNotFoundError(
            f"Could not find CSV matching '{keyword}' in {RAW_DIR}"
        )
    return matches[0]


def parse_alt_labels(val) -> list[str]:
    if pd.isna(val) or not str(val).strip():
        return []
    return [line.strip() for line in str(val).splitlines() if line.strip()]


def chunked_upsert(db, model, rows: list[dict], conflict_cols: list[str]):
    for i in range(0, len(rows), BATCH_SIZE):
        batch = rows[i : i + BATCH_SIZE]
        stmt = insert(model).values(batch)
        stmt = stmt.on_conflict_do_nothing(index_elements=conflict_cols)
        db.execute(stmt)
    db.commit()


def main():
    print("1/5 Ensuring PostgreSQL tables exist...")
    Base.metadata.create_all(bind=engine)

    occ_path = find_csv("occupations_en")
    skill_path = find_csv("skills_en")
    rel_path = find_csv("occupationSkillRelations")
    broader_path = find_csv("broaderRelationsSkillPillar")

    db = SessionLocal()
    try:
        # 1. Occupations
        print(f"2/5 Loading occupations from {occ_path.name}...")
        occ_df = pd.read_csv(occ_path).drop_duplicates(subset=["conceptUri"])
        occ_rows = []
        for _, r in occ_df.iterrows():
            uri = str(r["conceptUri"]).strip()
            label = str(r["preferredLabel"]).strip()
            if not uri or not label:
                continue
            occ_rows.append(
                {
                    "uri": uri,
                    "preferred_label": label,
                    "alt_labels": parse_alt_labels(r.get("altLabels")),
                    "isco_group": None
                    if pd.isna(r.get("iscoGroup"))
                    else str(r["iscoGroup"]).strip(),
                    "description": None
                    if pd.isna(r.get("description"))
                    else str(r["description"]).strip(),
                }
            )
        chunked_upsert(db, Occupation, occ_rows, ["uri"])
        valid_occ_uris = {row["uri"] for row in occ_rows}
        print(f"    -> Inserted {len(occ_rows)} occupations.")

        # 2. Skills (ordered consistently so embedding_idx matches row index)
        print(f"3/5 Loading skills from {skill_path.name}...")
        skill_df = (
            pd.read_csv(skill_path)
            .drop_duplicates(subset=["conceptUri"])
            .reset_index(drop=True)
        )
        skill_rows = []
        texts_to_embed = []
        for idx, r in skill_df.iterrows():
            uri = str(r["conceptUri"]).strip()
            label = str(r["preferredLabel"]).strip()
            alts = parse_alt_labels(r.get("altLabels"))
            desc = (
                ""
                if pd.isna(r.get("description"))
                else str(r["description"]).strip()
            )
            skill_rows.append(
                {
                    "uri": uri,
                    "preferred_label": label,
                    "alt_labels": alts,
                    "skill_type": None
                    if pd.isna(r.get("skillType"))
                    else str(r["skillType"]).strip(),
                    "description": desc or None,
                    "embedding_idx": int(idx),
                }
            )
            alt_snippet = ", ".join(alts[:5])
            embed_str = f"{label}"
            if alt_snippet:
                embed_str += f" ({alt_snippet})"
            if desc:
                embed_str += f": {desc}"
            texts_to_embed.append(embed_str)

        chunked_upsert(db, Skill, skill_rows, ["uri"])
        valid_skill_uris = {row["uri"] for row in skill_rows}
        print(f"    -> Inserted {len(skill_rows)} skills.")

        # 3. Occupation-Skill Relations
        print(f"4/5 Loading occupation-skill relations from {rel_path.name}...")
        rel_df = pd.read_csv(rel_path).drop_duplicates(
            subset=["occupationUri", "skillUri"]
        )
        rel_rows = []
        for _, r in rel_df.iterrows():
            o_uri = str(r["occupationUri"]).strip()
            s_uri = str(r["skillUri"]).strip()
            r_type = str(r.get("relationType", "optional")).strip().lower()
            if o_uri in valid_occ_uris and s_uri in valid_skill_uris:
                rel_rows.append(
                    {
                        "occupation_uri": o_uri,
                        "skill_uri": s_uri,
                        "relation_type": r_type
                        if r_type in ("essential", "optional")
                        else "optional",
                    }
                )
        chunked_upsert(
            db, OccupationSkill, rel_rows, ["occupation_uri", "skill_uri"]
        )
        print(f"    -> Inserted {len(rel_rows)} occupation-skill links.")

        # 4. Broader Skill Prerequisites (broaderUri -> conceptUri)
        print(f"    Loading skill prerequisites from {broader_path.name}...")
        broader_df = pd.read_csv(broader_path).drop_duplicates(
            subset=["broaderUri", "conceptUri"]
        )
        prereq_rows = []
        for _, r in broader_df.iterrows():
            parent_uri = str(r["broaderUri"]).strip()
            child_uri = str(r["conceptUri"]).strip()
            if (
                parent_uri != child_uri
                and parent_uri in valid_skill_uris
                and child_uri in valid_skill_uris
            ):
                prereq_rows.append(
                    {
                        "source_skill_uri": parent_uri,
                        "target_skill_uri": child_uri,
                        "edge_source": "esco_broader",
                    }
                )
        chunked_upsert(
            db,
            SkillPrerequisite,
            prereq_rows,
            ["source_skill_uri", "target_skill_uri"],
        )
        print(f"    -> Inserted {len(prereq_rows)} prerequisite edges.")

        # 5. Generate L2-normalized MiniLM embeddings
        print(
            "5/5 Encoding skills with all-MiniLM-L6-v2 (takes ~1-2 mins on CPU)..."
        )
        model = SentenceTransformer("all-MiniLM-L6-v2")
        embeddings = model.encode(
            texts_to_embed,
            batch_size=128,
            show_progress_bar=True,
            convert_to_numpy=True,
            normalize_embeddings=True,
        ).astype(np.float32)

        np.save(EMBEDDINGS_OUT, embeddings)
        print(
            f"Done! Saved {embeddings.shape} matrix to {EMBEDDINGS_OUT.name}."
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()