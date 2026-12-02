// Vehicle pictures: one per type, each file present in icons/vehicles/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { vehicleSvg, VEHICLE_PICTURES } from '../js/icons.js';

const root = fileURLToPath(new URL('..', import.meta.url));

test('every vehicle type has its picture file', () => {
  for (const type of ['truck', 'trailer', 'box', 'van', 'car']) {
    assert.ok(VEHICLE_PICTURES[type], type);
    assert.ok(existsSync(root + VEHICLE_PICTURES[type]), VEHICLE_PICTURES[type]);
    const html = vehicleSvg(type);
    assert.match(html, new RegExp('src="' + VEHICLE_PICTURES[type] + '"'));
    assert.match(html, /alt="[^"]+"/);
  }
});
