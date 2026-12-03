// js/zip.js against ZIPs built here: stored and deflated entries, folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, crc32 } from 'node:zlib';
import { readZip } from '../js/zip.js';

// Build a small ZIP: [{ name, data: Buffer, deflate: bool }]
function makeZip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const body = f.deflate ? deflateRawSync(f.data) : f.data;
    const crc = crc32(f.data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(f.deflate ? 8 : 0, 8); local.writeUInt16LE(0x6000, 10); local.writeUInt16LE(0x5b21, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, name, body);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(f.deflate ? 8 : 0, 10); c.writeUInt16LE(0x6000, 12); c.writeUInt16LE(0x5b21, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(f.data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    centrals.push(c, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return new Blob([Buffer.concat([...locals, cd, end])]);
}

test('reads stored and deflated files with their folder paths', async () => {
  const a = Buffer.from('a'.repeat(5000));
  const b = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const zip = makeZip([
    { name: 'Hot Springs/', data: Buffer.alloc(0) },
    { name: 'Hot Springs/V170001/IMG_1.jpeg', data: a, deflate: true },
    { name: 'Morrilton/T140002/IMG 2.jpeg', data: b }
  ]);
  const entries = await readZip(zip);
  assert.deepEqual(entries.map((e) => e.name), ['Hot Springs/V170001/IMG_1.jpeg', 'Morrilton/T140002/IMG 2.jpeg']);
  assert.equal(entries[0].size, 5000);
  assert.equal(entries[0].date.getFullYear(), 2025);
  const ba = await entries[0].blob('image/jpeg');
  assert.equal(ba.type, 'image/jpeg');
  assert.deepEqual(Buffer.from(await ba.arrayBuffer()), a);
  assert.deepEqual(Buffer.from(await (await entries[1].blob()).arrayBuffer()), b);
});

test('a file that is not a ZIP gives a clear message', async () => {
  await assert.rejects(readZip(new Blob(['hello'])), /not a ZIP/);
});
