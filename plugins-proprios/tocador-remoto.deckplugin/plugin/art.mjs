// Desenho das teclas em SVG 144x144. Ícones próprios; cores diferentes das da Spotify de propósito (o plugin não pode parecer um produto dela).
// Capa: inteira (sem corte nem distorção), só com os cantos arredondados, e NADA desenhado por cima. O ícone da Spotify é o oficial, sem alteração, ao lado.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BG = '#171a26', FG = '#f4f5fb', DIM = '#565b70', ACCENT = '#8ea2ff', FONT = 'font-family="Helvetica, Arial, sans-serif" font-weight="700"';
const LOGO = 'data:image/png;base64,' + fs.readFileSync(fileURLToPath(new URL('../resources/spotify-icon-white.png', import.meta.url))).toString('base64');

const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cut = (s, n) => { const c = [...String(s)]; return c.length > n ? c.slice(0, n - 1).join('').trimEnd() + '…' : String(s); };
const svg = (body) => 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="144" height="144" viewBox="0 0 144 144">${body}</svg>`).toString('base64');

const line = (d, c, w = 9) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const solid = (d, c) => `<path d="${d}" fill="${c}" stroke="${c}" stroke-width="6" stroke-linejoin="round"/>`;
const speaker = (c) => solid('M32 60h16l22-19v62l-22-19H32z', c);
/** Cada desenho ocupa a área 24..120. */
export const GLYPHS = {
  play: (c) => solid('M52 36l58 36-58 36z', c),
  pause: (c) => solid('M46 38h14v68H46zM84 38h14v68H84z', c),
  next: (c) => solid('M36 42l44 30-44 30z', c) + solid('M94 42h12v60H94z', c),
  previous: (c) => solid('M108 42L64 72l44 30z', c) + solid('M38 42h12v60H38z', c),
  volup: (c) => speaker(c) + line('M92 72h30M107 57v30', c),
  voldown: (c) => speaker(c) + line('M92 72h30', c),
  volume: (c) => speaker(c) + line('M86 56q12 16 0 32M100 44q24 28 0 56', c, 8),
  mute: (c) => speaker(c) + line('M92 58l26 28M118 58L92 86', c),
  shuffle: (c) => line('M28 48h18c24 0 28 48 52 48h16M28 96h18c9 0 15-7 20-15M82 63c5-8 10-15 16-15h16M102 36l14 12-14 12M102 84l14 12-14 12', c, 8),
  repeat: (c) => line('M34 76V64q0-14 14-14h60M110 68v12q0 14-14 14H36M94 36l16 14-16 14M50 80L34 94l16 14', c, 8),
  like: (c) => line('M72 44v56M44 72h56', c, 10) + `<circle cx="72" cy="72" r="48" fill="none" stroke="${c}" stroke-width="7"/>`,
  liked: (c) => `<circle cx="72" cy="72" r="50" fill="${c}"/>` + line('M50 73l16 16 30-32', BG, 11),
  list: (c) => line('M36 48h72M36 72h72M36 96h44', c, 10),
  note: (c) => line('M60 100V44l48-10v56', c, 9) + `<ellipse cx="48" cy="100" rx="15" ry="11" fill="${c}"/><ellipse cx="96" cy="90" rx="15" ry="11" fill="${c}"/>`,
};

/** Ícone de ação. `on` = função ligada (cor de destaque); `off` = indisponível agora; `text` = legenda embaixo. */
export function icon(name, { on = false, off = false, text = '' } = {}) {
  const color = off ? DIM : on ? ACCENT : FG;
  const g = GLYPHS[name](color);
  return svg(`<rect width="144" height="144" rx="20" fill="${BG}"/>${text ? `<g transform="translate(14 0) scale(.8)">${g}</g><text x="72" y="134" font-size="28" fill="${color}" text-anchor="middle" ${FONT}>${esc(cut(text, 9))}</text>` : g}`);
}

/** Tecla com conteúdo: capa (se houver) à esquerda em cima, ícone da Spotify ao lado, título e artista embaixo. */
export function media({ cover, title, sub = '', state, explicit = false }) {
  const badge = state ? `<g transform="translate(103 68) scale(.22)">${GLYPHS[state](ACCENT)}</g>` : '';
  const t2 = sub ? `<text x="${explicit ? 24 : 4}" y="138" font-size="19" fill="#b4b8cc" ${FONT}>${esc(cut(sub, explicit ? 11 : 13))}</text>` : '';
  const e = explicit ? `<rect x="4" y="123" width="16" height="17" rx="3" fill="#b4b8cc"/><text x="12" y="137" font-size="15" fill="${BG}" text-anchor="middle" ${FONT}>E</text>` : '';
  const t1 = `<text x="4" y="114" font-size="21" fill="${FG}" ${FONT}>${esc(cut(title, 12))}</text>`;
  if (cover) return svg(`<rect width="144" height="144" fill="${BG}"/><defs><clipPath id="c"><rect x="4" y="4" width="86" height="86" rx="6"/></clipPath></defs>`
    + `<g clip-path="url(#c)"><image x="4" y="4" width="86" height="86" preserveAspectRatio="xMidYMid meet" href="${cover}" xlink:href="${cover}"/></g>`
    + `<image x="98" y="16" width="42" height="42" href="${LOGO}" xlink:href="${LOGO}"/>${badge}${t1}${t2}${e}`);
  return svg(`<rect width="144" height="144" fill="${BG}"/><image x="48" y="14" width="48" height="48" href="${LOGO}" xlink:href="${LOGO}"/>${state ? `<g transform="translate(108 30) scale(.22)">${GLYPHS[state](ACCENT)}</g>` : ''}`
    + `${t1}${t2}${e}`);
}
