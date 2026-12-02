// Vehicle drawings: each type and style renders a well-formed SVG.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vehicleSvg, variantFor } from '../js/icons.js';

test('cab and trailer style follows the make & model', () => {
  assert.equal(variantFor('truck', 'Peterbilt 337'), 'long');
  assert.equal(variantFor('truck', 'Peterbuilt'), 'long');
  assert.equal(variantFor('truck', 'Freightliner M2'), 'sloped');
  assert.equal(variantFor('truck', 'International 4400'), 'sloped');
  assert.equal(variantFor('trailer', 'Hackney 20 Bay'), '');
  assert.equal(variantFor('van', 'Ford Transit Van'), '');
});

test('every drawing is one SVG with no unfilled placeholders', () => {
  for (const [type, make] of [['truck', 'Peterbilt'], ['truck', 'Freightliner'], ['trailer', ''], ['box', ''], ['van', ''], ['car', '']]) {
    const svg = vehicleSvg(type, { make });
    assert.match(svg, /^<svg [^>]*viewBox="0 0 160 80"/);
    assert.equal((svg.match(/<svg/g) || []).length, 1);
    assert.doesNotMatch(svg, /undefined|NaN|\$\{/);
  }
});
