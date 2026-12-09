# RipTides membership package — start here

This folder is the single handover entry point. The live website uses the same membership modules; no duplicate working source is maintained.

## Get the membership-only source

Clone this repository, check out the approved release commit, then run from the repository root:

```bash
node membership-package/export.mjs
```

The script writes `membership-package/export/`, a standalone membership frontend, backend, lockfiles, tests and documentation, directly from committed Git blobs. It excludes unrelated restaurant pages, working-tree secrets and customer data. It refuses to overwrite an existing export. The exported folder is ignored by Git to avoid maintaining two copies. The CI frontend job also publishes a tested ZIP artifact.

## Connected source entry points

| Layer | Entry point |
|---|---|
| Frontend route definitions | [src/membership/routes.jsx](../src/membership/routes.jsx) |
| Registration | [Membership.jsx](../src/pages/Membership.jsx), [MembershipSignup.jsx](../src/components/MembershipSignup.jsx) |
| Member portal / QR card | [MembershipPortal.jsx](../src/pages/MembershipPortal.jsx) |
| Admin / staff | [Admin.jsx](../src/pages/Admin.jsx), [admin.css](../src/styles/admin.css) |
| Backend API mount | [backend/src/membership/index.js](../backend/src/membership/index.js) |
| Server lifecycle | [backend/server.js](../backend/server.js) |
| API contracts | [backend/MEMBERSHIP_API.md](../backend/MEMBERSHIP_API.md) |
| Database / environment | [database.js](../backend/src/config/database.js), [backend/.env.example](../backend/.env.example) |
| Integration test | [membershipApi.integration.test.js](../backend/test/membershipApi.integration.test.js) |

Existing App.jsx consumes the shared route array; server.js calls mountMembershipRoutes. The standalone export uses the same entry points. The package retains the shared reservation-AI service for backend compatibility, not a replacement public restaurant website.

## Installation, acceptance and responsibility

- [Full integration packet](../docs/RIPTIDES_INTEGRATION_PACKET.md)
- [Technical handover guide](../docs/RIPTIDES_MEMBERSHIP_HANDOVER.md)
- [Admin setup](../docs/admin-dashboard.md)
- [Email setup](../backend/MEMBERSHIP_EMAIL_SETUP.md)
- [Frontend configuration](../.env.example)

Production hosting, DNS, TLS, email authentication, data transfer and final live acceptance are receiving-team tasks. The draft phone migration is excluded; no production data, credentials or account transfers are included. The source remains licensed under the repository LICENSE.
