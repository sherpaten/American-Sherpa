# RipTides Membership — Final Developer Handover Guide

Prepared for the RipTides Cocktails & Grill development team.

## 1. Scope and integration target

The requested target is the **existing live restaurant website**: https://riptidescocktailsandgrills.com

The standalone membership frontend at https://american-sherpa.vercel.app is a development/preview deployment, not a replacement public restaurant website. Do not replace the live site's pages, navigation, styling, hosting, DNS, ordering or reservation functions.

Current source repository: https://github.com/sherpaten/American-Sherpa

Current backend origin: https://american-sherpa.onrender.com

The repository includes a React 19 + Vite frontend and a Node.js/Express backend using MongoDB. The backend also serves the existing reservation-AI endpoint. Membership integration must preserve that endpoint and all existing restaurant services.

## 2. Included membership functionality

### Member-facing
- Membership plan display and registration.
- Member sign-in using registered email and a private password chosen at online registration. Existing PIN-only members can migrate using their original PIN once through Set up / reset with a code. Verified administrators can issue a 30-minute temporary setup code to restore access if email recovery is unavailable.
- Member portal with membership status and QR token.
- Downloadable membership card.
- Membership ID recovery using an email verification code.
- Member cancellation request.

### Staff and administration
- Admin/Staff login and role-based API authorization.
- Member search, details and payment history.
- Staff QR scanner and server-side live membership verification.
- Manual payment recording.
- Admin payment confirmation, membership activation and renewal.
- Activation requires an unused, confirmed `initial` payment; renewal requires an unused, confirmed `renewal` payment. The API validates purpose both before processing and in the atomic database update.
- Admin Staff account creation and enable/disable controls.

### Payment limitation
The application does **not** contain a payment gateway checkout or automatic recurring card charging. A manually recorded payment labelled online is only an administrative record; it does not charge a card or verify a transaction with a processor. Do not represent it to members as online checkout.

## 3. Existing API structure — preserve it

The backend mounts:
- `/api/members` — plans, registration, staff/admin member and payment operations.
- `/api/member-portal` — member access, portal, cancellation and ID recovery.
- `/api/auth` — admin/staff authentication and staff management.
- `/api/health` — health check.
- `/api/reservation-ai` — existing reservation assistant; **do not remove or replace it**.

If the restaurant website has a separate backend, integrate the membership routes/services/database carefully after inspecting the existing architecture. Do not overwrite the existing backend with a membership-only server.

See:
- [Membership API reference](../backend/MEMBERSHIP_API.md)
- [Admin dashboard guide](./admin-dashboard.md)

## 4. Suggested public routes

Recommended paths on the existing domain:
- `/membership` — membership information and registration.
- `/membership-portal` — member sign-in and portal.
- `/admin` — private staff/admin workspace; do not expose in public navigation.

The receiving developers must inspect the existing website framework, router and hosting provider before choosing an implementation:
1. Mount the React membership routes in the existing application; or
2. Deploy a separate frontend and configure supported reverse-proxy/rewrites; or
3. Use a dedicated subdomain only if the owner approves it.

Do not iframe the staff workspace by default. Do not point the main domain at the preview deployment or change DNS without explicit approval.

## 5. Configuration and environment variables

Use the committed templates as a starting point:
- Frontend: [`.env.example`](../.env.example)
- Backend: [`backend/.env.example`](../backend/.env.example)

### Backend
- `MONGODB_URI` — MongoDB connection string.
- `JWT_SECRET` — private signing secret; rotation invalidates existing signed sessions and QR tokens.
- `FRONTEND_URL` — exact allowed frontend origin.
- `CORS_ORIGINS` — optional comma-separated additional origins.
- `BREVO_API_KEY` — private Brevo transactional API key.
- `MEMBERSHIP_EMAIL_FROM` — approved sender identity.
- `MEMBERSHIP_CONTACT_EMAIL` — management notification inbox.
- `MEMBERSHIP_PORTAL_URL` — final public member portal URL.
- `PORT` — hosting platform port, or local default.

### Frontend
- `VITE_API_BASE_URL` — public HTTPS backend origin, without a trailing slash. Never use localhost in production.

Never commit secrets or put backend credentials in frontend variables. Store them in the hosting provider's secret manager.

## 6. Transactional email handover

Brevo email integration code is included. It supports:
- Member registration confirmation.
- Management notification for a new registration.
- Membership ID recovery verification.
- Member cancellation confirmation and management notification.

Email configuration is **part of this handover**, but live delivery must be configured and tested by the receiving team.

Follow [Membership email setup](../backend/MEMBERSHIP_EMAIL_SETUP.md). In brief:
1. RipTides should own the Brevo account, or explicitly grant the developers access through Brevo's user-management process.
2. Create a dedicated Brevo transactional API key under that account.
3. Configure `BREVO_API_KEY` only in the backend secret manager.
4. Authenticate a client-approved sending domain in Brevo using the exact DNS records Brevo supplies.
5. Approve a sender address owned by RipTides. No specific sending domain or sender is assumed.
6. Set `MEMBERSHIP_EMAIL_FROM`, `MEMBERSHIP_CONTACT_EMAIL` and the final `MEMBERSHIP_PORTAL_URL`.
7. Test member confirmation, management notification, ID recovery and cancellation emails.

The password for the management mailbox is not required for API sending. Do not place Brevo API keys or mailbox passwords in GitHub, this document, or ordinary email/chat. Do not change existing website, MX, SPF, DKIM or DMARC records without approval. DNS authentication is a separate coordinated task.

Email is not production-verified until Brevo reports the sender domain authenticated, the sender is approved, and controlled test messages are received. Registration may succeed even when email delivery fails; inspect the `emailNotifications` response fields and backend logs.

## 7. Admin bootstrap

The administrator bootstrap script has been changed to remove hard-coded personal names/emails. For a **brand-new database only**, configure `RIPTIDES_ADMIN_USERS` securely as a JSON array of approved profiles, then run `npm run create-admins` from the backend directory in an interactive terminal. The script prompts for each password privately and requires at least 12 characters.

Safety stop: it refuses to create any accounts if the `users` collection already contains records. Do not delete existing users to bypass this check. For an existing installation, use an authorized existing Admin account to create Staff accounts through the dashboard. Confirm initial Admin identities with the restaurant owner.

## 8. Membership policy decisions still required

Current code contains proposed plan prices of USD 20/month and USD 500/month. They are tentative and must be approved before launch. The owner must also confirm:
- Discount percentage and eligible items.
- Daily Dish included dishes and service frequency.
- Dine-in/takeout eligibility and exclusions.
- Refund and cancellation policy.
- Whether online checkout/recurring billing is required and which payment provider/merchant account will be used.

Do not invent or change these commercial terms during integration.

## 9. Hosting, database and ownership

The current preview/backend references are not automatically transferred by sharing source code. Before production cutover, agree who owns and pays for:
- Frontend hosting and domain routing.
- Backend hosting and uptime plan.
- MongoDB cluster, backups and retention.
- Brevo account and sending domain.
- Production environment secrets and access.

Do not transfer account passwords or expose private credentials. Use collaborator/team access and rotate any temporary credentials after acceptance. Confirm a backup and rollback plan before changing production services.

### Responsibility boundary: receiving development team

Creto's current Render and Vercel deployments remain temporary test infrastructure, not client production hosting or an obligation to host the final product. The existing restaurant domain and business email are outside the supplied source-code package. The receiving team is responsible for:

- Selecting and provisioning production hosting, database and transactional email accounts.
- DNS records, SSL/TLS certificates, domain/subdomain routing, reverse proxy or route rewrites, and email sender authentication.
- Explicitly setting all production environment variables, including final portal and API origins, contact inbox and sender.
- Reviewing and removing the preview origin and restaurant-domain defaults from the backend CORS allowlist as appropriate for their final deployment; no wildcard origins.
- Running final browser-to-backend and email acceptance tests and documenting the approved cutover.

Preview defaults in the source remain solely for the existing test deployment; do not rely on them for client production. No live DNS records, existing email routing, deployed credentials, or customer data are changed by this handover update. Do not cancel or disconnect test hosting until the replacement has passed acceptance and the parties have agreed the cutover. Hosting/DNS/email administration access was not supplied to Creto; final DNS and live email setup are excluded from Creto's deployment scope unless separately agreed in writing.

## 10. Security and operational notes

- Public registration is rate-limited to 20 attempts per IP per 15 minutes. Member access and recovery endpoints also have rate limits.
- The Express app trusts one hosting reverse-proxy hop so rate limiting can use the client IP forwarded by the Render proxy. If the receiving team moves hosting or adds/removes proxies, review this setting carefully; an incorrect trust-proxy value can weaken IP-based limits.
- Sign-in requires email and password; legacy PINs are accepted only once on the setup screen for accounts without an existing password. Admin-issued setup codes expire in 30 minutes and revoke old credentials. Previously issued member sessions require fresh password sign-in; QR passes are unaffected. Deploy the matching frontend and backend together.
- Admin/Staff login has rate limiting and role enforcement on the backend.
- QR verification checks the live database status; a valid signature alone does not grant benefits.
- Rotating `JWT_SECRET` invalidates existing staff/member sessions and issued QR signatures.
- The current Render backend plan should be reviewed for production uptime/cold-start expectations.
- Review proxy/IP configuration for rate limits when deploying behind a reverse proxy.
- The QR card generator currently depends on an external CDN library; consider bundling it locally for resilience.
- Automated tests do not constitute full end-to-end production acceptance. Repeat all workflows on the final integrated domain.

## 11. Integration acceptance checklist

- [ ] Existing homepage, menu, ordering, contact and reservation-AI behavior remain intact.
- [ ] Approved membership routes work on the final domain.
- [ ] Registration creates a pending member record.
- [ ] Member can sign in with email and password; verify registration, one-time legacy setup, password change, previous-session revocation, administrator recovery and verified email reset.
- [ ] Downloaded membership card displays correct details and QR.
- [ ] Staff can scan a real active member QR.
- [ ] Invalid, inactive, expired and cancelled memberships are rejected.
- [ ] Backend role permissions are enforced.
- [ ] Payment recording, Admin confirmation, activation and renewal work.
- [ ] Brevo sender domain is authenticated and sender approved.
- [ ] Member and management emails are received in controlled tests.
- [ ] Recovery and cancellation emails are tested.
- [ ] HTTPS, CORS, route rewrites and mobile layouts work on final domain.
- [ ] Database backup and rollback plan are confirmed.
- [ ] Production service ownership and access are agreed.

A real camera QR scan with an active member was previously confirmed working on the current deployment. The receiving team should repeat the test after final integration.

## 12. Licence and commercial handover

The repository currently contains an MIT licence. That licence grants broad permission to use, modify, distribute and sublicense the licensed code, subject to its terms. Therefore, do not promise exclusive ownership or exclusivity for this existing repository merely by transferring a copy.

The $600 commercial offer should be documented separately, including:
- What source code and documentation are included.
- Whether the client receives a licence or an assignment of rights.
- Whether implementation support is included and for how long.
- Which party performs the integration into the existing website.
- Objective acceptance tests and a deadline for reporting defects.
- Whether online card checkout/recurring billing is excluded or separately priced.
- When the $600 becomes payable.

Any change to the existing licence or an exclusive rights arrangement needs an explicit written agreement and appropriate legal review. Do not remove or replace the existing licence without authorization.

## 13. Source references

- Repository: https://github.com/sherpaten/American-Sherpa
- Current membership preview: https://american-sherpa.vercel.app
- Current backend: https://american-sherpa.onrender.com
- Backend health: https://american-sherpa.onrender.com/api/health
- API reference: [`backend/MEMBERSHIP_API.md`](../backend/MEMBERSHIP_API.md)
- Email setup: [`backend/MEMBERSHIP_EMAIL_SETUP.md`](../backend/MEMBERSHIP_EMAIL_SETUP.md)
- Admin guide: [`docs/admin-dashboard.md`](./admin-dashboard.md)

**Handover status:** Source and documentation are being prepared for developer integration. Email code is included, but sender authentication and controlled delivery tests remain deployment tasks. Online checkout, recurring billing, final pricing/benefit decisions, POS automation and DNS changes are not included unless separately agreed.


## Membership email delivery tracking

Membership emails are written to the MongoDB `membership_email_outbox` before delivery. The message body is encrypted using a key derived from `JWT_SECRET`; recipient, subject, status, attempt count, provider message ID, timestamps, and the latest failure reason are retained for up to 90 days. Keep `JWT_SECRET` stable: rotating it makes previously queued encrypted email bodies unreadable, so drain or deliberately discard the outbox before rotating that secret.

Transient delivery failures are retried automatically up to three total attempts (first retry after five minutes, second after thirty minutes). Permanent provider 4xx failures are not retried, except HTTP 429. Recovery-code emails and payment reminders opt out of the generic retry worker because their owning workflows control validity and retries. Admin and Staff can review delivery status at `GET /api/members/email-deliveries`; the endpoint never returns encrypted message content.

Admin can manually requeue a failed delivery with `POST /api/members/email-deliveries/:deliveryId/retry`. Manual retry is Admin-only and resets the three-attempt delivery budget; the endpoint does not expose or accept message content.


## Backend health endpoints

- `GET /api/health/live` is a process liveness check and does not depend on MongoDB.
- `GET /api/health/ready` and the backward-compatible `GET /api/health` are readiness checks. They ping MongoDB and return HTTP 503 when the database is unavailable. Responses do not expose database connection details.

Configure the Render service health-check path to `/api/health/ready` after this change is deployed.


## Graceful backend shutdown

On `SIGTERM` or `SIGINT`, the backend stops accepting new HTTP connections, stops both background schedulers, waits for in-flight scheduler work and requests for up to 10 seconds, closes remaining HTTP connections if the deadline expires, and then closes MongoDB. A forced timeout exits non-zero so the hosting platform can record the incomplete drain.


## Repository security automation

The repository now configures weekly Dependabot updates for the root npm app, backend npm app, and GitHub Actions, plus CodeQL analysis for JavaScript/TypeScript on pull requests, main-branch pushes, and a weekly schedule. Repository-level Dependabot vulnerability alerts and automated security updates still need to be enabled in GitHub Settings → Code security and analysis if they are not already active. Main-branch protection also remains a separate repository setting and must require the `backend` and `frontend` status checks before merging.


### Email retry safety correction

Recovery codes, staff-created setup-code emails and reminders are single-attempt outbox messages; recovery/reminder workflows own any fresh resend. Initial delivery is distinct from retry eligibility. Sent message bodies are removed; single-attempt failures also discard the encrypted body. Only explicitly retry-enabled, unexpired records with retained content are eligible for manual retry. Legacy outbox records without the new allowRetry flag are not automatically or manually replayed; review them through the delivery-history endpoint and issue a fresh message where appropriate. Provider acceptance is not inbox delivery, and provider-accepted sends with an uncertain database write may still require reconciliation.
