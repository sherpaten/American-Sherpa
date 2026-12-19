const { Buffer } = require('node:buffer');

// bcrypt processes at most 72 UTF-8 bytes. Reject longer passwords rather
// than silently truncating them. Allow spaces, Unicode and passphrases.
const PASSWORD_RULE = 'Use a password of at least 15 characters and no more than 72 UTF-8 bytes.';

function isValidMemberPassword(value) {
  return typeof value === 'string' &&
    value.length <= 72 && [...value].length >= 15 &&
    value.trim().length > 0 && Buffer.byteLength(value, 'utf8') <= 72;
}

const SETUP_CODE_TTL_MS = 30 * 60_000;

function normalizeMemberEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

module.exports = { isValidMemberPassword, PASSWORD_RULE, SETUP_CODE_TTL_MS, normalizeMemberEmail };
