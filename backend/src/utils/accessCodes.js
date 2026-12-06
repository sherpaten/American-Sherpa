const crypto = require('node:crypto');

function generateAccessCode(randomInt = crypto.randomInt) {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

function isValidAccessCode(value) {
  return typeof value === 'string' && /^(?:\d{4}|\d{6})$/.test(value);
}

module.exports = { generateAccessCode, isValidAccessCode };
