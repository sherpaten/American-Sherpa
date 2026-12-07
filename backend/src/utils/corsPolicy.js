const cors = require('cors');

function normalizeOrigin(value) {
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function createCorsPolicy(values) {
  const allowed = new Set(values.filter(value => typeof value === 'string').map(normalizeOrigin).filter(Boolean));
  const middleware = cors({
    origin(origin, callback) {
      callback(null, Boolean(origin && allowed.has(origin)));
    },
  });

  return (req, res, next) => {
    const origin = req.get('Origin');
    res.vary('Origin');
    if (origin && !allowed.has(origin)) {
      return res.status(403).json({ success: false, message: 'Request origin is not permitted.' });
    }
    return middleware(req, res, next);
  };
}

module.exports = { normalizeOrigin, createCorsPolicy };
