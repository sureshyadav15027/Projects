"""Interview session management, context upload, history, and export endpoints."""

import json

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import PlainTextResponse
from sqlalchemy import desc, or_, select
from sqlalchemy.orm import Session, selectinload

from backend.auth import get_current_user
from backend.config import get_settings
from backend.database import get_db
from backend.models import AnswerRecord, ContextDocument, InterviewSession, User
from backend.schemas import (
    AnswerResponse,
    DocumentResponse,
    InterviewCreateRequest,
    InterviewDetailResponse,
    InterviewSummaryResponse,
    InterviewUpdateRequest,
)
from backend.services.document_parser import extract_document_text

router = APIRouter(prefix="/api/interviews", tags=["interviews"])


def _get_owned_session(db: Session, interview_id: str, user_id: str) -> InterviewSession:
    stmt = (
        select(InterviewSession)
        .options(selectinload(InterviewSession.documents), selectinload(InterviewSession.answers))
        .where(InterviewSession.id == interview_id, InterviewSession.user_id == user_id)
    )
    session_obj = db.scalar(stmt)
    if not session_obj:
        raise HTTPException(status_code=404, detail="Interview session not found.")
    return session_obj


def _doc_to_schema(doc: ContextDocument) -> DocumentResponse:
    preview = doc.content_text[:180].replace("\n", " ").strip()
    if len(doc.content_text) > 180:
        preview += "..."
    return DocumentResponse(
        id=doc.id,
        filename=doc.filename,
        file_type=doc.file_type,
        char_count=doc.char_count,
        preview=preview,
        content_text=doc.content_text,
        created_at=doc.created_at,
    )


def _parse_keywords(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        data = json.loads(raw)
        if isinstance(data, list):
            return [str(x) for x in data if x]
    except json.JSONDecodeError:
        pass
    return []


def _answer_to_schema(ans: AnswerRecord) -> AnswerResponse:
    return AnswerResponse(
        id=ans.id,
        question=ans.question,
        question_number=getattr(ans, "question_number", 1) or 1,
        mode=ans.mode,
        model_used=ans.model_used,
        source=ans.source,
        reasoning_text=ans.reasoning_text,
        answer_text=ans.answer_text,
        keywords=_parse_keywords(getattr(ans, "keywords_json", "[]")),
        latency_ms=ans.latency_ms,
        created_at=ans.created_at,
    )


def _detail_to_schema(item: InterviewSession) -> InterviewDetailResponse:
    return InterviewDetailResponse(
        id=item.id,
        full_name=item.full_name,
        attended_by=item.attended_by,
        company=item.company,
        interview_round=item.interview_round,
        transcript=item.transcript,
        duration_seconds=item.duration_seconds,
        created_at=item.created_at,
        updated_at=item.updated_at,
        documents=[_doc_to_schema(d) for d in item.documents],
        answers=[_answer_to_schema(a) for a in item.answers],
    )


@router.get("", response_model=list[InterviewSummaryResponse])
def list_interviews(
    q: str = Query(default="", max_length=120),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[InterviewSummaryResponse]:
    """List saved interview sessions for the current user, optionally filtered by search query."""
    stmt = (
        select(InterviewSession)
        .options(selectinload(InterviewSession.documents), selectinload(InterviewSession.answers))
        .where(InterviewSession.user_id == current_user.id)
    )
    term = q.strip()
    if term:
        like_term = f"%{term}%"
        stmt = stmt.where(
            or_(
                InterviewSession.full_name.ilike(like_term),
                InterviewSession.attended_by.ilike(like_term),
                InterviewSession.company.ilike(like_term),
                InterviewSession.interview_round.ilike(like_term),
                InterviewSession.transcript.ilike(like_term),
            )
        )
    stmt = stmt.order_by(desc(InterviewSession.updated_at))
    rows = db.scalars(stmt).all()

    summaries: list[InterviewSummaryResponse] = []
    for row in rows:
        preview = row.transcript.strip().replace("\n", " ")[:140]
        if len(row.transcript.strip()) > 140:
            preview += "..."
        summaries.append(
            InterviewSummaryResponse(
                id=row.id,
                full_name=row.full_name,
                attended_by=row.attended_by,
                company=row.company,
                interview_round=row.interview_round,
                duration_seconds=row.duration_seconds,
                answer_count=len(row.answers),
                document_count=len(row.documents),
                transcript_preview=preview,
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
        )
    return summaries


@router.post("", response_model=InterviewDetailResponse, status_code=status.HTTP_201_CREATED)
def create_interview(
    payload: InterviewCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> InterviewDetailResponse:
    """Initialize a new interview session from the Start Interview modal."""
    session_obj = InterviewSession(
        user_id=current_user.id,
        full_name=payload.full_name,
        attended_by=payload.attended_by,
        company=payload.company,
        interview_round=payload.interview_round,
    )
    db.add(session_obj)
    db.commit()
    db.refresh(session_obj)
    return _detail_to_schema(session_obj)


@router.get("/{interview_id}", response_model=InterviewDetailResponse)
def get_interview(
    interview_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> InterviewDetailResponse:
    """Retrieve full details for a single interview session."""
    session_obj = _get_owned_session(db, interview_id, current_user.id)
    return _detail_to_schema(session_obj)


@router.patch("/{interview_id}", response_model=InterviewDetailResponse)
def update_interview(
    interview_id: str,
    payload: InterviewUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> InterviewDetailResponse:
    """Update live transcript or elapsed duration for an interview session."""
    session_obj = _get_owned_session(db, interview_id, current_user.id)
    if payload.transcript is not None:
        session_obj.transcript = payload.transcript
    if payload.duration_seconds is not None:
        session_obj.duration_seconds = payload.duration_seconds
    db.commit()
    db.refresh(session_obj)
    return _detail_to_schema(session_obj)


@router.post("/{interview_id}/documents", response_model=DocumentResponse, status_code=status.HTTP_201_CREATED)
async def upload_document(
    interview_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentResponse:
    """Upload and parse a resume, job description, or reference document."""
    session_obj = _get_owned_session(db, interview_id, current_user.id)
    settings = get_settings()

    raw_bytes = await file.read()
    if len(raw_bytes) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds the {settings.max_upload_mb} MB size limit.",
        )

    filename = (file.filename or "document.txt").strip()
    try:
        content_text, file_type = extract_document_text(filename, raw_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    doc = ContextDocument(
        interview_id=session_obj.id,
        filename=filename,
        file_type=file_type,
        content_text=content_text,
        char_count=len(content_text),
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return _doc_to_schema(doc)


@router.delete("/{interview_id}/documents/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    interview_id: str,
    doc_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """Delete an uploaded context document from an interview session."""
    session_obj = _get_owned_session(db, interview_id, current_user.id)
    doc = db.scalar(
        select(ContextDocument).where(
            ContextDocument.id == doc_id,
            ContextDocument.interview_id == session_obj.id,
        )
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    db.delete(doc)
    db.commit()


@router.get("/{interview_id}/export")
def export_interview(
    interview_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PlainTextResponse:
    """Export interview transcript, metadata, and generated Q&A as plain text."""
    session_obj = _get_owned_session(db, interview_id, current_user.id)
    mins, secs = divmod(session_obj.duration_seconds, 60)

    lines = [
        "INTERVIEW LIVE COPILOT — SESSION EXPORT",
        "=" * 48,
        f"Candidate:       {session_obj.full_name}",
        f"Attended By:     {session_obj.attended_by}",
        f"Company:         {session_obj.company}",
        f"Interview Round: {session_obj.interview_round}",
        f"Duration:        {mins:02d}:{secs:02d}",
        f"Created (UTC):   {session_obj.created_at.isoformat()}",
        "",
        "UPLOADED CONTEXT DOCUMENTS",
        "-" * 48,
    ]
    if session_obj.documents:
        for doc in session_obj.documents:
            lines.append(f"- {doc.filename} ({doc.file_type.upper()}, {doc.char_count} chars)")
    else:
        lines.append("(None)")

    lines.extend(["", "LIVE TRANSCRIPT", "-" * 48, session_obj.transcript.strip() or "(Empty)", ""])
    lines.extend(["GENERATED AI ANSWERS", "-" * 48])

    if session_obj.answers:
        for idx, ans in enumerate(reversed(session_obj.answers), start=1):
            lines.extend(
                [
                    f"[{idx}] {ans.mode} ({ans.model_used}, {ans.latency_ms} ms)",
                    f"Question: {ans.question}",
                    "",
                    ans.answer_text,
                    "",
                    "-" * 32,
                ]
            )
    else:
        lines.append("(No generated answers)")

    safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in session_obj.full_name)
    safe_company = "".join(c if c.isalnum() or c in "-_" else "_" for c in session_obj.company)
    filename = f"interview_{safe_name}_{safe_company}_{session_obj.interview_round}.txt"

    return PlainTextResponse(
        content="\n".join(lines),
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.delete("/{interview_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_interview(
    interview_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """Delete an interview session and all associated documents and answers."""
    session_obj = _get_owned_session(db, interview_id, current_user.id)
    db.delete(session_obj)
    db.commit()
