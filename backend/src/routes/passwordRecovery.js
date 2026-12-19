/* global require, module, setImmediate */
const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { getDatabase } = require('../config/database');
const { getJwtSecret } = require('../utils/tokens');
const { isValidMemberPassword, PASSWORD_RULE, normalizeMemberEmail } = require('../utils/memberPasswords');
const { createMemberAccessKey } = require('../utils/memberAccessThrottle');
const { getEmailConfig, sendMembershipEmail } = require('../services/membershipEmail');
const {
  passwordRecoveryHash, hashesMatch, issuePasswordChallenge,
  invalidateChallenge, reservePasswordAttempt, consumePasswordChallenge,
} = require('../utils/passwordRecovery');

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
const collectionName = 'member_password_recovery';

router.post('/request', requestLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const email = normalizeMemberEmail(req.body?.email);
    if (!email) return res.status(400).json({ success: false, message: 'Enter your registered email address.' });
    const config = getEmailConfig();
    if (!config.apiKey || !config.from) {
      return res.status(503).json({
        success: false,
        message: 'Password recovery email is temporarily unavailable. Please contact RipTides management for a verified one-time setup code.',
      });
    }
    const db = getDatabase();
    const member = await db.collection('members').findOne({ email }, { projection: { email: 1, accessCodeUpdatedAt: 1 } });
    if (member) {
      const collection = db.collection(collectionName);
      const challenge = await issuePasswordChallenge(collection, member, getJwtSecret());
      if (challenge) {
        // Do not make the public HTTP response timing depend on the email provider.
        // The encrypted outbox handles the immediate send; OTPs are never retried.
        setImmediate(async () => {
          try {
            await sendMembershipEmail({
              to: email,
              subject: 'Your RipTides password reset verification code',
              text: `We received a request to reset your member password.\n\nYour one-time verification code is: ${challenge.code}\n\nEnter it on the membership portal within 10 minutes to choose a new password. Ignore this message if you did not request a reset. Do not share this code with anyone.\n\nRipTides Cocktails & Grill`,
              retryable: false,
            });
          } catch {
            console.warn('Password recovery email delivery failed.');
            try { await invalidateChallenge(collection, member._id, challenge.challengeId); }
            catch { console.warn('Unable to invalidate failed password challenge.'); }
          }
        });
      }
    }
    return res.json({ success: true, message: publicMessage });
  } catch {
    console.error('Unable to initiate member password recovery.');
    return res.status(500).json({ success: false, message: 'Unable to request a code right now. Please try again or contact RipTides management.' });
  }
});

router.post('/reset', verifyLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const email = normalizeMemberEmail(req.body?.email);
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const newPassword = req.body?.newPassword;
    if (!email || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ success: false, message: 'Enter your registered email and six-digit verification code.' });
    }
    if (!isValidMemberPassword(newPassword)) {
      return res.status(400).json({ success: false, message: PASSWORD_RULE });
    }
    const db = getDatabase();
    const members = db.collection('members');
    const collection = db.collection(collectionName);
    const member = await members.findOne({ email }, { projection: { email: 1, accessCodeUpdatedAt: 1 } });
    const fail = () => res.status(400).json({ success: false, message: invalidCode });
    if (!member) return fail();
    const record = await reservePasswordAttempt(collection, member);
    if (!record) return fail();
    const submittedHash = passwordRecoveryHash(getJwtSecret(), member._id, record.challengeId, email, code);
    if (!hashesMatch(record.codeHash, submittedHash)) return fail();
    const memberPasswordHash = await bcrypt.hash(newPassword, 12);
    if (!await consumePasswordChallenge(collection, record)) return fail();
    // A concurrent administrator reset or change of member email invalidates
    // this request. Never reset a different account or overwrite a newer password.
    const now = new Date(Math.max(Date.now(), (member.accessCodeUpdatedAt?.getTime() || 0) + 1));
    const result = await members.updateOne({
      _id: member._id, email, accessCodeUpdatedAt: member.accessCodeUpdatedAt ?? null,
    }, { $set: { memberPasswordHash, accessCodeUpdatedAt: now, updatedAt: now }, $unset: { accessCodeHash: '', accessCodeExpiresAt: '' } });
    if (result.modifiedCount !== 1) return fail();
    // A validated recovery can remove an earlier failed-sign-in backoff.
    try {
      await db.collection('member_access_attempts').deleteOne({ _id: createMemberAccessKey(member, email, getJwtSecret()) });
    } catch { console.warn('Unable to clear member sign-in backoff after password reset.'); }
    return res.json({ success: true, message: 'Your password has been reset. Sign in with your registered email and new password.' });
  } catch {
    console.error('Unable to complete member password recovery.');
    return res.status(500).json({ success: false, message: 'Unable to reset your password right now. Request a new code or contact RipTides management.' });
  }
});
module.exports = router;
