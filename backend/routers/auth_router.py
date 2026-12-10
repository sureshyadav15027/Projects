"""Authentication endpoints for login, registration, and session identity."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.auth import create_access_token, get_current_user, hash_password, verify_password
from backend.config import get_settings
from backend.database import get_db
from backend.models import User
from backend.schemas import (
    AuthLoginRequest,
    AuthRegisterRequest,
    AuthResponse,
    UserResponse,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _to_user_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        created_at=user.created_at,
    )


@router.get("/config")
def auth_config() -> dict:
    """Return public login UI flags."""
    settings = get_settings()
    return {
        "allow_demo_login": settings.allow_demo_login,
        "gemini_configured": settings.has_gemini_key,
    }


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: AuthRegisterRequest, db: Session = Depends(get_db)) -> AuthResponse:
    """Register a new operator account and issue a JWT."""
    normalized = payload.username.strip().lower()
    if not normalized:
        raise HTTPException(status_code=400, detail="Username is required.")

    existing = db.scalar(select(User).where(func.lower(User.username) == normalized))
    if existing:
        raise HTTPException(status_code=409, detail="Username is already registered.")

    display = (payload.display_name or payload.username).strip()
    user = User(
        username=normalized,
        display_name=display,
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(user)
    return AuthResponse(access_token=token, user=_to_user_response(user))


@router.post("/login", response_model=AuthResponse)
def login(payload: AuthLoginRequest, db: Session = Depends(get_db)) -> AuthResponse:
    """Authenticate an existing operator account and return a JWT."""
    normalized = payload.username.strip().lower()
    user = db.scalar(select(User).where(func.lower(User.username) == normalized))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    token = create_access_token(user)
    return AuthResponse(access_token=token, user=_to_user_response(user))


@router.post("/demo", response_model=AuthResponse)
def demo_login(db: Session = Depends(get_db)) -> AuthResponse:
    """Sign into the local operator account when ALLOW_DEMO_LOGIN is enabled."""
    settings = get_settings()
    if not settings.allow_demo_login:
        raise HTTPException(status_code=403, detail="Demo login is disabled.")

    user = db.scalar(select(User).where(User.username == "operator"))
    if not user:
        user = User(
            username="operator",
            display_name="Local Operator",
            password_hash=hash_password("operator-local"),
        )
        db.add(user)
        db.commit()
        db.refresh(user)

    token = create_access_token(user)
    return AuthResponse(access_token=token, user=_to_user_response(user))


@router.get("/me", response_model=UserResponse)
def me(current_user: User = Depends(get_current_user)) -> UserResponse:
    """Return the currently authenticated user's profile."""
    return _to_user_response(current_user)
