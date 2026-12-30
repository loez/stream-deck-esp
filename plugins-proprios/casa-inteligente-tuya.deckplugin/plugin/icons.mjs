// Ícones próprios, desenhados em SVG (144x144): um desenho em cima e o valor grande embaixo, para ler numa tecla pequena.

const FONT = 'font-family="Helvetica, Arial, sans-serif" font-weight="700" text-anchor="middle"';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const line = (x1, y1, x2, y2, c, w = 8) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
const path = (d, c, w = 8) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const circle = (x, y, r, c, fill = 'none', w = 8) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${c}" stroke-width="${w}"/>`;
const star = (c) => [0, 1, 2].map((i) => { const a = i * Math.PI / 3, dx = 30 * Math.cos(a), dy = 30 * Math.sin(a); return line(72 - dx, 44 - dy, 72 + dx, 44 + dy, c); }).join('');
const thermo = (c) => path('M50 16a9 9 0 0 1 18 0v36a17 17 0 1 1-18 0z', c, 7) + circle(59, 66, 6, c, c, 0);

/** Desenhos (área de 144x84 no alto do ícone). `c` = cor. */
const GLYPHS = {
  power: (c) => path('M50 24a30 30 0 1 0 44 0', c, 10) + line(72, 12, 72, 44, c, 10),
  tempup: (c) => thermo(c) + line(88, 40, 112, 40, c) + line(100, 28, 100, 52, c),
  tempdown: (c) => thermo(c) + line(88, 40, 112, 40, c),
  temp: (c) => thermo(c) + line(84, 26, 104, 26, c, 6) + line(84, 44, 98, 44, c, 6),
  dial: (c) => circle(72, 46, 30, c) + line(72, 46, 92, 26, c),
  preset: (c) => path('M72 12l10 22 24 3-18 16 5 24-21-12-21 12 5-24-18-16 24-3z', c, 7),
  cold: (c) => star(c),
  hot: (c) => circle(72, 44, 16, c) + Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return line(72 + 26 * Math.cos(a), 44 + 26 * Math.sin(a), 72 + 36 * Math.cos(a), 44 + 36 * Math.sin(a), c, 7); }).join(''),
  wet: (c) => path('M72 10c14 20 24 32 24 46a24 24 0 0 1-48 0c0-14 10-26 24-46z', c),
  wind: (c) => path('M28 32h56a12 12 0 1 0-12-12', c) + path('M28 50h76a12 12 0 1 1-12 12', c) + path('M28 68h34', c),
  auto: (c) => path('M46 72L72 14l26 58M56 52h32', c),
  fan: (c) => circle(72, 44, 7, c, c, 0) + [0, 1, 2].map((i) => `<path d="M72 38c-12-4-14-26 2-28s18 18 3 30z" fill="${c}" transform="rotate(${i * 120} 72 44)"/>`).join(''),
  swing: (c) => path('M28 26c30-8 58-8 88 0', c) + path('M72 30v44', c) + path('M40 38l-10 34', c) + path('M104 38l10 34', c),
  plug: (c) => path('M50 34h44v14a22 22 0 0 1-44 0z', c) + line(60, 34, 60, 14, c) + line(84, 34, 84, 14, c) + line(72, 70, 72, 80, c),
  timer: (c) => circle(72, 48, 28, c) + path('M72 34v14l10 8', c) + line(62, 12, 82, 12, c),
  volume: (c) => path('M36 36h16l20-18v54L52 54H36z', c) + path('M86 30a22 22 0 0 1 0 28', c) + path('M98 18a38 38 0 0 1 0 52', c),
  channel: (c) => `<rect x="30" y="24" width="84" height="54" rx="8" fill="none" stroke="${c}" stroke-width="8"/>` + path('M56 8l16 16 16-16', c, 7),
  key: (c) => `<rect x="48" y="8" width="48" height="76" rx="14" fill="none" stroke="${c}" stroke-width="7"/>` + circle(72, 28, 6, c, c, 0) + line(62, 52, 82, 52, c, 6) + line(62, 68, 82, 68, c, 6),
  up: (c) => path('M42 58l30-30 30 30', c, 11),
  down: (c) => path('M42 30l30 30 30-30', c, 11),
  left: (c) => path('M86 16L56 46l30 30', c, 11),
  right: (c) => path('M58 16l30 30-30 30', c, 11),
  setup: (c) => circle(72, 44, 30, c) + line(72, 28, 72, 48, c) + circle(72, 60, 2, c, c, 6),
};

export const COLORS = { on: '#4ade80', off: '#6b7280', fg: '#e5e7eb', cold: '#38bdf8', hot: '#fb923c', wet: '#60a5fa', wind: '#a7f3d0', auto: '#c4b5fd', warn: '#fbbf24', error: '#f87171' };

export function svg(glyph, color, value = '') {
  const text = String(value);
  const size = text.length <= 4 ? 44 : text.length <= 5 ? 36 : text.length <= 6 ? 31 : text.length <= 8 ? 27 : 22;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="18" fill="#111827"/>`
    + `<g transform="${text ? 'translate(0 6)' : 'translate(0 26)'}">${(GLYPHS[glyph] || GLYPHS.setup)(color)}</g>`
    + (text ? `<text x="72" y="132" font-size="${size}" ${FONT} fill="#f9fafb">${esc(text)}</text>` : '') + '</svg>';
}
export const icon = (glyph, color, value) => 'data:image/svg+xml;base64,' + Buffer.from(svg(glyph, color, value)).toString('base64');
