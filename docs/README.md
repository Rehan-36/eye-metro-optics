# Eye Metro Optics — Architecture & Planning Documentation

**Tagline:** Modern Eyewear & Eye Care Experience  
**Business Model:** Physical optical showroom and eye-care service provider with online eyewear discovery, Virtual Try-On, multi-frame showroom visit bookings for prescription spectacles, eye-care appointments, configurable checkup promotions, customer reviews, and a strictly bounded **frame-only direct ordering** facility (home delivery or showroom collection with **offline payment at handover only**).

> **Status:** Planning & Architecture Phase (No application code written yet — awaiting owner review and approval).

---

## Documentation Index

| Document | Purpose |
| :--- | :--- |
| [01-SYSTEM-ARCHITECTURE.md](./01-SYSTEM-ARCHITECTURE.md) | Overall system topology, frontend & backend layers, auth/security model, Virtual Try-On, PWA rules, and future AI service boundary. |
| [02-DATABASE-DESIGN.md](./02-DATABASE-DESIGN.md) | Complete PostgreSQL + Prisma relational schema, enums, constraints, snapshot rules, and atomic transaction boundaries. |
| [03-PROJECT-STRUCTURE.md](./03-PROJECT-STRUCTURE.md) | Exact folder and module layout for `frontend/`, `backend/`, and `docs/`. |
| [04-API-PLAN.md](./04-API-PLAN.md) | Versioned REST API (`/api/v1`) endpoints, validation, state machines, authorization rules, and OpenAPI/Swagger plan. |
| [05-ENVIRONMENT-AND-CREDENTIALS.md](./05-ENVIRONMENT-AND-CREDENTIALS.md) | Step-by-step external service guide (Railway, Cloudinary, Resend, SMS OTP provider, Vercel), `.env.example` specs, and business config rules. |
| [06-TESTING-STRATEGY.md](./06-TESTING-STRATEGY.md) | Unit, integration, security/IDOR, concurrency, E2E flow (Flows A–L + Frame-Only Orders + Reviews), and PWA verification plan. |
| [07-IMPLEMENTATION-ROADMAP.md](./07-IMPLEMENTATION-ROADMAP.md) | Phase-by-phase (Phases 1–10) execution plan, dependencies, independent test gates, and final ZIP delivery checklist. |

---

## Non-Negotiable Architectural & Business Guardrails

1. **No Supabase:** PostgreSQL is standalone on **Railway**, accessed exclusively through the **Node.js + Express** backend using **Prisma ORM**.
2. **No Online Payments:** Zero payment gateways (no Razorpay, Stripe, PayU, Cashfree, payment links, or card/UPI collection forms). Frame-only orders are paid **offline at handover** (Cash or in-person UPI QR if enabled by Admin).
3. **No Online Prescription-Spectacles Checkout:** Prescription verification, lens selection, fitting, final quotation, and complete-spectacles confirmation happen **only at the physical showroom** via a Showroom Visit Booking.
4. **No Courier Aggregators / Delivery-Person App / Live GPS:** Local home delivery is managed internally by Admin; customers see basic order status updates only.
5. **Zero Hardcoded Business Facts or Fake Data:** Showroom address, hours, phone/WhatsApp number, prices, stock, offers, and analytics come strictly from PostgreSQL / Admin Settings—never invented.
6. **Zero Face Media Storage in Virtual Try-On:** MediaPipe Face Landmarker runs locally in the browser; no camera frames or face photos are uploaded or stored by default.

---

## Items Pending Owner Confirmation

Before locking final specs and starting Phase 1 implementation, the owner should confirm:
1. **Customer Reviews & Ratings (Remainder of Section 3):** The provided specification ended at *Section 3.B (Showroom Experience Reviews)*. Any additional review categories (e.g., Eye-Care Service reviews), specific verified-badge rules, or Admin moderation rules should be confirmed.
2. **SMS OTP Provider Selection:** Choose the live provider (e.g., Twilio, MSG91, Fast2SMS, 2Factor, AWS SNS). The backend will implement a clean `SmsOtpProvider` interface so no fake production OTPs are ever used.
3. **Backend Language Confirmation:** Plan assumes **TypeScript** for Node.js + Express (matching the React + TypeScript frontend for shared Zod validation and Prisma type safety).
4. **Optional Prescription Uploads:** Confirm whether v1 should include private prescription document uploads (via private signed storage links) or keep prescription handling strictly in person at the showroom.
5. **Frontend Host Confirmation:** Plan targets **Vercel** for the React + Vite PWA alongside **Railway** for PostgreSQL + Express.
