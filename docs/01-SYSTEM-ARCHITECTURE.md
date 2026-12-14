# 01 — System Architecture

## 1. High-Level Topology

Eye Metro Optics is a single-domain full-stack web application consisting of a **React + Vite PWA** (housing both the Customer Storefront and the protected `/admin` Management Panel) communicating over HTTPS JSON REST APIs with a **Node.js + Express** backend backed by **Railway PostgreSQL** via **Prisma ORM**.

```mermaid
flowchart LR
    subgraph Client["Customer & Admin Browser (React + Vite + TypeScript PWA)"]
        Store["Customer Storefront (/, /products, /try-on, /account)"]
        AdminUI["Protected Admin Panel (/admin)"]
        VTO["Virtual Try-On (MediaPipe Face Landmarker + Canvas/WebGL)"]
        SW["Service Worker (Public Assets & Safe Offline Fallback Only)"]
    end

    subgraph Backend["Node.js + Express API Server (Railway)"]
        API["REST API /api/v1 + OpenAPI Docs"]
        Auth["Auth & RBAC Middleware (JWT + HttpOnly Refresh Cookie)"]
        Services["Domain Services & Prisma Transactions"]
    end

    subgraph Data["Persistence & External Services"]
        PG[("PostgreSQL (Railway)")]
        CL["Cloudinary (Product, Showroom & Review Media)"]
        RS["Resend (Transactional Emails)"]
        SMS["Configurable SMS OTP Provider"]
        AI["Future Python + FastAPI AI Service (Optional / Phase-Post-Launch)"]
    end

    Store --> API
    AdminUI --> API
    VTO -. "Local Camera Only (No Upload)" .-> Store
    API --> Auth --> Services
    Services --> PG
    Services --> CL
    Services --> RS
    Services --> SMS
    Services -. "Future HTTP Contract" .-> AI
```

---

## 2. Frontend Architecture (`frontend/`)

- **Framework & Tooling:** React.js, Vite, TypeScript, Tailwind CSS, Framer Motion, React Router, Lucide React.
- **Forms & Validation:** React Hook Form paired with Zod schemas (strict client-side UX validation mirroring backend Zod rules).
- **Server State & Caching:** TanStack Query (`@tanstack/react-query`) for API caching, background refetching, optimistic UI where safe, and clean loading/empty/error states.
- **Dual Visual Design System (One App, Two Experiences):**
  - **Customer Storefront (`/`, `/eyewear`, `/products/:slug`, `/try-on`, `/showroom`, `/offers`, `/contact`, `/account/*`):** Editorial international eyewear aesthetic—clean white, warm neutral surfaces, charcoal typography, subtle motion, generous spacing, high-resolution product imagery, mobile-first layout.
  - **Admin Management Panel (`/admin/*`):** High-clarity operational interface with sidebar navigation, structured data tables, status badges, drawer/modal workflows, and real-time DB metrics. Never linked in public navigation.
- **Guest Draft Preservation:**
  - `My Selected Frames` (for multi-frame showroom visits), in-progress `Frame-Only Order` form state, `Eye-Care Appointment` form draft, and `Compare Frames` selections are held in client state / `sessionStorage` so a guest prompted to log in or sign up is returned seamlessly to their exact workflow with all selections intact.
- **Virtual Try-On Architecture:**
  - Explicit "Start Virtual Try-On" action triggers `navigator.mediaDevices.getUserMedia`.
  - **MediaPipe Face Landmarker** extracts facial landmarks locally in-browser.
  - Frame overlay renders on Canvas/WebGL, adjusting scale, X/Y offset, and roll/yaw/pitch rotation using inter-pupillary distance and nose-bridge landmarks.
  - **Strict Privacy:** Camera frames never leave the user's device and are never uploaded or stored.
  - Graceful fallback UI if camera permission is denied or hardware is unavailable.
- **PWA & Safe Offline Strategy:**
  - Web App Manifest (`name`, `short_name`, icons, `theme_color`, `display: standalone`) + Install prompt component.
  - Service Worker caches static app shell and safe public catalogue assets with `NetworkFirst` / `StaleWhileRevalidate` + offline fallback page.
  - **Cache Exclusion Policy:** Service Worker **MUST NEVER** cache `/api/v1/auth/*`, `/api/v1/me/*`, `/api/v1/admin/*`, customer profiles, bookings, frame orders, appointments, notifications, or private documents.

---

## 3. Backend Architecture (`backend/`)

- **Runtime & Framework:** Node.js (LTS) + Express.js + TypeScript.
- **Database Access:** Prisma ORM with parameterized queries, relational integrity, and `$transaction` support for atomic multi-table operations.
- **Layered Separation:**
  1. `routes/` — Mounts versioned `/api/v1/*` endpoints and applies route-level middleware (rate limits, auth, role guards).
  2. `middleware/` — Request correlation ID, Helmet security headers, CORS (strict `FRONTEND_URL` allowlist), JSON body limits, Zod input validation, JWT authentication, `requireRole('ADMIN')`, resource ownership helpers, centralized error handler.
  3. `controllers/` — Parses validated `req.body` / `req.query` / `req.params`, invokes service functions, formats uniform JSON responses.
  4. `services/` — Business rules, state-machine validation (order, visit booking, appointment, review moderation), atomic Prisma transactions, notification dispatching, and external adapter calls.
  5. `integrations/` — Swappable adapters for **Cloudinary**, **Resend**, **SMS OTP Provider**, and future **FastAPI AI Service**.
- **API Documentation:** OpenAPI 3.0 specification served via Swagger UI at `/api/v1/docs` (protected or toggleable by environment).
- **Observability & Auditability:** Structured request logging (redacting passwords, tokens, and OTPs) + `admin_audit_logs` table for sensitive Admin actions + `GET /api/v1/health` checking API and PostgreSQL connectivity.

---

## 4. Authentication, Authorization & Security Architecture

### A. Common Login & Account Creation
- **Single Login Form (`/login`):** Accepts `phone` and `password`.
  - Backend verifies credentials against Argon2id password hash, checks account active status, fetches verified role (`CUSTOMER` or `ADMIN`), and issues tokens.
  - Frontend redirects based on verified server response (`ADMIN` → `/admin`, `CUSTOMER` → `/account` or saved `returnTo` workflow). Frontend state can never grant or escalate roles.
- **Public Customer Signup (`/signup`):**
  - Only creates `CUSTOMER` accounts.
  - Requires SMS OTP verification of phone number before account creation completes.
- **Admin Provisioning:**
  - Zero public Admin signup route or UI.
  - Admin accounts are created securely beforehand via a backend bootstrap/CLI script reading initial details from server environment variables (`ADMIN_BOOTSTRAP_*`) or secure internal invitation.

### B. Token & Session Lifecycle
- **Access Token:** Short-lived JWT (e.g., 15 minutes), signed with `JWT_ACCESS_SECRET`, stored in JavaScript memory on the client (not `localStorage`), sent via `Authorization: Bearer <token>`.
- **Refresh Token:** Cryptographically random / signed token stored hashed in `refresh_tokens` table, delivered exclusively in an `HttpOnly`, `Secure` (in production), `SameSite=Lax` cookie scoped to `/api/v1/auth`. Supports rotation on refresh and revocation on logout / password reset.

### C. SMS OTP & Password Recovery Security
- OTPs (6 digits) generated with `crypto.randomInt`, stored **hashed** in `otp_verifications` with:
  - Purpose (`SIGNUP_VERIFY`, `PASSWORD_RESET`)
  - Expiry (e.g., 5–10 minutes)
  - Attempt counter (max 5 attempts before invalidation)
  - Per-phone resend cooldown & IP + phone rate limits
- **No Fake Production OTPs:** SMS delivery goes through the configured `SmsOtpProvider` adapter. Before live provider credentials are added, development environments must clearly block live SMS claims and document configuration status.
- Admin recovery follows verified account ownership and secure recovery procedures (never public signup).

### D. Defence-in-Depth & Data Isolation
- Every `/api/v1/me/*` endpoint enforces `customerId === req.user.id`.
- Every `/api/v1/admin/*` endpoint enforces `req.user.role === 'ADMIN'`.
- Server recomputes all prices, totals, eligibility, and status transitions from PostgreSQL—never trusting client-supplied prices, roles, owner IDs, or discount claims.
- Optional PostgreSQL Row-Level Security (RLS) policies can be layered on sensitive customer tables alongside backend middleware (never as a replacement for backend authorization).

---

## 5. Future Python + FastAPI AI Service Boundary

To ensure a separate **Python + FastAPI** AI service can be added post-launch without rewriting the core platform:
- Core Express backend defines an internal `AiAssistantPort` interface (`services/ai/ai.port.ts`) with clean DTOs for:
  - `recommendFrames(faceShape, preferences, catalogueSlice)` (Smart Frame Finder)
  - `analyzeFaceLandmarks(metadataOnly)`
  - `getPersonalizedEyewearDiscovery(customerContext)`
- Configured via optional `AI_SERVICE_URL` and `AI_SERVICE_SHARED_SECRET`.
- **v1 Guarantee:** The application is 100% functional without the AI service running, and zero fake or hardcoded "AI" outputs are displayed.
