"""Prompt construction for Ultrafast, Reasoning, and Research interview modes."""

import re
from typing import Iterable


_MODE_INSTRUCTIONS = {
    "Ultrafast": (
        "MODE: ULTRAFAST LIVE COPILOT.\n"
        "- Give an immediately speakable, high-signal answer optimized for live reading.\n"
        "- Start with a direct 1-2 sentence headline answer in confident first-person ('I...').\n"
        "- Follow with 3-5 crisp bullet points covering concrete specifics, metrics, or syntax.\n"
        "- Keep total length compact (~150-240 words) unless code is strictly asked for."
    ),
    "Reasoning": (
        "MODE: DEEP REASONING COPILOT.\n"
        "- Think deeply through architecture, edge cases, trade-offs, time/space complexity, or STAR details.\n"
        "- Structure cleanly:\n"
        "  1. **Direct Spoken Answer** (natural first-person summary to say first)\n"
        "  2. **Technical / Architectural Breakdown** (trade-offs, internals, edge cases, or code)\n"
        "  3. **Likely Follow-Up Question & Quick Response**\n"
        "- Ground experience claims strictly in the candidate's uploaded resume/context when provided."
    ),
    "Research": (
        "MODE: RESEARCH & COMPREHENSIVE COPILOT.\n"
        "- Deliver a thorough, authoritative reference answer tailored to the target company and round.\n"
        "- Include real-world production practices, comparisons of alternatives, concrete examples, "
        "and how to position the candidate's background.\n"
        "- Verify facts carefully; if company-specific details are not in context or live search results, "
        "clearly state general industry best practices without fabricating private facts."
    ),
}

_ROUND_FOCUS = {
    "L1": "Initial technical screening: emphasize fundamentals, clarity, clean code, and core concepts.",
    "L2": "Deep technical / practical engineering round: emphasize hands-on implementation, debugging, and trade-offs.",
    "L3": "Senior / system design round: emphasize scalability, reliability, architecture, and ownership.",
    "L4": "Staff / bar-raiser / leadership round: emphasize cross-team impact, strategic trade-offs, and mentoring.",
    "HR": "HR / behavioral / culture fit round: use STAR (Situation, Task, Action, Result), motivation, and collaboration.",
}


def derive_question_label(question: str, transcript: str) -> str:
    """Determine a concise display title for the question being answered."""
    q = (question or "").strip()
    if q:
        return q if len(q) <= 220 else q[:217] + "..."

    t = (transcript or "").strip()
    if not t:
        return "Live Interview Prompt"

    # Prefer the most recent sentence ending with '?' if present
    sentences = [s.strip() for s in re.split(r"(?<=[?!.\n])\s+", t) if s.strip()]
    for sentence in reversed(sentences):
        if "?" in sentence:
            return sentence if len(sentence) <= 220 else sentence[:217] + "..."

    tail = sentences[-1] if sentences else t
    return tail if len(tail) <= 220 else tail[:217] + "..."


def build_messages(
    *,
    mode: str,
    full_name: str,
    attended_by: str,
    company: str,
    interview_round: str,
    transcript: str,
    question: str,
    documents: Iterable[tuple[str, str]],
    recent_qa: Iterable[tuple[str, str]] = (),
) -> list[dict[str, str]]:
    """Build system and user messages tailored to the active interview session."""
    round_hint = _ROUND_FOCUS.get(interview_round, "General technical and behavioral interview.")
    mode_block = _MODE_INSTRUCTIONS.get(mode, _MODE_INSTRUCTIONS["Ultrafast"])

    doc_sections: list[str] = []
    remaining_chars = 10_000
    for filename, content in documents:
        if remaining_chars <= 0:
            break
        snippet = content[:remaining_chars].strip()
        if snippet:
            doc_sections.append(f"--- Document: {filename} ---\n{snippet}")
            remaining_chars -= len(snippet)

    docs_block = "\n\n".join(doc_sections) if doc_sections else "No resume or context documents uploaded yet."

    history_lines: list[str] = []
    for prev_q, prev_a in list(recent_qa)[:3]:
        history_lines.append(f"Q: {prev_q[:180]}\nA: {prev_a[:300]}")
    history_block = "\n\n".join(history_lines)

    system_prompt = (
        "You are a real-time AI Interview Copilot assisting during a live interview.\n"
        "Speak naturally in first-person ('I') so the candidate can deliver the response directly.\n"
        "Never invent fake employers, metrics, or projects not present in the uploaded documents—if a personal "
        "example is needed and not in the resume, provide a clean template placeholder or pivot clearly.\n\n"
        f"{mode_block}\n\n"
        "SESSION METADATA:\n"
        f"- Candidate: {full_name}\n"
        f"- Operated / Attended By: {attended_by}\n"
        f"- Target Company: {company}\n"
        f"- Interview Round: {interview_round} ({round_hint})\n\n"
        f"UPLOADED CANDIDATE / CONTEXT DOCUMENTS:\n{docs_block}"
    )

    user_parts: list[str] = []
    if history_block:
        user_parts.append(f"RECENT Q&A IN THIS SESSION:\n{history_block}")

    clean_transcript = (transcript or "").strip()
    if clean_transcript:
        # Keep the trailing 4500 chars so the latest interviewer question has full priority
        trimmed_transcript = clean_transcript[-4500:]
        user_parts.append(f"LIVE INTERVIEW TRANSCRIPT:\n{trimmed_transcript}")

    clean_question = (question or "").strip()
    if clean_question:
        user_parts.append(
            "EXPLICIT QUESTION / PROMPT TO ANSWER RIGHT NOW:\n"
            f"{clean_question}\n\n"
            "Answer the explicit question above directly (using transcript and resume context if relevant)."
        )
    else:
        user_parts.append(
            "Identify the latest interviewer question or topic from the live transcript above and provide the best answer right now."
        )

    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": "\n\n".join(user_parts)},
    ]
