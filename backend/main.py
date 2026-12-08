"""FastAPI entry point serving the REST/SSE API and the exact web UI."""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.config import BASE_DIR, get_settings
from backend.database import init_db
from backend.routers.auth_router import router as auth_router
from backend.routers.copilot_router import router as copilot_router
from backend.routers.interview_router import router as interview_router
from backend.services.groq_client import groq_client

FRONTEND_DIR = BASE_DIR / "frontend"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize SQLite tables and pre-warm Groq client on startup."""
    init_db()
    try:
        await groq_client.warmup()
    except Exception:
        pass
    yield
    await groq_client.close()


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application instance."""
    settings = get_settings()
    app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth_router)
    app.include_router(interview_router)
    app.include_router(copilot_router)

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok", "app": settings.app_name, "groq_configured": settings.has_groq_key}

    if FRONTEND_DIR.exists():
        app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")

        @app.get("/")
        def serve_index() -> FileResponse:
            return FileResponse(str(FRONTEND_DIR / "index.html"))

    return app


app = create_app()
