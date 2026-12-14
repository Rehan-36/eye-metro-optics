# 05 — Environment Configuration & External Credentials Guide

**Security Rule:** Never paste real secrets into source code, `.env.example`, frontend `VITE_*` variables, Git commits, or the final source ZIP. All secrets live exclusively in local `.env` (gitignored) and your hosting provider's Environment Variables dashboard.

## Current Firebase Deployment Notes

The active app uses Firebase Authentication, Cloud Firestore, and callable Cloud Functions. Frame images and videos use Cloudinary; Virtual Try-On uses each frame's existing product photo.

- Set `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, and `VITE_FIREBASE_APP_ID` in `frontend/.env`. A Messaging Sender ID is optional for this app.
- Enable **Email/Password** in Firebase Authentication for the authorized Admin account and add the production website domain to Authentication's authorized domains. Customer registration and login use a ten-digit phone number and password; registration email is optional and, when provided, is used for Firebase password-reset mail. Phone-only customers are directed to the showroom when requesting recovery.
- Customer forgot-password requests resolve the phone number and its linked Firebase Auth email on the server before asking Firebase Authentication to send the reset email. Admin reset requests similarly validate the configured active admin profile and Auth email before sending mail.
- The Admin Auth account uses its real email and does not require a phone number. New customer Auth records use their phone number and password without a synthetic email; phone sign-in resolves customer accounts through the server-side phone index.
- The authorized administrator email is enforced by Cloud Functions in `functions/src/auth-utils.ts`; the frontend does not contain or decide the authorized admin identity. The Admin Auth account and its `users/{uid}` profile must use that address and have an active `admin` role.
- Set the Cloud Functions secret `AUTH_PEPPER` before deploying. It must be at least 32 characters and is used for private phone indexes and authentication credential hashing. Never expose it to the frontend.
- WhatsApp order/status delivery runs in Firestore-triggered Cloud Functions, only for customers who explicitly opt in at checkout. Set `WHATSAPP_ACCESS_TOKEN` with `firebase functions:secrets:set WHATSAPP_ACCESS_TOKEN`; configure the phone-number ID, Graph API version (`v21.0` by default), approved utility-template names, and template language in `functions/.env`. The expected template variable order is documented in `functions/.env.example`. Order documents record delivery state and timestamp; customers can see status-history updates in My Account, and Admin Orders provides a resend action plus a pre-filled `wa.me` fallback for opted-in orders if automation is unavailable or fails.
- Customer phone login mints a Firebase custom token from Cloud Functions. If the function logs a `signBlob`/custom-token signing permission error, grant the deployed Functions runtime service account the required Service Account Token Creator permission before retesting.
- Create the one authorized administrator through the trusted bootstrap script (`npm run bootstrap:admin --prefix functions`) using `GCLOUD_PROJECT`, `ADMIN_BOOTSTRAP_NAME`, `ADMIN_BOOTSTRAP_EMAIL`, and `ADMIN_BOOTSTRAP_PASSWORD` in the process environment. The script refuses to create another admin once one exists.
- Admin sign-in calls `verifyAdminSession`; the backend validates the configured Admin UID, active Firestore profile, Auth email, and profile email, then confirms the `role: admin` custom claim. Admin routes require this server verification and a refreshed ID token claim; Firestore admin access independently checks the claim and active profile.
- Deploy callable auth functions and Firestore rules together after reviewing the selected Firebase project: `firebase deploy --only firestore:rules,functions --project eye-metro-optics`. Do not deploy Firebase Storage rules.
- Customer phone sign-in verifies the password hash server-side and returns a Firebase custom token. Customer documents and orders are keyed to the Firebase Auth UID for cross-device persistence.

---

## 1. Required External Services (Step-by-Step Setup Overview)

When we reach the phase for each service, I will walk you through creating these exact resources:

### 1) Railway — PostgreSQL Database & Backend Hosting
- **Dashboard URL:** https://railway.app/
- **What You Create:**
  1. One Railway Project (`eye-metro-optics`).
  2. Inside it, add a **PostgreSQL** service (gives you `DATABASE_URL`).
  3. Add a **Node.js** Web Service pointing to `backend/` (added during deployment in Phase 10, or linked earlier).
- **Required Backend Variables:**
  - `DATABASE_URL` — PostgreSQL connection string from Railway.
  - `DIRECT_URL` — Direct PostgreSQL connection string if required by Prisma setup (otherwise same as `DATABASE_URL`).
  - `BACKEND_URL` — Public HTTPS URL of your Express backend.
  - `PORT` — `4000` locally; automatically provided by Railway in production.

### 2) Cloudinary — Product, Showroom & Review Media
- **Dashboard URL:** https://cloudinary.com/users/register_free
- **What You Create:** A free/standard Cloudinary account; locate **Cloud Name**, **API Key**, and **API Secret** in the Dashboard.
- **Required Backend Variables:**
  - `CLOUDINARY_CLOUD_NAME`
  - `CLOUDINARY_API_KEY`
  - `CLOUDINARY_API_SECRET`
  - `CLOUDINARY_FOLDER` (e.g., `eye-metro-optics`)

### 3) Resend — Transactional Emails
- **Dashboard URL:** https://resend.com/
- **What You Create:** A Resend account, an API Key, and (for production) a verified sender domain so emails don't land in spam.
- **Required Backend Variables:**
  - `RESEND_API_KEY`
  - `RESEND_FROM_EMAIL` (e.g., `notifications@yourdomain.com`)
  - `OWNER_NOTIFICATION_EMAIL` (your business email to receive new booking/enquiry/order alerts)
- **Truthfulness Guarantee:** The backend will only report that an email was sent when Resend's API returns a confirmed message ID.

### 4) SMS OTP Provider — Phone Signup & Password Recovery
- **Status:** `[OWNER CHOICE REQUIRED]` (e.g., **Twilio**, **MSG91**, **Fast2SMS**, **2Factor**, or **AWS SNS**).
- **Important:** We will build a clean `SmsOtpProvider` adapter in Phase 2 so you can select your preferred Indian/global provider. **Live OTP delivery will never be simulated or claimed as working until real provider credentials are configured and tested.**
- **Required Backend Variables (example structure):**
  - `SMS_PROVIDER` (`twilio` | `msg91` | `fast2sms` | `2factor`)
  - `SMS_API_KEY` / `SMS_AUTH_TOKEN`
  - `SMS_SENDER_ID` / `SMS_TEMPLATE_ID` (required for DLT-compliant Indian SMS routes)

### 5) Vercel — Frontend / PWA Hosting
- **Dashboard URL:** https://vercel.com/
- **What You Create:** A Vercel project linked to `frontend/` with root directory `frontend`, build command `npm run build`, output `dist`.
- **Required Frontend Variable (Public Only):**
  - `VITE_API_BASE_URL` (e.g., `https://your-backend.up.railway.app/api/v1`)

### 6) Owner-Configured Business Settings (Stored in Database — Not Secrets)
Configured inside `/admin/settings` once you are ready (never hardcoded in source files):
- Verified physical showroom address & nearby landmark
- Opening hours per day
- Showroom contact phone & verified **WhatsApp Business number**
- Google Maps embed URL & "Get Directions" URL
- Instagram profile URL & YouTube channel/video URLs
- Local delivery serviceable pincodes/areas & delivery charges (if any)
- In-person UPI QR payment enabled toggle & showroom collection instructions

---

## 2. Planned `backend/.env.example`

```env
# Server
NODE_ENV=development
PORT=4000
BACKEND_URL=http://localhost:4000
FRONTEND_URL=http://localhost:5173

# Railway PostgreSQL (Prisma)
DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DATABASE?sslmode=require"
DIRECT_URL="postgresql://USER:PASSWORD@HOST:PORT/DATABASE?sslmode=require"

# Auth & Cookies (Generate long random 64-char hex strings)
JWT_ACCESS_SECRET="replace-with-secure-random-access-secret"
JWT_REFRESH_SECRET="replace-with-secure-random-refresh-secret"
JWT_ACCESS_EXPIRES_IN="15m"
JWT_REFRESH_EXPIRES_DAYS=7
COOKIE_DOMAIN=""

# Firebase Admin Bootstrap
ADMIN_BOOTSTRAP_NAME="Eye Metro Optics Admin"
ADMIN_BOOTSTRAP_EMAIL="admin@example.com"
ADMIN_BOOTSTRAP_PASSWORD="replace-with-strong-admin-password"

# Cloudinary
CLOUDINARY_CLOUD_NAME="your-cloud-name"
CLOUDINARY_API_KEY="your-api-key"
CLOUDINARY_API_SECRET="your-api-secret"
CLOUDINARY_FOLDER="eye-metro-optics"

# Resend Email
RESEND_API_KEY="re_your_api_key"
RESEND_FROM_EMAIL="Eye Metro Optics <no-reply@yourdomain.com>"
OWNER_NOTIFICATION_EMAIL="owner@yourdomain.com"

# Configurable SMS OTP Provider
SMS_PROVIDER="select-provider"
SMS_API_KEY="your-sms-provider-key"
SMS_SENDER_ID="EYEMTR"
SMS_TEMPLATE_ID=""

# Optional Future Python + FastAPI AI Service
AI_SERVICE_URL=""
AI_SERVICE_SHARED_SECRET=""
```

---

## 3. Planned `frontend/.env.example`

```env
# Public API URL ONLY — Never put secrets, DB URLs, or private keys in VITE_* variables
VITE_API_BASE_URL=http://localhost:4000/api/v1
VITE_APP_NAME="Eye Metro Optics"
```
