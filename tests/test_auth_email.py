import os
import re
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import main
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool


class AuthEmailTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        main.Base.metadata.create_all(self.engine)
        main.SessionFactory = sessionmaker(bind=self.engine, autoflush=False, expire_on_commit=False)
        main.reset_rate_limits()
        self.client = TestClient(main.app)
        self._env_backup = {
            key: os.environ.get(key)
            for key in (
                "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM",
                "SMTP_USE_TLS", "SMTP_USE_SSL", "BREVO_API_KEY", "RESEND_API_KEY", "EMAIL_FROM",
            )
        }
        for key in self._env_backup:
            os.environ.pop(key, None)

    def tearDown(self):
        for key, value in self._env_backup.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        main.reset_rate_limits()
        self.engine.dispose()

    def test_smtp_unconfigured_returns_honest_503_while_password_change_works(self):
        r = self.client.get("/api/auth/email-status")
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json()["smtp_configured"])

        r = self.client.post("/api/auth/register", json={"email": "user@example.com", "password": "Password123!"})
        self.assertEqual(r.status_code, 201)
        self.assertFalse(r.json()["email_sent"])

        r = self.client.post("/api/auth/forgot-password", json={"email": "user@example.com"})
        self.assertEqual(r.status_code, 503)

        r = self.client.post("/api/auth/login", json={"email": "user@example.com", "password": "Password123!"})
        self.assertEqual(r.status_code, 200)
        self.assertFalse(r.json()["email_verified"])

        r = self.client.post("/api/auth/send-verification")
        self.assertEqual(r.status_code, 503)

        # Authenticated password change works immediately and rejects wrong current password.
        bad = self.client.post("/api/auth/change-password", json={"current_password": "WrongPassword1", "new_password": "NewPassword456!"})
        self.assertEqual(bad.status_code, 401)

        ok = self.client.post("/api/auth/change-password", json={"current_password": "Password123!", "new_password": "NewPassword456!"})
        self.assertEqual(ok.status_code, 200)

        # New password works for login; old password fails.
        self.client.post("/api/auth/logout")
        self.assertEqual(self.client.post("/api/auth/login", json={"email": "user@example.com", "password": "Password123!"}).status_code, 401)
        self.assertEqual(self.client.post("/api/auth/login", json={"email": "user@example.com", "password": "NewPassword456!"}).status_code, 200)

    def test_full_smtp_verification_and_password_reset_flow(self):
        os.environ["SMTP_HOST"] = "smtp.example.com"
        os.environ["SMTP_PORT"] = "587"
        os.environ["SMTP_USER"] = "noreply@example.com"
        os.environ["SMTP_PASSWORD"] = "app-secret"
        os.environ["SMTP_FROM"] = "NutriSense AI <noreply@example.com>"

        sent_messages = []

        class FakeSMTP:
            def __init__(self, host, port, timeout=15):
                self.host = host
                self.port = port

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def ehlo(self):
                pass

            def starttls(self):
                pass

            def login(self, user, password):
                self.logged_in = (user, password)

            def send_message(self, msg):
                sent_messages.append(msg)

        with patch("main.smtplib.SMTP", FakeSMTP):
            self.assertTrue(self.client.get("/api/auth/email-status").json()["smtp_configured"])

            # Register sends welcome email (no verification code on signup).
            reg = self.client.post("/api/auth/register", json={"email": "verify@example.com", "password": "Password123!"})
            self.assertEqual(reg.status_code, 201)
            self.assertTrue(reg.json()["email_sent"])
            self.assertEqual(len(sent_messages), 1)
            welcome_body = sent_messages[0].get_body(preferencelist=("plain",)).get_content()
            self.assertIn("Successfully registered on NutriSense AI", welcome_body)
            self.assertIsNone(re.search(r"code is:\s*(\d{6})", welcome_body))

            # Unregistered email returns 404 instead of pretending a reset email was sent.
            missing = self.client.post("/api/auth/forgot-password", json={"email": "unknown@example.com"})
            self.assertEqual(missing.status_code, 404)
            self.assertIn("not registered", missing.json()["detail"].lower())
            self.assertEqual(len(sent_messages), 1)

            # Login & send verification code explicitly via verification endpoint.
            login_res = self.client.post("/api/auth/login", json={"email": "verify@example.com", "password": "Password123!"})
            self.assertEqual(login_res.status_code, 200)
            self.assertFalse(login_res.json()["email_verified"])
            sv = self.client.post("/api/auth/send-verification")
            self.assertEqual(sv.status_code, 200)
            self.assertEqual(len(sent_messages), 2)
            verify_body = sent_messages[1].get_body(preferencelist=("plain",)).get_content()
            verify_code = re.search(r"code is:\s*(\d{6})", verify_body).group(1)

            ver = self.client.post("/api/auth/verify-email", json={"email": "verify@example.com", "code": verify_code})
            self.assertEqual(ver.status_code, 200)
            self.assertTrue(ver.json()["email_verified"])

            # Reusing same verification code fails.
            reuse = self.client.post("/api/auth/verify-email", json={"email": "verify@example.com", "code": verify_code})
            self.assertEqual(reuse.status_code, 400)

            # Forgot password sends 6-digit code + reset_token link.
            fp = self.client.post("/api/auth/forgot-password", json={"email": "verify@example.com"})
            self.assertEqual(fp.status_code, 200)
            self.assertEqual(len(sent_messages), 3)
            reset_body = sent_messages[2].get_body(preferencelist=("plain",)).get_content()
            reset_token = re.search(r"reset_token=([^\s]+)", reset_body).group(1)

            # Reset password using URL token -> updates password, clears sessions, sends notice email.
            rp = self.client.post("/api/auth/reset-password", json={"token": reset_token, "new_password": "ResetPassword999!"})
            self.assertEqual(rp.status_code, 200)
            self.assertEqual(len(sent_messages), 4)

            # Earlier session was revoked on password reset.
            self.assertEqual(self.client.get("/api/auth/me").status_code, 401)
            self.assertEqual(self.client.post("/api/auth/login", json={"email": "verify@example.com", "password": "ResetPassword999!"}).status_code, 200)
            self.assertEqual(self.client.get("/api/auth/me").json()["email_verified"], True)

    def test_brevo_https_api_delivery(self):
        os.environ["BREVO_API_KEY"] = "xkeysib-test-key"
        os.environ["EMAIL_FROM"] = "NutriSense AI <noreply@nutrisense.app>"

        captured = []

        class FakeResponse:
            def raise_for_status(self):
                pass

        def fake_post(url, headers=None, json=None, timeout=15):
            captured.append((url, headers, json))
            return FakeResponse()

        with patch("main.httpx.post", fake_post):
            status = self.client.get("/api/auth/email-status").json()
            self.assertTrue(status["smtp_configured"])
            self.assertEqual(status["provider"], "brevo_api")

            reg = self.client.post("/api/auth/register", json={"email": "brevo@example.com", "password": "Password123!"})
            self.assertEqual(reg.status_code, 201)
            self.assertTrue(reg.json()["email_sent"])
            self.assertEqual(len(captured), 1)
            self.assertEqual(captured[0][0], "https://api.brevo.com/v3/smtp/email")
            self.assertEqual(captured[0][1]["api-key"], "xkeysib-test-key")
            self.assertEqual(captured[0][2]["to"], [{"email": "brevo@example.com"}])

    def test_delete_account_requires_password_and_removes_user_data(self):
        self.assertEqual(
            self.client.post("/api/auth/register", json={"email": "bye@example.com", "password": "Password123!"}).status_code,
            201,
        )
        self.assertEqual(
            self.client.post("/api/auth/login", json={"email": "bye@example.com", "password": "Password123!"}).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                "/api/profile",
                json={"name": "Bye User", "age": 25, "gender": "Male", "height": 175, "weight": 68},
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.post(
                "/api/diary",
                json={"meal_type": "Breakfast", "food_name": "Poha", "calories": 280, "protein": 6},
            ).status_code,
            201,
        )

        wrong = self.client.request("DELETE", "/api/auth/account", json={"password": "WrongPassword1"})
        self.assertEqual(wrong.status_code, 401)
        self.assertEqual(self.client.get("/api/auth/me").status_code, 200)

        deleted = self.client.request("DELETE", "/api/auth/account", json={"password": "Password123!"})
        self.assertEqual(deleted.status_code, 200)
        self.assertTrue(deleted.json()["deleted"])

        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)
        self.assertEqual(
            self.client.post("/api/auth/login", json={"email": "bye@example.com", "password": "Password123!"}).status_code,
            401,
        )
        with main.db_session() as session:
            self.assertIsNone(session.scalar(select(main.User).where(main.User.email == "bye@example.com")))
            self.assertEqual(session.scalars(select(main.DiaryEntry)).all(), [])
            self.assertEqual(session.scalars(select(main.Profile)).all(), [])

    def test_health_rate_limit_and_lab_text_extraction(self):
        health = self.client.get("/api/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()["status"], "ok")
        self.assertEqual(health.json()["database"], "connected")
        self.assertGreaterEqual(health.json()["ml_models"], 3)

        self.assertEqual(
            self.client.post("/api/auth/register", json={"email": "ocr@example.com", "password": "Password123!"}).status_code,
            201,
        )
        self.assertEqual(
            self.client.post("/api/auth/login", json={"email": "ocr@example.com", "password": "Password123!"}).status_code,
            200,
        )

        # Pasted lab report text & .txt file extraction both detect markers cleanly.
        extracted = self.client.post(
            "/api/labs/extract-text",
            json={"text": "Vitamin D: 24 ng/mL (30 - 100)\nHemoglobin: 12.6 g/dL (13 - 17)"},
        )
        self.assertEqual(extracted.status_code, 200)
        markers = {item["marker"]: item for item in extracted.json()["tests"]}
        self.assertEqual(markers["Vitamin D"]["value"], "24")
        self.assertEqual(markers["Hemoglobin"]["value"], "12.6")

        txt_upload = self.client.post(
            "/api/labs/extract",
            files={"file": ("report.txt", b"Serum Iron: 63.1 ug/dL 65 - 175\n", "text/plain")},
        )
        self.assertEqual(txt_upload.status_code, 200)
        self.assertEqual(txt_upload.json()["tests"][0]["marker"], "Iron")

        # Repeated login failures hit 429 rate limit cleanly.
        for _ in range(9):
            res = self.client.post("/api/auth/login", json={"email": "ocr@example.com", "password": "WrongPassword1"})
            self.assertEqual(res.status_code, 401)
        throttled = self.client.post("/api/auth/login", json={"email": "ocr@example.com", "password": "WrongPassword1"})
        self.assertEqual(throttled.status_code, 429)
        self.assertIn("Retry-After", throttled.headers)

    def test_profile_avatar_persists_across_sessions(self):
        self.client.post("/api/auth/register", json={"email": "dp@example.com", "password": "Password123!"})
        self.client.post("/api/auth/login", json={"email": "dp@example.com", "password": "Password123!"})

        bad = self.client.post("/api/profile/avatar", json={"avatar": "not-an-image"})
        self.assertEqual(bad.status_code, 422)

        sample_avatar = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD="
        saved = self.client.post("/api/profile/avatar", json={"avatar": sample_avatar})
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["avatar"], sample_avatar)

        # Simulate clearing browser cookies/storage and signing back in cleanly.
        self.client.post("/api/auth/logout")
        relogin = self.client.post("/api/auth/login", json={"email": "dp@example.com", "password": "Password123!"})
        self.assertEqual(relogin.status_code, 200)
        self.assertEqual(relogin.json()["avatar"], sample_avatar)

        me = self.client.get("/api/auth/me")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["avatar"], sample_avatar)

        cleared = self.client.delete("/api/profile/avatar")
        self.assertEqual(cleared.status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me").json()["avatar"], "")

    def test_inactive_accounts_deleted_after_60_days(self):
        from datetime import timedelta

        # Register stale user (inactive 61 days) and active user (seen 2 hours ago).
        self.client.post("/api/auth/register", json={"email": "stale@example.com", "password": "Password123!"})
        self.client.post("/api/auth/login", json={"email": "stale@example.com", "password": "Password123!"})
        self.client.post(
            "/api/profile",
            json={"name": "Stale User", "age": 25, "gender": "Male", "height": 170, "weight": 68},
        )
        self.client.post(
            "/api/diary",
            json={"meal_type": "Lunch", "food_name": "Dal rice", "calories": 430, "entry_date": "2026-10-01"},
        )
        self.client.post("/api/auth/logout")

        self.client.post("/api/auth/register", json={"email": "active@example.com", "password": "Password123!"})
        self.client.post("/api/auth/login", json={"email": "active@example.com", "password": "Password123!"})

        stale_ts = main.now() - timedelta(days=61)
        two_hours_ago = main.now() - timedelta(hours=2)
        with main.db_session() as session:
            stale_user = session.scalar(select(main.User).where(main.User.email == "stale@example.com"))
            active_user = session.scalar(select(main.User).where(main.User.email == "active@example.com"))
            stale_user.created_at = stale_ts
            stale_user.last_active_at = stale_ts
            active_user.last_active_at = two_hours_ago

        # Active user hitting /api/auth/me should refresh last_active_at.
        me = self.client.get("/api/auth/me")
        self.assertEqual(me.status_code, 200)

        removed = main.cleanup_inactive_accounts()
        self.assertEqual(removed, 1)

        with main.db_session() as session:
            self.assertIsNone(session.scalar(select(main.User).where(main.User.email == "stale@example.com")))
            self.assertEqual(len(session.scalars(select(main.DiaryEntry)).all()), 0)
            kept = session.scalar(select(main.User).where(main.User.email == "active@example.com"))
            self.assertIsNotNone(kept)
            self.assertGreater(main._as_utc(kept.last_active_at), two_hours_ago)


if __name__ == "__main__":
    unittest.main()
