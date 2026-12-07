async function isDatabaseReady(database) {
  if (!database || typeof database.command !== 'function') return false;
  try {
    await database.command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}

module.exports = { isDatabaseReady };
