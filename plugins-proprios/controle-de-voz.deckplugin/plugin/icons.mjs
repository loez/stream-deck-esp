// Ícones próprios em SVG (144x144): desenho em cima e o nome ou estado embaixo.
const FONT = 'font-family="Helvetica, Arial, sans-serif" font-weight="700" text-anchor="middle"';
const esc = (s) => String(s).replace(/[\u0000-\u001f]/g, ' ').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const line = (d, c, w = 8) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const mic = (c) => `<rect x="58" y="14" width="28" height="50" rx="14" fill="none" stroke="${c}" stroke-width="8"/>` + line('M44 46a28 28 0 0 0 56 0M72 74v14', c);
const head = (c) => line('M38 66V50a34 34 0 0 1 68 0v16', c) + `<rect x="34" y="56" width="18" height="30" rx="7" fill="${c}"/><rect x="92" y="56" width="18" height="30" rx="7" fill="${c}"/>`;
const slash = (c) => line('M36 14l72 74', c);
const speaker = (c) => `<path d="M30 38h18l24-20v64L48 62H30z" fill="${c}"/>` + line('M86 34a24 24 0 0 1 0 32M100 22a42 42 0 0 1 0 56', c);

const GLYPHS = {
  mic, micoff: (c) => mic(c) + slash(c),
  head, headoff: (c) => head(c) + slash(c),
  ptt: (c) => `<circle cx="72" cy="50" r="38" fill="none" stroke="${c}" stroke-width="8"/><circle cx="72" cy="50" r="20" fill="${c}"/>`,
  ptton: (c) => `<circle cx="72" cy="50" r="38" fill="${c}"/><circle cx="72" cy="50" r="16" fill="#111827"/>`,
  mode: (c) => line('M30 50h10M52 32v36M72 18v64M92 32v36M104 50h10', c),
  join: (c) => line('M84 18h26v66H84M28 51h52M62 31l20 20-20 20', c),
  leave: (c) => line('M62 18H34v66h28M60 51h52M94 31l20 20-20 20', c),
  speaker,
  user: (c) => `<circle cx="72" cy="32" r="18" fill="none" stroke="${c}" stroke-width="8"/>` + line('M38 88a34 30 0 0 1 68 0', c),
  useroff: (c) => `<circle cx="72" cy="32" r="18" fill="none" stroke="${c}" stroke-width="8"/>` + line('M38 88a34 30 0 0 1 68 0', c) + slash(c),
  camera: (c) => `<rect x="22" y="26" width="68" height="50" rx="10" fill="none" stroke="${c}" stroke-width="8"/>` + line('M90 42l30-16v50L90 60', c),
  screen: (c) => `<rect x="24" y="18" width="96" height="60" rx="8" fill="none" stroke="${c}" stroke-width="8"/>` + line('M52 90h40M72 62V36M60 48l12-12 12 12', c),
};
export const COLORS = { fg: '#e5e7eb', off: '#6b7280', on: '#4ade80', live: '#f87171', warn: '#fbbf24' };

export function svg(glyph, color, text = '', active = false) {
  const s = [...String(text)], shown = s.length > 11 ? s.slice(0, 10).join('') + '…' : s.join('');
  const n = [...shown].length, size = n <= 5 ? 36 : n <= 8 ? 27 : 21;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="18" fill="#111827"/>'
    + (active ? `<rect x="4" y="4" width="136" height="136" rx="15" fill="none" stroke="${color}" stroke-width="8"/>` : '')
    + `<g transform="${shown ? 'translate(0 6)' : 'translate(0 22)'}">${GLYPHS[glyph](color)}</g>`
    + (shown ? `<text x="72" y="130" font-size="${size}" ${FONT} fill="#f9fafb">${esc(shown)}</text>` : '') + '</svg>';
}
export const icon = (...a) => 'data:image/svg+xml;base64,' + Buffer.from(svg(...a)).toString('base64');
