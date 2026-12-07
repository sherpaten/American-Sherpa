const { getDatabase } = require('../config/database');
const { sendMembershipEmail } = require('./membershipEmail');
const {
  claimReminder,
  markReminderSent,
  markReminderFailed,
} = require('./membershipReminderClaims');

let currentRun = null;
let reminderTimeout = null;
let reminderInterval = null;

function sendUpcomingPaymentReminders() {
  if (currentRun) return currentRun;

  currentRun = (async () => {
    try {
      const now = new Date();
      const windowStart = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      const windowEnd = new Date(windowStart.getTime() + 6 * 60 * 60 * 1000);
      const database = getDatabase();
      const members = database.collection('members');
      const claims = database.collection('membership_reminder_claims');
      const dueMembers = await members.find({
        'subscription.status': 'active',
        'subscription.reminderSuppressedAt': null,
        'subscription.nextBillingDate': { $gte: windowStart, $lt: windowEnd },
      }).toArray();

      for (const member of dueMembers) {
        const dueDate = new Date(member.subscription.nextBillingDate);
        const reminderKey = dueDate.toISOString().slice(0, 10);
        if (member.subscription.lastPaymentReminderFor === reminderKey) continue;

        const claimToken = await claimReminder(claims, {
          memberId: member._id.toString(),
          reminderKey,
          now: new Date(),
        });
        if (!claimToken) continue;

        let delivery;
        try {
          delivery = await sendMembershipEmail({
            to: member.email,
            retryable: false,
            subject: 'Your RipTides membership payment is due in one week',
            text: `Hello ${member.fullName},\n\nThis is a reminder that your next monthly RipTides membership payment of ${member.plan.currency || 'USD'} ${member.plan.monthlyPrice} is due on ${dueDate.toLocaleDateString()}. Please contact ${process.env.MEMBERSHIP_CONTACT_EMAIL || 'riptides@americansherpatours.com'} to arrange payment. This is a reminder only; no automatic payment will be charged.\n\nIf you have already paid, please disregard this message.\n\nRipTides Cocktails & Grill`,
          });
        } catch (emailError) {
          await markReminderFailed(claims, {
            memberId: member._id.toString(),
            reminderKey,
            claimToken,
            error: emailError,
            now: new Date(),
          });
          console.error('Membership payment reminder delivery failed:', member.membershipId, reminderKey, emailError.message);
          continue;
        }

        const markedSent = await markReminderSent(claims, {
          memberId: member._id.toString(),
          reminderKey,
          claimToken,
          messageId: delivery?.messageId,
          now: new Date(),
        });
        if (!markedSent) {
          console.warn('Reminder email was accepted after its claim ownership expired:', member.membershipId, reminderKey);
          continue;
        }
        try {
          await members.updateOne(
            { _id: member._id, 'subscription.status': 'active', 'subscription.lastPaymentReminderFor': { $ne: reminderKey } },
            { $set: { 'subscription.lastPaymentReminderFor': reminderKey, 'subscription.lastPaymentReminderSentAt': new Date() } }
          );
        } catch (memberUpdateError) {
          console.error('Reminder was sent, but member reminder metadata could not be updated:', member.membershipId, reminderKey, memberUpdateError.message);
        }
        console.info('Membership payment reminder sent:', member.membershipId, reminderKey);
      }
    } catch (error) {
      if (/BREVO_API_KEY|MEMBERSHIP_EMAIL_FROM|not configured/i.test(error.message)) {
        console.info('Membership payment reminders are waiting for email provider configuration.');
      } else {
        console.error('Membership reminder job failed:', error);
      }
    } finally {
      currentRun = null;
    }
  })();

  return currentRun;
}

function startMembershipReminderScheduler() {
  if (reminderInterval) return;
  reminderTimeout = setTimeout(sendUpcomingPaymentReminders, 30 * 1000);
  reminderInterval = setInterval(sendUpcomingPaymentReminders, 6 * 60 * 60 * 1000);
}

async function stopMembershipReminderScheduler() {
  if (reminderTimeout) clearTimeout(reminderTimeout);
  if (reminderInterval) clearInterval(reminderInterval);
  reminderTimeout = null;
  reminderInterval = null;
  if (currentRun) await currentRun;
}

module.exports = {
  sendUpcomingPaymentReminders,
  startMembershipReminderScheduler,
  stopMembershipReminderScheduler,
};
