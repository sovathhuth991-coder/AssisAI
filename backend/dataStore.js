const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config');

const COLLECTIONS = [
  'users',
  'documents',
  'document_chunks',
  'conversations',
  'feedback',
  'sessions',
  'ai_settings',
  'audit_log',
];

function uid(prefix) {
  return (prefix || '') + '-' + crypto.randomBytes(6).toString('hex');
}

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const h = crypto.createHash('sha256').update(s + '::' + password).digest('hex');
  return { salt: s, hash: h };
}

function knownCollection(name) {
  if (!COLLECTIONS.includes(name)) throw new Error('Unknown collection: ' + name);
}

let _adapter = null;

function makeLocal() {
  const dir = path.join(__dirname, '..', 'database');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const fileFor = (name) => path.join(dir, name + '.json');
  const ensureFile = (name) => {
    if (!fs.existsSync(fileFor(name))) fs.writeFileSync(fileFor(name), '[]', 'utf8');
  };
  const load = (name) => {
    ensureFile(name);
    try { return JSON.parse(fs.readFileSync(fileFor(name), 'utf8')); } catch { return []; }
  };
  const save = (name, data) => {
    ensureFile(name);
    fs.writeFileSync(fileFor(name), JSON.stringify(data, null, 2), 'utf8');
  };
  return {
    name: 'local',
    async all(name) { knownCollection(name); return load(name); },
    async insert(name, item) { knownCollection(name); const d = load(name); d.push(item); save(name, d); return item; },
    async update(name, id, patch) { knownCollection(name); const d = load(name); const i = d.findIndex((x) => x.id === id); if (i === -1) return null; d[i] = { ...d[i], ...patch, id }; save(name, d); return d[i]; },
    async remove(name, id) { knownCollection(name); const d = load(name); const i = d.findIndex((x) => x.id === id); if (i === -1) return false; d.splice(i, 1); save(name, d); return true; },
    async removeWhere(name, predicate) { knownCollection(name); const d = load(name); const keep = d.filter((x) => !predicate(x)); const removed = d.length - keep.length; save(name, keep); return removed; },
  };
}

async function makeCloudAdapter() {
  const { Firestore } = require('@google-cloud/firestore');

  // Support passing Firebase service-account JSON via env var (for Render / cloud hosts)
  let firestoreOptions = { projectId: config.firestoreProject || undefined };
  const saJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  console.log('[db] FIREBASE_SERVICE_ACCOUNT found:', !!saJson);
  if (saJson) {
    try {
      const sa = JSON.parse(saJson);
      firestoreOptions.credentials = { client_email: sa.client_email, private_key: sa.private_key };
      firestoreOptions.projectId = sa.project_id || firestoreOptions.projectId;
    } catch (e) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT env var is not valid JSON: ' + e.message);
    }
  }

  const db = new Firestore(firestoreOptions);
  // Firestore rejects undefined values; drop them instead of erroring.
  const SET_OPTS = { ignoreUndefinedProperties: true };
  return {
    name: 'firestore',
    async all(name) { knownCollection(name); const snap = await db.collection(name).get(); return snap.docs.map((d) => ({ ...d.data(), id: d.id })); },
    async insert(name, item) { knownCollection(name); const { id, ...data } = item; await db.collection(name).doc(id).set(data, SET_OPTS); return { id, ...data }; },
    async update(name, id, patch) { knownCollection(name); const ref = db.collection(name).doc(id); await ref.set(patch, { merge: true, ignoreUndefinedProperties: true }); const snap = await ref.get(); return snap.exists ? { ...snap.data(), id: snap.id } : null; },
    async remove(name, id) { knownCollection(name); const ref = db.collection(name).doc(id); const snap = await ref.get(); if (!snap.exists) return false; await ref.delete(); return true; },
    async removeWhere(name, predicate) { knownCollection(name); const items = await this.all(name); const doomed = items.filter((x) => predicate(x)); if (doomed.length === 0) return 0; const batch = db.batch(); for (const item of doomed) batch.delete(db.collection(name).doc(item.id)); await batch.commit(); return doomed.length; },
  };
}

async function init() {
  _adapter = config.cloud ? await makeCloudAdapter() : makeLocal();
  return _adapter;
}

module.exports = {
  uid,
  hashPassword,
  init,
  all: async (name) => (await init()).all(name),
  insert: async (name, item) => (await init()).insert(name, item),
  update: async (name, id, patch) => (await init()).update(name, id, patch),
  remove: async (name, id) => (await init()).remove(name, id),
  removeWhere: async (name, predicate) => (await init()).removeWhere(name, predicate),
  async seedUsers() {
    const users = await this.all('users');
    if (users.length > 0) return users;
    const mk = (username, password, role) => { const { salt, hash } = hashPassword(password); return { id: uid('user'), username, salt, passwordHash: hash, role, createdAt: new Date().toISOString() }; };
    await this.insert('users', mk('admin', 'admin123', 'admin'));
    await this.insert('users', mk('employee', 'employee123', 'employee'));
    return await this.all('users');
  },
  async getAiSettings(userId) { const item = (await this.all('ai_settings')).find((s) => s.userId === userId); return item || null; },
  async saveAiSettings(userId, settings) {
    const existing = (await this.all('ai_settings')).find((s) => s.userId === userId);
    const clean = { userId, apiKey: String(settings.apiKey || '').trim(), baseUrl: String(settings.baseUrl || '').trim().replace(/\/+$/, ''), model: String(settings.model || '').trim(), temperature: settings.temperature !== undefined ? Number(settings.temperature) : config.llm.temperature, updatedAt: new Date().toISOString() };
    if (existing) return await this.update('ai_settings', existing.id, clean);
    const item = { id: uid('aisetting'), ...clean };
    await this.insert('ai_settings', item);
    return item;
  },
};