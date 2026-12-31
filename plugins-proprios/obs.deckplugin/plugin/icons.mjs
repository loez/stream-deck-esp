// Ícones próprios em SVG (144x144): desenho em cima e o nome ou estado embaixo.
const FONT = 'font-family="Helvetica, Arial, sans-serif" font-weight="700" text-anchor="middle"';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const line = (d, c, w = 8) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

const GLYPHS = {
  scene: (c) => `<rect x="30" y="20" width="84" height="56" rx="8" fill="none" stroke="${c}" stroke-width="8"/>` + line('M58 88h28M72 78v10', c),
  record: (c) => `<circle cx="72" cy="50" r="34" fill="none" stroke="${c}" stroke-width="8"/><circle cx="72" cy="50" r="18" fill="${c}"/>`,
  pause: (c) => line('M58 26v48M86 26v48', c, 14),
  stream: (c) => `<circle cx="72" cy="50" r="10" fill="${c}"/>` + line('M50 72a32 32 0 0 1 0-44M94 28a32 32 0 0 1 0 44M32 88a56 56 0 0 1 0-76M112 12a56 56 0 0 1 0 76', c),
  mic: (c) => `<rect x="58" y="14" width="28" height="50" rx="14" fill="none" stroke="${c}" stroke-width="8"/>` + line('M44 46a28 28 0 0 0 56 0M72 74v14', c),
  micoff: (c) => `<rect x="58" y="14" width="28" height="50" rx="14" fill="none" stroke="${c}" stroke-width="8"/>` + line('M44 46a28 28 0 0 0 56 0M72 74v14', c) + line('M38 14l68 68', c),
  camera: (c) => `<rect x="22" y="28" width="68" height="50" rx="10" fill="none" stroke="${c}" stroke-width="8"/>` + line('M90 44l30-16v50L90 62', c),
  replay: (c) => line('M44 36a34 34 0 1 1-6 30M44 36V14M44 36h22', c),
};
export const COLORS = { fg: '#e5e7eb', off: '#6b7280', on: '#4ade80', live: '#f87171', warn: '#fbbf24' };

export function svg(glyph, color, text = '', active = false) {
  const s = String(text), shown = [...s].length > 11 ? [...s].slice(0, 10).join('') + '…' : s;
  const n = [...shown].length, size = n <= 5 ? 36 : n <= 8 ? 27 : 21;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="18" fill="#111827"/>`
    + (active ? `<rect x="4" y="4" width="136" height="136" rx="15" fill="none" stroke="${color}" stroke-width="8"/>` : '')
    + `<g transform="${shown ? 'translate(0 6)' : 'translate(0 22)'}">${GLYPHS[glyph](color)}</g>`
    + (shown ? `<text x="72" y="130" font-size="${size}" ${FONT} fill="#f9fafb">${esc(shown)}</text>` : '') + '</svg>';
}
export const icon = (...a) => 'data:image/svg+xml;base64,' + Buffer.from(svg(...a)).toString('base64');
