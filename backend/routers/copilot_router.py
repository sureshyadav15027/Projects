"""Groq AI streaming answer generation and Whisper audio transcription endpoints."""

import json
import time
from typing import AsyncIterator

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from backend.auth import get_current_user
from backend.config import get_settings
from backend.database import SessionLocal, get_db
from backend.models import AnswerRecord, InterviewSession, User
from backend.schemas import AnswerResponse, GenerateAnswerRequest
from backend.services.groq_client import GroqServiceError, groq_client
from backend.services.hybrid_retriever import extract_answer_keywords, hybrid_retrieve
from backend.services.prompt_builder import (
    build_messages,
    derive_question_label,
    extract_latest_numbered_question,
)

router = APIRouter(prefix="/api/copilot", tags=["copilot"])


def _sse(event: str, payload: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(payload)}\n\n"


@router.get("/models")
async def get_models(current_user: User = Depends(get_current_user)) -> dict:
    """Return resolved Groq model candidates for each copilot mode."""
    settings = get_settings()
    ultrafast = await groq_client.resolve_models_for_mode("Ultrafast")
    reasoning = await groq_client.resolve_models_for_mode("Reasoning")
    research = await groq_client.resolve_models_for_mode("Research")
    return {
        "groq_configured": settings.has_groq_key,
        "whisper_model": settings.groq_whisper_model,
        "modes": {
            "Ultrafast": ultrafast[0] if ultrafast else "",
            "Reasoning": reasoning[0] if reasoning else "",
            "Research": research[0] if research else "",
        },
    }


@router.post("/transcribe")
async def transcribe_audio(
    file: UploadFile = File(...),
    interview_id: str | None = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Transcribe an audio segment using Groq Whisper."""
    audio_bytes = await file.read()
    if len(audio_bytes) < 512:
        return {"text": ""}

    hint_parts: list[str] = []
    if interview_id:
        session_obj = db.scalar(
            select(InterviewSession).where(
                InterviewSession.id == interview_id,
                InterviewSession.user_id == current_user.id,
            )
        )
        if session_obj:
            hint_parts.append(
                f"Technical interview for {session_obj.full_name} at {session_obj.company} ({session_obj.interview_round})."
            )
            if session_obj.transcript:
                hint_parts.append(session_obj.transcript[-140:])

    try:
        text = await groq_client.transcribe_audio(
            audio_bytes=audio_bytes,
            filename=file.filename or "chunk.wav",
            prompt_hint=" ".join(hint_parts),
        )
    except GroqServiceError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    return {"text": text}


@router.post("/answer")
async def stream_answer(
    payload: GenerateAnswerRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    """Generate and stream an AI interview answer via Server-Sent Events."""
    if not payload.transcript.strip() and not payload.question.strip():
        raise HTTPException(
            status_code=400,
            detail="Please record/paste a transcript or type a question first.",
        )

    stmt = (
        select(InterviewSession)
        .options(selectinload(InterviewSession.documents), selectinload(InterviewSession.answers))
        .where(
            InterviewSession.id == payload.interview_id,
            InterviewSession.user_id == current_user.id,
        )
    )
    session_obj = db.scalar(stmt)
    if not session_obj:
        raise HTTPException(status_code=404, detail="Interview session not found.")

    # Persist full session transcript when provided, while keeping prompt isolated to current question
    persisted_transcript = (
        payload.full_transcript if payload.full_transcript is not None else payload.transcript
    )
    if persisted_transcript and persisted_transcript != session_obj.transcript:
        session_obj.transcript = persisted_transcript
        db.commit()

    documents = [(d.filename, d.content_text) for d in session_obj.documents]
<<<<<<< HEAD
=======
    # Keep conversational memory in chronological order (Q1 -> Q2 -> ...)
    recent_qa = [(a.question, a.answer_text) for a in reversed(session_obj.answers[:6])]

    latest_num, _ = extract_latest_numbered_question(payload.transcript)
    question_number = payload.question_number or latest_num or (len(session_obj.answers) + 1)
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
    question_label = derive_question_label(payload.question, payload.transcript)

    retrieval = hybrid_retrieve(
        query=question_label,
        documents=documents,
        recent_qa=recent_qa,
        transcript=payload.transcript,
        top_k=3,
    )

    messages = build_messages(
        mode=payload.mode,
        full_name=session_obj.full_name,
        attended_by=session_obj.attended_by,
        company=session_obj.company,
        interview_round=session_obj.interview_round,
        transcript=payload.transcript,
        question=payload.question,
        documents=documents,
<<<<<<< HEAD
=======
        recent_qa=recent_qa,
        retrieved_chunks=retrieval.chunks,
        priority_keywords=retrieval.keywords,
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
    )

    session_id = session_obj.id
    mode = payload.mode
    source = payload.source
    initial_keywords = retrieval.keywords

    async def event_generator() -> AsyncIterator[str]:
        started = time.perf_counter()
        model_used = ""
        reasoning_parts: list[str] = []
        answer_parts: list[str] = []

        try:
            async for ev in groq_client.stream_answer(mode=mode, messages=messages):
                if ev.event_type == "meta":
                    model_used = ev.data.get("model", "")
                    yield _sse(
                        "meta",
                        {
                            "model": model_used,
                            "mode": mode,
                            "question": question_label,
                            "question_number": question_number,
                            "keywords": initial_keywords,
                        },
                    )
                elif ev.event_type == "reasoning":
                    txt = ev.data.get("text", "")
                    reasoning_parts.append(txt)
                    yield _sse("reasoning", {"text": txt})
                elif ev.event_type == "delta":
                    txt = ev.data.get("text", "")
                    answer_parts.append(txt)
                    yield _sse("delta", {"text": txt})

            full_answer = "".join(answer_parts).strip()
            full_reasoning = "".join(reasoning_parts).strip()
            latency_ms = int((time.perf_counter() - started) * 1000)

            if not full_answer and full_reasoning:
                full_answer = full_reasoning
                full_reasoning = ""

            if not full_answer:
                yield _sse("error", {"detail": "Model returned an empty response. Please try again."})
                return

            final_keywords = extract_answer_keywords(
                query=question_label,
                retrieved_keywords=initial_keywords,
                answer_text=full_answer,
            )

            with SessionLocal() as write_db:
                record = AnswerRecord(
                    interview_id=session_id,
                    question=question_label,
                    question_number=question_number,
                    mode=mode,
                    model_used=model_used or "groq",
                    source=source,
                    reasoning_text=full_reasoning,
                    answer_text=full_answer,
                    keywords_json=json.dumps(final_keywords),
                    latency_ms=latency_ms,
                )
                write_db.add(record)
                write_db.commit()
                write_db.refresh(record)

                saved = AnswerResponse(
                    id=record.id,
                    question=record.question,
                    question_number=record.question_number,
                    mode=record.mode,
                    model_used=record.model_used,
                    source=record.source,
                    reasoning_text=record.reasoning_text,
                    answer_text=record.answer_text,
                    keywords=final_keywords,
                    latency_ms=record.latency_ms,
                    created_at=record.created_at,
                )
                yield _sse("saved", saved.model_dump(mode="json"))

            yield _sse("done", {"latency_ms": latency_ms})

        except GroqServiceError as exc:
            yield _sse("error", {"detail": str(exc)})
        except Exception as exc:
            yield _sse("error", {"detail": f"Unexpected generation error: {exc}"})

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
