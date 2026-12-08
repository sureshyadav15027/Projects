"""Copilot SSE answer generation and Whisper transcription endpoint tests."""

from fastapi.testclient import TestClient

from backend.services.groq_client import StreamEvent, groq_client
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
        yield StreamEvent("meta", {"model": "openai/gpt-oss-120b", "mode": mode})
        yield StreamEvent("reasoning", {"text": "Thinking about caching trade-offs..."})
        yield StreamEvent("delta", {"text": "I use Redis with cache-aside and jittered TTLs."})

    monkeypatch.setattr(groq_client, "stream_answer", fake_stream_answer)

    with client.stream(
        "POST",
        "/api/copilot/answer",
        headers=headers,
        json={
            "interview_id": sid,
            "mode": "Reasoning",
            "transcript": "Interviewer: How do you prevent cache stampedes?",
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
    assert "Redis with cache-aside" in raw_sse

    # Verify saved answer persisted in session detail
    detail = client.get(f"/api/interviews/{sid}", headers=headers).json()
    assert len(detail["answers"]) == 1
    ans = detail["answers"][0]
    assert ans["mode"] == "Reasoning"
    assert ans["model_used"] == "openai/gpt-oss-120b"
    assert "Thinking about caching" in ans["reasoning_text"]
    assert "Redis with cache-aside" in ans["answer_text"]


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
