import shutil
import sys
from pathlib import Path
import numpy as np
from sentence_transformers import SentenceTransformer
from sqlalchemy import func

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.database import SessionLocal
from app.models import (
    Occupation,
    OccupationSkill,
    Skill,
    SkillCuratedGuide,
    SkillPrerequisite,
)

EMBEDDINGS_PATH = BACKEND_DIR / "data" / "esco_embeddings.npy"
EMBEDDING_MODEL = "all-MiniLM-L6-v2"

# Map existing ESCO curated skills to role keywords so they ALWAYS appear for matching tech roles
EXISTING_ESCO_ROLE_LINKS = {
    "Python (computer programming)": (["data scientist", "analyst", "software", "developer", "programmer", "engineer"], "essential"),
    "SQL": (["data scientist", "analyst", "database", "software", "developer", "programmer", "engineer"], "essential"),
    "statistics": (["data scientist", "analyst", "statistician", "machine learning"], "essential"),
    "machine learning": (["data scientist", "machine learning", "artificial intelligence", "analyst"], "essential"),
    "deep learning": (["data scientist", "machine learning", "artificial intelligence"], "optional"),
    "data mining": (["data scientist", "analyst", "database"], "optional"),
    "natural language processing": (["data scientist", "machine learning", "artificial intelligence"], "optional"),
    "cloud technologies": (["software", "developer", "engineer", "data scientist", "administrator"], "optional"),
}

CUSTOM_TECH_SKILLS = [
    {
        "uri": "custom://tech/git",
        "preferred_label": "Git",
        "alt_labels": ["git version control", "source control", "git cli"],
        "skill_type": "skill/competence",
        "description": "Distributed version control system for tracking source code changes, branching, merging, and collaborating on software projects.",
        "role_keywords": ["software", "developer", "programmer", "data scientist", "engineer", "analyst"],
        "relation_type": "essential",
        "guide": {
            "estimated_hours": 5,
            "checklist": [
                "Initialize repositories and master add, commit, status, log, and diff workflows",
                "Create feature branches, resolve merge conflicts, and practice interactive rebase",
                "Use .gitignore, tags, and stash to keep repositories clean",
            ],
            "resources": [
                {"title": "Pro Git Official Book (Free)", "url": "https://git-scm.com/book/en/v2"},
                {"title": "Learn Git Branching Interactive", "url": "https://learngitbranching.js.org/"},
            ],
            "mini_project": "Create a multi-branch repository, simulate a merge conflict across two feature branches, resolve it cleanly, and push tag v1.0.0.",
        },
    },
    {
        "uri": "custom://tech/github",
        "preferred_label": "GitHub",
        "alt_labels": ["github", "pull requests", "code review", "git hosting"],
        "skill_type": "skill/competence",
        "description": "Cloud code-hosting and collaboration platform for pull requests, code reviews, issue tracking, and repository management.",
        "role_keywords": ["software", "developer", "programmer", "data scientist", "engineer", "analyst"],
        "relation_type": "essential",
        "guide": {
            "estimated_hours": 4,
            "checklist": [
                "Configure SSH keys and push local Git branches to remote origins",
                "Open Pull Requests, request reviews, and resolve inline review comments",
                "Write clear README.md documentation with setup instructions and architecture notes",
            ],
            "resources": [
                {"title": "GitHub Skills Interactive Courses", "url": "https://skills.github.com/"},
            ],
            "mini_project": "Fork an open-source repo, create a feature branch, submit a documented Pull Request, and configure branch protection rules.",
        },
    },
    {
        "uri": "custom://tech/pandas-numpy",
        "preferred_label": "Pandas & NumPy",
        "alt_labels": ["pandas", "numpy", "data manipulation", "exploratory data analysis", "eda"],
        "skill_type": "skill/competence",
        "description": "Python libraries for vectorized numerical computing, dataframe transformations, missing-value imputation, and exploratory data analysis.",
        "role_keywords": ["data scientist", "analyst", "machine learning", "statistician"],
        "relation_type": "essential",
        "guide": {
            "estimated_hours": 8,
            "checklist": [
                "Perform vectorized filtering, groupby aggregations, joins, and pivot tables in Pandas",
                "Handle missing values, outliers, datetime parsing, and categorical encoding",
                "Optimize memory usage and array operations with NumPy broadcasting",
            ],
            "resources": [
                {"title": "Pandas Official 10-Minute Guide", "url": "https://pandas.pydata.org/docs/user_guide/10min.html"},
            ],
            "mini_project": "Clean and analyze a messy real-world CSV dataset, producing summary statistics and feature-engineered columns.",
        },
    },
    {
        "uri": "custom://tech/data-visualization",
        "preferred_label": "Data Visualization & BI",
        "alt_labels": ["matplotlib", "seaborn", "power bi", "tableau", "data visualization", "dashboards"],
        "skill_type": "skill/competence",
        "description": "Designing clear analytical charts, interactive dashboards, and executive KPI visuals using Python plotting libraries or BI tools.",
        "role_keywords": ["data scientist", "analyst", "statistician"],
        "relation_type": "essential",
        "guide": {
            "estimated_hours": 6,
            "checklist": [
                "Build distribution, correlation, and time-series plots in Matplotlib/Seaborn",
                "Design interactive KPI dashboards with filters in Power BI or Streamlit",
                "Choose appropriate chart encodings to communicate business insights clearly",
            ],
            "resources": [
                {"title": "Seaborn Official Tutorial", "url": "https://seaborn.pydata.org/tutorial.html"},
            ],
            "mini_project": "Build an interactive 4-chart exploratory dashboard highlighting key trends and anomalies from a public dataset.",
        },
    },
    {
        "uri": "custom://tech/relational-databases",
        "preferred_label": "Relational Databases (PostgreSQL)",
        "alt_labels": ["postgresql", "mysql", "database design", "rdbms", "indexing", "normalization"],
        "skill_type": "knowledge",
        "description": "Designing normalized relational schemas, writing complex joins/window functions, and optimizing query performance with indexes.",
        "role_keywords": ["software", "developer", "programmer", "data scientist", "analyst", "database", "engineer"],
        "relation_type": "essential",
        "guide": {
            "estimated_hours": 8,
            "checklist": [
                "Design normalized 3NF tables with primary/foreign keys and constraints",
                "Write CTEs, window functions (ROW_NUMBER, RANK), and multi-table JOIN queries",
                "Inspect query execution plans with EXPLAIN ANALYZE and add B-tree indexes",
            ],
            "resources": [
                {"title": "PostgreSQL Official Tutorial", "url": "https://www.postgresql.org/docs/current/tutorial.html"},
            ],
            "mini_project": "Model a multi-table application schema in PostgreSQL and optimize slow analytical queries using indexes and CTEs.",
        },
    },
    {
        "uri": "custom://tech/dsa",
        "preferred_label": "Data Structures & Algorithms",
        "alt_labels": ["dsa", "algorithms", "data structures", "time complexity", "big o"],
        "skill_type": "knowledge",
        "description": "Core algorithmic problem-solving using arrays, hash maps, trees, graphs, sorting, dynamic programming, and Big-O complexity analysis.",
        "role_keywords": ["software", "developer", "programmer", "engineer"],
        "relation_type": "essential",
        "guide": {
            "estimated_hours": 15,
            "checklist": [
                "Master arrays, hash maps, two-pointers, sliding window, and stack/queue patterns",
                "Implement binary search, tree traversals (BFS/DFS), and graph shortest-path algorithms",
                "Analyze time and space complexity (Big-O) for every solution",
            ],
            "resources": [
                {"title": "NeetCode Roadmap", "url": "https://neetcode.io/roadmap"},
            ],
            "mini_project": "Solve 30 curated problems across arrays, hash maps, trees, and graphs with documented Big-O analysis.",
        },
    },
    {
        "uri": "custom://tech/rest-apis",
        "preferred_label": "REST APIs",
        "alt_labels": ["rest api", "restful web services", "http apis", "fastapi", "openapi"],
        "skill_type": "knowledge",
        "description": "Architectural style for designing stateless HTTP endpoints using JSON payloads, proper status codes, and OpenAPI schemas.",
        "role_keywords": ["software", "developer", "programmer", "web", "engineer"],
        "relation_type": "essential",
        "guide": {
            "estimated_hours": 6,
            "checklist": [
                "Design resource-oriented endpoints with GET, POST, PATCH, and DELETE methods",
                "Validate request/response payloads with Pydantic or JSON Schema",
                "Implement pagination, filtering, authentication headers, and proper HTTP status codes",
            ],
            "resources": [
                {"title": "FastAPI Official Tutorial", "url": "https://fastapi.tiangolo.com/tutorial/"},
            ],
            "mini_project": "Build and document a CRUD REST API with Pydantic validation, error handling, and Swagger UI.",
        },
    },
    {
        "uri": "custom://tech/docker",
        "preferred_label": "Docker",
        "alt_labels": ["containers", "containerisation", "dockerfile", "docker compose"],
        "skill_type": "skill/competence",
        "description": "Containerization platform for packaging applications and dependencies into reproducible, portable runtime images.",
        "role_keywords": ["software", "developer", "engineer", "data scientist", "administrator"],
        "relation_type": "optional",
        "guide": {
            "estimated_hours": 8,
            "checklist": [
                "Write multi-stage Dockerfiles for Python/FastAPI and Node/React services",
                "Manage container networking, volumes, and environment variables",
                "Orchestrate multi-container stacks (API + PostgreSQL) with Docker Compose",
            ],
            "resources": [
                {"title": "Docker Official Getting Started Guide", "url": "https://docs.docker.com/get-started/"},
            ],
            "mini_project": "Containerize a FastAPI + PostgreSQL backend using docker-compose.yml with persistent volume storage.",
        },
    },
    {
        "uri": "custom://tech/cicd",
        "preferred_label": "CI/CD Pipelines",
        "alt_labels": ["ci/cd", "continuous integration", "continuous deployment", "github actions"],
        "skill_type": "skill/competence",
        "description": "Automated build, testing, and deployment workflows that validate code changes before production release.",
        "role_keywords": ["software", "developer", "engineer"],
        "relation_type": "optional",
        "guide": {
            "estimated_hours": 6,
            "checklist": [
                "Configure automated linting and pytest/unit-test workflows on every push",
                "Manage encrypted repository secrets and environment variables",
                "Automate Docker image builds on tagged releases",
            ],
            "resources": [
                {"title": "GitHub Actions Quickstart", "url": "https://docs.github.com/en/actions/quickstart"},
            ],
            "mini_project": "Build a GitHub Actions workflow that runs pytest and builds a Docker image automatically on every Pull Request.",
        },
    },
    {
        "uri": "custom://tech/pytorch",
        "preferred_label": "PyTorch",
        "alt_labels": ["pytorch", "deep learning framework", "neural network training"],
        "skill_type": "skill/competence",
        "description": "Deep learning framework for tensor computation, automatic differentiation, and training neural network architectures.",
        "role_keywords": ["data scientist", "machine learning", "artificial intelligence", "statistician"],
        "relation_type": "optional",
        "guide": {
            "estimated_hours": 12,
            "checklist": [
                "Master tensor operations, broadcasting, GPU device placement, and autograd",
                "Build custom Dataset, DataLoader, and nn.Module training loops",
                "Evaluate validation loss, save model checkpoints, and run inference",
            ],
            "resources": [
                {"title": "PyTorch Official 60-Minute Blitz", "url": "https://pytorch.org/tutorials/beginner/deep_learning_60min_blitz.html"},
            ],
            "mini_project": "Train a tabular or text classifier in PyTorch with early stopping and export saved weights.",
        },
    },
]

CUSTOM_PREREQUISITES = [
    ("custom://tech/git", "custom://tech/github"),
    ("custom://tech/github", "custom://tech/cicd"),
    ("custom://tech/git", "custom://tech/docker"),
    ("custom://tech/pandas-numpy", "custom://tech/data-visualization"),
    ("custom://tech/relational-databases", "custom://tech/rest-apis"),
]


def _link_skill_to_roles(db, skill_uri: str, role_keywords: list[str], relation_type: str, occupations: list[Occupation]) -> int:
    linked = 0
    for occ in occupations:
        title_lower = occ.preferred_label.lower()
        if any(kw in title_lower for kw in role_keywords):
            exists_rel = (
                db.query(OccupationSkill)
                .filter_by(occupation_uri=occ.uri, skill_uri=skill_uri)
                .first()
            )
            if not exists_rel:
                db.add(
                    OccupationSkill(
                        occupation_uri=occ.uri,
                        skill_uri=skill_uri,
                        relation_type=relation_type,
                    )
                )
                linked += 1
    return linked


def main() -> None:
    if not EMBEDDINGS_PATH.exists():
        raise FileNotFoundError(f"Embeddings file not found at {EMBEDDINGS_PATH}")

    db = SessionLocal()
    try:
        occupations = db.query(Occupation).all()

        # 1. Remove accidental 'Maltego' curated guide if present
        maltego = db.query(Skill).filter(Skill.preferred_label == "Maltego").first()
        if maltego:
            db.query(SkillCuratedGuide).filter_by(skill_uri=maltego.uri).delete()

        # 2. Ensure existing ESCO curated skills are linked to matching tech roles in occupation_skills
        for label, (keywords, rel_type) in EXISTING_ESCO_ROLE_LINKS.items():
            skill = db.query(Skill).filter(Skill.preferred_label == label).first()
            if skill:
                added_links = _link_skill_to_roles(db, skill.uri, keywords, rel_type, occupations)
                print(f"Verified ESCO links for '{label}': +{added_links} new role links")

        # 3. Insert & link custom developer/data skills
        embeddings = np.load(EMBEDDINGS_PATH).astype(np.float32)
        max_db_idx = db.query(func.max(Skill.embedding_idx)).scalar()
        next_idx = max(int(max_db_idx or -1) + 1, embeddings.shape[0])

        if next_idx > embeddings.shape[0]:
            pad = np.zeros((next_idx - embeddings.shape[0], embeddings.shape[1]), dtype=np.float32)
            embeddings = np.vstack([embeddings, pad])

        embedder = SentenceTransformer(EMBEDDING_MODEL)
        new_vectors: list[np.ndarray] = []

        for item in CUSTOM_TECH_SKILLS:
            existing = db.query(Skill).filter(Skill.uri == item["uri"]).first()
            if existing:
                added_links = _link_skill_to_roles(
                    db, item["uri"], item["role_keywords"], item["relation_type"], occupations
                )
                print(f"Updated links for '{item['preferred_label']}': +{added_links} new role links")
                continue

            text_for_embedding = f"{item['preferred_label']}: {item['description']}"
            vec = embedder.encode(
                text_for_embedding,
                convert_to_numpy=True,
                normalize_embeddings=True,
            ).astype(np.float32)

            skill = Skill(
                uri=item["uri"],
                preferred_label=item["preferred_label"],
                alt_labels=item["alt_labels"],
                skill_type=item["skill_type"],
                description=item["description"],
                embedding_idx=next_idx,
            )
            db.add(skill)
            db.flush()

            guide_data = item.get("guide")
            if guide_data:
                db.add(
                    SkillCuratedGuide(
                        skill_uri=item["uri"],
                        estimated_hours=guide_data["estimated_hours"],
                        checklist=guide_data["checklist"],
                        resources=guide_data["resources"],
                        mini_project=guide_data["mini_project"],
                    )
                )

            linked = _link_skill_to_roles(
                db, item["uri"], item["role_keywords"], item["relation_type"], occupations
            )
            new_vectors.append(vec)
            next_idx += 1
            print(f"Added '{item['preferred_label']}' (linked to {linked} roles)")

        for src_uri, tgt_uri in CUSTOM_PREREQUISITES:
            exists_edge = (
                db.query(SkillPrerequisite)
                .filter_by(source_skill_uri=src_uri, target_skill_uri=tgt_uri)
                .first()
            )
            if not exists_edge:
                db.add(
                    SkillPrerequisite(
                        source_skill_uri=src_uri,
                        target_skill_uri=tgt_uri,
                        edge_source="curated",
                    )
                )

        if new_vectors:
            backup_path = EMBEDDINGS_PATH.with_suffix(".npy.bak")
            shutil.copy2(EMBEDDINGS_PATH, backup_path)
            updated_embeddings = np.vstack([embeddings, np.vstack(new_vectors)])
            np.save(EMBEDDINGS_PATH, updated_embeddings)

        db.commit()
        print("All tech skills and role links updated successfully!")
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()