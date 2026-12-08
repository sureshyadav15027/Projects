"""Copilot SSE answer generation, question isolation, context chunking, and Whisper STT tests."""

from fastapi.testclient import TestClient

from backend.services.groq_client import StreamEvent, groq_client
from backend.services.prompt_builder import retrieve_relevant_context
from tests.conftest import register_and_headers


def test_copilot_stream_answer_and_persistence(client: TestClient, monkeypatch):
    headers = register_and_headers(client, "copilot_tester")
    created = client.post(
        "/api/interviews",
        headers=headers,
        json={
            "full_name": "Mahammad",
            "attended_by": "SureshAvu",
            "company": "Yupp",
            "interview_round": "L2",
        },
    )
    sid = created.json()["id"]

    # Empty transcript + empty question returns 400
    empty_resp = client.post(
        "/api/copilot/answer",
        headers=headers,
        json={"interview_id": sid, "mode": "Ultrafast", "transcript": "", "question": ""},
    )
    assert empty_resp.status_code == 400

    captured_messages = []

    async def fake_stream_answer(*, mode, messages):
        captured_messages.append(messages)
        yield StreamEvent("meta", {"model": "openai/gpt-oss-120b", "mode": mode})
        yield StreamEvent("reasoning", {"text": "Thinking about caching trade-offs..."})
        yield StreamEvent("delta", {"text": "I use **Redis** with **cache-aside** and **jittered TTLs**."})

    monkeypatch.setattr(groq_client, "stream_answer", fake_stream_answer)

    with client.stream(
        "POST",
        "/api/copilot/answer",
        headers=headers,
        json={
            "interview_id": sid,
            "mode": "Reasoning",
            "transcript": "How do you prevent cache stampedes in production?",
            "full_transcript": "Explain RAG bot.\n\nHow do you prevent cache stampedes in production?",
            "question": "",
            "source": "transcript",
        },
    ) as stream_resp:
        assert stream_resp.status_code == 200
        raw_sse = "".join(stream_resp.iter_text())

    assert "event: meta" in raw_sse
    assert "event: reasoning" in raw_sse
    assert "event: delta" in raw_sse
    assert "event: saved" in raw_sse
    assert "cache-aside" in raw_sse

    # Ensure Question 1 ("Explain RAG bot.") was NOT sent inside the LLM user prompt for Question 2
    assert "Explain RAG bot" not in captured_messages[0][1]["content"]
    assert "cache stampedes" in captured_messages[0][1]["content"]

    # Verify full_transcript and saved answer persisted cleanly
    detail = client.get(f"/api/interviews/{sid}", headers=headers).json()
    assert "Explain RAG bot." in detail["transcript"]
    assert "cache stampedes" in detail["transcript"]
    assert len(detail["answers"]) == 1
    ans = detail["answers"][0]
    assert ans["mode"] == "Reasoning"
    assert ans["model_used"] == "openai/gpt-oss-120b"
    assert "Thinking about caching" in ans["reasoning_text"]


def test_copilot_transcribe_audio(client: TestClient, monkeypatch):
    headers = register_and_headers(client, "stt_tester")

    async def fake_transcribe_audio(*, audio_bytes, filename, prompt_hint):
        assert len(audio_bytes) >= 512
        return "Can you walk me through a challenging system bottleneck you solved?"

    monkeypatch.setattr(groq_client, "transcribe_audio", fake_transcribe_audio)

    resp = client.post(
        "/api/copilot/transcribe",
        headers=headers,
        files={"file": ("chunk.wav", b"RIFF" + b"\x00" * 1024, "audio/wav")},
    )
    assert resp.status_code == 200
    assert "challenging system bottleneck" in resp.json()["text"]


def test_retrieve_relevant_context_selects_matching_project():
    big_resume = (
        "Summary: Senior AI & Backend Engineer specializing in Python and Cloud.\n"
        + ("General background filler text about early internships and coursework. " * 20)
        + "\nProject 1: E-commerce payment webhook processor using Stripe and Celery.\n"
        + ("Details on idempotency keys and retry queues in Celery workers. " * 15)
        + "\nProject 2: RAG-Based Q&A Bot with Azure OpenAI for vendor contracts and SLA documents.\n"
        + "Built semantic chunking, hybrid BM25 + vector search, and citation grounding for legal teams.\n"
    )
    selected = retrieve_relevant_context([("resume.pdf", big_resume)], "Explain Project 2 RAG Q&A Bot Azure OpenAI SLA")
    assert "RAG-Based Q&A Bot with Azure OpenAI" in selected
    assert "Summary: Senior AI & Backend Engineer" in selected
