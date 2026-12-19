import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(root, 'membership-package/export');
if (existsSync(output)) throw new Error('Export already exists. Move or remove membership-package/export before regenerating.');
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 16 * 1024 * 1024 });
const commit = git('rev-parse', 'HEAD').toString().trim();

// Explicit source allowlist: never copy the working tree, .env, data, logs,
// node_modules, private keys or the unrelated restaurant website pages.
const paths = [
  'LICENSE', '.env.example', '.gitignore', 'package.json', 'package-lock.json',
  'vite.config.js', 'vercel.json', 'eslint.config.js',
  'src/main.jsx', 'src/index.css', 'src/styles/global.css', 'src/styles/admin.css',
  'src/membership/routes.jsx', 'src/pages/Membership.jsx',
  'src/pages/MembershipPortal.jsx', 'src/pages/Admin.jsx',
  'src/components/MembershipSignup.jsx', 'src/components/MemberCommunity.jsx', 'src/components/PasswordRecovery.jsx', 'src/components/MemberPasswordSettings.jsx', 'src/components/AdminCommunity.jsx', 'src/utils/communityDates.js',
  'backend/.env.example', 'backend/.gitignore', 'backend/package.json',
  'backend/package-lock.json', 'backend/server.js', 'backend/MEMBERSHIP_API.md',
  'backend/MEMBERSHIP_EMAIL_SETUP.md', 'backend/scripts/createAdmin.js',
  'backend/src/config/database.js', 'backend/src/config/membershipPlans.js',
  'backend/src/middleware/auth.js', 'backend/src/membership/index.js',
  'backend/src/routes/auth.js', 'backend/src/routes/memberPortal.js', 'backend/src/routes/passwordRecovery.js', 'backend/src/routes/memberCommunity.js', 'backend/src/routes/members.js',
  'backend/src/services/membershipEmail.js', 'backend/src/services/membershipReminderClaims.js',
  'backend/src/services/membershipReminders.js', 'backend/src/services/reservationAI.js',
  'backend/src/utils/accessCodes.js', 'backend/src/utils/corsPolicy.js',
  'backend/src/utils/dates.js', 'backend/src/utils/healthChecks.js',
  'backend/src/utils/memberAccessThrottle.js', 'backend/src/utils/memberPasswords.js', 'backend/src/utils/membershipLifecycle.js',
  'backend/src/utils/paymentPurpose.js', 'backend/src/utils/recoveryCodes.js', 'backend/src/utils/passwordRecovery.js', 'backend/src/utils/tokens.js',
  'backend/test/accessCodes.test.js', 'backend/test/memberCommunity.test.js', 'backend/test/corsPolicy.test.js',
  'backend/test/gracefulShutdown.test.js', 'backend/test/healthChecks.test.js',
  'backend/test/memberAccessThrottle.integration.test.js', 'backend/test/memberAccessThrottle.test.js', 'backend/test/memberPasswords.test.js', 'backend/test/memberPasswords.integration.test.js',
  'backend/test/membershipApi.integration.test.js', 'backend/test/membershipEmail.test.js',
  'backend/test/membershipLifecycle.test.js', 'backend/test/membershipReminderClaims.test.js',
  'backend/test/paymentPurpose.test.js', 'backend/test/recoveryCodes.test.js', 'backend/test/passwordRecovery.test.js', 'backend/test/passwordRecovery.integration.test.js',
  'backend/tests/membership.test.js', 'docs/RIPTIDES_INTEGRATION_PACKET.md',
  'docs/RIPTIDES_MEMBERSHIP_HANDOVER.md', 'docs/admin-dashboard.md',
];
function write(path, data) {
  const dest = join(output, path);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, data, { flag: 'wx' });
}
mkdirSync(output);
try {
  for (const path of paths) write(path, git('show', commit + ':' + path));
  write('src/App.jsx', `import { Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { membershipRoutes } from './membership/routes';

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<p role="status" className="p-8">Loading membership…</p>}>
        <Routes>
          <Route path="/" element={<Navigate to="/membership" replace />} />
          {membershipRoutes.map(({ path, Component }) => (
            <Route key={path} path={path} element={<Component />} />
          ))}
          <Route path="*" element={<Navigate to="/membership" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
`);
  write('index.html', '<!doctype html>\n<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RipTides Membership</title></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>\n');
  write('SOURCE_COMMIT.txt', commit + '\n');
  write('README.md', `# RipTides membership — standalone integration package

This is an exported snapshot of the membership module, with a minimal React router for isolated staging. It is not a replacement restaurant website. The original backend retains its reservation-AI endpoint for compatibility; Gemini configuration is optional for membership-only use.

1. Use Node.js 22 and an isolated MongoDB instance.
2. Copy .env.example to .env and backend/.env.example to backend/.env; supply your own values. For local frontend API use http://localhost:5000 and backend FRONTEND_URL=http://localhost:5173. Leave Brevo key/sender unset until controlled email testing.
3. Run npm ci and npm run build from this folder.
4. In backend/, run npm ci, npm test, then npm start.
5. In a second terminal at this folder, run npm run dev.
6. Visit /membership, /membership-portal and /admin. Bootstrap an admin only on a fresh database using the admin guide.
7. For real MongoDB integration tests, use a disposable localhost MongoDB 8 instance and RUN_MONGO_INTEGRATION=1 npm test in backend/.

For integration into an existing React site, use src/membership/routes.jsx and the page/component dependencies; mount backend routes through backend/src/membership/index.js after JSON/CORS middleware and database setup, preserving existing endpoints. The included backend/server.js shows health, schedulers and shutdown wiring. Review namespace conflicts, CSS isolation, hosting proxy, CORS, production origins and email configuration before cutover.

See docs/RIPTIDES_INTEGRATION_PACKET.md for the complete runbook and backend/MEMBERSHIP_API.md for API contracts. SOURCE_COMMIT.txt records the exact snapshot. No production credentials or data are included. Final live browser/camera/email acceptance remains with the receiving developers. Manual payment records do not charge cards.
`);
  console.log('Membership package exported from ' + commit + ' to ' + output);
} catch (error) {
  rmSync(output, { recursive: true, force: true });
  throw error;
}
