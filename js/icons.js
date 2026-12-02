// Side-view drawings of each vehicle type (facing right), for the lot tiles,
// the drag ghost and the detail page. Body colour comes from the type; the
// make & model picks the cab / trailer style (variantFor).
import { typeById } from './model.js';

// All drawings share a 160 x 66 canvas, ground line at y 66, wheels centred
// on y 56. Shapes are drawn from scratch to resemble the trucks in the fleet
// (no logos or names): a long-hood day cab like a Peterbilt, a sloped-hood
// medium-duty cab like a Freightliner M2, side-bay beverage trailers and box
// trailers, cab-over and conventional box trucks, a cutaway moving van with
// the box over the cab, and a small compact sedan.
const GLASS = '#cfe6ff';
const GLASS_DARK = '#9fc7ee';
const CHROME = '#dfe4ea';
const CHROME_DARK = '#9aa3ad';
const FRAME = '#2f343b';
const DARK = '#1f2328';
const shade = 'rgba(0,0,0,.16)';
const shine = 'rgba(255,255,255,.28)';

const wheel = (x, r = 9, y = 56) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${DARK}" stroke="#7d8692" stroke-width="1.1"/>` +
  `<circle cx="${x}" cy="${y}" r="${r * 0.55}" fill="${CHROME}" stroke="${CHROME_DARK}" stroke-width=".8"/>` +
  `<circle cx="${x}" cy="${y}" r="${r * 0.2}" fill="${CHROME_DARK}"/>`;
const dual = (x) => wheel(x) + `<circle cx="${x}" cy="56" r="2.2" fill="#6b7480"/>`;
const shadow = (x1, x2) => `<ellipse cx="${(x1 + x2) / 2}" cy="65" rx="${(x2 - x1) / 2}" ry="1.6" fill="rgba(0,0,0,.18)"/>`;
const mudflap = (x) => `<rect x="${x}" y="50" width="3" height="12" rx="1" fill="${DARK}"/>`;

// --- truck cabs (facing right; the cab's back wall at x = bx) ---
// Long flat hood, vertical chrome grille, air cleaner and tall stack.
function cabLongHood(c, bx = 60) {
  return `
    <rect x="${bx - 7}" y="2" width="4.5" height="50" rx="2" fill="${CHROME}" stroke="${CHROME_DARK}" stroke-width=".7"/>
    <rect x="${bx - 8}" y="20" width="6.5" height="9" rx="1.5" fill="${CHROME_DARK}"/>
    <path d="M${bx} 52V13q0-4 4-4h27q3 0 4 3l6 15v25z" fill="${c}"/>
    <path d="M${bx + 5} 13h25l5 13h-30z" fill="${GLASS}"/><path d="M${bx + 5} 13h8l-3 13h-5z" fill="${shine}"/>
    <path d="M${bx + 3} 29h29v19h-29z" fill="none" stroke="${shade}" stroke-width="1.2"/>
    <rect x="${bx + 24}" y="32" width="5" height="1.8" rx=".9" fill="${CHROME_DARK}"/>
    <rect x="${bx + 38}" y="12" width="2.2" height="15" rx="1" fill="${DARK}"/><rect x="${bx + 37}" y="12" width="4.5" height="7" rx="1" fill="#3b4048"/>
    <path d="M${bx + 41} 26h44q4 0 5 3v23h-49z" fill="${c}"/>
    <rect x="${bx + 41}" y="26" width="49" height="3" fill="${shine}"/>
    <rect x="${bx + 44}" y="31" width="5" height="15" rx="2.5" fill="${CHROME}" stroke="${CHROME_DARK}" stroke-width=".7"/>
    <path d="M${bx + 54} 33h16M${bx + 54} 36h16M${bx + 54} 39h16" stroke="${shade}" stroke-width="1.2"/>
    <rect x="${bx + 87}" y="27" width="6" height="22" rx="1" fill="${CHROME}" stroke="${CHROME_DARK}" stroke-width=".7"/>
    <path d="M${bx + 89} 29v18M${bx + 91} 29v18" stroke="${CHROME_DARK}" stroke-width=".8"/>
    <path d="M${bx + 60} 52q2-14 14-14q12 0 14 14z" fill="${shade}"/>
    <circle cx="${bx + 82}" cy="37" r="2.6" fill="#fff6c2" stroke="${CHROME_DARK}" stroke-width=".7"/>
    <rect x="${bx + 84}" y="48" width="13" height="6" rx="1.5" fill="${CHROME}" stroke="${CHROME_DARK}" stroke-width=".7"/>
    <rect x="${bx + 14}" y="49" width="22" height="9" rx="4.5" fill="${CHROME}" stroke="${CHROME_DARK}" stroke-width=".7"/>`;
}
// Medium-duty conventional: big windshield, short sloped hood.
function cabSloped(c, bx = 60) {
  return `
    <rect x="${bx - 6}" y="10" width="4" height="40" rx="2" fill="${CHROME}" stroke="${CHROME_DARK}" stroke-width=".7"/>
    <path d="M${bx} 52V14q0-5 5-5h25q4 0 6 3l10 15q22 2 36 8q6 3 6 9v8z" fill="${c}"/>
    <path d="M${bx + 5} 13h24q3 0 4 2l8 11h-36z" fill="${GLASS}"/><path d="M${bx + 5} 13h8l-3 13h-5z" fill="${shine}"/>
    <path d="M${bx + 3} 29h31v19h-31z" fill="none" stroke="${shade}" stroke-width="1.2"/>
    <rect x="${bx + 26}" y="32" width="5" height="1.8" rx=".9" fill="${CHROME_DARK}"/>
    <rect x="${bx + 40}" y="11" width="2.2" height="15" rx="1" fill="${DARK}"/><rect x="${bx + 39}" y="11" width="4.5" height="7" rx="1" fill="#3b4048"/>
    <path d="M${bx + 46} 28q20 2 34 8" stroke="${shine}" stroke-width="2" fill="none"/>
    <path d="M${bx + 52} 52q2-13 13-13q11 0 13 13z" fill="${shade}"/>
    <rect x="${bx + 84}" y="36" width="5" height="11" rx="1" fill="#3b4048"/>
    <rect x="${bx + 81}" y="37" width="4" height="4" rx="1" fill="#fff6c2"/>
    <rect x="${bx + 79}" y="48" width="14" height="6" rx="1.5" fill="${CHROME}" stroke="${CHROME_DARK}" stroke-width=".7"/>
    <rect x="${bx + 12}" y="49" width="20" height="8" rx="4" fill="${CHROME}" stroke="${CHROME_DARK}" stroke-width=".7"/>`;
}
// Flat-front cab-over (Hino / Isuzu / UD style) for box trucks.
function cabOver(c, bx = 108) {
  return `
    <path d="M${bx} 52V14q0-4 4-4h30q6 0 7 6l2 30v6z" fill="${c}"/>
    <path d="M${bx + 5} 14h18v15h-18z" fill="${GLASS}"/>
    <path d="M${bx + 27} 14h13q3 0 4 3l2 12h-19z" fill="${GLASS}"/><path d="M${bx + 27} 14h6l-2 15h-4z" fill="${shine}"/>
    <rect x="${bx + 44}" y="34" width="6" height="12" rx="1" fill="#3b4048"/>
    <rect x="${bx + 43}" y="30" width="5" height="3.5" rx="1" fill="#fff6c2"/>
    <rect x="${bx + 38}" y="48" width="15" height="6" rx="1.5" fill="${CHROME}" stroke="${CHROME_DARK}" stroke-width=".7"/>
    <path d="M${bx + 3} 32h22v16h-22z" fill="none" stroke="${shade}" stroke-width="1.2"/>`;
}

const BODIES = {
  // Single cab tractor: long-hood (Peterbilt-like) or sloped-hood (Freightliner-like).
  truck: (c, v) => `
    ${shadow(6, 154)}
    <rect x="6" y="47" width="${v === 'long' ? 144 : 136}" height="5" rx="1" fill="${FRAME}"/>
    <rect x="10" y="42" width="36" height="5" rx="1" fill="#5b616b"/><rect x="18" y="39" width="20" height="3" rx="1.5" fill="#3b4048"/>
    ${mudflap(48)}
    ${v === 'long' ? cabLongHood(c, 58) : cabSloped(c, 58)}
    ${dual(21)}${dual(40)}${wheel(v === 'long' ? 132 : 128)}`,

  // Trailer facing right (king pin end at the right). Side-bay beverage trailer
  // (roll-up bay doors) or a plain box (dry van) trailer.
  trailer: (c, v) => {
    const doors = v === 'bay'
      ? [0, 1, 2, 3, 4].map((i) => {
        const x = 12 + i * 27;
        return `<rect x="${x}" y="11" width="23" height="31" rx="1.5" fill="#f4f6f8" stroke="${shade}" stroke-width=".8"/>` +
          [16, 21, 26, 31, 36].map((y) => `<path d="M${x + 1} ${y}h21" stroke="#c5ccd6" stroke-width=".9"/>`).join('') +
          `<rect x="${x + 9}" y="38" width="5" height="2" rx="1" fill="${CHROME_DARK}"/>`;
      }).join('')
      : `<rect x="4" y="22" width="148" height="6" fill="#fff" opacity=".55"/><rect x="4" y="30" width="148" height="2" fill="#fff" opacity=".35"/>`;
    return `
    ${shadow(4, 152)}
    <rect x="4" y="6" width="148" height="40" rx="2.5" fill="${c}"/>
    <rect x="4" y="6" width="148" height="5" rx="2.5" fill="${shine}"/>
    ${doors}
    <rect x="4" y="46" width="148" height="4" fill="${FRAME}"/>
    <rect x="6" y="50" width="44" height="3" fill="#3b4048"/>
    ${mudflap(52)}
    <rect x="114" y="50" width="3" height="11" fill="#5b616b"/><rect x="110" y="60" width="11" height="2.5" rx="1" fill="#5b616b"/>
    <rect x="146" y="50" width="4" height="4" fill="#3b4048"/>
    ${dual(17)}${dual(36)}`;
  },

  // Straight box truck: box body plus a conventional or cab-over cab.
  box: (c, v) => {
    const coe = v === 'coe';
    const w = coe ? 100 : 80;
    // The conventional cab is the truck's sloped cab at 80 % size, no stack.
    const cab = coe ? cabOver(c, 106)
      : `<g transform="translate(86 10.4) scale(.8)">${cabSloped(c, 0).replace(/<rect x="-6" y="10"[^>]*\/>/, '')}</g>`;
    return `
    ${shadow(4, 158)}
    <rect x="4" y="4" width="${w}" height="42" rx="2" fill="#f4f6f8" stroke="#c5ccd6" stroke-width="1"/>
    <rect x="4" y="30" width="${w}" height="8" fill="${c}"/>
    <rect x="4" y="4" width="${w}" height="4" rx="2" fill="${c}" opacity=".35"/>
    <rect x="4" y="46" width="${coe ? 150 : 84}" height="5" fill="${FRAME}"/>
    ${mudflap(38)}
    ${cab}
    ${dual(24)}${wheel(coe ? 134 : 142)}`;
  },

  // Cutaway moving van: box body that reaches over the cab, van-style cab.
  van: (c) => `
    ${shadow(4, 158)}
    <path d="M4 48V8q0-4 4-4h120q8 0 8 8v14h-30v22z" fill="#f4f6f8" stroke="#c5ccd6" stroke-width="1"/>
    <path d="M4 34h102v8H4z" fill="${c}"/>
    <path d="M106 26h30" stroke="#c5ccd6" stroke-width="1"/>
    <path d="M118 6q14 0 17 8" stroke="${c}" stroke-width="3" fill="none" opacity=".55"/>
    <rect x="4" y="4" width="132" height="4" rx="2" fill="${c}" opacity=".3"/>
    <path d="M106 52V27h25l12 12q12 1 14 7v6z" fill="${c}"/>
    <path d="M110 29h18l9 10h-27z" fill="${GLASS}"/><path d="M110 29h6l-2 10h-4z" fill="${shine}"/>
    <path d="M109 42h22v8" fill="none" stroke="${shade}" stroke-width="1.2"/>
    <rect x="126" y="44" width="4" height="1.6" rx=".8" fill="${CHROME_DARK}"/>
    <rect x="152" y="43" width="5" height="3" rx="1" fill="#fff6c2"/>
    <rect x="148" y="49" width="11" height="5" rx="1.5" fill="${CHROME}" stroke="${CHROME_DARK}" stroke-width=".7"/>
    <rect x="4" y="48" width="104" height="4" fill="${FRAME}"/>
    ${mudflap(40)}
    ${dual(26)}${wheel(138)}`,

  // Small compact sedan.
  car: (c) => `
    ${shadow(10, 154)}
    <path d="M8 52v-9q0-6 7-7l26-4l17-12q4-3 9-3h30q6 0 10 3l15 12l22 4q10 2 10 10v6z" fill="${c}"/>
    <path d="M60 21q2-1 5-1h13v12H47z" fill="${GLASS}"/>
    <path d="M82 20h14q4 0 7 2l12 10H82z" fill="${GLASS}"/><path d="M82 20h6l-2 12h-4z" fill="${shine}"/>
    <rect x="79" y="20" width="3" height="12" fill="${c}"/>
    <path d="M46 34h72" stroke="${shine}" stroke-width="1.5"/>
    <path d="M80 34v14M48 34q-2 7 0 14" stroke="${shade}" stroke-width="1.1" fill="none"/>
    <rect x="66" y="37" width="6" height="1.8" rx=".9" fill="${shade}"/><rect x="98" y="37" width="6" height="1.8" rx=".9" fill="${shade}"/>
    <path d="M146 38q6 1 8 5h-9z" fill="#fff6c2"/>
    <path d="M8 40h6v5H8z" fill="#d23b3b"/>
    <rect x="102" y="24" width="4" height="3" rx="1" fill="${DARK}"/>
    <path d="M10 50h146" stroke="${DARK}" stroke-width="2" opacity=".35"/>
    <path d="M23 52a13 13 0 0 1 26 0zM113 52a13 13 0 0 1 26 0z" fill="${DARK}" opacity=".55"/>
    ${wheel(36, 10, 54)}${wheel(126, 10, 54)}`
};

// Which drawing suits a vehicle, from its make & model.
export function variantFor(type, makeModel = '') {
  const m = String(makeModel || '').toLowerCase();
  if (type === 'truck') return /peterbilt|peterbuilt|kenworth|mack|western star/.test(m) ? 'long' : 'sloped';
  if (type === 'box') return /hino|isuzu|\bud\b|nissan|fuso|mitsubishi/.test(m) ? 'coe' : 'conv';
  if (type === 'trailer') return /\bbay\b|\d\s*bay/.test(m) ? 'bay' : 'box';
  return '';
}

export function vehicleSvg(type, { make = '', title = '', className = 'veh-svg' } = {}) {
  const t = typeById(type);
  const draw = BODIES[t.id] || BODIES.car;
  return `<svg class="${className}" viewBox="0 0 160 68" role="img" aria-label="${t.label}${title ? ': ' + title : ''}">${draw(t.color, variantFor(t.id, make))}</svg>`;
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
