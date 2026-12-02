// Vehicle pictures for the lot tiles, the drag ghost and the vehicle page.
// One modern flat-silhouette style for every type: a solid body in the type's
// colour, light window cut-outs, dark wheels set off from the body by a thin
// gap (the --veh-gap colour, i.e. the card behind) and a light hub ring.
// All face right on a 160 x 80 canvas, wheels centred on y 62.
// Trucks follow the make: a long flat hood (Peterbilt style) or a shorter
// sloped hood (Freightliner / International style). Drawn from scratch.
import { typeById } from './model.js';

const GAP = 'var(--veh-gap, #fff)';
const TIRE = 'var(--veh-tire, #1f2933)';
const HUB = 'var(--veh-hub, #fff)';
const GLASS = 'var(--veh-glass, #e6f1fb)';
const SHADE = 'rgba(0,0,0,.22)';
const SHINE = 'rgba(255,255,255,.18)';
const LAMP = '#ffe58a';

const wheel = (x, r = 10, y = 62) =>
  `<circle cx="${x}" cy="${y}" r="${r + 2.5}" fill="${GAP}"/>` +
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${TIRE}"/>` +
  `<circle cx="${x}" cy="${y}" r="${r * 0.48}" fill="${HUB}"/>` +
  `<circle cx="${x}" cy="${y}" r="${r * 0.2}" fill="${TIRE}"/>`;
const ground = (x1, x2) => `<rect x="${x1}" y="75" width="${x2 - x1}" height="2.2" rx="1.1" fill="${SHADE}" opacity=".5"/>`;

const BODIES = {
  // Semi tractor with tall stack, rounded cab roof and a long hood.
  truck: (c, v) => {
    const long = v === 'long';
    const hood = long
      ? 'M96 30h48q8 0 8 8v18H96z'                       // flat, square hood
      : 'M96 28q26 2 46 10q10 4 10 12v6H96z';            // sloped hood
    return `
    ${ground(8, 154)}
    <rect x="54" y="6" width="5" height="46" rx="2.5" fill="${c}"/>
    <path d="M51 10q0-6 6-6h2v6z" fill="${c}"/>
    <path d="M8 46h52v14H8z" fill="${c}"/>
    <path d="M62 56V20q0-10 10-10h10q14 0 18 14l2 6v26z" fill="${c}"/>
    <path d="${hood}" fill="${c}"/>
    <path d="M78 18h7q7 0 10 8l1 3H78z" fill="${GLASS}"/>
    <rect x="67" y="20" width="7" height="2.6" rx="1.3" fill="${GLASS}"/>
    <rect x="66" y="12" width="22" height="3" rx="1.5" fill="${SHINE}"/>
    <rect x="${long ? 146 : 148}" y="${long ? 34 : 40}" width="5" height="4" rx="1.5" fill="${LAMP}"/>
    <rect x="144" y="54" width="12" height="5" rx="2.5" fill="${c}"/>
    <rect x="16" y="42" width="34" height="4" rx="2" fill="${c}"/>
    ${wheel(24)}${wheel(46)}${wheel(128)}`;
  },

  // Box (dry van) trailer facing right: landing gear at the front, tandem axle at the back.
  trailer: (c) => `
    ${ground(6, 154)}
    <rect x="6" y="10" width="148" height="42" rx="4" fill="${c}"/>
    <rect x="6" y="10" width="148" height="4" rx="2" fill="${SHINE}"/>
    <rect x="6" y="54" width="148" height="5" rx="2.5" fill="${c}"/>
    <rect x="128" y="58" width="4" height="12" fill="${c}"/><rect x="123" y="69" width="14" height="4" rx="2" fill="${c}"/>
    ${wheel(26)}${wheel(50)}`,

  // Straight box truck: tall box, gap, then the cab.
  box: (c) => `
    ${ground(8, 154)}
    <rect x="8" y="8" width="96" height="46" rx="4" fill="${c}"/>
    <rect x="8" y="8" width="96" height="4" rx="2" fill="${SHINE}"/>
    <path d="M108 56V26q0-6 6-6h18q5 0 8 4l10 14q2 3 2 6v12z" fill="${c}"/>
    <path d="M114 26h17q3 0 5 3l6 9h-28z" fill="${GLASS}"/>
    <rect x="146" y="44" width="5" height="4" rx="1.5" fill="${LAMP}"/>
    <rect x="8" y="54" width="146" height="6" rx="3" fill="${c}"/>
    ${wheel(34)}${wheel(128)}`,

  // High-roof cargo van.
  van: (c) => `
    ${ground(8, 154)}
    <path d="M8 60V18q0-10 10-10h76q10 0 16 8l16 20q20 3 26 9q4 4 4 9v6z" fill="${c}"/>
    <path d="M100 18h3q5 0 8 4l12 15h-23z" fill="${GLASS}"/>
    <path d="M86 18h10v19H86z" fill="${GLASS}"/>
    <rect x="8" y="12" width="96" height="3" rx="1.5" fill="${SHINE}"/>
    <rect x="22" y="48" width="96" height="2.5" rx="1.25" fill="${GLASS}" opacity=".8"/>
    <rect x="88" y="41" width="7" height="2.4" rx="1.2" fill="${GLASS}"/>
    <rect x="10" y="26" width="3" height="12" rx="1.5" fill="${GLASS}" opacity=".9"/>
    <path d="M146 44q5 1 7 5h-7z" fill="${LAMP}"/>
    ${wheel(38)}${wheel(128)}`,

  // Compact sedan.
  car: (c) => `
    ${ground(8, 154)}
    <path d="M8 60v-12q0-6 6-8l18-4q14-14 24-18q8-3 20-3h12q14 0 26 12l8 8q22 2 30 8q4 3 4 9v8z" fill="${c}"/>
    <path d="M60 22q6-3 16-3h4v17H42q10-10 18-14z" fill="${GLASS}"/>
    <path d="M86 19h2q10 0 18 8l8 9H86z" fill="${GLASS}"/>
    <rect x="34" y="38" width="96" height="2.5" rx="1.25" fill="${SHINE}"/>
    <path d="M144 46q6 1 8 5h-8z" fill="${LAMP}"/>
    <rect x="9" y="44" width="4" height="5" rx="1.5" fill="#e05252"/>
    ${wheel(40)}${wheel(124)}`
};

// Which drawing suits a vehicle, from its make & model.
export function variantFor(type, makeModel = '') {
  const m = String(makeModel || '').toLowerCase();
  if (type === 'truck') return /peterbilt|peterbuilt|kenworth|mack|western star/.test(m) ? 'long' : 'sloped';
  return '';
}

export function vehicleSvg(type, { make = '', title = '', className = 'veh-svg' } = {}) {
  const t = typeById(type);
  const draw = BODIES[t.id] || BODIES.car;
  return `<svg class="${className}" viewBox="0 0 160 80" role="img" aria-label="${t.label}${title ? ': ' + title : ''}">${draw(t.color, variantFor(t.id, make))}</svg>`;
}

// Small line icons for buttons.
const P = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20v-4h-4"/>',
  download: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
  move: '<path d="M4 12h16"/><path d="m15 7 5 5-5 5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
  upload: '<path d="M12 20V9"/><path d="m7 14 5-5 5 5"/><path d="M5 4h14"/>',
  drive: '<path d="M8 3h8l6 11-4 7H6l-4-7z"/><path d="M8 3l6 11h8M2 14h12l-4 7"/>',
  alert: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.5"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3z"/><path d="M14.5 6.5 17 4l3 3-2.5 2.5"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  install: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 7v8"/><path d="m9 12 3 3 3-3"/>'
};
export const icon = (name, cls = 'i') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
