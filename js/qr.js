// QR codes for the vehicle stickers and the in-app scanner.
//   Making codes: qrcode-generator (MIT, vendor/qrcode.js).
//   Reading codes: the browser's own BarcodeDetector where it has one
//   (Android, Chrome), else jsQR (Apache-2.0, vendor/jsQR.js) on iPhone.
// Both libraries load only when first needed.

const loading = new Map();
function loadScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (!loading.has(src)) {
    loading.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => (window[globalName] ? resolve(window[globalName]) : reject(new Error('Could not start ' + src)));
      s.onerror = () => { loading.delete(src); reject(new Error('Could not load the QR code library (are you offline on first use?)')); };
      document.head.appendChild(s);
    }));
  }
  return loading.get(src);
}

// The address a vehicle's sticker opens: this app with ?v=<vehicle id>.
export function vehicleLink(v) {
  const u = new URL('./', location.href);
  u.search = '?v=' + encodeURIComponent(v.id);
  return u.toString();
}

// A crisp, black-on-white SVG QR code (medium error correction, so a
// scuffed sticker still reads).
export async function qrSvg(text, { margin = 2, label = 'QR code' } = {}) {
  const qrcode = await loadScript('vendor/qrcode.js', 'qrcode');
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + (c + margin) + ' ' + (r + margin) + 'h1v1h-1z';
  }
  const w = n + margin * 2;
  return '<svg class="qr" viewBox="0 0 ' + w + ' ' + w + '" shape-rendering="crispEdges" role="img" aria-label="' + label + '"><rect width="' + w + '" height="' + w + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
}

// Point the camera at a code. Calls onText(text) once and stops; returns a
// stop() function for the Close button.
export async function startScanner(video, onText) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser can\'t use the camera here.');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  try {
    video.setAttribute('playsinline', '');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    let detector = null;
    if ('BarcodeDetector' in window) {
      try {
        const formats = await window.BarcodeDetector.getSupportedFormats();
        if (formats.includes('qr_code')) detector = new window.BarcodeDetector({ formats: formats.filter((f) => ['qr_code', 'code_39', 'code_128', 'data_matrix', 'pdf417'].includes(f)) });
      } catch (e) { detector = null; }
    }
    const jsQR = detector ? null : await loadScript('vendor/jsQR.js', 'jsQR');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tick = async () => {
      if (stopped) return;
      let text = null;
      if (video.readyState >= 2 && video.videoWidth) {
        try {
          if (detector) {
            const found = await detector.detect(video);
            if (found.length) text = found[0].rawValue;
          } else {
            const k = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
            canvas.width = Math.round(video.videoWidth * k);
            canvas.height = Math.round(video.videoHeight * k);
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
            if (r && r.data) text = r.data;
          }
        } catch (e) { /* a frame that couldn't be read */ }
      }
      if (text && !stopped) { stop(); onText(text); return; }
      setTimeout(tick, 150);
    };
    tick();
  } catch (e) {
    stop();
    throw e;
  }
  return stop;
}
