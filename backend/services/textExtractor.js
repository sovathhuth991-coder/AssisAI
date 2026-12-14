/**
 * Text extraction for PDF, DOCX and TXT files.
 * Returns { text, pages } where pages is optional page-boundary info.
 */
const fs = require('fs');
const path = require('path');

async function extractPdf(buffer) {
  let pdfParse;
  try {
    pdfParse = require('pdf-parse');
  } catch (e) {
    throw new Error('pdf-parse is not installed. Run "npm install" in the project root.');
  }
  const data = await pdfParse(buffer);
  return {
    text: data.text || '',
    pages: Array.isArray(data.numpages) ? data.numpages : data.numpages || 0,
  };
}

async function extractDocx(buffer) {
  let mammoth;
  try {
    mammoth = require('mammoth');
  } catch (e) {
    throw new Error('mammoth is not installed. Run "npm install" in the project root.');
  }
  const result = await mammoth.extractRawText({ buffer });
  return { text: result.value || '' };
}

function extractTxt(buffer) {
  return { text: buffer.toString('utf8') };
}

function cleanText(raw) {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\s+/gm, '')
    .replace(/\s+$/gm, '')
    .trim();
}

/**
 * @param {string} filePath - absolute path to the stored file
 * @returns {Promise<{text: string, pages: number|undefined}>}
 */
async function extractText(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const buffer = fs.readFileSync(filePath);
  let result;
  switch (ext) {
    case '.pdf':
      result = await extractPdf(buffer);
      break;
    case '.docx':
      result = await extractDocx(buffer);
      break;
    case '.txt':
    case '.md':
      result = extractTxt(buffer);
      break;
    default:
      throw new Error('Unsupported file type: ' + ext);
  }
  const text = cleanText(result.text || '');
  if (!text) {
    throw new Error('No readable text found in file (scanned PDFs or images cannot be read without OCR).');
  }
  return { text, pages: result.pages };
}

module.exports = { extractText };
