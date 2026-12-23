import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSpreadsheet } from '../spreadsheet.mjs';
import { crc32 } from 'node:zlib';
import { readFile } from 'node:fs/promises';

const xmlEscape = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

function zip(files) {
  const contents = [],
    directory = [];
  let offset = 0;
  for (const [name, content] of files) {
    const filename = Buffer.from(name),
      data = Buffer.from(content),
      checksum = crc32(data),
      local = Buffer.alloc(30),
      central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(filename.length, 26);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(filename.length, 28);
    central.writeUInt32LE(offset, 42);
    contents.push(local, filename, data);
    directory.push(central, filename);
    offset += local.length + filename.length + data.length;
  }
  const central = Buffer.concat(directory),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...contents, central, end]);
}

function fixtureWorkbook(values) {
  const rows = values
    .map((row, index) => {
      const cells = row
        .map((value, column) => {
          const reference = String.fromCharCode(65 + column) + (index + 1);
          return `<c r="${reference}" t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`;
        })
        .join('');
      return `<row r="${index + 1}">${cells}</row>`;
    })
    .join('');
  return zip([
    ['xl/worksheets/sheet1.xml', `<worksheet><sheetData>${rows}</sheetData></worksheet>`],
  ]);
}

// Produce malformed/sparse OOXML fixtures without weakening the reader's CRC
// checks. The fixture uses stored ZIP members, so edits can
// preserve byte lengths and update both header checksums independently.
function rewriteWorksheet(workbook, change) {
  const result = Buffer.from(workbook),
    end = result.length - 22;
  let cursor = result.readUInt32LE(end + 16);
  while (cursor < end) {
    const length = result.readUInt16LE(cursor + 28),
      extra = result.readUInt16LE(cursor + 30),
      comment = result.readUInt16LE(cursor + 32),
      name = result.subarray(cursor + 46, cursor + 46 + length).toString();
    if (name === 'xl/worksheets/sheet1.xml') {
      const offset = result.readUInt32LE(cursor + 42),
        start =
          offset + 30 + result.readUInt16LE(offset + 26) + result.readUInt16LE(offset + 28),
        size = result.readUInt32LE(cursor + 24),
        before = result.subarray(start, start + size).toString(),
        after = change(before);
      assert.equal(Buffer.byteLength(after), size, 'Fixture edit must retain the member size');
      Buffer.from(after).copy(result, start);
      const checksum = crc32(result.subarray(start, start + size));
      result.writeUInt32LE(checksum, cursor + 16);
      result.writeUInt32LE(checksum, offset + 14);
      return result;
    }
    cursor += 46 + length + extra + comment;
  }
  throw new Error('Missing fixture worksheet');
}

test('spreadsheet codec preserves Unicode/escaped/newline text and rejects malformed input', async () => {
  const values = [
    ['Row ID', 'Actual', 'Issue'],
    [3, 0, '中文 ทีมเช้า & <tag>\nsecond line'],
  ];
  const workbook = fixtureWorkbook(values);
  assert.equal(workbook.readUInt32LE(), 0x04034b50);
  assert.deepEqual(
    readSpreadsheet('test.xlsx', workbook.toString('base64')).map((row) =>
      row.map((cell) => cell.value),
    ),
    values.map((row) => row.map(String)),
  );
  assert.deepEqual(
    readSpreadsheet(
      'test.csv',
      Buffer.from('Actual,Issue\r\n0,"line 1\nline ""2"""\r\n').toString('base64'),
    ).map((row) => row.map((cell) => cell.value)),
    [
      ['Actual', 'Issue'],
      ['0', 'line 1\nline "2"'],
    ],
  );
  assert.throws(
    () => readSpreadsheet('test.xlsx', Buffer.from('not a zip').toString('base64')),
    /valid XLSX/,
  );
  assert.throws(() => readSpreadsheet('test.exe', workbook.toString('base64')), /xlsx or .csv/);
  assert.throws(() => readSpreadsheet('test.csv', '%%invalid%%'), /Invalid or oversized/);
  assert.throws(
    () =>
      readSpreadsheet(
        'test.csv',
        Buffer.from('Actual,Issue\n1,"unfinished').toString('base64'),
      ),
    /not closed/,
  );
  const corrupted = Buffer.from(workbook);
  corrupted[100] ^= 1;
  assert.throws(() => readSpreadsheet('test.xlsx', corrupted.toString('base64')), /checksum/);
  assert.throws(
    () => readSpreadsheet('test.xlsx', workbook.subarray(0, 100).toString('base64')),
    /valid XLSX/,
  );
  const oversized = Buffer.from(workbook),
    directory = oversized.readUInt32LE(oversized.length - 22 + 16);
  oversized.writeUInt32LE(33 * 1024 * 1024, directory + 24);
  assert.throws(
    () => readSpreadsheet('test.xlsx', oversized.toString('base64')),
    /expanded workbook is too large/,
  );
  const duplicate = rewriteWorksheet(workbook, (xml) => xml.replace('r="B2"', 'r="A2"'));
  assert.throws(
    () => readSpreadsheet('test.xlsx', duplicate.toString('base64')),
    /duplicate cells/,
  );
  const sparse = rewriteWorksheet(workbook, (xml) =>
    xml
      .replaceAll('r="2"', 'r="9"')
      .replaceAll('A2', 'A9')
      .replaceAll('B2', 'B9')
      .replaceAll('C2', 'C9'),
  );
  assert.equal(readSpreadsheet('test.xlsx', sparse.toString('base64'))[1].sourceRow, 9);
  // The original supplied workbook exercises deflated OOXML/shared strings too.
  const original = await readFile(new URL('../temp.xlsx', import.meta.url));
  assert.ok(readSpreadsheet('temp.xlsx', original.toString('base64')).length > 70);
});
