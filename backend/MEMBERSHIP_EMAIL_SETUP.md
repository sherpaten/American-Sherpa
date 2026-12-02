# RipTides membership email setup

The backend sends transactional membership emails through Brevo. The mailbox
password for `riptides@americansherpatours.com` is not required.

## Render environment variables

Configure these on the American-Sherpa backend service in Render:

| Variable | Value |
|---|---|
| `BREVO_API_KEY` | The RipTides Brevo transactional email API key |
| `MEMBERSHIP_EMAIL_FROM` | `RipTides Membership <membership@mail.americansherpatours.com>` after the sender domain is authenticated and the sender is approved in Brevo |
| `MEMBERSHIP_CONTACT_EMAIL` | `riptides@americansherpatours.com` |
| `MEMBERSHIP_PORTAL_URL` | `https://american-sherpa.vercel.app/membership-portal` |

Do not add the API key to GitHub, frontend environment variables, or email/WhatsApp
messages. Store it only as a secret in the Render backend environment.

## Brevo sender authentication

The intended sending domain is `mail.americansherpatours.com`, with the sender
`membership@mail.americansherpatours.com`. The domain is not considered ready
until the DNS records supplied by Brevo have been published at the authoritative
DNS provider and Brevo reports the domain as authenticated. The sender address
must also be approved in Brevo.

The DNS records must be completed during the agreed final DNS/handover phase.
Do not change the existing website or business-email DNS records as part of this
code change.

## Registration notification behavior

After a member record is successfully saved, the backend independently attempts:

1. A confirmation email to the member. It includes the membership reference,
   selected plan, pending-payment status, portal link, and the member's 4-digit
   access code.
2. A new-registration notification to `riptides@americansherpatours.com`.
   It includes member contact details, plan, reference, and pending-payment
   status, but never includes the member's access code.

A temporary email delivery failure does not roll back a successful registration.
The API response includes per-recipient `emailNotifications` delivery booleans,
and failures are logged by the backend. Email delivery must not be described as
live until the Brevo key is configured, sender authentication is complete, and
both message types have been verified with a controlled test registration.
