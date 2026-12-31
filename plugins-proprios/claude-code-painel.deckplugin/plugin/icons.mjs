// Ícones próprios em SVG (144x144): nome do projeto em cima, desenho do estado no meio e o estado embaixo.
const FONT = 'font-family="Helvetica, Arial, sans-serif" font-weight="700" text-anchor="middle"';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cut = (s, n) => { const a = [...String(s)]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
const line = (d, c, w = 8) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

export const COLORS = { working: '#60a5fa', waiting: '#fbbf24', done: '#4ade80', idle: '#9ca3af', error: '#f87171', none: '#4b5563' };
const DARK = '#111827';

// desenhos centrados em (72, 72), com cerca de 48 px
const GLYPHS = {
  working: (c) => `<circle cx="50" cy="72" r="9" fill="${c}"/><circle cx="72" cy="72" r="9" fill="${c}" opacity=".7"/><circle cx="94" cy="72" r="9" fill="${c}" opacity=".4"/>`,
  waiting: (c) => line('M72 50v26', c, 13) + `<circle cx="72" cy="94" r="8" fill="${c}"/>`,
  done: (c) => line('M48 72l17 18 32-36', c, 12),
  idle: (c) => line('M60 56v32M84 56v32', c, 12),
  error: (c) => line('M54 54l36 36M90 54l-36 36', c, 12),
  none: (c) => line('M54 72h36', c, 10),
};

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">${body}</svg>`;
const uri = (s) => 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64');

/** Tecla de uma sessão. `lit` = fundo cheio (o pisca de "esperando"). */
export function face({ state, top = '', bottom = '', lit = false, selected = false, badge = '' }) {
  const color = COLORS[state], bg = lit ? color : DARK, fg = lit ? DARK : '#f9fafb', t = cut(top, 12), b = cut(bottom, 13);
  return uri(svg(`<rect width="144" height="144" rx="18" fill="${bg}"/>`
    + (selected ? `<rect x="4" y="4" width="136" height="136" rx="15" fill="none" stroke="${lit ? DARK : '#f9fafb'}" stroke-width="6"/>` : '')
    + (t ? `<text x="72" y="36" font-size="${[...t].length <= 8 ? 24 : 19}" ${FONT} fill="${fg}">${esc(t)}</text>` : '')
    + GLYPHS[state](lit ? DARK : color)
    + (b ? `<text x="72" y="124" font-size="${[...b].length <= 9 ? 21 : 17}" ${FONT} fill="${lit ? DARK : color}">${esc(b)}</text>` : '')
    + (badge ? `<text x="124" y="66" font-size="20" ${FONT} fill="${fg}">${esc(badge)}</text>` : '')));
}

/** Só o desenho, para a tela do knob (ícone pequeno; o texto vai ao lado). */
export const glyph = (state, lit = false) => uri(svg(`<rect width="144" height="144" rx="30" fill="${lit ? COLORS[state] : DARK}"/><g transform="translate(72 72) scale(1.7) translate(-72 -72)">${GLYPHS[state](lit ? DARK : COLORS[state])}</g>`));

/** Resumo: quantas sessões esperando, trabalhando e prontas. */
export function summary({ waiting, working, done, lit, labels }) {
  const row = (y, n, color, label) => `<text x="34" y="${y}" font-size="34" ${FONT} fill="${lit && color === COLORS.waiting ? DARK : color}">${n > 99 ? '99' : n}</text><text x="92" y="${y - 6}" font-size="17" ${FONT} fill="${lit && color === COLORS.waiting ? DARK : '#d1d5db'}">${esc(label)}</text>`;
  return uri(svg(`<rect width="144" height="144" rx="18" fill="${DARK}"/>`
    + (lit ? `<rect x="4" y="8" width="136" height="42" rx="10" fill="${COLORS.waiting}"/>` : '')
    + row(41, waiting, waiting ? COLORS.waiting : COLORS.none, labels[0]) + row(86, working, working ? COLORS.working : COLORS.none, labels[1]) + row(131, done, done ? COLORS.done : COLORS.none, labels[2])));
}
