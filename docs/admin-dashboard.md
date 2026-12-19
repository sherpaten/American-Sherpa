# RipTides Admin Dashboard

The private membership workspace is available at `/admin`. It must remain access-controlled and should not be linked from public navigation.

## Local development

1. Check out the approved handover branch or the final integration branch.
2. In the repository root:

   ```bash
   npm install
   npm run dev
   ```

3. In a second terminal:

   ```bash
   cd backend
   npm install
   npm run dev
   ```

4. Open the Vite URL (normally `http://localhost:5173`) and visit `/admin`.
5. Sign in with an existing active Admin or Staff account.

The frontend defaults to `http://localhost:5000` for the API during local development.

## Production configuration

Frontend:
- `VITE_API_BASE_URL`: public HTTPS backend base URL, without a trailing slash.

Backend:
- `MONGODB_URI`: MongoDB connection string.
- `JWT_SECRET`: private signing secret; do not rotate casually because it invalidates existing signed sessions and QR tokens.
- `FRONTEND_URL`: exact deployed frontend origin.
- `CORS_ORIGINS`: optional comma-separated additional origins.
- Brevo variables are documented in [Membership email setup](../backend/MEMBERSHIP_EMAIL_SETUP.md).

Never put backend secrets in Vite/frontend variables. Production must not point `VITE_API_BASE_URL` to localhost.

## First administrator bootstrap

The bootstrap script no longer contains personal administrator names or email addresses.

For a brand-new database only, configure `RIPTIDES_ADMIN_USERS` in the backend environment as a JSON array of approved administrator profiles. Example placeholder:

```json
[
  { "name": "Restaurant Owner", "email": "owner@example.com", "title": "Owner" }
]
```

Then run `npm run create-admins` from the backend directory in an interactive terminal. Each password is entered privately, must be at least 12 characters, and is hashed before storage.

**Safety condition:** the script refuses to create accounts if the `users` collection already contains any records. Do not delete existing users to make the script run. For an existing database, use the current authorized Admin account and the dashboard's Staff management functions. Confirm the initial Admin identities with the restaurant owner before bootstrap.

After the first Admin account is active, create Staff accounts through the Admin dashboard. Do not share a single administrator login among employees.

## Access and permissions

- Admin and Staff sign in through `POST /api/auth/login`.
- Both roles can view/search members.
- Staff can record permitted in-person payment methods; Admin has broader payment-recording and confirmation permissions.
- Only Admin can confirm payments, activate/renew memberships, schedule cancellations and manage Staff accounts.
- The backend enforces permissions; hiding a frontend control is not a security boundary.
- Admin/Staff login tokens are stored in `sessionStorage` and follow the backend token expiry policy.

## Integration warning

Do not replace the existing restaurant backend or remove its reservation-AI route. Review the full [developer handover guide](./RIPTIDES_MEMBERSHIP_HANDOVER.md) before integrating routes or changing production hosting.

## Weekly music and member inbox

From the admin workspace, choose **Music schedule** to add, edit and remove performances. Enter the date and start time in New York local time. The member dashboard automatically shows today and the next six dates; past performances stop appearing. No events are published by default.

Choose **Member inbox** to read enquiries and reply. The default view shows unanswered messages; **All messages** includes previously answered enquiries. Replies are private to the original member, who can refresh their message history in the membership portal. Only administrator accounts can manage the schedule and inbox. This is in-portal messaging, not an SMS or automatic email service.
