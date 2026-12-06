# RipTides Membership Application — Developer Handover & Integration Guide

Prepared for the RipTides Cocktails & Grill development team.

## 1. Purpose and integration target

The deliverable is the membership application, to be integrated into the **existing live website**:

- Public website: https://riptidescocktailsandgrills.com
- Membership application source: https://github.com/sherpaten/American-Sherpa
- Current membership frontend preview: https://american-sherpa.vercel.app
- Existing membership/API backend: https://american-sherpa.onrender.com

The existing public website must remain the primary website. Do not replace its pages, styling, navigation, hosting configuration, domain, DNS records, or existing reservation/ordering functionality as part of this integration.

The source repository is a React 19 + Vite frontend using React Router 7, with an Express 5 / Node backend and MongoDB. The backend also contains the existing reservation-AI endpoint. Treat the membership backend as an extension of the existing backend, not a replacement for it.

## 2. What is included

### Member-facing
- Membership registration with the two configured plan IDs.
- Member access/sign-in using email or phone and a four-digit access code.
- Member portal and membership status view.
- Membership reference and QR membership card download.
- Member cancellation request flow.
- Membership ID recovery by email verification.

### Staff and administration
- Admin/staff authentication and role-based access.
- Member search and member details.
- Staff QR scanner and live membership verification.
- Payment recording and payment history.
- Admin confirmation of payments, activation and renewal.
- Admin/staff management functions and member deactivation.

### Backend
- Express routes for plans, registration, member operations, authentication and member self-service.
- MongoDB persistence.
- Signed QR verification with a live database status check.
- Brevo transactional email integration (requires sender authentication and working credentials before delivery can be considered live).

## 3. Suggested website integration

Recommended public routes on the existing website:

- `/membership` — membership information and registration.
- `/membership-portal` — member sign-in and portal.
- `/admin` — private staff/admin workspace (prefer restricting access and do not expose it in public navigation).
  
The developers should inspect the existing site's framework, router, build process and hosting first. Then choose one of these approaches:

1. **Same application / same origin:** port or mount the membership React routes/components into the existing website's app and configure its router/hosting rewrites for the paths above.
2. **Separate frontend deployment under the same domain:** deploy the membership frontend separately and configure reverse-proxy/hosting rewrites for the membership paths. This requires the current hosting provider to support the necessary rewrites.
3. **Membership subdomain:** if path-based routing is not supported, use a dedicated subdomain approved by the owner (for example, `members.riptidescocktailsandgrills.com`). This requires DNS approval and configuration.

Do not iframe the staff/admin workspace as the default integration method. Do not point the main domain at the membership deployment or change DNS until the owner approves the implementation plan.

## 4. Backend integration — preserve existing services

The current Express backend mounts:

- `/api/members` — membership plans, registration, staff/admin member and payment operations.
- `/api/member-portal` — member access, portal, cancellation and recovery.
- `/api/auth` — staff/admin authentication and staff management.
- `/api/health` — backend health check.
- `/api/reservation-ai` — existing reservation assistant.

If the live website already has a separate backend, merge the membership route mounts, middleware, services and database access into the existing backend after reviewing compatibility. Do not replace the live backend or remove the reservation-AI route.

The membership API base path is the backend origin plus `/api`. Frontend production configuration uses `VITE_API_BASE_URL` (public HTTPS backend base URL, without a trailing slash). Backend CORS must allow the exact live website origin using `FRONTEND_URL` and/or `CORS_ORIGINS`.

## 5. Important API routes

All paths below are relative to the backend origin.

### Public membership
- `GET /api/members/plans`
- `POST /api/members/register`

Registration payload example:

```json
{
  "fullName": "Example Member",
  "email": "member@example.com",
  "phone": "555-0100",
  "planId": "discount_monthly"
}
```

### Member self-service
- `POST /api/member-portal/access`
- `GET /api/member-portal/me` (member token required)
- `POST /api/member-portal/cancel` (member token required)
- `POST /api/member-portal/recover-id/request`
- `POST /api/member-portal/recover-id/verify`

### Staff/admin
- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/members` (admin/staff)
- `GET /api/members/verify/:membershipId` (admin/staff)
- `POST /api/members/verify-qr` (admin/staff; signed QR and live member status verification)
- Additional member, payment, activation, renewal, cancellation, staff and dashboard endpoints are implemented in `backend/src/routes/members.js` and `backend/src/routes/auth.js`.

See [Membership API reference](../backend/MEMBERSHIP_API.md) and the route source for the complete current request/response contracts.

## 6. Payment behavior and items requiring owner approval

The current implementation supports payment recording and admin confirmation. It does **not** currently provide an integrated online card checkout or automatic recurring card charging.

- New registrations are created in `pending_payment`.
- A recorded payment is initially `pending_confirmation`.
- An Admin must confirm receipt before applying the payment to activation or renewal.
- Staff permissions are more limited than Admin permissions.
- No card processor has been selected/configured for online checkout.

Before adding online payments, the owner must confirm the payment provider/merchant account, one-time versus recurring billing, final plan prices, refund policy, failed-payment handling and cancellation policy. Do not invent or change membership pricing or benefit rules during integration.

The currently coded plan IDs are `discount_monthly` and `daily_dish_monthly`. The API reference describes USD 20/month and USD 500/month as **proposed/tentative**, not final approved prices. The discount percentage, eligible menu items, Daily Dish eligibility, dine-in/takeout rules and exclusions still require owner confirmation.

## 7. Environment and secret handling

The deployment operator must review the actual environment configuration before changing or redeploying anything. Required/configurable names include:

### Backend
- `MONGODB_URI` — MongoDB connection string.
- `JWT_SECRET` — signing secret; keep private. Rotating it invalidates existing tokens.
- `FRONTEND_URL` — exact allowed frontend origin.
- `CORS_ORIGINS` — optional comma-separated additional origins.
- `BREVO_API_KEY` — server-side Brevo API key.
- `MEMBERSHIP_EMAIL_FROM` — approved sender after Brevo domain authentication.
- `MEMBERSHIP_CONTACT_EMAIL` — management notification recipient.
- `MEMBERSHIP_PORTAL_URL` — public member portal URL.
- `PORT` — supplied by the hosting platform or defaults to 5000.

### Frontend
- `VITE_API_BASE_URL` — public backend origin, no trailing slash.

Never commit secrets to Git, put private keys in frontend variables, or send API keys/passwords in ordinary email or chat. Transfer secrets through an approved secure secret-sharing method and store them only in the appropriate hosting environment.

Email delivery is **not confirmed live** until the Brevo sender domain and sender address are authenticated/approved and controlled tests confirm both member and management emails are received. See [Email setup guide](../backend/MEMBERSHIP_EMAIL_SETUP.md). DNS changes for sender authentication are a separate approved task; do not modify the existing website's DNS records during initial integration.

## 8. Local setup

Prerequisites: a supported Node.js LTS version and access to the required environment variables and MongoDB database.

Frontend:

```bash
npm install
npm run dev
```

Backend (second terminal):

```bash
cd backend
npm install
npm run dev
```

The frontend's local API default is documented in the admin dashboard guide. For production, set `VITE_API_BASE_URL` to the deployed backend HTTPS origin; never leave it pointing to localhost.

Build check:

```bash
npm run build
```

Backend tests:

```bash
cd backend
npm test
```

## 9. Integration and acceptance checklist

Before going live, the receiving team should verify:

- [ ] Existing homepage, menu, ordering, contact and reservation functionality remains unchanged.
- [ ] Membership navigation links point to the approved routes.
- [ ] Registration creates a pending member record and displays the correct confirmation state.
- [ ] Member can sign in using the issued access details.
- [ ] Member portal shows the correct membership and status.
- [ ] Downloaded membership card contains the correct member details and QR.
- [ ] Staff can sign in and scan a real active member QR.
- [ ] Invalid, inactive, expired or cancelled QR/member status is rejected correctly.
- [ ] Staff and Admin permissions are enforced by the backend.
- [ ] Payment recording, admin confirmation, activation and renewal are tested.
- [ ] Email tests pass only after sender authentication is completed.
- [ ] CORS, HTTPS, routing rewrites and mobile layouts are verified on the final domain.
- [ ] Backups and rollback plan are in place before production deployment.

A real camera QR scan with an active member has already been tested successfully in the current membership deployment. The receiving team should repeat this test in the final integrated environment.

## 10. Handover boundaries / not included unless separately agreed

- Online card processor integration and automatic recurring charges.
- Final pricing or membership-benefit policy decisions.
- Changes to the existing restaurant website's design/content beyond adding approved membership entry points.
- DNS/domain changes, registrar transfer, or changes to existing business email records.
- POS integration or automatic discount application.
- Ongoing hosting, maintenance, monitoring or support beyond the agreed handover.

## 11. Source and deployment references

- Source repository: https://github.com/sherpaten/American-Sherpa
- Current membership frontend preview: https://american-sherpa.vercel.app
- Current backend origin: https://american-sherpa.onrender.com
- Backend health endpoint: https://american-sherpa.onrender.com/api/health
- Membership API documentation: [backend/MEMBERSHIP_API.md](../backend/MEMBERSHIP_API.md)
- Email setup documentation: [backend/MEMBERSHIP_EMAIL_SETUP.md](../backend/MEMBERSHIP_EMAIL_SETUP.md)
- Admin dashboard documentation: [docs/admin-dashboard.md](./admin-dashboard.md)

**Deployment warning:** The current preview and backend URLs are the existing development/production deployment references for the membership project. The receiving team must confirm ownership, access, environment variables, database access, and the final production hosting arrangement before cutover. Do not assume that sharing source code alone transfers ownership of the hosted services or database.
