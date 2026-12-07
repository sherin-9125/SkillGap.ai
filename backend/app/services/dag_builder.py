from urllib.parse import quote_plus
import networkx as nx
from sqlalchemy.orm import Session, joinedload
from app.models import Skill, SkillPrerequisite

MAX_DAG_NODES = 16


def _build_tier2_resources(skill_label: str) -> list[dict]:
    """Generates targeted search/tutorial links for Tier 2 skills without seeded guides."""
    encoded = quote_plus(f"{skill_label} tutorial documentation")
    kaggle_encoded = quote_plus(skill_label)
    return [
        {
            "title": f"Official Docs & Guides: {skill_label}",
            "url": f"https://www.google.com/search?q={encoded}",
            "type": "docs",
        },
        {
            "title": f"Hands-on Practice & Notebooks: {skill_label}",
            "url": f"https://www.kaggle.com/search?q={kaggle_encoded}",
            "type": "practice",
        },
    ]


def build_learning_roadmap(
    skill_matrix: list[dict],
    db: Session,
) -> dict:
    """
    Builds a focused, cycle-safe prerequisite DAG over Core job-ready skills
    using NetworkX, runs priority-aware topological sorting, and attaches Study Cards.
    """
    if not skill_matrix:
        return {
            "nodes": [],
            "edges": [],
            "total_nodes": 0,
            "remaining_nodes": 0,
            "unlocked_count": 0,
            "locked_count": 0,
        }

    # Build the primary roadmap around Core skills (and live JD priorities), capped at 16 steps
    roadmap_items = [
        item
        for item in skill_matrix
        if item["bucket"] == "core" or item.get("in_live_jd")
    ][:MAX_DAG_NODES]

    if not roadmap_items:
        roadmap_items = skill_matrix[:MAX_DAG_NODES]

    skill_map: dict[str, dict] = {item["skill_uri"]: item for item in roadmap_items}
    all_uris = set(skill_map.keys())

    db_skills = (
        db.query(Skill)
        .options(joinedload(Skill.curated_guide))
        .filter(Skill.uri.in_(all_uris))
        .all()
    )
    meta_by_uri = {s.uri: s for s in db_skills}

    prereq_edges = (
        db.query(SkillPrerequisite)
        .filter(
            SkillPrerequisite.source_skill_uri.in_(all_uris),
            SkillPrerequisite.target_skill_uri.in_(all_uris),
        )
        .all()
    )

    graph = nx.DiGraph()
    for uri in all_uris:
        graph.add_node(uri)

    for edge in prereq_edges:
        if edge.source_skill_uri != edge.target_skill_uri:
            graph.add_edge(
                edge.source_skill_uri,
                edge.target_skill_uri,
                edge_source=edge.edge_source,
            )

    while not nx.is_directed_acyclic_graph(graph):
        cycle = next(nx.simple_cycles(graph))
        graph.remove_edge(cycle[-1], cycle[0])

    def sort_key(uri: str) -> tuple:
        item = skill_map[uri]
        bucket_rank = 0 if item["bucket"] == "core" else 1
        return (
            bucket_rank,
            -item["weight"],
            item["remaining_hours"],
            item["preferred_label"].lower(),
        )

    ordered_uris = list(nx.lexicographical_topological_sort(graph, key=sort_key))

    nodes: list[dict] = []
    edges_out: list[dict] = [
        {
            "source": u,
            "target": v,
            "edge_source": data.get("edge_source", "esco_broader"),
        }
        for u, v, data in graph.edges(data=True)
    ]

    for step_idx, uri in enumerate(ordered_uris, start=1):
        item = skill_map[uri]
        db_skill = meta_by_uri.get(uri)
        guide = db_skill.curated_guide if db_skill else None

        prereq_uris = list(graph.predecessors(uri))
        unmet_prereqs = [
            {
                "skill_uri": p_uri,
                "preferred_label": skill_map[p_uri]["preferred_label"],
            }
            for p_uri in prereq_uris
            if skill_map[p_uri]["status"] != "matched"
        ]

        is_unlocked = len(unmet_prereqs) == 0

        if guide:
            study_card = {
                "tier": 1,
                "description": db_skill.description if db_skill else None,
                "checklist": guide.checklist or [],
                "resources": guide.resources or [],
                "mini_project": guide.mini_project,
            }
        else:
            desc = (
                db_skill.description
                if db_skill and db_skill.description
                else f"Build practical entry-level competency in {item['preferred_label']}."
            )
            study_card = {
                "tier": 2,
                "description": desc,
                "checklist": [
                    f"Master core fundamentals and syntax/concepts of {item['preferred_label']}",
                    f"Complete 2–3 hands-on exercises applying {item['preferred_label']}",
                    f"Add a working code/notebook example of {item['preferred_label']} to your GitHub portfolio",
                ],
                "resources": _build_tier2_resources(item["preferred_label"]),
                "mini_project": None,
            }

        nodes.append(
            {
                "step": step_idx,
                "skill_uri": uri,
                "preferred_label": item["preferred_label"],
                "bucket": item["bucket"],
                "status": item["status"],
                "is_completed": item["is_completed"],
                "is_unlocked": is_unlocked,
                "blocked_by": unmet_prereqs,
                "in_live_jd": item["in_live_jd"],
                "estimated_hours": item["estimated_hours"],
                "remaining_hours": item["remaining_hours"],
                "study_card": study_card,
            }
        )

    gap_nodes = [n for n in nodes if n["status"] != "matched"]

    return {
        "nodes": nodes,
        "edges": edges_out,
        "total_nodes": len(nodes),
        "remaining_nodes": len(gap_nodes),
        "unlocked_count": sum(1 for n in gap_nodes if n["is_unlocked"]),
        "locked_count": sum(1 for n in gap_nodes if not n["is_unlocked"]),
    }