// Excel export and import (ExcelJS, loaded only when needed from vendor/).
// The workbook follows the house style of the ABS reports: bold Calibri 11,
// blue #0070C0 heading row with white text, headings in row 1 and data from
// row 2, frozen heading, no gridlines, columns sized to fit, no wrapping,
// US Letter landscape, Narrow margins, all columns on one page wide.
import * as store from './store.js';
import { TYPES, typeById, STATUSES, ARCHIVED, isArchived, parseWorkbookRows, compareUnit, vehicleAlerts } from './model.js';
import { fileLink } from './drive.js';

let loading = null;
export function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/exceljs.min.js';
      s.onload = () => resolve(window.ExcelJS);
      s.onerror = () => { loading = null; reject(new Error('Could not load the Excel library (are you offline on first use?)')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

const BLUE = 'FF0070C0', LINE = 'FFD9D9D9';
const FMT = { date: 'm/d/yyyy', month: 'mmm-yy', miles: '#,##0', count: '#,##0', money: '$#,##0.00', year: '0', datetime: 'm/d/yyyy h:mm AM/PM' };

const toDate = (iso) => {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(iso || '');
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3] || 1))) : null;
};
// A moment in time as the local wall-clock time Excel will show.
const toLocalDateTime = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d) ? new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes())) : null;
};

function shown(kind, v) {
  if (v === null || v === undefined || v === '') return '';
  if (kind === 'date') return '12/31/2026';
  if (kind === 'datetime') return '12/31/2026 12:00 PM';
  if (kind === 'month') return 'Jul-26';
  if (kind === 'miles' || kind === 'count') return Number(v).toLocaleString('en-US');
  if (kind === 'money') return '$' + Number(v).toFixed(2) + ',';
  if (kind === 'link') return String(v.text || '');
  return String(v);
}

// cols: [{ label, kind, value(row) }]; kind: text | date | month | miles |
// count | money | year | datetime | link ({ text, url })
function addSheet(wb, name, cols, rows, { table } = {}) {
  const ws = wb.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 1, showGridLines: false }],
    properties: { defaultRowHeight: 15 },
    pageSetup: { paperSize: 1, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.25, right: 0.25, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 } }
  });
  const values = rows.map((r) => cols.map((c) => {
    const v = c.value(r);
    if (v === null || v === undefined || v === '') return null;
    if (c.kind === 'date' || c.kind === 'month') return toDate(v);
    if (c.kind === 'datetime') return toLocalDateTime(v);
    if (c.kind === 'link') return v.url ? { text: v.text, hyperlink: v.url } : v.text || null;
    if (['miles', 'count', 'money', 'year'].includes(c.kind)) return isNaN(Number(v)) ? null : Number(v);
    return String(v);
  }));
  if (table && rows.length) {
    ws.addTable({
      name: table, ref: 'A1', headerRow: true,
      style: { theme: 'TableStyleLight1', showRowStripes: false },
      columns: cols.map((c) => ({ name: c.label, filterButton: true })),
      rows: values
    });
  } else {
    ws.getRow(1).values = cols.map((c) => c.label);
    values.forEach((v, i) => { ws.getRow(i + 2).values = v; });
  }
  const thin = { style: 'thin', color: { argb: LINE } };
  const head = ws.getRow(1);
  head.height = 15;
  cols.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLUE } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: false };
    cell.border = { bottom: thin };
  });
  values.forEach((v, r) => {
    const row = ws.getRow(r + 2);
    row.height = 15;
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      const isLink = c.kind === 'link' && v[i] && typeof v[i] === 'object';
      cell.font = { name: 'Calibri', size: 11, bold: true, ...(isLink ? { color: { argb: BLUE }, underline: true } : {}) };
      if (FMT[c.kind]) cell.numFmt = FMT[c.kind];
      cell.alignment = { horizontal: ['text', 'link', undefined].includes(c.kind) ? 'left' : 'center', vertical: 'middle', wrapText: false };
      cell.border = { bottom: thin };
    });
  });
  cols.forEach((c, i) => {
    let len = c.label.length + (table ? 3 : 0);
    rows.forEach((r) => { len = Math.max(len, shown(c.kind, c.value(r)).length); });
    const w = Math.min(70, Math.max(6, Math.ceil(len * 1.1 + 2)));
    ws.getColumn(i + 1).width = w === 9 ? 9.29 : w;
  });
  return ws;
}

const typeOrder = (v) => TYPES.findIndex((t) => t.id === v.type);

export async function buildWorkbook() {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ABS Fleet';
  wb.created = new Date();

  const allVehicles = store.live('vehicles');
  const vehicles = allVehicles.filter((v) => !isArchived(v));   // the current fleet
  const archived = allVehicles.filter(isArchived);
  const services = store.live('services');
  const photos = store.live('photos');
  const locs = store.locations();
  const locIndex = (id) => { const i = locs.findIndex((l) => l.id === id); return i < 0 ? 999 : i; };
  const sorted = allVehicles.slice().sort((a, b) => locIndex(a.location) - locIndex(b.location) || typeOrder(a) - typeOrder(b) || compareUnit(a, b));
  const svcBy = new Map();
  for (const s of services) { if (!svcBy.has(s.vehicleId)) svcBy.set(s.vehicleId, []); svcBy.get(s.vehicleId).push(s); }
  const lastSvc = (v) => (svcBy.get(v.id) || []).reduce((m, s) => (!m || String(s.date) > String(m.date) ? s : m), null);
  const svcCost = (v) => (svcBy.get(v.id) || []).reduce((t, s) => t + (Number(s.cost) || 0), 0);
  const vById = new Map(allVehicles.map((v) => [v.id, v]));
  const unit = (id) => (vById.get(id) || {}).unitId || '';

  // Summary: vehicles per location and type, plus status and reminders.
  const summaryCols = [{ label: 'Location', kind: 'text', value: (r) => r.name }]
    .concat(TYPES.map((t) => ({ label: t.plural, kind: 'count', value: (r) => r.byType[t.id] })))
    .concat([
      { label: 'Total', kind: 'count', value: (r) => r.total },
      ...STATUSES.slice(1).filter((s) => s !== ARCHIVED).map((s) => ({ label: s, kind: 'count', value: (r) => r.byStatus[s] })),
      { label: 'Reminders', kind: 'count', value: (r) => r.alerts }
    ]);
  const summarize = (name, list) => {
    const r = { name, byType: {}, byStatus: {}, total: list.length, alerts: 0 };
    TYPES.forEach((t) => { r.byType[t.id] = list.filter((v) => v.type === t.id).length; });
    STATUSES.forEach((s) => { r.byStatus[s] = list.filter((v) => (v.status || 'Active') === s).length; });
    r.alerts = list.filter((v) => vehicleAlerts(v, new Date(), store.docsFor(v.id)).length).length;
    return r;
  };
  const summaryRows = locs.map((l) => summarize(l.name, vehicles.filter((v) => v.location === l.id)));
  const elsewhere = vehicles.filter((v) => !locs.some((l) => l.id === v.location));
  if (elsewhere.length) summaryRows.push(summarize('Unassigned', elsewhere));
  summaryRows.push(summarize('All Locations', vehicles));
  addSheet(wb, 'Summary', summaryCols, summaryRows);

  // Vehicle columns (headings the Import reads back).
  const vehicleCols = [
    { label: 'Location', kind: 'text', value: (v) => store.locationName(v.location) },
    { label: 'New ID', kind: 'text', value: (v) => v.unitId },
    { label: 'ID #', kind: 'text', value: (v) => v.oldId },
    { label: 'Type', kind: 'text', value: (v) => typeById(v.type).label },
    { label: 'Year', kind: 'year', value: (v) => v.year },
    { label: 'Make & Model', kind: 'text', value: (v) => v.makeModel },
    { label: 'VIN (Serial)', kind: 'text', value: (v) => v.vin },
    { label: 'Tag', kind: 'text', value: (v) => v.tag },
    { label: 'Registration Exp.', kind: 'month', value: (v) => v.regExp },
    { label: 'Driver / Route', kind: 'text', value: (v) => v.driver },
    { label: 'Decal / Color', kind: 'text', value: (v) => v.decal },
    { label: 'Decal Completed', kind: 'text', value: (v) => v.decalCompleted },
    { label: 'Mileage', kind: 'miles', value: (v) => v.mileage },
    { label: 'Mileage Updated', kind: 'date', value: (v) => v.mileageUpdated },
    { label: 'Status', kind: 'text', value: (v) => v.status || 'Active' },
    { label: 'Sold / Retired Date', kind: 'date', value: (v) => v.soldDate },
    { label: 'Samsara', kind: 'text', value: (v) => v.samsara },
    { label: 'DOT Inspection Due', kind: 'date', value: (v) => v.inspectionDue },
    { label: 'Next Service Date', kind: 'date', value: (v) => v.nextServiceDate },
    { label: 'Next Service Mileage', kind: 'miles', value: (v) => v.nextServiceMiles },
    { label: 'Last Service Date', kind: 'date', value: (v) => (lastSvc(v) || {}).date },
    { label: 'Service Cost', kind: 'money', value: (v) => svcCost(v) || null },
    { label: 'Reminders', kind: 'text', value: (v) => vehicleAlerts(v, new Date(), store.docsFor(v.id)).map((a) => a.text).join('; ') },
    { label: 'Notes', kind: 'text', value: (v) => v.notes }
  ];
  addSheet(wb, 'All Vehicles', vehicleCols, sorted, { table: 'AllVehicles' });
  const perLocCols = vehicleCols.slice(1);
  const used = new Set(['summary', 'all vehicles', 'archive', 'service records', 'documents', 'moves', 'photos']);
  for (const l of locs) {
    let nm = l.name.replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 31) || 'Location';
    while (used.has(nm.toLowerCase())) nm = nm.slice(0, 28) + ' 2';
    used.add(nm.toLowerCase());
    addSheet(wb, nm, perLocCols, sorted.filter((v) => v.location === l.id && !isArchived(v)));
  }
  // Sold / retired vehicles, newest sale first.
  addSheet(wb, 'Archive', vehicleCols, archived.slice().sort((a, b) => String(b.soldDate || '').localeCompare(String(a.soldDate || '')) || compareUnit(a, b)));

  const photoById = new Map(photos.map((p) => [p.id, p]));
  const serviceCols = [
    { label: 'New ID', kind: 'text', value: (s) => unit(s.vehicleId) },
    { label: 'Make & Model', kind: 'text', value: (s) => (vById.get(s.vehicleId) || {}).makeModel },
    { label: 'Location', kind: 'text', value: (s) => store.locationName((vById.get(s.vehicleId) || {}).location) },
    { label: 'Date', kind: 'date', value: (s) => s.date },
    { label: 'Mileage', kind: 'miles', value: (s) => s.mileage },
    { label: 'Category', kind: 'text', value: (s) => s.category },
    { label: 'Vendor', kind: 'text', value: (s) => s.vendor },
    { label: 'Description', kind: 'text', value: (s) => s.description },
    { label: 'Invoice #', kind: 'text', value: (s) => s.invoiceNo },
    { label: 'Cost', kind: 'money', value: (s) => s.cost },
    { label: 'Receipt', kind: 'link', value: (s) => {
      const ps = (s.photoIds || []).map((id) => photoById.get(id)).filter(Boolean);
      if (!ps.length) return null;
      const first = ps.find((p) => p.driveId);
      return { text: ps.length === 1 ? 'Receipt' : ps.length + ' receipts', url: first ? fileLink(first.driveId) : '' };
    } }
  ];
  const svcRows = services.filter((s) => vById.has(s.vehicleId)).sort((a, b) => String(b.date).localeCompare(String(a.date)) || unit(a.vehicleId).localeCompare(unit(b.vehicleId)));
  addSheet(wb, 'Service Records', serviceCols, svcRows, { table: 'ServiceRecords' });

  // Recall letters, registrations, titles and other paperwork.
  const docCols = [
    { label: 'New ID', kind: 'text', value: (d) => unit(d.vehicleId) },
    { label: 'Make & Model', kind: 'text', value: (d) => (vById.get(d.vehicleId) || {}).makeModel },
    { label: 'Location', kind: 'text', value: (d) => store.locationName((vById.get(d.vehicleId) || {}).location) },
    { label: 'Type', kind: 'text', value: (d) => d.docType },
    { label: 'Title', kind: 'text', value: (d) => d.title },
    { label: 'Status', kind: 'text', value: (d) => (d.docType === 'Recall' ? d.status || 'Open' : '') },
    { label: 'Issued', kind: 'date', value: (d) => d.issued },
    { label: 'Expires', kind: 'date', value: (d) => d.expires },
    { label: 'Notes', kind: 'text', value: (d) => d.notes },
    { label: 'Google Drive', kind: 'link', value: (d) => (d.driveId ? { text: 'Open document', url: fileLink(d.driveId) } : { text: 'Not synced yet', url: '' }) }
  ];
  const docRows = store.live('documents').filter((d) => vById.has(d.vehicleId)).sort((a, b) => unit(a.vehicleId).localeCompare(unit(b.vehicleId)) || String(b.issued || '').localeCompare(String(a.issued || '')));
  addSheet(wb, 'Documents', docCols, docRows, { table: 'Documents' });

  const moveCols = [
    { label: 'Date / Time', kind: 'datetime', value: (m) => m.at },
    { label: 'New ID', kind: 'text', value: (m) => unit(m.vehicleId) },
    { label: 'Make & Model', kind: 'text', value: (m) => (vById.get(m.vehicleId) || {}).makeModel },
    { label: 'From', kind: 'text', value: (m) => store.locationName(m.from) },
    { label: 'To', kind: 'text', value: (m) => store.locationName(m.to) },
    { label: 'Note', kind: 'text', value: (m) => m.note }
  ];
  const moveRows = store.live('moves').filter((m) => vById.has(m.vehicleId)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  addSheet(wb, 'Moves', moveCols, moveRows, { table: 'Moves' });

  const photoCols = [
    { label: 'New ID', kind: 'text', value: (p) => unit(p.vehicleId) },
    { label: 'Kind', kind: 'text', value: (p) => (p.kind === 'receipt' ? 'Receipt' : 'Vehicle photo') },
    { label: 'Date Taken', kind: 'datetime', value: (p) => p.takenAt },
    { label: 'Service Date', kind: 'date', value: (p) => (p.serviceId && (store.byId('services', p.serviceId) || {}).date) || '' },
    { label: 'Caption', kind: 'text', value: (p) => p.caption },
    { label: 'Google Drive', kind: 'link', value: (p) => (p.driveId ? { text: 'Open photo', url: fileLink(p.driveId) } : { text: 'Not synced yet', url: '' }) }
  ];
  const photoRows = photos.filter((p) => vById.has(p.vehicleId)).sort((a, b) => unit(a.vehicleId).localeCompare(unit(b.vehicleId)) || String(b.takenAt).localeCompare(String(a.takenAt)));
  addSheet(wb, 'Photos', photoCols, photoRows, { table: 'Photos' });

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------------------------------------------------------------- import

function cellValue(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return cellValue(v.result);
    if ('text' in v) return cellValue(v.text);
    if ('error' in v) return null;
    return null;
  }
  return v;
}

// The first visible sheet as rows of cell values (for the Samsara import).
export async function readTable(file) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  let rows = null;
  wb.eachSheet((ws) => {
    if (rows || (ws.state && ws.state !== 'visible')) return;
    rows = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => { vals[col - 1] = cellValue(cell.value); });
      rows.push(Array.from(vals, (x) => (x === undefined ? null : x)));
    });
  });
  return rows || [];
}

export async function readWorkbook(file) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const sheets = [];
  wb.eachSheet((ws) => {
    if (ws.state && ws.state !== 'visible') return;
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => { vals[col - 1] = cellValue(cell.value); });
      rows.push(vals);
    });
    sheets.push({ name: ws.name, rows });
  });
  return parseWorkbookRows(sheets);
}
