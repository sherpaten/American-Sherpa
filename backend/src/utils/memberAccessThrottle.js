const crypto = require('node:crypto');

const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
const MAX_BACKOFF_MS = 60 * 1000;
const RECORD_TTL_MS = 24 * 60 * 60 * 1000;

function createIdentifierKey(identifier, secret) {
  const normalized = identifier.includes('@')
    ? identifier.trim().toLowerCase()
    : identifier.trim();
  return crypto.createHmac('sha256', secret)
    .update(`member-access:${normalized}`)
    .digest('hex');
}

function getBackoffMs(failureCount) {
  const safeCount = Math.max(1, Number.isFinite(failureCount) ? Math.floor(failureCount) : 1);
  return Math.min(MAX_BACKOFF_MS, 1000 * (2 ** Math.min(safeCount - 1, 6)));
}

function getRetryAfterSeconds(nextAllowedAt, now = new Date()) {
  const next = nextAllowedAt instanceof Date ? nextAllowedAt.getTime() : new Date(nextAllowedAt).getTime();
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

async function getActiveThrottle(collection, identifierKey, now = new Date()) {
  return collection.findOne({
    _id: identifierKey,
    nextAllowedAt: { $gt: now },
  });
}

/**
 * Increment failures atomically in MongoDB so all Render instances share the
 * same progressive delay. Only an HMAC of the submitted identifier is stored.
 */
async function recordFailedAttempt(collection, identifierKey, now = new Date()) {
  const windowStart = new Date(now.getTime() - THROTTLE_WINDOW_MS);
  const expiresAt = new Date(now.getTime() + RECORD_TTL_MS);
  const result = await collection.findOneAndUpdate(
    { _id: identifierKey },
    [
      {
        $set: {
          windowStartedAt: {
            $cond: [
              { $gt: ['$windowStartedAt', windowStart] },
              '$windowStartedAt',
              now,
            ],
          },
          failures: {
            $add: [
              {
                $cond: [
                  { $gt: ['$windowStartedAt', windowStart] },
                  { $ifNull: ['$failures', 0] },
                  0,
                ],
              },
              1,
            ],
          },
          expiresAt,
          updatedAt: now,
        },
      },
      {
        $set: {
          nextAllowedAt: {
            $dateAdd: {
              startDate: now,
              unit: 'millisecond',
              amount: {
                $min: [
                  MAX_BACKOFF_MS,
                  {
                    $multiply: [
                      1000,
                      {
                        $pow: [
                          2,
                          { $min: [{ $subtract: ['$failures', 1] }, 6] },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    ],
    { upsert: true, returnDocument: 'after' }
  );

  return result;
}

async function clearFailedAttempts(collection, identifierKey) {
  await collection.deleteOne({ _id: identifierKey });
}

module.exports = {
  createIdentifierKey,
  getBackoffMs,
  getRetryAfterSeconds,
  getActiveThrottle,
  recordFailedAttempt,
  clearFailedAttempts,
  THROTTLE_WINDOW_MS,
  MAX_BACKOFF_MS,
};
