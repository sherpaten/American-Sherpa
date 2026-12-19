/* global require */
const test = require('node:test');
const assert = require('node:assert/strict');
const { ObjectId } = require('mongodb');
const { restaurantDate, addDays, parseEvent, messageView } = require('../src/routes/memberCommunity');

test('schedule uses New York dates across midnight, year boundaries and daylight-saving time', () => {
  assert.equal(restaurantDate(new Date('2026-12-20T02:00:00Z')), '2026-12-19');
  assert.equal(restaurantDate(new Date('2026-07-05T04:01:00Z')), '2026-07-05');
  assert.equal(addDays('2026-12-29', 6), '2027-01-04');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});

test('event validation rejects impossible dates, invalid time and non-text or long input', () => {
  const today = '2026-12-19';
  const event = { title: ' Jazz Duo ', date: today, time: '19:30', description: ' Live ' };
  assert.deepEqual(parseEvent(event, today), { title: 'Jazz Duo', date: today, time: '19:30', description: 'Live' });
  for (const patch of [{ title: '' }, { title: 'x'.repeat(121) }, { title: {} }, { date: '2027-02-30' },
    { date: '2026-12-18' }, { date: '2028-01-01' }, { time: '24:00' }, { time: '7:00' }, { description: 'x'.repeat(501) }]) {
    assert.equal(parseEvent({ ...event, ...patch }, today), null);
  }
});

test('member message response omits contact and internal administrator fields', () => {
  const doc = { _id: new ObjectId(), subject: 'Question', message: 'Hi', createdAt: new Date(),
    memberName: 'Member', membershipId: 'TEST', email: 'test@example.test', memberId: new ObjectId(),
    reply: { text: 'Reply', adminId: 'private-id', createdAt: new Date() } };
  const view = messageView(doc);
  assert.equal(view.id, doc._id.toString());
  assert.equal(view.reply.text, 'Reply');
  assert.equal(view.reply.adminId, undefined);
  assert.equal(view.email, undefined);
  assert.equal(view.memberId, undefined);
  const adminView = messageView(doc, true);
  assert.equal(adminView.email, doc.email);
  assert.equal(adminView.reply.adminId, undefined);
});
