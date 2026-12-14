# 04 — REST API Plan (`/api/v1`)

## 1. Conventions & Standards

- **Base Path:** `/api/v1`
- **API Docs:** `/api/v1/docs` (OpenAPI 3.0 / Swagger UI)
- **Standard Response Shape:**
  - Success: `{ "success": true, "data": ..., "meta": { "page": 1, "limit": 20, "total": 100 } }`
  - Error: `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }`
- **Authentication:** `Authorization: Bearer <accessToken>` + `HttpOnly` refresh cookie on `/api/v1/auth/refresh`.
- **Strict Ownership & Role Rules:**
  - Public routes never return private customer data, admin notes, or inactive/archived drafts.
  - `/me/*` routes require authenticated `CUSTOMER` (or `ADMIN` acting on own profile) and always filter by `req.user.id`.
  - `/admin/*` routes require `req.user.role === 'ADMIN'`.

---

## 2. Endpoint Matrix

### A. System & Health
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Returns API status and PostgreSQL connectivity status. |
| `GET` | `/docs` | Public/Env | OpenAPI Swagger documentation. |

### B. Authentication & Password Recovery
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/signup/request-otp` | Public (Rate-limited) | Validates phone & sends signup OTP via configured SMS provider. |
| `POST` | `/auth/signup/verify` | Public (Rate-limited) | Verifies OTP, creates `CUSTOMER` user + profile atomically, returns session. |
| `POST` | `/auth/login` | Public (Rate-limited) | Common login for Customer & Admin; returns access token, verified role, sets refresh cookie. |
| `POST` | `/auth/refresh` | Cookie | Rotates refresh token and issues new short-lived access token. |
| `POST` | `/auth/logout` | Auth | Revokes current refresh token and clears cookie. |
| `POST` | `/auth/forgot-password/request-otp` | Public (Rate-limited) | Sends recovery OTP via configured SMS provider (generic response). |
| `POST` | `/auth/forgot-password/reset` | Public (Rate-limited) | Verifies recovery OTP, updates password hash, revokes existing refresh tokens. |

### C. Public Eyewear Catalogue, Search & CMS
| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/products` | Public | DB search (`q`), filters (`audience`, `type`, `brand`, `category`, `shape`, `colour`, `material`, `minPrice`, `maxPrice`, `availability`, `tag`), sort (`newest`, `popular`, `price_asc`, `price_desc`), pagination. |
| `GET` | `/products/autocomplete` | Public | Fast DB suggestions across product name, frame code, brand, shape, colour. |
| `GET` | `/products/:slugOrCode` | Public | Full product detail, images, specs, frame-only price clarity, related/similar frames, approved product reviews summary. |
| `GET` | `/categories` | Public | Active categories ordered by `display_order`. |
| `GET` | `/brands` | Public | Active brands. |
| `GET` | `/content/home` | Public | Active hero/promo banners, featured collections, active videos, testimonials. |
| `GET` | `/showroom` | Public | Public showroom settings (name, address, landmark, hours, phone, WhatsApp, maps, showroom photos). |
| `GET` | `/delivery-areas/check` | Public | Checks whether a pincode is serviceable for frame-only home delivery & returns configured charge. |
| `GET` | `/offers` | Public | Active promotions with validity dates, discount details, eligibility criteria, and T&Cs. |
| `GET` | `/appointments/services` | Public | Active eye-care services. |
| `GET` | `/appointments/availability` | Public | Available time slots for a given date & service (excludes blocked dates and occupied slots). |
| `GET` | `/reviews` | Public | Approved reviews with aggregate rating, 5→1 star distribution, category/product filter, sort (`recent`, `highest`, `lowest`), pagination. |
| `POST` | `/enquiries` | Public (Rate-limited) | Submits Contact Us enquiry to PostgreSQL; triggers Resend notification only if configured. |

### D. Customer Portal (`/me/*` — Authenticated `CUSTOMER`)
| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` / `PATCH` | `/me/profile` | View/update customer name, email, and saved delivery address (cannot change role or phone arbitrarily). |
| `GET` | `/me/notifications` | Customer in-app notifications list + unread count. |
| `PATCH` | `/me/notifications/:id/read` | Marks notification read (ownership verified). |
| `GET` | `/me/wishlist` | Fetches saved wishlist products. |
| `POST` / `DELETE` | `/me/wishlist/items` / `/:productId` | Adds/removes a frame in persistent wishlist. |
| `GET` | `/me/visit-bookings` | Customer's bookings with summary counts (total/active/completed/cancelled) and status filters. |
| `POST` | `/me/visit-bookings` | Atomically creates multi-frame showroom visit request (`EMB-xxxx`) + item snapshots + activity log. |
| `GET` | `/me/visit-bookings/:id` | Full booking details, per-frame outcomes, and activity timeline. |
| `PATCH` | `/me/visit-bookings/:id` | Edits frames/date/time/message subject to status rules (`NEW_REQUEST`, `UNDER_REVIEW`, etc.) + logs activity + notifies Admin. |
| `POST` | `/me/visit-bookings/:id/cancel` | Cancels eligible booking + logs activity. |
| `GET` / `POST` | `/me/frame-orders` | Lists customer's frame-only orders or submits a new frame-only order (`EMO-xxxx`, offline payment at handover only). |
| `GET` | `/me/frame-orders/:id` | Views order status, items, fulfilment details, and status history. |
| `POST` | `/me/frame-orders/:id/cancel` | Cancels order while still in cancellable early states (`RECEIVED`, `UNDER_REVIEW`). |
| `GET` / `POST` | `/me/appointments` | Lists customer's eye-care appointments or books a slot atomically (prevents double booking). |
| `POST` | `/me/appointments/:id/cancel` | Cancels upcoming appointment and releases slot. |
| `GET` | `/me/promotions` | Views customer's verified promotion eligibility and showroom benefit history. |
| `GET` / `POST` / `PATCH` | `/me/reviews` | Views own reviews, submits new Product or Showroom review (checks verified purchase/visit & duplicates), or edits own review. |

### E. Admin Panel (`/admin/*` — Strictly Authenticated `ADMIN`)
| Area | Endpoints |
| :--- | :--- |
| **Overview** | `GET /admin/overview` (live counts from PostgreSQL) |
| **Catalogue** | `CRUD /admin/products`, `POST /admin/products/:id/images`, `PATCH /admin/products/:id/stock`, `GET /admin/products/:id/stock-history`, `CRUD /admin/categories`, `CRUD /admin/brands` |
| **Media Upload** | `POST /admin/media/sign` or `POST /admin/media/upload` (Cloudinary) |
| **Frame-Only Orders** | `GET /admin/frame-orders`, `GET /admin/frame-orders/:id`, `PATCH /admin/frame-orders/:id/status`, `PATCH /admin/frame-orders/:id/payment` (record `COLLECTED`/`REFUNDED` + `CASH`/`IN_PERSON_UPI_QR`), `CRUD /admin/delivery-areas` |
| **Showroom Visits** | `GET /admin/visit-bookings`, `GET /admin/visit-bookings/:id`, `PATCH /admin/visit-bookings/:id/status`, `PATCH /admin/visit-bookings/:id/items/:itemId/outcome`, `POST /admin/visit-bookings/:id/notes` |
| **Eye-Care Appointments** | `GET /admin/appointments`, `PATCH /admin/appointments/:id/status` (confirm/reschedule/complete/cancel), `CRUD /admin/appointment-services`, `PUT /admin/appointment-working-hours`, `POST/DELETE /admin/appointment-blocked-dates`, `POST/PATCH /admin/appointment-slots/generate` |
| **Promotions** | `CRUD /admin/promotions`, `POST /admin/promotions/:id/apply` (verifies eligibility & records showroom benefit), `GET /admin/promotions/:id/usage` |
| **Reviews** | `GET /admin/reviews`, `PATCH /admin/reviews/:id/moderate` (`APPROVED` / `REJECTED` + image approval) |
| **Customers** | `GET /admin/customers`, `GET /admin/customers/:id` (profile, orders, bookings, appointments, promo records), `PATCH /admin/customers/:id/notes` |
| **Enquiries** | `GET /admin/enquiries`, `PATCH /admin/enquiries/:id` (status, internal notes, follow-up date) |
| **CMS & Settings** | `CRUD /admin/banners`, `CRUD /admin/videos`, `CRUD /admin/testimonials`, `GET/PUT /admin/settings` (address, landmark, hours, WhatsApp, map config, UPI QR toggle) |
| **Notifications & Audit** | `GET /admin/notifications`, `PATCH /admin/notifications/:id/read`, `GET /admin/audit-logs` |

---

## 3. Server-Enforced State Machines

- **Frame-Only Order Status:**  
  `RECEIVED` → `UNDER_REVIEW` → (`CONFIRMED` | `REJECTED` | `CANCELLED`)  
  `CONFIRMED` → `PREPARING` → (`OUT_FOR_DELIVERY` [Home Delivery only] | `READY_FOR_COLLECTION` [Showroom Collection only]) → `COMPLETED`
- **Showroom Visit Booking Status:**  
  `NEW_REQUEST` → `UNDER_REVIEW` → `AVAILABILITY_CONFIRMED` → `CUSTOMER_CONTACTED` → `VISIT_SCHEDULED` → `COMPLETED` (with `CANCELLED` allowed prior to `COMPLETED`).  
  *Edit Rules:* Customer edits on `NEW_REQUEST` / `UNDER_REVIEW` notify Admin; edits on `AVAILABILITY_CONFIRMED` / `CUSTOMER_CONTACTED` / `VISIT_SCHEDULED` set `requires_admin_reconfirmation = true` and notify Admin; `COMPLETED` & `CANCELLED` are locked.
- **Eye-Care Appointment Status:**  
  `REQUESTED` → (`CONFIRMED` | `RESCHEDULED` | `CANCELLED`) → `COMPLETED`. Marking `COMPLETED` unlocks eligibility verification for promotions requiring a completed eye checkup.
