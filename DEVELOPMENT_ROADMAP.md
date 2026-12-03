# Eye Metro Optics — Development Roadmap

This is the authoritative phase sequence for **Eye Metro Optics** inside `c:\Users\Admin\Desktop\Eye-Metro-Optics`.  
Full technical specifications live in [docs/README.md](./docs/README.md).

**Workflow Rule:** Execute strictly one phase at a time in order. After completing and testing a phase, update [IMPLEMENTATION_PROGRESS.md](./IMPLEMENTATION_PROGRESS.md), stop, and wait for the owner's `"Approved. Proceed to the next phase"`.

---

## Phase 1: Foundation, Design System & Customer UI Shell
- [x] Initialize `frontend/` (React, Vite, TypeScript, Tailwind CSS, Framer Motion, React Router, Lucide React, React Hook Form, Zod, TanStack Query)
- [x] Configure Eye Metro Optics design tokens (premium typography, white/warm-neutral/charcoal/accent palette, spacing, reusable UI primitives)
- [x] Build responsive Customer Header, search bar UI, mobile navigation drawer, and Footer
- [x] Build Homepage layout (Hero, Shop by Category, Featured Collections, Eye Checkup Promo section, Video/Showroom preview sections)
- [x] Build Product Listing, Search/Filter UI, Product Card (strictly 2 primary CTAs: **Order Frame Only** and **Book for Prescription Glasses / Visit Showroom**, clearly labelled **Frame-Only Price**), and Product Detail layout
- [x] **Verification Gate:** `npm run build` & `tsc` pass; mobile (`375px`) and desktop (`1440px`) responsive UI verified *(clearly labelled dev preview fixtures only until Phase 3 connects live PostgreSQL)*

## Phase 2: Railway PostgreSQL, Express Backend & Authentication
- [ ] Initialize `backend/` (Node.js, Express, TypeScript, Prisma, Helmet, CORS, rate limiting, Zod, Swagger/OpenAPI, `/api/v1/health`)
- [ ] Connect standalone Railway PostgreSQL and create Prisma schema + initial migrations
- [ ] Create clearly labelled dev seed script (`prisma/seed.ts`) and secure Admin bootstrap script (`prisma/bootstrapAdmin.ts`, no public Admin signup)
- [ ] Implement pluggable `SmsOtpProvider` adapter, Customer Signup + Phone OTP verification, Common Login (`CUSTOMER` / `ADMIN`), `HttpOnly` rotating refresh cookies, Logout, and Forgot Password OTP recovery
- [ ] Enforce server-side RBAC (`requireRole('ADMIN')`) and ownership middleware
- [ ] Connect Frontend `/login`, `/signup`, `/forgot-password`, and protected `/admin` shell to live Auth APIs
- [ ] **Verification Gate:** Prisma migrations succeed; automated tests verify customer signup/login, Admin redirect to `/admin`, blocked public admin signup, password recovery, and `401`/`403` enforcement

## Phase 3: Product Catalogue, Categories, Search & CMS
- [ ] Integrate **Cloudinary** secure server-signed/backend media uploads
- [ ] Implement Admin Product CRUD, Category CRUD (with product-link delete protection), Brand CRUD, Inventory availability & `product_stock_history`
- [ ] Implement Admin Homepage CMS CRUD (hero/promo banners, YouTube/Instagram videos, testimonials, showroom `website_settings`)
- [ ] Implement public PostgreSQL search, autocomplete, multi-facet filters, sorting, and pagination
- [ ] Replace all Phase 1 preview fixtures with live PostgreSQL APIs
- [ ] **Verification Gate:** Admin product/image/CMS changes reflect live on the customer homepage, catalogue, search, and detail pages

## Phase 4: Virtual Try-On
- [ ] Build `/try-on` and product-linked Virtual Try-On interface
- [ ] Implement explicit camera permission flow, **MediaPipe Face Landmarker**, and Canvas/WebGL frame overlay (position, scale, rotation)
- [ ] Support frame & colour switching, start/stop/exit controls, privacy notice (zero face media uploaded/stored), and camera-unavailable fallback UI
- [ ] Wire "View Frame Details", "Book This Frame" (`VIRTUAL_TRY_ON` source), and "Order Frame Only" handoffs
- [ ] **Verification Gate:** Live camera landmark tracking, frame switching, camera fallback, and zero face image upload verified

## Phase 5: Multi-Frame Showroom Visit Booking & Frame-Only Ordering (Customer Flows)
- [ ] Build `My Selected Frames` tray (`DIRECT_PRODUCT_PAGE` & `VIRTUAL_TRY_ON` sources) with guest draft preservation across login
- [ ] Implement atomic multi-frame showroom visit booking (`EMB-xxxx` + immutable product snapshots + activity log)
- [ ] Build `My Frame Bookings` page (counts, filters, timeline, status-based edit rules)
- [ ] Implement **Frame-Only Ordering** flow (variant/qty, Home Delivery with serviceable area check vs Showroom Collection, clear offline-at-handover payment notice, no online payment UI, atomic `EMO-xxxx` order creation, customer order status view)
- [ ] **Verification Gate:** Atomic DB persistence, draft preservation across login, status edit rules, and ownership isolation verified

## Phase 6: Admin Visit Booking, Frame-Only Order & Fulfilment Management
- [ ] Build Admin Showroom Visit Management (`/admin/bookings`): search/filter, availability check, status progression, schedule/alternative frame suggestions, internal notes, individual frame outcomes (`PENDING`..`UNAVAILABLE`), visit completion, activity history
- [ ] Build Admin Frame-Only Order Management (`/admin/orders`) & Delivery Service Areas (`/admin/delivery-areas`): confirm/reject, internal delivery/collection status updates, and offline payment collection recording (`CASH` / `IN_PERSON_UPI_QR`, `PENDING`/`COLLECTED`/`REFUNDED`)
- [ ] **Verification Gate:** End-to-end Customer → Admin → Customer workflows verified for both multi-frame visit outcomes and frame-only offline-payment orders

## Phase 7: Eye-Care Appointments & Configurable Promotions
- [ ] Build Admin Eye-Care Services, working hours, slot generator, blocked dates, and appointment management
- [ ] Build Customer Eye-Care Appointment booking flow with real-time slot availability and DB-level double-booking prevention
- [ ] Build Configurable Promotions engine (Eye Checkup, Frame, Lens, Spectacle Package, Seasonal offers), clear T&Cs, checkup-completion eligibility separation, customer offers pages, and Admin showroom-applied benefit recording & history
- [ ] **Verification Gate:** Concurrent booking test prevents double-booking; promotion states remain strictly separated between advertised, booked, completed checkup, verified eligibility, and applied benefit

## Phase 8: Customer Account, Reviews & Ratings, Wishlist, Compare & Communication
- [ ] Complete Customer Account portal (Profile, Frame Bookings, Frame Orders, Eye-Care Appointments, Persistent Wishlist, Notifications, Settings)
- [ ] Implement Frame Comparison drawer/page (no online checkout)
- [ ] Implement **Customer Reviews & Ratings** (aggregate rating, 5→1 distribution, sorting, pagination, verified badge logic, customer submission + optional image upload, Admin moderation)
- [ ] Implement Contact Us form + Admin Enquiries, WhatsApp Business deep links (DB-configured number), In-App Notifications, and **Resend** transactional emails
- [ ] **Verification Gate:** Review submission → moderation → public update, duplicate/IDOR protection, enquiry tracking, and email delivery status reporting verified

## Phase 9: Showroom Experience, Maps, Media Gallery & PWA
- [ ] Complete `Our Showroom` page (DB-configured address, landmark, hours, Google Maps embed & directions link, showroom photos, YouTube/Instagram video gallery)
- [ ] Configure PWA Web App Manifest, icons, install prompt, offline fallback page, and Service Worker with strict cache exclusion for private/auth/admin routes
- [ ] **Verification Gate:** PWA installability and safe offline fallback verified; zero private/auth/admin data cached

## Phase 10: Comprehensive Testing, Security Hardening, Deployment & ZIP Delivery
- [ ] Run full automated unit, integration, authorization/IDOR, appointment concurrency, and E2E flow tests (Flows A–L + Frame-Only Orders + Reviews)
- [ ] Complete security review (headers, rate limiting, secret hygiene, Swagger docs, Prisma migrations)
- [ ] Guide owner step by step through Railway (Backend + PostgreSQL) and Vercel (Frontend PWA) deployment and verify live health
- [ ] Create clean source code ZIP (excluding `.env`, `node_modules`, build artifacts, and private data) and verify archive integrity
- [ ] **Verification Gate:** Final readiness checklist delivered separating Tested Features, Awaiting-Credentials Integrations, Business Info Needed, and Owner Deployment Actions
