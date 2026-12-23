# NutriSense AI — Live Domain Deployment Checklist

Use this checklist before pointing a public domain (`https://yourdomain.com`) to NutriSense AI.

---

## 1. Production Environment Variables (`backend/.env` or Cloud Env)

Update these values from `localhost` to your live HTTPS domain before starting the server:

| Variable | Live Production Value | Why it matters |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://<user>:<strong-pass>@<host>:5432/nutrisense` | Managed PostgreSQL with strong password and SSL (`?sslmode=require` on cloud DBs) |
| `APP_BASE_URL` | `https://yourdomain.com` | Used inside password-reset and email-verification links |
| `CORS_ORIGINS` | `https://yourdomain.com,https://www.yourdomain.com` | Blocks unauthorized origins from calling authenticated APIs |
| `COOKIE_SECURE` | `true` | Marks `nutrisense_session` cookie `Secure` (HTTPS-only; also auto-enabled when `APP_BASE_URL` starts with `https://`) |
| `BREVO_API_KEY` | `<your-live-brevo-key>` | Delivers welcome and 6-digit password reset emails over HTTPS |
| `EMAIL_FROM` | `NutriSense AI <no-reply@yourdomain.com>` | Verified sender identity on your live domain |
| `USDA_API_KEY` | `<your-usda-key>` | FoodData Central search lookup |

> Never commit `backend/.env` to Git. `.gitignore` and `.dockerignore` already exclude it.

---

## 2. HTTPS & Reverse Proxy

1. Terminate TLS/HTTPS in front of the app (Caddy, Nginx + Certbot/Let's Encrypt, Cloudflare, Render, Railway, or AWS ALB).
2. Route requests:
   - `/` and Next.js routes -> `frontend:3000`
   - `/api/*` (or Next.js rewrite via `BACKEND_URL=http://backend:8000`) -> `backend:8000`
3. Ensure the proxy forwards client IP headers (`X-Forwarded-For`) and `X-Forwarded-Proto: https` so rate limiting and origin handling work per real visitor IP.
4. Set client upload max body size >= `12M` in Nginx (`client_max_body_size 12m;`) to match the 10 MB lab report upload limit (PDFs & lab photos).

---

## 3. Custom Domain Email Setup (Brevo SPF / DKIM / DMARC)

1. In **Brevo -> Senders, Domains & IPs -> Domains**, add `yourdomain.com`.
2. Add the **DKIM** and **SPF** TXT/CNAME DNS records provided by Brevo to your domain registrar (Cloudflare, GoDaddy, Namecheap, etc.).
3. Add a DMARC record (`_dmarc.yourdomain.com` -> `v=DMARC1; p=none; rua=mailto:you@yourdomain.com`).
4. Update `EMAIL_FROM` to your verified domain sender (e.g. `NutriSense AI <no-reply@yourdomain.com>`) so Forgot Password OTP emails go directly to Inbox instead of Spam.

---

## 4. Build & Start with Docker Compose

From the repository root:

```bash
POSTGRES_PASSWORD="use-a-strong-random-password" docker compose up -d --build
```

Check container health:

```bash
docker compose ps
curl -fsS https://yourdomain.com/api/health
```

Expected `/api/health` response: `{"status": "ok", "database": "connected", "email_provider": "brevo_api", "ml_models": 3}`.

---

## 4B. Cloud PaaS Hosting Option (Vercel + Render / Railway + Neon)

If hosting without a single Docker Compose server:
1. **PostgreSQL (Neon / Supabase / Render Postgres):** Copy the connection string into `DATABASE_URL` (`postgres://` and `postgresql://` both auto-normalize to `postgresql+psycopg://`).
2. **Backend (Render / Railway using `backend/Dockerfile`):**
   - Set `DATABASE_URL`, `USDA_API_KEY`, `BREVO_API_KEY`, `EMAIL_FROM`, `APP_BASE_URL=https://your-frontend.vercel.app`, `CORS_ORIGINS=https://your-frontend.vercel.app`, and `COOKIE_SECURE=true`.
   - Confirm `https://your-backend.onrender.com/api/health` returns `"status": "ok"`.
3. **Frontend (Vercel / Netlify with Root Directory = `frontend`):**
   - Set **`BACKEND_URL=https://your-backend.onrender.com`** in Vercel Environment Variables **before** deploying so Next.js `next.config.mjs` rewrites `/api/*` to your live backend over same-origin HTTPS (keeps HTTP-only session cookies working seamlessly).

---

## 5. Database Backup & Scaling Notes

- **Daily DB Backups:** Schedule automated `pg_dump` snapshots (or enable automated backups on RDS/Neon/Supabase/Render Postgres).
- **Single vs Multi-Worker Rate Limiting:** Current `_RATE_LIMIT_BUCKETS` in `backend/main.py` runs in-memory (ideal for 1 backend worker). Before scaling to multiple uvicorn workers or containers behind a load balancer, move rate limiting to Redis.
- **Schema Migrations:** Current tables initialize automatically on startup (`Base.metadata.create_all`). For future schema edits on live user data, introduce Alembic migrations.

---

## 6. Post-Launch Smoke Test (5 Minutes)

1. Open `https://yourdomain.com` -> verify SSL padlock and zero mixed-content console warnings.
2. Register a test account -> verify Welcome Email lands in Inbox and fresh Dashboard shows `0 Low · 10 Pending` (`Log meals`).
3. Test **Forgot password** -> confirm unregistered email returns clear error, and registered email delivers 6-digit OTP & resets password.
4. Upload a sample blood test PDF or JPG photo -> verify OCR extracts lab values cleanly.
5. Delete the test account from **Settings -> Delete account** when finished.
