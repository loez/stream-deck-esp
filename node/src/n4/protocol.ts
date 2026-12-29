// Protocolo do MiraBox N4 Pro: funções PURAS (bytes entram/saem). Comandos, códigos, formato e rotação da imagem ficam todos aqui.
// Regra de segurança: LISTA BRANCA só com comandos voláteis. Não existe (nem deve existir) construtor de LOG (grava o logo de boot), de firmware, de QUCMD (configuração persistente) ou genérico.
import { createCanvas, ImageData } from '@napi-rs/canvas';
import type { DeviceEvent, Rgba, Surface } from './types.ts';

export const VENDOR_ID = 0x5548;
export const PRODUCT_IDS = [0x1021, 0x1023, 0x1008] as const;   // N4 Pro E (o testado), N4 Pro e variante (SDK oficial)
export const USAGE_PAGE = 0xffa0, USAGE = 1;                     // interface proprietária; a de teclado nunca é aberta
export const PAYLOAD = 1024, REPORT_SIZE = PAYLOAD + 1;          // report id 0 + 1024
export const MAX_JPEG = 9000;
export const KEY_W = 112, KEY_H = 112, ZONE_W = 176, ZONE_H = 112;
export const ALL_IDS = 0xff;

// ---------- entradas ----------
export const DIAL_TURN: Record<number, { i: number; delta: number }> = {
  0xa0: { i: 0, delta: -1 }, 0xa1: { i: 0, delta: 1 }, 0x50: { i: 1, delta: -1 }, 0x51: { i: 1, delta: 1 },
  0x90: { i: 2, delta: -1 }, 0x91: { i: 2, delta: 1 }, 0x70: { i: 3, delta: -1 }, 0x71: { i: 3, delta: 1 },
};
export const DIAL_PRESS: Record<number, number> = { 0x37: 0, 0x35: 1, 0x33: 2, 0x36: 3 };
export const ZONE_TAP: Record<number, number> = { 0x40: 0, 0x41: 1, 0x42: 2, 0x43: 3 };
/** Sentido do arraste (dir = para onde o dedo foi). Três relatos em hardware: 0x38 = esquerda->direita; o SDK oficial chama o 0x38 de "left". */
export const SWIPE: Record<number, 'left' | 'right'> = { 0x38: 'right', 0x39: 'left' };

/** Decodifica um relatório de entrada (sem report id); null = desconhecido, curto ou sem interesse. */
export function decodeInput(d: Buffer): DeviceEvent | null {
  if (d.length < 11 || d.toString('latin1', 0, 3) !== 'ACK') return null;
  if (d.toString('latin1', 4, 7) === 'ARX') return d.length >= 14 ? { t: 'touch', x: d.readUInt16BE(10), y: d.readUInt16BE(12) } : null;   // amostra de posição, não é clique
  if (d.toString('latin1', 5, 7) !== 'OK') return null;
  const code = d[9]!, state = d[10]!;
  if (state > 1 && code !== 0) return null;
  if (code >= 0x01 && code <= 0x0a) return { t: 'key', i: code - 1, down: state === 1 };   // 1..5 = linha de cima, 6..10 = de baixo
  const press = DIAL_PRESS[code];
  if (press !== undefined) return { t: 'dialPress', i: press, down: state === 1 };
  if (state !== 0) return null;
  const turn = DIAL_TURN[code];
  if (turn) return { t: 'dialTurn', ...turn };
  const zone = ZONE_TAP[code];
  if (zone !== undefined) return { t: 'zoneTap', i: zone };
  const dir = SWIPE[code];
  if (dir) return { t: 'swipe', dir };
  return null;   // inclui 0x00 (dedo na faixa: não é toque no trecho 1) e 0xFF (confirmação de escrita)
}

// ---------- saídas ----------
const HEADER = Buffer.from('CRT\0\0', 'latin1');
type Name = 'DIS' | 'LIG' | 'BAT' | 'STP' | 'CLE' | 'CONNECT' | 'HAN' | 'LBLIG' | 'SETLB';
const ALLOWED: readonly Name[] = ['DIS', 'LIG', 'BAT', 'STP', 'CLE', 'CONNECT', 'HAN', 'LBLIG', 'SETLB'];
const command = (name: Name, args: number[] = []): Buffer => {
  const b = Buffer.alloc(REPORT_SIZE);
  HEADER.copy(b, 1); b.write(name, 6, 'latin1'); Buffer.from(args).copy(b, 6 + name.length);
  return b;
};
/** Lança se o relatório não for um comando da lista branca. O driver passa TODO comando por aqui antes de escrever. */
export function assertAllowed(report: Buffer): void {
  const bad = () => { throw new Error(`comando do N4 fora da lista branca: ${JSON.stringify(report.toString('latin1', 6, 12))}`); };
  if (report.length !== REPORT_SIZE || report[0] !== 0 || !report.subarray(1, 6).equals(HEADER)) bad();
  const name = ALLOWED.find((n) => report.toString('latin1', 6, 6 + n.length) === n);
  if (!name) bad();
  if (name === 'CLE') {   // só "uma superfície / todas" ou "DC" (desconectar)
    const dc = report[11] === 0x44 && report[12] === 0x43 && report[9] === 0 && report[10] === 0;
    const one = report[9] === 0 && report[10] === 0 && report[11] === 0 && isClearId(report[12]!);
    if (!dc && !one) bad();
  }
}
const isImageId = (k: number) => (k >= 1 && k <= 4) || (k >= 6 && k <= 15);
const isClearId = (k: number) => k === ALL_IDS || isImageId(k);

const pct = (n: number) => Math.round(Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0)));
export const wakeScreen = (): Buffer => command('DIS');
export const brightness = (p: number): Buffer => command('LIG', [0, 0, pct(p)]);
export const commit = (): Buffer => command('STP');
export const clearSurface = (id: number): Buffer => { if (!isClearId(id)) throw new Error(`id de superfície inválido: ${id}`); return command('CLE', [0, 0, 0, id]); };
export const disconnect = (): Buffer => command('CLE', [0, 0, 0x44, 0x43]);
export const keepalive = (): Buffer => command('CONNECT');
export const standby = (): Buffer => command('HAN');
export const ledBrightness = (p: number): Buffer => command('LBLIG', [pct(p)]);
export const ledColors = (colors: (number | null)[]): Buffer => command('SETLB', [0, 1, 2, 3].flatMap((i) => { const c = colors[i] ?? 0; return [(c >> 16) & 255, (c >> 8) & 255, c & 255]; }));

/** Número de imagem (byte do BAT/CLE): teclas de cima 11..15, de baixo 6..10, trechos da faixa 1..4. */
export function imageId(s: Surface): number {
  if (s.kind === 'key' && Number.isInteger(s.i) && s.i >= 0 && s.i < 10) return s.i < 5 ? 11 + s.i : 1 + s.i;
  if (s.kind === 'zone' && Number.isInteger(s.i) && s.i >= 0 && s.i < 4) return 1 + s.i;
  throw new Error(`superfície inválida: ${s.kind}${s.i}`);
}
/** Cabeçalho (BAT) + blocos de 1024 bytes de um JPEG. A sequência é atômica: nada pode ser escrito no meio. */
export function imageReports(id: number, jpeg: Buffer): { header: Buffer; chunks: Buffer[] } {
  if (!isImageId(id)) throw new Error(`id de superfície inválido: ${id}`);
  const n = jpeg.length;
  if (n < 4 || n > MAX_JPEG || jpeg[0] !== 0xff || jpeg[1] !== 0xd8 || jpeg[n - 2] !== 0xff || jpeg[n - 1] !== 0xd9) throw new Error(`JPEG inválido ou grande demais (${n} bytes)`);
  const header = command('BAT', [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, id]);
  const chunks: Buffer[] = [];
  for (let o = 0; o < n; o += PAYLOAD) { const b = Buffer.alloc(REPORT_SIZE); jpeg.copy(b, 1, o, Math.min(n, o + PAYLOAD)); chunks.push(b); }
  return { header, chunks };
}

/** Gira 180° e compõe a transparência sobre preto (o aparelho recebe as imagens de cabeça para baixo). */
export function rotate180(img: Rgba): Uint8ClampedArray {
  const out = new Uint8ClampedArray(img.w * img.h * 4), px = img.w * img.h;
  for (let i = 0; i < px; i++) {
    const s = i * 4, d = (px - 1 - i) * 4, a = img.data[s + 3]! / 255;
    out[d] = img.data[s]! * a; out[d + 1] = img.data[s + 1]! * a; out[d + 2] = img.data[s + 2]! * a; out[d + 3] = 255;
  }
  return out;
}
/** RGBA em pé -> JPEG girado, com no máximo MAX_JPEG bytes (baixa a qualidade até caber; nunca trunca). */
export function encodeImage(s: Surface, img: Rgba): Buffer {
  const w = s.kind === 'key' ? KEY_W : ZONE_W, h = s.kind === 'key' ? KEY_H : ZONE_H;
  if (img.w !== w || img.h !== h || img.data.length !== w * h * 4) throw new Error(`imagem de ${s.kind} precisa ser ${w}x${h}`);
  const cv = createCanvas(w, h);
  cv.getContext('2d').putImageData(new ImageData(rotate180(img), w, h), 0, 0);
  for (const q of [92, 85, 75, 65, 55, 45, 35, 25, 15, 8, 3]) { const jpeg = cv.toBuffer('image/jpeg', q); if (jpeg.length <= MAX_JPEG) return jpeg; }
  throw new Error('imagem não cabe no limite do aparelho');
}
