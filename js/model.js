// ABS Fleet: the data model and every rule that doesn't touch the screen,
// IndexedDB or Google Drive, so it can be tested in Node (test/model.test.js).
//
// Records (all synced through one fleet-data.json in Google Drive):
//   vehicles  { id, unitId, oldId, type, year, makeModel, vin, tag, regExp,
//               driver, decal, decalCompleted, mileage, mileageUpdated, status,
//               location, samsara, inspectionDue, nextServiceDate,
//               nextServiceMiles, notes, createdAt, updatedAt, deleted? }
//   services  { id, vehicleId, date, mileage, vendor, category, description,
//               cost, invoiceNo, photoIds[], updatedAt, deleted? }
//   moves     { id, vehicleId, from, to, at, note, updatedAt, deleted? }
//   photos    { id, vehicleId, serviceId?, kind: 'vehicle'|'receipt', caption,
//               takenAt, driveId?, driveTrashed?, updatedAt, deleted? }
//   documents { id, vehicleId, docType, title, status ('Open'|'Closed' for a
//               recall), issued, expires, notes, fileName, mimeType, size,
//               driveId?, driveTrashed?, createdAt, updatedAt, deleted? }
// A picture or document picked up from a vehicle folder in Drive also carries
// source (its path under the watched folder) and sourceDriveId.
// A deleted record also carries deletedAt / deletedBy, and deletedWith (the
// vehicle or service record it was deleted with) so a restore brings it back.
//   meta      { locations: [{ id, name }], updatedAt }
// Each record carries updatedAt (ISO time). Syncing keeps, per id, the copy
// changed last; a delete is a record with deleted: true so it syncs too.
// Dates are 'YYYY-MM-DD' strings, the registration month is 'YYYY-MM'.

// Vehicle types. `prefix` is the first part of the New ID the vehicle list
// uses ("Type, Year, last 4 of VIN": V174660 = Van, 2017, VIN ...4660).
export const TYPES = [
  { id: 'truck', label: 'Truck (Single Cab)', plural: 'Trucks', prefix: 'T', color: '#0070C0' },
  { id: 'trailer', label: 'Trailer', plural: 'Trailers', prefix: 'TL', color: '#0E7C86' },
  { id: 'box', label: 'Box Truck', plural: 'Box Trucks', prefix: 'BT', color: '#C55A11' },
  { id: 'van', label: 'Van', plural: 'Vans', prefix: 'V', color: '#2E7D32' },
  { id: 'car', label: 'Car / SUV', plural: 'Cars & SUVs', prefix: 'C', color: '#7030A0' }
];
export const typeById = (id) => TYPES.find((t) => t.id === id) || TYPES[TYPES.length - 1];

export const ARCHIVED = 'Sold / Retired';
export const STATUSES = ['Active', 'In Shop', 'Out of Service', ARCHIVED];
// Sold / retired vehicles leave the board and live in the Archive.
export const isArchived = (v) => !!v && v.status === ARCHIVED;

export const SERVICE_CATEGORIES = [
  'Oil Change / PM', 'Tires', 'Brakes', 'DOT Inspection', 'Repair',
  'Registration / Tag', 'Body / Decal', 'Samsara', 'Other'
];

export const DEFAULT_LOCATIONS = [
  { id: 'hot-springs', name: 'Hot Springs' },
  { id: 'morrilton', name: 'Morrilton' }
];

// The vehicle fields, in the order the detail page, the form and the Excel
// export show them. `kind` picks the input and the Excel number format.
export const FIELDS = [
  { key: 'unitId', label: 'New ID', hint: 'Type, Year, last 4 of VIN (e.g. V174660)' },
  { key: 'oldId', label: 'ID #' },
  { key: 'type', label: 'Type', kind: 'type' },
  { key: 'year', label: 'Year', kind: 'number' },
  { key: 'makeModel', label: 'Make & Model' },
  { key: 'vin', label: 'VIN (Serial)', kind: 'vin' },
  { key: 'tag', label: 'Tag' },
  { key: 'regExp', label: 'Registration Exp.', kind: 'month' },
  { key: 'driver', label: 'Driver / Route' },
  { key: 'decal', label: 'Decal / Color' },
  { key: 'decalCompleted', label: 'Decal Completed' },
  { key: 'mileage', label: 'Mileage', kind: 'miles' },
  { key: 'mileageUpdated', label: 'Mileage Updated', kind: 'date' },
  { key: 'status', label: 'Status', kind: 'status' },
  { key: 'soldDate', label: 'Sold / Retired Date', kind: 'date' },
  { key: 'location', label: 'Location', kind: 'location' },
  { key: 'samsara', label: 'Samsara', kind: 'select', options: ['', 'Yes', 'No', 'Needs Repair'] },
  { key: 'inspectionDue', label: 'DOT Inspection Due', kind: 'date' },
  { key: 'nextServiceDate', label: 'Next Service Date', kind: 'date' },
  { key: 'nextServiceMiles', label: 'Next Service Mileage', kind: 'miles' },
  { key: 'notes', label: 'Notes', kind: 'textarea' }
];

// ---------------------------------------------------------------- basics

export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
export const nowIso = () => new Date().toISOString();

const pad = (n) => String(n).padStart(2, '0');
// Local calendar date as YYYY-MM-DD (not UTC: a receipt taken at 8 PM is today).
export const isoDate = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

export function slug(s) {
  return String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'location';
}

export const normVin = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtDate(iso) {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Number(m[2]) + '/' + Number(m[3]) + '/' + m[1] : String(iso);
}
export function fmtMonth(ym) {
  const m = /^(\d{4})-(\d{2})/.exec(ym || '');
  return m ? MONTH_NAMES[Number(m[2]) - 1] + '-' + m[1].slice(2) : String(ym || '');
}
export function fmtMiles(n) {
  return n === null || n === undefined || n === '' || isNaN(n) ? '' : Math.round(Number(n)).toLocaleString('en-US');
}
export function fmtMoney(n) {
  return n === null || n === undefined || n === '' || isNaN(n) ? '' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function addMonths(ym, k) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + k;
  return Math.floor(t / 12) + '-' + pad((t % 12) + 1);
}
function addDays(iso, k) {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDate(new Date(y, m - 1, d + k));
}

// ------------------------------------------------------ loose value parsing
// For the Excel import: the vehicle list has real dates, "6/18/25" text,
// "Jul-25" / "26-Mar" months and "77,946" mileage.

const twoDigitYear = (y) => (y < 100 ? 2000 + y : y);

// A Date read by ExcelJS is midnight UTC of the Excel date.
const fromExcelDate = (d) => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());

export function parseDateLoose(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) return isNaN(v) ? '' : fromExcelDate(v);
  if (typeof v === 'number') {   // an Excel serial date
    if (v < 20000 || v > 80000) return '';
    return fromExcelDate(new Date(Date.UTC(1899, 11, 30) + v * 86400000));
  }
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (m) return twoDigitYear(Number(m[3])) + '-' + pad(m[1]) + '-' + pad(m[2]);
  return '';
}

export function parseMonthLoose(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date || typeof v === 'number') return parseDateLoose(v).slice(0, 7);
  const s = String(v).trim().toLowerCase();
  let m = /^([a-z]{3})[a-z]*[\s.-]*'?(\d{2}|\d{4})$/.exec(s);           // Jul-25, July 2025
  if (m && MONTHS.includes(m[1])) return twoDigitYear(Number(m[2])) + '-' + pad(MONTHS.indexOf(m[1]) + 1);
  m = /^(\d{2}|\d{4})[\s.-]*([a-z]{3})[a-z]*$/.exec(s);                 // 26-Mar
  if (m && MONTHS.includes(m[2])) return twoDigitYear(Number(m[1])) + '-' + pad(MONTHS.indexOf(m[2]) + 1);
  m = /^(\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);                          // 7/2025
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return twoDigitYear(Number(m[2])) + '-' + pad(m[1]);
  m = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (m) return m[1] + '-' + pad(m[2]);
  const d = parseDateLoose(s);
  return d ? d.slice(0, 7) : '';
}

export function parseNumberLoose(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const s = String(v).replace(/[$,\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

// --------------------------------------------------------------- vehicles

// Type from the New ID prefix (TL / BT / T / V / C), then the make & model,
// then the section of the sheet the row sits in.
export function inferType({ unitId, makeModel, section, explicit } = {}) {
  const ex = String(explicit || '').toLowerCase().trim();
  if (ex) {
    const hit = TYPES.find((t) => t.id === ex || t.label.toLowerCase() === ex || t.plural.toLowerCase() === ex);
    if (hit) return hit.id;
    if (/trail/.test(ex)) return 'trailer';
    if (/box/.test(ex)) return 'box';
    if (/van/.test(ex)) return 'van';
    if (/truck|tractor/.test(ex)) return 'truck';
    if (/car|suv/.test(ex)) return 'car';
  }
  const mm = String(makeModel || '').toLowerCase();
  const id = String(unitId || '').toUpperCase().replace(/^NEW\s+/, '').trim();
  if (/^TL\d/.test(id)) return 'trailer';
  if (/^BT\d/.test(id)) return 'box';
  if (/^TR?\d/.test(id)) return /\bbox\b/.test(mm) ? 'box' : 'truck';
  if (/^V\d/.test(id)) return 'van';
  if (/^C\d/.test(id)) return 'car';
  if (/trailer|great dane|hackney|wabash|utility/.test(mm)) return 'trailer';
  if (/\bbox\b/.test(mm)) return 'box';
  if (/\bvan\b|transit|e-?250|e-?350|sprinter|promaster/.test(mm)) return 'van';
  const sec = String(section || '').toLowerCase();
  if (/trailer/.test(sec)) return 'trailer';
  if (/box/.test(sec)) return 'box';
  if (/tractor|truck/.test(sec)) return 'truck';
  if (/peterbilt|peterbuilt|freightliner|international|sterling|kenworth|mack|hino|isuzu|volvo/.test(mm)) return 'truck';
  return 'car';
}

// New ID the way the vehicle list builds it: prefix + 2-digit year + last 4 of VIN.
export function suggestUnitId(type, year, vin) {
  const v = normVin(vin);
  const y = String(year || '').trim();
  if (v.length < 4 || !/^\d{2,4}$/.test(y)) return '';
  return typeById(type).prefix + y.slice(-2) + v.slice(-4);
}

export function displayName(v) {
  return v.unitId || v.oldId || (v.year ? v.year + ' ' : '') + (v.makeModel || 'Vehicle');
}

export function compareUnit(a, b) {
  return String(a.unitId || a.oldId || '').localeCompare(String(b.unitId || b.oldId || ''), 'en', { numeric: true });
}

// Reminders for one vehicle on a given day: registration month, DOT
// inspection and service due dates, and service mileage.
// level 'bad' = past due, 'warn' = due within 30 days / 1,000 miles.
// docs: the vehicle's documents (open recalls, expiring paperwork).
export function vehicleAlerts(v, today = new Date(), docs = []) {
  const out = [];
  const t = isoDate(today);
  const soon = addDays(t, 30);
  if (v.regExp) {
    const cur = t.slice(0, 7);
    if (v.regExp < cur) out.push({ level: 'bad', text: 'Registration expired ' + fmtMonth(v.regExp) });
    else if (v.regExp <= addMonths(cur, 1)) out.push({ level: 'warn', text: 'Registration due ' + fmtMonth(v.regExp) });
  }
  const due = (date, what) => {
    if (!date) return;
    if (date < t) out.push({ level: 'bad', text: what + ' overdue (' + fmtDate(date) + ')' });
    else if (date <= soon) out.push({ level: 'warn', text: what + ' due ' + fmtDate(date) });
  };
  due(v.inspectionDue, 'DOT inspection');
  due(v.nextServiceDate, 'Service');
  const miles = Number(v.mileage), next = Number(v.nextServiceMiles);
  if (v.nextServiceMiles && v.mileage && isFinite(miles) && isFinite(next)) {
    if (miles >= next) out.push({ level: 'bad', text: 'Service due at ' + fmtMiles(next) + ' mi' });
    else if (next - miles <= 1000) out.push({ level: 'warn', text: 'Service due in ' + fmtMiles(next - miles) + ' mi' });
  }
  for (const d of docs || []) {
    if (!d || d.deleted) continue;
    if (d.docType === 'Recall' && d.status !== 'Closed') out.push({ level: 'warn', text: 'Open recall: ' + (d.title || 'see Documents') });
    else if (d.expires) {
      const what = d.docType && d.docType !== 'Other' ? d.docType : d.title || 'Document';
      if (d.expires < t) out.push({ level: 'bad', text: what + ' expired ' + fmtDate(d.expires) });
      else if (d.expires <= soon) out.push({ level: 'warn', text: what + ' expires ' + fmtDate(d.expires) });
    }
  }
  return out;
}

// --------------------------------------------------------------- syncing

export const COLLECTIONS = ['vehicles', 'services', 'moves', 'photos', 'documents'];

const newer = (a, b) => String(a && a.updatedAt || '') > String(b && b.updatedAt || '');

// Per id, the copy changed last wins (a tie keeps the first list's copy).
export function mergeById(a = [], b = []) {
  const m = new Map();
  for (const r of a || []) if (r && r.id) m.set(r.id, r);
  for (const r of b || []) {
    if (!r || !r.id) continue;
    const cur = m.get(r.id);
    if (!cur || newer(r, cur)) m.set(r.id, r);
  }
  return [...m.values()];
}

export function mergeData(local, remote) {
  const out = { schema: 1 };
  for (const c of COLLECTIONS) out[c] = mergeById(local && local[c], remote && remote[c]);
  const lm = local && local.meta, rm = remote && remote.meta;
  out.meta = !rm ? lm || null : !lm ? rm : newer(rm, lm) ? rm : lm;
  return out;
}

// A short fingerprint of a data set: equal when every record has the same
// updatedAt, so a sync only re-uploads fleet-data.json when something changed.
export function signature(data) {
  if (!data) return '';
  const parts = [];
  for (const c of COLLECTIONS) {
    const rows = (data[c] || []).map((r) => r.id + '@' + (r.updatedAt || '')).sort();
    parts.push(c + ':' + rows.join(','));
  }
  parts.push('meta:' + (data.meta ? data.meta.updatedAt || '' : ''));
  return parts.join('|');
}

// ------------------------------------------------------------ Excel import
// Reads the ABS vehicle list layout (one sheet per location, a heading row
// with "New ID", "YEAR", "MAKE & MODEL", "SERIAL", "TAG", ... and section rows
// "VEHICLES" / "Tractors" / "TRAILERS") and this app's own export (a Location
// column). Rows for the same VIN on several sheets are combined.

const HEADER_RULES = [
  ['location', /location$/],
  ['soldDate', /^sold/],
  ['decalCompleted', /decal\s*completed/],
  ['mileageUpdated', /mileage\s*(updated|date)|odometer\s*date/],
  ['nextServiceMiles', /next\s*service\s*(mil|odo)/],
  ['nextServiceDate', /next\s*service/],
  ['lastService', /^last\s*service|service\s*cost|^photos$|^receipts?$/],   // export-only columns, ignored
  ['inspectionDue', /inspection/],
  ['samsaraRepair', /samsara.*(repair|relocat)/],
  ['samsara', /samsara/],
  ['repairStatus', /repair\s*status/],
  ['unitId', /^new\s*id|^unit(\s*(id|#|no\.?))?$|^vehicle\s*id/],
  ['oldId', /^(old\s*)?id\s*\\?#?$/],
  ['year', /^year$/],
  ['makeModel', /make|model/],
  ['vin', /serial|\bvin\b/],
  ['tag', /^tag|plate/],
  ['driver', /driver|route/],
  ['decal', /decal|colou?r/],
  ['mileage', /mileage|odometer|^miles$/],
  ['regExp', /registration/],
  ['status', /^status$/],
  ['type', /^(asset\s*)?type$/],
  ['notes', /^notes?/]
];

const normHeader = (s) => String(s === null || s === undefined ? '' : s).toLowerCase().replace(/\s+/g, ' ').replace(/[:\s]+$/, '').trim();

export function mapHeaderRow(row) {
  const map = {};
  (row || []).forEach((cell, i) => {
    const h = normHeader(cell);
    if (!h) return;
    for (const [key, re] of HEADER_RULES) {
      if (re.test(h)) { if (!(key in map)) map[key] = i; break; }
    }
  });
  return map;
}

// A vehicle heading row: has the VIN, or New ID + Year + Make & Model (so the
// export's Service Records / Moves sheets are not read as vehicles).
const isHeaderMap = (m) => Object.keys(m).length >= 3 && ('vin' in m || ('unitId' in m && 'year' in m && 'makeModel' in m));
const text = (v) => (v === null || v === undefined ? '' : v instanceof Date ? parseDateLoose(v) : String(v)).trim();

function sectionOf(row) {
  const cells = (row || []).map(text).filter(Boolean);
  if (cells.length !== 1) return null;
  return /^(vehicles|tractors?|trucks?|trailers?|box\s*trucks?|vans?|cars?|utility equipment|equipment|warehouse)$/i.test(cells[0]) ? cells[0] : null;
}

function statusFrom(notes, explicit) {
  const ex = String(explicit || '').toLowerCase();
  const hit = STATUSES.find((s) => s.toLowerCase() === ex);
  if (hit) return hit;
  const n = String(notes || '').toLowerCase();
  if (/\b(in|at)\s+(the\s+)?shop\b|being repaired|\bat (rush|river valley)\b|\bwrecked\b/.test(n)) return 'In Shop';
  if (/out of service|\boos\b/.test(n)) return 'Out of Service';
  return '';
}

// "Confirmed Working", "Good", "YES" -> Yes; "No Feed", "Disconnected",
// "Gateway offline" -> Needs Repair; "Not in Samsara", "NO" -> No.
export function samsaraFrom(text) {
  const t = String(text || '').toLowerCase().trim();
  if (!t) return '';
  if (/not (found )?in samsara/.test(t)) return 'No';
  if (/no feed|disconnect|offline|no camera|repair|wiring|battery|blocking/.test(t)) return 'Needs Repair';
  if (/^y(es)?\b|confirmed|working|^good\b/.test(t)) return 'Yes';
  if (/^no?\b/.test(t)) return 'No';
  return '';
}

// Forklifts, pallet jacks, floor scrubbers and the like on the same sheets.
const EQUIPMENT = /fork\s*lift|pallet\s*jack|walk(ie)?\s*rider|\brider\b|scrub|scrubber|srubber|scruber|sweeper/i;
// Sheets that list vehicles no longer in the fleet.
const SKIP_SHEET = /undoc/i;
// Sheets that list vehicles no longer in the fleet: read into the Archive.
const SOLD_SHEET = /sold|decommission|retired|inactive/i;
// "SOLD 5/31/2022", "Sold 9.7.26 (...)" -> the sale date.
export function soldDateFrom(notes) {
  const m = /\bsold\s*:?\s*(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})/i.exec(String(notes || ''));
  return m ? parseDateLoose(m[1] + '/' + m[2] + '/' + m[3]) : '';
}
// The New ID, without a label in front: "6BAY-T091234" -> T091234,
// "22724-V174665" -> V174665 (route 724), "NEW T259783" -> T259783.
export function cleanUnitId(v) {
  const raw = text(v).toUpperCase().replace(/^NEW\s+/, '').replace(/\s+/g, ' ').trim();
  const m = /(?:^|[-\s])((?:TL|BT|TR|T|V|C)\d{5,})$/.exec(raw);
  return m ? m[1] : raw;
}

// sheets: [{ name, rows: [[cell, ...], ...] }] -> [partial vehicle + _location]
// Sheets named for a place (Hot Springs, Morrilton) are read first and set
// the location; a sheet with a generic name (Sheet1) only fills in blanks for
// vehicles found on them (unless there are no named sheets at all).
export function parseWorkbookRows(sheets) {
  const usable = (sheets || []).filter((sh) => !SKIP_SHEET.test(sh.name || ''));
  const generic = (sh) => /^sheet\s*\d*$/i.test(sh.name || '');
  const sold = (sh) => SOLD_SHEET.test(sh.name || '');
  // Current location sheets first, then sold sheets, then generic ones.
  const ordered = usable.filter((sh) => !generic(sh) && !sold(sh))
    .concat(usable.filter((sh) => sold(sh) && !generic(sh)), usable.filter(generic));
  const found = [];
  for (const sheet of ordered) {
    const genericName = generic(sheet);
    const soldSheet = sold(sheet);
    let map = null, section = '';
    for (const row of sheet.rows || []) {
      const m = mapHeaderRow(row);
      if (isHeaderMap(m)) { map = m; section = ''; continue; }
      const sec = sectionOf(row);
      if (sec) { section = sec; continue; }
      if (!map || /equipment|warehouse/i.test(section)) continue;
      const get = (k) => (k in map ? row[map[k]] : undefined);
      const unitId = cleanUnitId(get('unitId'));
      const vin = normVin(get('vin'));
      const makeModel = text(get('makeModel')).replace(/\s+/g, ' ');
      if (EQUIPMENT.test(makeModel)) continue;
      if (!(vin.length >= 11 || /^(TL|BT|TR|T|V|C)\d{4,}$/.test(unitId))) continue;
      const samsaraText = text(get('samsara'));
      const repair = text(get('repairStatus'));
      const sam = samsaraFrom(samsaraText);
      const notes = [text(get('notes')), repair ? 'Repair status: ' + repair : '',
        samsaraText && sam !== 'Yes' && !/^(y|yes|n|no)$/i.test(samsaraText) ? 'Samsara: ' + samsaraText : ''].filter(Boolean).join('\n');
      const rec = {
        unitId,
        oldId: text(get('oldId')),
        year: parseNumberLoose(get('year')),
        makeModel,
        vin,
        tag: text(get('tag')),
        driver: text(get('driver')),
        decal: text(get('decal')),
        decalCompleted: text(get('decalCompleted')),
        mileage: parseNumberLoose(get('mileage')),
        mileageUpdated: parseDateLoose(get('mileageUpdated')),
        regExp: parseMonthLoose(get('regExp')),
        inspectionDue: parseDateLoose(get('inspectionDue')),
        nextServiceDate: parseDateLoose(get('nextServiceDate')),
        nextServiceMiles: parseNumberLoose(get('nextServiceMiles')),
        soldDate: parseDateLoose(get('soldDate')),
        notes,
        status: statusFrom([notes, samsaraText].join(' '), get('status'))
      };
      rec.samsara = /^y/i.test(text(get('samsaraRepair'))) && sam === 'Yes' ? 'Needs Repair' : sam;
      rec.type = inferType({ unitId, makeModel: rec.makeModel, section, explicit: text(get('type')) });
      const loc = text(get('location'));
      rec._location = loc || (genericName ? '' : String(sheet.name || '').trim());
      rec._supplementOnly = genericName;
      if (soldSheet) {
        rec._archived = true;
        rec.status = ARCHIVED;
        rec.soldDate = soldDateFrom(notes);
      }
      if (rec.year !== null && (rec.year < 1950 || rec.year > 2100)) rec.year = null;
      found.push(rec);
    }
  }
  // Combine rows for the same vehicle (VIN, else New ID): first non-empty value wins.
  const anyNamed = found.some((r) => !r._supplementOnly);
  const byVin = new Map(), byId = new Map();
  const out = [];
  for (const r of found) {
    const sameId = r.unitId && byId.get(r.unitId);
    const cur = (r.vin && byVin.get(r.vin)) || (sameId && !(r.vin && sameId.vin && sameId.vin !== r.vin) ? sameId : null);
    // A vehicle on a current sheet stays current even if a sold sheet lists it too.
    if (cur && r._archived && !cur._archived) continue;
    if (!cur) {
      if (r._supplementOnly && anyNamed) continue;
      if (r.vin) byVin.set(r.vin, r);
      if (r.unitId) byId.set(r.unitId, r);
      out.push(r);
      continue;
    }
    for (const [k, v] of Object.entries(r)) {
      if (k === '_supplementOnly' || k === '_archived') continue;
      if ((cur[k] === '' || cur[k] === null || cur[k] === undefined) && v !== '' && v !== null && v !== undefined) cur[k] = v;
    }
    if (cur.vin && !byVin.has(cur.vin)) byVin.set(cur.vin, cur);
    if (cur.unitId && !byId.has(cur.unitId)) byId.set(cur.unitId, cur);
  }
  for (const r of out) { delete r._supplementOnly; delete r._archived; }
  return out;
}

const IMPORT_KEYS = FIELDS.map((f) => f.key).filter((k) => k !== 'location');
const blank = (v) => v === '' || v === null || v === undefined;

// What importing `rows` into the current data changes. Matches existing
// vehicles by VIN, then New ID; fills/updates the fields the sheet has (an
// empty cell never clears a value); a different location records a move.
export function planImport({ vehicles = [], locations = [] }, rows, now = nowIso()) {
  const live = vehicles.filter((v) => !v.deleted);
  const locs = locations.map((l) => ({ ...l }));
  const addedLocations = [];
  const locId = (name, create = true) => {
    if (!name) return null;
    const n = name.trim().toLowerCase();
    let l = locs.find((x) => x.name.toLowerCase() === n || x.id === slug(name));
    if (!l && !create) return null;
    if (!l) { l = { id: slug(name), name: name.trim() }; locs.push(l); addedLocations.push(l.name); }
    return l.id;
  };
  const changed = [], moves = [];
  let added = 0, updated = 0, unchanged = 0, noLocation = 0;
  for (const r of rows) {
    const target = (r.vin && live.find((v) => normVin(v.vin) === r.vin)) || (r.unitId && live.find((v) => String(v.unitId || '').toUpperCase() === r.unitId));
    // A sold vehicle never adds a lot to the board: an unknown location goes in its notes.
    const archived = r.status === ARCHIVED;
    const loc = locId(r._location, !archived);
    if (!target) {
      const v = { id: uid(), createdAt: now, updatedAt: now, status: 'Active' };
      for (const k of IMPORT_KEYS) if (!blank(r[k])) v[k] = r[k];
      if (!v.unitId) v.unitId = suggestUnitId(v.type, v.year, v.vin);
      if (archived) {
        v.location = loc || '';
        if (!loc && r._location) v.notes = 'Location: ' + r._location.trim() + (v.notes ? '\n' + v.notes : '');
      } else {
        v.location = loc || (locs[0] && locs[0].id);
        if (!loc) noLocation++;
      }
      changed.push(v); added++;
      continue;
    }
    const v = { ...target };
    let diff = false;
    for (const k of IMPORT_KEYS) {
      if (blank(r[k]) || String(r[k]) === String(v[k] ?? '')) continue;
      v[k] = r[k]; diff = true;
    }
    if (loc && loc !== v.location) {
      moves.push({ id: uid(), vehicleId: v.id, from: v.location || '', to: loc, at: now, note: 'Excel import', updatedAt: now });
      v.location = loc; diff = true;
    }
    if (diff) { v.updatedAt = now; changed.push(v); updated++; } else unchanged++;
  }
  return { vehicles: changed, moves, locations: locs, addedLocations, summary: { added, updated, unchanged, noLocation } };
}

// ------------------------------------------------------------ photo import
// Photos are matched to vehicles by the New ID in their folder or file name
// (e.g. "Hot Springs/V174669/IMG_7719.jpeg"). T and TR mean the same truck
// ("T148702" folder = "TR148702" vehicle).
const ID_IN_TEXT = /(?:^|[^A-Z0-9])((TL|BT|TR|T|V|C)(\d{5,}))(?![0-9])/g;
const familyOf = (prefix) => (prefix === 'TR' ? 'T' : prefix);

function idKey(id) {
  const m = /^(TL|BT|TR|T|V|C)(\d{5,})$/.exec(String(id || '').toUpperCase().replace(/^NEW\s+/, '').trim());
  return m ? familyOf(m[1]) + m[2] : '';
}

export function matchPhotoToVehicle(path, vehicles) {
  const keys = new Map();
  for (const v of vehicles || []) {
    if (v.deleted) continue;
    const k = idKey(v.unitId);
    if (k && !keys.has(k)) keys.set(k, v);
  }
  // Look at the deepest folder first (the vehicle folder), then the file name.
  const parts = String(path || '').toUpperCase().split(/[\\/]+/).filter(Boolean).reverse();
  const order = parts.length > 1 ? parts.slice(1).concat(parts[0]) : parts;
  for (const part of order) {
    for (const m of part.matchAll(ID_IN_TEXT)) {
      const v = keys.get(familyOf(m[2]) + m[3]);
      if (v) return v;
    }
  }
  return null;
}

export const isImageName = (name) => /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(String(name || '')) && !/(^|\/)(__MACOSX|\._)/.test(String(name || ''));

// ---------------------------------------------------------- data quality
// The "Data check" list: likely typos and missing basics, so the fleet list
// stays trustworthy. A check can be marked "OK as is" per vehicle (dqIgnore).

const VIN_VALUES = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

// North American VINs (1981 on): 17 characters, no I, O or Q, and the 9th is
// a check digit computed from the others, which catches most typos.
export function vinCheck(vin, year) {
  const v = normVin(vin);
  if (!v) return { ok: false, code: 'vin-missing', text: 'No VIN' };
  if (year && Number(year) < 1981) return { ok: true };
  if (v.length !== 17) return { ok: false, code: 'vin-bad', text: 'VIN has ' + v.length + ' characters (should be 17)' };
  if (/[IOQ]/.test(v)) return { ok: false, code: 'vin-bad', text: 'VIN contains I, O or Q (never used in a VIN: probably 1 or 0)' };
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const c = v[i];
    sum += (/\d/.test(c) ? Number(c) : VIN_VALUES[c]) * VIN_WEIGHTS[i];
  }
  const check = sum % 11 === 10 ? 'X' : String(sum % 11);
  if (v[8] !== check) return { ok: false, code: 'vin-bad', text: 'VIN check digit doesn\'t match (probably a typo)' };
  return { ok: true };
}

export const DQ_CHECKS = {
  'vin-missing': 'No VIN',
  'vin-bad': 'VIN looks wrong',
  'dup-vin': 'Same VIN as another vehicle',
  'dup-tag': 'Same tag as another vehicle',
  'tag-missing': 'No tag',
  'reg-missing': 'No registration date',
  'mileage-stale': 'Mileage not updated in 90 days'
};

const normTag = (t) => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// Issues for every vehicle on the board (sold / retired ones are left out).
export function dataIssues(vehicles, today = new Date()) {
  const list = (vehicles || []).filter((v) => v && !v.deleted && !isArchived(v));
  const byVin = new Map(), byTag = new Map();
  for (const v of list) {
    const n = normVin(v.vin), t = normTag(v.tag);
    if (n) byVin.set(n, (byVin.get(n) || []).concat(v));
    if (t) byTag.set(t, (byTag.get(t) || []).concat(v));
  }
  const cutoff = addDays(isoDate(today), -90);
  const out = [];
  for (const v of list) {
    const skip = new Set(v.dqIgnore || []);
    const add = (code, text, level = 'warn') => { if (!skip.has(code)) out.push({ vehicleId: v.id, code, level, text }); };
    const vc = vinCheck(v.vin, v.year);
    if (!vc.ok) add(vc.code, vc.text, vc.code === 'vin-bad' ? 'bad' : 'warn');
    const n = normVin(v.vin), t = normTag(v.tag);
    if (n && byVin.get(n).length > 1) add('dup-vin', 'Same VIN as ' + byVin.get(n).filter((x) => x !== v).map(displayName).join(', '), 'bad');
    if (t && byTag.get(t).length > 1) add('dup-tag', 'Same tag as ' + byTag.get(t).filter((x) => x !== v).map(displayName).join(', '));
    if (!t) add('tag-missing', 'No tag');
    // Arkansas permanent trailer tags (PT…) never expire.
    if (!v.regExp && !(v.type === 'trailer' && /^PT/.test(t))) add('reg-missing', 'No registration date');
    if (v.type !== 'trailer') {
      if (!v.mileage) add('mileage-stale', 'No mileage recorded');
      else if (!v.mileageUpdated || v.mileageUpdated < cutoff) add('mileage-stale', 'Mileage last updated ' + (v.mileageUpdated ? fmtDate(v.mileageUpdated) : '(no date)'));
    }
  }
  return out;
}

// --------------------------------------------------------- documents

export const DOC_TYPES = ['Estimate', 'Invoice', 'Recall', 'Registration', 'Title', 'Insurance', 'Warranty', 'Inspection', 'Other'];
export const isDocFileName = (name) => /\.(pdf|jpe?g|png|webp|heic|heif|gif)$/i.test(String(name || ''));


// ------------------------------------------- files dropped in Drive folders
// A watched Drive folder (e.g. "Fleet") holds a folder per vehicle, named by
// its New ID: "Hot Springs/T091234/12.7.26". Only files inside a vehicle
// folder (at any depth below it) belong to that vehicle.

export function vehicleForFolderPath(path, vehicles) {
  const folders = String(path || '').split(/[\\/]+/).filter(Boolean).slice(0, -1).reverse();
  for (const f of folders) {
    const v = matchPhotoToVehicle(f, vehicles);
    if (v) return v;
  }
  return null;
}

// A picture whose name says it is paperwork goes to Documents, not Photos.
export const docLikeName = (name) => /\b(estimate|quote|invoice|receipt|registration|title|recall|insurance|warranty|inspection|cil|work ?order|bill)\b/i.test(String(name || '').replace(/[_.-]+/g, ' '));

const money = (s) => { const n = Number(String(s).replace(/[$,\s]/g, '')); return isNaN(n) ? null : n; };
const maxMoney = (text, re) => {
  let best = null;
  for (const m of text.matchAll(re)) { const n = money(m[m.length - 1]); if (n !== null && (best === null || n > best)) best = n; }
  return best;
};
const countOf = (text, re) => (text.match(re) || []).length;
const titleCase = (s) => s.toLowerCase().replace(/(^|[\s&/-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Llc|Inc)\b/g, (x) => x === 'Llc' ? 'LLC' : 'Inc');

const VENDOR_WORDS = ['Tractor', 'Truck', 'Trucks', 'Motors', 'Motor', 'Automotive', 'Auto', 'Tire', 'Tires', 'Service', 'Services', 'Repair', 'Diesel',
  'Equipment', 'Ford', 'Chevrolet', 'Chevy', 'Dodge', 'Toyota', 'Nissan', 'Peterbilt', 'Kenworth', 'Freightliner', 'Inc', 'LLC', 'Co', 'Company',
  'Garage', 'Collision', 'Glass', 'Lube', 'Leasing', 'Rental', 'Penske', 'Ryder', 'Trailers', 'Center'];
const VENDOR_RE = new RegExp('\\b((?:[A-Z][A-Za-z\'.&-]*)(?:[ \\t]+(?:[A-Z][A-Za-z\'.&-]*|&|of)){0,4}[ \\t]+(?:' +
  VENDOR_WORDS.map((w) => w + '|' + w.toUpperCase()).join('|') + '))\\b\\.?', 'g');
const NOT_VENDOR = /beverage|^(the|all|customer|service|total|shop|outsource|your|our|this|we|please)\b/i;

const DATE_RES = [
  /\b(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/g,
  /\b(\d{4})-(\d{2})-(\d{2})\b/g,
  /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/gi
];
function firstDate(text, today) {
  const max = (today.getFullYear() + 1) + '-12-31';
  let best = null;
  for (const re of DATE_RES) {
    for (const m of text.matchAll(re)) {
      let iso = '';
      if (/^\d{4}$/.test(m[1])) iso = m[1] + '-' + m[2] + '-' + m[3];
      else if (/^\d/.test(m[1])) iso = parseDateLoose(m[1] + '/' + m[2] + '/' + m[3]);
      else iso = m[3] + '-' + pad(MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1) + '-' + pad(m[2]);
      const [y, mo, d] = iso.split('-').map(Number);
      if (!(y >= 2000 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) || iso > max) continue;
      if (!best || m.index < best.at) best = { iso, at: m.index };
      break;
    }
  }
  return best ? best.iso : '';
}

// The odometer: a 4-7 digit number shortly after "odometer", "mileage",
// "miles" or "usage" (never a $ amount, a year or a phone number).
function findMileage(text) {
  for (const k of text.matchAll(/\b(odometer|odom|odo|mileage|miles in|miles|mi in|usage 1|hubometer)\b/gi)) {
    const win = text.slice(k.index + k[0].length, k.index + k[0].length + 40);
    for (const m of win.matchAll(/(\$\s?)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(-\d)?/g)) {
      if (m[1] || m[4]) continue;
      const n = Number(m[2].replace(/,/g, ''));
      if (/^(19|20)\d\d$/.test(m[2]) && !m[3]) continue;
      if (n >= 1000 && n <= 3000000) return Math.round(n);
    }
  }
  return null;
}

const SCORES = [
  ['Estimate', /\b(estimates?|quotes?|quotation)\b/gi, 2],
  ['Invoice', /\b(invoice|receipt|paid in full|amount paid|total due|amount due|balance due|thank you for your business)\b/gi, 1],
  ['Recall', /\b(recall|safety campaign|customer interest|cil)\b/gi, 2],
  ['Registration', /\b(registration|renewal notice|license plate)\b/gi, 1],
  ['Title', /\b(certificate of title|title number|lienholder)\b/gi, 2],
  ['Insurance', /\b(insurance|insured|policy (?:number|period))\b/gi, 1],
  ['Warranty', /\bwarranty\b/gi, 1],
  ['Inspection', /\b(inspection|inspector)\b/gi, 1]
];

// What a document says about itself: its type, shop, number, date, totals,
// odometer and the work, from its text (read by Google Drive) and its file
// name. Everything is a best guess; any of it can be blank.
export function readDocInfo(text, fileName = '', today = new Date()) {
  const t = String(text || '').replace(/\\([*_[\]#])/g, '$1').replace(/\r/g, '');
  const base = String(fileName || '').replace(/\.(?=[a-z0-9]*[a-z])[a-z0-9]{2,5}$/i, '');   // "12.7.26" has no extension
  let docType = 'Other', top = 0;
  for (const [type, re, w] of SCORES) {
    const s = (countOf(t, re) + 3 * countOf(base, re)) * w;
    if (s > top) { top = s; docType = type; }
  }
  if (top < 2) docType = 'Other';

  const vendors = new Map();
  for (const m of t.matchAll(VENDOR_RE)) {
    const name = m[1].trim();
    if (NOT_VENDOR.test(name) || name.split(/\s+/).length < 2) continue;
    const key = name.toLowerCase();
    vendors.set(key, { name, n: ((vendors.get(key) || {}).n || 0) + 1 });
  }
  const vendorHit = [...vendors.values()].sort((a, b) => b.n - a.n)[0];
  const vendor = vendorHit ? (vendorHit.name === vendorHit.name.toUpperCase() ? titleCase(vendorHit.name) : vendorHit.name) : '';

  const nums = new Map();
  for (const m of t.matchAll(/\b(?:estimate|invoice|quote|work order|repair order|ro|order|ticket)\s*(?:#|no\.?|number)?\s*:?\s*#?\s*([A-Z0-9]{1,6}-\s?[A-Z0-9]{3,}|[A-Z0-9]{4,})\b/gi)) {
    const n = m[1].replace(/\s+/g, '').toUpperCase();
    if (!/\d/.test(n) || /^(19|20)\d\d$/.test(n)) continue;
    nums.set(n, (nums.get(n) || 0) + 1);
  }
  const number = [...nums.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';

  const date = firstDate(t, today) || parseDateLoose(base) || '';
  const total = maxMoney(t, /\b(?:grand total|total due|amount due|balance due|invoice total|total)\s*:?\s*\$\s*([\d,]+\.\d{2})/gi);
  const labor = maxMoney(t, /\blabor\b[^$\n]{0,15}\$\s*([\d,]+\.\d{2})/gi);
  const parts = maxMoney(t, /\bparts?\b[^$\n]{0,15}\$\s*([\d,]+\.\d{2})/gi);
  const tax = maxMoney(t, /\b(?:sales )?tax\b[^$\n]{0,10}\$\s*([\d,]+\.\d{2})/gi);
  const mileage = findMileage(t);

  let work = '';
  const w = /(?:complaint|concern|customer states|customer request|work requested|reason for (?:visit|repair)|description of work|job description)\s*[:-]\s*([^\n]{4,120})/i.exec(t);
  if (w) {
    work = w[1].replace(/\s+/g, ' ').trim()
      .replace(/^(the\s+)?customer\s+/i, '').replace(/^(wants|requests|requested|states|would like)\s+(a\s+|an\s+)?/i, '')
      .replace(/^(quote|estimate|price)\s+(on|for)\s+/i, '').replace(/[.\s]+$/, '');
    if (work === work.toUpperCase()) work = work.toLowerCase();
    work = work.slice(0, 80);
  }

  const dateLike = /^\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s*$/.test(base);
  let title = [vendor, docType === 'Other' ? '' : docType.toLowerCase(), number].filter(Boolean).join(' ');
  if (title && !vendor && !number) title = '';
  if (title && work) title += ' – ' + work;
  if (!title) title = base && !dateLike ? base : (docType === 'Other' ? 'Document' : docType) + (work ? ' – ' + work : '');
  title = title.charAt(0).toUpperCase() + title.slice(1);

  const lines = [];
  const amounts = [total !== null ? 'Total ' + fmtMoney(total) : '', labor ? 'Labor ' + fmtMoney(labor) : '', parts ? 'Parts ' + fmtMoney(parts) : '', tax ? 'Tax ' + fmtMoney(tax) : ''].filter(Boolean);
  if (amounts.length) lines.push(amounts.join(' · '));
  if (mileage) lines.push('Odometer ' + fmtMiles(mileage));
  return { docType, vendor, number, date, total, labor, parts, tax, mileage, work, title, notes: lines.join('\n') };
}

// The vehicle changes a picked-up document brings: a higher odometer reading
// (never lower, never a jump of 150,000+ miles, never older than the last).
export function mileageFromDoc(v, info, today = isoDate()) {
  if (!v || !info || !info.mileage || v.type === 'trailer') return null;
  const cur = Number(v.mileage) || 0;
  if (cur && (info.mileage <= cur || info.mileage - cur > 150000)) return null;
  const date = info.date && info.date <= today ? info.date : today;
  if (v.mileageUpdated && date < v.mileageUpdated) return null;
  return { mileage: info.mileage, mileageUpdated: date };
}

// A paid invoice also becomes a service record.
export function serviceFromDoc(v, info, docId) {
  if (!v || !info || info.docType !== 'Invoice' || info.total === null || info.total === undefined) return null;
  const all = (info.work + ' ' + info.title).toLowerCase();
  const category = /\btires?\b/.test(all) ? 'Tires' : /\bbrakes?\b/.test(all) ? 'Brakes' : /oil change|\bpm\b|lube|preventive/.test(all) ? 'Oil Change / PM'
    : /dot|annual inspection/.test(all) ? 'DOT Inspection' : 'Repair';
  return {
    vehicleId: v.id, date: info.date || isoDate(), mileage: info.mileage || '', vendor: info.vendor || '', category,
    description: (info.work ? info.work.charAt(0).toUpperCase() + info.work.slice(1) : info.title) + ' (invoice in Documents)',
    cost: info.total, invoiceNo: info.number || '', photoIds: [], documentId: docId || ''
  };
}

// ------------------------------------------------------ recently deleted

export const RESTORE_DAYS = 30;
export const deletedAtOf = (r) => (r && (r.deletedAt || r.updatedAt)) || '';

// Records deleted within the last 30 days that can be restored on their own:
// a picture deleted with its vehicle comes back with the vehicle.
export function recentlyDeleted(data, now = new Date()) {
  const since = new Date(now.getTime() - RESTORE_DAYS * 86400000).toISOString();
  const out = [];
  for (const c of ['vehicles', 'services', 'photos', 'documents']) {
    for (const r of (data && data[c]) || []) {
      if (!r.deleted || r.deletedWith || r.movedTo || deletedAtOf(r) < since) continue;
      out.push({ collection: c, record: r, at: deletedAtOf(r) });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

// --------------------------------------------------------- CSV + Samsara

// RFC 4180 CSV (quoted fields, "" for a quote, CRLF or LF) to rows of text.
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

// A Samsara odometer / vehicle export (CSV or Excel): find the vehicle
// (VIN first, then the New ID or ID # in its name, then the tag) and its
// latest odometer reading. A reading lower than the app's is not applied
// unless asked (it is usually a typo or a replaced gauge).
export function planMileageImport(vehicles, rows, today = new Date()) {
  const H = (x) => String(x === null || x === undefined ? '' : x).toLowerCase().trim();
  let hi = -1, cols = null;
  for (let i = 0; i < Math.min(rows.length, 15) && hi < 0; i++) {
    const h = (rows[i] || []).map(H);
    const odo = h.findIndex((x) => /odometer/.test(x)) >= 0 ? h.findIndex((x) => /odometer/.test(x))
      : h.findIndex((x) => /^(current )?(mileage|miles)\b/.test(x) && !/driven|trip|since/.test(x));
    if (odo < 0) continue;
    hi = i;
    cols = {
      odo, km: /\bkm\b|kilomet/.test(h[odo]),
      vin: h.findIndex((x) => /\bvin\b|serial/.test(x)),
      name: h.findIndex((x) => /^(vehicle|vehicle name|name|asset|asset name|unit|unit id|vehicle id)$/.test(x)),
      plate: h.findIndex((x) => /plate|tag/.test(x)),
      date: h.findIndex((x) => /time|date|as of|updated/.test(x) && !/engine/.test(x))
    };
  }
  if (hi < 0) return { error: 'No odometer or mileage column found. Export the vehicle odometer report from Samsara as CSV or Excel.' };
  const live = (vehicles || []).filter((v) => v && !v.deleted && !isArchived(v));
  const byVin = new Map(live.filter((v) => normVin(v.vin)).map((v) => [normVin(v.vin), v]));
  const byTag = new Map(live.filter((v) => normTag(v.tag)).map((v) => [normTag(v.tag), v]));
  const byOld = new Map(live.filter((v) => v.oldId).map((v) => [String(v.oldId).trim().toUpperCase(), v]));
  const best = new Map(), unmatched = [];
  const get = (r, i) => (i >= 0 ? r[i] : '');
  for (const r of rows.slice(hi + 1)) {
    let miles = parseNumberLoose(String(get(r, cols.odo) ?? '').replace(/[^\d.,-]/g, ''));
    if (miles === null || miles <= 0) continue;
    if (cols.km) miles = miles * 0.621371;
    miles = Math.round(miles);
    const name = String(get(r, cols.name) ?? '').trim();
    const vin = normVin(get(r, cols.vin));
    const v = (vin && byVin.get(vin)) || (name && (matchPhotoToVehicle(name, live) || byOld.get(name.toUpperCase()) || byTag.get(normTag(name)))) ||
      byTag.get(normTag(get(r, cols.plate))) || null;
    if (!v) { unmatched.push(name || vin || '(no name)'); continue; }
    const date = parseDateLoose(get(r, cols.date)) || isoDate(today);
    const cur = best.get(v.id);
    if (!cur || date > cur.date || (date === cur.date && miles > cur.miles)) best.set(v.id, { v, miles, date });
  }
  const items = [...best.values()].sort((a, b) => compareUnit(a.v, b.v)).map(({ v, miles, date }) => {
    const from = Number(v.mileage) || 0;
    return { vehicleId: v.id, name: displayName(v), from, to: miles, date, change: miles > from ? 'up' : miles === from ? 'same' : 'lower' };
  });
  return { items, unmatched, km: cols.km };
}
