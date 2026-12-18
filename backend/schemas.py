"""Pydantic request and response schemas."""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator


VALID_ROUNDS = {"L1", "L2", "L3", "L4", "HR"}
ModeLiteral = Literal["Ultrafast", "Reasoning", "Research"]


class AuthRegisterRequest(BaseModel):
    """Account registration payload."""

    username: str = Field(..., min_length=2, max_length=100)
    display_name: Optional[str] = Field(default=None, max_length=120)
    password: str = Field(..., min_length=4, max_length=128)


class AuthLoginRequest(BaseModel):
    """Account login payload."""

    username: str = Field(..., min_length=2, max_length=100)
    password: str = Field(..., min_length=1, max_length=128)


class UserResponse(BaseModel):
    """Public user representation."""

    id: str
    username: str
    display_name: str
    created_at: datetime


class AuthResponse(BaseModel):
    """Authentication response containing JWT token and user profile."""

    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class InterviewCreateRequest(BaseModel):
    """Start Interview modal submission payload."""

    full_name: str = Field(..., min_length=1, max_length=150)
    attended_by: str = Field(..., min_length=1, max_length=150)
    company: str = Field(..., min_length=1, max_length=150)
    interview_round: str = Field(..., min_length=1, max_length=30)

    @field_validator("full_name", "attended_by", "company")
    @classmethod
    def strip_non_empty(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Field cannot be empty.")
        return cleaned

    @field_validator("interview_round")
    @classmethod
    def validate_round(cls, v: str) -> str:
        cleaned = v.strip()
        if cleaned not in VALID_ROUNDS:
            raise ValueError("Interview round must be one of L1, L2, L3, L4, HR.")
        return cleaned


class InterviewUpdateRequest(BaseModel):
    """Update live transcript or elapsed duration for an interview."""

    transcript: Optional[str] = None
    duration_seconds: Optional[int] = Field(default=None, ge=0)


class DocumentResponse(BaseModel):
    """Metadata and extracted text for an uploaded context document."""

    id: str
    filename: str
    file_type: str
    char_count: int
    preview: str
    content_text: str = ""
    created_at: datetime


class AnswerResponse(BaseModel):
    """Serialized AI answer record."""

    id: str
    question: str
    question_number: int = 1
    mode: str
    model_used: str
    source: str
    reasoning_text: str
    answer_text: str
    keywords: list[str] = Field(default_factory=list)
    latency_ms: int
    created_at: datetime


class InterviewSummaryResponse(BaseModel):
    """Compact session summary for History drawer."""

    id: str
    full_name: str
    attended_by: str
    company: str
    interview_round: str
    duration_seconds: int
    answer_count: int
    document_count: int
    transcript_preview: str
    created_at: datetime
    updated_at: datetime


class InterviewDetailResponse(BaseModel):
    """Full session state including transcript, documents, and answers."""

    id: str
    full_name: str
    attended_by: str
    company: str
    interview_round: str
    transcript: str
    duration_seconds: int
    created_at: datetime
    updated_at: datetime
    documents: list[DocumentResponse]
    answers: list[AnswerResponse]


class GenerateAnswerRequest(BaseModel):
    """Request to generate an AI answer via Groq."""

    interview_id: str
    mode: ModeLiteral = "Ultrafast"
    transcript: str = ""
    full_transcript: Optional[str] = None
    question: str = ""
    question_number: Optional[int] = Field(default=None, ge=1)
    source: Literal["transcript", "question"] = "transcript"
