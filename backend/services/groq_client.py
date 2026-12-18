"""Groq API client with persistent HTTP keep-alive pooling, fast model selection, streaming chat, and Whisper STT."""

import asyncio
import json
import re
import time
from dataclasses import dataclass
from typing import AsyncIterator

import httpx

from backend.config import get_settings


_MODE_CANDIDATES: dict[str, list[str]] = {
    "Ultrafast": [
        "qwen/qwen3.8-27b",
        "openai/gpt-oss-20b",
        "llama-3.1-8b-instant",
        "llama-3.3-70b-versatile",
    ],
    "Reasoning": [
        "openai/gpt-oss-120b",
        "qwen/qwen3-32b",
        "deepseek-r1-distill-llama-70b",
        "llama-3.3-70b-versatile",
    ],
    "Research": [
        "openai/gpt-oss-120b",
        "groq/compound",
        "meta-llama/llama-4-maverick-17b-128e-instruct",
        "llama-3.3-70b-versatile",
    ],
}

_WHISPER_CANDIDATES = [
    "whisper-large-v3-turbo",
    "whisper-large-v3",
]

_HALLUCINATIONS = {
    "thank you.",
    "thank you",
    "thanks for watching.",
    "thanks for watching!",
    "you",
    "bye.",
    "bye",
    "subtitles by the amara.org community",
    "thank you for watching.",
}

_THINK_OPEN = "<think>"
_THINK_CLOSE = "</think>"


class GroqServiceError(Exception):
    """Raised when Groq API requests fail."""


@dataclass
class StreamEvent:
    """Normalized SSE event yielded during answer generation."""

    event_type: str  # meta | reasoning | delta | done | error
    data: dict


class GroqClient:
    """Async Groq client using persistent HTTP pooling for low-latency STT and streaming answers."""

    def __init__(self) -> None:
        self._cached_models: list[str] = []
        self._cache_ts: float = 0.0
        self._cache_ttl: float = 600.0
        self._http_client: httpx.AsyncClient | None = None

    def _get_client(self) -> httpx.AsyncClient:
        if self._http_client is None or self._http_client.is_closed:
            self._http_client = httpx.AsyncClient(
                timeout=httpx.Timeout(60.0, connect=10.0),
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
            )
        return self._http_client

    async def warmup(self) -> None:
        """Pre-warm TLS connection pool and model catalog on server startup."""
        settings = get_settings()
        if settings.has_groq_key:
            await self.list_available_models(force_refresh=True)

    async def close(self) -> None:
        """Close the shared HTTP connection pool."""
        if self._http_client is not None and not self._http_client.is_closed:
            await self._http_client.aclose()
            self._http_client = None

    def _headers(self) -> dict[str, str]:
        settings = get_settings()
        if not settings.has_groq_key:
            raise GroqServiceError(
                "GROQ_API_KEY is not configured. Set it in .env and restart the server."
            )
        return {
            "Authorization": f"Bearer {settings.groq_api_key.strip()}",
        }

    async def list_available_models(self, force_refresh: bool = False) -> list[str]:
        """Query Groq /models and cache active model IDs."""
        now = time.monotonic()
        if not force_refresh and self._cached_models and (now - self._cache_ts) < self._cache_ttl:
            return self._cached_models

        settings = get_settings()
        url = f"{settings.groq_base_url.rstrip('/')}/models"
        try:
            client = self._get_client()
            resp = await client.get(url, headers=self._headers(), timeout=10.0)
            if resp.status_code == 200:
                data = resp.json().get("data", [])
                ids = [m["id"] for m in data if isinstance(m, dict) and m.get("id")]
                if ids:
                    self._cached_models = ids
                    self._cache_ts = now
                return self._cached_models
        except httpx.HTTPError:
            pass
        return self._cached_models

    async def resolve_models_for_mode(self, mode: str) -> list[str]:
        """Return ordered candidate model IDs for a mode, filtered by available Groq models when known."""
        settings = get_settings()
        override_map = {
            "Ultrafast": settings.groq_ultrafast_model,
            "Reasoning": settings.groq_reasoning_model,
            "Research": settings.groq_research_model,
        }
        configured = (override_map.get(mode) or "auto").strip()
        defaults = list(_MODE_CANDIDATES.get(mode, _MODE_CANDIDATES["Ultrafast"]))

        if configured and configured.lower() != "auto":
            ordered = [configured] + [m for m in defaults if m != configured]
        else:
            ordered = defaults

        available = await self.list_available_models()
        if not available:
            return ordered

        avail_set = set(available)
        text_models = [
            m
            for m in available
            if not any(
                tag in m.lower()
                for tag in ("whisper", "guard", "safeguard", "orpheus", "tts", "playai")
            )
        ]
        filtered = [m for m in ordered if m in avail_set]
        if filtered:
            return filtered + [m for m in text_models if m not in filtered]

        if "llama-3.3-70b-versatile" in avail_set:
            return ["llama-3.3-70b-versatile"] + [m for m in text_models if m != "llama-3.3-70b-versatile"]
        return text_models or ordered

    async def stream_answer(
        self,
        *,
        mode: str,
        messages: list[dict[str, str]],
    ) -> AsyncIterator[StreamEvent]:
<<<<<<< HEAD
        """Stream answer tokens from Groq with minimal first-token latency."""
=======
        """Stream answer tokens from OpenAI (for Ultrafast if configured) or Groq, falling back automatically."""
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
        settings = get_settings()
        temperature = 0.2 if mode == "Ultrafast" else 0.25
        max_tokens = 600 if mode == "Ultrafast" else (1400 if mode == "Reasoning" else 1600)

        if mode == "Ultrafast" and (settings.openai_api_key or "").strip():
            openai_url = f"{settings.openai_base_url.rstrip('/')}/chat/completions"
            openai_model = (settings.openai_ultrafast_model or "gpt-4o-mini").strip()
            openai_payload = {
                "model": openai_model,
                "messages": messages,
                "temperature": temperature,
                "top_p": 0.9,
                "max_tokens": max_tokens,
                "stream": True,
            }
            try:
                async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=15.0)) as client:
                    stream_start = time.perf_counter()
                    ttft_ms: float | None = None
                    async with client.stream(
                        "POST",
                        openai_url,
                        headers={
                            "Authorization": f"Bearer {settings.openai_api_key.strip()}",
                            "Content-Type": "application/json",
                        },
                        json=openai_payload,
                    ) as resp:
                        if resp.status_code == 200:
                            yield StreamEvent("meta", {"model": openai_model, "mode": mode})
                            async for raw_line in resp.aiter_lines():
                                line = raw_line.strip()
                                if not line or not line.startswith("data:"):
                                    continue
                                data_str = line[5:].strip()
                                if data_str == "[DONE]":
                                    break
                                try:
                                    chunk = json.loads(data_str)
                                except json.JSONDecodeError:
                                    continue
                                choices = chunk.get("choices") or []
                                if not choices:
                                    continue
                                content_piece = (choices[0].get("delta") or {}).get("content")
                                if content_piece:
                                    if ttft_ms is None:
                                        ttft_ms = round((time.perf_counter() - stream_start) * 1000, 1)
                                    yield StreamEvent("delta", {"text": content_piece})
                            latency_ms = round((time.perf_counter() - stream_start) * 1000, 1)
                            yield StreamEvent(
                                "metrics",
                                {
                                    "model": openai_model,
                                    "mode": mode,
                                    "ttft_ms": ttft_ms if ttft_ms is not None else latency_ms,
                                    "latency_ms": latency_ms,
                                },
                            )
                            return
            except httpx.HTTPError:
                pass

        candidates = await self.resolve_models_for_mode(mode)
        url = f"{settings.groq_base_url.rstrip('/')}/chat/completions"
        client = self._get_client()

<<<<<<< HEAD
        temperature = 0.25 if mode == "Ultrafast" else (0.35 if mode == "Reasoning" else 0.3)
        max_tokens = 900 if mode == "Ultrafast" else 1800

=======
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
        last_error = "No compatible Groq model succeeded."
        for model_id in candidates:
            payload: dict = {
                "model": model_id,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
                "stream": True,
            }

            if "qwen" in model_id:
                payload["reasoning_effort"] = "none" if mode == "Ultrafast" else "default"
            elif "gpt-oss" in model_id:
                payload["reasoning_effort"] = "low"
                if mode == "Ultrafast":
                    payload["include_reasoning"] = False

            use_browser_tool = mode == "Research" and "gpt-oss" in model_id
            if use_browser_tool:
                payload["tools"] = [{"type": "browser_search"}]

            attempt_payloads = [payload]
            if use_browser_tool or "reasoning_effort" in payload or "include_reasoning" in payload:
                clean_payload = {
                    "model": model_id,
                    "messages": messages,
                    "temperature": temperature,
                    "top_p": 0.9,
                    "max_tokens": max_tokens,
                    "stream": True,
                }
<<<<<<< HEAD
                if use_browser_tool and "reasoning_effort" in payload:
                    no_tools = dict(payload)
                    no_tools.pop("tools", None)
                    attempt_payloads.append(no_tools)
                attempt_payloads.append(clean_payload)

            for body in attempt_payloads:
                try:
                    async with client.stream(
                        "POST",
                        url,
                        headers={**self._headers(), "Content-Type": "application/json"},
                        json=body,
                    ) as resp:
                        if resp.status_code != 200:
                            err_bytes = await resp.aread()
                            err_text = err_bytes.decode("utf-8", errors="replace")
                            last_error = f"Groq HTTP {resp.status_code} ({model_id}): {err_text[:280]}"
                            if resp.status_code in (401, 403):
                                raise GroqServiceError("Invalid Groq API key or unauthorized request.")
                            continue

                        yield StreamEvent("meta", {"model": model_id, "mode": mode})
                        in_think_tag = False
                        pending_buf = ""

                        async for raw_line in resp.aiter_lines():
                            line = raw_line.strip()
                            if not line or not line.startswith("data:"):
                                continue
                            data_str = line[5:].strip()
                            if data_str == "[DONE]":
                                break
                            try:
                                chunk = json.loads(data_str)
                            except json.JSONDecodeError:
=======
                if "gpt-oss" in model_id:
                    payload["reasoning_effort"] = (
                        "low" if mode == "Ultrafast" else ("high" if mode == "Reasoning" else "medium")
                    )
                if any(tag in model_id for tag in ("gpt-oss", "qwen", "deepseek-r1")):
                    payload["reasoning_format"] = "parsed"

                use_browser_tool = mode == "Research" and "gpt-oss" in model_id
                if use_browser_tool:
                    payload["tools"] = [{"type": "browser_search"}]

                attempt_payloads = [payload]
                if use_browser_tool or "reasoning_effort" in payload:
                    fallback_payload = dict(payload)
                    fallback_payload.pop("tools", None)
                    if mode != "Ultrafast":
                        fallback_payload.pop("reasoning_effort", None)
                    attempt_payloads.append(fallback_payload)
                    if "reasoning_effort" in fallback_payload or "reasoning_format" in fallback_payload:
                        bare_payload = dict(fallback_payload)
                        bare_payload.pop("reasoning_effort", None)
                        bare_payload.pop("reasoning_format", None)
                        attempt_payloads.append(bare_payload)

                succeeded = False
                for body in attempt_payloads:
                    try:
                        stream_start = time.perf_counter()
                        ttft_ms: float | None = None
                        async with client.stream(
                            "POST",
                            url,
                            headers={**self._headers(), "Content-Type": "application/json"},
                            json=body,
                        ) as resp:
                            if resp.status_code != 200:
                                err_bytes = await resp.aread()
                                err_text = err_bytes.decode("utf-8", errors="replace")
                                last_error = f"Groq HTTP {resp.status_code} ({model_id}): {err_text[:280]}"
                                if resp.status_code in (401, 403):
                                    raise GroqServiceError("Invalid Groq API key or unauthorized request.")
                                if resp.status_code in (429, 500, 502, 503, 504):
                                    await asyncio.sleep(0.4)
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
                                continue

                            choices = chunk.get("choices") or []
                            if not choices:
                                continue
                            delta = choices[0].get("delta") or {}

                            reasoning_piece = delta.get("reasoning") or delta.get("reasoning_content")
                            if reasoning_piece and mode != "Ultrafast":
                                yield StreamEvent("reasoning", {"text": reasoning_piece})

                            content_piece = delta.get("content")
                            if content_piece:
                                pending_buf += content_piece
                                emit_reasoning, emit_answer, in_think_tag, pending_buf = _split_think_stream(
                                    pending_buf, in_think_tag
                                )
                                if emit_reasoning and mode != "Ultrafast":
                                    yield StreamEvent("reasoning", {"text": emit_reasoning})
                                if emit_answer:
                                    yield StreamEvent("delta", {"text": emit_answer})

<<<<<<< HEAD
                        if pending_buf:
                            if in_think_tag:
                                if mode != "Ultrafast":
=======
                                reasoning_piece = delta.get("reasoning") or delta.get("reasoning_content")
                                if reasoning_piece:
                                    if ttft_ms is None:
                                        ttft_ms = round((time.perf_counter() - stream_start) * 1000, 1)
                                    yield StreamEvent("reasoning", {"text": reasoning_piece})

                                content_piece = delta.get("content")
                                if content_piece:
                                    pending_buf += content_piece
                                    emit_reasoning, emit_answer, in_think_tag, pending_buf = _split_think_stream(
                                        pending_buf, in_think_tag
                                    )
                                    if emit_reasoning:
                                        if ttft_ms is None:
                                            ttft_ms = round((time.perf_counter() - stream_start) * 1000, 1)
                                        yield StreamEvent("reasoning", {"text": emit_reasoning})
                                    if emit_answer:
                                        if ttft_ms is None:
                                            ttft_ms = round((time.perf_counter() - stream_start) * 1000, 1)
                                        yield StreamEvent("delta", {"text": emit_answer})

                            if pending_buf:
                                if ttft_ms is None:
                                    ttft_ms = round((time.perf_counter() - stream_start) * 1000, 1)
                                if in_think_tag:
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9
                                    yield StreamEvent("reasoning", {"text": pending_buf})
                            else:
                                yield StreamEvent("delta", {"text": pending_buf})

<<<<<<< HEAD
                        return
                except httpx.HTTPError as exc:
                    last_error = f"Network error reaching Groq ({model_id}): {exc}"
                    continue
=======
                            latency_ms = round((time.perf_counter() - stream_start) * 1000, 1)
                            yield StreamEvent(
                                "metrics",
                                {
                                    "model": model_id,
                                    "mode": mode,
                                    "ttft_ms": ttft_ms if ttft_ms is not None else latency_ms,
                                    "latency_ms": latency_ms,
                                },
                            )

                            succeeded = True
                            break
                    except httpx.HTTPError as exc:
                        last_error = f"Network error reaching Groq ({model_id}): {exc}"
                        continue

                if succeeded:
                    return
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9

        raise GroqServiceError(last_error)

    async def transcribe_audio(
        self,
        *,
        audio_bytes: bytes,
        filename: str = "audio.wav",
        prompt_hint: str = "",
    ) -> str:
        """Transcribe an audio clip via Groq Whisper using pooled HTTP keep-alive."""
        settings = get_settings()
        if not audio_bytes:
            return ""

        preferred = (settings.groq_whisper_model or "whisper-large-v3-turbo").strip()
        candidates = [preferred] + [m for m in _WHISPER_CANDIDATES if m != preferred]
        url = f"{settings.groq_base_url.rstrip('/')}/audio/transcriptions"
        client = self._get_client()

        last_err = "Transcription failed."
        for model_id in candidates:
            files = {"file": (filename, audio_bytes, "audio/wav")}
            data = {
                "model": model_id,
                "response_format": "json",
                "language": "en",
                "temperature": "0.0",
            }
            if prompt_hint:
                data["prompt"] = prompt_hint[:220]

            try:
                resp = await client.post(url, headers=self._headers(), files=files, data=data, timeout=20.0)
            except httpx.HTTPError as exc:
                last_err = f"Network error calling Whisper: {exc}"
                continue

<<<<<<< HEAD
            if resp.status_code == 200:
                text = (resp.json().get("text") or "").strip()
                if not text or text.lower() in _HALLUCINATIONS:
                    return ""
                if re.fullmatch(r"(thank you[.,!\s]*)+", text.lower()):
                    return ""
                return text
=======
                if resp.status_code == 200:
                    text = (resp.json().get("text") or "").strip()
                    if not text or text.lower() in _HALLUCINATIONS:
                        return ""
                    if re.fullmatch(r"(thank you[.,!\s]*)+", text.lower()):
                        return ""
                    return text
>>>>>>> 8b45980e73cbdde060ee8723caa4ad09ead175d9

            last_err = f"Groq STT HTTP {resp.status_code} ({model_id}): {resp.text[:240]}"
            if resp.status_code in (401, 403):
                raise GroqServiceError("Invalid Groq API key.")

        raise GroqServiceError(last_err)


def _split_think_stream(buf: str, in_think: bool) -> tuple[str, str, bool, str]:
    """Incrementally route <think>...</think> blocks into reasoning vs answer text."""
    reasoning_out: list[str] = []
    answer_out: list[str] = []

    while buf:
        if in_think:
            idx = buf.find(_THINK_CLOSE)
            if idx != -1:
                reasoning_out.append(buf[:idx])
                buf = buf[idx + len(_THINK_CLOSE) :]
                in_think = False
                continue
            hold = _partial_suffix_len(buf, _THINK_CLOSE)
            if hold:
                reasoning_out.append(buf[:-hold])
                buf = buf[-hold:]
            else:
                reasoning_out.append(buf)
                buf = ""
            break
        else:
            idx = buf.find(_THINK_OPEN)
            if idx != -1:
                answer_out.append(buf[:idx])
                buf = buf[idx + len(_THINK_OPEN) :]
                in_think = True
                continue
            hold = _partial_suffix_len(buf, _THINK_OPEN)
            if hold:
                answer_out.append(buf[:-hold])
                buf = buf[-hold:]
            else:
                answer_out.append(buf)
                buf = ""
            break

    return "".join(reasoning_out), "".join(answer_out), in_think, buf


def _partial_suffix_len(text: str, tag: str) -> int:
    max_len = min(len(text), len(tag) - 1)
    for k in range(max_len, 0, -1):
        if text.endswith(tag[:k]):
            return k
    return 0


groq_client = GroqClient()
