const express = require('express');
const { rateLimit } = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const { ObjectId } = require('mongodb');
const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('../utils/tokens');

const { getDatabase } = require('../config/database');
const {
  getMembershipPlan,
  getPublicMembershipPlans,
} = require('../config/membershipPlans');
const { addCalendarMonth } = require('../utils/dates');
const { isValidMemberPassword, PASSWORD_RULE, SETUP_CODE_TTL_MS, normalizeMemberEmail } = require('../utils/memberPasswords');
const { createMemberAccessKey } = require('../utils/memberAccessThrottle');
const { generateAccessCode } = require('../utils/accessCodes');
const { hasExpectedPaymentPurpose } = require('../utils/paymentPurpose');
const { isMembershipActive } = require('../utils/membershipLifecycle');
const { sendMembershipEmail, DEFAULT_CONTACT_EMAIL, manualRetryFilter } = require('../services/membershipEmail');
const {
  authenticateToken,
  requireRole,
} = require('../middleware/auth');

const router = express.Router();

// Public registration is rate-limited to reduce automated form abuse.
// The API server trusts the single hosting proxy configured in server.js.
const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many registration attempts. Please try again in 15 minutes.' },
});

function isValidObjectId(value) {
  return typeof value === 'string' && ObjectId.isValid(value);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function syncMembershipStatuses(members) {
  const now = new Date();

  await Promise.all([
    members.updateMany(
      {
        status: 'active',
        'subscription.status': 'active',
        'subscription.currentPeriodEnd': { $lte: now },
      },
      {
        $set: {
          status: 'expired',
          'subscription.status': 'expired',
          updatedAt: now,
        },
      }
    ),
    members.updateMany(
      {
        status: 'cancellation_scheduled',
        'subscription.status': 'cancellation_scheduled',
        'subscription.cancellationEffectiveAt': { $lte: now },
      },
      {
        $set: {
          status: 'cancelled',
          'subscription.status': 'cancelled',
          updatedAt: now,
        },
      }
    ),
  ]);
}

function publicMember(member) {
  if (!member) return null;
  const { accessCodeHash, memberPasswordHash, ...safeMemberRecord } = member;

  return {
    ...safeMemberRecord,
    _id: member._id.toString(),
    payments: (member.payments || []).map((payment) => ({
      ...payment,
      _id: payment._id.toString(),
    })),
  };
}

// ========================================
// PUBLIC MEMBERSHIP PLANS
// ========================================

router.get('/plans', (req, res) => {
  return res.json({
    success: true,
    plans: getPublicMembershipPlans(),
  });
});

// ========================================
// REGISTER A MEMBER
// ========================================

async function registerMember(req, res, staffCreated = false) {
  res.set('Cache-Control', 'no-store');
  try {
    const { fullName, email, phone, planId, password } = req.body || {};

    if (
      typeof fullName !== 'string' ||
      typeof email !== 'string' ||
      typeof phone !== 'string' ||
      !fullName.trim() ||
      !email.trim() ||
      !phone.trim() ||
      typeof planId !== 'string'
    ) {
      return res.status(400).json({
        success: false,
        message: 'Full name, email, phone and membership plan are required.',
      });
    }

    if (fullName.trim().length > 120 || phone.trim().length > 40) {
      return res.status(400).json({
        success: false,
        message: 'Name or phone number is too long.',
      });
    }

    if (!staffCreated && !isValidMemberPassword(password)) {
      return res.status(400).json({ success: false, message: PASSWORD_RULE });
    }
    if (staffCreated && password !== undefined) {
      return res.status(400).json({ success: false, message: 'Members must choose their own password using the issued setup code.' });
    }

    const normalizedEmail = normalizeMemberEmail(email);

    if (!normalizedEmail) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.',
      });
    }

    const plan = getMembershipPlan(planId);

    if (!plan) {
      return res.status(400).json({
        success: false,
        message: 'Please select a valid membership plan.',
      });
    }

    const database = getDatabase();
    const members = database.collection('members');

    const existingMember = await members.findOne({
      email: normalizedEmail,
    });

    if (existingMember) {
      return res.status(409).json({
        success: false,
        message: 'A member with this email already exists.',
      });
    }

    const now = new Date();
    const membershipId = `RT-${now.getFullYear()}-${crypto
      .randomBytes(4)
      .toString('hex')
      .toUpperCase()}`;

    const member = {
      membershipId,
      fullName: fullName.trim(),
      email: normalizedEmail,
      phone: phone.trim(),
      plan: {
        id: plan.id,
        name: plan.name,
        monthlyPrice: plan.monthlyPrice,
        currency: plan.currency,
        billingInterval: plan.billingInterval,
        pricingStatus: plan.pricingStatus,
        benefitType: plan.benefitType,
        benefitDetails: plan.benefitDetails,
      },
      subscription: {
        status: 'pending_payment',
        renewalPreference: 'automatic_until_cancelled',
        automaticBillingEnabled: false,
        billingAutomationStatus: 'payment_provider_not_configured',
        currentPeriodStart: null,
        currentPeriodEnd: null,
        nextBillingDate: null,
        cancellationRequestedAt: null,
        cancellationEffectiveAt: null,
      },
      payments: [],
      startDate: null,
      expiryDate: null,
      status: 'pending',
      paymentStatus: 'pending',
      paymentMethod: null,
      createdAt: now,
      updatedAt: now,
    };

    // Online members choose their own password. Staff-created accounts
    // receive a short-lived setup code, never a staff-chosen password.
    const setupCode = staffCreated ? generateAccessCode() : null;
    if (staffCreated) {
      member.accessCodeHash = await bcrypt.hash(setupCode, 12);
      member.accessCodeExpiresAt = new Date(now.getTime() + SETUP_CODE_TTL_MS);
    } else {
      member.memberPasswordHash = await bcrypt.hash(password, 12);
    }

    await members.insertOne(member);

    // Send both notifications independently. Email failures must never undo a saved registration.
    const managementEmail = process.env.MEMBERSHIP_CONTACT_EMAIL || DEFAULT_CONTACT_EMAIL;
    const portalUrl = process.env.MEMBERSHIP_PORTAL_URL || 'https://american-sherpa.vercel.app/membership-portal';

    const memberEmailPromise = sendMembershipEmail({
      to: member.email,
      retryable: false,
      subject: 'Your RipTides membership registration confirmation',
      text: [
        `Hello ${member.fullName},`,
        '',
        'Your RipTides Cocktails & Grill membership registration was received successfully.',
        '',
        `Membership reference: ${member.membershipId}`,
        `Membership plan: ${member.plan.name}`,
        `Membership price: ${member.plan.currency || 'USD'} ${member.plan.monthlyPrice} per month`,
        'Membership status: Pending payment',
        '',
        ...(staffCreated ? [
          `Your one-time password setup code: ${setupCode}`,
          'This code expires in 30 minutes. Choose Set up / reset with a code on the membership portal. Never share your code.',
        ] : ['Sign in using your registered email address and the password you chose. Your password is never included in email.']),
        '',
        'Membership portal:',
        portalUrl,
        '',
        'Your membership will be activated after payment has been received and confirmed by RipTides.',
        '',
        'Thank you,',
        'RipTides Cocktails & Grill',
      ].join('\n'),
    });

    const managementEmailPromise = sendMembershipEmail({
      to: managementEmail,
      subject: `New RipTides membership registration: ${member.fullName}`,
      text: [
        'A new member has successfully submitted a registration.',
        '',
        `Name: ${member.fullName}`,
        `Email: ${member.email}`,
        `Phone: ${member.phone}`,
        `Membership reference: ${member.membershipId}`,
        `Membership plan: ${member.plan.name}`,
        `Membership price: ${member.plan.currency || 'USD'} ${member.plan.monthlyPrice} per month`,
        'Membership status: Pending payment',
        `Registration date: ${now.toISOString()}`,
        '',
        'Passwords and setup codes are intentionally excluded from this management notification.',
        '',
        'RipTides Membership Portal',
      ].join('\n'),
    });

    const [memberEmailStatus, managementEmailStatus] = await Promise.allSettled([
      memberEmailPromise,
      managementEmailPromise,
    ]);
    const emailNotifications = {
      member: memberEmailStatus.status === 'fulfilled',
      management: managementEmailStatus.status === 'fulfilled',
    };

    if (!emailNotifications.member) {
      console.error('New member confirmation email failed:', memberEmailStatus.reason?.message || 'Unknown email error');
    }
    if (!emailNotifications.management) {
      console.error('New member management notification failed:', managementEmailStatus.reason?.message || 'Unknown email error');
    }

    return res.status(201).json({
      success: true,
      message: 'Membership registration submitted. Payment confirmation is required before activation.',
      emailNotifications,
      member: {
        membershipId: member.membershipId,
        fullName: member.fullName,
        email: member.email,
        plan: member.plan,
        status: member.status,
        paymentStatus: member.paymentStatus,
        ...(staffCreated ? { setupCode, setupCodeExpiresAt: member.accessCodeExpiresAt } : {}),
        hasPassword: Boolean(member.memberPasswordHash),
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'A member with this email already exists.',
      });
    }

    console.error('Member registration error:', error);

    return res.status(500).json({
      success: false,
      message: 'Unable to register member.',
    });
  }
}
router.post('/register', registrationLimiter, (req, res) => registerMember(req, res));
router.post('/register-staff', registrationLimiter, authenticateToken, requireRole('admin', 'staff'), (req, res) => registerMember(req, res, true));

// ========================================
// ADMIN MEMBERSHIP SUMMARY
// ========================================

router.get('/summary', authenticateToken, requireRole('admin'), async (req, res) => {
  try {
    const members = getDatabase().collection('members');
    await syncMembershipStatuses(members);
    const statuses = ['active', 'pending', 'expired', 'cancelled', 'cancellation_scheduled', 'suspended'];
    const counts = await members.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]).toArray();
    const summary = Object.fromEntries(statuses.map((status) => [status, 0]));
    for (const item of counts) if (Object.prototype.hasOwnProperty.call(summary, item._id)) summary[item._id] = item.count;
    return res.json({ success: true, summary: { total: counts.reduce((sum, item) => sum + item.count, 0), ...summary } });
  } catch (error) {
    console.error('Membership summary error:', error);
    return res.status(500).json({ success: false, message: 'Unable to retrieve membership summary.' });
  }
});

// ========================================
// EMAIL DELIVERY HISTORY - ADMIN AND STAFF
// ========================================

router.get('/email-deliveries', authenticateToken, requireRole('admin', 'staff'), async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 25, 1), 100);
    const filter = {};
    const allowedStatuses = ['queued', 'sending', 'sent', 'failed'];
    if (typeof req.query.status === 'string' && allowedStatuses.includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const outbox = getDatabase().collection('membership_email_outbox');
    const [records, total] = await Promise.all([
      outbox.find(filter, {
        projection: { encryptedPayload: 0, claimToken: 0, leaseUntil: 0 },
      }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
      outbox.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      deliveries: records.map((record) => ({
        id: record._id.toString(),
        to: record.to,
        subject: record.subject,
        status: record.status,
        attempts: record.attempts,
        maxAttempts: record.maxAttempts,
        retryable: record.retryable,
        providerMessageId: record.providerMessageId || null,
        createdAt: record.createdAt,
        lastAttemptAt: record.lastAttemptAt || null,
        sentAt: record.sentAt || null,
        nextAttemptAt: record.nextAttemptAt || null,
        lastError: record.lastError || null,
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('Membership email delivery history error:', error);
    return res.status(500).json({ success: false, message: 'Unable to retrieve email delivery history.' });
  }
});

router.post('/email-deliveries/:deliveryId/retry', authenticateToken, requireRole('admin'), async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.deliveryId)) {
      return res.status(400).json({ success: false, message: 'Invalid email delivery ID.' });
    }
    const now = new Date();
    const result = await getDatabase().collection('membership_email_outbox').updateOne(
      manualRetryFilter(new ObjectId(req.params.deliveryId), now),
      {
        $set: {
          status: 'queued',
          retryable: true,
          attempts: 0,
          nextAttemptAt: now,
          updatedAt: now,
        },
        $unset: {
          lastError: '',
          lastAttemptAt: '',
          providerMessageId: '',
          sentAt: '',
          from: '',
          replyTo: '',
          claimToken: '',
          leaseUntil: '',
        },
      }
    );
    if (result.modifiedCount !== 1) {
      return res.status(409).json({ success: false, message: 'Only an eligible, unexpired failed email delivery can be retried.' });
    }
    return res.status(202).json({ success: true, message: 'Email delivery queued for retry.' });
  } catch (error) {
    console.error('Membership email retry request error:', error);
    return res.status(500).json({ success: false, message: 'Unable to queue email delivery retry.' });
  }
});

// ========================================
// MEMBER LIST - ADMIN AND STAFF
// ========================================

router.get(
  '/',
  authenticateToken,
  requireRole('admin', 'staff'),
  async (req, res) => {
    try {
      const database = getDatabase();
      const members = database.collection('members');
      await syncMembershipStatuses(members);

      const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
      const limit = Math.min(
        Math.max(Number.parseInt(req.query.limit, 10) || 25, 1),
        100
      );

      const filter = {};

      if (typeof req.query.status === 'string' && req.query.status) {
        filter.status = req.query.status;
      }

      if (typeof req.query.planId === 'string' && req.query.planId) {
        filter['plan.id'] = req.query.planId;
      }

      if (typeof req.query.search === 'string' && req.query.search.trim()) {
        const search = escapeRegex(req.query.search.trim());

        filter.$or = [
          { fullName: { $regex: search, $options: 'i' } },
          { email: { $regex: search, $options: 'i' } },
          { phone: { $regex: search, $options: 'i' } },
          { membershipId: { $regex: search, $options: 'i' } },
        ];
      }

      const [items, total] = await Promise.all([
        members.find(filter)
          .project({ payments: 0, accessCodeHash: 0, memberPasswordHash: 0 })
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .toArray(),
        members.countDocuments(filter),
      ]);

      return res.json({
        success: true,
        members: items.map(publicMember),
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      });
    } catch (error) {
      console.error('Member list error:', error);

      return res.status(500).json({
        success: false,
        message: 'Unable to retrieve members.',
      });
    }
  }
);

// ========================================
// VERIFY MEMBER BY EMAIL ADDRESS
// ========================================

router.get(
  '/verify/:email',
  authenticateToken,
  requireRole('admin', 'staff'),
  async (req, res) => {
    try {
      const database = getDatabase();
      const members = database.collection('members');
      await syncMembershipStatuses(members);
      const member = await members.findOne({
        email: req.params.email.trim().toLowerCase(),
      });

      if (!member) {
        return res.status(404).json({
          success: false,
          message: 'No membership found for this email address.',
        });
      }

      const isActive = isMembershipActive(member);

      return res.json({
        success: true,
        member: {
          email: member.email,
          fullName: member.fullName,
          plan: { name: member.plan?.name || 'Membership' },
          status: isActive ? 'active' : member.status,
          isActive: Boolean(isActive),
          currentPeriodEnd: member.subscription?.currentPeriodEnd || null,
          cancellationEffectiveAt: member.subscription?.cancellationEffectiveAt || null,
        },
      });
    } catch (error) {
      console.error('Member verification error:', error);

      return res.status(500).json({
        success: false,
        message: 'Unable to verify membership.',
      });
    }
  }
);

// ========================================
// VERIFY MEMBER QR CODE - STAFF AND ADMIN
// ========================================

router.post(
  '/verify-qr',
  authenticateToken,
  requireRole('admin', 'staff'),
  async (req, res) => {
    try {
      const qrToken = typeof req.body?.qrToken === 'string' ? req.body.qrToken.trim() : '';
      if (!qrToken || qrToken.length > 4096) {
        return res.status(400).json({ success: false, message: 'A valid membership QR code is required.' });
      }

      let payload;
      try {
        payload = jwt.verify(qrToken, getJwtSecret(), {
          issuer: 'riptides-membership-api',
          audience: 'riptides-membership-qr',
        });
      } catch {
        return res.status(401).json({ success: false, message: 'This QR code is invalid or has expired. Ask the member to refresh their membership QR code.' });
      }

      if (payload.type !== 'membership_qr' || !ObjectId.isValid(payload.sub)) {
        return res.status(401).json({ success: false, message: 'This QR code is not a valid RipTides membership pass.' });
      }

      const members = getDatabase().collection('members');
      await syncMembershipStatuses(members);
      const member = await members.findOne({ _id: new ObjectId(payload.sub) });
      if (!member) {
        return res.status(404).json({ success: false, message: 'Membership record not found.' });
      }

      const isActive = isMembershipActive(member);

      return res.json({
        success: true,
        member: {
          membershipId: member.membershipId,
          fullName: member.fullName,
          plan: { name: member.plan?.name || 'Membership' },
          status: isActive ? 'active' : (member.subscription?.status || member.status || 'unknown'),
          isActive: Boolean(isActive),
          paymentStatus: member.paymentStatus || 'pending',
          currentPeriodEnd: member.subscription?.currentPeriodEnd || null,
          cancellationEffectiveAt: member.subscription?.cancellationEffectiveAt || null,
        },
      });
    } catch (error) {
      console.error('Member QR verification error:', error);
      return res.status(500).json({ success: false, message: 'Unable to verify this membership QR code.' });
    }
  }
);

// ========================================
// MEMBER DETAILS - ADMIN AND STAFF
// ========================================

router.get(
  '/:memberId',
  authenticateToken,
  requireRole('admin', 'staff'),
  async (req, res) => {
    try {
      if (!isValidObjectId(req.params.memberId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid member ID.',
        });
      }

      const database = getDatabase();
      const member = await database.collection('members').findOne({
        _id: new ObjectId(req.params.memberId),
      });

      if (!member) {
        return res.status(404).json({
          success: false,
          message: 'Member not found.',
        });
      }

      if (req.user.role === 'staff') {
        const { accessCodeHash, memberPasswordHash, payments, ...staffSafeMember } = member;
        return res.json({ success: true, member: { ...staffSafeMember, _id: member._id.toString() } });
      }

      const payments = member.payments || [];
      const actorIds = [...new Set(payments.flatMap((payment) =>
        [payment.recordedBy, payment.confirmedBy, payment.appliedBy]
          .filter((id) => typeof id === 'string' && ObjectId.isValid(id))
      ))].map((id) => new ObjectId(id));
      const actors = actorIds.length
        ? await database.collection('users').find({ _id: { $in: actorIds } }).project({ name: 1 }).toArray()
        : [];
      const actorNames = new Map(actors.map((actor) => [actor._id.toString(), actor.name]));
      const safeMember = publicMember(member);
      safeMember.payments = (safeMember.payments || []).map((payment) => ({
        ...payment,
        recordedByName: actorNames.get(payment.recordedBy) || 'Account',
        confirmedByName: payment.confirmedBy ? (actorNames.get(payment.confirmedBy) || 'Account') : null,
        appliedByName: payment.appliedBy ? (actorNames.get(payment.appliedBy) || 'Account') : null,
      }));

      return res.json({
        success: true,
        member: safeMember,
      });
    } catch (error) {
      console.error('Member details error:', error);

      return res.status(500).json({
        success: false,
        message: 'Unable to retrieve member details.',
      });
    }
  }
);


// ========================================
// ISSUE ONE-TIME PASSWORD SETUP CODE - ADMIN ONLY
// ========================================

router.post(
  '/:memberId/access-code',
  authenticateToken,
  requireRole('admin'),
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!isValidObjectId(req.params.memberId)) {
        return res.status(400).json({ success: false, message: 'Invalid member ID.' });
      }
      const accessCode = generateAccessCode();
      const accessCodeHash = await bcrypt.hash(accessCode, 12);
      const result = await getDatabase().collection('members').updateOne(
        { _id: new ObjectId(req.params.memberId) },
        [
          { $set: {
            accessCodeHash: { $literal: accessCodeHash },
            accessCodeExpiresAt: { $add: ['$$NOW', SETUP_CODE_TTL_MS] },
            accessCodeUpdatedAt: { $max: ['$$NOW', { $add: [{ $ifNull: ['$accessCodeUpdatedAt', new Date(0)] }, 1] }] },
            updatedAt: '$$NOW',
          } },
          { $unset: 'memberPasswordHash' },
        ]
      );
      if (result.matchedCount !== 1) {
        return res.status(404).json({ success: false, message: 'Member not found.' });
      }
      try {
        await getDatabase().collection('member_access_attempts').deleteOne({ _id: createMemberAccessKey({ _id: new ObjectId(req.params.memberId) }, '', getJwtSecret()) });
      } catch { console.warn('Unable to clear member access backoff after administrator reset.'); }
      return res.json({
        success: true,
        message: 'A one-time password setup code has been issued. Previous credentials and sessions have been revoked. Share the code securely with the verified member; it expires in 30 minutes.',
        setupCode: accessCode,
      });
    } catch (error) {
      console.error('Member access code reset error:', error);
      return res.status(500).json({ success: false, message: 'Unable to issue a new access code.' });
    }
  }
);

// ========================================
// RECORD PAYMENT - STAFF CASH / ADMIN CASH OR ONLINE
// ========================================

router.post(
  '/:memberId/payments',
  authenticateToken,
  requireRole('admin', 'staff'),
  async (req, res) => {
    try {
      if (!isValidObjectId(req.params.memberId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid member ID.',
        });
      }

      const { method } = req.body || {};

      const allowedMethods = req.user.role === 'staff'
        ? ['cash', 'card']
        : ['cash', 'card', 'online'];
      if (!allowedMethods.includes(method)) {
        return res.status(400).json({
          success: false,
          message: req.user.role === 'staff'
            ? 'Staff can record only cash or card payments received at the restaurant.'
            : 'Payment method must be cash, card or online.',
        });
      }

      const database = getDatabase();
      const members = database.collection('members');
      const memberId = new ObjectId(req.params.memberId);
      const member = await members.findOne({ _id: memberId });

      if (!member) {
        return res.status(404).json({
          success: false,
          message: 'Member not found.',
        });
      }

      if (
        !member.plan?.monthlyPrice ||
        ['cancelled', 'cancellation_scheduled'].includes(member.subscription?.status)
      ) {
        return res.status(409).json({
          success: false,
          message: 'This membership cannot accept a payment.',
        });
      }

      const payment = {
        _id: new ObjectId(),
        amount: member.plan.monthlyPrice,
        currency: member.plan.currency || 'USD',
        method,
        status: 'pending_confirmation',
        purpose: member.subscription?.status === 'active' ? 'renewal' : 'initial',
        recordedBy: req.user.id,
        recordedAt: new Date(),
        confirmedBy: null,
        confirmedAt: null,
        appliedAt: null,
      };

      await members.updateOne(
        { _id: memberId },
        {
          $push: { payments: payment },
          $set: {
            paymentMethod: method,
            paymentStatus: 'pending_confirmation',
            updatedAt: new Date(),
          },
        }
      );

      return res.status(201).json({
        success: true,
        message: 'Payment recorded and awaiting Admin confirmation.',
        payment: {
          id: payment._id.toString(),
          amount: payment.amount,
          currency: payment.currency,
          method: payment.method,
          status: payment.status,
          purpose: payment.purpose,
        },
      });
    } catch (error) {
      console.error('Payment recording error:', error);

      return res.status(500).json({
        success: false,
        message: 'Unable to record payment.',
      });
    }
  }
);

// ========================================
// CONFIRM PAYMENT - ADMIN ONLY
// ========================================

router.post(
  '/:memberId/payments/:paymentId/confirm',
  authenticateToken,
  requireRole('admin'),
  async (req, res) => {
    try {
      if (
        !isValidObjectId(req.params.memberId) ||
        !isValidObjectId(req.params.paymentId)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Invalid member or payment ID.',
        });
      }

      const database = getDatabase();
      const members = database.collection('members');

      const result = await members.updateOne(
        {
          _id: new ObjectId(req.params.memberId),
          payments: {
            $elemMatch: {
              _id: new ObjectId(req.params.paymentId),
              status: 'pending_confirmation',
            },
          },
        },
        {
          $set: {
            'payments.$.status': 'confirmed',
            'payments.$.confirmedBy': req.user.id,
            'payments.$.confirmedAt': new Date(),
            paymentStatus: 'confirmed',
            updatedAt: new Date(),
          },
        }
      );

      if (result.modifiedCount !== 1) {
        return res.status(409).json({
          success: false,
          message: 'Payment was not found or has already been processed.',
        });
      }

      return res.json({
        success: true,
        message: 'Payment confirmed. Admin can now activate or renew the membership.',
      });
    } catch (error) {
      console.error('Payment confirmation error:', error);

      return res.status(500).json({
        success: false,
        message: 'Unable to confirm payment.',
      });
    }
  }
);

// ========================================
// ACTIVATE MEMBERSHIP - ADMIN ONLY
// ========================================

router.post(
  '/:memberId/activate',
  authenticateToken,
  requireRole('admin'),
  async (req, res) => {
    try {
      const { paymentId } = req.body || {};

      if (
        !isValidObjectId(req.params.memberId) ||
        !isValidObjectId(paymentId)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Valid member ID and confirmed payment ID are required.',
        });
      }

      const database = getDatabase();
      const members = database.collection('members');
      const memberId = new ObjectId(req.params.memberId);
      const paymentObjectId = new ObjectId(paymentId);
      const member = await members.findOne({
        _id: memberId,
        'payments._id': paymentObjectId,
      });

      if (!member) {
        return res.status(404).json({
          success: false,
          message: 'Member or payment not found.',
        });
      }

      const payment = (member.payments || []).find(
        (item) => item._id.equals(paymentObjectId)
      );

      if (
        payment.status !== 'confirmed' ||
        !hasExpectedPaymentPurpose(payment, 'initial') ||
        payment.appliedAt ||
        !['pending_payment', 'expired'].includes(member.subscription?.status)
      ) {
        return res.status(409).json({
          success: false,
          message: 'A confirmed, unused initial payment is required for activation.',
        });
      }

      const now = new Date();
      const periodEnd = addCalendarMonth(now);

      const result = await members.updateOne(
        {
          _id: memberId,
          'subscription.status': { $in: ['pending_payment', 'expired'] },
          payments: {
            $elemMatch: {
              _id: paymentObjectId,
              status: 'confirmed',
              purpose: 'initial',
              appliedAt: null,
            },
          },
        },
        {
          $set: {
            status: 'active',
            paymentStatus: 'paid',
            paymentMethod: payment.method,
            startDate: now,
            expiryDate: periodEnd,
            'subscription.status': 'active',
            'subscription.currentPeriodStart': now,
            'subscription.currentPeriodEnd': periodEnd,
            'subscription.nextBillingDate': periodEnd,
            'subscription.cancellationRequestedAt': null,
            'subscription.cancellationEffectiveAt': null,
            'payments.$.appliedAt': now,
            'payments.$.appliedBy': req.user.id,
            updatedAt: now,
          },
        }
      );

      if (result.modifiedCount !== 1) {
        return res.status(409).json({
          success: false,
          message: 'Membership changed before activation. Refresh and try again.',
        });
      }

      return res.json({
        success: true,
        message: 'Membership activated successfully.',
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
      });
    } catch (error) {
      console.error('Membership activation error:', error);

      return res.status(500).json({
        success: false,
        message: 'Unable to activate membership.',
      });
    }
  }
);

// ========================================
// RENEW MEMBERSHIP - ADMIN ONLY
// ========================================

router.post(
  '/:memberId/renew',
  authenticateToken,
  requireRole('admin'),
  async (req, res) => {
    try {
      const { paymentId } = req.body || {};

      if (
        !isValidObjectId(req.params.memberId) ||
        !isValidObjectId(paymentId)
      ) {
        return res.status(400).json({
          success: false,
          message: 'Valid member ID and confirmed payment ID are required.',
        });
      }

      const database = getDatabase();
      const members = database.collection('members');
      const memberId = new ObjectId(req.params.memberId);
      const paymentObjectId = new ObjectId(paymentId);
      const member = await members.findOne({
        _id: memberId,
        'payments._id': paymentObjectId,
      });

      if (!member) {
        return res.status(404).json({
          success: false,
          message: 'Member or payment not found.',
        });
      }

      const payment = (member.payments || []).find(
        (item) => item._id.equals(paymentObjectId)
      );

      if (
        payment.status !== 'confirmed' ||
        !hasExpectedPaymentPurpose(payment, 'renewal') ||
        payment.appliedAt ||
        member.subscription?.status !== 'active' ||
        member.subscription?.cancellationRequestedAt
      ) {
        return res.status(409).json({
          success: false,
          message: 'A confirmed unused payment and an active, non-cancelling membership are required.',
        });
      }

      const now = new Date();
      const currentPeriodEnd = new Date(member.subscription.currentPeriodEnd);
      const periodStart = currentPeriodEnd > now ? currentPeriodEnd : now;
      const periodEnd = addCalendarMonth(periodStart);

      const result = await members.updateOne(
        {
          _id: memberId,
          status: 'active',
          'subscription.status': 'active',
          'subscription.currentPeriodEnd': member.subscription.currentPeriodEnd,
          'subscription.cancellationRequestedAt': null,
          payments: {
            $elemMatch: {
              _id: paymentObjectId,
              status: 'confirmed',
              purpose: 'renewal',
              appliedAt: null,
            },
          },
        },
        {
          $set: {
            status: 'active',
            paymentStatus: 'paid',
            paymentMethod: payment.method,
            expiryDate: periodEnd,
            'subscription.currentPeriodStart': periodStart,
            'subscription.currentPeriodEnd': periodEnd,
            'subscription.nextBillingDate': periodEnd,
            'payments.$.appliedAt': now,
            'payments.$.appliedBy': req.user.id,
            updatedAt: now,
          },
        }
      );

      if (result.modifiedCount !== 1) {
        return res.status(409).json({
          success: false,
          message: 'Membership changed before renewal. Refresh and try again.',
        });
      }

      return res.json({
        success: true,
        message: 'Membership renewed successfully.',
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
      });
    } catch (error) {
      console.error('Membership renewal error:', error);

      return res.status(500).json({
        success: false,
        message: 'Unable to renew membership.',
      });
    }
  }
);

// ========================================
// REVERSE SCHEDULED CANCELLATION - ADMIN ONLY
// ========================================

router.post('/:memberId/cancel/reverse', authenticateToken, requireRole('admin'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.memberId)) {
      return res.status(400).json({ success: false, message: 'Invalid member ID.' });
    }
    const members = getDatabase().collection('members');
    const memberId = new ObjectId(req.params.memberId);
    const member = await members.findOne({ _id: memberId });
    if (!member) return res.status(404).json({ success: false, message: 'Member not found.' });

    const now = new Date();
    const periodEnd = member.subscription?.currentPeriodEnd ? new Date(member.subscription.currentPeriodEnd) : null;
    if (member.subscription?.status !== 'cancellation_scheduled' ||
        !member.subscription?.cancellationEffectiveAt ||
        new Date(member.subscription.cancellationEffectiveAt) <= now ||
        !periodEnd || periodEnd <= now) {
      return res.status(409).json({ success: false, message: 'This scheduled cancellation can no longer be reversed.' });
    }

    const result = await members.updateOne(
      { _id: memberId, status: 'cancellation_scheduled', 'subscription.status': 'cancellation_scheduled',
        'subscription.currentPeriodEnd': member.subscription.currentPeriodEnd,
        'subscription.cancellationEffectiveAt': member.subscription.cancellationEffectiveAt },
      { $set: {
        status: 'active',
        'subscription.status': 'active',
        'subscription.cancellationRequestedAt': null,
        'subscription.cancellationEffectiveAt': null,
        'subscription.cancellationRequestedBy': null,
        'subscription.reminderSuppressedAt': null,
        updatedAt: now,
      } }
    );
    if (result.modifiedCount !== 1) {
      return res.status(409).json({ success: false, message: 'Membership changed before the cancellation could be reversed. Refresh and try again.' });
    }
    return res.json({ success: true, message: 'Scheduled cancellation reversed. Membership remains active through its paid period.' });
  } catch (error) {
    console.error('Cancellation reversal error:', error);
    return res.status(500).json({ success: false, message: 'Unable to reverse scheduled cancellation.' });
  }
});

// ========================================
// RECORD CANCELLATION REQUEST - ADMIN ONLY
// ========================================

router.post(
  '/:memberId/cancel',
  authenticateToken,
  requireRole('admin'),
  async (req, res) => {
    try {
      if (!isValidObjectId(req.params.memberId)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid member ID.',
        });
      }

      const database = getDatabase();
      const members = database.collection('members');
      const memberId = new ObjectId(req.params.memberId);
      const member = await members.findOne({
        _id: memberId,
      });

      if (!member) {
        return res.status(404).json({
          success: false,
          message: 'Member not found.',
        });
      }

      const requestedAt = new Date();
      if (!isMembershipActive(member, requestedAt) ||
          member.subscription?.status !== 'active' ||
          member.subscription?.cancellationRequestedAt) {
        return res.status(409).json({
          success: false,
          message: 'Only a currently active membership without an existing cancellation request can be cancelled.',
        });
      }

      const noticeDate = addCalendarMonth(requestedAt);
      const paidThrough = new Date(member.subscription.currentPeriodEnd);
      const effectiveAt = paidThrough > noticeDate ? paidThrough : noticeDate;

      const cancellationResult = await members.updateOne(
        {
          _id: memberId,
          status: 'active',
          'subscription.status': 'active',
          'subscription.currentPeriodEnd': { $eq: member.subscription.currentPeriodEnd, $gt: requestedAt },
          'subscription.cancellationRequestedAt': null,
        },
        {
          $set: {
            status: 'cancellation_scheduled',
            'subscription.status': 'cancellation_scheduled',
            'subscription.cancellationRequestedAt': requestedAt,
            'subscription.cancellationEffectiveAt': effectiveAt,
            'subscription.automaticBillingEnabled': false,
            'subscription.reminderSuppressedAt': requestedAt,
            'subscription.cancellationRequestedBy': 'admin',
            updatedAt: requestedAt,
          },
        }
      );

      if (cancellationResult.modifiedCount !== 1) {
        return res.status(409).json({
          success: false,
          message: 'Membership changed before cancellation could be scheduled. Refresh and try again.',
        });
      }

      return res.json({
        success: true,
        message: 'Cancellation request recorded. Membership remains active until its effective date.',
        cancellationRequestedAt: requestedAt,
        cancellationEffectiveAt: effectiveAt,
      });
    } catch (error) {
      console.error('Membership cancellation error:', error);

      return res.status(500).json({
        success: false,
        message: 'Unable to record cancellation request.',
      });
    }
  }
);


// ========================================
// STAFF MEMBER MAINTENANCE
// ========================================

// Staff may update only operational contact details. Plan, price, payment,
// access-code and subscription fields are deliberately not writable here.
router.patch('/:memberId', authenticateToken, requireRole('admin', 'staff'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.memberId)) {
      return res.status(400).json({ success: false, message: 'Invalid member ID.' });
    }
    const members = getDatabase().collection('members');
    const memberId = new ObjectId(req.params.memberId);
    const current = await members.findOne({ _id: memberId }, { projection: { email: 1, accessCodeUpdatedAt: 1 } });
    if (!current) return res.status(404).json({ success: false, message: 'Member not found.' });
    const { fullName, email, phone } = req.body || {};
    const updates = {};
    if (fullName !== undefined) {
      if (typeof fullName !== 'string' || !fullName.trim() || fullName.trim().length > 120) {
        return res.status(400).json({ success: false, message: 'A valid member name is required.' });
      }
      updates.fullName = fullName.trim();
    }
    if (email !== undefined) {
      if (typeof email !== 'string' || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email.trim())) {
        return res.status(400).json({ success: false, message: 'A valid email address is required.' });
      }
      const normalizedEmail = normalizeMemberEmail(email);
      if (normalizedEmail !== current.email) {
        if (req.user.role !== 'admin') return res.status(403).json({ success: false, message: 'Only an administrator may change a membership login email.' });
        updates.email = normalizedEmail;
        updates.accessCodeUpdatedAt = new Date(Math.max(Date.now(), (current.accessCodeUpdatedAt?.getTime() || 0) + 1));
      }
    }
    if (phone !== undefined) {
      if (typeof phone !== 'string' || !phone.trim() || phone.trim().length > 40) {
        return res.status(400).json({ success: false, message: 'A valid phone number is required.' });
      }
      updates.phone = phone.trim();
    }
    if (!Object.keys(updates).length) {
      return res.status(400).json({ success: false, message: 'No editable member details were provided.' });
    }
    updates.updatedAt = new Date();
    const result = await members.updateOne(
      { _id: memberId, ...(updates.email ? { email: current.email, accessCodeUpdatedAt: current.accessCodeUpdatedAt ?? null } : {}) },
      { $set: updates, ...(updates.email ? { $unset: { accessCodeHash: '', accessCodeExpiresAt: '' } } : {}) }
    );
    if (result.matchedCount !== 1) return res.status(409).json({ success: false, message: 'Membership changed. Refresh the member record and try again.' });
    return res.json({ success: true, message: 'Member details updated.' });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: 'That email address is already assigned to another member.' });
    console.error('Member update error:', error);
    return res.status(500).json({ success: false, message: 'Unable to update member details.' });
  }
});

// Deactivate rather than delete: preserve the member and all payment history.
router.post('/:memberId/deactivate', authenticateToken, requireRole('admin', 'staff'), async (req, res) => {
  try {
    if (!isValidObjectId(req.params.memberId)) {
      return res.status(400).json({ success: false, message: 'Invalid member ID.' });
    }
    const now = new Date();
    const result = await getDatabase().collection('members').updateOne(
      { _id: new ObjectId(req.params.memberId), status: { $ne: 'deactivated' } },
      { $set: {
        status: 'deactivated',
        'subscription.status': 'deactivated',
        deactivatedAt: now,
        deactivatedBy: req.user.id,
        updatedAt: now,
      } }
    );
    if (result.matchedCount !== 1) return res.status(404).json({ success: false, message: 'Member not found or already deactivated.' });
    return res.json({ success: true, message: 'Membership deactivated. The member record and payment history have been retained.' });
  } catch (error) {
    console.error('Member deactivation error:', error);
    return res.status(500).json({ success: false, message: 'Unable to deactivate membership.' });
  }
});

module.exports = router;
