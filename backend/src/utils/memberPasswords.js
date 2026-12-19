const { Buffer } = require('node:buffer');

// bcrypt processes at most 72 UTF-8 bytes. Reject longer passwords rather
// than silently truncating them. Allow spaces, Unicode and passphrases.
const PASSWORD_RULE = 'Use a password of at least 15 characters and no more than 72 UTF-8 bytes.';

function isValidMemberPassword(value) {
  return typeof value === 'string' &&
    value.length <= 72 && [...value].length >= 15 &&
    value.trim().length > 0 && Buffer.byteLength(value, 'utf8') <= 72;
}

module.exports = { isValidMemberPassword, PASSWORD_RULE };
