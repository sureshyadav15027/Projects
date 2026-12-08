"""Pytest fixtures providing an isolated SQLite database and FastAPI TestClient."""

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend import database as db_mod
from backend.database import Base
from backend.main import create_app


@pytest.fixture()
def client(tmp_path, monkeypatch):
    """Create a FastAPI TestClient wired to an isolated temporary SQLite DB."""
    db_file = tmp_path / "test_copilot.db"
    test_engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    TestSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine, future=True)

    monkeypatch.setattr(db_mod, "engine", test_engine)
    monkeypatch.setattr(db_mod, "SessionLocal", TestSessionLocal)

    from backend.routers import copilot_router

    monkeypatch.setattr(copilot_router, "SessionLocal", TestSessionLocal)

    def override_get_db():
        db = TestSessionLocal()
        try:
            yield db
        finally:
            db.close()

    from backend import models  # noqa: F401

    Base.metadata.create_all(bind=test_engine)

    app = create_app()
    app.dependency_overrides[db_mod.get_db] = override_get_db

    with TestClient(app) as test_client:
        yield test_client

    Base.metadata.drop_all(bind=test_engine)
    test_engine.dispose()


def register_and_headers(client: TestClient, username: str = "suresh", password: str = "secret123") -> dict[str, str]:
    """Register a test user and return Authorization headers."""
    resp = client.post(
        "/api/auth/register",
        json={"username": username, "display_name": username.title(), "password": password},
    )
    assert resp.status_code == 201, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
