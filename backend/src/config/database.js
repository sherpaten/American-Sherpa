const dns = require('node:dns');

dns.setServers(['1.1.1.1', '8.8.8.8']);

const { MongoClient } = require('mongodb');

let client;
let database;
let phoneNormalizationReady = false;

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

    await Promise.all([
      memberAccessAttempts.createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0 }
      ),
      reminderClaims.createIndex(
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
        { phoneNormalized: 1 },
        { unique: true, sparse: true, name: 'unique_member_phone_normalized' }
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
    const membersMissingNormalizedPhone = await members.countDocuments({ phoneNormalized: { $exists: false } });
    phoneNormalizationReady = membersMissingNormalizedPhone === 0;
    if (!phoneNormalizationReady) {
      console.warn(
        `Phone normalization migration required: ${membersMissingNormalizedPhone} member records are not normalized. Phone sign-in and registration will remain unavailable until migration and restart.`
      );
    }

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
    phoneNormalizationReady = false;
  }
}

function isPhoneNormalizationReady() {
  return phoneNormalizationReady;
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
  isPhoneNormalizationReady,
  closeDatabase,
};
