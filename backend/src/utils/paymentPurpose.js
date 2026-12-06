function hasExpectedPaymentPurpose(payment, expectedPurpose) {
  return Boolean(
    payment &&
    (expectedPurpose === 'initial' || expectedPurpose === 'renewal') &&
    payment.purpose === expectedPurpose
  );
}

module.exports = { hasExpectedPaymentPurpose };
