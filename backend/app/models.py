import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class JobDescription(Base):
    __tablename__ = "job_descriptions"

    id = Column(Integer, primary_key=True, index=True)
    target_role = Column(String(255), nullable=True)
    raw_text = Column(Text, nullable=False)
    extracted_skills = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class Occupation(Base):
    __tablename__ = "occupations"

    uri: Mapped[str] = mapped_column(String(255), primary_key=True)
    preferred_label: Mapped[str] = mapped_column(String(255), nullable=False)
    alt_labels: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    isco_group: Mapped[str | None] = mapped_column(String(32), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)

    skills: Mapped[list["OccupationSkill"]] = relationship(
        back_populates="occupation", cascade="all, delete-orphan"
    )

    __table_args__ = (
        Index("ix_occupations_preferred_label", "preferred_label"),
    )


class Skill(Base):
    __tablename__ = "skills"

    uri: Mapped[str] = mapped_column(String(255), primary_key=True)
    preferred_label: Mapped[str] = mapped_column(String(255), nullable=False)
    alt_labels: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list)
    skill_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    embedding_idx: Mapped[int] = mapped_column(Integer, unique=True, nullable=False)

    curated_guide: Mapped["SkillCuratedGuide | None"] = relationship(
        back_populates="skill", uselist=False
    )

    __table_args__ = (
        Index("ix_skills_preferred_label", "preferred_label"),
        Index("ix_skills_embedding_idx", "embedding_idx"),
    )


class OccupationSkill(Base):
    __tablename__ = "occupation_skills"

    occupation_uri: Mapped[str] = mapped_column(
        String(255), ForeignKey("occupations.uri", ondelete="CASCADE"), primary_key=True
    )
    skill_uri: Mapped[str] = mapped_column(
        String(255), ForeignKey("skills.uri", ondelete="CASCADE"), primary_key=True
    )
    relation_type: Mapped[str] = mapped_column(
        String(32), nullable=False
    )  # 'essential' or 'optional'

    occupation: Mapped["Occupation"] = relationship(back_populates="skills")
    skill: Mapped["Skill"] = relationship()


class SkillPrerequisite(Base):
    __tablename__ = "skill_prerequisites"

    source_skill_uri: Mapped[str] = mapped_column(
        String(255), ForeignKey("skills.uri", ondelete="CASCADE"), primary_key=True
    )
    target_skill_uri: Mapped[str] = mapped_column(
        String(255), ForeignKey("skills.uri", ondelete="CASCADE"), primary_key=True
    )
    edge_source: Mapped[str] = mapped_column(
        String(32), nullable=False, default="esco_broader"
    )  # 'esco_broader' or 'curated'


class SkillCuratedGuide(Base):
    __tablename__ = "skill_curated_guides"

    skill_uri: Mapped[str] = mapped_column(
        String(255), ForeignKey("skills.uri", ondelete="CASCADE"), primary_key=True
    )
    estimated_hours: Mapped[int] = mapped_column(Integer, nullable=False, default=8)
    checklist: Mapped[list] = mapped_column(JSONB, default=list)
    resources: Mapped[list] = mapped_column(JSONB, default=list)
    mini_project: Mapped[str | None] = mapped_column(Text, nullable=True)

    skill: Mapped["Skill"] = relationship(back_populates="curated_guide")


class UserRoadmap(Base):
    __tablename__ = "user_roadmaps"

    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    target_role_1: Mapped[str] = mapped_column(
        String(255), ForeignKey("occupations.uri", ondelete="RESTRICT"), nullable=False
    )
    target_role_2: Mapped[str | None] = mapped_column(
        String(255), ForeignKey("occupations.uri", ondelete="SET NULL"), nullable=True
    )
    verified_skills: Mapped[list] = mapped_column(JSONB, default=list)
    completed_skills: Mapped[dict] = mapped_column(JSONB, default=dict)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class RoadmapFeedback(Base):
    __tablename__ = "roadmap_feedback"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    occupation_uri: Mapped[str] = mapped_column(
        String(255), ForeignKey("occupations.uri", ondelete="CASCADE"), nullable=False
    )
    is_helpful: Mapped[bool] = mapped_column(Boolean, nullable=False)
    peer_tip: Mapped[str | None] = mapped_column(String(280), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )