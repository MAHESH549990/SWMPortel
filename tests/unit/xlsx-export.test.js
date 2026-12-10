import test from 'node:test';
import assert from 'node:assert/strict';
import { buildXlsx } from '../../frontend/src/xlsx.js';

function readStoredZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const files = new Map();
  let offset = 0;
  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    files.set(name, decoder.decode(bytes.subarray(dataStart, dataStart + size)));
    offset = dataStart + size;
  }
  assert.equal(view.getUint32(offset, true), 0x02014b50, 'central directory begins after local file entries');
  assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50, 'archive has a valid end-of-central-directory record');
  return files;
}

test('Excel export is a valid OOXML workbook and escapes text safely', async () => {
  const workbook = buildXlsx([
    ['Metric', 'Quantity (kg)'],
    ['Collected', '125.500'],
    ['Client', 'A & B <Company>'],
  ]);
  assert.equal(workbook.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const files = readStoredZip(new Uint8Array(await workbook.arrayBuffer()));
  assert.deepEqual([...files.keys()].sort(), [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/_rels/workbook.xml.rels',
    'xl/workbook.xml',
    'xl/worksheets/sheet1.xml',
  ].sort());
  const sheet = files.get('xl/worksheets/sheet1.xml');
  assert.match(sheet, /<c r="B2"><v>125\.500<\/v><\/c>/);
  assert.match(sheet, /A &amp; B &lt;Company&gt;/);
});
