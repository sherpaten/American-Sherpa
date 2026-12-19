/* global require, module, setImmediate */
const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { getDatabase } = require('../config/database');
const { getJwtSecret } = require('../utils/tokens');
const { createMemberAccessKey } = require('../utils/memberAccessThrottle');
const { getEmailConfig, sendMembershipEmail } = require('../services/membershipEmail');
const {
  isNewPin, pinRecoveryHash, hashesMatch, issuePinChallenge,
  invalidateChallenge, reservePinAttempt, consumePinChallenge,
} = require('../utils/pinRecovery');

const router = express.Router();
const publicMessage = 'If an account matches that email, a code will be sent. Check your inbox and spam folder.';
const invalidCode = 'The verification code is invalid or expired. Please request a new code.';
const requestLimiter = rateLimit({
  windowMs: 15 * 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { success: false, message: 'Too many recovery requests. Please try again in 15 minutes.' },
});
const verifyLimiter = rateLimit({
  windowMs: 15 * 60_000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { success: false, message: 'Too many verification attempts. Please try again in 15 minutes.' },
});
function normalizeEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}
const collectionName = 'member_pin_recovery';

router.post('/request', requestLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const email = normalizeEmail(req.body?.email);
    if (!email) return res.status(400).json({ success: false, message: 'Enter your registered email address.' });
    const config = getEmailConfig();
    if (!config.apiKey || !config.from) {
      return res.status(503).json({
        success: false,
        message: 'Email PIN recovery is temporarily unavailable. Please contact RipTides management to reset your PIN.',
      });
    }
    const db = getDatabase();
    const member = await db.collection('members').findOne({ email }, { projection: { email: 1, accessCodeUpdatedAt: 1 } });
    if (member) {
      const collection = db.collection(collectionName);
      const challenge = await issuePinChallenge(collection, member, getJwtSecret());
      if (challenge) {
        // Do not make the public HTTP response timing depend on the email provider.
        // The encrypted outbox handles the immediate send; OTPs are never retried.
        setImmediate(async () => {
          try {
            await sendMembershipEmail({
              to: email,
              subject: 'Your RipTides PIN reset verification code',
              text: `We received a request to reset your member access PIN.\n\nYour one-time verification code is: ${challenge.code}\n\nEnter it on the membership portal within 10 minutes to choose a new six-digit PIN. Ignore this message if you did not request a reset. Do not share this code with anyone.\n\nRipTides Cocktails & Grill`,
              retryable: false,
            });
          } catch {
            console.warn('PIN recovery email delivery failed.');
            try { await invalidateChallenge(collection, member._id, challenge.challengeId); }
            catch { console.warn('Unable to invalidate failed PIN challenge.'); }
          }
        });
      }
    }
    return res.json({ success: true, message: publicMessage });
  } catch {
    console.error('Unable to initiate member PIN recovery.');
    return res.status(500).json({ success: false, message: 'Unable to request a code right now. Please try again or contact RipTides management.' });
  }
});

router.post('/reset', verifyLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const email = normalizeEmail(req.body?.email);
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const newPin = req.body?.newPin;
    if (!email || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ success: false, message: 'Enter your registered email and six-digit verification code.' });
    }
    if (!isNewPin(newPin)) {
      return res.status(400).json({ success: false, message: 'Choose a six-digit PIN that is not an obvious sequence or repeated pattern.' });
    }
    const db = getDatabase();
    const members = db.collection('members');
    const collection = db.collection(collectionName);
    const member = await members.findOne({ email }, { projection: { email: 1, accessCodeUpdatedAt: 1 } });
    const fail = () => res.status(400).json({ success: false, message: invalidCode });
    if (!member) return fail();
    const record = await reservePinAttempt(collection, member);
    if (!record) return fail();
    const submittedHash = pinRecoveryHash(getJwtSecret(), member._id, record.challengeId, email, code);
    if (!hashesMatch(record.codeHash, submittedHash)) return fail();
    const accessCodeHash = await bcrypt.hash(newPin, 12);
    if (!await consumePinChallenge(collection, record)) return fail();
    // A concurrent administrator reset or change of member email invalidates
    // this request. Never reset a different account or overwrite a newer PIN.
    const now = new Date(Math.max(Date.now(), (member.accessCodeUpdatedAt?.getTime() || 0) + 1));
    const result = await members.updateOne({
      _id: member._id, email, accessCodeUpdatedAt: member.accessCodeUpdatedAt ?? null,
    }, { $set: { accessCodeHash, accessCodeUpdatedAt: now, updatedAt: now } });
    if (result.modifiedCount !== 1) return fail();
    // A validated recovery can remove an earlier failed-sign-in backoff.
    try {
      await db.collection('member_access_attempts').deleteOne({ _id: createMemberAccessKey(member, email, getJwtSecret()) });
    } catch { console.warn('Unable to clear member sign-in backoff after PIN reset.'); }
    return res.json({ success: true, message: 'Your PIN has been reset. Sign in with your registered email and new PIN.' });
  } catch {
    console.error('Unable to complete member PIN recovery.');
    return res.status(500).json({ success: false, message: 'Unable to reset your PIN right now. Request a new code or contact RipTides management.' });
  }
});
module.exports = router;
