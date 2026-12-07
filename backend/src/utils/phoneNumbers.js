function normalizePhone(value) {
  if (typeof value !== 'string') {
    throw new TypeError('Phone number must be provided as text.');
  }

  const input = value.trim();
  if (!input || input.length > 40 || /[A-Za-z]/.test(input)) {
    throw new Error('Enter a valid phone number.');
  }

  let digits;
  if (input.startsWith('+')) {
    digits = input.slice(1).replace(/[\s().-]/g, '');
  } else if (input.startsWith('00')) {
    digits = input.slice(2).replace(/[\s().-]/g, '');
  } else {
    digits = input.replace(/[\s().-]/g, '');
    // RipTides is a US business: accept an unprefixed 10-digit US number
    // and the common 1 + 10-digit US format. Other countries must include
    // their country code with + or 00 to avoid ambiguous local numbers.
    if (/^\d{10}$/.test(digits)) digits = `1${digits}`;
    else if (/^1\d{10}$/.test(digits)) digits = digits;
    else throw new Error('Use a 10-digit US number or include the international country code, such as +44.');
  }

  if (!/^\d{8,15}$/.test(digits) || digits.startsWith('0')) {
    throw new Error('Enter a valid international phone number with 8 to 15 digits.');
  }

  return `+${digits}`;
}

module.exports = { normalizePhone };
