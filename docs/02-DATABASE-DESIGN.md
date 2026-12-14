# 02 — Database Design (PostgreSQL on Railway + Prisma ORM)

**Database Engine:** Standalone PostgreSQL hosted on Railway  
**ORM & Migrations:** Prisma (`schema.prisma` + versioned SQL migrations)  
**Strict Exclusion:** No Supabase Auth, Supabase Storage, or Supabase client libraries.

---

## 1. Entity Relationship Overview

```mermaid
erDiagram
    users ||--|| profiles : has
    users ||--o{ user_roles : assigned
    users ||--o{ refresh_tokens : holds
    users ||--o| wishlists : owns
    users ||--o{ frame_orders : places
    users ||--o{ frame_visit_requests : submits
    users ||--o{ appointments : books
    users ||--o{ reviews : writes
    users ||--o{ notifications : receives

    brands ||--o{ products : manufactures
    categories ||--o{ products : classifies
    products ||--o{ product_images : has
    products ||--o{ product_stock_history : tracks
    products ||--o{ wishlist_items : saved_in
    products ||--o{ frame_order_items : ordered_in
    products ||--o{ frame_visit_request_items : requested_in
    products ||--o{ reviews : reviewed_by

    frame_orders ||--o{ frame_order_items : contains
    frame_orders ||--o{ frame_order_status_history : logs
    delivery_service_areas ||--o{ frame_orders : services

    frame_visit_requests ||--o{ frame_visit_request_items : includes
    frame_visit_requests ||--o{ booking_activity_logs : logs

    appointment_services ||--o{ appointments : schedules
    appointment_slots ||--o{ appointments : occupies

    promotions ||--o{ promotion_eligibility : targets
    promotions ||--o{ customer_promotion_records : applied_via
    appointments ||--o{ customer_promotion_records : qualifies

    reviews ||--o{ review_images : attaches
```

---

## 2. Core Enums

- `RoleName`: `CUSTOMER`, `ADMIN`
- `OtpPurpose`: `SIGNUP_VERIFY`, `PASSWORD_RESET`
- `StockStatus`: `AVAILABLE`, `UNAVAILABLE`
- `ProductCategoryType`: `EYEGLASSES`, `SUNGLASSES`, `PRESCRIPTION_FRAMES`, `FASHION_FRAMES`, `COLLECTION`
- `AudienceGender`: `MEN`, `WOMEN`, `KIDS`, `UNISEX`
- `FulfilmentMethod`: `HOME_DELIVERY`, `SHOWROOM_COLLECTION`
- `FrameOrderStatus`: `RECEIVED`, `UNDER_REVIEW`, `CONFIRMED`, `PREPARING`, `OUT_FOR_DELIVERY`, `READY_FOR_COLLECTION`, `COMPLETED`, `REJECTED`, `CANCELLED`
- `PaymentStatus`: `PENDING`, `COLLECTED`, `REFUNDED`
- `OfflinePaymentMethod`: `CASH`, `IN_PERSON_UPI_QR`
- `BookingSource`: `DIRECT_PRODUCT_PAGE`, `VIRTUAL_TRY_ON`
- `VisitBookingStatus`: `NEW_REQUEST`, `UNDER_REVIEW`, `AVAILABILITY_CONFIRMED`, `CUSTOMER_CONTACTED`, `VISIT_SCHEDULED`, `COMPLETED`, `CANCELLED`
- `FrameOutcome`: `PENDING`, `AVAILABILITY_CONFIRMED`, `KEPT_ASIDE`, `TRIED_BY_CUSTOMER`, `SELECTED_BY_CUSTOMER`, `NOT_SELECTED`, `UNAVAILABLE`
- `AppointmentStatus`: `REQUESTED`, `CONFIRMED`, `RESCHEDULED`, `COMPLETED`, `CANCELLED`
- `DiscountType`: `PERCENTAGE`, `FIXED_AMOUNT`
- `ReviewCategory`: `PRODUCT`, `SHOWROOM_EXPERIENCE` *(expandable if Eye-Care Service reviews are confirmed)*
- `ReviewModerationStatus`: `PENDING`, `APPROVED`, `REJECTED`
- `EnquiryStatus`: `NEW`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`
- `NotificationTargetRole`: `CUSTOMER`, `ADMIN`

---

## 3. Table Specifications

### A. Authentication, Profiles & Security
1. **`users`**
   - `id` (UUID, PK), `phone` (VARCHAR, UNIQUE, indexed), `password_hash` (TEXT, Argon2id), `phone_verified` (BOOLEAN), `is_active` (BOOLEAN), `last_login_at` (TIMESTAMPTZ), `created_at`, `updated_at`.
2. **`profiles`**
   - `id` (UUID, PK), `user_id` (UUID, UNIQUE FK → `users.id` ON DELETE CASCADE), `full_name` (VARCHAR), `email` (VARCHAR, nullable), `default_address` (TEXT, nullable), `city` (VARCHAR, nullable), `pincode` (VARCHAR, nullable), `admin_internal_notes` (TEXT, nullable — Admin-only), `created_at`, `updated_at`.
3. **`user_roles`**
   - `id` (UUID, PK), `user_id` (UUID, FK → `users.id` ON DELETE CASCADE), `role` (`RoleName`), `assigned_by` (UUID, nullable), `created_at`. Unique constraint `(user_id, role)`.
4. **`refresh_tokens`**
   - `id` (UUID, PK), `user_id` (UUID, FK → `users.id` ON DELETE CASCADE), `token_hash` (TEXT, UNIQUE), `expires_at` (TIMESTAMPTZ), `revoked_at` (TIMESTAMPTZ, nullable), `user_agent` (TEXT, nullable), `ip_address` (VARCHAR, nullable), `created_at`.
5. **`otp_verifications`**
   - `id` (UUID, PK), `phone` (VARCHAR, indexed), `purpose` (`OtpPurpose`), `otp_hash` (TEXT), `expires_at` (TIMESTAMPTZ), `attempts` (INT, default 0), `max_attempts` (INT, default 5), `consumed_at` (TIMESTAMPTZ, nullable), `created_at`.
6. **`admin_audit_logs`**
   - `id` (UUID, PK), `admin_user_id` (UUID, FK → `users.id`), `action` (VARCHAR), `entity_type` (VARCHAR), `entity_id` (VARCHAR), `metadata` (JSONB), `ip_address` (VARCHAR, nullable), `created_at`.

### B. Product Catalogue & Inventory
7. **`brands`**
   - `id` (UUID, PK), `name` (VARCHAR, UNIQUE), `slug` (VARCHAR, UNIQUE), `logo_url` (TEXT, nullable), `is_active` (BOOLEAN), `created_at`, `updated_at`.
8. **`categories`**
   - `id` (UUID, PK), `name` (VARCHAR, UNIQUE), `slug` (VARCHAR, UNIQUE), `description` (TEXT, nullable), `image_url` (TEXT, nullable), `image_public_id` (VARCHAR, nullable), `display_order` (INT), `is_active` (BOOLEAN), `created_at`, `updated_at`.
   - *Rule:* Backend prevents deleting categories linked to active/existing products (suggesting deactivation or reassignment instead).
9. **`products`**
   - `id` (UUID, PK), `frame_code` (VARCHAR, UNIQUE — e.g. `EM-1625`), `slug` (VARCHAR, UNIQUE), `name` (VARCHAR), `brand_id` (UUID, nullable FK → `brands.id`), `category_id` (UUID, FK → `categories.id`), `audience` (`AudienceGender`), `eyewear_type` (`ProductCategoryType`), `frame_shape` (VARCHAR), `frame_material` (VARCHAR), `frame_colour` (VARCHAR), `colour_variants` (JSONB, nullable — optional variant swatches/codes), `frame_dimensions` (JSONB — `{ lensWidthMm, bridgeMm, templeLengthMm, frameWidthMm }`), `frame_only_price_inr` (DECIMAL(10,2)), `lenses_included` (BOOLEAN, default `false`), `lens_starting_price_note` (VARCHAR, nullable — owner-configured only), `description` (TEXT), `stock_status` (`StockStatus`, default `AVAILABLE`), `stock_notes` (TEXT, nullable), `is_new_arrival` (BOOLEAN), `is_best_seller` (BOOLEAN), `is_trending` (BOOLEAN), `is_featured` (BOOLEAN), `is_archived` (BOOLEAN, default `false`), `vto_overlay_config` (JSONB, nullable — anchor offsets/scale hints for Virtual Try-On), `created_at`, `updated_at`.
   - *Indexes:* `frame_code`, `slug`, `category_id`, `brand_id`, `(audience, eyewear_type, stock_status, is_archived)`, plus PostgreSQL GIN full-text/trigram index on `name`, `frame_code`, `frame_shape`, `frame_colour`.
10. **`product_images`**
    - `id` (UUID, PK), `product_id` (UUID, FK → `products.id` ON DELETE CASCADE), `image_url` (TEXT), `cloudinary_public_id` (VARCHAR), `angle_label` (VARCHAR, nullable — e.g. `front`, `side`, `tryon-overlay`), `display_order` (INT), `is_primary` (BOOLEAN), `created_at`.
11. **`product_stock_history`**
    - `id` (UUID, PK), `product_id` (UUID, FK → `products.id` ON DELETE CASCADE), `previous_status` (`StockStatus`), `new_status` (`StockStatus`), `note` (TEXT, nullable), `changed_by` (UUID, FK → `users.id`), `created_at`.

### C. Frame-Only Orders & Local Delivery Configuration
12. **`delivery_service_areas`**
    - `id` (UUID, PK), `area_name` (VARCHAR), `pincode` (VARCHAR, UNIQUE), `delivery_charge_inr` (DECIMAL(10,2), default 0), `estimated_window_text` (VARCHAR, nullable), `is_active` (BOOLEAN), `created_at`, `updated_at`.
13. **`frame_orders`**
    - `id` (UUID, PK), `order_reference` (VARCHAR, UNIQUE — e.g. `EMO-1001`), `customer_id` (UUID, FK → `users.id`), `customer_name` (VARCHAR), `customer_phone` (VARCHAR), `customer_email` (VARCHAR, nullable), `fulfilment_method` (`FulfilmentMethod`), `service_area_id` (UUID, nullable FK → `delivery_service_areas.id`), `delivery_address` (TEXT, nullable), `delivery_pincode` (VARCHAR, nullable), `delivery_landmark` (VARCHAR, nullable), `delivery_charge_inr` (DECIMAL(10,2), default 0), `subtotal_inr` (DECIMAL(10,2)), `total_inr` (DECIMAL(10,2)), `order_status` (`FrameOrderStatus`, default `RECEIVED`), `payment_status` (`PaymentStatus`, default `PENDING`), `offline_payment_method` (`OfflinePaymentMethod`, nullable), `payment_collected_at` (TIMESTAMPTZ, nullable), `payment_recorded_by` (UUID, nullable FK → `users.id`), `customer_notes` (TEXT, nullable), `admin_notes` (TEXT, nullable), `created_at`, `updated_at`.
14. **`frame_order_items`**
    - `id` (UUID, PK), `frame_order_id` (UUID, FK → `frame_orders.id` ON DELETE CASCADE), `product_id` (UUID, FK → `products.id`), `frame_code_snapshot` (VARCHAR), `product_name_snapshot` (VARCHAR), `colour_variant_snapshot` (VARCHAR, nullable), `unit_price_inr_snapshot` (DECIMAL(10,2)), `image_url_snapshot` (TEXT, nullable), `quantity` (INT), `line_total_inr` (DECIMAL(10,2)).
15. **`frame_order_status_history`**
    - `id` (UUID, PK), `frame_order_id` (UUID, FK → `frame_orders.id` ON DELETE CASCADE), `from_status` (`FrameOrderStatus`, nullable), `to_status` (`FrameOrderStatus`), `actor_id` (UUID, FK → `users.id`), `actor_role` (`RoleName`), `note` (TEXT, nullable), `created_at`.

### D. Multi-Frame Showroom Visit Bookings (Prescription / In-Store Consultation)
16. **`frame_visit_requests`**
    - `id` (UUID, PK), `booking_reference` (VARCHAR, UNIQUE — e.g. `EMB-1001`), `customer_id` (UUID, FK → `users.id`), `booking_source` (`BookingSource`), `customer_name` (VARCHAR), `customer_phone` (VARCHAR), `customer_email` (VARCHAR, nullable), `has_existing_prescription` (BOOLEAN, nullable), `needs_eye_checkup` (BOOLEAN, default `false`), `preferred_visit_date` (DATE), `preferred_visit_time` (VARCHAR), `customer_message` (TEXT, nullable), `status` (`VisitBookingStatus`, default `NEW_REQUEST`), `admin_response` (TEXT, nullable), `admin_internal_notes` (TEXT, nullable), `suggested_visit_date` (DATE, nullable), `suggested_visit_time` (VARCHAR, nullable), `requires_admin_reconfirmation` (BOOLEAN, default `false`), `created_at`, `updated_at`.
17. **`frame_visit_request_items`**
    - `id` (UUID, PK), `visit_request_id` (UUID, FK → `frame_visit_requests.id` ON DELETE CASCADE), `product_id` (UUID, FK → `products.id`), `frame_code_snapshot` (VARCHAR), `product_name_snapshot` (VARCHAR), `price_inr_snapshot` (DECIMAL(10,2)), `image_url_snapshot` (TEXT, nullable), `outcome` (`FrameOutcome`, default `PENDING`), `admin_item_notes` (TEXT, nullable), `suggested_alternative_product_id` (UUID, nullable FK → `products.id`), `created_at`, `updated_at`.
    - *Unique constraint:* `(visit_request_id, product_id)`.
    - *Snapshot Rule:* Preserves frame code, name, price, and image at booking time even if product is later edited or archived.
18. **`booking_activity_logs`**
    - `id` (UUID, PK), `visit_request_id` (UUID, FK → `frame_visit_requests.id` ON DELETE CASCADE), `actor_id` (UUID, FK → `users.id`), `actor_role` (`RoleName`), `event_type` (VARCHAR — e.g. `BOOKING_SUBMITTED`, `FRAME_ADDED`, `STATUS_UPDATED`, `OUTCOME_RECORDED`), `description` (TEXT), `metadata` (JSONB, nullable), `created_at`.

### E. Eye-Care Appointments & Scheduling
19. **`appointment_services`**
    - `id` (UUID, PK), `name` (VARCHAR, UNIQUE), `slug` (VARCHAR, UNIQUE), `description` (TEXT), `duration_minutes` (INT), `display_order` (INT), `is_active` (BOOLEAN), `created_at`, `updated_at`.
20. **`appointment_working_hours`**
    - `id` (UUID, PK), `day_of_week` (INT, 0–6, UNIQUE), `is_open` (BOOLEAN), `open_time` (VARCHAR — `HH:MM`), `close_time` (VARCHAR — `HH:MM`), `break_start` (VARCHAR, nullable), `break_end` (VARCHAR, nullable), `slot_interval_minutes` (INT).
21. **`appointment_blocked_dates`**
    - `id` (UUID, PK), `blocked_date` (DATE, UNIQUE), `reason` (VARCHAR, nullable), `created_by` (UUID, FK → `users.id`), `created_at`.
22. **`appointment_slots`**
    - `id` (UUID, PK), `slot_date` (DATE), `start_time` (VARCHAR — `HH:MM`), `end_time` (VARCHAR — `HH:MM`), `capacity` (INT, default 1), `is_active` (BOOLEAN), `created_at`.
    - *Unique constraint:* `(slot_date, start_time)`.
23. **`appointments`**
    - `id` (UUID, PK), `appointment_reference` (VARCHAR, UNIQUE — e.g. `EMA-1001`), `customer_id` (UUID, FK → `users.id`), `service_id` (UUID, FK → `appointment_services.id`), `slot_id` (UUID, FK → `appointment_slots.id`), `appointment_date` (DATE), `appointment_time` (VARCHAR), `customer_name` (VARCHAR), `customer_phone` (VARCHAR), `customer_message` (TEXT, nullable), `status` (`AppointmentStatus`, default `REQUESTED`), `admin_notes` (TEXT, nullable), `completed_at` (TIMESTAMPTZ, nullable), `created_at`, `updated_at`.
    - *Double-Booking Prevention:* Partial unique index in PostgreSQL migration:  
      `CREATE UNIQUE INDEX uq_active_appointment_slot ON appointments (slot_id) WHERE status IN ('REQUESTED', 'CONFIRMED', 'RESCHEDULED');` (or capacity check inside `SERIALIZABLE` / row-locked `$transaction` if capacity > 1).

### F. Promotions & Customer Benefits
24. **`promotions`**
    - `id` (UUID, PK), `title` (VARCHAR), `slug` (VARCHAR, UNIQUE), `offer_group` (VARCHAR — `EYE_CHECKUP`, `FRAME`, `LENS`, `SPECTACLE_PACKAGE`, `SEASONAL`), `description` (TEXT), `terms_and_conditions` (TEXT), `discount_type` (`DiscountType`), `discount_value` (DECIMAL(10,2)), `max_discount_inr` (DECIMAL(10,2), nullable), `min_purchase_inr` (DECIMAL(10,2), nullable), `requires_completed_eye_checkup` (BOOLEAN, default `false`), `eligibility_notes` (TEXT, nullable), `starts_at` (TIMESTAMPTZ), `ends_at` (TIMESTAMPTZ), `is_active` (BOOLEAN), `banner_image_url` (TEXT, nullable), `created_at`, `updated_at`.
25. **`promotion_eligibility`**
    - `id` (UUID, PK), `promotion_id` (UUID, FK → `promotions.id` ON DELETE CASCADE), `category_id` (UUID, nullable FK → `categories.id`), `product_id` (UUID, nullable FK → `products.id`).
26. **`customer_promotion_records`**
    - `id` (UUID, PK), `promotion_id` (UUID, FK → `promotions.id`), `customer_id` (UUID, FK → `users.id`), `appointment_id` (UUID, nullable FK → `appointments.id`), `eligibility_verified` (BOOLEAN, default `false`), `applied_in_showroom` (BOOLEAN, default `false`), `applied_amount_inr` (DECIMAL(10,2), nullable), `applied_at` (TIMESTAMPTZ, nullable), `recorded_by_admin_id` (UUID, nullable FK → `users.id`), `notes` (TEXT, nullable), `created_at`, `updated_at`.

### G. Wishlist, Reviews, Enquiries, CMS & Notifications
27. **`wishlists`** (`id`, `customer_id` UNIQUE FK → `users.id`, `created_at`, `updated_at`)
28. **`wishlist_items`** (`id`, `wishlist_id` FK, `product_id` FK, `created_at`; UNIQUE `(wishlist_id, product_id)`)
29. **`reviews`**
    - `id` (UUID, PK), `customer_id` (UUID, FK → `users.id`), `category` (`ReviewCategory`), `product_id` (UUID, nullable FK → `products.id`), `frame_order_id` (UUID, nullable FK → `frame_orders.id`), `visit_request_id` (UUID, nullable FK → `frame_visit_requests.id`), `rating` (SMALLINT, `CHECK (rating BETWEEN 1 AND 5)`), `title` (VARCHAR), `description` (TEXT), `display_name` (VARCHAR), `is_verified_customer` (BOOLEAN, default `false` — computed server-side only when order/visit completion conditions are met), `moderation_status` (`ReviewModerationStatus`, default `PENDING`), `admin_moderation_note` (TEXT, nullable), `moderated_by` (UUID, nullable FK → `users.id`), `moderated_at` (TIMESTAMPTZ, nullable), `created_at`, `updated_at`.
    - *Duplicate Guard:* Unique partial index preventing duplicate product reviews per `(customer_id, product_id, frame_order_id)` when `frame_order_id` is present.
30. **`review_images`** (`id`, `review_id` FK → `reviews.id` ON DELETE CASCADE, `image_url`, `cloudinary_public_id`, `is_approved` BOOLEAN default `false`, `created_at`)
31. **`contact_enquiries`** (`id`, `enquiry_reference` UNIQUE, `full_name`, `phone`, `email` nullable, `subject`, `message`, `status` `EnquiryStatus`, `admin_notes` nullable, `follow_up_at` nullable, `email_notification_sent` BOOLEAN, `created_at`, `updated_at`)
32. **`videos`** (`id`, `title`, `description`, `platform` (`YOUTUBE` | `INSTAGRAM`), `video_url`, `thumbnail_url` nullable, `display_order`, `is_active`, `created_at`, `updated_at`)
33. **`promotional_banners`** (`id`, `title`, `subtitle`, `cta_text`, `cta_link`, `image_url`, `cloudinary_public_id`, `placement` (`HERO` | `HOMEPAGE_PROMO` | `OFFERS_PAGE`), `display_order`, `is_active`, `created_at`, `updated_at`)
34. **`testimonials`** (`id`, `author_name`, `quote`, `rating` nullable, `source_label` nullable, `display_order`, `is_active`, `created_at`, `updated_at`)
35. **`website_settings`** (`id` singleton/keyed, `showroom_name`, `tagline`, `address_line`, `landmark`, `city`, `state`, `pincode`, `opening_hours` JSONB, `contact_phone`, `whatsapp_number`, `contact_email`, `google_maps_embed_url`, `google_maps_directions_url`, `instagram_url`, `youtube_url`, `in_person_upi_qr_enabled` BOOLEAN, `showroom_collection_instructions` TEXT, `showroom_photos` JSONB, `updated_by`, `updated_at`)
36. **`notifications`** (`id`, `recipient_user_id` nullable FK → `users.id`, `target_role` `NotificationTargetRole`, `title`, `message`, `type`, `reference_id` nullable, `is_read` BOOLEAN default `false`, `created_at`)

---

## 4. Atomic Transaction Boundaries (`prisma.$transaction`)

1. **Create Multi-Frame Visit Booking:** Validate customer + all selected active products → generate unique `EMB-xxxx` reference → insert `frame_visit_requests` + `frame_visit_request_items` (with product snapshots) + initial `booking_activity_logs` + customer & Admin notifications in one atomic transaction.
2. **Create Frame-Only Order:** Validate frame availability & serviceable delivery area (if `HOME_DELIVERY`) → compute unit price, delivery fee, and total strictly from DB → insert `frame_orders` + `frame_order_items` (with price/frame snapshots) + `frame_order_status_history` + notifications atomically.
3. **Book Eye-Care Appointment:** Check blocked dates & working hours → lock/verify `appointment_slots` availability → insert `appointments` (enforced by partial unique index) + notifications atomically.
4. **Update Frame Order / Visit Booking Status:** Validate allowed state-machine transition → update parent status → insert history/activity row + customer notification atomically.
5. **Apply Showroom Promotion Benefit:** Verify appointment completion (if required) and promotion validity window → insert/update `customer_promotion_records` + `admin_audit_logs` atomically.
