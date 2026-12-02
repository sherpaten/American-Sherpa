const DEFAULT_CONTACT_EMAIL = 'riptides@americansherpatours.com';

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

async function sendMembershipEmail({ to, subject, html, text }) {
  const config = getEmailConfig();

  if (!config.apiKey) {
    throw new Error('Email is not configured: BREVO_API_KEY is missing.');
  }
  if (!config.from) {
    throw new Error('Email is not configured: MEMBERSHIP_EMAIL_FROM is missing.');
  }
  if (!to || !subject || (!html && !text)) {
    throw new Error('Recipient, subject and email content are required.');
  }

  const sender = parseSender(config.from);
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(sender.email)) {
    throw new Error('MEMBERSHIP_EMAIL_FROM must be a valid sender email address.');
  }

  const payload = {
    sender,
    to: (Array.isArray(to) ? to : [to]).map((email) => ({ email })),
    replyTo: { email: config.replyTo },
    subject,
    ...(html ? { htmlContent: html } : {}),
    ...(text ? { textContent: text } : {}),
  };

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': config.apiKey,
      'Content-Type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = result.message || result.code || `Email provider returned HTTP ${response.status}.`;
    throw new Error(`Membership email delivery failed: ${message}`);
  }

  return {
    messageId: result.messageId,
    from: sender.email,
    replyTo: config.replyTo,
  };
}

module.exports = {
  DEFAULT_CONTACT_EMAIL,
  getEmailConfig,
  parseSender,
  sendMembershipEmail,
};
