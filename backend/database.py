"""SQLAlchemy engine and session management."""

from pathlib import Path
from typing import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from backend.config import BASE_DIR, get_settings


class Base(DeclarativeBase):
    """Declarative base for ORM models."""


def _ensure_sqlite_dir(database_url: str) -> None:
    if database_url.startswith("sqlite:///"):
        raw_path = database_url.replace("sqlite:///", "", 1)
        db_path = Path(raw_path)
        if not db_path.is_absolute():
            db_path = BASE_DIR / db_path
        db_path.parent.mkdir(parents=True, exist_ok=True)


settings = get_settings()
_ensure_sqlite_dir(settings.database_url)

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, connect_args=connect_args, future=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


def init_db() -> None:
    """Create all database tables if they do not exist and apply lightweight column migrations."""
    from backend import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
    _apply_sqlite_migrations()


def _apply_sqlite_migrations() -> None:
    """Add new columns to existing SQLite tables safely without losing saved sessions."""
    if not str(engine.url).startswith("sqlite"):
        return
    with engine.begin() as conn:
        cols = {row[1] for row in conn.execute(text("PRAGMA table_info(answer_records)")).fetchall()}
        if cols:
            if "question_number" not in cols:
                conn.execute(text("ALTER TABLE answer_records ADD COLUMN question_number INTEGER NOT NULL DEFAULT 1"))
            if "keywords_json" not in cols:
                conn.execute(text("ALTER TABLE answer_records ADD COLUMN keywords_json TEXT NOT NULL DEFAULT '[]'"))


def get_db() -> Generator[Session, None, None]:
    """Yield a scoped database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
