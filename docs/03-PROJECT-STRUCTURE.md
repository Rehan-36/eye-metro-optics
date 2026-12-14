# 03 — Frontend & Backend Project Structure

All code lives directly inside `c:\Users\Admin\Desktop\Eye-Metro-Optics` with clear separation between the React + Vite frontend and the Node.js + Express backend.

```text
Eye-Metro-Optics/
├── docs/                                   # Architecture, DB, API, Env, Testing & Roadmap docs
├── .gitignore                              # Ignores node_modules, dist, .env*, logs, coverage, *.zip
├── README.md                               # Master setup, scripts, and project overview
│
├── frontend/
│   ├── .env.example                        # Public VITE_* configuration template (NO SECRETS)
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   ├── tailwind.config.ts
│   ├── vite.config.ts                      # Vite + PWA plugin / Service Worker config
│   ├── public/
│   │   ├── manifest.webmanifest            # PWA Manifest
│   │   ├── icons/                          # PWA App Icons (192x192, 512x512, maskable)
│   │   └── offline.html                    # Safe offline fallback page
│   └── src/
│       ├── app/
│       │   ├── App.tsx                     # Root providers (QueryClient, Auth, Drafts, Router)
│       │   ├── router.tsx                  # Public, Customer Protected, and /admin Protected routes
│       │   └── queryClient.ts
│       ├── lib/
│       │   ├── apiClient.ts                # Fetch/Axios wrapper with in-memory access token & cookie refresh
│       │   ├── storage.ts                  # Safe guest draft helpers (Selected Frames, Compare, Form Drafts)
│       │   └── formatters.ts               # INR currency, date/time, WhatsApp deep-link builders
│       ├── types/                          # Shared TypeScript interfaces & API response types
│       ├── schemas/                        # Client-side Zod form validation schemas
│       ├── context/
│       │   ├── AuthContext.tsx             # In-memory JWT, user/role state, returnTo redirect
│       │   ├── SelectedFramesContext.tsx   # Multi-frame showroom visit selection tray
│       │   └── CompareContext.tsx          # Side-by-side frame comparison state
│       ├── components/
│       │   ├── ui/                         # Design system primitives (Button, Input, Modal, Drawer, Badge, Skeleton)
│       │   ├── layout/                     # Customer Header, Mobile Nav, Footer, Admin Sidebar/Topbar
│       │   ├── eyewear/                    # ProductCard, FilterSidebar, SearchAutocomplete, CompareBar
│       │   ├── tryon/                      # MediaPipe FaceLandmarker hook & Canvas/WebGL frame renderer
│       │   ├── reviews/                    # RatingSummary, ReviewCard, ReviewFormModal
│       │   └── pwa/                        # InstallPromptBanner & OfflineNotice
│       ├── pages/
│       │   ├── public/                     # HomePage, CataloguePage, ProductDetailPage, VirtualTryOnPage,
│       │   │                               # OffersPage, EyeCarePage, ShowroomPage, ContactPage, LoginPage, SignupPage, ForgotPasswordPage
│       │   ├── customer/                   # AccountLayout, ProfilePage, MyBookingsPage, BookingDetailPage,
│       │   │                               # MyFrameOrdersPage, MyAppointmentsPage, WishlistPage, NotificationsPage,
│       │   │                               # FrameOrderCheckoutPage, VisitBookingCheckoutPage
│       │   └── admin/                      # AdminLayout, AdminOverviewPage, AdminProductsPage, AdminCategoriesPage,
│       │                                   # AdminInventoryPage, AdminOrdersPage, AdminVisitBookingsPage,
│       │                                   # AdminAppointmentsPage, AdminPromotionsPage, AdminReviewsPage,
│       │                                   # AdminCustomersPage, AdminEnquiriesPage, AdminContentPage
│       └── sw.ts                           # Custom Service Worker (strictly excludes /api/v1/me, /auth, /admin)
│
└── backend/
    ├── .env.example                        # Server-side environment variable template
    ├── package.json
    ├── tsconfig.json
    ├── prisma/
    │   ├── schema.prisma                   # Complete PostgreSQL schema
    │   ├── migrations/                     # Prisma SQL migrations
    │   ├── seed.ts                         # Clearly labelled demo catalogue/CMS seed (dev only)
    │   └── bootstrapAdmin.ts               # Secure Admin account creation via env/CLI (no public signup)
    ├── src/
    │   ├── server.ts                       # Process entry point & graceful shutdown
    │   ├── app.ts                          # Express app setup (Helmet, CORS, Cookies, JSON, Swagger, Routes, Error Handler)
    │   ├── config/
    │   │   ├── env.ts                      # Zod-validated environment configuration (fails fast on missing required vars)
    │   │   ├── prisma.ts                   # Singleton PrismaClient
    │   │   └── swagger.ts                  # OpenAPI 3.0 configuration
    │   ├── middleware/
    │   │   ├── auth.middleware.ts          # Access JWT verification
    │   │   ├── role.middleware.ts          # requireRole('ADMIN') / requireRole('CUSTOMER')
    │   │   ├── validate.middleware.ts      # Zod request validation (body, query, params)
    │   │   ├── rateLimit.middleware.ts     # Global, Auth, OTP, and Enquiry rate limiters
    │   │   └── error.middleware.ts         # Centralized safe error formatter (Prisma, Zod, AppError)
    │   ├── integrations/
    │   │   ├── cloudinary.adapter.ts       # Signed upload params & asset deletion
    │   │   ├── resend.adapter.ts           # Transactional email sending & explicit delivery status reporting
    │   │   ├── smsOtp.adapter.ts           # Pluggable SMS OTP interface (MSG91 / Twilio / Fast2SMS / etc.)
    │   │   └── aiService.adapter.ts        # Optional future Python + FastAPI HTTP boundary
    │   ├── modules/
    │   │   ├── auth/                       # Signup OTP, Login, Refresh, Logout, Forgot Password
    │   │   ├── users/                      # Customer profile, Admin customer directory & notes
    │   │   ├── catalogue/                  # Products, Brands, Categories, Search, Inventory history
    │   │   ├── frameOrders/                # Frame-only ordering, service areas, offline payment status
    │   │   ├── visitBookings/              # Multi-frame visit requests, edit rules, activity logs, frame outcomes
    │   │   ├── appointments/               # Services, working hours, slots, blocked dates, double-booking guard
    │   │   ├── promotions/                 # Configurable offers, checkup eligibility, showroom application records
    │   │   ├── reviews/                    # Customer review submission, verified badge logic, Admin moderation
    │   │   ├── wishlist/                   # Persistent customer wishlist
    │   │   ├── enquiries/                  # Contact Us form & Admin enquiry follow-ups
    │   │   ├── cms/                        # Banners, videos, testimonials, showroom website_settings
    │   │   ├── notifications/              # In-app notifications (Customer & Admin)
    │   │   └── adminOverview/              # Live DB metrics aggregation
    │   └── utils/
    │       ├── appError.ts
    │       ├── crypto.ts                   # Argon2id hashing, OTP generation/hashing, token hashing
    │       ├── referenceGenerator.ts       # EMB-xxxx, EMO-xxxx, EMA-xxxx, EME-xxxx
    │       └── stateMachines.ts            # Allowed status transitions for Orders, Bookings & Appointments
    └── tests/
        ├── integration/                    # Supertest + real PostgreSQL test suites
        └── unit/                           # State machine, pricing, eligibility & crypto tests
```
