/**
 * Split a document's text into section-aware chunks.
 *
 * Works line-by-line so headings that sit directly above their body text
 * (the common layout in company policy documents) are detected as section
 * boundaries rather than glued onto the paragraph below them.
 *
 * Each chunk keeps metadata for citation: document id/name, the detected
 * section, and a human-readable location hint.
 */
const config = require('../config');

/**
 * Return a section label if this single line is a heading, otherwise null.
 * Recognizes:
 *   - numbered headings: "1. PURPOSE", "2.1 Annual Leave", "3.) Rules"
 *   - short all-caps title lines: "COMPANY LEAVE POLICY"
 */
function detectHeading(line) {
  const trimmed = line.trim();
  if (trimmed.length === 0 || trimmed.length > 60) return null;

  // Numbered heading: 1. / 2.1 / 10.2.3  followed by a title
  const numbered = trimmed.match(/^(\d+(?:\.\d+)*[.)]?)\s+([A-Z&][\w&/() -]{1,50})$/);
  if (numbered) {
    const title = numbered[2].trim();
    // avoid matching body lines that just start with a number word, like "25 kg"
    if (title.length < 3) return null;
    return title;
  }

  // Short all-caps title (letters, digits and a few separators; not a sentence)
  const caps = trimmed.match(/^[A-Z0-9][A-Z0-9&/ -]{3,45}$/);
  if (caps && /[A-Z]/.test(trimmed) && !/[.!?,;:]$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * @param {string} text - full document text
 * @param {{docId: string, docName: string}} meta
 * @returns {Array<{docId, docName, section, chunkIndex, location, text}>}
 */
function chunkDocument(text, meta) {
  const maxWords = config.chunker.maxWords;

  const lines = text
    .split(/\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const chunks = [];
  let section = 'General';
  let buf = [];
  let bufWords = 0;

  const flush = () => {
    const body = buf.join('\n').trim();
    buf = [];
    bufWords = 0;
    if (body.length < 20) return;
    chunks.push({
      docId: meta.docId,
      docName: meta.docName,
      section,
      chunkIndex: chunks.length,
      location: `${meta.docName} · ${section}`,
      text: body,
    });
  };

  for (const line of lines) {
    const heading = detectHeading(line);
    if (heading) {
      flush();
      section = heading;
      continue;
    }

    const words = line.split(/\s+/).length;

    // A single line longer than a whole chunk becomes its own chunk
    if (words > maxWords) {
      flush();
      chunks.push({
        docId: meta.docId,
        docName: meta.docName,
        section,
        chunkIndex: chunks.length,
        location: `${meta.docName} · ${section}`,
        text: line,
      });
      continue;
    }

    buf.push(line);
    bufWords += words;
    if (bufWords >= maxWords) flush();
  }
  flush();

  return chunks;
}

module.exports = { chunkDocument, detectHeading };
