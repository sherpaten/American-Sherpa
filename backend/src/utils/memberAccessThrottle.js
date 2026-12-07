const crypto = require('node:crypto');

const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
const MAX_BACKOFF_MS = 60 * 1000;
const RECORD_TTL_MS = 24 * 60 * 60 * 1000;
const ATTEMPT_LEASE_MS = 30 * 1000;

function createIdentifierKey(identifier, secret) {
  const normalized = identifier.includes('@') ? identifier.trim().toLowerCase() : identifier.trim();
  return crypto.createHmac('sha256', secret).update(`member-access:${normalized}`).digest('hex');
}

function createMemberAccessKey(member, identifier, secret) {
  return createIdentifierKey(member ? `account:${member._id.toString()}` : `unmatched:${identifier}`, secret);
}

function getBackoffMs(failureCount) {
  const safeCount = Math.max(1, Number.isFinite(failureCount) ? Math.floor(failureCount) : 1);
  return Math.min(MAX_BACKOFF_MS, 1000 * (2 ** Math.min(safeCount - 1, 6)));
}

function getRetryAfterSeconds(nextAllowedAt, now = new Date()) {
  const next = new Date(nextAllowedAt).getTime();
  return Number.isFinite(next) ? Math.max(1, Math.ceil((next - now.getTime()) / 1000)) : 1;
}

// Claim before checking the code. A unique _id and the conditional atomic
// upsert make the same member's email and phone attempts share one lease.
async function reserveAccessAttempt(collection, key, now = new Date()) {
  const token = crypto.randomUUID();
  const cutoff = new Date(now.getTime() - THROTTLE_WINDOW_MS);
  const leaseUntil = new Date(now.getTime() + ATTEMPT_LEASE_MS);
  try {
    const record = await collection.findOneAndUpdate(
      {
        _id: key,
        $and: [
          { $or: [{ nextAllowedAt: { $lte: now } }, { nextAllowedAt: { $exists: false } }] },
          { $or: [{ inFlightUntil: { $lte: now } }, { inFlightUntil: { $exists: false } }] },
        ],
      },
      [{
        $set: {
          windowStartedAt: { $cond: [{ $gt: ['$windowStartedAt', cutoff] }, '$windowStartedAt', now] },
          failures: {
            $add: [{ $cond: [{ $gt: ['$windowStartedAt', cutoff] }, { $ifNull: ['$failures', 0] }, 0] }, 1],
          },
          attemptToken: token,
          inFlightUntil: leaseUntil,
          updatedAt: now,
          expiresAt: new Date(now.getTime() + RECORD_TTL_MS),
        },
      }],
      { upsert: true, returnDocument: 'after' }
    );
    if (record) return { allowed: true, token, failures: record.failures };
  } catch (error) {
    // If the key already exists but is blocked, the conditional upsert
    // cannot insert a second record. Treat duplicate-key as a denied attempt.
    if (error.code !== 11000) throw error;
  }
  const blocked = await collection.findOne({ _id: key });
  const until = Math.max(
    now.getTime() + 1000,
    blocked?.nextAllowedAt?.getTime() || 0,
    blocked?.inFlightUntil?.getTime() || 0,
  );
  return { allowed: false, retryAfterSeconds: getRetryAfterSeconds(until, now) };
}

async function finishAccessAttempt(collection, key, attempt, successful, now = new Date()) {
  const ownership = { _id: key, attemptToken: attempt.token };
  if (successful) {
    const result = await collection.deleteOne(ownership);
    return result.deletedCount === 1;
  }
  const result = await collection.updateOne(ownership, {
    $set: { nextAllowedAt: new Date(now.getTime() + getBackoffMs(attempt.failures)), updatedAt: now },
    $unset: { attemptToken: '', inFlightUntil: '' },
  });
  return result.modifiedCount === 1;
}

module.exports = { createIdentifierKey, createMemberAccessKey, getBackoffMs, getRetryAfterSeconds,
  reserveAccessAttempt, finishAccessAttempt, THROTTLE_WINDOW_MS, MAX_BACKOFF_MS };
