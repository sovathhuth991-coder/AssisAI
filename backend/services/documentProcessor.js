/**
 * Document pipeline: extract text -> clean -> chunk -> store in knowledge base.
 *
 * Works on a Buffer so it does not care where the file was stored
 * (local disk or Cloud Storage).
 */
const path = require('path');
const dataStore = require('../dataStore');
const { extractText } = require('./textExtractor');
const { chunkDocument } = require('./chunker');

/**
 * Process a document file into searchable chunks.
 * @param {Buffer} fileBuffer - raw file content
 * @param {string} fileName - original file name (used for extension detection)
 * @param {object} docMeta - {id, name, category, uploadedBy}
 * @returns {Promise<{chunksCreated: number, pages: number|undefined}>}
 */
async function processDocument(fileBuffer, fileName, docMeta) {
  // textExtractor reads from disk; write a temp copy for uniform handling
  const os = require('os');
  const fs = require('fs');
  const tmpName = `assisai-tmp-${Date.now()}-${path.basename(fileName)}`;
  const tmpPath = path.join(os.tmpdir(), tmpName);
  fs.writeFileSync(tmpPath, fileBuffer);
  try {
    const { text, pages } = await extractText(tmpPath);
    const chunks = chunkDocument(text, {
      docId: docMeta.id,
      docName: docMeta.name,
    });

    for (const c of chunks) {
      await dataStore.insert('document_chunks', {
        id: dataStore.uid('chunk'),
        docId: docMeta.id,
        docName: docMeta.name,
        category: docMeta.category || 'General',
        section: c.section,
        chunkIndex: c.chunkIndex,
        location: c.location,
        text: c.text,
        wordCount: c.text.split(/\s+/).length,
        createdAt: new Date().toISOString(),
      });
    }

    return { chunksCreated: chunks.length, pages: pages ?? null };
  } finally {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      /* ignore */
    }
  }
}

/**
 * Remove all chunks belonging to a document (used when re-uploading or deleting).
 */
async function clearChunks(docId) {
  await dataStore.removeWhere('document_chunks', (c) => c.docId === docId);
}

/**
 * Active document chunks (belonging to active documents only).
 */
async function activeChunks() {
  const docs = await dataStore.all('documents');
  const activeDocIds = new Set(
    docs.filter((d) => d.active !== false).map((d) => d.id)
  );
  const chunks = await dataStore.all('document_chunks');
  return chunks.filter((c) => activeDocIds.has(c.docId));
}

module.exports = { processDocument, clearChunks, activeChunks };
