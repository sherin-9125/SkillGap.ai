import sys
from pathlib import Path
from sqlalchemy import func, or_
from sqlalchemy.dialects.postgresql import insert

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.database import SessionLocal
from app.models import Skill, SkillCuratedGuide, SkillPrerequisite

CURATED_SKILLS = [
    {
        "search_terms": ["Python (computer programming)", "Python"],
        "estimated_hours": 14,
        "checklist": [
            "Master core data structures (lists, dicts, sets, comprehensions) and functions",
            "Write modular scripts using virtual environments, file I/O, and exception handling",
            "Analyze and transform tabular datasets with NumPy and Pandas",
        ],
        "resources": [
            {"title": "Kaggle Learn: Python", "url": "https://www.kaggle.com/learn/python"},
            {"title": "Official Python Tutorial", "url": "https://docs.python.org/3/tutorial/"},
        ],
        "mini_project": "Build a CLI log analyzer that parses CSV/JSON server logs and outputs summary latency metrics.",
    },
    {
        "search_terms": ["SQL", "structured query language"],
        "estimated_hours": 10,
        "checklist": [
            "Write multi-table INNER/LEFT JOINs, GROUP BY aggregations, and HAVING filters",
            "Use CTEs (WITH clauses) and window functions (ROW_NUMBER, RANK, LAG)",
            "Design normalized tables with primary/foreign keys and B-tree indexes",
        ],
        "resources": [
            {"title": "Kaggle Learn: Intro to SQL", "url": "https://w ww.kaggle.com/learn/intro-to-sql"},
            {"title": "PostgreSQL Documentation", "url": "https://www.postgresql.org/docs/current/tutorial.html"},
        ],
        "mini_project": "Design a 4-table e-commerce schema in PostgreSQL and write cohort retention queries.",
    },
    {
        "search_terms": ["statistics"],
        "estimated_hours": 12,
        "checklist": [
            "Compute and interpret mean, median, variance, IQR, and probability distributions",
            "Run hypothesis tests (t-test, chi-square) and interpret p-values and confidence intervals",
            "Identify correlation vs. causation and detect multicollinearity",
        ],
        "resources": [
            {"title": "StatQuest: Statistics Fundamentals", "url": "https://statquest.org/video-index/"},
        ],
        "mini_project": "Run an A/B test statistical significance report on an e-commerce conversion dataset.",
    },
    {
        "search_terms": ["machine learning"],
        "estimated_hours": 20,
        "checklist": [
            "Split train/validation/test sets without data leakage using Scikit-learn pipelines",
            "Train and compare linear models, random forests, and gradient boosting (XGBoost/LightGBM)",
            "Evaluate models with precision/recall, ROC-AUC, F1, and RMSE",
        ],
        "resources": [
            {"title": "Kaggle Learn: Intro to Machine Learning", "url": "https://www.kaggle.com/learn/intro-to-machine-learning"},
            {"title": "Scikit-Learn User Guide", "url": "https://scikit-learn.org/stable/user_guide.html"},
        ],
        "mini_project": "Build an end-to-end churn prediction pipeline with cross-validation and feature importance plots.",
    },
    {
        "search_terms": ["deep learning"],
        "estimated_hours": 24,
        "checklist": [
            "Understand tensors, forward/backward propagation, loss functions, and Adam optimization",
            "Train multi-layer perceptrons and CNN/Transformer architectures in PyTorch",
            "Apply dropout, batch normalization, and learning-rate scheduling to prevent overfitting",
        ],
        "resources": [
            {"title": "PyTorch Official Tutorials", "url": "https://pytorch.org/tutorials/"},
            {"title": "Fast.ai Practical Deep Learning", "url": "https://course.fast.ai/"},
        ],
        "mini_project": "Fine-tune a pretrained Transformer or ResNet model in PyTorch and log validation curves.",
    },
    {
        "search_terms": ["data mining"],
        "estimated_hours": 12,
        "checklist": [
            "Perform exploratory data analysis (EDA), missing-value imputation, and outlier detection",
            "Engineer domain features, target encodings, and scaling transformations",
            "Apply clustering (K-Means, DBSCAN) and dimensionality reduction (PCA)",
        ],
        "resources": [
            {"title": "Kaggle Learn: Feature Engineering", "url": "https://www.kaggle.com/learn/feature-engineering"},
        ],
        "mini_project": "Segment customers using K-Means + PCA and summarize actionable persona profiles.",
    },
    {
        "search_terms": ["Git"],
        "estimated_hours": 4,
        "checklist": [
            "Initialize repositories, stage clean atomic commits, and write clear commit messages",
            "Create feature branches, open pull requests, and resolve merge conflicts cleanly",
            "Configure .gitignore to keep secrets, venvs, and large binaries out of version control",
        ],
        "resources": [
            {"title": "Pro Git Book (Free)", "url": "https://git-scm.com/book/en/v2"},
        ],
        "mini_project": "Maintain a structured feature-branch workflow with PR descriptions on GitHub.",
    },
    {
        "search_terms": ["Docker"],
        "estimated_hours": 8,
        "checklist": [
            "Write multi-stage Dockerfiles to package Python/Node services cleanly",
            "Manage environment variables, volumes, and port mappings",
            "Orchestrate multi-container stacks (API + PostgreSQL) using docker-compose",
        ],
        "resources": [
            {"title": "Docker Get Started Guide", "url": "https://docs.docker.com/get-started/"},
        ],
        "mini_project": "Containerize a FastAPI + PostgreSQL service with a single docker-compose.yml.",
    },
    {
        "search_terms": ["cloud computing"],
        "estimated_hours": 12,
        "checklist": [
            "Understand IAM permissions, VPC networking, and object storage buckets",
            "Deploy containerized web APIs to managed compute services",
            "Configure health checks, logging, and environment secrets in production",
        ],
        "resources": [
            {"title": "AWS Cloud Practitioner Essentials", "url": "https://explore.skillbuilder.aws/"},
        ],
        "mini_project": "Deploy a containerized REST API with managed database connectivity and health monitoring.",
    },
    {
        "search_terms": ["natural language processing"],
        "estimated_hours": 16,
        "checklist": [
            "Tokenize text and apply subword tokenizers (BPE/WordPiece)",
            "Extract named entities (NER) and compute dense sentence embeddings",
            "Build semantic search using cosine similarity over normalized vectors",
        ],
        "resources": [
            {"title": "Hugging Face NLP Course", "url": "https://huggingface.co/learn/nlp-course"},
        ],
        "mini_project": "Build a resume-to-job semantic matcher using Sentence-Transformers and cosine similarity.",
    },
]

CURATED_EDGES = [
    ("Python", "machine learning"),
    ("statistics", "machine learning"),
    ("SQL", "data mining"),
    ("Python", "data mining"),
    ("machine learning", "deep learning"),
    ("Python", "natural language processing"),
    ("machine learning", "natural language processing"),
    ("Git", "Docker"),
    ("Docker", "cloud computing"),
]


def resolve_skill_uri(db, search_terms: list[str]) -> Skill | None:
    for term in search_terms:
        # 1. Exact case-insensitive match first
        exact = (
            db.query(Skill)
            .filter(func.lower(Skill.preferred_label) == term.lower())
            .first()
        )
        if exact:
            return exact

    # 2. Fallback to partial match on preferred_label or alt_labels
    for term in search_terms:
        pattern = f"%{term}%"
        partial = (
            db.query(Skill)
            .filter(
                or_(
                    Skill.preferred_label.ilike(pattern),
                    func.array_to_string(Skill.alt_labels, " ").ilike(pattern),
                )
            )
            .order_by(func.length(Skill.preferred_label).asc())
            .first()
        )
        if partial:
            return partial
    return None


def main():
    db = SessionLocal()
    try:
        resolved_by_key: dict[str, Skill] = {}
        seeded_guides = 0

        print("1/2 Seeding Tier 1 curated skill guides...")
        for item in CURATED_SKILLS:
            skill = resolve_skill_uri(db, item["search_terms"])
            if not skill:
                print(f"    [Skip] No ESCO match found for {item['search_terms']}")
                continue

            primary_key = item["search_terms"][-1]
            resolved_by_key[primary_key] = skill

            stmt = insert(SkillCuratedGuide).values(
                skill_uri=skill.uri,
                estimated_hours=item["estimated_hours"],
                checklist=item["checklist"],
                resources=item["resources"],
                mini_project=item["mini_project"],
            )
            stmt = stmt.on_conflict_do_update(
                index_elements=["skill_uri"],
                set_={
                    "estimated_hours": stmt.excluded.estimated_hours,
                    "checklist": stmt.excluded.checklist,
                    "resources": stmt.excluded.resources,
                    "mini_project": stmt.excluded.mini_project,
                },
            )
            db.execute(stmt)
            seeded_guides += 1
            print(f"    -> Seeded Tier 1 guide: {skill.preferred_label} ({item['estimated_hours']}h)")

        db.commit()

        print("2/2 Seeding curated prerequisite DAG edges...")
        seeded_edges = 0
        for src_key, dst_key in CURATED_EDGES:
            src_skill = resolved_by_key.get(src_key)
            dst_skill = resolved_by_key.get(dst_key)
            if not src_skill or not dst_skill or src_skill.uri == dst_skill.uri:
                continue

            edge_stmt = insert(SkillPrerequisite).values(
                source_skill_uri=src_skill.uri,
                target_skill_uri=dst_skill.uri,
                edge_source="curated",
            )
            edge_stmt = edge_stmt.on_conflict_do_nothing(
                index_elements=["source_skill_uri", "target_skill_uri"]
            )
            db.execute(edge_stmt)
            seeded_edges += 1
            print(f"    -> Edge: {src_skill.preferred_label}  ==>  {dst_skill.preferred_label}")

        db.commit()
        print(f"Done! Seeded {seeded_guides} Tier 1 guides and {seeded_edges} curated DAG edges.")
    finally:
        db.close()


if __name__ == "__main__":
    main()