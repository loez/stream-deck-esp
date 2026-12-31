// Ícones próprios em SVG (144x144): desenho em cima, o estado no meio e o nome embaixo. O estado vai escrito, não só na cor.
const FONT = 'font-family="Helvetica, Arial, sans-serif" font-weight="700" text-anchor="middle"';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const line = (d, c, w = 8) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const rect = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="none" stroke="${c}" stroke-width="7"/>`;

const GLYPHS = {
  container: (c) => rect(26, 14, 92, 58, c) + line('M48 30v26M72 30v26M96 30v26', c, 7),
  project: (c) => rect(22, 44, 44, 30, c) + rect(78, 44, 44, 30, c) + rect(50, 8, 44, 30, c),
  port: (c) => rect(34, 12, 76, 62, c) + line('M54 74V54h36v20M58 26v10M72 26v10M86 26v10', c, 7),
};
export const COLORS = { fg: '#e5e7eb', off: '#6b7280', on: '#4ade80', bad: '#f87171', warn: '#fbbf24' };
const clip = (s, max) => { const a = [...String(s)]; return a.length > max ? a.slice(0, Math.ceil((max - 1) / 2)).join('') + '…' + a.slice(a.length - Math.floor((max - 1) / 2)).join('') : a.join(''); };

/** fill = fundo colorido (alerta ou confirmação). */
export function svg({ glyph, color, status = '', name = '', fill = '', corner = '' }) {
  const s = clip(status, 11), n = clip(name, 14), ink = fill ? '#111827' : color;
  const size = (t, big) => ([...t].length <= 7 ? big : [...t].length <= 10 ? big - 5 : big - 8);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="18" fill="${fill || '#111827'}"/>`
    + `<g transform="translate(0 2)">${GLYPHS[glyph](ink)}</g>`
    + (corner ? `<text x="136" y="20" font-family="Helvetica, Arial, sans-serif" font-size="16" text-anchor="end" fill="#9ca3af">${esc(corner)}</text>` : '')
    + (s ? `<text x="72" y="103" font-size="${size(s, 27)}" ${FONT} fill="${ink}">${esc(s)}</text>` : '')
    + (n ? `<text x="72" y="131" font-size="${size(n, 24)}" ${FONT} fill="${fill ? '#111827' : '#f9fafb'}">${esc(n)}</text>` : '') + '</svg>';
}
export const icon = (o) => 'data:image/svg+xml;base64,' + Buffer.from(svg(o)).toString('base64');
