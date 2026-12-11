// Shows a PDF inside the app with pdf.js (Mozilla, Apache-2.0), loaded the
// first time a PDF is opened. A PDF that exists only on this device (a blob)
// can't be opened reliably in a new browser tab: installed apps on phones
// and newer browsers show a blank tab or nothing at all.
let lib = null;

async function load() {
  if (!lib) {
    lib = import('../vendor/pdfjs/pdf.min.mjs').then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      return m;
    });
  }
  try { return await lib; } catch (e) { lib = null; throw e; }
}

// Draws the pages (up to maxPages) as canvases into host, fitted to its
// width. Returns { pages, shown }.
export async function renderPdf(blob, host, { maxPages = 12 } = {}) {
  const pdfjs = await load();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
  try {
    const n = Math.min(doc.numPages, maxPages);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = Math.min(Math.max(280, host.clientWidth - 16), 1000);
    host.textContent = '';
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(cssWidth / base.width, 3) * dpr;
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.className = 'pdf-page';
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      c.style.width = Math.floor(vp.width / dpr) + 'px';
      c.setAttribute('aria-label', 'Page ' + i);
      host.appendChild(c);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      page.cleanup();
    }
    return { pages: doc.numPages, shown: n };
  } finally {
    doc.destroy();
  }
}
