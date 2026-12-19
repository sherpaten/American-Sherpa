# RipTides Membership API

All membership routes are mounted under `/api/members`. Admin and Staff routes require:

`Authorization: Bearer <access-token>`

Member-portal routes are mounted under `/api/member-portal` and require a member access token where indicated.

## Public plans and registration

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/members/plans` | Public | Return the configured membership plans |
| POST | `/api/members/register` | Public, rate-limited (20 attempts per IP per 15 minutes) | Register a member in pending-payment state with a private password |
| POST | `/api/members/register-staff` | Admin or Staff, rate-limited | Create a pending member and a 30-minute single-use password setup code |

Registration body:

```json
{
  "fullName": "Example Member",
  "email": "member@example.com",
  "phone": "555-0100",
  "planId": "discount_monthly",
  "password": "Example unique passphrase"
}
```

Plan IDs currently in code:

- `discount_monthly` — proposed USD 20 per month.
- `daily_dish_monthly` — proposed USD 500 per month.

These prices are tentative and must be approved by the restaurant before public launch. The discount percentage, eligible menu items, Daily Dish eligibility, dine-in/takeout rules and exclusions also require owner approval.

## Member self-service

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/api/member-portal/access` | Public, rate-limited | Sign in using registered email and password |
| POST | `/api/member-portal/setup-password` | Public, rate-limited | Exchange a valid legacy PIN or administrator/staff-issued single-use setup code for a new password |
| POST | `/api/member-portal/password` | Member bearer token, current password and rate-limited | Change own password |
| GET | `/api/member-portal/me` | Member token | Retrieve member portal data and current signed QR token |
| POST | `/api/member-portal/cancel` | Member token | Request cancellation |
| POST | `/api/member-portal/recover-id/request` | Public, rate-limited | Request email verification code for membership ID recovery |
| POST | `/api/member-portal/recover-id/verify` | Public, rate-limited | Verify recovery code and return membership ID |
| POST | `/api/member-portal/recover-password/request` | Public, rate-limited | Request a password reset verification code by email |
| POST | `/api/member-portal/recover-password/reset` | Public, rate-limited | Redeem the verification code and set a new password |

### Email/password login and migration

Online registration requires a password (at least 15 characters and at most 72 UTF-8 bytes); no PIN is created. Staff registration uses the protected /register-staff route without a password field. Passwords are bcrypt-hashed and never returned or included in email. The member can sign in after registration even if email delivery is not configured; payment/activation rules remain unchanged.

Sign-in: send `{email, password}` to /api/member-portal/access. The former identifier field is accepted only if it contains an email address and the request supplies a password. PINs and phone numbers alone no longer grant access. Member JWTs now use a password-authentication claim, requiring a fresh sign-in for old sessions. QR passes are unchanged.

Existing members with an enrolled password can use it immediately. PIN-only legacy members use `{email, code, newPassword}` on /api/member-portal/setup-password. Existing four- or six-digit PINs work only for this migration if no password has been set. New staff/admin-issued six-digit setup codes expire after 30 minutes. The successful exchange atomically removes the setup credential; it cannot be reused and never generates a member session. Members sign in using their new password. Existing member records, membership references, plan and payment history are preserved.

Password change: `POST /api/member-portal/password` with a valid member bearer token and `{password, newPassword}`. The response includes a replacement member session token; previous sessions and outstanding recovery challenges are invalidated.

Administrator-assisted recovery: `POST /api/members/:memberId/access-code` is administrator-only. Verify the member's identity before issuing a temporary setup code. This operation revokes previous credentials/sessions and returns `setupCode` (visible once, 30-minute expiry). Share it securely with only the verified member, never their chosen password. The member uses Set up / reset with a code on the portal. Staff cannot change a member's login email or reset existing credentials; administrators must verify identity before changing it. An email change invalidates sessions, outstanding verification challenges and any earlier setup code.

### Forgotten password by email

Request: `POST /api/member-portal/recover-password/request` with `{email}`. The generic public success response does not disclose whether an account exists. Sending requires a valid Brevo API key and authenticated sender; if missing, the endpoint returns HTTP 503 with administrator-assisted recovery instructions.

Reset: `POST /api/member-portal/recover-password/reset` with `{email, code, newPassword}`. The six-digit verification code expires in ten minutes, is single-use and permits at most five guesses. The shared account/IP sign-in throttles and separate recovery throttles protect the flows; per-account recovery resend limits are stored in MongoDB. Successful reset revokes previous password, old PIN/setup code, sessions and other outstanding recovery challenges. The new recovery collection has a TTL index on purgeAt. Old /recover-pin endpoints return HTTP 410; deploy matching frontend and backend together.

## Admin and Staff operations

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/members` | Admin, Staff | Search and paginate members |
| GET | `/api/members/summary` | Admin | Membership status summary |
| GET | `/api/members/verify/:email` | Admin, Staff | Verify membership by email |
| POST | `/api/members/verify-qr` | Admin, Staff | Verify signed QR and current database membership status |
| GET | `/api/members/:memberId` | Admin, Staff | View member details and permitted payment history |
| POST | `/api/members/:memberId/payments` | Admin, Staff (method-limited) | Record a payment |
| POST | `/api/members/:memberId/payments/:paymentId/confirm` | Admin | Confirm receipt of funds |
| POST | `/api/members/:memberId/activate` | Admin | Activate using a confirmed payment |
| POST | `/api/members/:memberId/renew` | Admin | Renew using a confirmed payment |
| POST | `/api/members/:memberId/cancel` | Admin | Schedule cancellation |

Payment recording body example:

```json
{ "method": "cash" }
```

The backend supports cash and in-person card records; Admin may also record a payment as online manually. These are payment records only. They do not initiate or verify a card transaction with a payment gateway.

Staff cannot confirm payments, activate memberships, renew memberships or cancel memberships. The backend enforces permissions; frontend controls are not the security boundary.

## Authentication and staff management

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/api/auth/login` | Public, rate-limited | Admin/Staff login |
| GET | `/api/auth/me` | Admin, Staff | Current authenticated user |
| POST | `/api/auth/staff` | Admin | Create a Staff account |
| GET | `/api/auth/staff` | Admin | List Staff accounts |
| PATCH | `/api/auth/staff/:staffId/status` | Admin | Enable or disable a Staff account |

## Payment and subscription behavior

- New registrations start in `pending_payment` and are not active.
- A payment is recorded as pending confirmation.
- Only an Admin can confirm that funds were actually received.
- Only an Admin can apply a confirmed, unused payment to activation or renewal. Activation requires a payment marked `initial`; renewal requires one marked `renewal`. The backend checks this purpose both before processing and in the atomic database update, preventing a payment intended for one operation from being reused for the other.
- Billing periods use calendar months.
- Membership status is checked against the live database during staff verification. QR and email verification share one lifecycle rule: an active membership must have a future paid-through date; a scheduled cancellation remains valid only until its cancellation effective date. Deactivated, suspended, expired, cancelled and pending records do not pass verification.
- Expiry synchronisation only updates records whose top-level status still matches the expected active or cancellation-scheduled state, so it does not overwrite an administrative deactivation/suspension status. Member and Admin cancellation requests are rejected if the paid period has already ended, and their database writes re-check the paid-through date to prevent stale-session races.
- Newly issued QR tokens are designed for saved/printed membership cards; staff verification still checks live membership status. Rotating `JWT_SECRET` invalidates existing signed tokens.

## Not included

- Integrated online card checkout.
- Automatic recurring card charges.
- Automated refunds or payment-provider reconciliation.
- Toast/POS automatic discount application.
- Final benefit or pricing policy decisions; these require written owner approval.

## Member dashboard links, weekly entertainment and communications

The fixed restaurant, Toast ordering and social links are frontend links in `src/components/MemberCommunity.jsx`. They do not process orders or payments in this application.

Authenticated member endpoints (same member bearer token and credential reset behavior as `/api/member-portal/me`):

- `GET /api/member-portal/community/music` — current New York calendar date through the following six dates, sorted by date and time. Returns `events`, `from`, `through`.
- `GET /api/member-portal/community/messages?page=1` — only the signed-in member's messages and replies, newest first (20 per page, `hasMore`).
- `POST /api/member-portal/community/messages` — body `{subject, message}`, maximum 120 and 2,000 characters respectively; 5 requests per member per 15 minutes per API instance. The backend takes identity from the authenticated member, never the request body.

Administrator-only endpoints (existing dashboard bearer token; staff and members cannot access these):

- `GET /api/admin-community/music?page=1` — upcoming performances, 20 per page.
- `POST /api/admin-community/music` and `PATCH /api/admin-community/music/:id` — body `{title, date, time, description}`; date is YYYY-MM-DD, time HH:mm (New York local time); upcoming dates up to 366 days; title 120 and optional description 500 characters.
- `DELETE /api/admin-community/music/:id` — removes a scheduled performance.
- `GET /api/admin-community/messages?page=1&status=pending` — awaiting reply by default. Set `status=all` to see replied messages as well.
- `POST /api/admin-community/messages/:id/reply` — body `{text}` (1–2,000 characters); only one management reply per enquiry, with duplicate replies rejected atomically.

MongoDB collections `membership_music_events` and `membership_messages` are initialized/indexed on backend startup. No new environment variables are required. Messages and responses are stored in the dashboard; there is no automatic email/SMS notification or instant chat. Members can send a new enquiry for a follow-up, and both parties can refresh their lists. Avoid requesting sensitive information in messages.
