"""Google Gemini API client (gemini-4-hydrogen) using the official google-genai SDK."""

import re
from dataclasses import dataclass
from typing import AsyncIterator

from google import genai
from google.genai import errors as genai_errors
from google.genai import types

from backend.config import get_settings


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
    "[silence]",
    "(silence)",
    "silence",
    "no speech",
}

_VALID_THINKING_LEVELS = {"LOW", "MEDIUM", "HIGH", "XHIGH", "MINIMAL"}


class GeminiServiceError(Exception):
    """Raised when Google Gemini API requests fail."""


@dataclass
class StreamEvent:
    """Normalized SSE event yielded during answer generation."""

    event_type: str  # meta | reasoning | delta | done | error
    data: dict


class GeminiClient:
    """Async Gemini client managing streaming chat with ThinkingConfig and native audio STT."""

    def __init__(self) -> None:
        self._client: genai.Client | None = None
        self._client_api_key: str = ""

    def _get_client(self) -> genai.Client:
        settings = get_settings()
        if not settings.has_gemini_key:
            raise GeminiServiceError(
                "GEMINI_API_KEY is not configured. Set it in .env and restart the server."
            )
        key = settings.gemini_api_key.strip()
        if self._client is None or self._client_api_key != key:
            self._client = genai.Client(api_key=key)
            self._client_api_key = key
        return self._client

    def resolve_model(self) -> str:
        """Return configured Gemini model ID (default: gemini-4-hydrogen)."""
        settings = get_settings()
        return (settings.gemini_model or "gemini-4-hydrogen").strip() or "gemini-4-hydrogen"

    def thinking_level_for_mode(self, mode: str) -> str:
        """Map copilot mode to Gemini 4 Hydrogen thinking_level."""
        settings = get_settings()
        raw_map = {
            "Ultrafast": settings.gemini_ultrafast_thinking_level,
            "Reasoning": settings.gemini_reasoning_thinking_level,
            "Research": settings.gemini_research_thinking_level,
        }
        level = (raw_map.get(mode) or "HIGH").strip().upper()
        return level if level in _VALID_THINKING_LEVELS else "HIGH"

    async def stream_answer(
        self,
        *,
        mode: str,
        messages: list[dict[str, str]],
    ) -> AsyncIterator[StreamEvent]:
        """Stream answer tokens (and thoughts in Reasoning mode) from Gemini 4 Hydrogen."""
        client = self._get_client()
        model_id = self.resolve_model()
        thinking_level = self.thinking_level_for_mode(mode)

        system_parts = [m["content"] for m in messages if m.get("role") == "system" and m.get("content")]
        user_parts = [m["content"] for m in messages if m.get("role") != "system" and m.get("content")]
        system_instruction = "\n\n".join(system_parts).strip() or None
        user_contents = "\n\n".join(user_parts).strip()

        temperature = 0.2 if mode == "Ultrafast" else 0.25
        max_output_tokens = 600 if mode == "Ultrafast" else (1400 if mode == "Reasoning" else 1600)
        include_thoughts = mode == "Reasoning"

        base_config_kwargs: dict = {
            "temperature": temperature,
            "max_output_tokens": max_output_tokens,
            "thinking_config": types.ThinkingConfig(
                thinking_level=thinking_level,
                include_thoughts=include_thoughts,
            ),
        }
        if system_instruction:
            base_config_kwargs["system_instruction"] = system_instruction

        attempt_configs: list[types.GenerateContentConfig] = []
        if mode == "Research":
            research_kwargs = dict(base_config_kwargs)
            research_kwargs["tools"] = [types.Tool(google_search=types.GoogleSearch())]
            attempt_configs.append(types.GenerateContentConfig(**research_kwargs))
        attempt_configs.append(types.GenerateContentConfig(**base_config_kwargs))

        last_error = "Gemini request failed."
        for cfg in attempt_configs:
            emitted_any = False
            try:
                stream = await client.aio.models.generate_content_stream(
                    model=model_id,
                    contents=user_contents,
                    config=cfg,
                )
                yield StreamEvent("meta", {"model": model_id, "mode": mode})

                async for chunk in stream:
                    candidates = getattr(chunk, "candidates", None) or []
                    if not candidates:
                        continue
                    content = getattr(candidates[0], "content", None)
                    parts = getattr(content, "parts", None) or []
                    for part in parts:
                        txt = getattr(part, "text", None)
                        if not txt:
                            continue
                        emitted_any = True
                        if getattr(part, "thought", False):
                            yield StreamEvent("reasoning", {"text": txt})
                        else:
                            yield StreamEvent("delta", {"text": txt})
                return
            except genai_errors.APIError as exc:
                status_code = getattr(exc, "code", None)
                last_error = f"Gemini API error ({model_id}): {exc}"
                if status_code in (401, 403):
                    raise GeminiServiceError("Invalid Gemini API key or unauthorized request.") from exc
                if emitted_any:
                    raise GeminiServiceError(last_error) from exc
                continue
            except Exception as exc:
                last_error = f"Error calling Gemini ({model_id}): {exc}"
                if emitted_any:
                    raise GeminiServiceError(last_error) from exc
                continue

        raise GeminiServiceError(last_error)

    async def transcribe_audio(
        self,
        *,
        audio_bytes: bytes,
        filename: str = "audio.wav",
        prompt_hint: str = "",
    ) -> str:
        """Transcribe a WAV audio clip using Gemini 4 Hydrogen native audio understanding."""
        if not audio_bytes:
            return ""

        client = self._get_client()
        model_id = self.resolve_model()

        mime_type = "audio/wav"
        low_name = (filename or "").lower()
        if low_name.endswith(".mp3"):
            mime_type = "audio/mp3"
        elif low_name.endswith(".webm"):
            mime_type = "audio/webm"
        elif low_name.endswith(".ogg"):
            mime_type = "audio/ogg"

        prompt = (
            "Transcribe the spoken English speech in this audio clip verbatim. "
            "Return ONLY the exact transcribed words with proper punctuation. "
            "Do NOT summarize, answer, or add commentary. "
            "If there is only silence, background noise, or no clear speech, return an empty string."
        )
        if prompt_hint:
            prompt += f"\nContext hint for technical terms: {prompt_hint[:220]}"

        try:
            response = await client.aio.models.generate_content(
                model=model_id,
                contents=[
                    types.Part.from_bytes(data=audio_bytes, mime_type=mime_type),
                    prompt,
                ],
                config=types.GenerateContentConfig(
                    temperature=0.0,
                    max_output_tokens=300,
                    thinking_config=types.ThinkingConfig(thinking_level="LOW"),
                ),
            )
        except genai_errors.APIError as exc:
            status_code = getattr(exc, "code", None)
            if status_code in (401, 403):
                raise GeminiServiceError("Invalid Gemini API key or unauthorized request.") from exc
            raise GeminiServiceError(f"Gemini STT error ({model_id}): {exc}") from exc
        except Exception as exc:
            raise GeminiServiceError(f"Error calling Gemini STT ({model_id}): {exc}") from exc

        text = (getattr(response, "text", None) or "").strip()
        if not text or text.lower() in _HALLUCINATIONS:
            return ""
        if re.fullmatch(r"(thank you[.,!\s]*)+", text.lower()):
            return ""
        return text


gemini_client = GeminiClient()
