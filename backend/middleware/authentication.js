/**
 * Session-based auth middleware.
 * Tokens are stored in the sessions collection; the client sends
 * "X-Session-Token" on each request.
 *
 * Async because the data layer (JSON files locally, Firestore in the cloud)
 * is async. Express >= 4.19 forwards rejected promises to the error handler.
 */
const crypto = require('crypto');
const dataStore = require('../dataStore');

async function createSession(userId, role) {
  const token = crypto.randomBytes(24).toString('hex');
  await dataStore.insert('sessions', {
    id: token,
    userId,
    role,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
  });
  return token;
}

async function getSession(req) {
  // Header is preferred; ?token= is a fallback so ordinary links (e.g. the
  // cross-origin "View original" button on a Firebase-hosted frontend) work
  // without custom headers.
  const token = ((req.get('x-session-token') || (req.query && req.query.token) || '')).trim();
  if (!token) return null;
  const sessions = await dataStore.all('sessions');
  const s = sessions.find((x) => x.id === token);
  if (!s) return null;
  if (new Date(s.expiresAt) < new Date()) return null;
  return s;
}

async function requireAuth(req, res, next) {
  try {
    const session = await getSession(req);
    if (!session) {
      return res.status(401).json({ error: 'Not authenticated. Please log in.' });
    }
    const users = await dataStore.all('users');
    const user = users.find((u) => u.id === session.userId);
    if (!user) {
      return res.status(401).json({ error: 'Session user no longer exists.' });
    }
    req.user = user;
    req.session = session;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator access required.' });
    }
    next();
  });
}

module.exports = { createSession, getSession, requireAuth, requireAdmin };
