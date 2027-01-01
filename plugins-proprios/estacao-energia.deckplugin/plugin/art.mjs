// Teclas em SVG 144x144, sem logotipo nem cores de marca.
const BG = '#171a26', FONT = 'font-family="Helvetica, Arial, sans-serif" font-weight="700" text-anchor="middle"';
const TONES = { plain: '#f4f5fb', dim: '#6b7190', on: '#5fd3a0', warn: '#f0b35a', danger: '#ffffff' };
const esc = (s) => String(s).replace(/[\u0000-\u001f\ud800-\udfff\ufffe\uffff]/gu, '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cut = (s, n) => { const c = [...String(s ?? '')]; return c.length > n ? `${c.slice(0, n - 1).join('').trimEnd()}…` : c.join(''); };

export function face({ title = '', big = '', sub = '', tone = 'plain', bar = null }) {
  const color = TONES[tone] ?? TONES.plain, text = cut(big, 9), size = text.length <= 4 ? 48 : text.length <= 6 ? 36 : 27;
  const gauge = typeof bar === 'number' ? `<rect x="16" y="100" width="112" height="8" rx="4" fill="#2c3042"/><rect x="16" y="100" width="${Math.max(0, Math.min(100, bar)) * 1.12}" height="8" rx="4" fill="${color}"/>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="20" fill="${tone === 'danger' ? '#a92f3c' : BG}"/>`
    + `<text x="72" y="32" font-size="22" fill="${tone === 'danger' ? '#fff' : '#b4b8cc'}" ${FONT}>${esc(cut(title, 13))}</text>`
    + `<text x="72" y="88" font-size="${size}" fill="${color}" ${FONT}>${esc(text)}</text>${gauge}`
    + `<text x="72" y="130" font-size="19" fill="${tone === 'danger' ? '#fff' : '#b4b8cc'}" ${FONT}>${esc(cut(sub, 14))}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}
