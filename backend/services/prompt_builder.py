"""Prompt construction and fast chunk relevance retrieval for Interview Live Copilot."""

import re
from typing import Iterable


_STOP_WORDS = {
    "the", "and", "for", "that", "with", "this", "from", "your", "have", "what",
    "when", "where", "which", "would", "could", "should", "about", "into", "will",
    "there", "their", "they", "them", "then", "than", "also", "been", "were",
    "are", "was", "can", "you", "how", "why", "who", "did", "does", "explain",
    "tell", "please", "give", "project", "scenario", "question", "interviewer",
}

_MODE_INSTRUCTIONS = {
    "Ultrafast": (
        "MODE: ULTRAFAST LIVE INTERVIEW ANSWER.\n"
        "- Respond immediately in natural spoken first-person ('Sure...', 'I...').\n"
        "- Format strictly with:\n"
        "  - One crisp opening summary bullet.\n"
        "  - 2 to 3 short spoken subheadings as standalone bold lines (e.g., **So first, the business problem**, **Coming to my role**, **How I would handle this**).\n"
        "  - Scannable bullet points underneath each subheading.\n"
        "- Wrap **important keywords, technologies, business objectives, metrics, and core actions** in **double asterisks** so they highlight cleanly.\n"
        "- Target ~140-220 words so the candidate can read it effortlessly in real time."
    ),
    "Reasoning": (
        "MODE: DEEP SCENARIO & ARCHITECTURAL REASONING.\n"
        "- Deliver a sharp, accurate, production-grade answer in first-person ('I...').\n"
        "- Use spoken subheadings (**Direct Answer**, **Root Cause & Diagnosis**, **Implementation & Trade-offs**, **Prevention & Edge Cases**) as standalone bold lines with concise bullets.\n"
        "- Wrap **key technologies, architecture decisions, bottlenecks, metrics, and trade-offs** in **double asterisks**.\n"
        "- Ground concrete examples in the candidate's uploaded resume/projects when relevant without inventing facts."
    ),
    "Research": (
        "MODE: COMPREHENSIVE RESEARCH COPILOT.\n"
        "- Provide a thorough, accurate answer tailored to the company and round.\n"
        "- Use clear bold section subheadings and scannable bullets.\n"
        "- Wrap **critical tools, patterns, standards, benchmarks, and action items** in **double asterisks**.\n"
        "- Never fabricate private company details or fake resume experience."
    ),
}

_ROUND_FOCUS = {
    "L1": "Initial technical screening: prioritize clarity, fundamentals, clean architecture, and practical coding.",
    "L2": "Deep practical engineering round: emphasize hands-on implementation, debugging, edge cases, and trade-offs.",
    "L3": "Senior / system design round: emphasize scalability, fault tolerance, latency, and ownership.",
    "L4": "Staff / bar-raiser / leadership round: emphasize cross-team architecture, measurable impact, and risk mitigation.",
    "HR": "HR / behavioral round: use crisp STAR structure (Situation, Task, Action, Result) grounded in real experience.",
}


def derive_question_label(question: str, transcript: str) -> str:
    """Return a clean single-question label from the current question or transcript segment."""
    q = (question or "").strip()
    if q:
        return q if len(q) <= 260 else q[:257] + "..."

    t = (transcript or "").strip()
    if not t:
        return "Live Interview Question"

    return t if len(t) <= 260 else t[:257] + "..."


def _tokenize(text: str) -> set[str]:
    words = re.findall(r"[a-zA-Z0-9_+#.-]{2,}", text.lower())
    return {w for w in words if w not in _STOP_WORDS}


def retrieve_relevant_context(
    documents: Iterable[tuple[str, str]],
    query_text: str,
    max_total_chars: int = 2600,
) -> str:
    """Select the summary header plus top keyword-matching chunks from uploaded documents."""
    doc_list = [(name, content.strip()) for name, content in documents if content and content.strip()]
    if not doc_list:
        return "No resume or context documents uploaded."

    query_tokens = _tokenize(query_text)
    selected_blocks: list[str] = []
    remaining = max_total_chars

    for filename, content in doc_list:
        if remaining <= 200:
            break

        # Always include a compact opening overview (summary/skills/title)
        intro = content[:550].strip()
        chunks: list[str] = []
        step = 480
        window = 560
        for start in range(550, len(content), step):
            piece = content[start : start + window].strip()
            if piece:
                chunks.append(piece)

        scored: list[tuple[int, int, str]] = []
        for idx, chunk in enumerate(chunks):
            chunk_tokens = _tokenize(chunk)
            overlap = len(query_tokens & chunk_tokens) if query_tokens else 0
            # Boost project/experience headings slightly on tie
            heading_boost = 1 if re.search(r"(project|experience|architecture|responsibilit)", chunk.lower()) else 0
            scored.append((overlap * 10 + heading_boost, -idx, chunk))

        scored.sort(reverse=True)
        chosen = [intro] if intro else []
        for _, _, chunk in scored[:3]:
            if chunk not in chosen:
                chosen.append(chunk)

        joined = f"--- {filename} ---\n" + "\n...\n".join(chosen)
        snippet = joined[:remaining].strip()
        if snippet:
            selected_blocks.append(snippet)
            remaining -= len(snippet)

    return "\n\n".join(selected_blocks) if selected_blocks else "No resume or context documents uploaded."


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
) -> list[dict[str, str]]:
    """Build compact, high-accuracy messages for the current question only."""
    round_hint = _ROUND_FOCUS.get(interview_round, "Technical and behavioral interview.")
    mode_block = _MODE_INSTRUCTIONS.get(mode, _MODE_INSTRUCTIONS["Ultrafast"])

    active_input = (question or "").strip() or (transcript or "").strip()
    docs_block = retrieve_relevant_context(documents, active_input)

    system_prompt = (
        "You are a real-time AI Interview Copilot. Speak naturally in first-person ('I') so the candidate can deliver the answer directly.\n"
        "RULES:\n"
        "1. Answer ONLY the CURRENT QUESTION provided in the user message. Never repeat or merge previous unrelated questions.\n"
        "2. For SCENARIO-BASED / TROUBLESHOOTING / PRODUCTION questions: give a concrete, accurate step-by-step response covering (a) immediate diagnosis/triage, (b) root cause & architectural fix with exact tools/mechanisms, and (c) prevention/guardrails.\n"
        "3. For PROJECT / EXPERIENCE questions: cover business problem, my exact role, architecture/implementation, and measurable outcome grounded strictly in the uploaded context.\n"
        "4. Never invent fake employers, tools, or metrics not in the uploaded context; if a personal detail is missing, give a clean general production pattern.\n"
        "5. Highlight important keywords, tools, metrics, and subheadings using **bold** markdown.\n"
        "6. Do NOT repeat the 'Question:' header—start directly with the Answer bullets.\n\n"
        f"{mode_block}\n\n"
        f"SESSION: Candidate={full_name} | Attended By={attended_by} | Company={company} | Round={interview_round} ({round_hint})\n\n"
        f"RELEVANT RESUME / CONTEXT:\n{docs_block}"
    )

    clean_question = (question or "").strip()
    clean_transcript = (transcript or "").strip()

    if clean_question and clean_transcript and clean_question.lower() not in clean_transcript.lower():
        user_prompt = (
            f"CURRENT INTERVIEWER QUESTION:\n{clean_question}\n\n"
            f"IMMEDIATE SPOKEN CONTEXT:\n{clean_transcript[-1200:]}"
        )
    else:
        user_prompt = f"CURRENT INTERVIEWER QUESTION:\n{clean_question or clean_transcript[-1800:]}"

    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]
