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

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const h = crypto.createHash('sha256').update(s + '::' + password).digest('hex');
  return { salt: s, hash: h };
}

function knownCollection(name) {
  if (!COLLECTIONS.includes(name)) throw new Error('Unknown collection: ' + name);
}

/* ====================== LOCAL ADAPTER (JSON files) ====================== */
function makeLocal() {
  const dir = path.join(__dirname, '..', 'database');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const fileFor = (name) => path.join(dir, name + '.json');
  const ensureFile = (name) => {
    if (!fs.existsSync(fileFor(name)))
      fs.writeFileSync(fileFor(name), '[]', 'utf8');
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

  return {
    name: 'local',
    async all(name) {
      knownCollection(name);
      return load(name);
    },
    async insert(name, item) {
      knownCollection(name);
      const data = load(name);
      data.push(item);
      save(name, data);
      return item;
    },
    async update(name, id, patch) {
      knownCollection(name);
      const data = load(name);
      const idx = data.findIndex((x) => x.id === id);
      if (idx === -1) return null;
      data[idx] = { ...data[idx], ...patch, id };
      save(name, data);
      return data[idx];
    },
    async remove(name, id) {
      knownCollection(name);
      const data = load(name);
      const idx = data.findIndex((x) => x.id === id);
      if (idx === -1) return false;
      data.splice(idx, 1);
      save(name, data);
      return true;
    },
    async removeWhere(name, predicate) {
      knownCollection(name);
      const data = load(name);
      const keep = data.filter((x) => !predicate(x));
      const removed = data.length - keep.length;
      save(name, keep);
      return removed;
    },
  };
}

/* ====================== CLOUD ADAPTER (Firestore) ====================== */
async function makeFirestore() {
  const { Firestore } = require('@google-cloud/firestore');
  const firestore = new Firestore({
    projectId: config.firestoreProject || process.env.GCLOUD_PROJECT,
  });

  return {
    name: 'firestore',
    async all(name) {
      knownCollection(name);
      const snap = await firestore.collection(name).get();
      return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    },
    async insert(name, item) {
      knownCollection(name);
      const { id, ...data } = item;
      await firestore.collection(name).doc(id).set(data);
      return { id, ...data };
    },
    async update(name, id, patch) {
      knownCollection(name);
      const ref = firestore.collection(name).doc(id);
      await ref.set(patch, { merge: true });
      const snap = await ref.get();
      return snap.exists ? { ...snap.data(), id: snap.id } : null;
    },
    async remove(name, id) {
      knownCollection(name);
      const ref = firestore.collection(name).doc(id);
      const snap = await ref.get();
      if (!snap.exists) return false;
      await ref.delete();
      return true;
    },
    async removeWhere(name, predicate) {
      knownCollection(name);
      const items = await this.all(name);
      const doomed = items.filter((x) => predicate(x));
      if (doomed.length === 0) return 0;
      const batch = firestore.batch();
      for (const item of doomed) {
        batch.delete(firestore.collection(name).doc(item.id));
      }
      await batch.commit();
      return doomed.length;
    },
  };
}

/* ====================== ADAPTER SELECTOR ====================== */
let _adapter = null;
async function getAdapter() {
  if (!_adapter) {
    _adapter = config.cloud ? await makeFirestore() : makeLocal();
  }
  return _adapter;
}

/* ====================== PUBLIC API ====================== */
module.exports = {
  uid,
  hashPassword,
  getAdapter,
  async all(name) { return (await getAdapter()).all(name); },
  async insert(name, item) { return (await getAdapter()).insert(name, item); },
  async update(name, id, patch) { return (await getAdapter()).update(name, id, patch); },
  async remove(name, id) { return (await getAdapter()).remove(name, id); },
  async removeWhere(name, predicate) { return (await getAdapter()).removeWhere(name, predicate); },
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
    return await this.all('users');
  },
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
      return await this.update('ai_settings', existing.id, clean);
    }
    const item = { id: uid('aisetting'), ...clean };
    await this.insert('ai_settings', item);
    return item;
  },
};