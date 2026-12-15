/**
 * Object storage for uploaded documents.
 *
 * Local mode: files live in uploads/company-documents/ on disk.
 * Cloud mode (CLOUD=true): files live in a Cloud Storage bucket.
 *
 * In cloud mode the container's disk is ephemeral, so extraction is done
 * straight from the stream. Local mode reads from disk.
 */
const fs = require('fs');
const path = require('path');
const config = require('./config');

function makeLocal() {
  const dir = config.uploadsDir;
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return {
    name: 'local',
    async store(streamOrBuffer, filename) {
      // multer gives a file path locally; GCS gives a stream. Accept both.
      const target = path.join(dir, filename);
      if (streamOrBuffer && typeof streamOrBuffer.pipe === 'function') {
        const out = fs.createWriteStream(target);
        await new Promise((resolve, reject) => {
          streamOrBuffer.pipe(out);
          out.on('finish', resolve);
          out.on('error', reject);
        });
      } else if (typeof streamOrBuffer === 'string') {
        fs.copyFileSync(streamOrBuffer, target);
      } else {
        fs.writeFileSync(target, streamOrBuffer);
      }
      return { fileRef: filename, localPath: target };
    },
    async read(fileRef) {
      return fs.readFileSync(path.join(dir, fileRef));
    },
    async delete(fileRef) {
      const p = path.join(dir, fileRef);
      if (fs.existsSync(p)) fs.unlinkSync(p);
      return true;
    },
    async exists(fileRef) {
      return fs.existsSync(path.join(dir, fileRef));
    },
  };
}

function makeGcs() {
  if (!config.gcsBucket) {
    throw new Error('CLOUD=true but GCS_BUCKET is not set. Set it in the Cloud Run service env.');
  }
  let StorageCtor;
  try {
    const mod = require('@google-cloud/storage');
    StorageCtor = mod.Storage || mod; // named export in recent versions, module default in older ones
  } catch {
    throw new Error('@google-cloud/storage is not installed. Run "npm install".');
  }

  // The GCS client needs credentials. On Render there is no default
  // credentials file, so reuse the service account that was passed for
  // Firestore (same FIREBASE_SERVICE_ACCOUNT env var) by writing it to a
  // private temp file and pointing keyFilename at it.
  const authOpts = { projectId: config.firestoreProject || undefined };
  const saJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (saJson) {
    try {
      const sa = JSON.parse(saJson);
      const os = require('os');
      const keyFile = path.join(os.tmpdir(), 'firebase-service-account.json');
      fs.writeFileSync(keyFile, saJson, { mode: 0o600 });
      authOpts.keyFilename = keyFile;
      authOpts.projectId = sa.project_id || authOpts.projectId;
      console.log('[gcs] using service account from FIREBASE_SERVICE_ACCOUNT');
    } catch (e) {
      console.warn('[gcs] FIREBASE_SERVICE_ACCOUNT is set but not valid JSON; GCS may fail auth:', e.message);
    }
  }

  const storage = new StorageCtor(authOpts);
  const bucket = storage.bucket(config.gcsBucket);

  return {
    name: 'gcs',
    async store(streamOrBuffer, filename) {
      const file = bucket.file(filename);
      if (streamOrBuffer && typeof streamOrBuffer.pipe === 'function') {
        await file.save(streamOrBuffer, { contentType: guessType(filename) });
      } else {
        await file.save(streamOrBuffer, { contentType: guessType(filename) });
      }
      return { fileRef: filename };
    },
    async read(fileRef) {
      const [content] = await bucket.file(fileRef).download();
      return content;
    },
    async delete(fileRef) {
      try {
        await bucket.file(fileRef).delete();
      } catch (e) {
        if (e.code !== 404) throw e;
      }
      return true;
    },
    async exists(fileRef) {
      const [ex] = await bucket.file(fileRef).exists();
      return ex;
    },
  };
}

function streamToBuffer(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (c) => chunks.push(c));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
  });
}

function makeFirestoreStore() {
  let FirestoreCtor;
  try {
    const mod = require('@google-cloud/firestore');
    FirestoreCtor = mod.Firestore || mod; // named export in recent versions
  } catch {
    throw new Error('@google-cloud/firestore is not installed. Run "npm install".');
  }

  // On Render there is no default credentials file, so reuse the service
  // account passed for GCS auth (same FIREBASE_SERVICE_ACCOUNT env var).
  const options = { projectId: config.firestoreProject || undefined };
  const saJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (saJson) {
    try {
      const sa = JSON.parse(saJson);
      const os = require('os');
      const keyFile = path.join(os.tmpdir(), 'firebase-service-account.json');
      if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, saJson, { mode: 0o600 });
      options.keyFilename = keyFile;
      options.projectId = sa.project_id || options.projectId;
      console.log('[obj-store] using service account from FIREBASE_SERVICE_ACCOUNT');
    } catch (e) {
      console.warn('[obj-store] FIREBASE_SERVICE_ACCOUNT is set but not valid JSON; Firestore store may fail auth:', e.message);
    }
  }

  const db = new FirestoreCtor(options);
  const col = db.collection('object_store');

  // Firestore document limit is 1 MiB; base64 inflates ~4/3, so cap raw at 700 KB.
  // Fine for text/markdown and most docs; large PDFs need GCS.
  const MAX_BYTES = 700 * 1024;

  return {
    name: 'firestore',
    async store(streamOrBuffer, filename) {
      const data = streamOrBuffer && typeof streamOrBuffer.pipe === 'function'
        ? await streamToBuffer(streamOrBuffer)
        : Buffer.isBuffer(streamOrBuffer)
          ? streamOrBuffer
          : Buffer.from(streamOrBuffer);
      if (data.length > MAX_BYTES) {
        throw new Error(
          'Document is too large for Firestore storage (' +
          (data.length / 1024).toFixed(0) + ' KB > ' + (MAX_BYTES / 1024) + ' KB limit). Configure GCS_BUCKET for large files.'
        );
      }
      await col.doc(filename).set({
        name: filename,
        data: data.toString('base64'),
        sizeBytes: data.length,
        contentType: guessType(filename),
        storedAt: new Date().toISOString(),
      });
      return { fileRef: filename };
    },
    async read(fileRef) {
      const snap = await col.doc(fileRef).get();
      if (!snap.exists) throw new Error('File not found in object store: ' + fileRef);
      return Buffer.from(snap.data().data, 'base64');
    },
    async delete(fileRef) {
      const ref = col.doc(fileRef);
      const snap = await ref.get();
      if (!snap.exists) return true;
      await ref.delete();
      return true;
    },
    async exists(fileRef) {
      const snap = await col.doc(fileRef).get();
      return snap.exists;
    },
  };
}

function guessType(filename) {
  const ext = path.extname(filename).toLowerCase();
  const map = {
    '.pdf': 'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
  };
  return map[ext] || 'application/octet-stream';
}

let _store = null;
function instance() {
  if (!_store) {
    if (config.cloud) {
      // Cloud: prefer GCS when a bucket is configured, otherwise store
      // the (small) document bytes in Firestore so no separate storage
      // service / billing is required.
      _store = config.gcsBucket ? makeGcs() : makeFirestoreStore();
      console.log(`[obj-store] mode: ${_store.name}${config.gcsBucket ? ` bucket=${config.gcsBucket}` : ''}`);
    } else {
      _store = makeLocal();
    }
  }
  return _store;
}

// Expose the adapter's methods directly so callers can use
// objectStore.store(...) / objectStore.read(...) / objectStore.delete(...).
module.exports = {
  store: (data, filename) => instance().store(data, filename),
  read: (fileRef) => instance().read(fileRef),
  delete: (fileRef) => instance().delete(fileRef),
  exists: (fileRef) => instance().exists(fileRef),
};
