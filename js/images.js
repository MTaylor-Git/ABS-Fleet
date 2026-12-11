// Reading and shrinking pictures in the browser (shared by the screens and
// the Drive folder pickup).

export function loadBitmap(blob) {
  if (window.createImageBitmap) {
    return createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(() => loadImg(blob));
  }
  return loadImg(blob);
}
function loadImg(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that picture'));
    img.src = URL.createObjectURL(blob);
  });
}
export function resize(src, max, quality) {
  const w = src.width, h = src.height;
  const k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', quality));
}
// A picture for Photos: keep a JPEG that is already small; otherwise 1600 px.
export async function processImport(blob) {
  const bmp = await loadBitmap(blob);
  try {
    const small = (blob.type === 'image/jpeg') && Math.max(bmp.width, bmp.height) <= 1600 && blob.size <= 700000;
    return { full: small ? blob : await resize(bmp, 1600, 0.82), thumb: await resize(bmp, 360, 0.72) };
  } finally { if (bmp.close) bmp.close(); }
}
// A picture of a document: 2200 px so the small print stays readable.
export async function processDocPicture(blob) {
  const bmp = await loadBitmap(blob);
  try { return { full: await resize(bmp, 2200, 0.85), thumb: await resize(bmp, 360, 0.72) }; } finally { if (bmp.close) bmp.close(); }
}
