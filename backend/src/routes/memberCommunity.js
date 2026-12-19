/* global require, module */
const express = require('express');
const { ObjectId } = require('mongodb');
const { rateLimit } = require('express-rate-limit');
const { getDatabase } = require('../config/database');
const { authenticateToken, requireRole } = require('../middleware/auth');

const EVENTS = 'membership_music_events';
const MESSAGES = 'membership_messages';
const PAGE_SIZE = 20;

function restaurantDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const value = (key) => parts.find((part) => part.type === key).value;
  return value('year') + '-' + value('month') + '-' + value('day');
}

function addDays(date, days) {
  const parsed = new Date(date + 'T00:00:00Z');
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function clean(value, max) {
  return typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
}

function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date + 'T00:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function parseEvent(body, today = restaurantDate()) {
  const title = clean(body?.title, 120);
  const date = clean(body?.date, 10);
  const time = clean(body?.time, 5);
  const description = clean(body?.description ?? '', 500);
  if (!title || !validDate(date) || date < today || date > addDays(today, 366) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
      (body?.description && !description)) return null;
  return { title, date, time, description };
}

function id(value) {
  return typeof value === 'string' && /^[a-f\d]{24}$/i.test(value) ? new ObjectId(value) : null;
}
function pageNumber(value) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= 5000 ? page : 1;
}

function messageView(doc, isAdmin = false) {
  return {
    id: doc._id.toString(),
    subject: doc.subject,
    message: doc.message,
    createdAt: doc.createdAt,
    reply: doc.reply ? { text: doc.reply.text, createdAt: doc.reply.createdAt } : null,
    ...(isAdmin ? { memberName: doc.memberName, membershipId: doc.membershipId, email: doc.email } : {}),
  };
}

function eventView(doc) {
  return { id: doc._id.toString(), title: doc.title, date: doc.date, time: doc.time, description: doc.description };
}

function handle(fn) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { return await fn(req, res); }
    catch (error) {
      console.error('Member community API error:', error.message);
      return res.status(500).json({ success: false, message: 'Unable to complete this request. Please try again.' });
    }
  };
}
function fail(res, status, message) {
  return res.status(status).json({ success: false, message });
}

async function listMessages(res, query, page, isAdmin) {
  const collection = getDatabase().collection(MESSAGES);
  const docs = await collection.find(query).sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE + 1).toArray();
  return res.json({ success: true, messages: docs.slice(0, PAGE_SIZE).map((doc) => messageView(doc, isAdmin)), page, hasMore: docs.length > PAGE_SIZE });
}

function createMemberCommunityRouter(requireMember) {
  const router = express.Router();
  router.use(requireMember);
  const messageLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 5,
    keyGenerator: (req) => req.member._id.toString(),
    standardHeaders: 'draft-8', legacyHeaders: false,
    message: { success: false, message: 'Too many messages. Please try again in 15 minutes.' },
  });

  router.get('/music', handle(async (_req, res) => {
    const today = restaurantDate();
    const through = addDays(today, 6);
    const docs = await getDatabase().collection(EVENTS).find({ date: { $gte: today, $lte: through } })
      .sort({ date: 1, time: 1, _id: 1 }).limit(200).toArray();
    return res.json({ success: true, events: docs.map(eventView), from: today, through });
  }));
  router.get('/messages', handle((req, res) => listMessages(res, { memberId: req.member._id }, pageNumber(req.query.page), false)));
  router.post('/messages', messageLimiter, handle(async (req, res) => {
    const subject = clean(req.body?.subject, 120);
    const message = clean(req.body?.message, 2000);
    if (!subject || !message) return fail(res, 400, 'Enter a subject (1–120 characters) and message (1–2,000 characters).');
    const doc = { memberId: req.member._id, memberName: req.member.fullName, membershipId: req.member.membershipId,
      email: req.member.email, subject, message, createdAt: new Date(), reply: null };
    const { insertedId } = await getDatabase().collection(MESSAGES).insertOne(doc);
    return res.status(201).json({ success: true, message: messageView({ ...doc, _id: insertedId }) });
  }));
  return router;
}

const adminRouter = express.Router();
adminRouter.use(authenticateToken, requireRole('admin'));
adminRouter.get('/music', handle(async (req, res) => {
  const page = pageNumber(req.query.page);
  const docs = await getDatabase().collection(EVENTS).find({ date: { $gte: restaurantDate() } })
    .sort({ date: 1, time: 1, _id: 1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE + 1).toArray();
  return res.json({ success: true, events: docs.slice(0, PAGE_SIZE).map(eventView), page, hasMore: docs.length > PAGE_SIZE });
}));
adminRouter.post('/music', handle(async (req, res) => {
  const event = parseEvent(req.body);
  if (!event) return fail(res, 400, 'Enter an artist/event name, a valid upcoming date (within one year), a start time and optional details.');
  const doc = { ...event, createdAt: new Date(), updatedAt: new Date(), updatedBy: req.user.id };
  const { insertedId } = await getDatabase().collection(EVENTS).insertOne(doc);
  return res.status(201).json({ success: true, event: eventView({ ...doc, _id: insertedId }) });
}));
adminRouter.patch('/music/:id', handle(async (req, res) => {
  const eventId = id(req.params.id);
  const event = parseEvent(req.body);
  if (!eventId || !event) return fail(res, 400, 'Enter a valid event and upcoming date.');
  const result = await getDatabase().collection(EVENTS).updateOne({ _id: eventId }, { $set: { ...event, updatedAt: new Date(), updatedBy: req.user.id } });
  if (!result.matchedCount) return fail(res, 404, 'Event not found.');
  return res.json({ success: true });
}));
adminRouter.delete('/music/:id', handle(async (req, res) => {
  const eventId = id(req.params.id);
  if (!eventId) return fail(res, 400, 'Invalid event.');
  const result = await getDatabase().collection(EVENTS).deleteOne({ _id: eventId });
  if (!result.deletedCount) return fail(res, 404, 'Event not found.');
  return res.json({ success: true });
}));
adminRouter.get('/messages', handle((req, res) => listMessages(res, req.query.status === 'all' ? {} : { reply: null }, pageNumber(req.query.page), true)));
adminRouter.post('/messages/:id/reply', handle(async (req, res) => {
  const messageId = id(req.params.id);
  const text = clean(req.body?.text, 2000);
  if (!messageId || !text) return fail(res, 400, 'Enter a reply (1–2,000 characters).');
  const result = await getDatabase().collection(MESSAGES).updateOne({ _id: messageId, reply: null }, { $set: { reply: { text, createdAt: new Date(), adminId: req.user.id } } });
  if (!result.modifiedCount) return fail(res, 409, 'This message is missing or already answered. Refresh the inbox.');
  return res.json({ success: true });
}));

module.exports = { createMemberCommunityRouter, adminRouter, restaurantDate, addDays, parseEvent, messageView };
