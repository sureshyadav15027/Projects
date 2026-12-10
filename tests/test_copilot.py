"""Copilot SSE answer generation and Gemini audio transcription endpoint tests."""

from fastapi.testclient import TestClient

from backend.services.gemini_client import StreamEvent, gemini_client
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

    async def fake_stream_answer(*, mode, messages):
        assert mode == "Reasoning"
        yield StreamEvent("meta", {"model": "gemini-4-hydrogen", "mode": mode})
        yield StreamEvent("reasoning", {"text": "Thinking about caching trade-offs..."})
        yield StreamEvent("delta", {"text": "I use Redis with cache-aside and jittered TTLs."})

    monkeypatch.setattr(gemini_client, "stream_answer", fake_stream_answer)

    with client.stream(
        "POST",
        "/api/copilot/answer",
        headers=headers,
        json={
            "interview_id": sid,
            "mode": "Reasoning",
            "transcript": "Q1: How do you prevent cache stampedes?\nQ2: ",
            "question": "How do you prevent cache stampedes?",
            "question_number": 1,
            "source": "transcript",
        },
    ) as stream_resp:
        assert stream_resp.status_code == 200
        raw_sse = "".join(stream_resp.iter_text())

    assert "event: meta" in raw_sse
    assert "event: reasoning" in raw_sse
    assert "event: delta" in raw_sse
    assert "event: saved" in raw_sse
    assert "Redis with cache-aside" in raw_sse

    # Verify saved answer persisted in session detail with question_number & keywords
    detail = client.get(f"/api/interviews/{sid}", headers=headers).json()
    assert len(detail["answers"]) == 1
    ans = detail["answers"][0]
    assert ans["mode"] == "Reasoning"
    assert ans["question_number"] == 1
    assert ans["model_used"] == "gemini-4-hydrogen"
    assert "Thinking about caching" in ans["reasoning_text"]
    assert "Redis with cache-aside" in ans["answer_text"]
    assert any("cache" in k.lower() or "redis" in k.lower() for k in ans["keywords"])


def test_copilot_transcribe_audio(client: TestClient, monkeypatch):
    headers = register_and_headers(client, "stt_tester")

    async def fake_transcribe_audio(*, audio_bytes, filename, prompt_hint):
        assert len(audio_bytes) >= 512
        return "Can you walk me through a challenging system bottleneck you solved?"

    monkeypatch.setattr(gemini_client, "transcribe_audio", fake_transcribe_audio)

    resp = client.post(
        "/api/copilot/transcribe",
        headers=headers,
        files={"file": ("chunk.wav", b"RIFF" + b"\x00" * 1024, "audio/wav")},
    )
    assert resp.status_code == 200
    assert "challenging system bottleneck" in resp.json()["text"]


def test_copilot_models_and_health_use_gemini_4_hydrogen(client: TestClient, monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key-123")
    from backend.config import get_settings

    get_settings.cache_clear()
    try:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["model"] == "gemini-4-hydrogen"
        assert health.json()["gemini_configured"] is True

        headers = register_and_headers(client, "models_tester")
        models = client.get("/api/copilot/models", headers=headers)
        assert models.status_code == 200
        data = models.json()
        assert data["stt_model"] == "gemini-4-hydrogen"
        assert data["modes"]["Ultrafast"] == "gemini-4-hydrogen"
        assert data["thinking_levels"]["Ultrafast"] == "LOW"
        assert data["thinking_levels"]["Reasoning"] == "HIGH"
        assert data["thinking_levels"]["Research"] == "MEDIUM"
    finally:
        get_settings.cache_clear()
