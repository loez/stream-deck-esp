// Desenhos das teclas em SVG 144x144, próprios do projeto (não usam a marca do GitHub).
const FONT = 'font-family="Helvetica, Arial, sans-serif" font-weight="700" text-anchor="middle"';
const BG = '#0f141c';
export const COLORS = { fg: '#f3f4f6', dim: '#9ca3af', off: '#6b7280', ok: '#4ade80', fail: '#f87171', warn: '#fbbf24', info: '#60a5fa' };

const clean = (s) => String(s).replace(/[\u0000-\u001f\ud800-\udfff\ufffe\uffff]/gu, ' ');
const esc = (s) => clean(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const cut = (s, n) => { const c = [...clean(s)]; return c.length > n ? c.slice(0, n - 1).join('').trimEnd() + '…' : c.join(''); };
/** Título em até duas linhas de `n` letras. */
export function wrap(s, n = 12) {
  const words = clean(s).split(/\s+/).filter(Boolean); let first = '';
  while (words.length && [...`${first} ${words[0]}`.trim()].length <= n) first = `${first} ${words.shift()}`.trim();
  if (!first && words.length) { const c = [...words.shift()]; first = c.slice(0, n).join(''); words.unshift(c.slice(n).join('')); }
  return [first, cut(words.join(' '), n)].filter(Boolean);
}

const line = (d, c, w = 8) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const ring = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${c}" stroke-width="7"/>`;
const pr = (c) => ring(48, 22, 10, c) + ring(48, 74, 10, c) + ring(100, 74, 10, c) + line('M48 34v28M100 62V36q0-14-14-14H76M86 10L74 22l12 12', c);
export const GLYPHS = {
  reviews: (c) => line('M20 48q52-52 104 0q-52 52-104 0z', c) + `<circle cx="72" cy="48" r="14" fill="${c}"/>`,
  mine: pr,
  notifications: (c) => line('M44 68V42a28 28 0 0 1 56 0v26l10 10H34zM62 90q10 8 20 0', c),
  ok: (c) => ring(72, 48, 36, c) + line('M55 49l12 12 23-25', c),
  fail: (c) => ring(72, 48, 36, c) + line('M58 34l28 28M86 34L58 62', c),
  run: (c) => line('M108 48a36 36 0 1 1-11-26M99 8v16H83', c),
  wait: (c) => ring(72, 48, 36, c) + line('M72 30v19l13 8', c),
  off: (c) => ring(72, 48, 36, c) + line('M54 48h36', c),
  next: (c) => line('M46 24l26 24-26 24M82 24l26 24-26 24', c),
};

const data = (body) => 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="18" fill="${BG}"/>${body}</svg>`).toString('base64');
const text = (y, s, size, color) => `<text x="72" y="${y}" font-size="${size}" ${FONT} fill="${color}">${esc(s)}</text>`;
const fit = (s) => { const n = [...s].length; return n <= 6 ? 30 : n <= 8 ? 26 : 21; };

/** Desenho em cima e, embaixo, um número grande ou uma palavra. */
export function summary(glyph, color, big, label = '') {
  const g = `<g transform="translate(36 6) scale(.5)">${GLYPHS[glyph](color)}</g>`;
  if (/^[\d+]+$/.test(big)) return data(g + text(106, big, big.length > 3 ? 44 : 56, color === COLORS.off ? COLORS.off : COLORS.fg) + (label ? text(134, cut(label, 12), 19, COLORS.dim) : ''));
  const l = cut(label, 11);
  return data(`<g transform="translate(14 8) scale(.8)">${GLYPHS[glyph](color)}</g>` + text(l ? 106 : 124, cut(big, 11), fit(cut(big, 11)), COLORS.fg) + (l ? text(132, l, 19, COLORS.dim) : ''));
}

/** Um item da lista: repositório, número, título em duas linhas e a posição. */
export function detail({ head, sub, title, color = COLORS.info, position }) {
  const lines = wrap(title);
  return data(`<rect x="0" y="0" width="144" height="8" fill="${color}"/>` + text(32, cut(head, 13), 19, COLORS.dim)
    + lines.map((l, i) => text(62 + i * 26, l, 21, COLORS.fg)).join('')
    + text(116, [sub, position].filter(Boolean).join('  '), 19, color));
}
