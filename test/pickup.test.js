// Files dropped into vehicle folders in Drive: matching the vehicle folder and
// reading a document's type, date, totals and odometer. Made-up documents.
import test from 'node:test';
import assert from 'node:assert/strict';
import { vehicleForFolderPath, readDocInfo, mileageFromDoc, serviceFromDoc, docLikeName } from '../js/model.js';

const vehicles = [
  { id: 'a', unitId: 'T091234', type: 'truck', mileage: 150000, mileageUpdated: '2026-06-01' },
  { id: 'b', unitId: 'TL205678', type: 'trailer' }
];
const today = new Date('2026-12-11T12:00:00');

const ESTIMATE = `Sold To: SAMPLE CUSTOMER INC 100 MAIN ST
Account No. Starting Date
12/7/2026 11:12 AM 1165
Make Model Year Serial Number
INTERNATIONAL 91234
Usage Type 2 Usage Type 1 Invoice Type Store Usage 1 Usage 2
No Miles 13 162480.0000 0.0000 Preliminary
COMPLAINT: CUSTOMER WANTS QUOTE ON REPLACING EXHAUST PIPE
* Total Labor $1050.00
1.00 * Outsource Part $2,100.00 $2,100.00
12/7/2026 11:41:04 AM Invoice: 13-QX100001 1/2
ESTIMATE 13-QX100001
Estimates may change as we diagnose. All deductibles are payable to Lakeside Truck Service.
Lakeside Truck Service makes no warranties either express or implied.
Labor $1,050.00 Parts $0.00 Mileage $0.00 Total Charges $3,150.00 Total Tax $299.25 Total $3,449.25 Balance $3,449.25
ESTIMATE 13-QX100001`;

const INVOICE = `HILLTOP TIRE & SERVICE LLC
INVOICE # 55012        Date: 03/14/2026
Vehicle: 2019 Ford Transit   Odometer: 88,412
Concern: Replace front tires and align
Parts $640.00   Labor $120.00   Sales Tax $54.20
Total Due: $814.20
Thank you for your business! Hilltop Tire & Service LLC`;

test('only files inside a vehicle folder belong to it', () => {
  assert.equal(vehicleForFolderPath('Hot Springs/T091234/12.7.26', vehicles).id, 'a');
  assert.equal(vehicleForFolderPath('Camden/TL205678/Repairs/invoice.pdf', vehicles).id, 'b');
  assert.equal(vehicleForFolderPath('2026/Form TL205678.pdf', vehicles), null);     // ID only in the file name
  assert.equal(vehicleForFolderPath('Hot Springs/T999999/x.pdf', vehicles), null);
});

test('a shop estimate: type, shop, number, date, totals, odometer and work', () => {
  const i = readDocInfo(ESTIMATE, '12.7.26', today);
  assert.equal(i.docType, 'Estimate');
  assert.equal(i.vendor, 'Lakeside Truck Service');
  assert.equal(i.number, '13-QX100001');
  assert.equal(i.date, '2026-12-07');
  assert.equal(i.total, 3449.25);
  assert.equal(i.labor, 1050);
  assert.equal(i.parts, 2100);
  assert.equal(i.tax, 299.25);
  assert.equal(i.mileage, 162480);
  assert.equal(i.work, 'replacing exhaust pipe');
  assert.equal(i.title, 'Lakeside Truck Service estimate 13-QX100001 – replacing exhaust pipe');
  assert.match(i.notes, /Total \$3,449\.25 · Labor \$1,050\.00 · Parts \$2,100\.00 · Tax \$299\.25/);
  assert.match(i.notes, /Odometer 162,480/);
  // An estimate updates the mileage but is not a service record.
  assert.deepEqual(mileageFromDoc(vehicles[0], i, '2026-12-11'), { mileage: 162480, mileageUpdated: '2026-12-07' });
  assert.equal(serviceFromDoc(vehicles[0], i, 'd1'), null);
});

test('a paid invoice also becomes a service record', () => {
  const i = readDocInfo(INVOICE, 'scan.pdf', today);
  assert.equal(i.docType, 'Invoice');
  assert.equal(i.vendor, 'Hilltop Tire & Service LLC');
  assert.equal(i.number, '55012');
  assert.equal(i.date, '2026-03-14');
  assert.equal(i.total, 814.2);
  assert.equal(i.mileage, 88412);
  const s = serviceFromDoc({ id: 'v', type: 'van' }, i, 'doc1');
  assert.equal(s.category, 'Tires');
  assert.equal(s.cost, 814.2);
  assert.equal(s.invoiceNo, '55012');
  assert.equal(s.mileage, 88412);
  assert.equal(s.documentId, 'doc1');
});

test('mileage from a document only goes up, and not by an impossible jump', () => {
  const info = (mileage, date = '2026-12-01') => ({ mileage, date });
  assert.equal(mileageFromDoc(vehicles[0], info(149000)), null);                  // lower
  assert.equal(mileageFromDoc(vehicles[0], info(450000)), null);                  // +300,000
  assert.equal(mileageFromDoc(vehicles[0], info(160000, '2026-01-05')), null);    // older than the last reading
  assert.equal(mileageFromDoc(vehicles[1], info(5000)), null);                    // trailers have no odometer
  assert.deepEqual(mileageFromDoc({ type: 'van' }, info(1200)), { mileage: 1200, mileageUpdated: '2026-12-01' });
});

test('no text: the file name gives the title and date', () => {
  const i = readDocInfo('', 'Registration renewal 2026.pdf', today);
  assert.equal(i.docType, 'Registration');
  assert.equal(i.title, 'Registration renewal 2026');
  const j = readDocInfo('', '12.7.26', today);
  assert.equal(j.date, '2026-12-07');
  assert.equal(j.title, 'Document');
});

test('pictures named like paperwork go to Documents', () => {
  assert.ok(docLikeName('T091234 Warranty Insert 12.3.26.jpeg'));
  assert.ok(docLikeName('tire_invoice.jpg'));
  assert.ok(!docLikeName('IMG_7587.jpeg'));
});
