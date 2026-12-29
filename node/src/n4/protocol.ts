// Protocolo do MiraBox N4 Pro: funções PURAS (bytes entram/saem). Comandos, códigos, formato e rotação da imagem ficam todos aqui.
// Regra de segurança: LISTA BRANCA só com comandos voláteis. Não existe (nem deve existir) construtor de LOG (grava o logo de boot), de firmware, de QUCMD (configuração persistente) ou genérico.
import { createCanvas, ImageData } from '@napi-rs/canvas';
import type { Canvas } from '@napi-rs/canvas';
import type { DeviceEvent, Rgba, Surface } from './types.ts';

export const VENDOR_ID = 0x5548;
export const PRODUCT_IDS = [0x1021, 0x1023, 0x1008] as const;   // N4 Pro E (o testado), N4 Pro e variante (SDK oficial)
export const USAGE_PAGE = 0xffa0, USAGE = 1;                     // interface proprietária; a de teclado nunca é aberta
export const PAYLOAD = 1024, REPORT_SIZE = PAYLOAD + 1;          // report id 0 + 1024
export const MAX_JPEG = 9000;
export const KEY_W = 112, KEY_H = 112, ZONE_W = 176, ZONE_H = 112;
export const ALL_IDS = 0xff;
export const MAX_PNG = 28_000;              // ícone com transparência (SDK oficial: até 29000)
export const BG_W = 800, BG_H = 480, MAX_BG = 60_000;   // fundo de tela inteira (BGPIC), volátil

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
type Name = 'DIS' | 'LIG' | 'BAT' | 'STP' | 'CLE' | 'CONNECT' | 'HAN' | 'LBLIG' | 'SETLB' | 'BGPIC' | 'BGCLE';
const ALLOWED: readonly Name[] = ['DIS', 'LIG', 'BAT', 'STP', 'CLE', 'CONNECT', 'HAN', 'LBLIG', 'SETLB', 'BGPIC', 'BGCLE'];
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
  if (name === 'BGPIC' && !(report.readUInt16BE(15) === 0 && report.readUInt16BE(17) === 0 && report.readUInt16BE(19) === BG_W && report.readUInt16BE(21) === BG_H && report[23] === 0 && report[24] === 0)) bad();   // só a tela inteira, camada 0
  if (name === 'BGCLE' && report[11] !== 0x03) bad();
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
const isJpeg = (d: Buffer) => d.length >= 4 && d[0] === 0xff && d[1] === 0xd8 && d[d.length - 2] === 0xff && d[d.length - 1] === 0xd9;
const isPng = (d: Buffer) => d.length >= 8 && d.toString('latin1', 0, 4) === '\x89PNG';
const blocks = (data: Buffer): Buffer[] => {
  const out: Buffer[] = [];
  for (let o = 0; o < data.length; o += PAYLOAD) { const b = Buffer.alloc(REPORT_SIZE); data.copy(b, 1, o, Math.min(data.length, o + PAYLOAD)); out.push(b); }
  return out;
};
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
/** Cabeçalho (BAT) + blocos de 1024 bytes de um JPEG ou PNG. A sequência é atômica: nada pode ser escrito no meio. */
export function imageReports(id: number, data: Buffer): { header: Buffer; chunks: Buffer[] } {
  if (!isImageId(id)) throw new Error(`id de superfície inválido: ${id}`);
  const n = data.length;
  if (!((isJpeg(data) && n <= MAX_JPEG) || (isPng(data) && n <= MAX_PNG))) throw new Error(`imagem inválida ou grande demais (${n} bytes)`);
  return { header: command('BAT', [...be32(n), id]), chunks: blocks(data) };
}
/** Fundo de tela inteira (BGPIC): só RAM do aparelho. O JPEG já vem girado (encodeBackground). */
export function backgroundReports(jpeg: Buffer): { header: Buffer; chunks: Buffer[] } {
  if (!isJpeg(jpeg) || jpeg.length > MAX_BG) throw new Error(`fundo inválido ou grande demais (${jpeg.length} bytes)`);
  return { header: command('BGPIC', [...be32(jpeg.length), 0, 0, 0, 0, BG_W >> 8, BG_W & 255, BG_H >> 8, BG_H & 255, 0, 0]), chunks: blocks(jpeg) };
}
export const clearBackground = (): Buffer => command('BGCLE', [0x03]);
/** Tela em pé (800x480) -> JPEG girado. Codifica fora da thread principal. */
export async function encodeBackground(screen: Canvas | null): Promise<Buffer> {
  const cv = createCanvas(BG_W, BG_H), o = cv.getContext('2d'); o.fillStyle = '#000'; o.fillRect(0, 0, BG_W, BG_H);
  if (screen) { o.translate(BG_W, BG_H); o.rotate(Math.PI); o.drawImage(screen, 0, 0); }
  for (const q of [80, 70, 60, 50, 40, 30, 20, 10, 3]) { const jpeg = await cv.encode('jpeg', q); if (jpeg.length <= MAX_BG) return jpeg; }
  throw new Error('fundo não cabe no limite do aparelho');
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
  if (img.alpha) {   // sobre o fundo do aparelho: PNG com transparência; se não couber, menos tons
    for (const mask of [0xff, 0xf8, 0xf0, 0xe0]) {
      const out = new Uint8ClampedArray(img.data.length);
      for (let i = 0, px = w * h; i < px; i++) { const a = i * 4, d = (px - 1 - i) * 4; for (let c = 0; c < 4; c++) out[d + c] = img.data[a + c]! & mask | (img.data[a + c] === 255 ? 255 : 0); }
      cv.getContext('2d').putImageData(new ImageData(out, w, h), 0, 0);
      const png = cv.toBuffer('image/png'); if (png.length <= MAX_PNG) return png;
    }
  }
  cv.getContext('2d').putImageData(new ImageData(rotate180(img), w, h), 0, 0);
  for (const q of [92, 85, 75, 65, 55, 45, 35, 25, 15, 8, 3]) { const jpeg = cv.toBuffer('image/jpeg', q); if (jpeg.length <= MAX_JPEG) return jpeg; }
  throw new Error('imagem não cabe no limite do aparelho');
}
