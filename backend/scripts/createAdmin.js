require('dotenv').config();

const bcrypt = require('bcryptjs');
const { connectDatabase, getDatabase, closeDatabase } = require('../src/config/database');

function readAdminConfig() {
  const raw = process.env.RIPTIDES_ADMIN_USERS;
  if (!raw) {
    throw new Error(
      'Set RIPTIDES_ADMIN_USERS to a JSON array of approved admin profiles. ' +
      'Example: [{"name":"Owner Name","email":"owner@example.com","title":"Owner"}].'
    );
  }

  let admins;
  try {
    admins = JSON.parse(raw);
  } catch {
    throw new Error('RIPTIDES_ADMIN_USERS must contain valid JSON.');
  }

  if (!Array.isArray(admins) || admins.length < 1 || admins.length > 10) {
    throw new Error('RIPTIDES_ADMIN_USERS must be an array containing 1 to 10 administrators.');
  }

  const seen = new Set();
  return admins.map((admin, index) => {
    const name = typeof admin?.name === 'string' ? admin.name.trim() : '';
    const email = typeof admin?.email === 'string' ? admin.email.trim().toLowerCase() : '';
    const title = typeof admin?.title === 'string' && admin.title.trim()
      ? admin.title.trim()
      : 'Administrator';

    if (!name || name.length > 100) {
      throw new Error('Administrator ' + (index + 1) + ' must have a name of 1 to 100 characters.');
    }
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || email.length > 254) {
      throw new Error('Administrator ' + (index + 1) + ' must have a valid email address.');
    }
    if (seen.has(email)) {
      throw new Error('Duplicate administrator email in RIPTIDES_ADMIN_USERS: ' + email);
    }
    seen.add(email);
    return { name, email, title };
  });
}

function askPassword(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
      reject(new Error('Run this script in an interactive terminal so passwords are not echoed.'));
      return;
    }

    process.stdout.write(question);
    let password = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    function onData(char) {
      if (char === '\\u0003') {
        stdin.setRawMode(false);
        stdin.pause();
        process.stdout.write('\\n');
        stdin.removeListener('data', onData);
        reject(new Error('Setup cancelled.'));
        return;
      }
      if (char === '\\r' || char === '\\n') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\\n');
        resolve(password);
        return;
      }
      if (char === '\\u0008' || char === '\\u007f') {
        password = password.slice(0, -1);
        return;
      }
      password += char;
    }

    stdin.on('data', onData);
  });
}

async function main() {
  let connected = false;

  try {
    const admins = readAdminConfig();
    console.log('\\n=== RipTides administrator bootstrap ===\\n');
    console.log('Approved administrator profiles:');
    for (const admin of admins) console.log('- ' + admin.name + ' <' + admin.email + '> — ' + admin.title);
    console.log('\\nPasswords are entered privately and are never printed.\\n');

    await connectDatabase();
    connected = true;

    const users = getDatabase().collection('users');
    const existingCount = await users.countDocuments({});
    if (existingCount !== 0) {
      throw new Error(
        'Safety stop: the users collection already contains ' + existingCount +
        ' account(s). No accounts were created. Use the existing Admin dashboard to add staff, ' +
        'or review the database with the owner before any bootstrap operation.'
      );
    }

    await users.createIndex({ email: 1 }, { unique: true });

    const records = [];
    for (const admin of admins) {
      console.log('\\n' + admin.name + ' — ' + admin.title);
      const password = await askPassword('Set initial password (minimum 12 characters): ');
      const confirm = await askPassword('Confirm initial password: ');

      if (password.length < 12) {
        throw new Error('Password for ' + admin.email + ' must be at least 12 characters.');
      }
      if (password !== confirm) {
        throw new Error('Passwords for ' + admin.email + ' do not match.');
      }

      records.push({
        name: admin.name,
        email: admin.email,
        jobTitle: admin.title,
        passwordHash: await bcrypt.hash(password, 12),
        role: 'admin',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      console.log('Password accepted.');
    }

    const result = await users.insertMany(records, { ordered: true });
    console.log('\\nSuccess: created ' + result.insertedCount + ' administrator account(s).');
    console.log('No passwords or password hashes were displayed.');
    console.log('After the first administrator signs in, create additional Staff accounts through the Admin dashboard.');
  } catch (error) {
    console.error('\\nAdministrator setup stopped:', error.message);
    process.exitCode = 1;
  } finally {
    if (connected && typeof closeDatabase === 'function') {
      await closeDatabase();
    }
  }
}

main();
