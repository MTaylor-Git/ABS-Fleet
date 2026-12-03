// Rules in js/model.js: New IDs, value parsing from the vehicle list, the
// Excel import, reminders and the sync merge. Made-up vehicles only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  suggestUnitId, inferType, parseMonthLoose, parseDateLoose, parseNumberLoose,
  parseWorkbookRows, planImport, mergeData, mergeById, signature, vehicleAlerts, DEFAULT_LOCATIONS, samsaraFrom, cleanUnitId, matchPhotoToVehicle, isImageName
} from '../js/model.js';

test('New ID = type prefix + 2-digit year + last 4 of VIN', () => {
  assert.equal(suggestUnitId('van', 2017, '1FTYE1ZM1HKA00001'), 'V170001');
  assert.equal(suggestUnitId('trailer', '2000', '1GRAA9621YB000002'), 'TL000002');
  assert.equal(suggestUnitId('box', 2009, 'xxxx 0003'), 'BT090003');
  assert.equal(suggestUnitId('truck', '', '123456'), '');
});

test('type from New ID, make & model, section', () => {
  assert.equal(inferType({ unitId: 'TL123456' }), 'trailer');
  assert.equal(inferType({ unitId: 'BT090001' }), 'box');
  assert.equal(inferType({ unitId: 'T042239', makeModel: 'International Box' }), 'box');
  assert.equal(inferType({ unitId: 'T128572', makeModel: 'Freightliner 16M' }), 'truck');
  assert.equal(inferType({ unitId: 'NEW T259783' }), 'truck');
  assert.equal(inferType({ unitId: 'V170001' }), 'van');
  assert.equal(inferType({ unitId: 'C150001' }), 'car');
  assert.equal(inferType({ makeModel: 'Great Dane 35\'' }), 'trailer');
  assert.equal(inferType({ makeModel: 'Mystery', section: 'TRAILERS' }), 'trailer');
  assert.equal(inferType({ explicit: 'Box Truck' }), 'box');
});

test('loose parsing of the vehicle list values', () => {
  assert.equal(parseMonthLoose('Jul-25'), '2025-07');
  assert.equal(parseMonthLoose('26-Mar'), '2026-03');
  assert.equal(parseMonthLoose('25-Oct'), '2025-10');
  assert.equal(parseMonthLoose(new Date(Date.UTC(2026, 0, 1))), '2026-01');
  assert.equal(parseMonthLoose('Sep-25'), '2025-09');
  assert.equal(parseMonthLoose(''), '');
  assert.equal(parseDateLoose('6/18/25'), '2025-06-18');
  assert.equal(parseDateLoose('11/21/2025'), '2025-11-21');
  assert.equal(parseDateLoose(new Date(Date.UTC(2025, 5, 18))), '2025-06-18');
  assert.equal(parseDateLoose(45826), '2025-06-18');
  assert.equal(parseNumberLoose('77,946'), 77946);
  assert.equal(parseNumberLoose('$1,234.50'), 1234.5);
  assert.equal(parseNumberLoose('n/a'), null);
});

// Same layout as the ABS vehicle list: a sheet per location, heading row,
// section rows, notes saying a truck is in the shop.
const SHEETS = [
  { name: 'Hot Springs', rows: [
    ['New ID (Type,Year,L4 VIN)', 'ID #', 'YEAR', 'MAKE & MODEL', 'SERIAL', 'TAG ', 'DRIVER', 'DECAL/ Color', 'Mileage', 'Mileage Updated:', 'Decal Completed: MTH / YR', 'Notes:', 'Registration Exp.'],
    ['VEHICLES'],
    ['V170001', 1001, 2017, 'Ford Transit Van', '1FTYE1ZM1HKA00001', 'TST001', 'Pat Example', 'BUD', '77,946', '6/18/25', null, null, 'Jul-25'],
    ['C150002', 116, 2015, 'Ford Escape', '1FMCU0F75FUA00002', '600 AAA', 'Line Cleaning', 'BUD', 208229, new Date(Date.UTC(2025, 5, 18)), null, null, 'Oct-25'],
    ['Tractors'],
    ['T120003', 22, 2012, 'Freightliner 16M', '1FUBCXDT3CHB00003', 'K00003', 'Spare', 'WHITE', '189,338', '6/18/25', null, 'In Shop, Needs Repair', null],
    ['NEW T250004', null, 2025, 'Peterbilt', '2XP8AJ8X4TM000004', 'K00004', null, 'WHITE', '3,354', '11/21/25', null, null, 'Sep-25'],
    ['TRAILERS'],
    ['TL000005', 26, 2000, "Great Dane 36' Box", '1GRAA9621YB000005', 'PT000005', 'Spare', 'BUD', null, null, 2020, null, null]
  ] },
  { name: 'Morrilton', rows: [
    ['New ID (Type,Year,L4 VIN)', 'Old ID #', 'YEAR', 'MAKE & MODEL', 'SERIAL', 'TAG ', 'DRIVER', 'DECAL/ Color', 'Mileage', 'Mileage Updated:', 'Decal Completed: MTH / YR', 'Notes:', 'Registration Date:'],
    ['VEHICLES'],
    ['V170006', 1765, 2017, 'Ford Transit Van', '1FTYE1ZM0HKA00006', 'TST006', 'Rt 724', 'Bud Light', '141,000', '11/21/2025', null, null, 'Jul-25']
  ] },
  { name: 'Sheet1', rows: [
    ['Samsara Survey Location', 'Vehicle ID', 'YEAR', 'MAKE & MODEL', 'SERIAL', 'TAG ', 'DRIVER', 'DECAL/ Color', 'Notes:', 'Does Vehicle Have Samsara (Yes/No)', 'Does Samsara Need Repair or Relocation? (Yes/No)'],
    ['Hot Springs', 'V170001', 2017, 'Ford Transit Van', '1FTYE1ZM1HKA00001', 'TST001', null, 'BUD', null, 'YES', 'YES'],
    ['Hot Springs', 'C150002', 2015, 'Ford Escape', '1FMCU0F75FUA00002', '600 AAA', null, 'BUD', null, 'YES', 'NO']
  ] },
  { name: 'Service Records', rows: [
    ['New ID', 'Location', 'Date', 'Mileage', 'Vendor', 'Cost'],
    ['V170001', 'Hot Springs', '1/2/26', 99999, 'Shop', 50]
  ] }
];

test('reads the vehicle list layout', () => {
  const rows = parseWorkbookRows(SHEETS);
  assert.equal(rows.length, 6);
  const by = Object.fromEntries(rows.map((r) => [r.unitId, r]));
  assert.equal(by.V170001.type, 'van');
  assert.equal(by.V170001._location, 'Hot Springs');
  assert.equal(by.V170001.mileage, 77946);
  assert.equal(by.V170001.mileageUpdated, '2025-06-18');
  assert.equal(by.V170001.regExp, '2025-07');
  assert.equal(by.V170001.oldId, '1001');
  assert.equal(by.V170001.samsara, 'Needs Repair', 'Samsara survey sheet fills in the Samsara column');
  assert.equal(by.C150002.samsara, 'Yes');
  assert.equal(by.C150002.mileageUpdated, '2025-06-18');
  assert.equal(by.T120003.status, 'In Shop');
  assert.equal(by.T120003.type, 'truck');
  assert.ok(by.T250004, '"NEW " prefix dropped from the New ID');
  assert.equal(by.TL000005.type, 'trailer');
  assert.equal(by.TL000005.decalCompleted, '2020');
  assert.equal(by.V170006._location, 'Morrilton');
  assert.equal(by.V170006.oldId, '1765');
  assert.equal(by.V170001.mileage, 77946, 'the service sheet is not read as vehicles');
});

test('import plan: add, update, move, new location', () => {
  const rows = parseWorkbookRows(SHEETS);
  const first = planImport({ vehicles: [], locations: DEFAULT_LOCATIONS }, rows, '2026-01-01T00:00:00.000Z');
  assert.equal(first.summary.added, 6);
  assert.deepEqual(first.addedLocations, []);
  const v1 = first.vehicles.find((v) => v.unitId === 'V170001');
  assert.equal(v1.location, 'hot-springs');
  assert.equal(v1.status, 'Active');
  assert.equal(first.vehicles.find((v) => v.unitId === 'V170006').location, 'morrilton');

  // Same file again: nothing changes.
  const again = planImport({ vehicles: first.vehicles, locations: DEFAULT_LOCATIONS }, rows);
  assert.deepEqual(again.summary, { added: 0, updated: 0, unchanged: 6, noLocation: 0 });

  // A newer list: V170001 now at Camden with more miles; blank cells keep values.
  const newer = parseWorkbookRows([{ name: 'Camden', rows: [
    ['New ID', 'YEAR', 'MAKE & MODEL', 'SERIAL', 'TAG', 'Mileage'],
    ['V170001', 2017, 'Ford Transit Van', '1FTYE1ZM1HKA00001', null, '80,000']
  ] }]);
  const upd = planImport({ vehicles: first.vehicles, locations: DEFAULT_LOCATIONS }, newer, '2026-02-01T00:00:00.000Z');
  assert.deepEqual(upd.addedLocations, ['Camden']);
  assert.equal(upd.summary.updated, 1);
  assert.equal(upd.vehicles[0].mileage, 80000);
  assert.equal(upd.vehicles[0].tag, 'TST001');
  assert.equal(upd.vehicles[0].location, 'camden');
  assert.equal(upd.moves.length, 1);
  assert.equal(upd.moves[0].from, 'hot-springs');
});

test('merge keeps the newest copy of each record, deletes included', () => {
  const a = [{ id: '1', n: 'old', updatedAt: '2026-01-01T00:00:00Z' }, { id: '2', n: 'mine', updatedAt: '2026-01-03T00:00:00Z' }];
  const b = [{ id: '1', n: 'new', updatedAt: '2026-01-02T00:00:00Z' }, { id: '3', n: 'theirs', updatedAt: '2026-01-01T00:00:00Z' }, { id: '2', deleted: true, updatedAt: '2026-01-02T00:00:00Z' }];
  const m = Object.fromEntries(mergeById(a, b).map((r) => [r.id, r]));
  assert.equal(m['1'].n, 'new');
  assert.equal(m['2'].n, 'mine');
  assert.ok(m['3']);
  const local = { vehicles: a, services: [], moves: [], photos: [], meta: { locations: [], updatedAt: '2026-01-05' } };
  const remote = { vehicles: b, services: [], moves: [], photos: [], meta: { locations: [{ id: 'x', name: 'X' }], updatedAt: '2026-01-04' } };
  const merged = mergeData(local, remote);
  assert.equal(merged.meta.updatedAt, '2026-01-05');
  assert.notEqual(signature(merged), signature(remote));
  assert.equal(signature(mergeData(merged, merged)), signature(merged));
  assert.equal(mergeData(local, null).vehicles.length, 2);
});

test('reminders: registration, DOT inspection, service miles', () => {
  const today = new Date(2026, 11, 1);   // Dec 1 2026
  const texts = (v) => vehicleAlerts(v, today).map((a) => a.level + ': ' + a.text);
  assert.deepEqual(texts({ regExp: '2025-07' }), ['bad: Registration expired Jul-25']);
  assert.deepEqual(texts({ regExp: '2027-01' }), ['warn: Registration due Jan-27']);
  assert.deepEqual(texts({ regExp: '2027-06' }), []);
  assert.deepEqual(texts({ inspectionDue: '2026-12-20' }), ['warn: DOT inspection due 12/20/2026']);
  assert.deepEqual(texts({ inspectionDue: '2026-11-30' }), ['bad: DOT inspection overdue (11/30/2026)']);
  assert.deepEqual(texts({ mileage: 99500, nextServiceMiles: 100000 }), ['warn: Service due in 500 mi']);
  assert.deepEqual(texts({ mileage: 100100, nextServiceMiles: 100000 }), ['bad: Service due at 100,000 mi']);
});

// The MASTER vehicle list layout: Samsara Review / Repair Status columns,
// labels in front of the New ID, equipment rows, a sold sheet and an old
// Sheet1 that must not bring sold vehicles back. Made-up vehicles.
test('master list: sold sheet, equipment, ID labels, Samsara, shop', () => {
  const rows = parseWorkbookRows([
    { name: 'Sheet1', rows: [
      ['Samsara Survey Location', 'Vehicle ID', 'YEAR', 'MAKE & MODEL', 'SERIAL', 'TAG ', 'Does Vehicle Have Samsara (Yes/No)'],
      ['Hot Springs', 'C140009', 2014, 'Ford Edge', '2FMDK3GC5EBA00009', '600 AAB', 'NO'],
      ['Hot Springs', 'V170001', 2017, 'Ford Transit Van', '1FTYE1ZM1HKA00001', 'OLD-TAG', 'YES']
    ] },
    { name: 'Hot Springs', rows: [
      ['New ID (Type,Year,L4 VIN)', 'YEAR', 'MAKE & MODEL', 'SERIAL', 'TAG ', 'DRIVER', 'DECAL/ Color', 'Mileage', 'Mileage Updated:', 'Decal Completed: MTH / YR', 'Notes:', 'Registration Exp.', 'Samsara Review'],
      ['VEHICLES'],
      ['V170001', 2017, 'Ford Transit Van', '1FTYE1ZM1HKA00001', 'NEW-TAG', null, 'MUL', '85,622', '3/2/26', null, null, '7/31/26', 'Confirmed Working'],
      ['Tractors'],
      ['6BAY-T090002', 2009, 'International 400 6Bay', '1HTMMAAL59H000002', 'C00002', null, 'BUD', '214,599', '11/21/25', null, 'NEED TITLE', '7/31/26', 'Confirmed working'],
      ['T120003', 2012, 'International 4400', '1HSMKAAN8CH000003', 'D00003', null, 'BLUE', '81,067', null, null, 'At Rush; wrecked', null, 'No Feed, Selling'],
      ['Undocumented', null, null, null, 'C00004'],
      ['TRAILERS'],
      ['TL880005', 1988, 'Hackney 20 Bay', '1HHUTX322JM000005', 'PT000005', '761', 'BUD'],
      [null, 2015, 'Toyota Forklift', '7FBCU15', '62918'],
      [null, 2015, 'Yale Elec. Pallet Jack', 'A245N21257T']
    ] },
    { name: 'Morrilton', rows: [
      ['New ID (Type,Year,L4 VIN)', 'Old ID #', 'YEAR', 'MAKE & MODEL', 'SERIAL', 'TAG ', 'DRIVER', 'DECAL/ Color', 'Mileage', 'Mileage Updated:', 'Decal Completed: MTH / YR', 'Notes:', 'Repair Status', 'VIN in Samsara'],
      ['Tractors'],
      ['22772-TR240006', null, 2024, 'Peterbuilt', '2XP8AJ8X4RM000006', 'H 00006', 'Rt 772', 'White', '16,395', '11/21/2025', null, null, null, 'Good'],
      ['T110007', 61, 2011, 'International 4400', '1HMKAAN5BJ000007', 'D 00007', 'Spare', 'White', '96,297', null, null, 'At Shop, Needs Repair', 'Sell before 3/31', 'Gateway offline'],
      ['Utility Equipment'],
      [null, null, null, 'Yale Pallet Jack', 'A245606235V', null, 'Rt 771']
    ] },
    { name: 'ABS Sold-Decommissioned', rows: [
      ['Location', 'New ID', 'Asset Type:', 'OLD ID #', 'YEAR', 'MAKE & MODEL', 'SERIAL', 'Notes:'],
      ['Hot Springs', 'C140009', 'Car', null, 2014, 'Ford Edge', '2FMDK3GC5EBA00009', 'Sold 9.7.26 (water pump)'],
      ['Hot Springs', null, 'Trailor', 41, 2003, 'Mickey 20 Bay', '5CWRA46233H000008', 'SOLD 6/18/2025'],
      ['Morrilton', null, 'Tractor', null, 2011, 'International 4400', '1HMKAAN5BJ000007', 'Listed as sold by mistake']
    ] }
  ]);
  const by = Object.fromEntries(rows.map((r) => [r.unitId, r]));
  assert.deepEqual(Object.keys(by).sort(), ['', 'C140009', 'T090002', 'T110007', 'T120003', 'TL880005', 'TR240006', 'V170001']);
  // Sold sheet -> Archive, with the sale date from the notes.
  assert.equal(by.C140009.status, 'Sold / Retired');
  assert.equal(by.C140009.soldDate, '2026-09-07');
  const mickey = rows.find((r) => r.vin === '5CWRA46233H000008');
  assert.equal(mickey.type, 'trailer');
  assert.equal(mickey.status, 'Sold / Retired');
  assert.equal(mickey.soldDate, '2025-06-18');
  assert.equal(mickey._location, 'Hot Springs');
  // On a current sheet too: stays current.
  assert.equal(by.T110007.status, 'In Shop');
  assert.equal(by.V170001.tag, 'NEW-TAG', 'the location sheet wins over the old Sheet1');
  assert.equal(by.V170001.samsara, 'Yes');
  assert.equal(by.V170001.regExp, '2026-07');
  assert.equal(by.T090002.makeModel, 'International 400 6Bay');
  assert.equal(by.T120003.status, 'In Shop');
  assert.equal(by.T120003.samsara, 'Needs Repair');
  assert.match(by.T120003.notes, /Samsara: No Feed, Selling/);
  assert.equal(by.TR240006.type, 'truck');
  assert.equal(by.TR240006._location, 'Morrilton');
  assert.equal(by.T110007.status, 'In Shop');
  assert.match(by.T110007.notes, /Repair status: Sell before 3\/31/);
  assert.equal(by.T110007.oldId, '61');
  assert.equal(by.TL880005.type, 'trailer');
});

test('Samsara wording and New ID labels', () => {
  assert.equal(samsaraFrom('Confirmed Working'), 'Yes');
  assert.equal(samsaraFrom('Good'), 'Yes');
  assert.equal(samsaraFrom('YES'), 'Yes');
  assert.equal(samsaraFrom('Not Found in Samsara'), 'No');
  assert.equal(samsaraFrom('NO'), 'No');
  assert.equal(samsaraFrom('Needs Wiring Repaired'), 'Needs Repair');
  assert.equal(samsaraFrom('Dash cam disconnected'), 'Needs Repair');
  assert.equal(cleanUnitId('6BAY-T091082'), 'T091082');
  assert.equal(cleanUnitId('22724-V174665'), 'V174665');
  assert.equal(cleanUnitId('NEW T259783'), 'T259783');
  assert.equal(cleanUnitId('TR148702'), 'TR148702');
});

test('photo files match vehicles by the New ID in the folder or file name', () => {
  const vehicles = [{ id: 'a', unitId: 'V174669' }, { id: 'b', unitId: 'TR148702' }, { id: 'c', unitId: 'TL133044' }, { id: 'd', unitId: 'C223221', deleted: true }];
  const m = (p) => (matchPhotoToVehicle(p, vehicles) || {}).id || null;
  assert.equal(m('Fleet/Hot Springs/V174669/IMG_7719.jpeg'), 'a');
  assert.equal(m('Morrilton/T148702/IMG_1.jpeg'), 'b', 'T folder = TR vehicle');
  assert.equal(m('TL133044 - side.jpg'), 'c');
  assert.equal(m('Hot Springs/C223221/IMG_7714.jpeg'), null, 'deleted vehicles are not matched');
  assert.equal(m('Hot Springs/Undocumented - C89769/IMG.jpeg'), null);
  assert.equal(m('Camden/Trailer Need Vin/IMG.jpeg'), null);
  assert.ok(isImageName('a/b/IMG_1.JPEG'));
  assert.ok(!isImageName('__MACOSX/a/._IMG_1.jpeg'));
  assert.ok(!isImageName('notes.txt'));
});

test('sold vehicles never add a lot: an unknown location goes in their notes', () => {
  const rows = parseWorkbookRows([{ name: 'ABS Sold-Decommissioned', rows: [
    ['Location', 'New ID', 'Asset Type:', 'OLD ID #', 'YEAR', 'MAKE & MODEL', 'SERIAL', 'Notes:'],
    ['Camden', null, 'Tractor', 69, 2011, 'International 4400', '1HSMKAAN9BJ000009', null],
    ['Hot Springs', null, 'Car', 9, 2010, 'Toyota Matrix', '2T1KU4EE2AC000010', 'Sold']
  ] }]);
  const plan = planImport({ vehicles: [], locations: DEFAULT_LOCATIONS }, rows, '2026-12-01T00:00:00.000Z');
  assert.deepEqual(plan.addedLocations, []);
  assert.equal(plan.locations.length, 2);
  const tractor = plan.vehicles.find((v) => v.vin === '1HSMKAAN9BJ000009');
  assert.equal(tractor.status, 'Sold / Retired');
  assert.equal(tractor.location, '');
  assert.match(tractor.notes, /^Location: Camden/);
  assert.equal(tractor.unitId, 'T110009');
  assert.equal(plan.vehicles.find((v) => v.vin === '2T1KU4EE2AC000010').location, 'hot-springs');
  assert.equal(plan.summary.noLocation, 0);
});
