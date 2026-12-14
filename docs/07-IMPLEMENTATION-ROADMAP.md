# 07 — Phase-Wise Implementation Roadmap (10 Phases)

Each phase is built inside `c:\Users\Admin\Desktop\Eye-Metro-Optics`, tested independently, and approved by you before starting the next phase.

---

## Phase 1: Foundation, Design System & Customer UI Shell
- **Scope:**
  - Initialize `frontend/` (React, Vite, TS, Tailwind, Framer Motion, React Router, Lucide, RHF, Zod, TanStack Query).
  - Establish Eye Metro Optics design tokens (typography, clean white/warm neutral/charcoal/accent palette, spacing, reusable UI primitives).
  - Build responsive header, mobile drawer, footer, Homepage sections (Hero, Shop by Category, Featured Collections, Eye Checkup Promo Banner placeholder structure, Video/Showroom preview sections), Product Listing + Search/Filter UI, Product Card (strictly 2 primary CTAs: **Order Frame Only** & **Book for Prescription Glasses / Visit Showroom**), and Product Detail layout.
  - Clearly label any preview layout data as temporary dev fixtures until Phase 3 wires live PostgreSQL APIs.
- **External Setup:** None (local Node.js only).
- **Test Gate:** `npm run build`, TypeScript check, responsive layout check (mobile + desktop), navigation & UI states verified.

## Phase 2: Railway PostgreSQL, Express Backend & Authentication
- **Scope:**
  - Initialize `backend/` (Express, TS, Prisma, Helmet, CORS, rate limiting, Zod, Swagger).
  - Connect standalone **Railway PostgreSQL** and run initial Prisma migrations for full schema.
  - Create clearly labelled dev seed script (`prisma/seed.ts`) + secure Admin bootstrap CLI (`prisma/bootstrapAdmin.ts`).
  - Build Auth APIs: Customer Signup + SMS OTP verification (with pluggable `SmsOtpProvider` adapter), Common Login (`CUSTOMER` / `ADMIN`), `HttpOnly` refresh token rotation, Logout, Forgot Password OTP recovery, RBAC & ownership middleware.
  - Build Frontend Login, Signup, and Forgot Password pages wired to live APIs + `/admin` protected route shell.
- **External Setup Needed:** Railway PostgreSQL `DATABASE_URL`; optional SMS OTP provider credentials for live OTP test (or documented awaiting-credentials state until chosen).
- **Test Gate:** Migrations run cleanly; API tests verify customer signup/login, Admin login redirect to `/admin`, blocked public admin signup, password reset, and `401`/`403` enforcement.

## Phase 3: Product Catalogue, Categories, Search & CMS
- **Scope:**
  - Integrate **Cloudinary** secure server-signed/backend media uploads.
  - Implement Admin Product CRUD, Category CRUD (with delete protection), Brand CRUD, Inventory availability & stock history, and Homepage CMS (banners, videos, testimonials, showroom settings).
  - Implement public PostgreSQL search, autocomplete, multi-facet filters, sorting, and pagination.
  - Replace all Phase 1 preview fixtures so Customer Homepage, Categories, Search, and Product Detail read 100% live PostgreSQL data.
- **External Setup Needed:** Cloudinary account credentials.
- **Test Gate:** Admin creates/updates products, uploads images, edits banners/settings → changes reflect immediately in customer search, filters, and detail pages.

## Phase 4: Virtual Try-On
- **Scope:**
  - Implement `/try-on` and product-triggered Virtual Try-On experience.
  - Explicit camera permission request, **MediaPipe Face Landmarker**, Canvas/WebGL frame overlay (position, scale, rotation), frame & colour switching, start/stop/exit controls, privacy disclosure, and camera-unavailable fallback.
  - Connect "View Frame Details", "Book This Frame" (adds to `My Selected Frames` with `VIRTUAL_TRY_ON` source), and "Order Frame Only".
- **External Setup:** None.
- **Test Gate:** Live browser camera test confirms landmark tracking, frame switching, zero image upload/storage, and booking handoff.

## Phase 5: Multi-Frame Showroom Visit Booking & Frame-Only Ordering (Customer Flows)
- **Scope:**
  - Build `My Selected Frames` tray (`DIRECT_PRODUCT_PAGE` & `VIRTUAL_TRY_ON` sources), guest draft preservation across login, atomic multi-frame booking (`EMB-xxxx`), `My Frame Bookings` page (summary counts, filters, timeline, status-based edit rules).
  - Build **Frame-Only Ordering** flow (confirm frame/variant/qty, Home Delivery with pincode serviceability check OR Showroom Collection, clear offline-at-handover payment notice, no online payment UI, atomic `EMO-xxxx` order creation, customer order status tracking).
- **External Setup:** None.
- **Test Gate:** Multi-frame bookings & frame-only orders persist atomically with product snapshots; guest draft survives login redirect; customer cannot access another customer's records.

## Phase 6: Admin Visit Booking, Frame-Only Order & Fulfilment Management
- **Scope:**
  - Build Admin Showroom Visit Management (`/admin/bookings`): search/filter, availability check, status progression, schedule/alternative suggestions, internal notes, individual frame outcomes (`PENDING`..`UNAVAILABLE`), visit completion, activity history.
  - Build Admin Frame-Only Order Management (`/admin/orders`) & Delivery Service Areas (`/admin/delivery-areas`): confirm/reject, internal delivery/collection status updates (`OUT_FOR_DELIVERY` / `READY_FOR_COLLECTION` / `COMPLETED`), and offline payment recording (`PENDING`/`COLLECTED`/`REFUNDED`, `CASH`/`IN_PERSON_UPI_QR`).
- **External Setup:** None.
- **Test Gate:** End-to-end Customer → Admin → Customer workflows pass for both multi-frame visit outcomes and frame-only offline payment orders.

## Phase 7: Eye-Care Appointments & Configurable Promotions
- **Scope:**
  - Build Admin appointment services, working hours, slot generator, blocked dates, and appointment management.
  - Build Customer Eye-Care booking flow with real-time slot availability and DB-level double-booking prevention.
  - Build Configurable Promotions system (Eye Checkup, Frame, Lens, Spectacle Package, Seasonal offers), clear T&Cs, checkup-completion eligibility separation, customer offers pages, and Admin showroom benefit application & history.
- **External Setup:** None.
- **Test Gate:** Parallel booking test blocks double-booking; marking checkup completed enables Admin eligibility verification & showroom benefit recording without fake auto-redemptions.

## Phase 8: Customer Account, Reviews & Ratings, Wishlist, Compare & Communication
- **Scope:**
  - Complete Customer Account portal (Profile, Frame Bookings, Frame Orders, Eye-Care Appointments, Persistent Wishlist, Notifications, Settings).
  - Implement Frame Comparison drawer/page (no online checkout).
  - Implement **Customer Reviews & Ratings** (overall rating, 5→1 distribution, sorting, pagination, verified-customer badge logic, customer review submission with optional image upload, Admin moderation queue).
  - Implement Contact Us form + Admin Enquiries, WhatsApp Business deep links (using DB-configured number), In-App Notifications, and **Resend** email notifications.
- **External Setup Needed:** Resend API key & sender domain for live email testing; owner's WhatsApp Business number in Admin settings.
- **Test Gate:** Full review submission → Admin approval → public display tested; duplicate review & IDOR checks pass; enquiry persistence & email status reporting verified.

## Phase 9: Showroom Experience, Maps, Media Gallery & PWA
- **Scope:**
  - Complete `Our Showroom` page (configurable address, landmark, hours, Google Maps embed & directions link, showroom photos, YouTube/Instagram video gallery).
  - Complete PWA configuration: Web App Manifest, icons, install prompt, offline fallback page, and Service Worker with strict exclusion of private/auth/admin API routes.
- **External Setup Needed:** Owner's verified showroom details, Google Maps embed/link, and YouTube/Instagram links entered in Admin Settings.
- **Test Gate:** Lighthouse PWA check passes; install prompt works; offline mode shows public fallback while private routes remain uncached.

## Phase 10: Comprehensive Testing, Security Hardening, Deployment & ZIP Delivery
- **Scope:**
  - Run full automated unit, integration, security/IDOR, concurrency, and responsive UI test suites.
  - Security audit (headers, rate limits, secret hygiene, Swagger verification, Prisma migration check).
  - Guide owner step by step to deploy Backend + PostgreSQL on **Railway** and Frontend PWA on **Vercel**, verify production health & CORS.
  - Package clean source code ZIP (excluding `.env`, `node_modules`, build artifacts, and any private data) and verify archive integrity.
- **Final Delivery Report:** Separates (1) Implemented & Tested, (2) Implemented & Awaiting Credentials, (3) Business Info Needed from Owner, and (4) Owner Deployment Actions.
