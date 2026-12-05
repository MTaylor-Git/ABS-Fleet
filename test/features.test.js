// Data check, documents in reminders, recently deleted, CSV and the Samsara
// mileage import (js/model.js). Made-up vehicles; the VINs are valid examples.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vinCheck, dataIssues, vehicleAlerts, recentlyDeleted, parseCsv, planMileageImport, mergeData, signature } from '../js/model.js';

const GOOD = '1FTYE1ZMXHKA90001';   // check digit X

test('VIN check digit, length and letters', () => {
  assert.deepEqual(vinCheck(GOOD), { ok: true });
  assert.equal(vinCheck('2XP8AJ8X3TM900002').ok, true);
  assert.equal(vinCheck('1FTYE1ZM2HKA90001').code, 'vin-bad');           // one digit off
  assert.match(vinCheck('1FTYE1ZMXHKA9000').text, /16 characters/);
  assert.match(vinCheck('1FTYE1ZMXHKA9000O').text, /I, O or Q/);
  assert.equal(vinCheck('').code, 'vin-missing');
  assert.equal(vinCheck('ABC123', 1978).ok, true);                        // before 17-digit VINs
});

test('data check: duplicates, missing basics, stale mileage, OK-as-is', () => {
  const today = new Date(2026, 11, 5);
  const base = { deleted: false, status: 'Active', regExp: '2027-03', mileageUpdated: '2026-11-20', mileage: 1000 };
  const vs = [
    { ...base, id: 'a', unitId: 'V170001', type: 'van', vin: GOOD, tag: 'AAA 111' },
    { ...base, id: 'b', unitId: 'V170002', type: 'van', vin: GOOD, tag: 'aaa111' },
    { ...base, id: 'c', unitId: 'TL000003', type: 'trailer', vin: '2XP8AJ8X3TM900002', tag: 'PT 123', regExp: '', mileage: null },
    { ...base, id: 'd', unitId: 'T250004', type: 'truck', vin: '2XP8AJ8X3TM900002', tag: '', regExp: '', mileageUpdated: '2026-01-02', dqIgnore: ['tag-missing'] },
    { ...base, id: 'e', unitId: 'C190005', type: 'car', vin: GOOD, status: 'Sold / Retired' }
  ];
  const by = (id) => dataIssues(vs, today).filter((i) => i.vehicleId === id).map((i) => i.code).sort();
  assert.deepEqual(by('a'), ['dup-tag', 'dup-vin']);
  assert.deepEqual(by('c'), ['dup-vin']);                // trailer: PT tag, no mileage needed
  assert.deepEqual(by('d'), ['dup-vin', 'mileage-stale', 'reg-missing']);   // tag-missing marked OK
  assert.deepEqual(by('e'), []);                         // archived vehicles are left out
});

test('documents add reminders: open recalls and expiring paperwork', () => {
  const today = new Date(2026, 11, 5);
  const docs = [
    { docType: 'Recall', title: 'CIL 99-050', status: 'Open' },
    { docType: 'Recall', title: 'Old', status: 'Closed' },
    { docType: 'Insurance', expires: '2026-12-01' },
    { docType: 'Registration', expires: '2026-12-20' },
    { docType: 'Warranty', expires: '2028-01-01' },
    { docType: 'Title', expires: '2026-12-02', deleted: true }
  ];
  assert.deepEqual(vehicleAlerts({}, today, docs).map((a) => a.level + ': ' + a.text), [
    'warn: Open recall: CIL 99-050', 'bad: Insurance expired 12/1/2026', 'warn: Registration expires 12/20/2026'
  ]);
});

test('recently deleted: last 30 days, newest first, children come back with their parent', () => {
  const now = new Date('2026-12-05T12:00:00Z');
  const data = {
    vehicles: [{ id: 'v', deleted: true, deletedAt: '2026-12-04T10:00:00Z' }, { id: 'w', deleted: false }],
    services: [{ id: 's', deleted: true, deletedAt: '2026-12-04T10:00:00Z', deletedWith: 'v' }],
    photos: [{ id: 'p', deleted: true, updatedAt: '2026-12-05T09:00:00Z' }, { id: 'old', deleted: true, deletedAt: '2026-10-01T00:00:00Z' }, { id: 'm', deleted: true, deletedAt: '2026-12-05T09:30:00Z', movedTo: 'doc1' }],
    documents: []
  };
  assert.deepEqual(recentlyDeleted(data, now).map((x) => x.collection + ':' + x.record.id), ['photos:p', 'vehicles:v']);
});

test('documents sync like the other records', () => {
  const a = { documents: [{ id: 'd', updatedAt: '2026-12-01' }] }, b = { documents: [{ id: 'd', updatedAt: '2026-12-02', status: 'Closed' }] };
  assert.equal(mergeData(a, b).documents[0].status, 'Closed');
  assert.notEqual(signature(a), signature(b));
  assert.deepEqual(mergeData({}, null).documents, []);
});

test('CSV with quotes, commas, blank lines and CRLF', () => {
  assert.deepEqual(parseCsv('﻿Name,Odometer (mi)\r\n"T25, 0002","12,500"\r\n\r\n"Say ""hi""",7\n'), [['Name', 'Odometer (mi)'], ['T25, 0002', '12,500'], ['Say "hi"', '7']]);
});

test('Samsara mileage: match by VIN, New ID or ID # in the name, tag; newest reading wins', () => {
  const vs = [
    { id: 'a', unitId: 'T250002', vin: '2XP8AJ8X3TM900002', tag: 'Z90001', mileage: 12000, type: 'truck' },
    { id: 'b', unitId: 'TR140001', oldId: '799', vin: '', tag: 'Z 900002', mileage: 90000, type: 'truck' },
    { id: 'c', unitId: 'V170001', vin: GOOD, tag: 'ZZ44AA', mileage: 50000, type: 'van' },
    { id: 'd', unitId: 'C190005', vin: '', tag: 'XYZ51U', mileage: 30000, type: 'car' }
  ];
  const rows = parseCsv([
    'Fleet report,,,,',
    'Vehicle Name,VIN,License Plate,Odometer (mi),Time',
    'Truck 250002,2XP8AJ8X3TM900002,,"12,950",12/4/2026',
    'T140001 (Rt 799),,,"91,020 mi",12/4/2026',
    'T140001 (Rt 799),,,"90,800",12/1/2026',
    'Van 1,,,49000,12/4/2026',
    'Spare,,XYZ 51U,30000,12/4/2026',
    'Forklift,,,500,12/4/2026'
  ].join('\n'));
  const plan = planMileageImport(vs, rows, new Date(2026, 11, 5));
  assert.deepEqual(plan.items.map((i) => [i.name, i.from, i.to, i.date, i.change]), [
    ['C190005', 30000, 30000, '2026-12-04', 'same'],
    ['T250002', 12000, 12950, '2026-12-04', 'up'],
    ['TR140001', 90000, 91020, '2026-12-04', 'up']
  ]);
  assert.deepEqual(plan.unmatched, ['Van 1', 'Forklift']);
  const km = planMileageImport(vs, [['Name', 'Odometer (km)'], ['T250002', '20000']]);
  assert.equal(km.items[0].to, 12427);
  assert.match(planMileageImport(vs, [['Name', 'Engine Hours'], ['x', '1']]).error, /No odometer/);
});
