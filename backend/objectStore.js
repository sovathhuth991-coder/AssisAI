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
  if (!_store) _store = config.cloud ? makeGcs() : makeLocal();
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
