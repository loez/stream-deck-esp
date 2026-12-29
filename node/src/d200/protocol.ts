// Protocolo do Ulanzi D200 / D200H: funções PURAS (bytes entram/saem). Fontes consultadas: docs/D200.md.
// Regra de segurança: LISTA BRANCA. Não existe (nem deve existir) construtor de firmware (0x000c), número de série (0x00fe), ADB (0x00ff),
// 0x0004, tela de descanso persistente (0x0009) ou comando genérico.
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { createHash } from 'node:crypto';
import { BLOCK, FIRST, zipIsSafe } from './zip.ts';
import { D200_KEY_PX, D200_TILES, D200_WIDE, D200_WIDE_PX } from './types.ts';
import type { D200Event, Rgba } from './types.ts';

export const VENDOR_ID = 0x2207, PRODUCT_ID = 0x0019;
export const USAGE_PAGE = 0x0c, USAGE = 1;                        // interface de controle; a de teclado nunca é aberta
export const PAYLOAD = BLOCK, REPORT_SIZE = PAYLOAD + 1;          // report id 0 + 1024

export const CMD = { page: 0x0001, info: 0x0003, window: 0x0006, brightness: 0x000a, style: 0x000b, partial: 0x000d, standby: 0x001a } as const;
const ALLOWED: ReadonlySet<number> = new Set(Object.values(CMD));
export const IN = { key: 0x0101, keyAlt: 0x0102, info: 0x0303, zipOk: 0x010b } as const;

/** Lança se o relatório não for o INÍCIO de um comando da lista branca. O driver passa todo comando por aqui antes de escrever. */
export function assertAllowed(report: Buffer): void {
  const ok = report.length === REPORT_SIZE && report[0] === 0 && report[1] === 0x7c && report[2] === 0x7c && ALLOWED.has(report.readUInt16BE(3));
  // a espera própria só pode ser DESLIGADA: exatamente o texto "0"
  const bad = ok && report.readUInt16BE(3) === CMD.standby && !(report.readUInt32LE(5) === 1 && report[9] === 0x30);
  if (!ok || bad) throw new Error(`comando do D200 fora da lista branca: ${report.subarray(0, 5).toString('hex')}`);
}

/** Cabeçalho + payload em relatórios. Só o primeiro tem cabeçalho. Não exportada: cada comando tem o seu construtor. */
function frame(cmd: number, payload: Buffer): Buffer[] {
  const first = Buffer.alloc(REPORT_SIZE);
  first[1] = 0x7c; first[2] = 0x7c; first.writeUInt16BE(cmd, 3); first.writeUInt32LE(payload.length, 5);
  payload.copy(first, 9, 0, FIRST);
  const out = [first];
  for (let o = FIRST; o < payload.length; o += BLOCK) { const b = Buffer.alloc(REPORT_SIZE); payload.copy(b, 1, o, Math.min(payload.length, o + BLOCK)); out.push(b); }
  return out;
}
const single = (cmd: number, text = ''): Buffer => {
  const data = Buffer.from(text, 'utf8');
  if (data.length > FIRST) throw new Error('comando grande demais');
  return frame(cmd, data)[0]!;
};

const two = (n: number) => String(n).padStart(2, '0');
export const getInfo = (): Buffer => single(CMD.info);
/** Keepalive + modo 2 da janela larga (mostra a nossa imagem). Campos: modo|cpu|mem|hora|gpu|formato|sufixo. */
export const smallWindow = (now: Date = new Date()): Buffer => single(CMD.window, `2|0|0|${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}|0|24H|`);
export const brightness = (p: number): Buffer => single(CMD.brightness, String(Math.round(Math.max(0, Math.min(100, Number.isFinite(p) ? p : 0)))));
/** Desliga a espera própria do aparelho (o repouso é o do app). Sem parâmetro de propósito: só sai "0" (nunca). */
export const standbyOff = (): Buffer => single(CMD.standby, '0');
/** O texto é desenhado na própria imagem: o aparelho não escreve título. */
export const labelStyle = (): Buffer => single(CMD.style, JSON.stringify({ Align: 'bottom', Color: 16777215, FontName: 'Roboto', ShowTitle: false, Size: 10, Weight: 80 }));

/** ZIP de página inteira (0x0001) ou parcial (0x000d). Exige fronteiras seguras: assim nenhum relatório de continuação começa com 7c e passa por comando. */
export function zipReports(cmd: typeof CMD.page | typeof CMD.partial, zip: Buffer): Buffer[] {
  if (cmd !== CMD.page && cmd !== CMD.partial) throw new Error('comando de ZIP inválido');
  if (!zipIsSafe(zip)) throw new Error('ZIP com byte proibido na fronteira de relatório');
  return frame(cmd, zip);
}

// ---------- entradas ----------
export type Info = { serial: string; firmware: string; hardware: string; deviceType: string };
export type Input = D200Event | { t: 'info'; info: Info } | { t: 'zipOk' };
/** Decodifica um relatório de entrada; null = desconhecido, curto ou sem interesse. */
export function decodeInput(r: Buffer): Input | null {
  const d = r[0] === 0 && r[1] === 0x7c && r[2] === 0x7c ? r.subarray(1) : r;   // o macOS às vezes entrega com o report id
  if (d.length < 8 || d[0] !== 0x7c || d[1] !== 0x7c) return null;
  const cmd = d.readUInt16BE(2);
  if (cmd === IN.zipOk) return { t: 'zipOk' };
  if (cmd === IN.info) {
    const text = d.toString('utf8', 8, Math.min(d.length, 8 + d.readUInt32LE(4))).split('\0')[0]!;
    try {
      const j = JSON.parse(text.slice(0, text.lastIndexOf('}') + 1)) as Record<string, unknown>;
      const s = (k: string) => (typeof j[k] === 'string' ? (j[k] as string) : '');
      return { t: 'info', info: { serial: s('SerialNumber'), firmware: s('Dversion'), hardware: s('HardwareVersion'), deviceType: s('DeviceType') } };
    } catch { return null; }
  }
  if ((cmd !== IN.key && cmd !== IN.keyAlt) || d.length < 12) return null;
  const i = d[9]!, type = d[10]!, state = d[11]!;   // byte 8 (estado/categoria) varia na janela larga: ignorado
  if (i >= D200_TILES || state > 1 || (i === D200_WIDE ? type === 2 : type !== 1)) return null;   // tipo 2 = knob (D200X)
  return { t: 'key', i, down: state === 1 };
}

/** O modelo vem do código dentro do número de série: DeviceType diz "D200" mesmo no D200H. */
export function modelOf(serial: string): 'D200' | 'D200H' | 'D200X' {
  return /a044/i.test(serial) ? 'D200H' : /a045/i.test(serial) ? 'D200X' : 'D200';
}

// ---------- imagens ----------
export type ImageFormat = 'png' | 'jpeg';
export type Encoded = { name: string; data: Buffer };
export const JPEG_STEPS = [92, 85, 75, 65, 55, 40, 25] as const;
export const tileSize = (i: number): { w: number; h: number } => {
  if (!Number.isInteger(i) || i < 0 || i >= D200_TILES) throw new Error(`tecla inválida: ${i}`);
  return i === D200_WIDE ? D200_WIDE_PX : D200_KEY_PX;
};
/** Chave do manifest: coluna_linha (13 = janela larga = 3_2). */
export const manifestKey = (i: number): string => `${i % 5}_${Math.floor(i / 5)}`;

/** RGBA em pé -> PNG ou JPEG sobre preto, com nome pelo conteúdo (o aparelho guarda cache por nome).
 * PNG maior que `maxBytes` cai para JPEG; o JPEG baixa a qualidade (a partir de `quality`) até caber. */
export function encodeTile(i: number, img: Rgba, format: ImageFormat = 'png', maxBytes = 40_000, quality: number = JPEG_STEPS[0]): Encoded {
  const { w, h } = tileSize(i);
  if (img.w !== w || img.h !== h || img.data.length !== w * h * 4) throw new Error(`imagem da tecla ${i} precisa ser ${w}x${h}`);
  const flat = new Uint8ClampedArray(img.data.length);
  for (let p = 0; p < flat.length; p += 4) {
    const a = img.data[p + 3]! / 255;
    flat[p] = img.data[p]! * a; flat[p + 1] = img.data[p + 1]! * a; flat[p + 2] = img.data[p + 2]! * a; flat[p + 3] = 255;
  }
  const cv = createCanvas(w, h); cv.getContext('2d').putImageData(new ImageData(flat, w, h), 0, 0);
  const named = (data: Buffer, ext: string): Encoded => ({ name: `Images/${createHash('sha1').update(data).digest('hex').slice(0, 16)}.${ext}`, data });
  if (format === 'png') { const png = cv.toBuffer('image/png'); if (png.length <= maxBytes) return named(png, 'png'); }
  let jpeg!: Buffer;
  for (const q of JPEG_STEPS.filter((x) => x <= quality)) { jpeg = cv.toBuffer('image/jpeg', q); if (jpeg.length <= maxBytes) break; }
  return named(jpeg, 'jpg');
}

/** manifest.json + imagens (arquivo repetido vai uma vez só). A janela larga tem de estar em TODO ZIP, senão ela apaga. */
export function pageEntries(tiles: [number, Encoded][]): { name: string; data: Buffer }[] {
  if (!tiles.some(([i]) => i === D200_WIDE)) throw new Error('falta a janela larga no ZIP');
  const manifest: Record<string, unknown> = {}, files = new Map<string, Buffer>();
  for (const [i, e] of [...tiles].sort((a, b) => a[0] - b[0])) {
    files.set(e.name, e.data);
    manifest[manifestKey(i)] = {
      State: 0, ...(i === D200_WIDE ? { SmallViewMode: 2 } : {}),
      ViewParam: [{ Icon: e.name, Text: '', Font: { Align: 'bottom', Color: 16777215, FontName: 'Roboto', ShowTitle: false, Size: 10, Weight: 80 } }],
    };
  }
  return [{ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest)) }, ...[...files].map(([name, data]) => ({ name, data }))];
}
