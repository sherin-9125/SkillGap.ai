import json
import re
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from uuid import UUID
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import case, func, or_
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.database import Base, SessionLocal, engine, get_db
from app.models import (
    JobDescription,
    Occupation,
    OccupationSkill,
    RoadmapFeedback,
    Skill,
    UserRoadmap,
)
from app.schemas import (
    FeedbackCreateRequest,
    GenerateRoadmapRequest,
    ToggleSkillRequest,
)
from app.services.dag_builder import build_learning_roadmap
from app.services.nlp_pipeline import (
    extract_text_from_pdf,
    nlp_engine,
    validate_safe_text,
)
from app.services.scoring import compare_two_roles, evaluate_role_readiness


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        nlp_engine.load(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="College-to-Industry Skill Gap Intelligence API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _assemble_dashboard_payload(
    roadmap: UserRoadmap, db: Session, jd_skill_uris: set[str] | None = None
) -> dict:
    completed_uris = set((roadmap.completed_skills or {}).keys())

    role_1_eval = evaluate_role_readiness(
        occupation_uri=roadmap.target_role_1,
        verified_skills=roadmap.verified_skills or [],
        completed_skill_uris=completed_uris,
        db=db,
        jd_skill_uris=jd_skill_uris,
    )
    role_1_dag = build_learning_roadmap(role_1_eval["skill_matrix"], db)

    comparison = None
    role_2_dag = None
    if roadmap.target_role_2:
        role_2_eval = evaluate_role_readiness(
            occupation_uri=roadmap.target_role_2,
            verified_skills=roadmap.verified_skills or [],
            completed_skill_uris=completed_uris,
            db=db,
            jd_skill_uris=jd_skill_uris,
        )
        comparison = compare_two_roles(role_1_eval, role_2_eval)
        role_2_dag = build_learning_roadmap(role_2_eval["skill_matrix"], db)

    return {
        "session_id": str(roadmap.session_id),
        "completed_skills": roadmap.completed_skills or {},
        "role_1_readiness": role_1_eval,
        "role_1_roadmap": role_1_dag,
        "role_comparison": comparison,
        "role_2_roadmap": role_2_dag,
    }


@app.get("/api/health")
def health_check():
    return {"status": "ok", "nlp_loaded": nlp_engine._loaded}


TECH_ISCO_PREFIXES = ("25", "212", "215", "35", "133")


@app.get("/api/occupations/search")
def search_occupations(
    q: str = Query(..., min_length=2, max_length=120),
    db: Session = Depends(get_db),
):
    try:
        validate_safe_text(q)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    term = q.strip()
    pattern = f"%{term}%"
    isco_filters = [
        Occupation.isco_group.like(f"{prefix}%") for prefix in TECH_ISCO_PREFIXES
    ]

    relevance = case(
        (func.lower(Occupation.preferred_label) == term.lower(), 0),
        (Occupation.preferred_label.ilike(f"{term}%"), 1),
        (Occupation.preferred_label.ilike(pattern), 2),
        else_=3,
    )

    results = (
        db.query(Occupation)
        .filter(
            or_(*isco_filters),
            or_(
                Occupation.preferred_label.ilike(pattern),
                func.array_to_string(Occupation.alt_labels, " ").ilike(pattern),
            ),
        )
        .order_by(relevance.asc(), Occupation.preferred_label.asc())
        .limit(15)
        .all()
    )
    return [
        {
            "uri": occ.uri,
            "preferred_label": occ.preferred_label,
            "isco_group": occ.isco_group,
            "description": occ.description,
        }
        for occ in results
    ]


TECH_ALIASES: dict[str, list[str]] = {
    "git": ["software versioning", "configuration management", "software development"],
    "github": ["software versioning", "configuration management", "software development"],
    "gitlab": ["software versioning", "configuration management", "software development"],
    "version control": ["software versioning", "configuration management"],
    "docker": ["cloud", "virtualisation", "software deployment"],
    "kubernetes": ["cloud", "virtualisation", "system administration"],
    "ci/cd": ["software testing", "configuration management", "software deployment"],
    "rest api": ["application programming interface", "web services"],
}


@app.get("/api/skills/search")
def search_skills(
    q: str = Query(..., min_length=2, max_length=120),
    db: Session = Depends(get_db),
):
    try:
        validate_safe_text(q)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    term = q.strip().lower()
    search_terms = [term] + TECH_ALIASES.get(term, [])

    # Restrict search strictly to custom tech skills OR ESCO skills linked to TECH_ISCO_PREFIXES
    isco_filters = [
        Occupation.isco_group.like(f"{prefix}%") for prefix in TECH_ISCO_PREFIXES
    ]
    tech_skill_uris_subq = (
        db.query(OccupationSkill.skill_uri)
        .join(Occupation, Occupation.uri == OccupationSkill.occupation_uri)
        .filter(or_(*isco_filters))
        .distinct()
    )
    tech_scope_filter = or_(
        Skill.uri.like("custom://tech/%"),
        Skill.uri.in_(tech_skill_uris_subq),
    )

    conditions = []
    for t in search_terms:
        pat = f"%{t}%"
        conditions.append(Skill.preferred_label.ilike(pat))
        conditions.append(func.array_to_string(Skill.alt_labels, " | ").ilike(pat))

    word_regex = rf"\m{re.escape(term)}"
    relevance = case(
        (func.lower(Skill.preferred_label) == term, 0),
        (Skill.uri.like("custom://tech/%") & Skill.preferred_label.ilike(f"%{term}%"), 1),
        (Skill.preferred_label.ilike(f"{term}%"), 2),
        (Skill.preferred_label.op("~*")(word_regex), 3),
        (func.array_to_string(Skill.alt_labels, " | ").op("~*")(word_regex), 4),
        else_=5,
    )

    results = (
        db.query(Skill)
        .filter(tech_scope_filter, or_(*conditions))
        .order_by(relevance.asc(), func.length(Skill.preferred_label).asc())
        .limit(15)
        .all()
    )

    if len(results) < 3 and nlp_engine._loaded:
        allowed_tech_uris = {
            r.uri for r in db.query(Skill.uri).filter(tech_scope_filter).all()
        }
        matches = nlp_engine.normalize_to_esco(
            [q.strip()],
            allowed_role_uris=allowed_tech_uris,
            max_skills=8,
        )
        seen_uris = {s.uri for s in results}
        for m in matches:
            if m["skill_uri"] in allowed_tech_uris and m["skill_uri"] not in seen_uris:
                skill_row = db.query(Skill).filter(Skill.uri == m["skill_uri"]).first()
                if skill_row:
                    results.append(skill_row)
                    seen_uris.add(skill_row.uri)

    return [
        {
            "skill_uri": s.uri,
            "preferred_label": s.preferred_label,
            "skill_type": s.skill_type,
        }
        for s in results[:15]
    ]


@app.post("/api/extract-skills")
async def extract_skills(
    resume_file: UploadFile | None = File(default=None),
    project_text: str | None = Form(default=None),
    job_description: str | None = Form(default=None),
    target_role_1: str | None = Form(default=None),
    target_role_2: str | None = Form(default=None),
    db: Session = Depends(get_db),
):
    try:
        profile_text = ""
        if resume_file and resume_file.filename:
            if not resume_file.filename.lower().endswith(".pdf"):
                raise ValueError("Only PDF resume uploads are supported.")
            pdf_bytes = await resume_file.read()
            profile_text = extract_text_from_pdf(pdf_bytes)
        elif project_text and project_text.strip():
            validate_safe_text(project_text)
            profile_text = project_text.strip()
        else:
            raise ValueError("Provide either a PDF resume or pasted project text.")

        role_uris = [r for r in [target_role_1, target_role_2] if r and r.strip()]

        profile_analysis = nlp_engine.analyze_text(
            profile_text,
            db,
            target_role_uris=role_uris or None,
            max_skills=18,
        )

        jd_skills = []
        if job_description and job_description.strip():
            validate_safe_text(job_description)
            jd_analysis = nlp_engine.analyze_text(
                job_description.strip(),
                db,
                target_role_uris=role_uris or None,
                max_skills=12,
            )
            jd_skills = jd_analysis["matched_skills"]

            # Save submitted Job Description to PostgreSQL as a JSON string
            jd_entry = JobDescription(
                target_role=target_role_1,
                raw_text=job_description.strip(),
                extracted_skills=json.dumps(jd_skills),
            )
            db.add(jd_entry)
            db.commit()

        return {
            "extracted_skills": profile_analysis["matched_skills"],
            "jd_skills": jd_skills,
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/roadmap/generate")
def generate_roadmap(
    payload: GenerateRoadmapRequest,
    db: Session = Depends(get_db),
):
    try:
        roadmap = UserRoadmap(
            target_role_1=payload.target_role_1,
            target_role_2=payload.target_role_2,
            verified_skills=[s.model_dump() for s in payload.verified_skills],
            completed_skills={},
        )
        db.add(roadmap)
        db.commit()
        db.refresh(roadmap)

        return _assemble_dashboard_payload(
            roadmap, db, jd_skill_uris=set(payload.jd_skill_uris)
        )
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/roadmap/{session_id}")
def get_roadmap(session_id: UUID, db: Session = Depends(get_db)):
    roadmap = (
        db.query(UserRoadmap).filter(UserRoadmap.session_id == session_id).first()
    )
    if not roadmap:
        raise HTTPException(status_code=404, detail="Roadmap session not found.")
    return _assemble_dashboard_payload(roadmap, db)


@app.patch("/api/roadmap/{session_id}/toggle-skill")
def toggle_completed_skill(
    session_id: UUID,
    payload: ToggleSkillRequest,
    db: Session = Depends(get_db),
):
    roadmap = (
        db.query(UserRoadmap).filter(UserRoadmap.session_id == session_id).first()
    )
    if not roadmap:
        raise HTTPException(status_code=404, detail="Roadmap session not found.")

    completed = dict(roadmap.completed_skills or {})
    if payload.skill_uri in completed:
        del completed[payload.skill_uri]
    else:
        completed[payload.skill_uri] = datetime.now(timezone.utc).isoformat()

    roadmap.completed_skills = completed
    flag_modified(roadmap, "completed_skills")
    db.commit()
    db.refresh(roadmap)

    return _assemble_dashboard_payload(roadmap, db)


@app.post("/api/feedback")
def submit_feedback(
    payload: FeedbackCreateRequest,
    db: Session = Depends(get_db),
):
    if payload.peer_tip:
        try:
            validate_safe_text(payload.peer_tip)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    entry = RoadmapFeedback(
        occupation_uri=payload.occupation_uri,
        is_helpful=payload.is_helpful,
        peer_tip=payload.peer_tip.strip() if payload.peer_tip else None,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return {"status": "saved", "id": entry.id}


@app.get("/api/feedback/{occupation_uri:path}")
def get_role_feedback(occupation_uri: str, db: Session = Depends(get_db)):
    entries = (
        db.query(RoadmapFeedback)
        .filter(RoadmapFeedback.occupation_uri == occupation_uri)
        .order_by(RoadmapFeedback.created_at.desc())
        .limit(20)
        .all()
    )
    total = len(entries)
    helpful_count = sum(1 for e in entries if e.is_helpful)
    helpful_pct = round((helpful_count / total) * 100, 1) if total > 0 else None
    tips = [
        {"id": e.id, "peer_tip": e.peer_tip, "created_at": e.created_at}
        for e in entries
        if e.peer_tip
    ]
    return {
        "total_votes": total,
        "helpful_pct": helpful_pct,
        "peer_tips": tips,
    }