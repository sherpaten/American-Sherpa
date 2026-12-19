const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { rateLimit } = require('express-rate-limit');
const { ObjectId } = require('mongodb');
const { getDatabase } = require('../config/database');
const { getJwtSecret } = require('../utils/tokens');
const { addCalendarMonth } = require('../utils/dates');
const { isMembershipActive } = require('../utils/membershipLifecycle');
const { consumeRecoveryCode } = require('../utils/recoveryCodes');
const { isValidMemberPassword, PASSWORD_RULE, normalizeMemberEmail } = require('../utils/memberPasswords');
const { isValidAccessCode } = require('../utils/accessCodes');
const { createMemberAccessKey, reserveAccessAttempt, finishAccessAttempt } = require('../utils/memberAccessThrottle');
const { sendMembershipEmail, getEmailConfig, DEFAULT_CONTACT_EMAIL } = require('../services/membershipEmail');

const router = express.Router();
const DUMMY_ACCESS_HASH = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 12);
const accessLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many access attempts. Please try again in 15 minutes.' },
});

const recoveryRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many recovery requests. Please try again in 15 minutes.' },
});
const recoveryVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many verification attempts. Please try again in 15 minutes.' },
});

function createMemberToken(member) {
  return jwt.sign({ type: 'member', authMethod: 'password', accessCodeUpdatedAt: member.accessCodeUpdatedAt?.toISOString() || null }, getJwtSecret(), {
    subject: member._id.toString(),
    expiresIn: '12h',
    issuer: 'riptides-membership-api',
    audience: 'riptides-member-portal',
  });
}

async function requireMember(req, res, next) {
  const authorization = req.headers.authorization || '';
  if (!authorization.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Please sign in to your membership portal.' });
  }
  try {
    const payload = jwt.verify(authorization.slice(7), getJwtSecret(), {
      issuer: 'riptides-membership-api',
      audience: 'riptides-member-portal',
    });
    if (payload.type !== 'member' || payload.authMethod !== 'password' || !ObjectId.isValid(payload.sub)) {
      return res.status(401).json({ success: false, message: 'Invalid membership session.' });
    }
    const member = await getDatabase().collection('members').findOne({ _id: new ObjectId(payload.sub) });
    if (!member || !member.memberPasswordHash) return res.status(401).json({ success: false, message: 'Please sign in with your member email and password.' });
    const currentAccessVersion = member.accessCodeUpdatedAt?.toISOString() || null;
    if (payload.accessCodeUpdatedAt !== currentAccessVersion) {
      return res.status(401).json({ success: false, message: 'Your sign-in credentials were updated. Please sign in again.' });
    }
    req.member = member;
    next();
  } catch (error) {
    if (['JsonWebTokenError', 'TokenExpiredError'].includes(error.name)) {
      return res.status(401).json({ success: false, message: 'Your session expired. Please sign in again.' });
    }
    console.error('Member portal authentication error:', error);
    return res.status(500).json({ success: false, message: 'Unable to verify membership access.' });
  }
}

function safeMember(member) {
  const qrToken = jwt.sign({ type: 'membership_qr' }, getJwtSecret(), {
    subject: member._id.toString(),
    // QR passes are intended to be saved to a phone or printed. They remain
    // cryptographically verifiable; staff verification always checks live
    // membership status in the database before granting benefits.
    issuer: 'riptides-membership-api',
    audience: 'riptides-membership-qr',
  });
  return {
    qrToken,
    hasPassword: Boolean(member.memberPasswordHash),
    membershipId: member.membershipId,
    fullName: member.fullName,
    email: member.email,
    phone: member.phone,
    plan: member.plan,
    status: member.status,
    paymentStatus: member.paymentStatus,
    subscription: member.subscription,
    createdAt: member.createdAt,
    payments: (member.payments || []).map(({ amount, currency, method, status, purpose, recordedAt, confirmedAt, appliedAt }) => ({
      amount, currency, method, status, purpose, recordedAt, confirmedAt, appliedAt,
    })),
  };
}

// Password sign-in and setup-code verification share the same account
// backoff. Legacy PINs never grant a membership session.
async function checkCredential(database, member, email, value, hash, res, failureMessage) {
  const attempts = database.collection('member_access_attempts');
  const key = createMemberAccessKey(member, email, getJwtSecret());
  const attempt = await reserveAccessAttempt(attempts, key);
  if (!attempt.allowed) {
    res.set('Retry-After', String(attempt.retryAfterSeconds));
    res.status(429).json({
      success: false,
      message: `Too many attempts. Please wait ${attempt.retryAfterSeconds} seconds and try again.`,
      retryAfterSeconds: attempt.retryAfterSeconds,
    });
    return false;
  }
  const matches = await bcrypt.compare(value, hash || DUMMY_ACCESS_HASH);
  const authenticated = Boolean(hash && matches);
  const completed = await finishAccessAttempt(attempts, key, attempt, authenticated);
  if (!completed) {
    res.status(429).json({ success: false, message: 'Verification attempt expired. Please try again.' });
    return false;
  }
  if (!authenticated) {
    res.status(401).json({ success: false, message: failureMessage });
    return false;
  }
  return true;
}

router.post('/access', accessLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const email = normalizeMemberEmail(req.body?.email ?? req.body?.identifier);
    const password = req.body?.password;
    if (!email || !isValidMemberPassword(password) || req.body?.accessCode !== undefined) {
      return res.status(400).json({ success: false, message: 'Enter your registered email and password. If you only have an old PIN or setup code, use Set up / reset with a code.' });
    }
    const database = getDatabase();
    const member = await database.collection('members').findOne({ email });
    if (!await checkCredential(database, member, email, password, member?.memberPasswordHash, res, 'Email or password is incorrect.')) return;
    return res.json({ success: true, token: createMemberToken(member), member: safeMember(member) });
  } catch {
    console.error('Member portal sign-in error.');
    return res.status(500).json({ success: false, message: 'Unable to sign in right now.' });
  }
});

// Convert a PIN-only legacy account or an administrator-issued temporary
// setup code into a password. Code holders cannot open the dashboard before
// setting a password; prior PINs are rejected for password-enrolled accounts.
router.post('/setup-password', accessLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const email = normalizeMemberEmail(req.body?.email);
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const newPassword = req.body?.newPassword;
    if (!email || !isValidAccessCode(code) || !isValidMemberPassword(newPassword)) {
      return res.status(400).json({ success: false, message: 'Enter your registered email, setup code and new password. ' + PASSWORD_RULE });
    }
    const database = getDatabase();
    const members = database.collection('members');
    const member = await members.findOne({ email });
    const eligible = member && !member.memberPasswordHash &&
      (member.accessCodeExpiresAt == null || member.accessCodeExpiresAt > new Date());
    const invalid = 'The email or setup code is invalid or expired. If you already have a password, sign in or request password recovery.';
    if (!await checkCredential(database, member, email, code, eligible ? member.accessCodeHash : null, res, invalid)) return;
    const memberPasswordHash = await bcrypt.hash(newPassword, 12);
    const now = new Date(Math.max(Date.now(), (member.accessCodeUpdatedAt?.getTime() || 0) + 1));
    const change = await members.updateOne({
      _id: member._id, email, memberPasswordHash: null,
      accessCodeHash: member.accessCodeHash, accessCodeUpdatedAt: member.accessCodeUpdatedAt ?? null,
      $or: [{ accessCodeExpiresAt: null }, { accessCodeExpiresAt: { $gt: new Date() } }],
    }, {
      $set: { memberPasswordHash, accessCodeUpdatedAt: now, updatedAt: now },
      $unset: { accessCodeHash: '', accessCodeExpiresAt: '' },
    });
    if (change.modifiedCount !== 1) return res.status(409).json({ success: false, message: 'The setup code has expired or credentials changed. Request a new code.' });
    return res.json({ success: true, message: 'Your password is set. Sign in with your email and new password.' });
  } catch {
    console.error('Unable to set up member password.');
    return res.status(500).json({ success: false, message: 'Unable to set your password right now.' });
  }
});

router.post('/password', requireMember, accessLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { password, newPassword } = req.body || {};
    if (!isValidMemberPassword(password) || !isValidMemberPassword(newPassword) || req.body?.accessCode !== undefined) {
      return res.status(400).json({ success: false, message: 'Enter your current password and choose a new password. ' + PASSWORD_RULE });
    }
    const member = req.member;
    const database = getDatabase();
    if (!await checkCredential(database, member, member.email, password, member.memberPasswordHash, res, 'Current password is incorrect.')) return;
    const memberPasswordHash = await bcrypt.hash(newPassword, 12);
    const now = new Date(Math.max(Date.now(), (member.accessCodeUpdatedAt?.getTime() || 0) + 1));
    const change = await database.collection('members').updateOne(
      { _id: member._id, email: member.email, accessCodeUpdatedAt: member.accessCodeUpdatedAt ?? null },
      { $set: { memberPasswordHash, accessCodeUpdatedAt: now, updatedAt: now }, $unset: { accessCodeHash: '', accessCodeExpiresAt: '' } },
    );
    if (change.modifiedCount !== 1) {
      return res.status(409).json({ success: false, message: 'Your credentials changed. Sign in again before setting a password.' });
    }
    const updated = { ...member, memberPasswordHash, accessCodeUpdatedAt: now };
    return res.json({
      success: true, token: createMemberToken(updated), member: safeMember(updated),
      message: 'Password saved. Sign in with your email and new password.',
    });
  } catch {
    console.error('Unable to update member password.');
    return res.status(500).json({ success: false, message: 'Unable to save your password right now.' });
  }
});


/**
 * Request a one-time email verification code to recover an existing membership ID.
 * Always returns the same public response so the endpoint does not disclose whether
 * an email address belongs to a member.
 */
router.post('/recover-id/request', recoveryRequestLimiter, async (req, res) => {
  const genericMessage = 'If that email belongs to a membership, a verification code has been sent.';
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return res.status(400).json({ success: false, message: 'Enter a valid email address.' });
    }

    const emailConfig = getEmailConfig();
    if (!emailConfig.apiKey || !emailConfig.from) {
      return res.status(503).json({ success: false, message: 'Email verification is temporarily unavailable. Please contact the RipTides team.' });
    }

    const members = getDatabase().collection('members');
    const member = await members.findOne({ email }, { projection: { membershipId: 1 } });
    if (member) {
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      const codeHash = crypto.createHash('sha256').update(code).digest('hex');
      const now = new Date();
      const recovery = getDatabase().collection('membership_id_recovery');
      await recovery.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await recovery.updateOne(
        { email },
        { $set: { email, codeHash, attempts: 0, expiresAt: new Date(now.getTime() + 10 * 60 * 1000), createdAt: now } },
        { upsert: true }
      );

      try {
        await sendMembershipEmail({
          to: email,
          retryable: false,
          subject: 'Your RipTides membership ID verification code',
          text: `We received a request to recover the membership ID linked to this email address.\n\nYour one-time verification code is: ${code}\n\nThis code expires in 10 minutes and can only be used once. If you did not request this, you can ignore this email.\n\nRipTides Cocktails & Grill`,
        });
      } catch (emailError) {
        await recovery.deleteOne({ email, codeHash });
        console.error('Membership ID recovery email failed:', emailError.message);
        return res.json({ success: true, message: genericMessage });
      }
    }
    return res.json({ success: true, message: genericMessage });
  } catch (error) {
    console.error('Membership ID recovery request error:', error);
    return res.status(500).json({ success: false, message: 'Unable to process the recovery request right now.' });
  }
});

router.post('/recover-id/verify', recoveryVerifyLimiter, async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ success: false, message: 'Enter the registered email and 6-digit verification code.' });
    }

    const recovery = getDatabase().collection('membership_id_recovery');
    const record = await recovery.findOne({ email });
    if (!record || record.expiresAt <= new Date() || record.attempts >= 5) {
      if (record && (record.expiresAt <= new Date() || record.attempts >= 5)) await recovery.deleteOne({ _id: record._id });
      return res.status(400).json({ success: false, message: 'The code is invalid or expired. Request a new code and try again.' });
    }

    const submittedHash = crypto.createHash('sha256').update(code).digest('hex');
    const expected = Buffer.from(record.codeHash, 'hex');
    const actual = Buffer.from(submittedHash, 'hex');
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      // Count failed guesses atomically and never allow the attempt counter to
      // increase beyond the configured maximum.
      await recovery.updateOne(
        { _id: record._id, attempts: { $lt: 5 } },
        { $inc: { attempts: 1 } }
      );
      return res.status(400).json({ success: false, message: 'The code is invalid or expired. Request a new code and try again.' });
    }

    // Consume the matching code in one atomic database operation. This closes
    // the race where two simultaneous requests could both verify one code.
    const consumed = await consumeRecoveryCode(recovery, { email, codeHash: submittedHash });
    if (!consumed) {
      return res.status(400).json({ success: false, message: 'The code is invalid or expired. Request a new code and try again.' });
    }

    const member = await getDatabase().collection('members').findOne({ email }, { projection: { membershipId: 1 } });
    if (!member) return res.status(400).json({ success: false, message: 'The code is invalid or expired. Request a new code and try again.' });

    return res.json({
      success: true,
      membershipId: member.membershipId,
      message: 'Email verified. This is your existing membership ID. Your access code has not changed.',
    });
  } catch (error) {
    console.error('Membership ID recovery verification error:', error);
    return res.status(500).json({ success: false, message: 'Unable to verify the code right now.' });
  }
});

router.get('/me', requireMember, async (req, res) => {
  return res.json({ success: true, member: safeMember(req.member) });
});

router.post('/cancel', requireMember, async (req, res) => {
  try {
    const members = getDatabase().collection('members');
    const member = req.member;
    const requestedAt = new Date();
    if (!isMembershipActive(member, requestedAt) ||
        member.subscription?.status !== 'active' ||
        member.subscription?.cancellationRequestedAt) {
      return res.status(409).json({ success: false, message: 'Only a currently active membership without an existing cancellation request can be cancelled.' });
    }
    const oneMonthNotice = addCalendarMonth(requestedAt);
    const paidThrough = new Date(member.subscription.currentPeriodEnd);
    const effectiveAt = paidThrough > oneMonthNotice ? paidThrough : oneMonthNotice;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
    const result = await members.updateOne(
      {
        _id: member._id,
        status: 'active',
        'subscription.status': 'active',
        'subscription.currentPeriodEnd': { $eq: member.subscription.currentPeriodEnd, $gt: requestedAt },
        'subscription.cancellationRequestedAt': null,
      },
      { $set: {
        status: 'cancellation_scheduled',
        'subscription.status': 'cancellation_scheduled',
        'subscription.cancellationRequestedAt': requestedAt,
        'subscription.cancellationEffectiveAt': effectiveAt,
        'subscription.cancellationRequestedBy': 'member',
        'subscription.cancellationReason': reason || null,
        'subscription.automaticBillingEnabled': false,
        'subscription.reminderSuppressedAt': requestedAt,
        updatedAt: requestedAt,
      } }
    );
    if (result.modifiedCount !== 1) {
      return res.status(409).json({ success: false, message: 'Membership changed. Refresh the page and try again.' });
    }
    try {
      await sendMembershipEmail({
        to: member.email,
        subject: 'Your RipTides membership cancellation is scheduled',
        text: `Hello ${member.fullName},\n\nWe received your cancellation request for membership ${member.membershipId}. Your membership benefits remain active until ${effectiveAt.toLocaleDateString()}. No automatic refund will be issued. If you have questions, reply to this email or contact ${process.env.MEMBERSHIP_CONTACT_EMAIL || DEFAULT_CONTACT_EMAIL}.\n\nRipTides Cocktails & Grill`,
      });
    } catch (emailError) {
      console.warn('Member cancellation confirmation email not sent:', emailError.message);
    }
    try {
      await sendMembershipEmail({
        to: process.env.MEMBERSHIP_CONTACT_EMAIL || DEFAULT_CONTACT_EMAIL,
        subject: `Membership cancellation requested: ${member.membershipId}`,
        text: `A member has requested cancellation.\nName: ${member.fullName}\nReference: ${member.membershipId}\nEmail: ${member.email}\nRequested: ${requestedAt.toISOString()}\nEffective: ${effectiveAt.toISOString()}\nReason: ${reason || 'Not provided'}`,
      });
    } catch (emailError) {
      console.warn('Cancellation notification email not sent:', emailError.message);
    }
    return res.json({
      success: true,
      message: 'Cancellation is scheduled. Your membership benefits remain active until the effective date. No automatic refund is issued.',
      cancellationRequestedAt: requestedAt,
      cancellationEffectiveAt: effectiveAt,
    });
  } catch (error) {
    console.error('Member cancellation request error:', error);
    return res.status(500).json({ success: false, message: 'Unable to schedule cancellation.' });
  }
});

router.use('/recover-password', require('./passwordRecovery'));
// Older bundled frontends must upgrade rather than restore PIN-based login.
router.use('/recover-pin', (req, res) => res.status(410).json({ success: false, message: 'PIN sign-in has been replaced with email and password. Open the updated membership portal for password setup or recovery.' }));
router.use('/community', require('./memberCommunity').createMemberCommunityRouter(requireMember));

module.exports = router;
