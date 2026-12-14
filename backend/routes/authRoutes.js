const express = require('express');
const crypto = require('crypto');
const dataStore = require('../dataStore');
const { createSession, requireAuth } = require('../middleware/authentication');

const router = express.Router();

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }
  const users = await dataStore.all('users');
  const user = users.find((u) => u.username === String(username).trim());
  if (!user) return res.status(401).json({ error: 'Invalid username or password.' });

  const h = crypto.createHash('sha256').update(user.salt + '::' + password).digest('hex');
  if (h !== user.passwordHash) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  const token = await createSession(user.id, user.role);
  res.json({
    token,
    user: { username: user.username, role: user.role, id: user.id },
  });
});

// POST /api/auth/logout
router.post('/logout', requireAuth, async (req, res) => {
  await dataStore.remove('sessions', req.session.id);
  res.json({ ok: true });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: { username: req.user.username, role: req.user.role, id: req.user.id } });
});

// POST /api/auth/register (admin can add users)
router.post('/register', requireAuth, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only administrators can create users.' });
  }
  const { username, password, role } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Username and password are required.' });
  const users = await dataStore.all('users');
  if (users.some((u) => u.username === String(username).trim())) {
    return res.status(409).json({ error: 'Username already exists.' });
  }
  const { salt, hash } = dataStore.hashPassword(String(password));
  const user = await dataStore.insert('users', {
    id: dataStore.uid('user'),
    username: String(username).trim(),
    salt,
    passwordHash: hash,
    role: role === 'admin' ? 'admin' : 'employee',
    createdAt: new Date().toISOString(),
  });
  res.status(201).json({ user: { username: user.username, role: user.role, id: user.id } });
});

module.exports = router;
