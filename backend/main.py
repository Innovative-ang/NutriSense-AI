from __future__ import annotations

import asyncio
from collections import defaultdict, deque
import hashlib
import html
import json
import os
import re
import secrets
import smtplib
import threading
import time
from email.message import EmailMessage
from email.utils import parseaddr
from io import BytesIO
from contextlib import contextmanager
from datetime import date as calendar_date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import (Boolean, DateTime, Float, ForeignKey, Integer, JSON, LargeBinary,
                        String, Text, UniqueConstraint, create_engine, delete, select, text)
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker
from docx import Document as DocxDocument
from pypdf import PdfReader
try:
    from .indian_food_catalog import indian_food_recommendations, indian_planning_foods, search_indian_foods
    from .lab_ocr import IMAGE_EXTENSIONS, normalize_ocr_lab_text, ocr_image_bytes, ocr_pdf_bytes
    from .ml_engine import (
        assess_dietary_deficiency_risk,
        list_models as list_deficiency_models,
        predict as predict_deficiencies,
        predict_iron_from_cbc,
        predict_multilabel,
    )
except ImportError:
    from indian_food_catalog import indian_food_recommendations, indian_planning_foods, search_indian_foods
    from lab_ocr import IMAGE_EXTENSIONS, normalize_ocr_lab_text, ocr_image_bytes, ocr_pdf_bytes
    from ml_engine import (
        assess_dietary_deficiency_risk,
        list_models as list_deficiency_models,
        predict as predict_deficiencies,
        predict_iron_from_cbc,
        predict_multilabel,
    )

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")
DATABASE_URL = os.getenv("DATABASE_URL", "")
USDA_API_KEY = os.getenv("USDA_API_KEY", "")
APP_BASE_URL = os.getenv("APP_BASE_URL", "http://localhost:3000").rstrip("/")
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
    if origin.strip()
] or ["http://localhost:3000", "http://127.0.0.1:3000"]
COOKIE = "nutrisense_session"
SESSION_DAYS = 14
INACTIVE_ACCOUNT_DAYS = max(1, int(os.getenv("INACTIVE_ACCOUNT_DAYS", "60") or "60"))


def _cookie_secure() -> bool:
    raw = os.getenv("COOKIE_SECURE", "").strip().lower()
    if raw in {"1", "true", "yes", "on"}:
        return True
    if raw in {"0", "false", "no", "off"}:
        return False
    return APP_BASE_URL.startswith("https://")


_RATE_LIMIT_LOCK = threading.Lock()
_RATE_LIMIT_BUCKETS: dict[str, deque[float]] = defaultdict(deque)


def reset_rate_limits() -> None:
    with _RATE_LIMIT_LOCK:
        _RATE_LIMIT_BUCKETS.clear()


def _client_ip(request: Request | None) -> str:
    if request is None:
        return "local"
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    if forwarded:
        return forwarded
    return request.client.host if request.client else "local"


def _enforce_rate_limit(scope: str, identifier: str, limit: int, window_seconds: int) -> None:
    if os.getenv("DISABLE_RATE_LIMIT", "").strip().lower() in {"1", "true", "yes"}:
        return
    key = f"{scope}:{identifier}"
    now_mono = time.monotonic()
    with _RATE_LIMIT_LOCK:
        bucket = _RATE_LIMIT_BUCKETS[key]
        while bucket and now_mono - bucket[0] >= window_seconds:
            bucket.popleft()
        if len(bucket) >= limit:
            retry_after = max(1, int(window_seconds - (now_mono - bucket[0])))
            raise HTTPException(
                status_code=429,
                detail=f"Too many attempts. Please wait {retry_after} seconds and try again.",
                headers={"Retry-After": str(retry_after)},
            )
        bucket.append(now_mono)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    password_hash: Mapped[bytes] = mapped_column(LargeBinary)
    password_salt: Mapped[bytes] = mapped_column(LargeBinary)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    avatar_data: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_active_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class UserSession(Base):
    __tablename__ = "sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class AuthToken(Base):
    __tablename__ = "auth_tokens"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    purpose: Mapped[str] = mapped_column(String(32), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), index=True)
    code_hash: Mapped[str] = mapped_column(String(64), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Profile(Base):
    __tablename__ = "profiles"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    data: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class DiaryEntry(Base):
    __tablename__ = "diary_entries"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    meal_type: Mapped[str] = mapped_column(String(30))
    food_name: Mapped[str] = mapped_column(String(120))
    portion: Mapped[str] = mapped_column(String(100), default="1 serving")
    calories: Mapped[float] = mapped_column(Float, default=0)
    protein: Mapped[float] = mapped_column(Float, default=0)
    carbs: Mapped[float] = mapped_column(Float, default=0)
    fat: Mapped[float] = mapped_column(Float, default=0)
    fiber: Mapped[float] = mapped_column(Float, default=0)
    iron: Mapped[float] = mapped_column(Float, default=0)
    vitamin_d: Mapped[float] = mapped_column(Float, default=0)
    vitamin_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    vitamin_b12: Mapped[float] = mapped_column(Float, default=0)
    folate: Mapped[float | None] = mapped_column(Float, nullable=True)
    zinc: Mapped[float | None] = mapped_column(Float, nullable=True)
    vitamin_a: Mapped[float | None] = mapped_column(Float, nullable=True)
    vitamin_e: Mapped[float | None] = mapped_column(Float, nullable=True)
    calcium: Mapped[float | None] = mapped_column(Float, nullable=True)
    magnesium: Mapped[float | None] = mapped_column(Float, nullable=True)
    recorded_nutrients: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    entry_date: Mapped[str] = mapped_column(String(10), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Assessment(Base):
    __tablename__ = "assessments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    data: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class LabResult(Base):
    __tablename__ = "lab_results"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    marker: Mapped[str] = mapped_column(String(60))
    value: Mapped[str] = mapped_column(String(60))
    unit: Mapped[str] = mapped_column(String(30), default="")
    result_date: Mapped[str] = mapped_column(String(10))
    report_group: Mapped[str | None] = mapped_column(String(36), nullable=True)
    report_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    reference_range: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Goal(Base):
    __tablename__ = "goals"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    data: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PlanRecord(Base):
    __tablename__ = "meal_plans"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    data: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PlanCheckin(Base):
    __tablename__ = "meal_plan_checkins"
    __table_args__ = (UniqueConstraint("user_id", "plan_id", "day", name="uq_plan_checkin"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    plan_id: Mapped[int] = mapped_column(ForeignKey("meal_plans.id", ondelete="CASCADE"))
    day: Mapped[str] = mapped_column(String(10))
    followed: Mapped[bool] = mapped_column(Boolean)


class RiskSnapshot(Base):
    __tablename__ = "risk_snapshots"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    nutrient: Mapped[str] = mapped_column(String(30))
    score: Mapped[float] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class FoodItem(Base):
    __tablename__ = "food_items"
    __table_args__ = (UniqueConstraint("source", "source_id", name="uq_food_source_id"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(240), index=True)
    portion: Mapped[str] = mapped_column(String(100), default="100 g")
    category: Mapped[str] = mapped_column(String(60), default="Food")
    calories: Mapped[float] = mapped_column(Float, default=0)
    protein: Mapped[float] = mapped_column(Float, default=0)
    carbs: Mapped[float] = mapped_column(Float, default=0)
    fat: Mapped[float] = mapped_column(Float, default=0)
    fiber: Mapped[float] = mapped_column(Float, default=0)
    iron: Mapped[float] = mapped_column(Float, default=0)
    vitamin_d: Mapped[float] = mapped_column(Float, default=0)
    vitamin_c: Mapped[float | None] = mapped_column(Float, nullable=True)
    vitamin_b12: Mapped[float] = mapped_column(Float, default=0)
    folate: Mapped[float | None] = mapped_column(Float, nullable=True)
    zinc: Mapped[float | None] = mapped_column(Float, nullable=True)
    vitamin_a: Mapped[float | None] = mapped_column(Float, nullable=True)
    vitamin_e: Mapped[float | None] = mapped_column(Float, nullable=True)
    calcium: Mapped[float | None] = mapped_column(Float, nullable=True)
    magnesium: Mapped[float | None] = mapped_column(Float, nullable=True)
    nutrition_basis_g: Mapped[float | None] = mapped_column(Float, nullable=True)
    recorded_nutrients: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    source: Mapped[str] = mapped_column(String(40), default="curated-demo")
    source_id: Mapped[str] = mapped_column(String(100), default="")
    barcode: Mapped[str] = mapped_column(String(32), default="", index=True)
    brand: Mapped[str] = mapped_column(String(160), default="")


engine = None
SessionFactory = None
app = FastAPI(title="NutriSense AI", version="0.2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "Authorization"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    if request.url.path.startswith("/api/auth"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


@contextmanager
def db_session() -> Iterator[Any]:
    if SessionFactory is None:
        raise RuntimeError("DATABASE_URL is missing. Add your PostgreSQL URL to backend/.env.")
    session = SessionFactory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


SEED_FOODS = [
    {"name":"Poha","portion":"1 bowl (250 g)","calories":280,"protein":6,"carbs":48,"fat":7,"fiber":4,"iron":2.2,"vitamin_d":0,"vitamin_b12":0,"category":"Breakfast"},
    {"name":"Oats with banana","portion":"1 bowl","calories":320,"protein":11,"carbs":55,"fat":7,"fiber":8,"iron":3.1,"vitamin_d":1,"vitamin_b12":0.4,"category":"Breakfast"},
    {"name":"Dal rice","portion":"1 plate","calories":430,"protein":16,"carbs":70,"fat":9,"fiber":10,"iron":4.1,"vitamin_d":0,"vitamin_b12":0,"category":"Lunch"},
    {"name":"Palak paneer with roti","portion":"1 serving","calories":460,"protein":23,"carbs":44,"fat":20,"fiber":8,"iron":5.6,"vitamin_d":0.8,"vitamin_b12":1.1,"category":"Dinner"},
    {"name":"Chickpea salad bowl","portion":"1 bowl","calories":360,"protein":17,"carbs":48,"fat":11,"fiber":12,"iron":4.8,"vitamin_d":0,"vitamin_b12":0,"category":"Lunch"},
    {"name":"Grilled chicken and quinoa","portion":"1 plate","calories":510,"protein":42,"carbs":46,"fat":17,"fiber":6,"iron":3.2,"vitamin_d":1.2,"vitamin_b12":1.8,"category":"Lunch"},
    {"name":"Curd rice","portion":"1 bowl","calories":340,"protein":11,"carbs":55,"fat":8,"fiber":2,"iron":0.8,"vitamin_d":0.2,"vitamin_b12":0.7,"category":"Dinner"},
    {"name":"Roasted chana","portion":"30 g","calories":120,"protein":6,"carbs":18,"fat":2,"fiber":5,"iron":1.7,"vitamin_d":0,"vitamin_b12":0,"category":"Snacks"},
    {"name":"Banana","portion":"1 medium","calories":105,"protein":1.3,"carbs":27,"fat":0.4,"fiber":3.1,"iron":0.3,"vitamin_d":0,"vitamin_b12":0,"category":"Snacks"},
    {"name":"Boiled egg","portion":"2 eggs","calories":156,"protein":13,"carbs":1,"fat":11,"fiber":0,"iron":1.8,"vitamin_d":2.2,"vitamin_b12":1.1,"category":"Breakfast"},
]


@app.on_event("startup")
def startup() -> None:
    global engine, SessionFactory
    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL is missing. Create backend/.env from .env.example and set your PostgreSQL URL.")
    url = DATABASE_URL
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg://", 1)
    elif url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)
    engine = create_engine(url, pool_pre_ping=True)
    SessionFactory = sessionmaker(bind=engine, expire_on_commit=False)
    Base.metadata.create_all(engine)
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE"))
        connection.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ"))
        connection.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data TEXT"))
        connection.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ"))
        connection.execute(text("UPDATE users SET last_active_at = created_at WHERE last_active_at IS NULL"))
        connection.execute(text("ALTER TABLE lab_results ADD COLUMN IF NOT EXISTS report_group VARCHAR(36)"))
        connection.execute(text("ALTER TABLE lab_results ADD COLUMN IF NOT EXISTS report_name VARCHAR(255)"))
        connection.execute(text("ALTER TABLE lab_results ADD COLUMN IF NOT EXISTS reference_range VARCHAR(255)"))
        connection.execute(text("ALTER TABLE diary_entries ADD COLUMN IF NOT EXISTS vitamin_c FLOAT"))
        connection.execute(text("ALTER TABLE diary_entries ADD COLUMN IF NOT EXISTS recorded_nutrients JSON"))
        connection.execute(text("ALTER TABLE food_items ADD COLUMN IF NOT EXISTS vitamin_c FLOAT"))
        connection.execute(text("ALTER TABLE food_items ADD COLUMN IF NOT EXISTS recorded_nutrients JSON"))
        for table in ("diary_entries", "food_items"):
            for col in ("folate", "zinc", "vitamin_a", "vitamin_e", "calcium", "magnesium"):
                connection.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} FLOAT"))
    with db_session() as session:
        if session.scalar(select(FoodItem.id).limit(1)) is None:
            for item in SEED_FOODS:
                recorded = [k for k in ("calories", "protein", "carbs", "fat", "fiber", "iron", "vitamin_d", "vitamin_b12") if item.get(k) is not None]
                session.add(FoodItem(**item, recorded_nutrients=recorded, source="curated-demo", source_id=item["name"]))
    cleanup_inactive_accounts()
    _start_cleanup_worker()


def now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)


def _delete_user_records(session: Any, db_user: User) -> None:
    """Remove all child health, auth, and tracking rows for an account before deleting the user."""
    for model in (
        PlanCheckin, PlanRecord, RiskSnapshot, Goal, LabResult,
        Assessment, DiaryEntry, Profile, AuthToken, UserSession,
    ):
        session.execute(delete(model).where(model.user_id == db_user.id))
    session.delete(db_user)


_CLEANUP_LOCK = threading.Lock()
_CLEANUP_LAST_MONO: float | None = None
_CLEANUP_WORKER_STARTED = False


def cleanup_inactive_accounts(days: int | None = None) -> int:
    """Delete accounts (and expired sessions) with no login/API activity for `INACTIVE_ACCOUNT_DAYS`."""
    global _CLEANUP_LAST_MONO
    if SessionFactory is None:
        return 0
    retention_days = INACTIVE_ACCOUNT_DAYS if days is None else max(1, int(days))
    cutoff = now() - timedelta(days=retention_days)
    deleted_count = 0
    with _CLEANUP_LOCK:
        with db_session() as session:
            session.execute(delete(UserSession).where(UserSession.expires_at < now()))
            candidates = session.scalars(select(User)).all()
            for candidate in candidates:
                last_seen = _as_utc(candidate.last_active_at or candidate.created_at)
                if last_seen is not None and last_seen < cutoff:
                    _delete_user_records(session, candidate)
                    deleted_count += 1
        _CLEANUP_LAST_MONO = time.monotonic()
    return deleted_count


def _maybe_cleanup_inactive_accounts() -> None:
    """Opportunistic rate-limited cleanup trigger (at most once every 6 hours)."""
    current_mono = time.monotonic()
    if _CLEANUP_LAST_MONO is not None and current_mono - _CLEANUP_LAST_MONO < 21600:
        return
    try:
        cleanup_inactive_accounts()
    except Exception:
        pass


def _start_cleanup_worker() -> None:
    global _CLEANUP_WORKER_STARTED
    if _CLEANUP_WORKER_STARTED or os.getenv("DISABLE_CLEANUP_LOOP", "").strip().lower() in {"1", "true", "yes"}:
        return
    _CLEANUP_WORKER_STARTED = True

    def _loop() -> None:
        while True:
            time.sleep(43200)
            try:
                cleanup_inactive_accounts()
            except Exception:
                pass

    threading.Thread(target=_loop, name="inactive-account-cleanup", daemon=True).start()


def make_password(password: str, salt: bytes | None = None) -> tuple[bytes, bytes]:
    salt = salt or secrets.token_bytes(16)
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=64), salt


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def current_user(request: Request) -> User:
    token = request.cookies.get(COOKIE)
    if not token:
        raise HTTPException(status_code=401, detail="Please sign in to continue.")
    current_ts = now()
    with db_session() as session:
        row = session.scalar(select(User).join(UserSession, UserSession.user_id == User.id).where(
            UserSession.token_hash == token_digest(token), UserSession.expires_at > current_ts))
        if not row:
            raise HTTPException(status_code=401, detail="Your session expired. Please sign in again.")
        last_seen = _as_utc(row.last_active_at)
        if last_seen is None or (current_ts - last_seen) >= timedelta(hours=1):
            row.last_active_at = current_ts
        return UserIdentity(row.id, row.email)


class UserIdentity:
    def __init__(self, user_id: int, email: str):
        self.id = user_id
        self.email = email


def set_session(response: Response, user_id: int) -> None:
    token = secrets.token_urlsafe(32)
    with db_session() as session:
        session.add(UserSession(token_hash=token_digest(token), user_id=user_id,
                                expires_at=now() + timedelta(days=SESSION_DAYS)))
    response.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=_cookie_secure(),
                        max_age=SESSION_DAYS * 24 * 60 * 60, path="/")


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)


class EmailRequestPayload(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class VerifyEmailPayload(BaseModel):
    email: str | None = Field(default=None, min_length=3, max_length=254)
    code: str | None = Field(default=None, min_length=6, max_length=12)
    token: str | None = Field(default=None, min_length=12, max_length=200)


class ResetPasswordPayload(BaseModel):
    email: str | None = Field(default=None, min_length=3, max_length=254)
    code: str | None = Field(default=None, min_length=6, max_length=12)
    token: str | None = Field(default=None, min_length=12, max_length=200)
    new_password: str = Field(min_length=8, max_length=128)


class ChangePasswordPayload(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class DeleteAccountPayload(BaseModel):
    password: str = Field(min_length=1, max_length=128)


def _smtp_config() -> dict[str, Any]:
    host = os.getenv("SMTP_HOST", "").strip()
    port_raw = os.getenv("SMTP_PORT", "587").strip()
    try:
        port = int(port_raw) if port_raw else 587
    except ValueError:
        port = 587
    user = os.getenv("SMTP_USER", "").strip()
    password = os.getenv("SMTP_PASSWORD", "")
    sender = os.getenv("EMAIL_FROM", "").strip() or os.getenv("SMTP_FROM", "").strip() or user
    use_ssl = os.getenv("SMTP_USE_SSL", "false").strip().lower() in {"1", "true", "yes", "on"}
    use_tls = os.getenv("SMTP_USE_TLS", "true").strip().lower() in {"1", "true", "yes", "on"}
    return {
        "host": host, "port": port, "user": user, "password": password,
        "sender": sender, "use_ssl": use_ssl, "use_tls": use_tls,
    }


def _email_provider() -> str:
    cfg = _smtp_config()
    if os.getenv("BREVO_API_KEY", "").strip() and cfg["sender"]:
        return "brevo_api"
    if os.getenv("RESEND_API_KEY", "").strip() and cfg["sender"]:
        return "resend_api"
    if cfg["host"] and cfg["sender"]:
        return "smtp"
    return "unconfigured"


def smtp_configured() -> bool:
    return _email_provider() != "unconfigured"


def send_email(to_email: str, subject: str, text_body: str, html_body: str | None = None) -> None:
    """Deliver a transactional auth email via Brevo API, Resend API, or configured SMTP."""
    cfg = _smtp_config()
    provider = _email_provider()
    if provider == "brevo_api":
        sender_name, sender_email = parseaddr(cfg["sender"])
        payload: dict[str, Any] = {
            "sender": {"email": sender_email or cfg["sender"], **({"name": sender_name} if sender_name else {})},
            "to": [{"email": to_email}],
            "subject": subject,
            "textContent": text_body,
        }
        if html_body:
            payload["htmlContent"] = html_body
        response = httpx.post(
            "https://api.brevo.com/v3/smtp/email",
            headers={"api-key": os.getenv("BREVO_API_KEY", "").strip(), "Accept": "application/json"},
            json=payload,
            timeout=15,
        )
        response.raise_for_status()
        return
    if provider == "resend_api":
        payload = {
            "from": cfg["sender"],
            "to": [to_email],
            "subject": subject,
            "text": text_body,
        }
        if html_body:
            payload["html"] = html_body
        response = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {os.getenv('RESEND_API_KEY', '').strip()}"},
            json=payload,
            timeout=15,
        )
        response.raise_for_status()
        return
    if provider != "smtp":
        raise RuntimeError(
            "Email delivery service is not configured. Set BREVO_API_KEY / RESEND_API_KEY + EMAIL_FROM, or SMTP_HOST, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM in backend/.env."
        )
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = cfg["sender"]
    message["To"] = to_email
    message.set_content(text_body)
    if html_body:
        message.add_alternative(html_body, subtype="html")
    if cfg["use_ssl"]:
        with smtplib.SMTP_SSL(cfg["host"], cfg["port"], timeout=15) as server:
            if cfg["user"] and cfg["password"]:
                server.login(cfg["user"], cfg["password"])
            server.send_message(message)
    else:
        with smtplib.SMTP(cfg["host"], cfg["port"], timeout=15) as server:
            server.ehlo()
            if cfg["use_tls"]:
                server.starttls()
                server.ehlo()
            if cfg["user"] and cfg["password"]:
                server.login(cfg["user"], cfg["password"])
            server.send_message(message)


def _create_auth_token(session: Any, user_id: int, purpose: str, ttl_minutes: int = 15) -> tuple[str, str]:
    current = now()
    active_tokens = session.scalars(
        select(AuthToken).where(
            AuthToken.user_id == user_id,
            AuthToken.purpose == purpose,
            AuthToken.used_at.is_(None),
        )
    ).all()
    for stale in active_tokens:
        stale.used_at = current
    code = f"{secrets.randbelow(1_000_000):06d}"
    token = secrets.token_urlsafe(24)
    session.add(
        AuthToken(
            user_id=user_id,
            purpose=purpose,
            token_hash=token_digest(token),
            code_hash=token_digest(f"{user_id}:{purpose}:{code}"),
            expires_at=current + timedelta(minutes=ttl_minutes),
            created_at=current,
        )
    )
    return code, token


def _send_welcome_email(to_email: str) -> None:
    text_body = (
        "Successfully registered on NutriSense AI!\n\n"
        f"Your account ({to_email}) has been created. Sign in anytime at {APP_BASE_URL} to track meals, "
        "screen micronutrient risks, and view personalized diet recommendations.\n\n"
        "If you ever forget your password, you can reset it from the Sign-in page using a 6-digit email code."
    )
    html_body = (
        f"<div style='font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#12342c'>"
        f"<h2 style='margin:0 0 10px;color:#0f766e'>Welcome to NutriSense AI!</h2>"
        f"<p>Your account (<b>{html.escape(to_email)}</b>) is <b>successfully registered on NutriSense AI</b>.</p>"
        f"<p>You can now sign in to build your personal health profile, log meals, and inspect micronutrient screening insights.</p>"
        f"<p style='margin:18px 0'><a href='{html.escape(APP_BASE_URL)}' style='background:#0f766e;color:#fff;padding:11px 18px;border-radius:9px;text-decoration:none;font-weight:700'>Open NutriSense AI</a></p>"
        f"<p style='font-size:12px;color:#5b746d'>If you forget your password later, use Forgot password on the sign-in screen.</p></div>"
    )
    send_email(to_email, "Successfully registered on NutriSense AI", text_body, html_body)


def _send_verification_email(to_email: str, code: str, token: str) -> None:
    link = f"{APP_BASE_URL}/?verify_token={token}"
    text_body = (
        f"Verify your NutriSense AI email address\n\n"
        f"Your 6-digit verification code is: {code}\n"
        f"Or verify in one click: {link}\n\n"
        f"This code expires in 30 minutes. If you did not request this, you can ignore this email."
    )
    html_body = (
        f"<div style='font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#12342c'>"
        f"<h2 style='margin:0 0 10px;color:#0f766e'>Verify your NutriSense AI email</h2>"
        f"<p>Use this 6-digit verification code in Settings or click the button below:</p>"
        f"<p style='font-size:28px;font-weight:800;letter-spacing:6px;background:#ecfdf5;padding:12px 18px;border-radius:10px;display:inline-block;color:#065f46'>{html.escape(code)}</p>"
        f"<p style='margin:18px 0'><a href='{html.escape(link)}' style='background:#0f766e;color:#fff;padding:11px 18px;border-radius:9px;text-decoration:none;font-weight:700'>Verify Email Address</a></p>"
        f"<p style='font-size:12px;color:#5b746d'>This code expires in 30 minutes.</p></div>"
    )
    send_email(to_email, "Verify your NutriSense AI email address", text_body, html_body)


def _send_reset_email(to_email: str, code: str, token: str) -> None:
    link = f"{APP_BASE_URL}/?reset_token={token}"
    text_body = (
        f"Reset your NutriSense AI password\n\n"
        f"Your 6-digit password reset code is: {code}\n"
        f"Or open this link to choose a new password: {link}\n\n"
        f"This code expires in 15 minutes. If you did not request a reset, you can safely ignore this email."
    )
    html_body = (
        f"<div style='font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#12342c'>"
        f"<h2 style='margin:0 0 10px;color:#0f766e'>Reset your NutriSense AI password</h2>"
        f"<p>Enter this 6-digit reset code on the sign-in page or click below:</p>"
        f"<p style='font-size:28px;font-weight:800;letter-spacing:6px;background:#fef3c7;padding:12px 18px;border-radius:10px;display:inline-block;color:#92400e'>{html.escape(code)}</p>"
        f"<p style='margin:18px 0'><a href='{html.escape(link)}' style='background:#0f766e;color:#fff;padding:11px 18px;border-radius:9px;text-decoration:none;font-weight:700'>Reset Password</a></p>"
        f"<p style='font-size:12px;color:#5b746d'>This code expires in 15 minutes.</p></div>"
    )
    send_email(to_email, "Reset your NutriSense AI password", text_body, html_body)


def _send_password_changed_email(to_email: str) -> None:
    text_body = (
        "Your NutriSense AI password was just changed.\n\n"
        "All other active sessions have been signed out. If you did not make this change, reset your password immediately."
    )
    html_body = (
        "<div style='font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#12342c'>"
        "<h2 style='margin:0 0 10px;color:#0f766e'>Your NutriSense AI password was updated</h2>"
        "<p>Your password was changed and other active sessions were signed out.</p>"
        "<p style='font-size:12px;color:#5b746d'>If you did not make this change, reset your password immediately.</p></div>"
    )
    send_email(to_email, "Your NutriSense AI password was updated", text_body, html_body)


class ProfilePayload(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    age: int = Field(ge=13, le=120)
    gender: str = Field(min_length=1, max_length=30)
    height: float = Field(gt=50, lt=250)
    weight: float = Field(gt=20, lt=400)
    activity: str = "Moderate"
    diet: str = "No preference"
    allergies: str = ""
    conditions: str = ""
    goal: str = "Balanced nutrition"


class AvatarPayload(BaseModel):
    avatar: str = Field(min_length=1, max_length=650_000)


class DiaryPayload(BaseModel):
    meal_type: str = Field(min_length=1, max_length=30)
    food_name: str = Field(min_length=1, max_length=120)
    portion: str = Field(default="1 serving", max_length=100)
    calories: float = Field(default=0, ge=0, le=10000)
    protein: float = Field(default=0, ge=0, le=1000)
    carbs: float = Field(default=0, ge=0, le=1000)
    fat: float = Field(default=0, ge=0, le=1000)
    fiber: float = Field(default=0, ge=0, le=1000)
    iron: float = Field(default=0, ge=0, le=1000)
    vitamin_d: float = Field(default=0, ge=0, le=10000)
    vitamin_c: float | None = Field(default=None, ge=0, le=10000, allow_inf_nan=False)
    vitamin_b12: float = Field(default=0, ge=0, le=10000)
    folate: float | None = Field(default=None, ge=0, le=50000, allow_inf_nan=False)
    zinc: float | None = Field(default=None, ge=0, le=1000, allow_inf_nan=False)
    vitamin_a: float | None = Field(default=None, ge=0, le=100000, allow_inf_nan=False)
    vitamin_e: float | None = Field(default=None, ge=0, le=5000, allow_inf_nan=False)
    calcium: float | None = Field(default=None, ge=0, le=20000, allow_inf_nan=False)
    magnesium: float | None = Field(default=None, ge=0, le=10000, allow_inf_nan=False)
    recorded_nutrients: list[str] | None = Field(default=None, max_length=20)
    entry_date: str = Field(default_factory=lambda: now().date().isoformat())


class DeficiencyPredictionPayload(BaseModel):
    features: dict[str, float | None] = Field(default_factory=dict)
    blood_tests: dict[str, dict[str, Any] | None] = Field(default_factory=dict)


class IronPredictionPayload(BaseModel):
    age: int = Field(ge=20, le=49)
    cohort_confirmed: bool
    crp_mg_l: float = Field(ge=0, le=5, allow_inf_nan=False)
    bmi: float = Field(gt=0, allow_inf_nan=False)
    iron_mg: float = Field(ge=0, allow_inf_nan=False)
    vitamin_c_mg: float = Field(ge=0, allow_inf_nan=False)
    protein_g: float = Field(ge=0, allow_inf_nan=False)
    energy_kcal: float = Field(gt=0, allow_inf_nan=False)
    hemoglobin_g_dl: float = Field(gt=0, allow_inf_nan=False)
    mcv_fl: float = Field(gt=0, allow_inf_nan=False)
    mch_pg: float = Field(gt=0, allow_inf_nan=False)
    rdw_pct: float = Field(gt=0, allow_inf_nan=False)


class AssessmentPayload(BaseModel):
    symptoms: list[str] = Field(default_factory=list)
    notes: str = Field(default="", max_length=1000)


class PlanPayload(BaseModel):
    days: list[dict[str, Any]] = Field(min_length=7, max_length=7)


class CheckinPayload(BaseModel):
    day: calendar_date
    followed: bool


class LabPayload(BaseModel):
    marker: str = Field(min_length=1, max_length=60)
    value: str = Field(min_length=1, max_length=60)
    unit: str = Field(default="", max_length=30)
    result_date: str = Field(default_factory=lambda: now().date().isoformat())
    report_group: str | None = Field(default=None, max_length=36)
    report_name: str | None = Field(default=None, max_length=255)
    reference_range: str | None = Field(default=None, max_length=255)


LAB_LABELS = {
    "Vitamin D": r"(?:(?:25\s*[- ]?\s*(?:oh|hydroxy)\s*[- ]?\s*)?vitamin\s*[- ]?\s*d(?:\s*3)?(?:\s*\(?\s*25\s*[- ]?\s*oh\s*\)?)?)(?:\s*\(total\))?",
    "Vitamin B12": r"(?:(?:serum|total)\s+)*(?:vitamin\s*[- ]?\s*b\s*[- ]?\s*12|b\s*[- ]?\s*12|cobalamin)(?:\s*\(serum\))?",
    "Hemoglobin": r"(?:ha?emoglobin|hb)",
    "RBC Count": r"(?:rbc|red\s+blood\s+cell)\s+count",
    "WBC Count": r"(?:wbc|total\s+leuko[ck]yte)\s+count",
    "Platelet Count": r"(?:platelet|thrombocyte)\s+count",
    "MCHC": r"mchc",
    "MCV": r"(?:mcv|mean\s+corpuscular\s+volume(?:\s*\(mcv\))?)",
    "MCH": r"(?:mch|mean\s+corpuscular\s+hemoglobin(?:\s*\(mch\))?)(?!\s+concentration)",
    "RDW CV": r"(?:rdw(?:\s*[- ]\s*cv)?|red\s+cell\s+distribution\s+width\s*\(rdw\s*[- ]?\s*cv\))(?!\s*[- ]\s*sd)",
    "Neutrophils": r"neutrophils?",
    "Lymphocytes": r"lymphocytes?",
    "Eosinophils": r"eosinophils?",
    "Monocytes": r"monocytes?",
    "Basophils": r"basophils?",
    "Ferritin": r"(?:serum\s+)?ferritin",
    "Iron": r"(?:serum\s+iron|iron)",
    "Vitamin C": r"(?:vitamin\s*c|ascorbic\s+acid)",
    "RBC Folate": r"(?:(?:rbc|red(?:\s+blood)?\s+cell|erythrocyte)\s+folate|folate[, ]+\(?(?:rbc|red(?:\s+blood)?\s+cell|erythrocyte)\)?)",
    "Folate": r"(?:(?:serum|total)\s+)*(?:folate|folic\s+acid)(?:\s*(?:,\s*serum|\(serum\)))?",
    "Vitamin A": r"(?:serum\s+)?(?:vitamin\s+a(?:\s*\(retinol\))?|retinol)(?:\s*(?:,\s*serum|\(serum\)))?",
    "Zinc": r"(?:(?:serum|plasma)\s+)?zinc(?:\s*(?:,\s*(?:serum|plasma)|\((?:serum|plasma)\)))?(?!\s*[,(-]?\s*(?:protoporphyrin|rbc|erythrocyte|whole\s+blood)\b)",
    "hs-CRP": r"(?:hs[\s-]*crp|high[\s-]+sensitivity\s+c[\s-]*reactive\s+protein)(?:\s*\(hs[\s-]*crp\))?",
    "Serum cotinine": r"(?:serum\s+cotinine|cotinine\s*(?:,\s*serum|\(serum\)))",
    "Calcium": r"(?:serum\s+)?calcium",
    "Magnesium": r"(?:(?:serum|plasma)\s+)?magnesium",
    "Copper": r"(?:(?:serum|plasma)\s+)?copper(?:\s*(?:,\s*(?:serum|plasma)|\((?:serum|plasma)\)))?",
    "Selenium": r"(?:(?:serum|plasma)\s+)?selenium(?:\s*(?:,\s*(?:serum|plasma)|\((?:serum|plasma)\)))?",
    "Vitamin E": r"(?:(?:serum|plasma)\s+)?(?:vitamin\s+e(?:\s*\(\s*(?:alpha|α)[\s–-]*tocopherol\s*\))?|(?:alpha|α)[\s–-]*tocopherol)",
    "Fasting glucose": r"(?:(?:fasting\s+)?(?:blood\s+)?)glucose",
}
LAB_LABEL_RE = re.compile(r"^\s*(?P<label>" + "|".join(LAB_LABELS.values()) + r")(?=\s|[:=])", re.IGNORECASE)
# Report extractors may place the unit either before or after the result column.
# Keep the common CBC count units as well as the concentration units supported above.
LAB_UNIT_RE = re.compile(
    r"(?:million\s*/\s*cmm|mill(?:ion)?\s*/\s*cumm|(?:cells?\s*)?/?\s*cumm|"
    r"g\s*/\s*dL|g\s*/\s*L|mg\s*/\s*dL|mg\s*/\s*L|ng\s*/\s*mL|pg\s*/\s*mL|"
    r"[npm]mol\s*/\s*L|ng\s*/\s*L|(?:µ|μ|u)mol\s*/\s*L|(?:(?:µ|μ|u)g|mcg)\s*/\s*(?:dL|mL|L)|/\s*cmm|fL|pg|%)",
    re.IGNORECASE,
)


class GoalsPayload(BaseModel):
    calories: int = Field(default=2000, ge=500, le=10000)
    water: float = Field(default=2.0, ge=0.2, le=10)
    protein: int = Field(default=75, ge=10, le=500)
    carbs: int = Field(default=250, ge=10, le=1000)
    fiber: int = Field(default=30, ge=1, le=200)
    focus: str = "Balanced nutrition"


NUTRIENT_NUMBERS = {
    "208": "calories", "203": "protein", "205": "carbs", "204": "fat", "291": "fiber",
    "303": "iron", "328": "vitamin_d", "401": "vitamin_c", "418": "vitamin_b12",
    "435": "folate", "309": "zinc", "320": "vitamin_a", "323": "vitamin_e",
    "301": "calcium", "304": "magnesium",
}
NULLABLE_NUTRIENTS = {"vitamin_c", "folate", "zinc", "vitamin_a", "vitamin_e", "calcium", "magnesium"}


def food_dict(food: FoodItem) -> dict[str, Any]:
    return {"id": food.id, "name": food.name, "food_name": food.name, "portion": food.portion,
            "category": food.category, "calories": food.calories, "protein": food.protein,
            "carbs": food.carbs, "fat": food.fat, "fiber": food.fiber, "iron": food.iron,
            "vitamin_d": food.vitamin_d, "vitamin_c": food.vitamin_c, "vitamin_b12": food.vitamin_b12,
            "folate": food.folate, "zinc": food.zinc, "vitamin_a": food.vitamin_a,
            "vitamin_e": food.vitamin_e, "calcium": food.calcium, "magnesium": food.magnesium,
            "source": food.source, "source_id": food.source_id,
            "brand": food.brand, "barcode": food.barcode,
            "nutrition_basis_g": food.nutrition_basis_g, "recorded_nutrients": food.recorded_nutrients}


def usda_search(query: str, session) -> list[dict[str, Any]]:
    if not USDA_API_KEY or len(query.strip()) < 2:
        return []
    try:
        response = httpx.post("https://api.nal.usda.gov/fdc/v1/foods/search",
                              params={"api_key": USDA_API_KEY},
                              json={"query": query, "pageSize": 10}, timeout=12)
        response.raise_for_status()
        results = []
        seen_ids: set[str] = set()
        for raw in response.json().get("foods", []):
            source_id = str(raw.get("fdcId", "")).strip()
            if not source_id or source_id in seen_ids:
                continue
            seen_ids.add(source_id)
            nutrients = {key: None if key in NULLABLE_NUTRIENTS else 0.0 for key in NUTRIENT_NUMBERS.values()}
            recorded: set[str] = set()
            for nutrient in raw.get("foodNutrients", []):
                number = str(nutrient.get("nutrientNumber", ""))
                value = nutrient.get("value")
                if value is None or value == "":
                    continue
                name = NUTRIENT_NUMBERS.get(number)
                if name:
                    nutrients[name] = float(value)
                    recorded.add(name)
                elif number == "324" and "vitamin_d" not in recorded:
                    # USDA 324 is vitamin D in IU; normalize to micrograms.
                    nutrients["vitamin_d"] = float(value) / 40
                    recorded.add("vitamin_d")
                elif number == "417" and "folate" not in recorded:
                    nutrients["folate"] = float(value)
                    recorded.add("folate")
            values = {
                "name": raw.get("description", "Food")[:240],
                "portion": "100 g",
                "category": "Food",
                "nutrition_basis_g": 100,
                "source": "usda",
                "source_id": source_id,
                "barcode": "",
                "brand": raw.get("brandOwner", "")[:160],
                "recorded_nutrients": sorted(recorded),
                **nutrients,
            }
            statement = pg_insert(FoodItem).values(**values)
            statement = statement.on_conflict_do_update(
                constraint="uq_food_source_id",
                set_={key: getattr(statement.excluded, key) for key in values if key not in {"source", "source_id"}},
            ).returning(FoodItem.id)
            food_id = session.scalar(statement)
            item = session.scalar(
                select(FoodItem).where(FoodItem.id == food_id).execution_options(populate_existing=True)
            )
            results.append(item)
        return [food_dict(item) for item in results]
    except (httpx.HTTPError, ValueError, KeyError):
        return []


def _off_nutrient(nutriments: dict[str, Any], off_key: str, target_unit: str) -> float | None:
    raw = nutriments.get(f"{off_key}_100g")
    if raw is None or raw == "":
        return None
    try:
        val = float(raw)
    except (TypeError, ValueError):
        return None
    unit = str(nutriments.get(f"{off_key}_unit") or "").strip().lower().replace("μ", "u").replace("µ", "u")
    if target_unit == "mg":
        if unit == "g":
            val *= 1000.0
        elif unit == "ug" or unit == "mcg":
            val /= 1000.0
    elif target_unit == "ug":
        if unit == "g":
            val *= 1_000_000.0
        elif unit == "mg":
            val *= 1000.0
    return round(val, 4)


def _evaluate_packaged_food(food: dict[str, Any], meta: dict[str, Any], profile: dict[str, Any] | None = None) -> dict[str, Any]:
    pros: list[str] = []
    concerns: list[str] = []
    diet_conflict = False

    sugars = meta.get("sugars_100g")
    sat_fat = meta.get("saturated_fat_100g")
    sodium_mg = meta.get("sodium_mg")
    nova = meta.get("nova_group")
    nutriscore = str(meta.get("nutriscore_grade") or "").strip().lower()
    ingredients = str(meta.get("ingredients_text") or "").lower()
    allergens = " ".join(str(a).lower() for a in (meta.get("allergens_tags") or []))
    combined_text = f"{food.get('name', '').lower()} {ingredients} {allergens}"

    if profile:
        diet = str(profile.get("diet") or "").strip().lower()
        if diet in {"vegan", "vegetarian", "eggetarian"} and re.search(
            r"\b(chicken|fish|meat|beef|pork|mutton|gelatin|prawn|shrimp|salmon|tuna|anchov|lard)\b", combined_text
        ):
            concerns.append(f"Contains non-vegetarian ingredients (conflicts with {profile.get('diet')} preference)")
            diet_conflict = True
        if diet in {"vegan", "vegetarian"} and re.search(r"\b(egg|eggs|egg white|albumen)\b", combined_text):
            concerns.append(f"Contains egg (conflicts with {profile.get('diet')} preference)")
            diet_conflict = True
        if diet == "vegan" and re.search(r"\b(milk|dairy|whey|casein|butter|ghee|cheese|paneer|cream|yogurt|honey|lactose)\b", combined_text):
            concerns.append("Contains dairy or honey (conflicts with Vegan preference)")
            diet_conflict = True
        raw_allergies = [
            term.strip().lower() for term in re.split(r"[,;&\n]+", str(profile.get("allergies") or ""))
            if term.strip() and term.strip().lower() not in {"none", "no", "na", "n/a", "nil"}
        ]
        for allergy in raw_allergies:
            if allergy in combined_text:
                concerns.append(f"Possible allergen match: {allergy}")
                diet_conflict = True

    protein = float(food.get("protein") or 0)
    fiber = float(food.get("fiber") or 0)
    calories = float(food.get("calories") or 0)
    if protein >= 8:
        pros.append(f"Good protein source ({protein:.1f} g / 100 g)")
    if fiber >= 4:
        pros.append(f"Good dietary fiber ({fiber:.1f} g / 100 g)")
    if float(food.get("iron") or 0) >= 2.5:
        pros.append(f"Notable iron ({float(food['iron']):.1f} mg / 100 g)")
    if float(food.get("calcium") or 0) >= 120:
        pros.append(f"Rich in calcium ({float(food['calcium']):.0f} mg / 100 g)")

    if sugars is not None:
        if sugars > 15:
            concerns.append(f"High sugar ({sugars:.1f} g / 100 g — WHO advises limiting free sugars)")
        elif sugars <= 5:
            pros.append(f"Low sugar ({sugars:.1f} g / 100 g)")
    if sat_fat is not None:
        if sat_fat > 5:
            concerns.append(f"High saturated fat ({sat_fat:.1f} g / 100 g)")
        elif sat_fat <= 1.5:
            pros.append(f"Low saturated fat ({sat_fat:.1f} g / 100 g)")
    if sodium_mg is not None:
        if sodium_mg > 600:
            concerns.append(f"High sodium ({sodium_mg:.0f} mg / 100 g)")
        elif sodium_mg <= 120:
            pros.append(f"Low sodium ({sodium_mg:.0f} mg / 100 g)")
    if nova in {1, 2}:
        pros.append(f"Minimally processed (NOVA {nova})")
    elif nova == 4:
        concerns.append("Ultra-processed food (NOVA 4)")

    if nutriscore in {"a", "b"}:
        pros.insert(0, f"Nutri-Score {nutriscore.upper()} (favorable nutrition profile)")
    elif nutriscore in {"d", "e"}:
        concerns.append(f"Nutri-Score {nutriscore.upper()} (low overall nutritional quality)")

    if not pros and calories > 0 and not concerns:
        pros.append("Moderate calorie profile per 100 g")

    if diet_conflict:
        verdict, headline = "avoid", "Not suitable for your saved diet or allergies"
    elif (sugars is not None and sugars > 18) or (sodium_mg is not None and sodium_mg > 650) or nutriscore in {"d", "e"} or (nova == 4 and len(concerns) >= 2):
        verdict, headline = "limit", "Limit / Occasional treat — high sugar, salt, or ultra-processed"
    elif concerns or nova == 3 or nutriscore == "c":
        verdict, headline = "moderate", "Moderate choice — watch portion sizes"
    else:
        verdict, headline = "healthy", "Healthy choice — safe & balanced for regular intake"

    return {
        "verdict": verdict,
        "headline": headline,
        "nutriscore_grade": nutriscore.upper() if nutriscore in {"a", "b", "c", "d", "e"} else None,
        "nova_group": nova,
        "sugars_100g": sugars,
        "saturated_fat_100g": sat_fat,
        "sodium_mg": sodium_mg,
        "ingredients_text": (meta.get("ingredients_text") or "")[:400],
        "image_url": meta.get("image_url"),
        "pros": pros[:5],
        "concerns": concerns[:5],
    }


def openfoodfacts_barcode(barcode: str, session, profile: dict[str, Any] | None = None) -> dict[str, Any] | None:
    existing = session.scalar(select(FoodItem).where(FoodItem.source == "openfoodfacts", FoodItem.barcode == barcode))
    meta: dict[str, Any] = {}
    product: dict[str, Any] = {}
    try:
        response = httpx.get(
            f"https://world.openfoodfacts.org/api/v3/product/{barcode}.json",
            headers={"User-Agent": "NutriSenseAI/0.2 (nutrition-student-project)"},
            timeout=10,
        )
        if response.status_code == 200:
            payload = response.json()
            if payload.get("status") in {1, "success", "success_with_warnings"} and payload.get("product"):
                product = payload["product"]
                n = product.get("nutriments") or {}
                salt_100g = _off_nutrient(n, "salt", "g")
                sodium_g = _off_nutrient(n, "sodium", "g")
                if sodium_g is None and salt_100g is not None:
                    sodium_g = salt_100g / 2.5
                meta = {
                    "nutriscore_grade": product.get("nutriscore_grade"),
                    "nova_group": int(product["nova_group"]) if str(product.get("nova_group") or "").isdigit() else None,
                    "sugars_100g": _off_nutrient(n, "sugars", "g"),
                    "saturated_fat_100g": _off_nutrient(n, "saturated-fat", "g"),
                    "sodium_mg": round(sodium_g * 1000, 1) if sodium_g is not None else None,
                    "ingredients_text": product.get("ingredients_text") or product.get("ingredients_text_en") or "",
                    "allergens_tags": product.get("allergens_tags") or [],
                    "image_url": product.get("image_front_small_url") or product.get("image_front_url"),
                }
    except (httpx.HTTPError, ValueError, KeyError):
        pass

    if existing:
        data = food_dict(existing)
        data["health_analysis"] = _evaluate_packaged_food(data, meta, profile)
        return data

    if not product:
        return None

    n = product.get("nutriments") or {}
    nutrients = {
        "calories": float(n.get("energy-kcal_100g") or 0),
        "protein": float(n.get("proteins_100g") or 0),
        "carbs": float(n.get("carbohydrates_100g") or 0),
        "fat": float(n.get("fat_100g") or 0),
        "fiber": float(n.get("fiber_100g") or 0),
        "iron": _off_nutrient(n, "iron", "mg") or 0.0,
        "vitamin_d": _off_nutrient(n, "vitamin-d", "ug") or 0.0,
        "vitamin_c": _off_nutrient(n, "vitamin-c", "mg"),
        "vitamin_b12": _off_nutrient(n, "vitamin-b12", "ug") or 0.0,
        "folate": _off_nutrient(n, "folates", "ug"),
        "zinc": _off_nutrient(n, "zinc", "mg"),
        "vitamin_a": _off_nutrient(n, "vitamin-a", "ug"),
        "vitamin_e": _off_nutrient(n, "vitamin-e", "mg"),
        "calcium": _off_nutrient(n, "calcium", "mg"),
        "magnesium": _off_nutrient(n, "magnesium", "mg"),
    }
    recorded = [k for k, v in nutrients.items() if v is not None and (k not in {"iron", "vitamin_d", "vitamin_b12"} or n.get(f"{k.replace('_', '-')}_100g") is not None)]
    item = FoodItem(
        name=(product.get("product_name") or product.get("product_name_en") or "Packaged food")[:240],
        portion="100 g",
        category="Snacks",
        **nutrients,
        recorded_nutrients=recorded or None,
        nutrition_basis_g=100,
        source="openfoodfacts",
        source_id=barcode,
        barcode=barcode,
        brand=(product.get("brands") or "")[:160],
    )
    session.add(item)
    session.flush()
    data = food_dict(item)
    data["health_analysis"] = _evaluate_packaged_food(data, meta, profile)
    return data


@app.get("/")
def home() -> dict[str, str]:
    return {"message":"NutriSense AI API is running", "database":"PostgreSQL", "food_search":"USDA and Open Food Facts barcode lookup"}


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    try:
        with db_session() as session:
            session.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {exc}") from exc
    models_info = list_deficiency_models()
    return {
        "status": "ok",
        "database": "connected",
        "email_provider": _email_provider(),
        "ml_models": len(models_info.get("trained_models", [])) + len(models_info.get("separate_models", [])),
    }


@app.get("/api/auth/email-status")
def email_status() -> dict[str, Any]:
    return {"smtp_configured": smtp_configured(), "provider": _email_provider()}


@app.post("/api/auth/register", status_code=201)
def register(payload: Credentials, request: Request) -> dict[str, Any]:
    _enforce_rate_limit("register", _client_ip(request), limit=8, window_seconds=900)
    email = payload.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    _maybe_cleanup_inactive_accounts()
    password_hash, salt = make_password(payload.password)
    current_ts = now()
    try:
        with db_session() as session:
            user = User(
                email=email,
                password_hash=password_hash,
                password_salt=salt,
                email_verified=False,
                last_active_at=current_ts,
                created_at=current_ts,
            )
            session.add(user)
    except IntegrityError:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    email_sent = False
    if smtp_configured():
        try:
            _send_welcome_email(email)
            email_sent = True
        except Exception:
            email_sent = False
    message = (
        "Successfully registered on NutriSense AI! A welcome email has been sent—please sign in."
        if email_sent else "Successfully registered on NutriSense AI! Please sign in with your new credentials."
    )
    return {"message": message, "email_verified": False, "email_sent": email_sent}


@app.post("/api/auth/login")
def login(payload: Credentials, request: Request, response: Response) -> dict[str, Any]:
    email = payload.email.strip().lower()
    _enforce_rate_limit("login", f"{_client_ip(request)}:{email}", limit=10, window_seconds=300)
    with db_session() as session:
        user = session.scalar(select(User).where(User.email == email))
        if not user:
            raise HTTPException(status_code=401, detail="Email or password is incorrect.")
        user_id, stored_hash, salt, verified = user.id, user.password_hash, user.password_salt, bool(user.email_verified)
        avatar_data = user.avatar_data or ""
        candidate, _ = make_password(payload.password, salt)
        if not secrets.compare_digest(candidate, stored_hash):
            raise HTTPException(status_code=401, detail="Email or password is incorrect.")
        user.last_active_at = now()
        complete = session.get(Profile, user_id) is not None
    set_session(response, user_id)
    return {"email": email, "profile_complete": complete, "email_verified": verified, "smtp_configured": smtp_configured(), "avatar": avatar_data}


@app.post("/api/auth/logout")
def logout(request: Request, response: Response) -> dict[str, str]:
    token = request.cookies.get(COOKIE)
    if token:
        with db_session() as session:
            row = session.get(UserSession, token_digest(token))
            if row:
                session.delete(row)
    response.delete_cookie(COOKIE, path="/", samesite="lax", secure=_cookie_secure())
    return {"message":"Signed out."}


@app.get("/api/auth/me")
def me(request: Request) -> dict[str, Any]:
    user = current_user(request)
    with db_session() as session:
        db_user = session.get(User, user.id)
        profile = session.get(Profile, user.id)
        return {
            "email": user.email,
            "email_verified": bool(db_user and db_user.email_verified),
            "email_verified_at": db_user.email_verified_at.isoformat() if db_user and db_user.email_verified_at else None,
            "smtp_configured": smtp_configured(),
            "profile_complete": bool(profile),
            "profile": json.loads(profile.data) if profile else None,
            "avatar": (db_user.avatar_data or "") if db_user else "",
        }


@app.post("/api/auth/send-verification")
def send_verification(request: Request) -> dict[str, Any]:
    user = current_user(request)
    _enforce_rate_limit("send_verify", f"{user.id}:{_client_ip(request)}", limit=5, window_seconds=900)
    if not smtp_configured():
        raise HTTPException(
            status_code=503,
            detail="Email delivery service is not configured. Set BREVO_API_KEY + EMAIL_FROM (or SMTP_HOST, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM) in backend/.env.",
        )
    with db_session() as session:
        db_user = session.get(User, user.id)
        if not db_user:
            raise HTTPException(status_code=404, detail="Account not found.")
        if db_user.email_verified:
            return {"sent": False, "already_verified": True, "message": "Your email address is already verified."}
        code, token = _create_auth_token(session, db_user.id, "verify_email", ttl_minutes=30)
    try:
        _send_verification_email(user.email, code, token)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not deliver verification email: {exc}") from exc
    return {"sent": True, "already_verified": False, "message": f"Verification code and link sent to {user.email}."}


@app.post("/api/auth/verify-email")
def verify_email(payload: VerifyEmailPayload, request: Request) -> dict[str, Any]:
    _enforce_rate_limit("verify_email", _client_ip(request), limit=12, window_seconds=900)
    token_value = (payload.token or "").strip()
    code_value = re.sub(r"\s+", "", payload.code or "")
    if not token_value and not code_value:
        raise HTTPException(status_code=422, detail="Enter the 6-digit verification code or open the verification link.")
    current_time = now()
    with db_session() as session:
        auth_row: AuthToken | None = None
        if token_value:
            auth_row = session.scalar(
                select(AuthToken)
                .where(
                    AuthToken.purpose == "verify_email",
                    AuthToken.token_hash == token_digest(token_value),
                    AuthToken.used_at.is_(None),
                    AuthToken.expires_at > current_time,
                )
                .limit(1)
            )
        else:
            target_user_id: int | None = None
            if payload.email:
                target = session.scalar(select(User).where(User.email == payload.email.strip().lower()))
                target_user_id = target.id if target else None
            else:
                try:
                    target_user_id = current_user(request).id
                except HTTPException:
                    target_user_id = None
            if target_user_id is None:
                raise HTTPException(status_code=400, detail="Sign in or supply your email address with the 6-digit code.")
            auth_row = session.scalar(
                select(AuthToken)
                .where(
                    AuthToken.user_id == target_user_id,
                    AuthToken.purpose == "verify_email",
                    AuthToken.code_hash == token_digest(f"{target_user_id}:verify_email:{code_value}"),
                    AuthToken.used_at.is_(None),
                    AuthToken.expires_at > current_time,
                )
                .order_by(AuthToken.id.desc())
                .limit(1)
            )
        if not auth_row:
            raise HTTPException(status_code=400, detail="Verification code or link is invalid or has expired.")
        db_user = session.get(User, auth_row.user_id)
        if not db_user:
            raise HTTPException(status_code=404, detail="Account not found.")
        auth_row.used_at = current_time
        db_user.email_verified = True
        db_user.email_verified_at = current_time
        verified_email = db_user.email
    return {"email_verified": True, "email": verified_email, "message": "Email address verified successfully."}


@app.post("/api/auth/forgot-password")
def forgot_password(payload: EmailRequestPayload, request: Request) -> dict[str, Any]:
    email = payload.email.strip().lower()
    _enforce_rate_limit("forgot", f"{_client_ip(request)}:{email}", limit=5, window_seconds=900)
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    if not smtp_configured():
        raise HTTPException(
            status_code=503,
            detail="Email delivery service is not configured. Set BREVO_API_KEY + EMAIL_FROM (or SMTP_HOST, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM) in backend/.env.",
        )
    with db_session() as session:
        user = session.scalar(select(User).where(User.email == email))
        if not user:
            raise HTTPException(status_code=404, detail="This email address is not registered.")
        code, token = _create_auth_token(session, user.id, "reset_password", ttl_minutes=15)
    try:
        _send_reset_email(email, code, token)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not deliver password reset email: {exc}") from exc
    return {
        "sent": True,
        "message": f"6-digit verification code and reset link sent to {email}.",
    }


@app.post("/api/auth/reset-password")
def reset_password(payload: ResetPasswordPayload, request: Request) -> dict[str, Any]:
    _enforce_rate_limit("reset", _client_ip(request), limit=10, window_seconds=900)
    token_value = (payload.token or "").strip()
    code_value = re.sub(r"\s+", "", payload.code or "")
    if not token_value and not (code_value and payload.email):
        raise HTTPException(status_code=422, detail="Provide your email with the 6-digit reset code, or use a valid reset link.")
    current_time = now()
    with db_session() as session:
        auth_row: AuthToken | None = None
        if token_value:
            auth_row = session.scalar(
                select(AuthToken)
                .where(
                    AuthToken.purpose == "reset_password",
                    AuthToken.token_hash == token_digest(token_value),
                    AuthToken.used_at.is_(None),
                    AuthToken.expires_at > current_time,
                )
                .limit(1)
            )
        else:
            user = session.scalar(select(User).where(User.email == payload.email.strip().lower()))
            if user:
                auth_row = session.scalar(
                    select(AuthToken)
                    .where(
                        AuthToken.user_id == user.id,
                        AuthToken.purpose == "reset_password",
                        AuthToken.code_hash == token_digest(f"{user.id}:reset_password:{code_value}"),
                        AuthToken.used_at.is_(None),
                        AuthToken.expires_at > current_time,
                    )
                    .order_by(AuthToken.id.desc())
                    .limit(1)
                )
        if not auth_row:
            raise HTTPException(status_code=400, detail="Reset code or link is invalid or has expired.")
        db_user = session.get(User, auth_row.user_id)
        if not db_user:
            raise HTTPException(status_code=404, detail="Account not found.")
        new_hash, new_salt = make_password(payload.new_password)
        db_user.password_hash = new_hash
        db_user.password_salt = new_salt
        auth_row.used_at = current_time
        for active_session in session.scalars(select(UserSession).where(UserSession.user_id == db_user.id)).all():
            session.delete(active_session)
        user_email = db_user.email
    if smtp_configured():
        try:
            _send_password_changed_email(user_email)
        except Exception:
            pass
    return {"message": "Password reset successfully. Sign in with your new password."}


@app.post("/api/auth/change-password")
def change_password(payload: ChangePasswordPayload, request: Request, response: Response) -> dict[str, Any]:
    user = current_user(request)
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=422, detail="Choose a new password that differs from your current password.")
    with db_session() as session:
        db_user = session.get(User, user.id)
        if not db_user:
            raise HTTPException(status_code=404, detail="Account not found.")
        candidate, _ = make_password(payload.current_password, db_user.password_salt)
        if not secrets.compare_digest(candidate, db_user.password_hash):
            raise HTTPException(status_code=401, detail="Current password is incorrect.")
        new_hash, new_salt = make_password(payload.new_password)
        db_user.password_hash = new_hash
        db_user.password_salt = new_salt
        for active_session in session.scalars(select(UserSession).where(UserSession.user_id == db_user.id)).all():
            session.delete(active_session)
    set_session(response, user.id)
    email_notified = False
    if smtp_configured():
        try:
            _send_password_changed_email(user.email)
            email_notified = True
        except Exception:
            email_notified = False
    return {
        "message": "Password changed successfully. Other active sessions were signed out.",
        "email_notified": email_notified,
    }


@app.delete("/api/auth/account")
def delete_account(payload: DeleteAccountPayload, request: Request, response: Response) -> dict[str, Any]:
    user = current_user(request)
    with db_session() as session:
        db_user = session.get(User, user.id)
        if not db_user:
            raise HTTPException(status_code=404, detail="Account not found.")
        candidate, _ = make_password(payload.password, db_user.password_salt)
        if not secrets.compare_digest(candidate, db_user.password_hash):
            raise HTTPException(status_code=401, detail="Password is incorrect. Account was not deleted.")
        user_email = db_user.email
        _delete_user_records(session, db_user)
    response.delete_cookie(COOKIE, path="/", samesite="lax", secure=_cookie_secure())
    if smtp_configured():
        try:
            send_email(
                user_email,
                "Your NutriSense AI account was deleted",
                "Your NutriSense AI account and all saved nutrition data have been permanently deleted.",
                "<div style='font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#12342c'>"
                "<h2 style='margin:0 0 10px;color:#be123c'>Account Deleted</h2>"
                "<p>Your NutriSense AI account and all saved food diary, profile, lab, and assessment records were permanently deleted.</p></div>",
            )
        except Exception:
            pass
    return {"deleted": True, "message": "Your account and saved data were permanently deleted."}


@app.get("/api/profile")
def get_profile(request: Request) -> dict[str, Any] | None:
    user = current_user(request)
    with db_session() as session:
        profile = session.get(Profile, user.id)
        return json.loads(profile.data) if profile else None


@app.post("/api/profile")
def save_profile(payload: ProfilePayload, request: Request) -> dict[str, Any]:
    user = current_user(request)
    data = payload.model_dump()
    with db_session() as session:
        profile = session.get(Profile, user.id)
        if profile:
            profile.data, profile.updated_at = json.dumps(data), now()
        else:
            session.add(Profile(user_id=user.id, data=json.dumps(data), updated_at=now()))
    return data


@app.post("/api/profile/avatar")
def save_avatar(payload: AvatarPayload, request: Request) -> dict[str, str]:
    user = current_user(request)
    avatar = payload.avatar.strip()
    if not re.match(r"^data:image/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$", avatar):
        raise HTTPException(status_code=422, detail="Upload a valid JPEG, PNG, or WebP profile image.")
    with db_session() as session:
        db_user = session.get(User, user.id)
        if not db_user:
            raise HTTPException(status_code=404, detail="Account not found.")
        db_user.avatar_data = avatar
    return {"avatar": avatar}


@app.delete("/api/profile/avatar")
def delete_avatar(request: Request) -> dict[str, str]:
    user = current_user(request)
    with db_session() as session:
        db_user = session.get(User, user.id)
        if db_user:
            db_user.avatar_data = None
    return {"avatar": ""}


@app.get("/api/foods/recommendations")
def recommended_foods(request: Request) -> dict[str, list[dict[str, Any]]]:
    current_user(request)
    return indian_food_recommendations()


@app.get("/api/foods/planning")
def planning_foods(request: Request) -> list[dict[str, Any]]:
    current_user(request)
    return indian_planning_foods()


@app.get("/api/recipes")
def search_recipes(request: Request, q: str = "") -> dict[str, Any]:
    current_user(request)
    query = q.strip()[:80]
    if len(query) < 2:
        raise HTTPException(status_code=422, detail="Enter at least two characters.")
    key = os.getenv("MEALDB_API_KEY", "1")
    if not re.fullmatch(r"[A-Za-z0-9]+", key):
        raise HTTPException(status_code=503, detail="Recipe service is not configured.")
    try:
        response = httpx.get(f"https://www.themealdb.com/api/json/v1/{key}/search.php", params={"s": query}, timeout=8)
        response.raise_for_status()
        meals = response.json().get("meals") or []
    except (httpx.HTTPError, ValueError, AttributeError) as exc:
        raise HTTPException(status_code=503, detail="Recipe service is unavailable.") from exc
    recipes = []
    for meal in meals[:10]:
        ingredients = [{"name": str(meal.get(f"strIngredient{i}") or "").strip(), "measure": str(meal.get(f"strMeasure{i}") or "").strip()} for i in range(1, 21)]
        ingredients = [item for item in ingredients if item["name"]]
        recipes.append({"id": meal.get("idMeal"), "name": meal.get("strMeal"), "ingredients": ingredients,
                        "instructions": meal.get("strInstructions") or "", "source": "TheMealDB"})
    return {"recipes": recipes}


@app.get("/api/foods")
def search_foods(request: Request, q: str = "") -> list[dict[str, Any]]:
    current_user(request)
    query = q.strip()[:100]
    if not query:
        return indian_food_recommendations()["All meals"]
    curated = search_indian_foods(query)
    with db_session() as session:
        local = session.scalars(
            select(FoodItem).where(FoodItem.name.icontains(query, autoescape=True))
            .order_by(FoodItem.name).limit(10)
        ).all()
        candidates = [*curated, *(food_dict(item) for item in local), *usda_search(query, session)]
    results, seen = [], set()
    for item in candidates:
        identity = (item["name"].casefold().strip(), str(item.get("brand") or "").casefold().strip())
        if identity not in seen:
            seen.add(identity)
            results.append(item)
    return results[:30]



@app.get("/api/foods/barcode/{barcode}")
def lookup_barcode(barcode: str, request: Request) -> dict[str, Any]:
    user = current_user(request)
    if not barcode.isdigit() or not 8 <= len(barcode) <= 14:
        raise HTTPException(status_code=422, detail="Enter a valid numeric product barcode.")
    with db_session() as session:
        profile_row = session.get(Profile, user.id)
        profile_data = json.loads(profile_row.data) if profile_row else None
        food = openfoodfacts_barcode(barcode, session, profile=profile_data)
        if not food:
            raise HTTPException(status_code=404, detail="No product was found for this barcode.")
        return food


@app.get("/api/diary")
def get_diary(request: Request, date: str | None = None) -> list[dict[str, Any]]:
    user = current_user(request)
    selected = date or now().date().isoformat()
    with db_session() as session:
        rows = session.scalars(select(DiaryEntry).where(DiaryEntry.user_id == user.id, DiaryEntry.entry_date == selected).order_by(DiaryEntry.id.desc())).all()
        return [{column.name:getattr(row,column.name) for column in DiaryEntry.__table__.columns} for row in rows]


@app.get("/api/diary/weekly-intake")
def weekly_intake(request: Request, end_date: calendar_date) -> dict[str, Any]:
    user = current_user(request)
    if end_date.toordinal() < 7:
        raise HTTPException(status_code=422, detail="Select a valid week ending date.")
    start_date = end_date - timedelta(days=6)
    aggregate = {(start_date + timedelta(days=offset)).isoformat(): {
        "date": (start_date + timedelta(days=offset)).isoformat(), "entry_count": 0,
        "recorded_energy_entries": 0, "energy_kcal": None,
    } for offset in range(7)}
    with db_session() as session:
        rows = session.execute(select(DiaryEntry.entry_date, DiaryEntry.calories, DiaryEntry.recorded_nutrients).where(
            DiaryEntry.user_id == user.id, DiaryEntry.entry_date >= start_date.isoformat(),
            DiaryEntry.entry_date <= end_date.isoformat(),
        )).all()
        for day, calories, recorded in rows:
            if day not in aggregate:
                continue
            summary = aggregate[day]
            summary["entry_count"] += 1
            known = "calories" in recorded if recorded is not None else calories > 0
            if known:
                summary["recorded_energy_entries"] += 1
                summary["energy_kcal"] = (summary["energy_kcal"] or 0) + calories
    for summary in aggregate.values():
        if summary["energy_kcal"] is not None:
            summary["energy_kcal"] = round(summary["energy_kcal"], 1)
    return {"days": list(aggregate.values())}


@app.post("/api/diary", status_code=201)
def add_diary(payload: DiaryPayload, request: Request) -> dict[str, Any]:
    user = current_user(request)
    data = payload.model_dump()
    nutrient_fields = {
        "calories", "protein", "carbs", "fat", "fiber", "iron",
        "vitamin_d", "vitamin_c", "vitamin_b12", "folate", "zinc",
        "vitamin_a", "vitamin_e", "calcium", "magnesium",
    }
    recorded = payload.model_fields_set if payload.recorded_nutrients is None else set(payload.recorded_nutrients)
    data["recorded_nutrients"] = sorted(key for key in recorded & nutrient_fields & payload.model_fields_set
                                       if data[key] is not None)
    with db_session() as session:
        row = DiaryEntry(user_id=user.id, **data, created_at=now())
        session.add(row)
        session.flush()
        return {column.name:getattr(row,column.name) for column in DiaryEntry.__table__.columns}


@app.delete("/api/diary/{entry_id}")
def delete_diary(entry_id: int, request: Request) -> dict[str, bool]:
    user = current_user(request)
    with db_session() as session:
        row = session.scalar(select(DiaryEntry).where(DiaryEntry.id == entry_id, DiaryEntry.user_id == user.id))
        if not row:
            raise HTTPException(status_code=404, detail="Diary entry not found.")
        session.delete(row)
    return {"deleted":True}


@app.get("/api/assessments")
def get_assessments(request: Request) -> list[dict[str, Any]]:
    user = current_user(request)
    with db_session() as session:
        rows = session.scalars(select(Assessment).where(Assessment.user_id == user.id).order_by(Assessment.id.desc()).limit(20)).all()
        return [{"id":row.id, **json.loads(row.data), "created_at":row.created_at.isoformat()} for row in rows]


@app.post("/api/assessments", status_code=201)
def add_assessment(payload: AssessmentPayload, request: Request) -> dict[str, Any]:
    user = current_user(request)
    data = payload.model_dump()
    with db_session() as session:
        row = Assessment(user_id=user.id, data=json.dumps(data), created_at=now())
        session.add(row)
        session.flush()
        return {"id":row.id, **data, "created_at":row.created_at.isoformat()}


@app.delete("/api/assessments/{assessment_id}")
def delete_assessment(assessment_id: int, request: Request) -> dict[str, bool]:
    user = current_user(request)
    with db_session() as session:
        row = session.scalar(select(Assessment).where(
            Assessment.id == assessment_id, Assessment.user_id == user.id))
        if not row:
            raise HTTPException(status_code=404, detail="Symptom check-in not found.")
        session.delete(row)
    return {"deleted": True}


@app.get("/api/labs")
def get_labs(request: Request) -> list[dict[str, Any]]:
    user = current_user(request)
    with db_session() as session:
        rows = session.scalars(select(LabResult).where(LabResult.user_id == user.id).order_by(LabResult.id.desc())).all()
        return [{column.name:getattr(row,column.name) for column in LabResult.__table__.columns} for row in rows]


@app.get("/api/ml/deficiency-features")
def deficiency_features(request: Request) -> dict[str, Any]:
    """Return account-scoped structured inputs for a future trained model; this is not a prediction."""
    user = current_user(request)
    markers = {
        "iron": "Iron", "ferritin": "Ferritin", "vitamin_d": "Vitamin D",
        "vitamin_b12": "Vitamin B12", "serum_b12": "Serum B12",
        "folate": "Folate", "zinc": "Zinc",
    }
    with db_session() as session:
        rows = session.scalars(select(LabResult).where(LabResult.user_id == user.id).order_by(LabResult.result_date.desc(), LabResult.id.desc())).all()
        latest: dict[str, dict[str, Any] | None] = {key: None for key in markers}
        aliases = {"serum iron": "iron", "iron": "iron", "vitamin b12": "vitamin_b12", "serum b12": "serum_b12"}
        keys_by_marker = {name.lower(): key for key, name in markers.items()}
        keys_by_marker.update(aliases)
        for row in rows:
            key = keys_by_marker.get(row.marker.strip().lower())
            if key and latest[key] is None:
                try:
                    numeric_value = float(row.value.replace(",", "."))
                except (AttributeError, ValueError):
                    numeric_value = None
                latest[key] = {"value": numeric_value, "raw_value": row.value, "unit": row.unit, "result_date": row.result_date, "marker": row.marker}
        cutoff = (now().date() - timedelta(days=6)).isoformat()
        entries = session.scalars(select(DiaryEntry).where(DiaryEntry.user_id == user.id, DiaryEntry.entry_date >= cutoff)).all()
        food_intake = {
            "iron_mg_daily_avg": round(sum(item.iron for item in entries) / 7, 3),
            "vitamin_d_ug_daily_avg": round(sum(item.vitamin_d for item in entries) / 7, 3),
            "vitamin_b12_ug_daily_avg": round(sum(item.vitamin_b12 for item in entries) / 7, 3),
            "folate_ug_daily_avg": round(sum(item.folate or 0 for item in entries) / 7, 3),
            "zinc_mg_daily_avg": round(sum(item.zinc or 0 for item in entries) / 7, 3),
            "vitamin_a_ug_daily_avg": round(sum(item.vitamin_a or 0 for item in entries) / 7, 3),
            "vitamin_e_mg_daily_avg": round(sum(item.vitamin_e or 0 for item in entries) / 7, 3),
            "calcium_mg_daily_avg": round(sum(item.calcium or 0 for item in entries) / 7, 3),
            "magnesium_mg_daily_avg": round(sum(item.magnesium or 0 for item in entries) / 7, 3),
        }
    return {"status": "features_only", "model_connected": False, "lab_features": latest, "food_intake_7d_average_estimates": food_intake,
            "note": "Structured inputs for model training/inference integration. No deficiency prediction is made."}


def _upsert_risk_snapshot(session: Any, user_id: int, nutrient: str, score: float) -> None:
    """Keep one RiskSnapshot per nutrient per UTC day so auto-predictions never spam duplicates."""
    current = now()
    day_start = datetime.combine(current.date(), datetime.min.time(), tzinfo=timezone.utc)
    existing = session.scalar(
        select(RiskSnapshot)
        .where(RiskSnapshot.user_id == user_id, RiskSnapshot.nutrient == nutrient, RiskSnapshot.created_at >= day_start)
        .order_by(RiskSnapshot.id.desc())
        .limit(1)
    )
    if existing:
        existing.score = score
        existing.created_at = current
    else:
        session.add(RiskSnapshot(user_id=user_id, nutrient=nutrient, score=score, created_at=current))


def _compute_dietary_risk(user_id: int, end_date: calendar_date | None, record_snapshots: bool) -> dict[str, Any]:
    target_date = end_date or now().date()
    start_date = target_date - timedelta(days=6)
    with db_session() as session:
        profile_row = session.get(Profile, user_id)
        profile_data = json.loads(profile_row.data) if profile_row else None
        diary = session.scalars(
            select(DiaryEntry).where(
                DiaryEntry.user_id == user_id,
                DiaryEntry.entry_date >= start_date.isoformat(),
                DiaryEntry.entry_date <= target_date.isoformat(),
            )
        ).all()
        diary_rows = [{column.name: getattr(row, column.name) for column in DiaryEntry.__table__.columns} for row in diary]
        latest_assessment = session.scalar(
            select(Assessment).where(Assessment.user_id == user_id).order_by(Assessment.id.desc()).limit(1)
        )
        symptoms = json.loads(latest_assessment.data).get("symptoms", []) if latest_assessment else []
        lab_rows = session.scalars(
            select(LabResult).where(LabResult.user_id == user_id).order_by(LabResult.result_date.desc(), LabResult.id.desc())
        ).all()
        labs = [{column.name: getattr(row, column.name) for column in LabResult.__table__.columns} for row in lab_rows]
        summary = assess_dietary_deficiency_risk(
            profile=profile_data,
            diary_rows=diary_rows,
            symptoms=symptoms,
            labs=labs,
        )
        if record_snapshots:
            day_start = datetime.combine(now().date(), datetime.min.time(), tzinfo=timezone.utc)
            ml_today = set(session.scalars(
                select(RiskSnapshot.nutrient).where(RiskSnapshot.user_id == user_id, RiskSnapshot.created_at >= day_start)
            ).all())
            for item in summary["results"]:
                if item.get("status") != "dietary_adequacy_estimate":
                    continue
                nutr = item["nutrient"]
                if nutr in {"vitamin_d", "vitamin_c"} and nutr in ml_today:
                    continue
                if nutr == "iron" and "ferritin" in ml_today:
                    continue
                _upsert_risk_snapshot(session, user_id, nutr, item["risk_score"])
        return summary


@app.get("/api/nutrients/deficiency-risk")
def get_dietary_deficiency_risk(request: Request, end_date: calendar_date | None = None) -> dict[str, Any]:
    user = current_user(request)
    return _compute_dietary_risk(user.id, end_date, record_snapshots=False)


@app.post("/api/nutrients/deficiency-risk")
def record_dietary_deficiency_risk(request: Request, end_date: calendar_date | None = None) -> dict[str, Any]:
    user = current_user(request)
    return _compute_dietary_risk(user.id, end_date, record_snapshots=True)


@app.get("/api/ml/deficiency-models")
def deficiency_models(request: Request) -> dict[str, Any]:
    current_user(request)
    return list_deficiency_models()


@app.post("/api/ml/deficiency-predict")
def deficiency_predict(payload: DeficiencyPredictionPayload, request: Request) -> dict[str, Any]:
    user = current_user(request)
    with db_session() as session:
        latest = session.scalar(select(LabResult).where(LabResult.user_id == user.id)
                                .order_by(LabResult.result_date.desc(), LabResult.id.desc()).limit(1))
        report = []
        if latest:
            conditions = [LabResult.user_id == user.id, LabResult.result_date == latest.result_date]
            if latest.report_group:
                conditions.append(LabResult.report_group == latest.report_group)
            else:
                conditions.append(LabResult.report_group.is_(None))
            rows = session.scalars(select(LabResult).where(*conditions)).all()
            report = [{"marker": row.marker, "unit": row.unit, "value": row.value} for row in rows]
    try:
        result = predict_deficiencies(payload.model_dump(), saved_report=report)
        with db_session() as session:
            for item in result.get("results", []):
                if item.get("status") == "experimental_risk_estimate":
                    _upsert_risk_snapshot(session, user.id, item["nutrient"], item["risk_score"])
        return result
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Deficiency model inference is unavailable: {exc}") from exc


@app.post("/api/ml/multilabel-predict")
def multilabel_predict(payload: DeficiencyPredictionPayload, request: Request) -> dict[str, Any]:
    current_user(request)
    if payload.blood_tests:
        raise HTTPException(status_code=422, detail="Supply lab predictors in features using the model's documented units.")
    try:
        return predict_multilabel(payload.features)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/ml/iron-cbc-predict")
def iron_cbc_predict(payload: IronPredictionPayload, request: Request) -> dict[str, Any]:
    user = current_user(request)
    if not payload.cohort_confirmed:
        raise HTTPException(status_code=422, detail="Confirm that the cohort requirements apply.")
    features = payload.model_dump(exclude={"cohort_confirmed", "crp_mg_l"})
    try:
        result = predict_iron_from_cbc(features)
        with db_session() as session:
            _upsert_risk_snapshot(session, user.id, "ferritin", result["risk_score"])
        return result
    except (OSError, RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail="Iron risk estimate is temporarily unavailable.") from exc


@app.post("/api/labs", status_code=201)
def add_lab(payload: LabPayload, request: Request) -> dict[str, Any]:
    user = current_user(request)
    with db_session() as session:
        row = LabResult(user_id=user.id, **payload.model_dump(), created_at=now())
        session.add(row)
        session.flush()
        return {column.name:getattr(row,column.name) for column in LabResult.__table__.columns}


@app.put("/api/labs/{lab_id}")
def update_lab(lab_id: int, payload: LabPayload, request: Request) -> dict[str, Any]:
    """Update one account-owned lab value without changing its ownership."""
    user = current_user(request)
    with db_session() as session:
        row = session.scalar(select(LabResult).where(
            LabResult.id == lab_id, LabResult.user_id == user.id))
        if not row:
            raise HTTPException(status_code=404, detail="Lab result not found.")
        for key, value in payload.model_dump().items():
            setattr(row, key, value)
        session.flush()
        return {column.name:getattr(row,column.name) for column in LabResult.__table__.columns}


@app.delete("/api/labs/{lab_id}")
def delete_lab(lab_id: int, request: Request) -> dict[str, bool]:
    user = current_user(request)
    with db_session() as session:
        row = session.scalar(select(LabResult).where(
            LabResult.id == lab_id, LabResult.user_id == user.id))
        if not row:
            raise HTTPException(status_code=404, detail="Lab result not found.")
        session.delete(row)
    return {"deleted": True}


@app.delete("/api/labs/report/{report_group}")
def delete_lab_report(report_group: str, request: Request) -> dict[str, int]:
    user = current_user(request)
    with db_session() as session:
        rows = session.scalars(select(LabResult).where(
            LabResult.user_id == user.id, LabResult.report_group == report_group)).all()
        if not rows:
            raise HTTPException(status_code=404, detail="Uploaded lab report not found.")
        deleted_count = len(rows)
        for row in rows:
            session.delete(row)
    return {"deleted_count": deleted_count}


class LabTextPayload(BaseModel):
    text: str = Field(min_length=3, max_length=60000)


def _extract_labs_from_text(text: str) -> list[dict[str, str]]:
    found: list[dict[str, str]] = []
    seen: set[str] = set()
    lines = [line for line in text.splitlines() if line.strip()]
    interval_re = re.compile(r"\d+(?:[.,]\d+)?\s*[-–—]\s*\d+(?:[.,]\d+)?"
                             rf"(?:\s*(?:{LAB_UNIT_RE.pattern})(?![a-z]))?", re.IGNORECASE)
    number = r"(?:<=|>=|[<>≤≥])?\s*\d+(?:[.,]\d+)?"
    # Require a value-unit pair so lab identifiers and method numbers cannot become results.
    unit_pattern = LAB_UNIT_RE.pattern + r"|\ufffdg\s*/\s*(?:dL|L)" + r"|pq"
    measurement_re = re.compile(
        rf"(?<![\w.,/-])(?P<value>{number})\s*(?P<unit>{unit_pattern})(?![A-Za-z])",
        re.IGNORECASE,
    )
    reference_limit_re = re.compile(
        rf"(?:<=|>=|<|>|≤|≥)\s*\d+(?:[.,]\d+)?(?:\s*(?:{unit_pattern}))?",
        re.IGNORECASE,
    )
    for index, line in enumerate(lines):
        label_match = LAB_LABEL_RE.match(line)
        if not label_match:
            continue
        raw_label = label_match.group("label")
        marker = next((name for name, pattern in LAB_LABELS.items() if re.fullmatch(pattern, raw_label, re.IGNORECASE)), None)
        if not marker or marker in seen:
            continue
        remainder = line[label_match.end():].strip(" :=")
        if marker in {"Copper", "Selenium"} and (
            not re.match(r"^(?:[<>≤≥=]|\d)", remainder)
            or re.search(r"\b(?:urine|urinary|whole\s+blood|rbc|erythrocyte|hair|nail)\b", remainder, re.I)
        ):
            continue
        intervals = list(interval_re.finditer(remainder))
        reference = intervals[0].group() if len(intervals) == 1 else ""
        numeric_text = interval_re.sub(" ", remainder).strip()
        measurement = measurement_re.search(numeric_text)
        if measurement:
            value = measurement["value"]
            unit = re.sub(r"\s+", "", measurement["unit"])
            if "\ufffd" in unit or unit.lower() == "pq":
                unit = ""
            if not reference and not intervals and unit:
                following = numeric_text[measurement.end():].strip()
                limit = reference_limit_re.fullmatch(following)
                if limit:
                    reference = limit.group()
        else:
            # A bare value is kept for review when the report omits its unit.
            if not re.fullmatch(number, numeric_text):
                continue
            value, unit = numeric_text, ""
        if not reference and not intervals and index + 2 < len(lines):
            if re.match(r"^\s*(?:bio\.\s*ref\.\s*interval|reference (?:range|interval))\b", lines[index + 1], re.IGNORECASE):
                next_line = lines[index + 2].strip()
                if interval_re.fullmatch(next_line) or reference_limit_re.fullmatch(next_line):
                    reference = next_line
        value = re.sub(r"\s+", "", value).replace(",", ".")
        found.append({"marker": marker, "value": value, "unit": unit, "reference_range": reference})
        seen.add(marker)
    if not found:
        raise HTTPException(status_code=422, detail="No supported lab values were detected. Add the test manually or check formatting (e.g. Vitamin D: 24 ng/mL).")
    return found


@app.post("/api/labs/extract")
async def extract_lab_report(request: Request, file: UploadFile = File(...)) -> dict[str, Any]:
    current_user(request)
    suffix = Path(file.filename or "").suffix.lower()
    supported = {".pdf", ".docx", ".txt", ".csv"} | IMAGE_EXTENSIONS
    if suffix not in supported:
        raise HTTPException(
            status_code=415,
            detail="Choose a PDF, lab photo (JPG, PNG, WEBP), DOCX, TXT, or CSV blood test report.",
        )
    content = await file.read(10 * 1024 * 1024 + 1)
    await file.close()
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="The report must be smaller than 10 MB.")

    ocr_used = False
    source_kind = "text"
    text_body = ""
    try:
        if suffix == ".pdf":
            text_body = "\n".join(
                page.extract_text(extraction_mode="layout") or ""
                for page in PdfReader(BytesIO(content)).pages
            )
            source_kind = "pdf_text"
        elif suffix in IMAGE_EXTENSIONS:
            text_body = await asyncio.to_thread(ocr_image_bytes, content)
            ocr_used = True
            source_kind = "image_ocr"
        elif suffix == ".docx":
            document = DocxDocument(BytesIO(content))
            paragraphs = [paragraph.text for paragraph in document.paragraphs]
            tables = [" ".join(cell.text for cell in row.cells) for table in document.tables for row in table.rows]
            text_body = "\n".join(paragraphs + tables)
            source_kind = "docx"
        else:
            text_body = content.decode("utf-8", errors="ignore")
    except Exception as exc:
        raise HTTPException(
            status_code=422,
            detail="This report could not be read. Try another PDF, clear lab photo, DOCX, or TXT file.",
        ) from exc

    if suffix == ".pdf":
        found: list[dict[str, str]] = []
        if text_body.strip():
            try:
                found = _extract_labs_from_text(text_body)
            except HTTPException:
                found = []
        if not found:
            try:
                ocr_text = await asyncio.to_thread(ocr_pdf_bytes, content)
            except Exception as exc:
                raise HTTPException(
                    status_code=422,
                    detail="Scanned PDF could not be processed with OCR. Try uploading a clear photo or pasting the text.",
                ) from exc
            if ocr_text.strip():
                text_body = ocr_text
                ocr_used = True
                source_kind = "pdf_ocr"
                found = _extract_labs_from_text(text_body)
            else:
                raise HTTPException(
                    status_code=422,
                    detail="No readable lab text was found in this PDF. Try a clearer scan or paste the report text.",
                )
        return {"filename": file.filename, "tests": found, "stored": False, "ocr_used": ocr_used, "source_kind": source_kind}

    if not text_body.strip():
        raise HTTPException(
            status_code=422,
            detail="No readable text was detected in this file. Use a sharper image or paste the lab values.",
        )
    found = _extract_labs_from_text(text_body)
    return {"filename": file.filename, "tests": found, "stored": False, "ocr_used": ocr_used, "source_kind": source_kind}


@app.post("/api/labs/extract-text")
def extract_lab_text(payload: LabTextPayload, request: Request) -> dict[str, Any]:
    current_user(request)
    found = _extract_labs_from_text(normalize_ocr_lab_text(payload.text))
    return {"filename": "Pasted lab text", "tests": found, "stored": False, "ocr_used": False, "source_kind": "pasted_text"}


@app.get("/api/goals")
def get_goals(request: Request) -> dict[str, Any]:
    user = current_user(request)
    with db_session() as session:
        row = session.get(Goal, user.id)
        return json.loads(row.data) if row else GoalsPayload().model_dump()


@app.post("/api/goals")
def save_goals(payload: GoalsPayload, request: Request) -> dict[str, Any]:
    user = current_user(request)
    data = payload.model_dump()
    with db_session() as session:
        row = session.get(Goal, user.id)
        if row:
            row.data, row.updated_at = json.dumps(data), now()
        else:
            session.add(Goal(user_id=user.id, data=json.dumps(data), updated_at=now()))
    return data


@app.post("/api/plans", status_code=201)
def save_plan(payload: PlanPayload, request: Request) -> dict[str, Any]:
    user = current_user(request)
    try:
        dates = [calendar_date.fromisoformat(day["date"]) for day in payload.days]
        if any(dates[i] != dates[0] + timedelta(days=i) for i in range(7)):
            raise ValueError("Dates must be consecutive")
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Provide seven consecutive dated days.") from exc
    data = json.dumps(payload.model_dump(), allow_nan=False)
    if len(data) > 100000:
        raise HTTPException(status_code=413, detail="Plan is too large.")
    with db_session() as session:
        row = PlanRecord(user_id=user.id, data=data, created_at=now())
        session.add(row)
        session.flush()
        return {"id": row.id, "created_at": row.created_at.isoformat(), **json.loads(row.data)}


@app.get("/api/plans/latest")
def latest_plan(request: Request) -> dict[str, Any] | None:
    user = current_user(request)
    with db_session() as session:
        row = session.scalar(select(PlanRecord).where(PlanRecord.user_id == user.id).order_by(PlanRecord.id.desc()).limit(1))
        if row is None:
            return None
        checkins = session.scalars(select(PlanCheckin).where(PlanCheckin.user_id == user.id, PlanCheckin.plan_id == row.id)).all()
        return {"id": row.id, "created_at": row.created_at.isoformat(), **json.loads(row.data), "checkins": {c.day: c.followed for c in checkins}}


@app.put("/api/plans/{plan_id}/checkin")
def plan_checkin(plan_id: int, payload: CheckinPayload, request: Request) -> dict[str, bool]:
    user = current_user(request)
    day = payload.day.isoformat()
    if payload.day > (now() + timedelta(hours=14)).date():
        raise HTTPException(status_code=422, detail="A future day cannot be checked in.")
    with db_session() as session:
        plan = session.scalar(select(PlanRecord).where(PlanRecord.id == plan_id, PlanRecord.user_id == user.id))
        if plan is None:
            raise HTTPException(status_code=404, detail="Plan not found.")
        if day not in {item["date"] for item in json.loads(plan.data)["days"]}:
            raise HTTPException(status_code=422, detail="Date is not part of this plan.")
        row = session.scalar(select(PlanCheckin).where(PlanCheckin.user_id == user.id, PlanCheckin.plan_id == plan_id, PlanCheckin.day == day))
        if row:
            row.followed = payload.followed
        else:
            session.add(PlanCheckin(user_id=user.id, plan_id=plan_id, day=day, followed=payload.followed))
    return {"followed": payload.followed}


@app.get("/api/progress")
def progress(request: Request) -> dict[str, Any]:
    user = current_user(request)
    with db_session() as session:
        first_plan = session.scalar(select(PlanRecord).where(PlanRecord.user_id == user.id).order_by(PlanRecord.id).limit(1))
        start = calendar_date.fromisoformat(json.loads(first_plan.data)["days"][0]["date"]) if first_plan else None
        cutoff = datetime.combine(start - timedelta(days=7), datetime.min.time(), tzinfo=timezone.utc) if start else now() - timedelta(weeks=12)
        scores = session.scalars(select(RiskSnapshot).where(RiskSnapshot.user_id == user.id, RiskSnapshot.created_at >= cutoff).order_by(RiskSnapshot.created_at)).all()
        checkins = session.scalars(select(PlanCheckin).where(PlanCheckin.user_id == user.id, PlanCheckin.day >= cutoff.date().isoformat()).order_by(PlanCheckin.id)).all()
        by_day = {item.day: item.followed for item in checkins}
        return {"start_date": start.isoformat() if start else None, "scores": [{"nutrient": x.nutrient, "score": x.score, "date": x.created_at.isoformat()} for x in scores],
                "checkins": [{"date": day, "followed": followed} for day, followed in by_day.items()]}


@app.get("/api/meal-plan")
def meal_plan(request: Request) -> list[dict[str, Any]]:
    current_user(request)
    return [
        {"day":"Monday","meals":[["Breakfast","Oats with banana",320],["Lunch","Chickpea salad bowl",360],["Snack","Roasted chana",120],["Dinner","Palak paneer with roti",460]]},
        {"day":"Tuesday","meals":[["Breakfast","Poha",280],["Lunch","Dal rice",430],["Snack","Banana",105],["Dinner","Curd rice",340]]},
        {"day":"Wednesday","meals":[["Breakfast","Boiled egg",156],["Lunch","Grilled chicken and quinoa",510],["Snack","Roasted chana",120],["Dinner","Dal rice",430]]},
        {"day":"Thursday","meals":[["Breakfast","Oats with banana",320],["Lunch","Dal rice",430],["Snack","Banana",105],["Dinner","Palak paneer with roti",460]]},
        {"day":"Friday","meals":[["Breakfast","Poha",280],["Lunch","Chickpea salad bowl",360],["Snack","Roasted chana",120],["Dinner","Curd rice",340]]},
        {"day":"Saturday","meals":[["Breakfast","Oats with banana",320],["Lunch","Grilled chicken and quinoa",510],["Snack","Banana",105],["Dinner","Dal rice",430]]},
        {"day":"Sunday","meals":[["Breakfast","Poha",280],["Lunch","Dal rice",430],["Snack","Roasted chana",120],["Dinner","Palak paneer with roti",460]]},
    ]


@app.get("/api/reports/summary")
def report_summary(request: Request) -> dict[str, Any]:
    user = current_user(request)
    today = now().date().isoformat()
    with db_session() as session:
        rows = session.scalars(select(DiaryEntry).where(DiaryEntry.user_id == user.id, DiaryEntry.entry_date == today)).all()
        keys = [
            "calories", "protein", "carbs", "fat", "fiber", "iron",
            "vitamin_d", "vitamin_c", "vitamin_b12", "folate", "zinc",
            "vitamin_a", "vitamin_e", "calcium", "magnesium",
        ]
        totals = {key:round(sum(float(getattr(row,key) or 0) for row in rows),1) for key in keys}
    return {"date":today,"entries":len(rows),"totals":totals,"note":"Nutrient totals are estimates based on logged foods."}

