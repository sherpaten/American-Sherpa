/**
 * Atomically consumes a valid, unexpired recovery code.
 *
 * deleteOne is intentionally used rather than a read-then-delete sequence:
 * only one concurrent request can delete the matching record, so the same
 * one-time code cannot be successfully redeemed twice.
 */
async function consumeRecoveryCode(recoveryCollection, { email, codeHash, now = new Date() }) {
  const result = await recoveryCollection.deleteOne({
    email,
    codeHash,
    expiresAt: { $gt: now },
    attempts: { $lt: 5 },
  });
  return result.deletedCount === 1;
}

module.exports = { consumeRecoveryCode };
