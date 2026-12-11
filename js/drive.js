// Google sign-in and the few Google Drive calls the app needs.
//
// Sign-in is Google's OAuth "token" flow by page redirect (no Google script,
// works in an installed app on a phone). Scope drive.file: the app can only
// see files it created itself (its ABS Fleet folder). Turning on "Vehicle
// folders" (js/inbox.js) also asks for drive.readonly, so the app can read
// the files people drop into the vehicle folders; it never changes them.
// Every copy of the app (phone, desktop) uses the same Client ID, so they all
// see the same folder.
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPE_READ = 'https://www.googleapis.com/auth/drive.readonly';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const AUTH_KEY = 'absFleet.auth';
const STATE_KEY = 'absFleet.oauthState';
const FOLDERS_KEY = 'absFleet.driveFolders';

export class AuthError extends Error {
  constructor(msg) { super(msg || 'Sign in to Google to sync'); this.name = 'AuthError'; }
}

const readJson = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } };
const writeJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } };

export const getAuth = () => readJson(AUTH_KEY);
const setAuth = (a) => writeJson(AUTH_KEY, a);
export const isConnected = () => !!getAuth().connected;
export const tokenValid = () => { const a = getAuth(); return !!(a.token && a.exp > Date.now() + 60000); };

// The exact address Google sends the user back to; it must be listed under
// "Authorized redirect URIs" (and its origin under "Authorized JavaScript
// origins") on the OAuth client in Google Cloud.
export function redirectUri() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

export function signIn(clientId, { silent = false, read = false } = {}) {
  if (!clientId) throw new Error('Add the Google Client ID in Settings first.');
  const state = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)) + (silent ? ':silent' : '');
  localStorage.setItem(STATE_KEY, state);
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: read ? SCOPE + ' ' + SCOPE_READ : SCOPE,
    include_granted_scopes: 'true',
    state
  });
  if (silent) p.set('prompt', 'none');
  const email = getAuth().email;
  if (email) p.set('login_hint', email);
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p.toString());
}

// On start-up: if Google just sent us back, keep the token and clean the URL.
// Returns null (not a sign-in return), { ok: true } or { error, silent }.
export function handleRedirect() {
  const hash = location.hash || '';
  if (!/[#&]state=/.test(hash)) return null;
  const p = new URLSearchParams(hash.slice(1));
  const expected = localStorage.getItem(STATE_KEY);
  localStorage.removeItem(STATE_KEY);
  history.replaceState(null, '', location.pathname + location.search);
  const silent = /:silent$/.test(p.get('state') || '');
  if (!expected || p.get('state') !== expected) return { error: 'The sign-in reply did not match; please try again.', silent };
  if (p.get('error')) return { error: p.get('error'), silent };
  const token = p.get('access_token');
  if (!token) return { error: 'No access token returned', silent };
  const granted = p.get('scope') || '';
  if (granted && !granted.includes(SCOPE)) return { error: 'Google Drive access was not allowed. Sign in again and tick the Drive box.', silent };
  setAuth({ ...getAuth(), token, exp: Date.now() + (Number(p.get('expires_in')) || 3600) * 1000, connected: true, scope: granted });
  return { ok: true, silent };
}

// Whether Google allowed reading the vehicle folders (drive.readonly).
export const canReadFolders = () => (getAuth().scope || '').split(/\s+/).includes(SCOPE_READ);

export function expireToken() { const a = getAuth(); delete a.token; delete a.exp; setAuth(a); }

export async function disconnect() {
  const a = getAuth();
  if (a.token) {
    try { await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(a.token), { method: 'POST' }); } catch (e) { /* offline: token just expires */ }
  }
  localStorage.removeItem(AUTH_KEY);
  localStorage.removeItem(FOLDERS_KEY);
}

async function api(url, { method = 'GET', body, headers = {}, as = 'json' } = {}) {
  const a = getAuth();
  if (!(a.token && a.exp > Date.now() + 5000)) throw new AuthError();
  const r = await fetch(url, { method, body, headers: { Authorization: 'Bearer ' + a.token, ...headers } });
  if (r.status === 401) { expireToken(); throw new AuthError(); }
  if (!r.ok) {
    let msg = '';
    try { const j = await r.json(); msg = (j.error && j.error.message) || ''; } catch (e) { /* not JSON */ }
    const err = new Error('Google Drive error ' + r.status + (msg ? ': ' + msg : ''));
    err.status = r.status;
    throw err;
  }
  if (as === 'blob') return r.blob();
  if (as === 'text') return r.text();
  return r.status === 204 ? null : r.json();
}

const FILE_FIELDS = 'id,name,webViewLink,modifiedTime,trashed';

export async function aboutUser() {
  const j = await api(API + '/about?fields=user(emailAddress,displayName)');
  const a = getAuth();
  a.email = j.user && j.user.emailAddress;
  a.name = j.user && j.user.displayName;
  setAuth(a);
  return j.user;
}

// Files the app made are tagged appProperties.absFleet = role
// ('root', 'photos', 'exports', 'data', 'photo', 'export'), so they are found
// again even if moved or renamed in Drive.
export async function findByRole(role) {
  const q = "appProperties has { key='absFleet' and value='" + role + "' } and trashed = false";
  const j = await api(API + '/files?spaces=drive&pageSize=10&orderBy=createdTime&fields=files(' + FILE_FIELDS + ')&q=' + encodeURIComponent(q));
  return (j.files || [])[0] || null;
}

export async function getFile(id) {
  return api(API + '/files/' + encodeURIComponent(id) + '?fields=' + FILE_FIELDS);
}

export async function createFolder(name, role, parentId) {
  const meta = { name, mimeType: 'application/vnd.google-apps.folder', appProperties: { absFleet: role } };
  if (parentId) meta.parents = [parentId];
  return api(API + '/files?fields=' + FILE_FIELDS, { method: 'POST', body: JSON.stringify(meta), headers: { 'Content-Type': 'application/json; charset=UTF-8' } });
}

export async function uploadFile({ name, mimeType, blob, parentId, role, props = {} }) {
  const boundary = 'absfleet' + Math.random().toString(36).slice(2);
  const meta = { name, mimeType, appProperties: { absFleet: role, ...props } };
  if (parentId) meta.parents = [parentId];
  const body = new Blob([
    '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n',
    '--' + boundary + '\r\nContent-Type: ' + mimeType + '\r\n\r\n', blob, '\r\n--' + boundary + '--'
  ]);
  return api(UPLOAD + '/files?uploadType=multipart&fields=' + FILE_FIELDS, { method: 'POST', body, headers: { 'Content-Type': 'multipart/related; boundary=' + boundary } });
}

export async function updateFileContent(id, blob, mimeType) {
  return api(UPLOAD + '/files/' + encodeURIComponent(id) + '?uploadType=media&fields=' + FILE_FIELDS, { method: 'PATCH', body: blob, headers: { 'Content-Type': mimeType } });
}

export const downloadBlob = (id) => api(API + '/files/' + encodeURIComponent(id) + '?alt=media', { as: 'blob' });
export const downloadText = (id) => api(API + '/files/' + encodeURIComponent(id) + '?alt=media', { as: 'text' });

export async function untrashFile(id) {
  return api(API + '/files/' + encodeURIComponent(id) + '?fields=id', { method: 'PATCH', body: JSON.stringify({ trashed: false }), headers: { 'Content-Type': 'application/json; charset=UTF-8' } });
}

export async function trashFile(id) {
  return api(API + '/files/' + encodeURIComponent(id) + '?fields=id', { method: 'PATCH', body: JSON.stringify({ trashed: true }), headers: { 'Content-Type': 'application/json; charset=UTF-8' } });
}

// ----- Reading the vehicle folders (needs drive.readonly)

const LIST_FIELDS = 'nextPageToken,files(id,name,mimeType,parents,createdTime,modifiedTime,size,imageMediaMetadata(time))';

async function listAll(q, max = 2000) {
  const out = [];
  let page = '';
  do {
    const j = await api(API + '/files?spaces=drive&pageSize=1000&fields=' + encodeURIComponent(LIST_FIELDS) + '&q=' + encodeURIComponent(q) + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
    out.push(...(j.files || []));
    page = j.nextPageToken || '';
  } while (page && out.length < max);
  return out;
}
export const listChildren = (folderId) => listAll("'" + folderId + "' in parents and trashed = false");
// PDFs and pictures added anywhere in Drive since a time (the caller keeps the
// ones inside the watched folder).
export const listCreatedSince = (iso) => listAll("createdTime > '" + iso + "' and trashed = false and (mimeType = 'application/pdf' or mimeType contains 'image/')", 500);
export const foldersNamed = (name) => listAll("name = '" + String(name).replace(/'/g, "\\'") + "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and 'me' in owners", 20);
export const getMeta = (id) => api(API + '/files/' + encodeURIComponent(id) + '?fields=id,name,mimeType,parents,trashed');

// The text of a PDF or a picture: Google Drive reads it (with OCR) into a
// temporary Google Doc in the ABS Fleet folder, which is exported as plain
// text and deleted again.
export async function extractText(fileId, parentId) {
  const meta = { name: 'ABS Fleet - reading ' + fileId, mimeType: 'application/vnd.google-apps.document', appProperties: { absFleet: 'ocr' } };
  if (parentId) meta.parents = [parentId];
  const copy = await api(API + '/files/' + encodeURIComponent(fileId) + '/copy?fields=id', { method: 'POST', body: JSON.stringify(meta), headers: { 'Content-Type': 'application/json; charset=UTF-8' } });
  try {
    return await api(API + '/files/' + encodeURIComponent(copy.id) + '/export?mimeType=text%2Fplain', { as: 'text' });
  } finally {
    await api(API + '/files/' + encodeURIComponent(copy.id), { method: 'DELETE' }).catch(() => {});
  }
}

export const folderIdFromLink = (s) => {
  const t = String(s || '').trim();
  const m = /\/folders\/([\w-]{10,})/.exec(t) || /[?&]id=([\w-]{10,})/.exec(t) || /^([\w-]{20,})$/.exec(t);
  return m ? m[1] : '';
};

export const fileLink = (id) => 'https://drive.google.com/file/d/' + id + '/view';
export const folderLink = (id) => 'https://drive.google.com/drive/folders/' + id;

// The ABS Fleet folder and its Photos / Documents / Exports subfolders, created on first
// sync. Ids are remembered on this device and checked again if Drive says no.
export async function ensureFolders() {
  const cached = readJson(FOLDERS_KEY);
  if (cached.root && cached.photos && cached.exports && cached.documents) {
    try {
      const f = await getFile(cached.root);
      if (f && !f.trashed) return cached;
    } catch (e) {
      if (e instanceof AuthError) throw e;
    }
  }
  const root = (await findByRole('root')) || (await createFolder('ABS Fleet', 'root'));
  const photos = (await findByRole('photos')) || (await createFolder('Photos', 'photos', root.id));
  const exports = (await findByRole('exports')) || (await createFolder('Exports', 'exports', root.id));
  const documents = (await findByRole('documents')) || (await createFolder('Documents', 'documents', root.id));
  const out = { root: root.id, photos: photos.id, exports: exports.id, documents: documents.id };
  writeJson(FOLDERS_KEY, out);
  return out;
}
export const cachedFolders = () => readJson(FOLDERS_KEY);
