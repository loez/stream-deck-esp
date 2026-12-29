// Cartão de um botão sobre o fundo do N4: placa translúcida (o fundo aparece) e sombra, para o texto continuar legível. Sem fundo, o cartão opaco de sempre.
import { createCanvas } from '@napi-rs/canvas';
import type { Canvas, SKRSContext2D } from '@napi-rs/canvas';

/** A única placa de leitura sobre o fundo (faixa do nome, widgets, knobs, avisos): mesma cor neutra e opacidade em tudo. Fora dela, o fundo aparece puro. */
export const PLATE = 'rgba(22,22,26,0.5)';
export const textShadow = (o: SKRSContext2D): void => { o.shadowColor = 'rgba(0,0,0,0.85)'; o.shadowBlur = 3; o.shadowOffsetY = 1; };
export function fillCard(o: SKRSContext2D, W: number, H: number, under: Canvas | null): void {
  if (!under) { o.fillStyle = '#16161a'; o.fillRect(0, 0, W, H); return; }
  o.drawImage(under, 0, 0, W, H); o.fillStyle = PLATE; o.fillRect(0, 0, W, H); textShadow(o);
}

// cartões que o próprio app põe atrás de um logo baixado (favicon.ts): escuro e claro
const CARDS: [number, number, number, string][] = [[43, 47, 63, 'rgba(0,0,0,0.6)'], [238, 240, 246, 'rgba(255,255,255,0.95)']];   // cor do cartão e a sombra/halo que o substitui
/** Imagem enviada sobre o fundo: a transparência do arquivo vale; o cartão liso do app some (só o que encosta na borda, o logo fica intacto).
 *  Qualquer outra imagem opaca (foto, logo com fundo próprio) fica como está. O arquivo não muda. */
export function imageOverBg(img: Canvas, under: Canvas): Canvas {
  const W = img.width, H = img.height, src = img.getContext('2d').getImageData(0, 0, W, H), d = src.data;
  const card = CARDS.find(([r, g, b]) => [0, W - 1, (H - 1) * W, W * H - 1].every((p) => d[p * 4 + 3] === 255 && Math.abs(d[p * 4]! - r) + Math.abs(d[p * 4 + 1]! - g) + Math.abs(d[p * 4 + 2]! - b) <= 6));
  const out = createCanvas(W, H), o = out.getContext('2d'); o.drawImage(under, 0, 0, W, H);
  if (card) {
    const [r, g, b] = card, seen = new Uint8Array(W * H), todo: number[] = [];
    const visit = (p: number) => { if (seen[p]) return; seen[p] = 1; if (Math.abs(d[p * 4]! - r) + Math.abs(d[p * 4 + 1]! - g) + Math.abs(d[p * 4 + 2]! - b) <= 10) { d[p * 4 + 3] = 0; todo.push(p); } };
    for (let x = 0; x < W; x++) { visit(x); visit((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { visit(y * W); visit(y * W + W - 1); }
    const around = (p: number, f: (q: number) => void) => { if (p % W) f(p - 1); if (p % W < W - 1) f(p + 1); if (p >= W) f(p - W); if (p < W * (H - 1)) f(p + W); };
    for (let p = todo.pop(); p !== undefined; p = todo.pop()) around(p, visit);
    // borda suavizada do logo (mistura com o cartão): meio transparente, para não sobrar um contorno escuro
    for (let p = 0; p < W * H; p++) if (seen[p] && d[p * 4 + 3]! < 255) around(p, (q) => {
      const far = Math.abs(d[q * 4]! - r) + Math.abs(d[q * 4 + 1]! - g) + Math.abs(d[q * 4 + 2]! - b);
      if (d[q * 4 + 3] === 255 && far < 260) { const k = far / 260; d[q * 4 + 3] = Math.round(255 * Math.min(0.99, k)); for (const [c, base] of [r, g, b].entries()) d[q * 4 + c] = Math.max(0, Math.min(255, Math.round(base + (d[q * 4 + c]! - base) / Math.max(k, 0.35)))); }
    });
  }
  const top = createCanvas(W, H); top.getContext('2d').putImageData(src, 0, 0);
  if (card) { o.shadowColor = card[3]; o.shadowBlur = Math.max(4, W * 0.05); }   // logo escuro continua visível sobre fundo escuro
  o.drawImage(top, 0, 0);
  return out;
}
