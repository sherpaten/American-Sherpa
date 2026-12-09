# RipTides Cocktails & Grill — Membership Application

This repository contains the RipTides membership frontend and the Express backend that also serves the existing reservation-AI endpoint.

## Membership package — start here

For receiving developers, open [membership-package/README.md](membership-package/README.md). Generate a separate source snapshot with `node membership-package/export.mjs` from a clean release checkout. The existing frontend and API use shared membership entry points; the export uses those same modules.

## Production architecture

- Frontend: React 19, Vite, React Router 7.
- Backend: Node.js, Express 5.
- Database: MongoDB.
- Transactional email: Brevo (requires RipTides-owned API credentials and authenticated sender domain).
- Current membership preview: https://american-sherpa.vercel.app
- Current backend: https://american-sherpa.onrender.com
- Existing public website / intended integration target: https://riptidescocktailsandgrills.com

The existing restaurant website remains the primary website. The membership preview is not a replacement for it. Read [the developer handover guide](docs/RIPTIDES_MEMBERSHIP_HANDOVER.md) before changing hosting, routing, DNS, database or production services.

## Local development

Prerequisites: Node.js LTS, npm, and a MongoDB database with appropriate access.

Frontend (repository root):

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

The frontend dev server normally runs at http://localhost:5173 and the backend at http://localhost:5000. Configure environment variables before testing flows that require MongoDB, authentication or email.

## Validation

```bash
npm run build
npm run lint
cd backend
npm test
```

## Key documentation

- [Developer integration packet and acceptance checklist](docs/RIPTIDES_INTEGRATION_PACKET.md)

- [Developer handover and integration guide](docs/RIPTIDES_MEMBERSHIP_HANDOVER.md)
- [Membership API reference](backend/MEMBERSHIP_API.md)
- [Brevo transactional email setup](backend/MEMBERSHIP_EMAIL_SETUP.md)
- [Admin dashboard guide](docs/admin-dashboard.md)

## Important scope limitations

- Membership payments can be recorded and confirmed by an administrator.
- There is no integrated online card checkout or automatic recurring card charging.
- Plan prices and membership benefits remain subject to written restaurant approval.
- Email delivery must be tested after RipTides configures its own Brevo key and authenticates the sender domain.
- POS integration, DNS/domain changes, and ongoing hosting/support are not implied by source-code delivery.

## Security

Never commit API keys, database credentials, JWT secrets, passwords, or production environment files. Use the hosting provider's secret environment-variable manager. Rotate credentials only as part of an approved coordinated handover; changing `JWT_SECRET` invalidates existing signed sessions and QR tokens.
