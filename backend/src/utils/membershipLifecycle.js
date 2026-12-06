function toValidDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Shared eligibility rule for staff benefit access.
 * Scheduled cancellation remains eligible only until its explicit effective
 * date. Ordinary active memberships require a future paid-through date.
 * Administrative states always deny access.
 */
function isMembershipActive(member, now = new Date()) {
  if (!member || !member.subscription) return false;
  const currentTime = toValidDate(now);
  if (!currentTime) return false;

  if (member.status === 'cancellation_scheduled' &&
      member.subscription.status === 'cancellation_scheduled') {
    const effectiveAt = toValidDate(member.subscription.cancellationEffectiveAt);
    return Boolean(effectiveAt && effectiveAt > currentTime);
  }
  if (member.status !== 'active' || member.subscription.status !== 'active') return false;
  const periodEnd = toValidDate(member.subscription.currentPeriodEnd);
  return Boolean(periodEnd && periodEnd > currentTime);
}

module.exports = { isMembershipActive };
