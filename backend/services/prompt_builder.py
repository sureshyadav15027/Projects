"""Prompt construction and fast chunk relevance retrieval for Interview Live Copilot."""

import re
from typing import Iterable

from backend.services.hybrid_retriever import RetrievedResult


_STOP_WORDS = {
    "the", "and", "for", "that", "with", "this", "from", "your", "have", "what",
    "when", "where", "which", "would", "could", "should", "about", "into", "will",
    "there", "their", "they", "them", "then", "than", "also", "been", "were",
    "are", "was", "can", "you", "how", "why", "who", "did", "does", "explain",
    "tell", "please", "give", "project", "scenario", "question", "interviewer",
}

_MODE_INSTRUCTIONS = {
    "Ultrafast": (
<<<<<<< HEAD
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
=======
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
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
    ),
}

_ROUND_FOCUS = {
    "L1": "Initial technical screening: prioritize clarity, fundamentals, clean architecture, and practical coding.",
    "L2": "Deep practical engineering round: emphasize hands-on implementation, debugging, edge cases, and trade-offs.",
    "L3": "Senior / system design round: emphasize scalability, fault tolerance, latency, and ownership.",
    "L4": "Staff / bar-raiser / leadership round: emphasize cross-team architecture, measurable impact, and risk mitigation.",
    "HR": "HR / behavioral round: use crisp STAR structure (Situation, Task, Action, Result) grounded in real experience.",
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
<<<<<<< HEAD
    """Return a clean single-question label from the current question or transcript segment."""
    q = (question or "").strip()
=======
    """Determine a concise display title for the question being answered."""
    q = re.sub(r"^Q\d+:\s*", "", (question or "").strip())
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
    if q:
        return q if len(q) <= 260 else q[:257] + "..."

    t = (transcript or "").strip()
    if not t:
        return "Live Interview Question"

<<<<<<< HEAD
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
=======
    _, latest_block = extract_latest_numbered_question(t)
    target_text = latest_block or t

    # Prefer the most recent sentence ending with '?' if present
    sentences = [s.strip() for s in re.split(r"(?<=[?!.\n])\s+", target_text) if s.strip()]
    for sentence in reversed(sentences):
        if "?" in sentence:
            return sentence if len(sentence) <= 220 else sentence[:217] + "..."

    tail = sentences[-1] if sentences else target_text
    return tail if len(tail) <= 220 else tail[:217] + "..."
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9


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
<<<<<<< HEAD
=======
    recent_qa: Iterable[tuple[str, str]] = (),
    retrieved_chunks: Iterable[RetrievedResult] = (),
    priority_keywords: Iterable[str] = (),
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
) -> list[dict[str, str]]:
    """Build compact, high-accuracy messages for the current question only."""
    round_hint = _ROUND_FOCUS.get(interview_round, "Technical and behavioral interview.")
    mode_block = _MODE_INSTRUCTIONS.get(mode, _MODE_INSTRUCTIONS["Ultrafast"])

<<<<<<< HEAD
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
=======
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
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9

    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]
