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
| POST | `/api/member-portal/access` | Public, rate-limited | Member sign-in using email or phone and four- or six-digit access code |
| GET | `/api/member-portal/me` | Member token | Retrieve member portal data and current signed QR token |
| POST | `/api/member-portal/cancel` | Member token | Request cancellation |
| POST | `/api/member-portal/recover-id/request` | Public, rate-limited | Request email verification code for membership ID recovery |
| POST | `/api/member-portal/recover-id/verify` | Public, rate-limited | Verify recovery code and return membership ID |

New registrations and administrator-issued resets use randomly generated six-digit numeric access codes. Existing four-digit codes remain valid until the member's code is reset; the sign-in endpoint accepts either four or six digits during this migration. Codes are stored as bcrypt hashes, and raw codes are only returned at issuance. The member portal applies IP-based rate limits; review deployment proxy/IP configuration and consider stronger verification before a high-volume public launch.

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
