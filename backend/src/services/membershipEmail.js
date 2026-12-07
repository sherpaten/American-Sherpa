const crypto = require('node:crypto');
const { getDatabase } = require('../config/database');
const { getJwtSecret } = require('../utils/tokens');

const DEFAULT_CONTACT_EMAIL = 'riptides@americansherpatours.com';
const MAX_ATTEMPTS = 3;
const OUTBOX_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const CLAIM_LEASE_MS = 5 * 60 * 1000;

function getEmailConfig() {
  return {
    apiKey: process.env.BREVO_API_KEY,
    from: process.env.MEMBERSHIP_EMAIL_FROM,
    replyTo: process.env.MEMBERSHIP_CONTACT_EMAIL || DEFAULT_CONTACT_EMAIL,
  };
}

function parseSender(value) {
  const match = /^\s*(.*?)\s*<([^<>]+)>\s*$/.exec(value || '');
  if (match) {
    return { name: match[1].replace(/^["']|["']$/g, '').trim() || 'RipTides Membership', email: match[2].trim() };
  }
  return { name: 'RipTides Membership', email: (value || '').trim() };
}

function getEncryptionKey() {
  return crypto.createHash('sha256')
    .update(getJwtSecret())
    .update('riptides-membership-email-outbox-v1')
    .digest();
}

function encryptPayload(payload) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  return {
    version: 1,
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    data: encrypted.toString('base64'),
  };
}

function decryptPayload(encryptedPayload) {
  if (encryptedPayload?.version !== 1) throw new Error('Unsupported email outbox payload version.');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(encryptedPayload.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(encryptedPayload.authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedPayload.data, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8'));
}

function getRetryDelayMs(attempts) {
  return attempts <= 1 ? 5 * 60 * 1000 : 30 * 60 * 1000;
}

async function sendToBrevo(payload) {
  const config = getEmailConfig();
  if (!config.apiKey) {
    const error = new Error('Email is not configured: BREVO_API_KEY is missing.');
    error.retryable = true;
    throw error;
  }
  if (!config.from) {
    const error = new Error('Email is not configured: MEMBERSHIP_EMAIL_FROM is missing.');
    error.retryable = true;
    throw error;
  }

  const sender = parseSender(config.from);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender.email)) {
    const error = new Error('MEMBERSHIP_EMAIL_FROM must be a valid sender email address.');
    error.retryable = true;
    throw error;
  }

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': config.apiKey,
      'Content-Type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      sender,
      to: payload.to.map((email) => ({ email })),
      replyTo: { email: config.replyTo },
      subject: payload.subject,
      ...(payload.html ? { htmlContent: payload.html } : {}),
      ...(payload.text ? { textContent: payload.text } : {}),
    }),
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = result.message || result.code || `Email provider returned HTTP ${response.status}.`;
    const error = new Error(`Membership email delivery failed: ${message}`);
    error.retryable = [401, 403, 429].includes(response.status) || response.status >= 500;
    throw error;
  }

  return {
    messageId: result.messageId,
    from: sender.email,
    replyTo: config.replyTo,
  };
}

async function claimOutboxRecord(collection, id, now = new Date()) {
  const claimToken = crypto.randomUUID();
  const result = await collection.updateOne(
    {
      _id: id,
      attempts: { $lt: MAX_ATTEMPTS },
      $or: [
        { status: 'queued', retryable: true, nextAttemptAt: { $lte: now } },
        { status: 'failed', retryable: true, nextAttemptAt: { $lte: now } },
        { status: 'sending', retryable: true, leaseUntil: { $lte: now } },
      ],
    },
    {
      $set: {
        status: 'sending',
        claimToken,
        leaseUntil: new Date(now.getTime() + CLAIM_LEASE_MS),
        lastAttemptAt: now,
        updatedAt: now,
      },
      $inc: { attempts: 1 },
    }
  );
  if (result.modifiedCount !== 1) return null;
  return { claimToken, record: await collection.findOne({ _id: id, claimToken }) };
}

async function deliverOutboxRecord(collection, id) {
  const claimed = await claimOutboxRecord(collection, id);
  if (!claimed) return null;
  const { claimToken, record } = claimed;

  try {
    let payload;
    try {
      payload = decryptPayload(record.encryptedPayload);
    } catch (decryptError) {
      decryptError.retryable = false;
      throw decryptError;
    }
    const delivery = await sendToBrevo(payload);
    const now = new Date();
    await collection.updateOne(
      { _id: id, status: 'sending', claimToken },
      {
        $set: {
          status: 'sent',
          retryable: false,
          providerMessageId: delivery.messageId || null,
          from: delivery.from,
          replyTo: delivery.replyTo,
          sentAt: now,
          updatedAt: now,
        },
        $unset: { leaseUntil: '', claimToken: '', nextAttemptAt: '', lastError: '' },
      }
    );
    return { ...delivery, trackingId: id.toString() };
  } catch (error) {
    const now = new Date();
    const retryable = record.retryable && error.retryable !== false && record.attempts < MAX_ATTEMPTS;
    await collection.updateOne(
      { _id: id, status: 'sending', claimToken },
      {
        $set: {
          status: 'failed',
          retryable,
          nextAttemptAt: retryable ? new Date(now.getTime() + getRetryDelayMs(record.attempts)) : null,
          lastError: String(error.message || error).slice(0, 500),
          updatedAt: now,
        },
        $unset: { leaseUntil: '', claimToken: '' },
      }
    );
    throw error;
  }
}

async function sendMembershipEmail({ to, subject, html, text, retryable = true }) {
  if (!to || !subject || (!html && !text)) {
    throw new Error('Recipient, subject and email content are required.');
  }

  const recipients = (Array.isArray(to) ? to : [to]).map((email) => String(email).trim().toLowerCase());
  if (!recipients.length || recipients.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new Error('A valid recipient email address is required.');
  }

  const now = new Date();
  const outbox = getDatabase().collection('membership_email_outbox');
  const encryptedPayload = encryptPayload({ to: recipients, subject, html, text });
  const inserted = await outbox.insertOne({
    to: recipients,
    subject,
    encryptedPayload,
    status: 'queued',
    retryable: retryable !== false,
    attempts: 0,
    maxAttempts: MAX_ATTEMPTS,
    nextAttemptAt: now,
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(now.getTime() + OUTBOX_TTL_MS),
  });

  return deliverOutboxRecord(outbox, inserted.insertedId);
}

let currentRetryPromise = null;
let emailRetryTimeout = null;
let emailRetryInterval = null;

function retryMembershipEmailOutbox() {
  if (currentRetryPromise) return currentRetryPromise;
  currentRetryPromise = (async () => {
  try {
    const now = new Date();
    const outbox = getDatabase().collection('membership_email_outbox');
    await outbox.updateMany(
      {
        status: 'sending',
        leaseUntil: { $lte: now },
        $or: [{ retryable: false }, { attempts: { $gte: MAX_ATTEMPTS } }],
      },
      { $set: { status: 'failed', retryable: false, nextAttemptAt: null, lastError: 'Final delivery attempt lease expired before status could be confirmed.', updatedAt: now }, $unset: { leaseUntil: '', claimToken: '' } }
    );

    const due = await outbox.find({
      attempts: { $lt: MAX_ATTEMPTS },
      $or: [
        { status: 'queued', retryable: true, nextAttemptAt: { $lte: now } },
        { status: 'failed', retryable: true, nextAttemptAt: { $lte: now } },
        { status: 'sending', retryable: true, leaseUntil: { $lte: now } },
      ],
    }).sort({ nextAttemptAt: 1 }).limit(20).toArray();

    for (const record of due) {
      try {
        await deliverOutboxRecord(outbox, record._id);
      } catch (error) {
        console.warn('Membership email outbox retry failed:', record._id.toString(), error.message);
      }
    }
  } catch (error) {
    console.error('Membership email outbox scheduler failed:', error);
  } finally {
    currentRetryPromise = null;
  }
  })();
  return currentRetryPromise;
}

function startMembershipEmailRetryScheduler() {
  if (emailRetryInterval) return;
  emailRetryTimeout = setTimeout(retryMembershipEmailOutbox, 30 * 1000);
  emailRetryInterval = setInterval(retryMembershipEmailOutbox, 5 * 60 * 1000);
}

async function stopMembershipEmailRetryScheduler() {
  if (emailRetryTimeout) clearTimeout(emailRetryTimeout);
  if (emailRetryInterval) clearInterval(emailRetryInterval);
  emailRetryTimeout = null;
  emailRetryInterval = null;
  if (currentRetryPromise) await currentRetryPromise;
}

module.exports = {
  DEFAULT_CONTACT_EMAIL,
  getEmailConfig,
  parseSender,
  sendMembershipEmail,
  encryptPayload,
  decryptPayload,
  getRetryDelayMs,
  retryMembershipEmailOutbox,
  startMembershipEmailRetryScheduler,
  stopMembershipEmailRetryScheduler,
  MAX_ATTEMPTS,
};
