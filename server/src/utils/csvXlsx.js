import zlib from 'node:zlib';

/**
 * Parse RFC-4180 CSV text into an array of row objects keyed by normalized headers.
 */
export function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  const clean = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell !== '')) rows.push(row);
  }

  return rowsToObjects(rows);
}

/**
 * Minimal pure-Node XLSX reader (ZIP local/central directory + XML parser) supporting
 * standard Excel .xlsx spreadsheets without external dependencies.
 */
export function parseXLSX(buffer) {
  const entries = readZipEntries(buffer);
  const sharedStringsXml = entries.get('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsXml ? parseSharedStrings(sharedStringsXml.toString('utf8')) : [];

  const sheetEntry =
    entries.get('xl/worksheets/sheet1.xml') ||
    [...entries.entries()].find(([name]) => name.startsWith('xl/worksheets/sheet') && name.endsWith('.xml'))?.[1];

  if (!sheetEntry) {
    throw new Error('No worksheet found inside XLSX file');
  }

  const rows = parseWorksheetRows(sheetEntry.toString('utf8'), sharedStrings);
  return rowsToObjects(rows);
}

function rowsToObjects(rows) {
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => String(h || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  return rows.slice(1).map((cells) => {
    const obj = {};
    headers.forEach((header, idx) => {
      if (header) obj[header] = cells[idx] ?? '';
    });
    return obj;
  });
}

function readZipEntries(buf) {
  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error('Invalid XLSX/ZIP archive');

  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const cdCount = buf.readUInt16LE(eocdOffset + 10);
  const files = new Map();

  let ptr = cdOffset;
  for (let i = 0; i < cdCount; i += 1) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);
    const fileName = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compressedSize);

    if (method === 0) {
      files.set(fileName, compressed);
    } else if (method === 8) {
      files.set(fileName, zlib.inflateRawSync(compressed));
    }

    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

function decodeXml(str) {
  return str
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'");
}

function parseSharedStrings(xml) {
  const strings = [];
  const siRegex = /<si[^>]*>([\s\S]*?)<\/si>/g;
  let match;
  while ((match = siRegex.exec(xml)) !== null) {
    const parts = [];
    const tRegex = /<t[^>]*>([\s\S]*?)<\/t>/g;
    let tMatch;
    while ((tMatch = tRegex.exec(match[1])) !== null) {
      parts.push(decodeXml(tMatch[1]));
    }
    strings.push(parts.join(''));
  }
  return strings;
}

function colIndexFromRef(ref) {
  const letters = (ref || '').match(/^[A-Z]+/)?.[0] || 'A';
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseWorksheetRows(xml, sharedStrings) {
  const rows = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rMatch;
  while ((rMatch = rowRegex.exec(xml)) !== null) {
    const cells = [];
    const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cMatch;
    while ((cMatch = cellRegex.exec(rMatch[1])) !== null) {
      const attrs = cMatch[1];
      const body = cMatch[2];
      const ref = attrs.match(/\br="([^"]+)"/)?.[1] || 'A1';
      const type = attrs.match(/\bt="([^"]+)"/)?.[1] || '';
      const colIdx = colIndexFromRef(ref);

      let value = '';
      if (type === 'inlineStr') {
        value = decodeXml(body.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] || '');
      } else {
        const rawV = body.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1] || '';
        if (type === 's') {
          value = sharedStrings[Number(rawV)] ?? '';
        } else {
          value = decodeXml(rawV);
        }
      }
      cells[colIdx] = String(value).trim();
    }
    if (cells.some((c) => c && c !== '')) {
      rows.push(cells);
    }
  }
  return rows;
}
