/* global require, module */
const crypto = require('node:crypto');
const { Buffer } = require('node:buffer');

const CODE_TTL_MS = 10 * 60_000;
const RESEND_MS = 60_000;
const REQUEST_WINDOW_MS = 15 * 60_000;
const MAX_REQUESTS = 3;
const MAX_ATTEMPTS = 5;

function isNewPin(value) {
  return typeof value === 'string' && /^\d{6}$/.test(value) &&
    !/^(\d)\1{5}$/.test(value) &&
    !new Set(['123456', '654321', '012345', '543210', '121212', '112233', '123123', '000123']).has(value);
}

function pinRecoveryHash(secret, memberId, challengeId, email, code) {
  return crypto.createHmac('sha256', secret)
    .update(JSON.stringify(['member-pin-recovery-v1', String(memberId), challengeId, email, code]))
    .digest('hex');
}

function hashesMatch(expected, submitted) {
  if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected)) return false;
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(submitted, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// The unique member _id plus compare-and-swap protects the resend limit even
// across API instances and prevents concurrent requests from replacing a code.
async function issuePinChallenge(collection, member, secret, now = new Date()) {
  const previous = await collection.findOne({ _id: member._id });
  const inWindow = previous?.windowStartedAt > new Date(now.getTime() - REQUEST_WINDOW_MS);
  if (previous?.requestedAt > new Date(now.getTime() - RESEND_MS) ||
      (inWindow && previous.requestCount >= MAX_REQUESTS)) return null;

  const challengeId = crypto.randomUUID();
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const record = {
    _id: member._id, email: member.email, challengeId,
    accessCodeUpdatedAt: member.accessCodeUpdatedAt ?? null,
    codeHash: pinRecoveryHash(secret, member._id, challengeId, member.email, code),
    requestedAt: now, expiresAt: new Date(now.getTime() + CODE_TTL_MS),
    purgeAt: new Date(now.getTime() + 2 * REQUEST_WINDOW_MS),
    windowStartedAt: inWindow ? previous.windowStartedAt : now,
    requestCount: inWindow ? previous.requestCount + 1 : 1,
    attempts: 0, consumedAt: null,
  };
  if (previous) {
    const result = await collection.replaceOne({ _id: member._id, challengeId: previous.challengeId }, record);
    if (result.matchedCount !== 1) return null;
  } else {
    try { await collection.insertOne(record); }
    catch (error) { if (error.code === 11000) return null; throw error; }
  }
  return { challengeId, code };
}

function invalidateChallenge(collection, memberId, challengeId, now = new Date()) {
  return collection.updateOne({ _id: memberId, challengeId, consumedAt: null },
    { $set: { consumedAt: now }, $unset: { codeHash: '' } });
}

// Reserve each attempt atomically. The fifth attempt can still be correct.
function reservePinAttempt(collection, member, now = new Date()) {
  return collection.findOneAndUpdate({
    _id: member._id, email: member.email, accessCodeUpdatedAt: member.accessCodeUpdatedAt ?? null,
    consumedAt: null, expiresAt: { $gt: now }, attempts: { $lt: MAX_ATTEMPTS },
  }, { $inc: { attempts: 1 } }, { returnDocument: 'after' });
}

async function consumePinChallenge(collection, record, now = new Date()) {
  const result = await collection.updateOne({
    _id: record._id, challengeId: record.challengeId, codeHash: record.codeHash,
    consumedAt: null, expiresAt: { $gt: now },
  }, { $set: { consumedAt: now }, $unset: { codeHash: '' } });
  return result.modifiedCount === 1;
}

module.exports = {
  isNewPin, pinRecoveryHash, hashesMatch, issuePinChallenge, invalidateChallenge,
  reservePinAttempt, consumePinChallenge,
};
