// Ícones próprios em SVG (144x144): desenho em cima e o estado grande embaixo.
const FONT = 'font-family="Helvetica, Arial, sans-serif" font-weight="700" text-anchor="middle"';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const path = (d, c, w = 8) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const speaker = (c) => path('M36 36h16l20-18v54L52 54H36z', c);

const GLYPHS = {
  power: (c) => path('M50 24a30 30 0 1 0 44 0', c, 10) + path('M72 12v32', c, 10),
  volup: (c) => speaker(c) + path('M90 44h28M104 30v28', c),
  voldown: (c) => speaker(c) + path('M90 44h28', c),
  volume: (c) => speaker(c) + path('M86 30a22 22 0 0 1 0 28M98 18a38 38 0 0 1 0 52', c),
  mute: (c) => speaker(c) + path('M88 32l26 26M114 32L88 58', c),
  projector: (c) => `<rect x="20" y="24" width="104" height="50" rx="12" fill="none" stroke="${c}" stroke-width="8"/><circle cx="92" cy="49" r="15" fill="none" stroke="${c}" stroke-width="7"/>` + path('M36 44h18M36 58h10M38 76v8M106 76v8', c, 6),
};
export const COLORS = { on: '#4ade80', off: '#6b7280', fg: '#e5e7eb', warn: '#fbbf24' };

export function svg(glyph, color, value = '') {
  const text = String(value);
  const size = text.length <= 4 ? 44 : text.length <= 5 ? 36 : text.length <= 6 ? 31 : text.length <= 8 ? 27 : 22;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="18" fill="#111827"/>`
    + `<g transform="${text ? 'translate(0 6)' : 'translate(0 26)'}">${GLYPHS[glyph](color)}</g>`
    + (text ? `<text x="72" y="132" font-size="${size}" ${FONT} fill="#f9fafb">${esc(text)}</text>` : '') + '</svg>';
}
export const icon = (glyph, color, value) => 'data:image/svg+xml;base64,' + Buffer.from(svg(glyph, color, value)).toString('base64');
