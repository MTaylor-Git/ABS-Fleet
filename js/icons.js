// Side-view drawings of each vehicle type (facing right), for the lot tiles,
// the drag ghost and the detail page. Body colour comes from the type.
import { typeById } from './model.js';

const wheel = (x, y = 50, r = 7) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="#1f2328" stroke="#7d8692" stroke-width="1.2"/><circle cx="${x}" cy="${y}" r="${r * 0.42}" fill="#c9ced6"/>`;
const GLASS = '#cfe6ff';

const BODIES = {
  // Single (day) cab tractor: cab, hood, fifth wheel, tandem drive axles.
  truck: (c) => `
    <rect x="8" y="40" width="108" height="5" rx="1" fill="#3b4048"/>
    <rect x="12" y="36" width="30" height="4" rx="1" fill="#5b616b"/>
    <rect x="55" y="6" width="3.5" height="34" rx="1.5" fill="#8a9099"/>
    <path d="M60 44V14q0-3 3-3h27l8 15h14q4 0 4 4v14z" fill="${c}"/>
    <path d="M65 15h23l6 11H65z" fill="${GLASS}"/>
    <rect x="113" y="31" width="3" height="10" fill="#1f2328" opacity=".35"/>
    <rect x="60" y="30" width="56" height="2.5" fill="#fff" opacity=".35"/>
    ${wheel(22)}${wheel(38)}${wheel(102)}`,
  // Box trailer on its landing gear, rear tandem axle.
  trailer: (c) => `
    <rect x="6" y="8" width="112" height="34" rx="2" fill="${c}"/>
    <rect x="6" y="8" width="112" height="6" rx="2" fill="#fff" opacity=".18"/>
    <rect x="12" y="24" width="100" height="3" fill="#fff" opacity=".35"/>
    <rect x="6" y="42" width="112" height="3" fill="#3b4048"/>
    <rect x="92" y="45" width="3" height="8" fill="#5b616b"/><rect x="88" y="52" width="11" height="2.5" rx="1" fill="#5b616b"/>
    ${wheel(18)}${wheel(33)}`,
  // Straight box truck: box body plus cab.
  box: (c) => `
    <rect x="6" y="8" width="72" height="36" rx="2" fill="${c}"/>
    <rect x="6" y="8" width="72" height="6" rx="2" fill="#fff" opacity=".18"/>
    <rect x="6" y="42" width="110" height="4" fill="#3b4048"/>
    <path d="M80 44V20q0-3 3-3h15l9 13h5q4 0 4 4v10z" fill="${c}" opacity=".92"/>
    <path d="M85 21h12l6 9H85z" fill="${GLASS}"/>
    <rect x="113" y="34" width="3" height="8" fill="#1f2328" opacity=".35"/>
    ${wheel(24)}${wheel(100)}`,
  // High-roof cargo van.
  van: (c) => `
    <path d="M8 44V16q0-6 6-6h68q8 0 13 7l11 13q10 1 10 8v6z" fill="${c}"/>
    <path d="M86 15h1q4 0 7 4l8 10H86z" fill="${GLASS}"/>
    <rect x="66" y="15" width="16" height="12" rx="1.5" fill="${GLASS}"/>
    <rect x="8" y="31" width="104" height="2.5" fill="#fff" opacity=".35"/>
    <rect x="62" y="15" width="1.5" height="28" fill="#1f2328" opacity=".2"/>
    ${wheel(28)}${wheel(94)}`,
  // Car / SUV.
  car: (c) => `
    <path d="M8 44v-9q0-5 6-6l18-3 13-11q2-2 6-2h30q4 0 7 3l11 10 14 3q7 1 7 7v8z" fill="${c}"/>
    <path d="M49 18h15v10H38z" fill="${GLASS}"/>
    <path d="M68 18h12q2 0 4 2l8 8H68z" fill="${GLASS}"/>
    <rect x="8" y="34" width="110" height="2.5" fill="#fff" opacity=".3"/>
    ${wheel(30, 46)}${wheel(96, 46)}`
};

export function vehicleSvg(type, { title = '', className = 'veh-svg' } = {}) {
  const t = typeById(type);
  const draw = BODIES[t.id] || BODIES.car;
  return `<svg class="${className}" viewBox="0 0 124 58" role="img" aria-label="${t.label}${title ? ': ' + title : ''}">${draw(t.color)}</svg>`;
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
