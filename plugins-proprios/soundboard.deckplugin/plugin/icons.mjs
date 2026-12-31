// Ícones próprios em SVG (144x144): desenho em cima e o nome ou o estado embaixo.
const FONT = 'font-family="Helvetica, Arial, sans-serif" font-weight="700" text-anchor="middle"';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const line = (d, c, w = 8) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const speaker = (c) => line('M34 38h16l24-20v64L50 62H34z', c);

export const GLYPHS = {
  play: (c) => `<path d="M52 20l48 30-48 30z" fill="${c}" stroke="${c}" stroke-width="8" stroke-linejoin="round"/>`,
  stop: (c) => `<rect x="46" y="24" width="52" height="52" rx="8" fill="${c}"/>`,
  stopall: (c) => `<circle cx="72" cy="50" r="38" fill="none" stroke="${c}" stroke-width="8"/><rect x="56" y="34" width="32" height="32" rx="5" fill="${c}"/>`,
  volume: (c) => speaker(c) + line('M90 34a22 22 0 0 1 0 32M102 20a42 42 0 0 1 0 60', c),
  volup: (c) => speaker(c) + line('M90 50h32M106 34v32', c),
  voldown: (c) => speaker(c) + line('M90 50h32', c),
};
export const COLORS = { fg: '#e5e7eb', off: '#6b7280', on: '#4ade80', stop: '#f87171', warn: '#fbbf24' };

export function svg(glyph, color, text = '', { active = false, loop = false, level = null } = {}) {
  const chars = [...String(text)], shown = chars.length > 11 ? chars.slice(0, 10).join('') + '…' : chars.join('');
  const n = [...shown].length, size = n <= 5 ? 36 : n <= 8 ? 27 : 21;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="18" fill="#111827"/>`
    + (active ? `<rect x="4" y="4" width="136" height="136" rx="15" fill="none" stroke="${color}" stroke-width="8"/>` : '')
    + `<g transform="${shown ? 'translate(0 6)' : 'translate(0 22)'}">${GLYPHS[glyph](color)}</g>`
    + (loop ? `<g transform="translate(106 14)">${line('M2 12a10 10 0 0 1 10-10h10M18-4l6 6-6 6M24 14a10 10 0 0 1-10 10H4M8 18l-6 6 6 6', '#9ca3af', 4)}</g>` : '')
    + (level === null ? '' : `<rect x="22" y="94" width="100" height="6" rx="3" fill="#374151"/>` + (level > 0 ? `<rect x="22" y="94" width="${level}" height="6" rx="3" fill="${color}"/>` : ''))
    + (shown ? `<text x="72" y="130" font-size="${size}" ${FONT} fill="#f9fafb">${esc(shown)}</text>` : '') + '</svg>';
}
export const icon = (...a) => 'data:image/svg+xml;base64,' + Buffer.from(svg(...a)).toString('base64');
