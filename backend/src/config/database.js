const dns = require('node:dns');

dns.setServers(['1.1.1.1', '8.8.8.8']);

const { MongoClient } = require('mongodb');

let client;
let database;

async function connectDatabase() {
  try {
    const uri = process.env.MONGODB_URI;

    if (!uri) {
      throw new Error('MONGODB_URI is missing from environment variables.');
    }

    client = new MongoClient(uri);

    await client.connect();

    database = client.db('riptides_membership');

    const members = database.collection('members');
    const users = database.collection('users');
    const memberAccessAttempts = database.collection('member_access_attempts');
    const reminderClaims = database.collection('membership_reminder_claims');
    const emailOutbox = database.collection('membership_email_outbox');

    await Promise.all([
      database.collection('member_pin_recovery').createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
      database.collection('member_password_recovery').createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
      database.collection('membership_music_events').createIndex({ date: 1, time: 1, _id: 1 }),
      database.collection('membership_messages').createIndex({ memberId: 1, createdAt: -1, _id: -1 }),
      database.collection('membership_messages').createIndex({ createdAt: -1, _id: -1 }),
      memberAccessAttempts.createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0 }
      ),
      reminderClaims.createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0 }
      ),
      emailOutbox.createIndex(
        { status: 1, nextAttemptAt: 1 }
      ),
      emailOutbox.createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0 }
      ),
      members.createIndex(
        { membershipId: 1 },
        { unique: true }
      ),
      members.createIndex(
        { email: 1 },
        { unique: true }
      ),
      members.createIndex(
        { status: 1, createdAt: -1 }
      ),
      users.createIndex(
        { email: 1 },
        { unique: true }
      ),
    ]);

    await database.command({ ping: 1 });

    console.log('MongoDB connected successfully.');

    return database;
  } catch (error) {
    console.error('MongoDB connection failed:', error.message);
    throw error;
  }
}

async function closeDatabase() {
  if (client) {
    await client.close();
    client = null;
    database = null;
  }
}

function getDatabase() {
  if (!database) {
    throw new Error('Database has not been connected yet.');
  }

  return database;
}

module.exports = {
  connectDatabase,
  getDatabase,
  closeDatabase,
};
