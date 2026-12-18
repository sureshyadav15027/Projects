"""Application settings loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Central configuration for Interview Live Copilot."""

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Interview Live Copilot"
    environment: str = "development"
    port: int = 8000

    # Auth & JWT
    jwt_secret_key: str = "dev-insecure-change-me-in-production-64chars-minimum"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 1440
    allow_demo_login: bool = True

    # Groq API
    groq_api_key: str = ""
    groq_base_url: str = "https://api.groq.com/openai/v1"
    groq_ultrafast_model: str = "auto"
    groq_reasoning_model: str = "auto"
    groq_research_model: str = "auto"
    groq_whisper_model: str = "whisper-large-v3-turbo"

    # OpenAI API (optional, used for Ultrafast when configured)
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    openai_ultrafast_model: str = "gpt-4o-mini"

    # Storage
    database_url: str = f"sqlite:///{(BASE_DIR / 'data' / 'interview_copilot.db').as_posix()}"
    max_upload_mb: int = 10

    @property
    def has_groq_key(self) -> bool:
        key = (self.groq_api_key or "").strip()
        return bool(key) and "your_groq_api_key" not in key.lower()

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
