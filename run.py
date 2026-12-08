"""Local launcher for Interview Live Copilot."""

import uvicorn

from backend.config import get_settings


if __name__ == "__main__":
    settings = get_settings()
    uvicorn.run(
        "backend.main:app",
        host="127.0.0.1",
        port=settings.port,
        reload=False,
    )
