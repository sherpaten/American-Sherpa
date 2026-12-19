# RipTides Membership API

All membership routes are mounted under `/api/members`. Admin and Staff routes require:

`Authorization: Bearer <access-token>`

Member-portal routes are mounted under `/api/member-portal` and require a member access token where indicated.

## Public plans and registration

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/members/plans` | Public | Return the configured membership plans |
| POST | `/api/members/register` | Public, rate-limited (20 attempts per IP per 15 minutes) | Register a member in pending-payment state |

Registration body:

```json
{
  "fullName": "Example Member",
  "email": "member@example.com",
  "phone": "555-0100",
  "planId": "discount_monthly"
}
```

Plan IDs currently in code:

- `discount_monthly` — proposed USD 20 per month.
- `daily_dish_monthly` — proposed USD 500 per month.

These prices are tentative and must be approved by the restaurant before public launch. The discount percentage, eligible menu items, Daily Dish eligibility, dine-in/takeout rules and exclusions also require owner approval.

## Member self-service

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/api/member-portal/access` | Public, rate-limited | Member sign-in using email or phone with either a PIN or enrolled password |
| POST | `/api/member-portal/password` | Member bearer token, current PIN/password and rate-limited | Set/change optional backup password |
| GET | `/api/member-portal/me` | Member token | Retrieve member portal data and current signed QR token |
| POST | `/api/member-portal/cancel` | Member token | Request cancellation |
| POST | `/api/member-portal/recover-id/request` | Public, rate-limited | Request email verification code for membership ID recovery |
| POST | `/api/member-portal/recover-id/verify` | Public, rate-limited | Verify recovery code and return membership ID |
| POST | `/api/member-portal/recover-pin/request` | Public, rate-limited | Send an email PIN reset verification code |
| POST | `/api/member-portal/recover-pin/reset` | Public, rate-limited | Redeem the verification code and set a new six-digit PIN |

New registrations and administrator-issued resets use randomly generated six-digit numeric access codes. Existing four-digit codes remain valid until the member's code is reset; the sign-in endpoint accepts either four or six digits during this migration. Codes are stored as bcrypt hashes, and raw codes are only returned at issuance. The member portal applies IP-based rate limits; review deployment proxy/IP configuration and consider stronger verification before a high-volume public launch.

### Member password alternative

Registration accepts an optional `password` field. Older clients may omit it. New or existing members can also set/change their password in the authenticated member portal. Passwords must be at least 15 characters and at most 72 UTF-8 bytes; password whitespace is preserved and passwords are hashed separately from PINs with bcrypt. No password or password hash is returned by any API or included in email.

Sign-in: send either `{identifier, accessCode}` or `{identifier, password}` to `POST /api/member-portal/access`, never both. Both methods share the existing IP and persistent account/alias throttles. The response includes `member.hasPassword` (boolean), never the hash.

Setup/change: `POST /api/member-portal/password` with a valid member bearer token and either `{accessCode, newPassword}` or `{password, newPassword}` to reverify the current credential. On success, the response includes a replacement member session token; other sessions and any outstanding PIN reset challenge are invalidated. Both the new password and the current PIN can be used. Email-verified PIN recovery changes the PIN but preserves an already enrolled password. Administrator-issued PIN resets revoke both the old PIN and password, so a member can recover exclusive control of the account and enroll a fresh password. Members without an existing password who lose their PIN must use verified email PIN recovery or an authorized administrator reset; they cannot enroll a password using only their email/phone number.

### Forgotten member PIN
Request: `POST /api/member-portal/recover-pin/request` with `{email}`. The public success response does not confirm whether an account exists. Email sending is asynchronous and requires the existing Brevo API key and authenticated sender; if not configured, the request returns HTTP 503. The member may instead ask management for the existing authorized manual reset.

Reset: `POST /api/member-portal/recover-pin/reset` with `{email, code, newPin}`. The six-digit email code expires in ten minutes and is single-use, with at most five guesses per challenge. Per-account resend cooldown (one minute) and a three-request/15-minute window are enforced in MongoDB; separate IP rate limits also apply. The new six-digit PIN must not be an obvious sequence or repeated pattern. The previous PIN and sessions stop working. Existing payment, membership ID and plan data are unchanged. The recovery collection uses a TTL index on `purgeAt`.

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

Authenticated member endpoints (same member bearer token and access-code reset behavior as `/api/member-portal/me`):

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
