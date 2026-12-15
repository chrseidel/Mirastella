// The app's own line icons, drawn on a 16-unit grid in the current text colour.
// `icon(name)` returns a new <svg>, hidden from screen readers: the control around it carries the name.
const ICON_PARTS = {
  chevron: [['path', { d: 'M6 3.5 10.5 8 6 12.5' }]],
  board: [
    ['rect', { x: 2.5, y: 2.5, width: 11, height: 11, rx: 2.5 }],
    ['path', { d: 'M5.5 6.5h5M5.5 9.5h5' }],
  ],
  lock: [
    ['rect', { x: 3, y: 7, width: 10, height: 7, rx: 1.75 }],
    ['path', { d: 'M5.25 7V5a2.75 2.75 0 0 1 5.5 0v2' }],
  ],
  lockOpen: [
    ['rect', { x: 3, y: 7, width: 10, height: 7, rx: 1.75 }],
    ['path', { d: 'M5.25 7V3.75a2.75 2.75 0 0 1 5.5 0v.5' }], // raised, so that it reads as open at 12 px
  ],
  search: [
    ['circle', { cx: 7, cy: 7, r: 4.5 }],
    ['path', { d: 'm10.5 10.5 3 3' }],
  ],
  sidebar: [
    ['rect', { x: 2, y: 2.75, width: 12, height: 10.5, rx: 2.25 }],
    ['path', { d: 'M6.25 2.75v10.5' }],
  ],
  more: [
    ['circle', { cx: 3.5, cy: 8, r: 0.6, fill: 'currentColor' }],
    ['circle', { cx: 8, cy: 8, r: 0.6, fill: 'currentColor' }],
    ['circle', { cx: 12.5, cy: 8, r: 0.6, fill: 'currentColor' }],
  ],
  plus: [['path', { d: 'M8 3v10M3 8h10' }]],
  link: [
    ['path', { d: 'M6.75 9.25a2.5 2.5 0 0 0 3.5 0l2.5-2.5a2.5 2.5 0 0 0-3.5-3.5l-.75.75' }],
    ['path', { d: 'M9.25 6.75a2.5 2.5 0 0 0-3.5 0l-2.5 2.5a2.5 2.5 0 0 0 3.5 3.5l.75-.75' }],
  ],
  theme: [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['path', { d: 'M8 2.5a5.5 5.5 0 0 1 0 11z', fill: 'currentColor' }],
  ],
  back: [['path', { d: 'M10 3.5 5.5 8l4.5 4.5' }]],
  forward: [['path', { d: 'M6 3.5 10.5 8 6 12.5' }]],
};

// The size each icon is drawn at, in pixels; the rest are 16. The line is 1.4 px wide at every size.
const ICON_SIZES = { chevron: 12, board: 12, lock: 12, lockOpen: 12, search: 14, plus: 12, theme: 14 };
const STROKE = 1.4;

function icon(name) {
  if (!Object.hasOwn(ICON_PARTS, name)) throw new Error(`unknown icon: ${name}`);
  const SVG = 'http://www.w3.org/2000/svg';
  const size = ICON_SIZES[name] ?? 16;
  const svg = document.createElementNS(SVG, 'svg');
  const attributes = {
    width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
    'stroke-width': (STROKE * 16) / size, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    focusable: 'false', class: `icon icon-${name}`,
  };
  for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, value);
  for (const [tag, parts] of ICON_PARTS[name]) {
    const element = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(parts)) element.setAttribute(key, value);
    svg.append(element);
  }
  return svg;
}
