const { connectDatabase, getDatabase, closeDatabase } = require('../src/config/database');
const { normalizePhone } = require('../src/utils/phoneNumbers');

async function migratePhoneNumbers() {
  const apply = process.argv.includes('--apply');
  await connectDatabase();

  try {
    const members = getDatabase().collection('members');
    const records = await members.find({}, {
      projection: { membershipId: 1, phone: 1, phoneNormalized: 1 },
    }).toArray();

    const normalizedRecords = [];
    const invalid = [];
    const byPhone = new Map();

    for (const member of records) {
      let normalized;
      try {
        normalized = normalizePhone(member.phone);
      } catch (error) {
        invalid.push({
          membershipId: member.membershipId || member._id.toString(),
          phone: member.phone ?? null,
          reason: error.message,
        });
        continue;
      }

      const matches = byPhone.get(normalized) || [];
      matches.push({
        membershipId: member.membershipId || member._id.toString(),
        phone: member.phone,
      });
      byPhone.set(normalized, matches);
      normalizedRecords.push({ _id: member._id, normalized });
    }

    const duplicates = [...byPhone.entries()]
      .filter(([, matches]) => matches.length > 1)
      .map(([phoneNormalized, matches]) => ({ phoneNormalized, members: matches }));

    console.log(`Phone normalization scan: ${records.length} member records`);
    console.log(`Valid numbers: ${normalizedRecords.length}`);
    console.log(`Invalid numbers: ${invalid.length}`);
    console.log(`Duplicate normalized numbers: ${duplicates.length}`);

    if (invalid.length) {
      console.error('Invalid phone records require manual correction before migration:');
      console.error(JSON.stringify(invalid, null, 2));
    }
    if (duplicates.length) {
      console.error('Duplicate phone numbers require manual resolution before migration:');
      console.error(JSON.stringify(duplicates, null, 2));
    }

    if (invalid.length || duplicates.length) {
      throw new Error('Migration stopped safely. No member records were changed.');
    }

    if (!apply) {
      console.log('Dry run only. No data was changed. Review the report, then rerun with --apply.');
      return;
    }

    for (const record of normalizedRecords) {
      await members.updateOne(
        { _id: record._id },
        { $set: { phoneNormalized: record.normalized } }
      );
    }

    await members.createIndex(
      { phoneNormalized: 1 },
      { unique: true, sparse: true, name: 'unique_member_phone_normalized' }
    );

    const remaining = await members.countDocuments({ phoneNormalized: { $exists: false } });
    if (remaining !== 0) {
      throw new Error(`Migration verification failed: ${remaining} members remain without normalized phone numbers.`);
    }

    console.log(`Migration complete. Updated ${normalizedRecords.length} member phone numbers and verified the unique index.`);
    console.log('Restart the backend service so phone-based registration and sign-in become available.');
  } finally {
    await closeDatabase();
  }
}

migratePhoneNumbers().catch((error) => {
  console.error('Phone normalization migration failed:', error.message);
  process.exitCode = 1;
});
