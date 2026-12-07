import re
import numpy as np
from sqlalchemy.orm import Session, joinedload
from app.models import Occupation, OccupationSkill, Skill, SkillPrerequisite
from app.services.nlp_pipeline import nlp_engine

DEFAULT_ESSENTIAL_HOURS = 8
DEFAULT_OPTIONAL_HOURS = 4
JD_OVERLAP_BOOST = 1.5
JD_EXTRA_WEIGHT = 1.3

MAX_CORE_SKILLS = 12
MAX_EDGE_SKILLS = 6
ROADMAP_DEDUP_THRESHOLD = 0.65

# Transversal / administrative / policy ESCO filler unless explicitly requested in the live JD
GENERIC_NOISE_PATTERN = re.compile(
    r"\b(speak multiple languages|academic english|ict help|information categorisation|manage time|work in teams|adapt to change|corporate structure|deliver visual presentation|pose questions|communicate with|liaise with|spreadsheets software|company policies|data ethics|health and safety|online analytical processing|office software|word processing|web browsing|computer equipment)\b",
    re.IGNORECASE,
)

# Cross-credit specific verified DB/tool skills toward custom canonical target skills
EQUIVALENT_CREDIT_GROUPS: dict[str, set[str]] = {
    "relational databases (postgresql)": {
        "postgresql",
        "mysql",
        "sql",
        "database",
        "database management systems",
        "relational database management system",
        "operate relational database management system",
    },
    "pandas & numpy": {
        "pandas",
        "numpy",
    },
  "data visualization & bi": {
        "power bi",
        "tableau",
        "business intelligence",
        "data visualisation software",
        "visual presentation techniques",
    },
    "data visualisation software": {
        "data visualization & bi",
        "power bi",
        "tableau",
        "business intelligence",
        "visual presentation techniques",
    }
}


def _apply_cross_credits(
    user_credits: dict[str, float],
    verified_skills: list[dict],
    occ_skills: list[OccupationSkill],
) -> None:
    """Propagates credit from verified ESCO skills to equivalent custom/canonical role skills."""
    verified_label_credits: dict[str, float] = {}
    for item in verified_skills:
        lbl = (item.get("preferred_label") or "").strip().lower()
        cred = float(item.get("credit", 1.0))
        if lbl and cred > verified_label_credits.get(lbl, 0.0):
            verified_label_credits[lbl] = cred

    for rel in occ_skills:
        target_lbl = rel.skill.preferred_label.strip().lower()
        equivalents = EQUIVALENT_CREDIT_GROUPS.get(target_lbl)
        if not equivalents:
            continue
        best_equiv_credit = max(
            (verified_label_credits.get(eq, 0.0) for eq in equivalents),
            default=0.0,
        )
        if best_equiv_credit > user_credits.get(rel.skill.uri, 0.0):
            user_credits[rel.skill.uri] = best_equiv_credit


def _merge_skill_credit(target: dict, source: dict) -> None:
    """Transfers higher credit/completion status when absorbing a duplicate sibling."""
    if source["credit"] > target["credit"] or source["is_completed"]:
        target["credit"] = max(target["credit"], source["credit"])
        target["is_completed"] = target["is_completed"] or source["is_completed"]
        if target["is_completed"] or target["credit"] >= 1.0:
            target["status"] = "matched"
            target["remaining_hours"] = 0.0
        elif target["credit"] >= 0.5:
            target["status"] = "partial"
            target["remaining_hours"] = round(target["estimated_hours"] * 0.5, 1)


def _is_lexical_subsumed(label_a: str, label_b: str) -> bool:
    """Detects when one ESCO label is a direct specialization of another."""
    norm_a = re.sub(r"s\b", "", label_a.lower().strip())
    norm_b = re.sub(r"s\b", "", label_b.lower().strip())
    if len(norm_a) >= 8 and norm_a in norm_b:
        return True
    if len(norm_b) >= 8 and norm_b in norm_a:
        return True
    return False


def _deduplicate_role_skills(
    candidates: list[dict],
    broader_to_narrower: dict[str, set[str]] | None = None,
) -> list[dict]:
    """
    Merges near-identical ESCO sibling skills, lexical specializations, and
    broader->narrower taxonomy duplicates while preserving user credit.
    """
    if not candidates or nlp_engine.embeddings is None:
        return candidates

    broader_to_narrower = broader_to_narrower or {}
    kept: list[dict] = []
    kept_indices: list[int] = []

    for item in candidates:
        idx = nlp_engine.uri_to_idx.get(item["skill_uri"])
        item_uri = item["skill_uri"]
        item_label = item["preferred_label"]

        duplicate_pos: int | None = None

        for pos, existing in enumerate(kept):
            ex_uri = existing["skill_uri"]
            ex_label = existing["preferred_label"]

            if not item["in_live_jd"] and item_uri in broader_to_narrower.get(ex_uri, set()):
                duplicate_pos = pos
                break

            if not item["in_live_jd"] and _is_lexical_subsumed(ex_label, item_label):
                duplicate_pos = pos
                break

        if (
            duplicate_pos is None
            and idx is not None
            and idx < len(nlp_engine.embeddings)
            and kept_indices
        ):
            cand_vec = nlp_engine.embeddings[idx]
            kept_vecs = nlp_engine.embeddings[kept_indices]
            sims = kept_vecs @ cand_vec
            best_match_pos = int(np.argmax(sims))
            if float(sims[best_match_pos]) >= ROADMAP_DEDUP_THRESHOLD:
                duplicate_pos = best_match_pos

        if duplicate_pos is not None:
            _merge_skill_credit(kept[duplicate_pos], item)
            continue

        kept.append(item)
        if idx is not None and idx < len(nlp_engine.embeddings):
            kept_indices.append(idx)

    return kept


def evaluate_role_readiness(
    occupation_uri: str,
    verified_skills: list[dict],
    completed_skill_uris: set[str],
    db: Session,
    jd_skill_uris: set[str] | None = None,
) -> dict:
    """
    Computes Entry-Level Core Readiness, Competitive Edge Readiness,
    Realistic Core Sprint Hours, and a deduplicated high-signal Skill Matrix.
    """
    nlp_engine.load(db)
    jd_skill_uris = jd_skill_uris or set()

    occupation = db.query(Occupation).filter(Occupation.uri == occupation_uri).first()
    if not occupation:
        raise ValueError(f"Occupation not found: {occupation_uri}")

    occ_skills = (
        db.query(OccupationSkill)
        .options(joinedload(OccupationSkill.skill).joinedload(Skill.curated_guide))
        .filter(OccupationSkill.occupation_uri == occupation_uri)
        .all()
    )

    user_credits: dict[str, float] = {}
    for item in verified_skills:
        uri = item["skill_uri"]
        credit = float(item.get("credit", 1.0))
        if uri not in user_credits or credit > user_credits[uri]:
            user_credits[uri] = credit

    _apply_cross_credits(user_credits, verified_skills, occ_skills)

    for c_uri in completed_skill_uris:
        user_credits[c_uri] = 1.0

    raw_core: list[dict] = []
    raw_edge: list[dict] = []
    seen_uris: set[str] = set()

    for rel in occ_skills:
        skill = rel.skill
        uri = skill.uri
        label = skill.preferred_label
        seen_uris.add(uri)

        in_jd = uri in jd_skill_uris
        has_guide = skill.curated_guide is not None
        credit = user_credits.get(uri, 0.0)
        is_completed = uri in completed_skill_uris
        is_knowledge = (skill.skill_type or "").lower() == "knowledge"

        # Allow curated skills, user-verified/completed skills, live-JD skills,
        # AND clean domain knowledge concepts (excluding generic/noisy ESCO filler)
        is_clean_knowledge = (
            is_knowledge
            and len(label.split()) <= 4
            and not GENERIC_NOISE_PATTERN.search(label)
            and label.lower()
            not in {
                "data science",
                "query languages",
                "data models",
                "data engineering",
                "scientific literature",
                "empirical analysis",
                "mathematical modelling",
                "quantitative analysis",
                "ldap",
                "mdx",
                "unstructured data",
                "n1ql",
                "computer simulation",
                "sparql",               
                "linq",
            }
        )

        if not (has_guide or in_jd or credit > 0 or is_completed or is_clean_knowledge):
            continue

        is_essential = rel.relation_type == "essential"
        weight = JD_OVERLAP_BOOST if in_jd else 1.0

        base_hours = (
            skill.curated_guide.estimated_hours
            if has_guide
            else (DEFAULT_ESSENTIAL_HOURS if is_essential else DEFAULT_OPTIONAL_HOURS)
        )

        if is_completed or credit >= 1.0:
            status, rem_hours = "matched", 0.0
        elif credit >= 0.5:
            status, rem_hours = "partial", round(base_hours * 0.5, 1)
        else:
            status, rem_hours = "missing", float(base_hours)

        conciseness_bonus = 0.4 if len(label.split()) <= 3 else 0.0
        priority_score = (
            (3.0 if credit > 0 or is_completed else 0.0)
            + (2.5 if in_jd else 0.0)
            + (2.0 if has_guide else 0.0)
            + (1.2 if is_knowledge else 0.0)
            + conciseness_bonus
        )

        entry = {
            "skill_uri": uri,
            "preferred_label": label,
            "skill_type": skill.skill_type,
            "bucket": "core" if is_essential else "competitive_edge",
            "in_live_jd": in_jd,
            "weight": weight,
            "status": status,
            "credit": credit,
            "is_completed": is_completed,
            "estimated_hours": base_hours,
            "remaining_hours": rem_hours,
            "_priority": priority_score,
        }

        if is_essential:
            raw_core.append(entry)
        else:
            raw_edge.append(entry)

    # Add extra live-JD skills not originally listed under ESCO's occupation
    extra_jd_uris = jd_skill_uris - seen_uris
    if extra_jd_uris:
        extra_skills = (
            db.query(Skill)
            .options(joinedload(Skill.curated_guide))
            .filter(Skill.uri.in_(extra_jd_uris))
            .all()
        )
        for skill in extra_skills:
            uri = skill.uri
            credit = user_credits.get(uri, 0.0)
            is_completed = uri in completed_skill_uris
            base_hours = (
                skill.curated_guide.estimated_hours
                if skill.curated_guide
                else DEFAULT_ESSENTIAL_HOURS
            )

            if is_completed or credit >= 1.0:
                status, rem_hours = "matched", 0.0
            elif credit >= 0.5:
                status, rem_hours = "partial", round(base_hours * 0.5, 1)
            else:
                status, rem_hours = "missing", float(base_hours)

            raw_core.append(
                {
                    "skill_uri": uri,
                    "preferred_label": skill.preferred_label,
                    "skill_type": skill.skill_type,
                    "bucket": "core",
                    "in_live_jd": True,
                    "weight": JD_EXTRA_WEIGHT,
                    "status": status,
                    "credit": credit,
                    "is_completed": is_completed,
                    "estimated_hours": base_hours,
                    "remaining_hours": rem_hours,
                    "_priority": 4.0,
                }
            )

    # Fetch ESCO broader -> narrower edges among candidate skills to collapse redundant sub-skills
    all_candidate_uris = {s["skill_uri"] for s in raw_core + raw_edge}
    broader_to_narrower: dict[str, set[str]] = {}
    if all_candidate_uris:
        hierarchy_edges = (
            db.query(SkillPrerequisite)
            .filter(
                SkillPrerequisite.source_skill_uri.in_(all_candidate_uris),
                SkillPrerequisite.target_skill_uri.in_(all_candidate_uris),
            )
            .all()
        )
        for edge in hierarchy_edges:
            broader_to_narrower.setdefault(edge.source_skill_uri, set()).add(
                edge.target_skill_uri
            )

    # Sort by priority descending, deduplicate semantic + hierarchical siblings, then cap
    raw_core.sort(
        key=lambda x: (-x["_priority"], len(x["preferred_label"]), x["preferred_label"].lower())
    )
    raw_edge.sort(
        key=lambda x: (-x["_priority"], len(x["preferred_label"]), x["preferred_label"].lower())
    )

    deduped_core = _deduplicate_role_skills(raw_core, broader_to_narrower)
    core_skills = deduped_core[:MAX_CORE_SKILLS]

    # Also remove edge skills that duplicate an already-selected core skill
    deduped_all = _deduplicate_role_skills(core_skills + raw_edge, broader_to_narrower)
    core_uris = {s["skill_uri"] for s in core_skills}
    edge_skills = [s for s in deduped_all if s["skill_uri"] not in core_uris][
        :MAX_EDGE_SKILLS
    ]

    core_earned, core_total, core_remaining_hours = 0.0, 0.0, 0.0
    for s in core_skills:
        core_total += s["weight"]
        core_earned += s["credit"] * s["weight"]
        core_remaining_hours += s["remaining_hours"]

    edge_earned, edge_total, edge_remaining_hours = 0.0, 0.0, 0.0
    for s in edge_skills:
        edge_total += s["weight"]
        edge_earned += s["credit"] * s["weight"]
        edge_remaining_hours += s["remaining_hours"]

    core_score = round((core_earned / core_total) * 100, 1) if core_total > 0 else 100.0
    edge_score = round((edge_earned / edge_total) * 100, 1) if edge_total > 0 else 100.0

    skill_matrix = core_skills + edge_skills
    status_priority = {"missing": 0, "partial": 1, "matched": 2}
    bucket_priority = {"core": 0, "competitive_edge": 1}
    skill_matrix.sort(
        key=lambda x: (
            bucket_priority[x["bucket"]],
            status_priority[x["status"]],
            -x["weight"],
            x["preferred_label"].lower(),
        )
    )

    for s in skill_matrix:
        s.pop("_priority", None)

    return {
        "occupation_uri": occupation.uri,
        "occupation_label": occupation.preferred_label,
        "core_readiness_pct": core_score,
        "competitive_edge_pct": edge_score,
        "core_remaining_hours": round(core_remaining_hours, 1),
        "edge_remaining_hours": round(edge_remaining_hours, 1),
        "total_remaining_hours": round(core_remaining_hours, 1),
        "counts": {
            "matched": sum(1 for s in skill_matrix if s["status"] == "matched"),
            "partial": sum(1 for s in skill_matrix if s["status"] == "partial"),
            "missing": sum(1 for s in skill_matrix if s["status"] == "missing"),
        },
        "skill_matrix": skill_matrix,
    }


def compare_two_roles(role_1_result: dict, role_2_result: dict) -> dict:
    """Finds overlapping missing/partial skills across Role 1 and Role 2."""
    r1_gaps = {
        s["skill_uri"]: s
        for s in role_1_result["skill_matrix"]
        if s["status"] in ("missing", "partial")
    }
    r2_gaps = {
        s["skill_uri"]: s
        for s in role_2_result["skill_matrix"]
        if s["status"] in ("missing", "partial")
    }

    shared_uris = set(r1_gaps.keys()) & set(r2_gaps.keys())
    shared_high_roi = [
        {
            "skill_uri": uri,
            "preferred_label": r1_gaps[uri]["preferred_label"],
            "role_1_bucket": r1_gaps[uri]["bucket"],
            "role_2_bucket": r2_gaps[uri]["bucket"],
            "estimated_hours": r1_gaps[uri]["estimated_hours"],
        }
        for uri in shared_uris
    ]
    shared_high_roi.sort(key=lambda x: x["preferred_label"])

    return {
        "role_1": role_1_result,
        "role_2": role_2_result,
        "shared_gap_count": len(shared_high_roi),
        "shared_high_roi_skills": shared_high_roi,
    }