import { inflateRawSync, crc32 } from 'node:zlib';
import path from 'node:path';

const maximumFileBytes = 8 * 1024 * 1024;
const maximumExpandedBytes = 32 * 1024 * 1024;
const maximumRows = 20000;
const maximumColumns = 100;

function invalid(message) {
  const error = new Error(message);
  Object.assign(error, {
    status: 400,
    code: 'errImport',
    params: { detail: message },
  });
  throw error;
}

function xmlText(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity) => {
    if (entity[0] === '#') {
      const point =
        entity[1].toLowerCase() === 'x'
          ? Number.parseInt(entity.slice(2), 16)
          : Number(entity.slice(1));
      if (!Number.isSafeInteger(point) || point < 0 || point > 0x10ffff)
        invalid('Invalid XML character.');
      return String.fromCodePoint(point);
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[entity.toLowerCase()];
  });
}
function attributes(source) {
  return Object.fromEntries(
    [...source.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((match) => [
      match[1],
      xmlText(match[2] ?? match[3]),
    ]),
  );
}

/**
 * Read only ordinary, unencrypted ZIP members into memory. Nothing is extracted
 * to disk. Central-directory sizes and inflate output caps bound ZIP bombs; ZIP64
 * and unsupported compression are rejected instead of being guessed at.
 */
function unzip(bytes) {
  let end = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset--) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) {
      end = offset;
      break;
    }
  }
  if (end < 0) invalid('The file is not a valid XLSX workbook.');
  const count = bytes.readUInt16LE(end + 10),
    directorySize = bytes.readUInt32LE(end + 12),
    directoryOffset = bytes.readUInt32LE(end + 16);
  if (
    count === 0xffff ||
    count > 3000 ||
    directoryOffset + directorySize > end ||
    bytes.readUInt16LE(end + 4) ||
    bytes.readUInt16LE(end + 6)
  )
    invalid('Unsupported XLSX archive.');
  const result = new Map();
  let cursor = directoryOffset,
    expanded = 0;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== 0x02014b50)
      invalid('Invalid XLSX directory.');
    const flags = bytes.readUInt16LE(cursor + 8),
      method = bytes.readUInt16LE(cursor + 10),
      compressedSize = bytes.readUInt32LE(cursor + 20),
      size = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28),
      extraLength = bytes.readUInt16LE(cursor + 30),
      commentLength = bytes.readUInt16LE(cursor + 32),
      offset = bytes.readUInt32LE(cursor + 42);
    if (
      cursor + 46 + nameLength + extraLength + commentLength > bytes.length ||
      flags & 1 ||
      ![0, 8].includes(method) ||
      offset + 30 > bytes.length ||
      bytes.readUInt32LE(offset) !== 0x04034b50
    )
      invalid('Encrypted or invalid XLSX member.');
    const name = bytes.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8');
    const start =
      offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
    expanded += size;
    if (
      expanded > maximumExpandedBytes ||
      start + compressedSize > bytes.length ||
      size > maximumExpandedBytes ||
      compressedSize === 0xffffffff ||
      size === 0xffffffff
    )
      invalid('The expanded workbook is too large.');
    let content;
    try {
      content =
        method === 0
          ? bytes.subarray(start, start + compressedSize)
          : inflateRawSync(bytes.subarray(start, start + compressedSize), {
              maxOutputLength: Math.max(1, size),
            });
    } catch {
      invalid('Invalid or oversized compressed XLSX member.');
    }
    if (
      content.length !== size ||
      crc32(content) !== bytes.readUInt32LE(cursor + 16) ||
      result.has(name)
    )
      invalid('Invalid XLSX member checksum, size or duplicate name.');
    result.set(name, content.toString('utf8'));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return result;
}

const textRuns = (source) =>
  [...source.matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)]
    .map((match) => xmlText(match[1]))
    .join('');
function readXlsx(bytes) {
  const files = unzip(bytes);
  // OOXML uses escaped text, not DTDs. Reject entity declarations explicitly; no
  // external entities or macros are resolved or executed by this limited reader.
  if ([...files.values()].some((value) => /<!DOCTYPE|<!ENTITY/i.test(value)))
    invalid('XML entity declarations are not supported.');
  const workbook = files.get('xl/workbook.xml') || '';
  const sheet = workbook.match(/<(?:\w+:)?sheet\b([^>]*)\/?\s*>/);
  let sheetPath = 'xl/worksheets/sheet1.xml';
  if (sheet) {
    const id = attributes(sheet[1])['r:id'];
    const relations = files.get('xl/_rels/workbook.xml.rels') || '';
    for (const relation of relations.matchAll(/<(?:\w+:)?Relationship\b([^>]*)\/?\s*>/g)) {
      const attrs = attributes(relation[1]);
      if (attrs.Id === id) {
        if (attrs.TargetMode === 'External') invalid('External worksheets are not supported.');
        sheetPath = attrs.Target.startsWith('/')
          ? attrs.Target.slice(1)
          : path.posix.normalize('xl/' + attrs.Target);
        break;
      }
    }
  }
  const xml = files.get(sheetPath);
  if (!xml) invalid('The workbook has no readable worksheet.');
  const shared = [
    ...(files.get('xl/sharedStrings.xml') || '').matchAll(
      /<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g,
    ),
  ].map((match) => textRuns(match[1]));
  const rows = [];
  const seenRows = new Set();
  for (const row of xml.matchAll(/<(?:\w+:)?row\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    if (rows.length >= maximumRows) invalid('The workbook has too many rows.');
    const values = [];
    const sourceRow = Number(attributes(row[1]).r || (rows.at(-1)?.sourceRow || 0) + 1);
    if (
      !Number.isSafeInteger(sourceRow) ||
      sourceRow < 1 ||
      sourceRow > 1048576 ||
      seenRows.has(sourceRow)
    )
      invalid('Invalid or duplicate worksheet row address.');
    seenRows.add(sourceRow);
    Object.defineProperty(values, 'sourceRow', { value: sourceRow });
    for (const cell of row[2].matchAll(
      /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g,
    )) {
      const attrs = attributes(cell[1]),
        contents = cell[2] || '';
      const address = attrs.r?.match(/^([A-Z]+)([1-9]\d*)$/i);
      if (attrs.r && (!address || Number(address[2]) !== sourceRow))
        invalid('Invalid worksheet cell address.');
      const letters = address?.[1];
      const column = letters
        ? [...letters.toUpperCase()].reduce(
            (sum, char) => sum * 26 + char.charCodeAt(0) - 64,
            0,
          ) - 1
        : values.length;
      if (column >= maximumColumns || Object.hasOwn(values, column))
        invalid('The workbook has too many columns or duplicate cells.');
      const raw = contents.match(/<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1];
      const value =
        attrs.t === 's'
          ? shared[Number(raw)]
          : attrs.t === 'inlineStr'
            ? textRuns(contents)
            : xmlText(raw ?? '');
      if (value == null) invalid('Invalid shared string reference.');
      values[column] = { value, formula: /<(?:\w+:)?f\b/.test(contents) };
    }
    rows.push(values);
  }
  return rows;
}

function readCsv(source) {
  const rows = [],
    row = [];
  let field = '',
    quoted = false,
    endedQuote = false;
  const pushField = () => {
    if (row.length >= maximumColumns) invalid('The file has too many columns.');
    row.push({ value: field, formula: false });
    field = '';
    endedQuote = false;
  };
  const pushRow = () => {
    pushField();
    if (rows.length >= maximumRows) invalid('The file has too many rows.');
    rows.push(row.splice(0));
  };
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          quoted = false;
          endedQuote = true;
        }
      } else field += char;
    } else if (char === '"' && !field && !endedQuote) quoted = true;
    else if (char === ',') pushField();
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[index + 1] === '\n') index++;
      pushRow();
    } else if (endedQuote) invalid('Unexpected text after a quoted CSV field.');
    else field += char;
  }
  if (quoted) invalid('A CSV quoted field is not closed.');
  if (field || row.length || endedQuote) pushRow();
  return rows;
}

export function readSpreadsheet(fileName, base64) {
  if (typeof fileName !== 'string' || !/\.(xlsx|csv)$/i.test(fileName))
    invalid('Choose an .xlsx or .csv file.');
  if (
    typeof base64 !== 'string' ||
    !base64.length ||
    base64.length % 4 ||
    base64.length > Math.ceil(maximumFileBytes / 3) * 4 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)
  )
    invalid('Invalid or oversized file content.');
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > maximumFileBytes) invalid('The file exceeds 8 MB.');
  try {
    return /\.xlsx$/i.test(fileName)
      ? readXlsx(bytes)
      : readCsv(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code === 'errImport') throw error;
    invalid('The workbook is malformed or unsupported.');
  }
}
