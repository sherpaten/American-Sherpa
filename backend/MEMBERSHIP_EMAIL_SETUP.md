# RipTides membership email — client configuration and handover

The membership backend uses the Brevo transactional email API. It does **not** need the password for the recipient mailbox. The receiving team should configure a Brevo account/API key controlled by RipTides, or receive access to an existing RipTides-owned Brevo account through Brevo's own user-management process.

## What is included

The backend email integration supports:
- New-member registration confirmation.
- New-registration notification to the configured management inbox.
- Membership ID recovery verification code.
- Forgotten member password verification code (single use, ten-minute expiry).
- Member cancellation confirmation and management notification.

Email delivery is not considered production-ready until the Brevo key, sender identity and DNS authentication are configured and the test messages below are received.

## Backend environment variables

Configure these in the backend hosting provider's secret/environment settings (Render for the current deployment). Do not put secrets in GitHub, frontend variables, source code, screenshots or ordinary email/WhatsApp messages.

| Variable | Required | Purpose / example |
|---|---|---|
| `BREVO_API_KEY` | Yes | Private transactional API key created in the RipTides-controlled Brevo account |
| `MEMBERSHIP_EMAIL_FROM` | Yes | Approved sender, e.g. `RipTides Membership <approved-sender@example.com>` after Brevo authenticates the sending domain and approves the sender |
| `MEMBERSHIP_CONTACT_EMAIL` | Recommended | Client-approved management inbox; set explicitly |
| `MEMBERSHIP_PORTAL_URL` | Yes for correct links | Final public member-portal URL after integration |
| `FRONTEND_URL` | Yes | Exact allowed frontend origin |
| `CORS_ORIGINS` | Optional | Additional comma-separated allowed origins, if required |

The actual API key value must be created and supplied by the RipTides account owner. Never copy the current operator's private key into this guide or the repository. If the current Brevo account is Creto-controlled rather than RipTides-controlled, create a separate RipTides account/key or agree an explicit account-access transfer; do not assume the account itself is being transferred.

## Brevo sender-domain authentication

No sending domain or sender address is provisioned by this handover. The receiving developers choose a client-controlled sending domain and approved sender identity. The examples above are placeholders, not DNS instructions.

The receiving team must sign in to the RipTides-controlled Brevo account, add/authenticate the sending domain, and copy the exact DNS records Brevo provides. Publish those records at the authoritative DNS provider only after the domain/DNS owner approves the change. Do not replace or delete existing website, MX, SPF, DKIM, DMARC or business-email records. Coordinate SPF changes carefully: a domain should have one valid SPF policy, with all authorized senders combined according to the DNS provider's instructions.

Brevo must show the domain as authenticated and the sender address as approved before the backend is configured to send from it. DNS propagation and Brevo verification may take time. Do not claim the mail integration is live based only on the presence of an API key.

## Test procedure

After configuring the backend environment and deploying:
1. Confirm the backend health endpoint responds over HTTPS.
2. Register a controlled test member using an email address the team can access.
3. Confirm the member receives the registration email, including the correct portal URL and membership reference.
4. Confirm the configured management inbox receives the new-registration notification.
5. Confirm the management notification does not disclose passwords or setup codes.
6. Request membership ID recovery and verify the one-time code arrives and can be used once.
7. Test Forgot password with the controlled account, redeem the verification code once, choose a new password and verify the old password/session no longer works. Until this succeeds, use administrator-assisted one-time setup codes; normal password sign-in does not require email delivery.
8. Submit a controlled cancellation request on a test account and verify the expected member/management notifications.
9. Check backend logs for delivery errors and remove test data according to the agreed retention policy.

The registration endpoint can successfully create a member even if a notification email fails. Check its `emailNotifications` result and server logs; do not treat registration success alone as proof of email delivery.

## Handover of access

Preferred method:
1. RipTides creates/owns the Brevo account and adds the appropriate staff/developer users.
2. A RipTides administrator creates a dedicated transactional API key.
3. The key is entered directly into the production backend's secret manager by an authorized operator.
4. Creto's temporary access is removed when the handover/support period ends, if applicable.

If an existing Brevo account must be transferred, use Brevo's official account/user access process. Do not send passwords or API keys in this repository. Rotate/revoke any temporary keys after the receiving team confirms delivery.

## Responsibility boundary

Creto supplies the email integration code, configuration template and test procedure. The receiving team owns DNS authentication, sender approval, API credentials, mailbox routing and final delivery testing. No DNS change or third-party account transfer is implied. Until configured, registration and manual membership administration remain available, but email notifications and ID recovery are not guaranteed to work. Do not disable or delete existing business email records or revoke preview credentials before an approved cutover.

## Current status

The source integration exists, but sender-domain authentication, final sender approval, production portal URL and controlled end-to-end delivery tests must be confirmed by the receiving team. The DNS setup is intentionally a handover task; this code/documentation change does not alter DNS.
