// Minimal ZIP reader for the photo import: lists the files in a .zip and
// hands each one back as a Blob, reading only that file's bytes (so a large
// ZIP downloaded from Google Drive isn't loaded into memory at once).
// Supports "stored" and "deflate" entries (what Drive, Windows and macOS make),
// using the browser's built-in DecompressionStream. Not ZIP64 (over 4 GB).

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

async function bytes(blob, start, end) {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

function dosDate(time, date) {
  if (!date) return null;
  const d = new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2);
  return isNaN(d) ? null : d;
}

export async function readZip(blob) {
  // The end-of-central-directory record is in the last 64 KB + 22 bytes.
  const tailStart = Math.max(0, blob.size - 65557);
  const tail = await bytes(blob, tailStart, blob.size);
  const tv = new DataView(tail.buffer);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This file is not a ZIP file.');
  const count = tv.getUint16(eocd + 10, true);
  const cdSize = tv.getUint32(eocd + 12, true);
  const cdOffset = tv.getUint32(eocd + 16, true);
  if (cdOffset === 0xffffffff || count === 0xffff) throw new Error('This ZIP is too large (over 4 GB). Split it into smaller ZIPs.');
  const cd = await bytes(blob, cdOffset, cdOffset + cdSize);
  const v = new DataView(cd.buffer);
  const utf8 = new TextDecoder('utf-8');
  const entries = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.length; n++) {
    if (v.getUint32(p, true) !== SIG_CENTRAL) throw new Error('The ZIP file is damaged.');
    const method = v.getUint16(p + 10, true);
    const time = v.getUint16(p + 12, true);
    const date = v.getUint16(p + 14, true);
    const compSize = v.getUint32(p + 20, true);
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const localOffset = v.getUint32(p + 42, true);
    const name = utf8.decode(cd.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;   // folder entry
    entries.push({
      name, size, method, date: dosDate(time, date),
      async blob(type = '') {
        const lh = await bytes(blob, localOffset, localOffset + 30);
        const lv = new DataView(lh.buffer);
        if (lv.getUint32(0, true) !== SIG_LOCAL) throw new Error('The ZIP file is damaged (' + name + ').');
        const start = localOffset + 30 + lv.getUint16(26, true) + lv.getUint16(28, true);
        const raw = blob.slice(start, start + compSize);
        if (method === 0) return new Blob([raw], { type });
        if (method !== 8) throw new Error('Unsupported compression in ' + name);
        const stream = raw.stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Blob([await new Response(stream).arrayBuffer()], { type });
      }
    });
  }
  return entries;
}
