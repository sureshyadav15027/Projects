"""Prompt construction for Ultrafast, Reasoning, and Research interview modes."""

import re
from typing import Iterable

from backend.services.hybrid_retriever import RetrievedResult


_MODE_INSTRUCTIONS = {
    "Ultrafast": (
        "MODE: ULTRAFAST LIVE COPILOT.\n"
        "- Answer ONLY the exact question asked — zero filler, zero unrelated intro, zero off-topic background.\n"
        "- Start with 1 direct headline bullet answering the question immediately (e.g., Yes/No + core reason, or direct first-person summary).\n"
        "- Follow with 2-3 short ### subheadings (or short lead-in lines ending with ':'), each with 2 crisp bullets covering concrete technical specifics.\n"
        "- Bold key technical terms (**keyword**) and wrap inline code/identifiers in backticks (`code`) so they stand out in yellow.\n"
        "- Keep total length tight (~90-140 words) unless code is explicitly requested. Use fenced code blocks with a language tag (e.g. ```python) when giving code."
    ),
    "Reasoning": (
        "MODE: DEEP REASONING COPILOT.\n"
        "- Stay strictly on the asked question; avoid generic padding.\n"
        "- Structure cleanly:\n"
        "  1. **Direct Spoken Answer** (2-3 crisp sentences)\n"
        "  2. **Technical / Architectural Breakdown** (trade-offs, internals, edge cases, or ```lang fenced code)\n"
        "- Bold key technical terms (**keyword**) and keep total length focused (~180-260 words). Ground personal claims strictly in retrieved resume context if relevant."
    ),
    "Research": (
        "MODE: RESEARCH & COMPREHENSIVE COPILOT.\n"
        "- Deliver an accurate, authoritative answer focused strictly on the question asked and target round.\n"
        "- Include concrete production practices, clear comparisons, and practical takeaways (~200-300 words).\n"
        "- Bold key technical terms (**keyword**) and verify facts carefully without fabricating company-specific details."
    ),
}

_ROUND_FOCUS = {
    "L1": "Initial technical screening: emphasize fundamentals, clarity, clean code, and core concepts.",
    "L2": "Deep technical / practical engineering round: emphasize hands-on implementation, debugging, and trade-offs.",
    "L3": "Senior / system design round: emphasize scalability, reliability, architecture, and ownership.",
    "L4": "Staff / bar-raiser / leadership round: emphasize cross-team impact, strategic trade-offs, and mentoring.",
    "HR": "HR / behavioral / culture fit round: use STAR (Situation, Task, Action, Result), motivation, and collaboration.",
}

_Q_BLOCK_RE = re.compile(r"(?:^|\n)Q(\d+):\s*([\s\S]*?)(?=\nQ\d+:|$)")


def extract_latest_numbered_question(transcript: str) -> tuple[int | None, str]:
    """Return (question_number, text) for the latest non-empty Qn: block in the transcript."""
    matches = list(_Q_BLOCK_RE.finditer(transcript or ""))
    for match in reversed(matches):
        body = re.sub(r"\s+", " ", match.group(2)).strip()
        if body:
            return int(match.group(1)), body
    return None, ""


def derive_question_label(question: str, transcript: str) -> str:
    """Determine a concise display title for the question being answered."""
    q = re.sub(r"^Q\d+:\s*", "", (question or "").strip())
    if q:
        return q if len(q) <= 220 else q[:217] + "..."

    t = (transcript or "").strip()
    if not t:
        return "Live Interview Prompt"

    _, latest_block = extract_latest_numbered_question(t)
    target_text = latest_block or t

    # Prefer the most recent sentence ending with '?' if present
    sentences = [s.strip() for s in re.split(r"(?<=[?!.\n])\s+", target_text) if s.strip()]
    for sentence in reversed(sentences):
        if "?" in sentence:
            return sentence if len(sentence) <= 220 else sentence[:217] + "..."

    tail = sentences[-1] if sentences else target_text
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
    retrieved_chunks: Iterable[RetrievedResult] = (),
    priority_keywords: Iterable[str] = (),
) -> list[dict[str, str]]:
    """Build system and user messages tailored to the active interview session."""
    round_hint = _ROUND_FOCUS.get(interview_round, "General technical and behavioral interview.")
    mode_block = _MODE_INSTRUCTIONS.get(mode, _MODE_INSTRUCTIONS["Ultrafast"])

    retrieved_list = [r for r in retrieved_chunks if r.matched_terms or r.score >= 0.025][:3]
    if retrieved_list:
        retrieved_block = "\n\n".join(
            f"[{item.source}]\n{item.text}"
            for item in retrieved_list
        )
    else:
        retrieved_block = "None (answer directly from domain expertise and session context)."

    doc_names = [name for name, _ in documents]
    docs_note = (
        f"Uploaded documents available: {', '.join(doc_names)}. Use retrieved excerpts above ONLY if relevant to the current question."
        if doc_names
        else "No documents uploaded."
    )

    history_lines: list[str] = []
    for idx, (prev_q, prev_a) in enumerate(list(recent_qa)[-3:], start=1):
        history_lines.append(f"Q{idx}: {prev_q[:200]}\nA{idx}: {prev_a[:220]}")
    history_block = "\n\n".join(history_lines)

    system_prompt = (
        "You are a real-time AI Interview Copilot assisting during a live interview.\n"
        "CRITICAL RELEVANCE RULE: Answer ONLY the current question directly and concisely. "
        "Do NOT repeat prior answers, do NOT dump unrelated resume facts into technical questions, "
        "and do NOT include extra filler or tangential topics.\n"
        "Do NOT repeat 'Question:' or 'Answer:' labels in your response—the UI already renders them.\n"
        "MULTI-QUESTION RULE: If the interviewer asks multiple distinct questions in the same turn, "
        "present each question as a sequential markdown subheading (`### 1. <Question 1>`, `### 2. <Question 2>`, ...) "
        "and provide the specific answer directly underneath each subheading. "
        "If only one question is asked, answer directly without extra subheadings.\n"
        "Use conversational memory ONLY when the current question is a follow-up referencing an earlier turn.\n"
        "Never invent fake employers, metrics, or projects not present in retrieved documents.\n\n"
        f"{mode_block}\n\n"
        "SESSION METADATA:\n"
        f"- Candidate: {full_name} | Target Company: {company} | Round: {interview_round} ({round_hint})\n"
        f"- {docs_note}\n\n"
        f"RELEVANT HYBRID-RETRIEVED CONTEXT:\n{retrieved_block}"
    )

    user_parts: list[str] = []
    if history_block:
        user_parts.append(f"RECENT CONVERSATION MEMORY (FOR FOLLOW-UP CONTEXT ONLY):\n{history_block}")

    clean_question = re.sub(r"^Q\d+:\s*", "", (question or "").strip())
    clean_transcript = (transcript or "").strip()

    if clean_question:
        user_parts.append(
            "CURRENT QUESTION TO ANSWER RIGHT NOW:\n"
            f"{clean_question}\n\n"
            "Give a direct, tightly relevant answer to this exact question."
        )
    elif clean_transcript:
        trimmed_transcript = clean_transcript[-1200:]
        user_parts.append(
            f"RECENT INTERVIEW TRANSCRIPT:\n{trimmed_transcript}\n\n"
            "Identify ONLY the latest interviewer question above and answer it directly."
        )

    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": "\n\n".join(user_parts)},
    ]
