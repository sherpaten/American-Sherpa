const crypto = require('node:crypto');

const CLAIM_LEASE_MS = 15 * 60 * 1000;
const RETRY_DELAY_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const CLAIM_TTL_MS = 90 * 24 * 60 * 60 * 1000;

function getReminderClaimId(memberId, reminderKey) {
  return `${memberId}:${reminderKey}`;
}

/**
 * Atomically claim one member/date reminder across all backend instances.
 * Returns a per-claim token, or null when another worker owns/already sent it.
 */
async function claimReminder(collection, {
  memberId,
  reminderKey,
  now = new Date(),
  leaseMs = CLAIM_LEASE_MS,
}) {
  const _id = getReminderClaimId(memberId, reminderKey);
  const claimToken = crypto.randomUUID();
  const leaseUntil = new Date(now.getTime() + leaseMs);
  const expiresAt = new Date(now.getTime() + CLAIM_TTL_MS);

  const reclaimed = await collection.updateOne(
    {
      _id,
      attempts: { $lt: MAX_ATTEMPTS },
      $or: [
        { status: 'sending', leaseUntil: { $lte: now } },
        { status: 'failed', retryAfter: { $lte: now } },
      ],
    },
    {
      $set: {
        status: 'sending',
        claimToken,
        leaseUntil,
        updatedAt: now,
        expiresAt,
      },
      $inc: { attempts: 1 },
      $unset: { retryAfter: '' },
    }
  );

  if (reclaimed.modifiedCount === 1) return claimToken;

  try {
    await collection.insertOne({
      _id,
      memberId,
      reminderKey,
      status: 'sending',
      claimToken,
      attempts: 1,
      leaseUntil,
      createdAt: now,
      updatedAt: now,
      expiresAt,
    });
    return claimToken;
  } catch (error) {
    if (error.code === 11000) return null;
    throw error;
  }
}

async function markReminderSent(collection, {
  memberId,
  reminderKey,
  claimToken,
  messageId,
  now = new Date(),
}) {
  const result = await collection.updateOne(
    {
      _id: getReminderClaimId(memberId, reminderKey),
      status: 'sending',
      claimToken,
    },
    {
      $set: {
        status: 'sent',
        sentAt: now,
        providerMessageId: messageId || null,
        updatedAt: now,
      },
      $unset: { leaseUntil: '', retryAfter: '', lastError: '' },
    }
  );
  return result.modifiedCount === 1;
}

async function markReminderFailed(collection, {
  memberId,
  reminderKey,
  claimToken,
  error,
  now = new Date(),
}) {
  const result = await collection.updateOne(
    {
      _id: getReminderClaimId(memberId, reminderKey),
      status: 'sending',
      claimToken,
    },
    {
      $set: {
        status: 'failed',
        retryAfter: new Date(now.getTime() + RETRY_DELAY_MS),
        lastError: String(error?.message || error || 'Unknown email error').slice(0, 500),
        updatedAt: now,
      },
      $unset: { leaseUntil: '' },
    }
  );
  return result.modifiedCount === 1;
}

module.exports = {
  claimReminder,
  markReminderSent,
  markReminderFailed,
  getReminderClaimId,
  CLAIM_LEASE_MS,
  RETRY_DELAY_MS,
  MAX_ATTEMPTS,
  CLAIM_TTL_MS,
};
