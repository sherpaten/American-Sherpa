const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { MongoClient } = require('mongodb');

test('membership API acceptance: lifecycle, roles, QR and recovery', {
  skip: process.env.RUN_MONGO_INTEGRATION !== '1',
  timeout: 120000,
}, async (t) => {
  // Only disposable localhost MongoDB and a fake email provider. No live secrets.
  const client = new MongoClient('mongodb://127.0.0.1:27017', { serverSelectionTimeoutMS: 5000 });
  const dbName = 'riptides_acceptance_' + crypto.randomBytes(8).toString('hex');
  const db = client.db(dbName);
  let server;
  const savedEnv = {};
  const values = {
    JWT_SECRET: 'ci-only-membership-secret-at-least-32-bytes',
    BREVO_API_KEY: 'fake-ci-key',
    MEMBERSHIP_EMAIL_FROM: 'RipTides Test <sender@example.test>',
    MEMBERSHIP_CONTACT_EMAIL: 'manager@example.test',
    MEMBERSHIP_PORTAL_URL: 'https://example.test/membership-portal',
  };
  for (const [k,v] of Object.entries(values)) {
    savedEnv[k] = process.env[k]; process.env[k] = v;
  }
  const httpFetch = globalThis.fetch;
  const emails = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
    emails.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ messageId: 'ci-message-' + emails.length }) };
  });
  try {
    await client.connect();
    await db.collection('members').createIndex({email:1},{unique:true});
    await db.collection('members').createIndex({membershipId:1},{unique:true});
    await db.collection('users').createIndex({email:1},{unique:true});
    const databaseModule = require('../src/config/database');
    t.mock.method(databaseModule, 'getDatabase', () => db);
    const app = express();
    app.use(express.json());
    require('../src/membership').mountMembershipRoutes(app);
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = 'http://127.0.0.1:' + server.address().port + '/api';
    async function request(method, path, expected, token, body) {
      const response = await httpFetch(base + path, {
        method,
        headers: { 'Content-Type':'application/json', ...(token ? { Authorization:'Bearer ' + token } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const data = await response.json();
      assert.equal(response.status, expected, method + ' ' + path + ': ' + JSON.stringify(data));
      return data;
    }
    const password = 'CI-test-password-123';
    const passwordHash = await bcrypt.hash(password, 12);
    await db.collection('users').insertOne({email:'admin@example.test',name:'Test Admin',passwordHash,role:'admin',isActive:true});
    const admin = (await request('POST','/auth/login',200,null,{email:'admin@example.test',password})).token;
    const staffCreated = await request('POST','/auth/staff',201,admin,{name:'Test Staff',email:'staff@example.test',password});
    const staff = (await request('POST','/auth/login',200,null,{email:'staff@example.test',password})).token;
    await request('GET','/members/summary',401);
    await request('GET','/members/summary',403,staff);
    await request('GET','/auth/staff',403,staff);
    const plans = await request('GET','/members/plans',200);
    assert.ok(plans.plans.some(p=>p.id==='discount_monthly'));
    const email = 'member@example.test';
    const memberPassword = 'A unique member passphrase';
    const registration = {fullName:'Test Member',email,phone:'2125550100',planId:'discount_monthly',password:memberPassword};
    const registered = await request('POST','/members/register',201,null,registration);
    assert.equal(registered.member.status,'pending');
    assert.equal(registered.member.accessCode,undefined);
    assert.equal(registered.member.hasPassword,true);
    assert.equal(registered.emailNotifications.member,true);
    assert.equal(registered.emailNotifications.management,true);
    assert.equal(emails.length,2);
    assert.ok(emails.some(e => e.textContent.includes('https://example.test/membership-portal')));
    await request('POST','/members/register',409,null,registration);
    const record = await db.collection('members').findOne({email});
    const id = record._id.toString();
    assert.equal(record.accessCodeHash,undefined);
    assert.equal(await bcrypt.compare(memberPassword,record.memberPasswordHash),true);
    const member = await request('POST','/member-portal/access',200,null,{email,password:memberPassword});
    const qrToken = member.member.qrToken;
    assert.ok(qrToken);
    await request('GET','/members',401,member.token);
    await request('GET','/member-portal/me',401,admin);
    // Community routes: authenticated schedule management and private member messaging.
    const { restaurantDate, addDays } = require('../src/routes/memberCommunity');
    const today = restaurantDate();
    const musicPath = '/admin-community/music';
    const memberCommunity = '/member-portal/community';
    const newEvent = { title: 'Test band', date: today, time: '19:30', description: 'Live music' };
    await request('GET', memberCommunity + '/music', 401);
    await request('GET', memberCommunity + '/music', 401, admin);
    await request('POST', musicPath, 403, staff, newEvent);
    await request('POST', musicPath, 401, member.token, newEvent);
    await request('POST', musicPath, 400, admin, { ...newEvent, date: '2025-02-30' });
    const music = (await request('POST', musicPath, 201, admin, newEvent)).event;
    const laterMusic = (await request('POST', musicPath, 201, admin, { ...newEvent, date: addDays(today, 7) })).event;
    assert.equal((await request('GET', memberCommunity + '/music', 200, member.token)).events.length, 1);
    await request('PATCH', musicPath + '/' + music.id, 200, admin, { ...newEvent, title: 'Updated band' });
    assert.equal((await request('GET', memberCommunity + '/music', 200, member.token)).events[0].title, 'Updated band');
    await request('DELETE', musicPath + '/' + music.id, 403, staff);
    await request('DELETE', musicPath + '/' + music.id, 200, admin);
    await request('DELETE', musicPath + '/' + laterMusic.id, 200, admin);
    assert.equal((await request('GET', memberCommunity + '/music', 200, member.token)).events.length, 0);
    await request('POST', memberCommunity + '/messages', 400, member.token, { subject: ' ', message: 'Test' });
    const sent = (await request('POST', memberCommunity + '/messages', 201, member.token, { subject: 'Question', message: 'Hello team', email: 'forged@example.test' })).message;
    assert.equal(sent.email, undefined);
    const otherRecord = await db.collection('members').insertOne({ membershipId: 'CI-OTHER', fullName: 'Other member', email: 'other@example.test', memberPasswordHash: record.memberPasswordHash });
    const jwt = require('jsonwebtoken');
    const otherToken = jwt.sign({ type: 'member', authMethod:'password', accessCodeUpdatedAt: null }, process.env.JWT_SECRET, {
      subject: otherRecord.insertedId.toString(), issuer: 'riptides-membership-api', audience: 'riptides-member-portal', expiresIn: '1h',
    });
    assert.equal((await request('GET', memberCommunity + '/messages', 200, otherToken)).messages.length, 0);
    await request('GET', '/admin-community/messages', 403, staff);
    await request('GET', '/admin-community/messages', 401, member.token);
    const inbox = (await request('GET', '/admin-community/messages', 200, admin)).messages;
    assert.equal(inbox[0].email, email);
    await request('POST', '/admin-community/messages/' + sent.id + '/reply', 403, staff, { text: 'Denied' });
    await request('POST', '/admin-community/messages/' + sent.id + '/reply', 200, admin, { text: 'Thanks for your message.' });
    await request('POST', '/admin-community/messages/' + sent.id + '/reply', 409, admin, { text: 'Duplicate' });
    assert.equal((await request('GET', '/admin-community/messages', 200, admin)).messages.length, 0);
    assert.equal((await request('GET', '/admin-community/messages?status=all', 200, admin)).messages.length, 1);
    const memberMessages = (await request('GET', memberCommunity + '/messages', 200, member.token)).messages;
    assert.equal(memberMessages[0].reply.text, 'Thanks for your message.');
    assert.equal(memberMessages[0].reply.adminId, undefined);
    await db.collection('members').deleteOne({ _id: otherRecord.insertedId });
    const qr = () => request('POST','/members/verify-qr',200,staff,{qrToken});
    await request('POST','/members/verify-qr',401,null,{qrToken});
    await request('POST','/members/verify-qr',401,staff,{qrToken:member.token});
    await request('POST','/members/verify-qr',401,staff,{qrToken:'invalid.signature.value'});
    assert.equal((await qr()).member.isActive,false);
    await request('POST','/members/'+id+'/payments',400,staff,{method:'online'});
    const payment = (await request('POST','/members/'+id+'/payments',201,staff,{method:'cash'})).payment;
    assert.equal(payment.purpose,'initial');
    const payPath = '/members/'+id+'/payments/'+payment.id+'/confirm';
    await request('POST',payPath,403,staff);
    await request('POST','/members/'+id+'/activate',409,admin,{paymentId:payment.id});
    await request('POST',payPath,200,admin);
    await request('POST',payPath,409,admin);
    await request('POST','/members/'+id+'/activate',403,staff,{paymentId:payment.id});
    const activated = await request('POST','/members/'+id+'/activate',200,admin,{paymentId:payment.id});
    await request('POST','/members/'+id+'/activate',409,admin,{paymentId:payment.id});
    assert.equal((await qr()).member.isActive,true);
    const renewal = (await request('POST','/members/'+id+'/payments',201,staff,{method:'card'})).payment;
    assert.equal(renewal.purpose,'renewal');
    await request('POST','/members/'+id+'/payments/'+renewal.id+'/confirm',200,admin);
    await request('POST','/members/'+id+'/renew',403,staff,{paymentId:renewal.id});
    const renewed = await request('POST','/members/'+id+'/renew',200,admin,{paymentId:renewal.id});
    assert.equal(renewed.currentPeriodStart,activated.currentPeriodEnd);
    assert.ok(new Date(renewed.currentPeriodEnd)>new Date(activated.currentPeriodEnd));
    await request('POST','/members/'+id+'/renew',409,admin,{paymentId:renewal.id});
    // Two separate payments may be processed at the same time. Each successful
    // application must add its own month; a stale write must return a conflict.
    const extra = [];
    for (let i = 0; i < 2; i++) {
      const pay = (await request('POST','/members/'+id+'/payments',201,staff,{method:'cash'})).payment;
      await request('POST','/members/'+id+'/payments/'+pay.id+'/confirm',200,admin);
      extra.push(pay.id);
    }
    const concurrent = await Promise.all(extra.map(async paymentId => {
      const response = await httpFetch(base+'/members/'+id+'/renew',{
        method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+admin},
        body:JSON.stringify({paymentId}),
      });
      const data = await response.json();
      assert.ok([200,409].includes(response.status),JSON.stringify(data));
      return {paymentId,status:response.status};
    }));
    for (const result of concurrent) {
      if(result.status===409) await request('POST','/members/'+id+'/renew',200,admin,{paymentId:result.paymentId});
    }
    const {addCalendarMonth} = require('../src/utils/dates');
    const afterConcurrent = await db.collection('members').findOne({_id:record._id});
    assert.equal(afterConcurrent.subscription.currentPeriodEnd.toISOString(),
      addCalendarMonth(addCalendarMonth(new Date(renewed.currentPeriodEnd))).toISOString());
    assert.equal(afterConcurrent.payments.filter(p=>p.appliedAt).length,4);
    await request('POST','/members/'+id+'/access-code',403,staff);
    await request('POST','/member-portal/recover-id/request',200,null,{email});
    const recoveryMessage = emails.find(e=>e.subject.includes('verification code'));
    assert.ok(recoveryMessage);
    const recoveryCode = recoveryMessage.textContent.match(/code is: (\d{6})/)[1];
    const recovered = await request('POST','/member-portal/recover-id/verify',200,null,{email,code:recoveryCode});
    assert.equal(recovered.membershipId,registered.member.membershipId);
    await request('POST','/member-portal/recover-id/verify',400,null,{email,code:recoveryCode});
    await request('POST','/members/'+id+'/cancel',403,staff);
    await request('POST','/member-portal/cancel',200,member.token,{reason:'CI test'});
    await request('POST','/member-portal/cancel',409,member.token);
    assert.equal((await qr()).member.isActive,true);
    await request('POST','/members/'+id+'/cancel/reverse',200,admin);
    const reversed = await db.collection('members').findOne({_id:record._id});
    assert.equal(reversed.subscription.reminderSuppressedAt,null);
    const reset = await request('POST','/members/'+id+'/access-code',200,admin);
    assert.match(reset.setupCode,/^[0-9]{6}$/);
    await request('GET','/member-portal/me',401,member.token);
    await request('POST','/member-portal/setup-password',200,null,{email,code:reset.setupCode,newPassword:memberPassword});
    await request('POST','/member-portal/access',200,null,{email,password:memberPassword});
    await request('POST','/members/'+id+'/deactivate',200,staff);
    assert.equal((await qr()).member.isActive,false);
    const final = await db.collection('members').findOne({_id:record._id});
    assert.equal(final.payments.length,4);
    assert.ok(final.payments.every(p=>p.appliedAt));
    await request('PATCH','/auth/staff/'+staffCreated.staff.id+'/status',200,admin,{isActive:false});
    await request('POST','/members/verify-qr',401,staff,{qrToken});
  } finally {
    if(server) await new Promise(resolve=>{server.close(resolve);server.closeAllConnections?.();});
    await db.dropDatabase().catch(()=>{});
    await client.close();
    for(const [k,v] of Object.entries(savedEnv)) {
      if(v===undefined) delete process.env[k]; else process.env[k]=v;
    }
  }
});
