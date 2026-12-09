# RipTides membership — developer integration packet

Prepared by Creto Studio | 7 December 2026

## 1. Delivery and scope

The deliverable is the membership module, not a replacement restaurant website. Use the source repository and this packet to integrate it into the existing RipTides website. The standalone preview and backend are temporary demonstration infrastructure, not production hosting promised to the client.

- Source: https://github.com/sherpaten/American-Sherpa
- Demonstration: https://american-sherpa.vercel.app/membership
- Member portal demonstration: https://american-sherpa.vercel.app/membership-portal
- Staff workspace demonstration: https://american-sherpa.vercel.app/admin
- API demonstration: https://american-sherpa.onrender.com
- Existing restaurant website: https://riptidescocktailsandgrills.com

Use an agreed, tested main-branch commit as the release baseline; record its SHA in the acceptance report. Obtain the source through GitHub or an approved archive of that commit. The repository contains the broader prototype as well as the membership module. Do not replace the existing site's homepage, ordering, menu, contact, or reservation features with prototype pages. Never distribute production environment files or database dumps with the source archive.

## 2. Files and integration points

Start in `membership-package/README.md`. From the full repository, run `node membership-package/export.mjs` to generate a standalone membership source snapshot with its own frontend router, backend, lockfiles, tests and guides. The frontend entry point is `src/membership/routes.jsx`; the backend mount is `backend/src/membership/index.js`. The original website uses both. Generated exports do not include the exporter itself; use the full repository to regenerate a later version.

| Component | Location |
|---|---|
| Registration page | `src/pages/Membership.jsx`, `src/components/MembershipSignup.jsx` |
| Member portal and QR card | `src/pages/MembershipPortal.jsx` |
| Admin and staff workspace | `src/pages/Admin.jsx`, `src/styles/admin.css` |
| React routing | `src/App.jsx` |
| Express server | `backend/server.js` |
| API routes | `backend/src/routes/members.js`, `memberPortal.js`, `auth.js` |
| Database connection and indexes | `backend/src/config/database.js` |
| Plan configuration | `backend/src/config/membershipPlans.js` |
| Email and reminder services | `backend/src/services/membershipEmail.js`, `membershipReminders.js` |
| First-admin bootstrap | `backend/scripts/createAdmin.js` |
| Automated tests | `backend/test/`, `backend/tests/` |
| CI | `.github/workflows/membership-portal-checks.yml`, `codeql.yml` |

Read these accompanying documents:
- [Detailed developer handover guide](RIPTIDES_MEMBERSHIP_HANDOVER.md)
- [Membership API reference](../backend/MEMBERSHIP_API.md)
- [Admin workspace guide](admin-dashboard.md)
- [Client-owned email configuration](../backend/MEMBERSHIP_EMAIL_SETUP.md)
- [Frontend environment template](../.env.example)
- [Backend environment template](../backend/.env.example)

## 3. Installation and staging

Use Node.js 22 (the CI baseline), npm, and an isolated MongoDB instance. Install from committed lockfiles, not an uncontrolled dependency upgrade.

1. Clone the source and check out the agreed release commit.
2. Copy the frontend and backend environment templates to local untracked `.env` files. Replace every placeholder.
3. Configure a disposable MongoDB instance and a new staging JWT secret. The current database module uses database name `riptides_membership`; never run staging/bootstrap against the live cluster.
4. From the repository root run `npm ci` and `npm run build`.
5. From `backend/` run `npm ci` and `npm test`.
6. Start the backend from `backend/` with `npm start`. For local development run `npm run dev` from the frontend root; local API default is port 5000 and frontend port 5173.
7. Create the first administrator only on a fresh database following the admin guide. For an existing database, retain users and use existing authorized admin access.

To run the real MongoDB test suites locally, use an isolated MongoDB 8.0 instance bound to `127.0.0.1:27017`, then set `RUN_MONGO_INTEGRATION=1` and run `npm test` from `backend/`. CI provisions a disposable MongoDB service. The integration tests use random temporary database names and mocked email delivery; they do not use `MONGODB_URI` or production secrets.

## 4. Production configuration — receiving developers

| Setting | Required purpose |
|---|---|
| `VITE_API_BASE_URL` | Public HTTPS API origin at build time; no trailing slash |
| `MONGODB_URI` | Client-controlled MongoDB connection, stored server-side |
| `JWT_SECRET` | Private random signing secret, minimum 32 bytes; preserve existing secret only during an authorized migration |
| `FRONTEND_URL` | Exact final frontend origin |
| `CORS_ORIGINS` | Exact additional trusted origins, comma-separated |
| `MEMBERSHIP_PORTAL_URL` | Final public portal URL |
| `BREVO_API_KEY` | Client-controlled transactional email API key |
| `MEMBERSHIP_EMAIL_FROM` | Client-approved authenticated sender |
| `MEMBERSHIP_CONTACT_EMAIL` | Approved management inbox |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Existing reservation assistant configuration, if using that backend feature |
| `PORT` | Backend hosting runtime port |

The receiving team controls DNS, TLS, reverse proxy rules, domain routing, email domain authentication and production service ownership. The backend currently includes the demonstration and restaurant origin defaults; restrict CORS to the exact final origins when integrating. Also explicitly set the portal URL and management inbox rather than depending on preview/contact fallbacks. Do not reuse preview credentials without authorization. Review trust-proxy settings and the database module's explicit DNS resolver configuration for the chosen hosting environment.

Expose the agreed membership routes /membership and /membership-portal, plus access-controlled /admin. Ensure direct navigation and refresh return the correct SPA route, while API paths are forwarded to the backend rather than the frontend index. Configure HTTPS and camera permissions for physical QR scanning. QR generation and scanning currently use external CDN scripts; allow the required pinned library URLs in the site's CSP or bundle them locally after testing. Preserve existing site features and reservation AI.

Use /api/health/ready for database-aware health checks and /api/health/live for process liveness. Configure uptime monitoring and evaluate the production hosting plan; scheduled reminder/retry jobs need reliable runtime availability.

## 5. Automated verification evidence

The following checks passed before merging:
- [PR 45: real MongoDB atomic sign-in concurrency](https://github.com/sherpaten/American-Sherpa/pull/45) — [build and backend test run](https://github.com/sherpaten/American-Sherpa/actions/runs/47748508416), [CodeQL](https://github.com/sherpaten/American-Sherpa/actions/runs/47748508482).
- [PR 46: infrastructure responsibility and environment placeholders](https://github.com/sherpaten/American-Sherpa/pull/46) — [CI](https://github.com/sherpaten/American-Sherpa/actions/runs/47748837011).
- [PR 47: full membership API acceptance](https://github.com/sherpaten/American-Sherpa/pull/47) — [CI](https://github.com/sherpaten/American-Sherpa/actions/runs/47749311586), [CodeQL](https://github.com/sherpaten/American-Sherpa/actions/runs/47749311500).

PR 47 exercises actual Express HTTP endpoints and a real isolated MongoDB database. It covers registration, duplicate email, sign-in, payment recording, confirmation, activation, renewal, repeated payment prevention, cancellation/reversal, single-use recovery, reset, deactivation, staff permissions, token separation, invalid QR and live membership eligibility. Email is mocked, and frontend build success is not a browser usability test. Static security scanning is not a guarantee that all vulnerabilities have been eliminated.

[PR 48](https://github.com/sherpaten/American-Sherpa/pull/48) added concurrent renewal/cancellation protection and an expanded acceptance test. Both [build and backend tests](https://github.com/sherpaten/American-Sherpa/actions/runs/47749537801) and [CodeQL](https://github.com/sherpaten/American-Sherpa/actions/runs/47749537760) passed before merge. The tested product baseline is main commit `3159e79a6b7eb8575f0012c09903672d7ddb4494`; the documentation-only packet may be delivered with a later verified main commit.

## 6. Client acceptance checklist

Perform these tests on the final integrated HTTPS domain using controlled test accounts and no real card charges:

- [ ] Existing website, ordering and reservation features unchanged.
- [ ] Membership page and portal load on desktop/mobile; direct routes and refresh work.
- [ ] Registration creates a pending member; duplicate email rejected.
- [ ] Member can sign in and download a QR card.
- [ ] Staff login and camera scanning work; active pass accepted; invalid, pending, expired, cancelled and deactivated passes denied benefits.
- [ ] Staff records cash/card received in person; admin confirms and activates; renewal extends the correct paid-through date.
- [ ] Repeated confirmation/application is rejected; concurrent renewals do not lose a paid period.
- [ ] Staff cannot confirm, activate, renew, reset credentials or manage staff accounts.
- [ ] Cancel/reverse/reset/deactivate behavior matches approved policies; history remains available.
- [ ] Live member and management registration emails received; recovery code received, consumed once; cancellation/reminder notifications verified.
- [ ] Final DNS, TLS, CORS, authentication and monitoring verified.
- [ ] Backup and restore rehearsed; rollback owner and recovery plan recorded.

A signed QR is designed as a reusable membership pass, not a single-use redemption or identity proof. Staff must verify live eligibility; preventing sharing or counting daily dish redemptions would require a separate policy and implementation.

## 7. Release/cutover boundaries

The draft phone normalization migration (PR 32) is not included in the approved baseline. It must be reconciled, dry-run and reviewed against an authorized backup before any production change. Do not run it casually. The receiving team must review production DB provider, backup/restore, service ownership, branch protection, pending dependency updates and security alerts. Older draft/obsolete branches are not part of the release. Never merge them merely because they are open.

Do not remove current test hosting, credentials, live DNS or business email records before the client validates the replacement and agrees cutover. Source transfer alone does not transfer third-party accounts, credentials or production data. If an existing membership database is to be transferred, authorize the data scope and use a secure backup/restore procedure; preserve signing secret compatibility or plan reissue of QR passes and sessions.

## 8. Commercial scope and sign-off

Agreed membership project amount: USD 600, payable under the client's stated condition of successful operation and implementation. The final production setup and integration are the receiving team's responsibility under the proposed handover scope; obtain their written acknowledgement. This packet does not assert that production acceptance has already occurred.

Included: membership source, manual payment workflow, staff/admin tools, member portal, QR functionality, email integration code, tests and technical documentation.

Excluded unless separately agreed: replacement website, production hosting and DNS administration, sender-domain authentication and email-account provisioning, live data migration, ongoing hosting/support, card gateway/recurring billing, automated refunds, POS integration and daily-benefit redemption tracking. Proposed membership prices and benefits, cancellation notice and refund rules require written client approval.

Record the release commit, integration environment, acceptance-test results, owner approval and defects (if any). Upon successful implementation and acceptance, request settlement of USD 600 according to the agreement.
