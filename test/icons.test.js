// Vehicle drawings: one picture per type, each a well-formed SVG.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vehicleSvg } from '../js/icons.js';

test('every type draws one SVG with no unfilled placeholders', () => {
  for (const type of ['truck', 'trailer', 'box', 'van', 'car']) {
    const svg = vehicleSvg(type);
    assert.match(svg, /^<svg [^>]*viewBox="0 0 160 80"/);
    assert.equal((svg.match(/<svg/g) || []).length, 1);
    assert.doesNotMatch(svg, /undefined|NaN|\$\{/);
  }
});
