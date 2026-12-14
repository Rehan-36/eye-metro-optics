# 06 — Testing Strategy & Verification Criteria

No phase will be marked complete until its actual code is run, tested against real endpoints/database, and all discovered issues are fixed.

---

## 1. Testing Layers

1. **Unit Tests (Vitest / Jest):**
   - State-machine transition rules (`FrameOrderStatus`, `VisitBookingStatus`, `AppointmentStatus`, `ReviewModerationStatus`).
   - Frame-only order pricing & delivery fee calculation.
   - Promotion eligibility logic (date windows, min purchase, completed eye-checkup requirement).
   - OTP hashing, expiry, and attempt-limit logic.
2. **Backend Integration Tests (Supertest + Dedicated PostgreSQL Test Database):**
   - Runs Prisma migrations on a clean test DB and tests real HTTP requests end to end.
   - Verifies Zod validation rejections, Prisma constraint handling, and atomic rollbacks.
3. **Security, Authorization & IDOR Tests:**
   - Customer A attempting to read/edit/cancel Customer B's bookings, frame orders, appointments, notifications, or reviews → must return `403`/`404`.
   - Customer (or unauthenticated guest) calling any `/api/v1/admin/*` endpoint → must return `401`/`403`.
   - Firestore authorization checks: only role-claim + active-profile admins can read unpublished records or manage data; customers can read only their own records; public reads are limited to published frames/videos, visible camps, and approved reviews.
   - Browser payloads attempting to inject `role: "ADMIN"`, altered `unitPrice`, `is_verified_customer: true`, or `eligibility_verified: true` → must be ignored or rejected.
   - Public `/signup` attempting to pass a role field → must always create `CUSTOMER` only.
   - Rate-limit checks on login, OTP requests, and enquiries.
4. **Concurrency & Double-Booking Tests:**
   - Parallel `Promise.all` requests trying to book the exact same `appointment_slot` simultaneously → exactly **1** succeeds (`201`) and conflicting requests fail cleanly (`409 Conflict`).
5. **Frontend & End-to-End Flow Verification (Flows A–L + Frame-Only Orders + Reviews):**
   - Tested across mobile (`375px`) and desktop (`1440px`) viewports:
     - **Flow A:** Guest browse → customer signup with name, phone, and password → persisted phone-only customer profile.
     - **Flow B:** Customer signs in with phone and password on another device → same account and order history restored.
     - **Flow C:** Authorized Admin email/password login → `/admin`; customer and guest identities are denied.
     - **Flow D:** Customer requests password help with registered phone and name; showroom staff verify identity before setting a temporary password.
     - **Flow E:** DB Search, autocomplete, filters, sorting, product detail, wishlist, compare.
     - **Flow F:** Virtual Try-On camera permission, MediaPipe landmark tracking, frame switching, "Book This Frame" handoff, camera stop/exit, denied-camera fallback.
     - **Flow G:** Multi-frame selection (`EM-1625`, `EM-1630`, `EM-1640`) → guest login preservation → atomic booking `EMB-xxxx` → customer history & status edits.
     - **Flow H:** Admin booking review → availability check → schedule → individual frame outcomes (`SELECTED_BY_CUSTOMER`, `NOT_SELECTED`, `UNAVAILABLE`) → `COMPLETED` → customer timeline.
     - **Frame-Only Order Flow:** Order frame without lenses → Home Delivery (serviceable area check) or Showroom Collection → offline payment label verified → Admin confirms, updates delivery/collection status, records offline Cash/UPI QR collection.
     - **Flow I:** Eye-checkup promotion details → book appointment → Admin confirms & marks completed → Admin verifies & applies eligible showroom benefit → history persisted.
     - **Flow J:** Contact form persistence + Admin follow-up; WhatsApp button opens configured `wa.me` link.
     - **Flow K & L:** Admin Product CRUD + Cloudinary upload + Homepage CMS/Settings updates reflect live on customer site.
     - **Reviews Flow:** Signed-in customer submits a store review → pending approval → Admin moderates → approved review updates the public review list and average.
6. **PWA & Caching Audit:**
   - Manifest & Service Worker registration verified.
   - Install prompt & offline fallback verified.
   - Network/Cache inspection confirms **zero** cached responses for `/api/v1/me/*`, `/api/v1/auth/*`, `/api/v1/admin/*`.

---

## 2. External Integration Truthfulness Policy

- **Cloudinary, Resend, and SMS OTP** will be tested live **only after** you provide valid credentials.
- Before credentials are configured, any integration module will be clearly reported as **"Implemented — awaiting owner credentials for live test"**, never faked as working in production.
