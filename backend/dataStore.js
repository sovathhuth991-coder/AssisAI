/**
 * Data layer facade.
 *
 * Local mode (default): JSON files in ../database (the original behavior).
 * Cloud mode (CLOUD=true): Google Cloud Firestore.
 *
 * All methods are async so both adapters share one interface:
 *   all(name), insert(name, item), update(name, id, patch),
 *   remove(name, id), removeWhere(name, predicate), seedUsers(),
 *   getAiSettings(userId), saveAiSettings(userId, settings)
 */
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
];

function uid(prefix) {
  return (prefix || '') + '-' + crypto.randomBytes(6).toString('hex');
}

/** Salted SHA-256 password hashing (demo-grade, not for production). */
function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(s + '::' + password).digest('hex');
  return { salt: s, hash };
}

function knownCollection(name) {
  if (!COLLECTIONS.includes(name)) throw new Error('Unknown collection: ' + name);
}

// ---------------------------------------------------------------- local ---

function makeLocalAdapter() {
  const DB_DIR = path.join(__dirname, '..', 'database');
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });

  const fileFor = (name) => path.join(DB_DIR, name + '.json');
  const ensureFile = (name) => {
    if (!fs.existsSync(fileFor(name))) fs.writeFileSync(fileFor(name), '[]', 'utf8');
  };
  const load = (name) => {
    ensureFile(name);
    try {
      return JSON.parse(fs.readFileSync(fileFor(name), 'utf8'));
    } catch {
      return [];
    }
  };
  const save = (name, data) => {
    ensureFile(name);
    fs.writeFileSync(fileFor(name), JSON.stringify(data, null, 2), 'utf8');
  };

  const P = (v) => Promise.resolve(v);
  return {
    name: 'local',
    all: (name) => {
      knownCollection(name);
      return P(load(name));
    },
    insert: (name, item) => {
      knownCollection(name);
      const data = load(name);
      data.push(item);
      save(name, data);
      return P(item);
    },
    update: (name, id, patch) => {
      knownCollection(name);
      const data = load(name);
      const idx = data.findIndex((x) => x.id === id);
      if (idx === -1) return P(null);
      data[idx] = { ...data[idx], ...patch, id };
      save(name, data);
      return P(data[idx]);
    },
    remove: (name, id) => {
      knownCollection(name);
      const data = load(name);
      const idx = data.findIndex((x) => x.id === id);
      if (idx === -1) return P(false);
      data.splice(idx, 1);
      save(name, data);
      return P(true);
    },
    removeWhere: (name, predicate) => {
      knownCollection(name);
      const data = load(name);
      const keep = data.filter((x) => !predicate(x));
      const removed = data.length - keep.length;
      save(name, keep);
      return P(removed);
    },
  };
}

// ----------------------------------------------------------------- cloud ---

function makeCloudAdapter() {
  let Firestore;
  try {
    ({ Firestore } = require('@google-cloud/firestore'));
  } catch {
    throw new Error('@google-cloud/firestore is not installed. Run "npm install".');
  }
  const db = new Firestore({ projectId: config.firestoreProject || undefined });

  const all = async (name) => {
    knownCollection(name);
    const snap = await db.collection(name).get();
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  };

  const insert = async (name, item) => {
    knownCollection(name);
    const { id, ...data } = item;
    await db.collection(name).doc(id).set(data);
    return item;
  };

  const update = async (name, id, patch) => {
    knownCollection(name);
    const clean = {};
    for (const [k, v] of Object.entries(patch)) clean[k] = v;
    const ref = db.collection(name).doc(id);
    await ref.set(clean, { merge: true });
    const snap = await ref.get();
    return snap.exists ? { ...snap.data(), id: snap.id } : null;
  };

  const remove = async (name, id) => {
    knownCollection(name);
    const ref = db.collection(name).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return false;
    await ref.delete();
    return true;
  };

  const removeWhere = async (name, predicate) => {
    knownCollection(name);
    const items = await all(name);
    const doomed = items.filter((x) => predicate(x));
    if (doomed.length === 0) return 0;
    const batch = db.batch();
    for (const item of doomed.slice(0, 400)) {
      batch.delete(db.collection(name).doc(item.id));
    }
    await batch.commit();
    return doomed.length;
  };

  return { name: 'firestore', all, insert, update, remove, removeWhere };
}

// ----------------------------------------------------------------- facade ---

let _adapter = null;

function init() {
  if (_adapter) return _adapter;
  _adapter = config.cloud ? makeCloudAdapter() : makeLocalAdapter();
  return _adapter;
}

/** Synchronous access — local mode only. Cloud mode throws (init first). */
function syncAdapter() {
  if (config.cloud) throw new Error('Cloud mode: call dataStore.init() before sync access.');
  return init();
}

module.exports = {
  init,
  syncAdapter,
  uid,
  hashPassword,
  // async API
  all: async (name) => init().all(name),
  insert: async (name, item) => init().insert(name, item),
  update: async (name, id, patch) => init().update(name, id, patch),
  remove: async (name, id) => init().remove(name, id),
  removeWhere: async (name, predicate) => init().removeWhere(name, predicate),

  // seed default users on first run (local or cloud)
  async seedUsers() {
    const users = await this.all('users');
    if (users.length > 0) return users;
    const mk = (username, password, role) => {
      const { salt, hash } = hashPassword(password);
      return {
        id: uid('user'),
        username,
        salt,
        passwordHash: hash,
        role,
        createdAt: new Date().toISOString(),
      };
    };
    await this.insert('users', mk('admin', 'admin123', 'admin'));
    await this.insert('users', mk('employee', 'employee123', 'employee'));
    return this.all('users');
  },

  // per-user AI settings (bring-your-own API / local AI)
  async getAiSettings(userId) {
    const item = (await this.all('ai_settings')).find((s) => s.userId === userId);
    return item || null;
  },
  async saveAiSettings(userId, settings) {
    const existing = (await this.all('ai_settings')).find((s) => s.userId === userId);
    const clean = {
      userId,
      apiKey: String(settings.apiKey || '').trim(),
      baseUrl: String(settings.baseUrl || '').trim().replace(/\/+$/, ''),
      model: String(settings.model || '').trim(),
      temperature: settings.temperature !== undefined ? Number(settings.temperature) : config.llm.temperature,
      updatedAt: new Date().toISOString(),
    };
    if (existing) {
      const updated = await this.update('ai_settings', existing.id, clean);
      return updated;
    }
    const item = { id: uid('aisetting'), ...clean };
    await this.insert('ai_settings', item);
    return item;
  },
};
