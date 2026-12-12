"""Unit tests for hybrid retrieval and keyword extraction."""

from backend.services.hybrid_retriever import (
    DEFAULT_CHUNK_OVERLAP,
    DEFAULT_CHUNK_SIZE,
    _chunk_text,
    evaluate_groundedness,
    extract_answer_keywords,
    hybrid_retrieve,
)
from backend.services.prompt_builder import derive_question_label, extract_latest_numbered_question


def test_hybrid_retrieve_matches_docs_and_memory():
    docs = [
        (
            "notes.txt",
            "Transformer attention attends across all tokens inside the context window. "
            "Information at the 50th position or 50th token remains accessible unless truncated.",
        ),
        (
            "resume.txt",
            "Built FastAPI microservices with Redis cache-aside and PostgreSQL.",
        ),
    ]
    recent_qa = [
        ("What is context truncation?", "If the prompt exceeds the context window, older tokens get dropped."),
    ]
    transcript = (
        "Q1: What is context truncation?\n"
        "Q2: Is the needed information for the LLM response present at the fiftieth position?"
    )

    result = hybrid_retrieve(
        query="Is the needed information for the LLM response present at the fiftieth position?",
        documents=docs,
        recent_qa=recent_qa,
        transcript=transcript,
        top_k=3,
    )

    assert result.chunks
    assert any("50th position" in c.text for c in result.chunks)
    kw_low = [k.lower() for k in result.keywords]
    assert any("50th" in k for k in kw_low)
    assert "llm" in kw_low


def test_extract_answer_keywords_preserves_technical_terms():
    kws = extract_answer_keywords(
        query="Is the needed information for the LLM response present at the fiftieth position?",
        retrieved_keywords=["50th position", "LLM", "context window"],
        answer_text="Yes, in an **LLM**, the **50th token** or **50th chunk** at the 50th position works inside the context window.",
    )
    low = [k.lower() for k in kws]
    assert "50th position" in low
    assert "50th token" in low
    assert "llm" in low


def test_extract_latest_numbered_question_skips_empty_trailing_slot():
    transcript = "Q1: First question?\nQ2: How do you scale Redis?\nQ3: "
    num, body = extract_latest_numbered_question(transcript)
    assert num == 2
    assert body == "How do you scale Redis?"
    assert derive_question_label("", transcript) == "How do you scale Redis?"


def test_text_chunking_uses_1000_char_size_and_200_overlap():
    assert DEFAULT_CHUNK_SIZE == 1000
    assert DEFAULT_CHUNK_OVERLAP == 200
    text = "x" * 1800
    chunks = _chunk_text(text, source="Document: big.txt", kind="document")
    assert len(chunks) == 2
    assert len(chunks[0].text) == 1000
    assert len(chunks[1].text) == 1000
    assert chunks[0].text[-200:] == chunks[1].text[:200]


def test_hybrid_retrieve_semantic_synonym_match_without_exact_overlap():
    docs = [
        ("resume.txt", "Designed distributed services using Redis and Kubernetes."),
        ("other.txt", "Managed quarterly financial spreadsheets and vendor invoices."),
    ]
    result = hybrid_retrieve(
        query="How have you used in-memory caching and container orchestration?",
        documents=docs,
        recent_qa=[],
        transcript="",
        top_k=2,
    )
    assert result.chunks
    assert result.chunks[0].source == "Document: resume.txt"


def test_evaluate_groundedness_scores_context_overlap():
    docs = [("resume.txt", "Built FastAPI microservices with Redis caching and PostgreSQL.")]
    retrieval = hybrid_retrieve(
        query="Tell me about your FastAPI and Redis experience.",
        documents=docs,
        recent_qa=[],
        transcript="",
    )
    grounded = evaluate_groundedness(
        answer_text="I built FastAPI microservices using Redis caching and PostgreSQL.",
        retrieved_chunks=retrieval.chunks,
    )
    assert grounded["grounded_score"] > 0.4
    assert "fastapi" in grounded["matched_context_terms"]
    assert "redis" in grounded["matched_context_terms"]
