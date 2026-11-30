// =====================================================================
// Minimal administrator authentication.
// The token lives only in an environment variable; no credentials are
// stored in the database or the client bundle. If ADMIN_TOKEN is not
// configured, all admin routes stay disabled (fail closed).
// =====================================================================

const crypto = require('node:crypto');

function createAdminGuard(getToken) {
  return function requireAdmin(req, res, next) {
    const configuredToken = getToken();

    if (!configuredToken) {
      return res.status(503).json({
        error: 'Administrator features are not configured. Set ADMIN_TOKEN on the server.',
      });
    }

    const providedToken =
      typeof req.get === 'function'
        ? req.get('x-admin-token') || ''
        : req.headers?.['x-admin-token'] || '';

    const expected = Buffer.from(String(configuredToken), 'utf8');
    const provided = Buffer.from(String(providedToken), 'utf8');

    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
      return res.status(401).json({ error: 'Administrator token is invalid.' });
    }

    return next();
  };
}

module.exports = { createAdminGuard };
