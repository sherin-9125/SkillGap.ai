from datetime import datetime
from uuid import UUID
from pydantic import BaseModel, Field


class VerifiedSkillItem(BaseModel):
    skill_uri: str
    preferred_label: str | None = None
    credit: float = Field(default=1.0, ge=0.0, le=1.0)


class GenerateRoadmapRequest(BaseModel):
    target_role_1: str
    target_role_2: str | None = None
    verified_skills: list[VerifiedSkillItem] = Field(default_factory=list)
    jd_skill_uris: list[str] = Field(default_factory=list)


class ToggleSkillRequest(BaseModel):
    skill_uri: str


class FeedbackCreateRequest(BaseModel):
    occupation_uri: str
    is_helpful: bool
    peer_tip: str | None = Field(default=None, max_length=280)


class FeedbackResponse(BaseModel):
    id: int
    occupation_uri: str
    is_helpful: bool
    peer_tip: str | None
    created_at: datetime

    model_config = {"from_attributes": True}