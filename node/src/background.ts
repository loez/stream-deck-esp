// Fundo (imagem, GIF ou vídeo) atrás dos botões: por página ou para todas. N4: vai na camada de fundo do aparelho (tela inteira ou só a faixa, animado) e os ícones
// vão com transparência por cima. ESP: composto aqui dentro da imagem de cada botão (1º quadro), sem firmware novo.
import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { createCanvas, loadImage, ImageData } from '@napi-rs/canvas';
import type { Canvas, Image } from '@napi-rs/canvas';
import { UPLOADS } from './env.ts';
import { isGif, gifProblem, gifProblemText, GIF_MAX_BYTES } from './gif-decode.ts';
import { decodeAside } from './gifs.ts';
import type { Background, BgArea, Store, Tile } from './config.ts';

export const BG_FILE = /^bg_\d+_\d+\.(jpg|gif|bgv)$/;
export const BG_MAX_BYTES = 25_000_000;
const VIDEO_MAX_FRAMES = 300, MAX_SIDE = 1280;
export type Rect = { x: number; y: number; w: number; h: number };
export type Size = { w: number; h: number };

/** "Tela" virtual do N4 em que o fundo é esticado (posições das janelas aproximadas pela grade física). */
export const N4_ART: Record<BgArea, Size> = { strip: { w: 800, h: 134 }, full: { w: 800, h: 480 } };
export const N4_STRIP_Y = 346;   // a faixa visível começa aqui na tela de 800x480
/** Onde cada imagem fica sobre o fundo (medido numa foto do aparelho). Em 'strip', relativo à faixa. */
export function n4Rect(s: { kind: 'key' | 'zone'; i: number }, area: BgArea): Rect | null {
  if (s.kind === 'zone') return { x: s.i * 200 + 10, y: (area === 'full' ? N4_STRIP_Y : 0) + 15, w: 176, h: 112 };
  return area === 'full' ? { x: (s.i % 5) * 164 + 16, y: Math.floor(s.i / 5) * 165 + 17, w: 112, h: 112 } : null;
}
/** Um quadro do fundo na tela inteira do N4 (800x480; só a faixa: o resto preto). */
export function n4Screen(img: Canvas | Image, area: BgArea): Canvas {
  const art = N4_ART[area], part = crop(img, art, { x: 0, y: 0, ...art });
  if (area === 'full') return part;
  const cv = createCanvas(800, 480), o = cv.getContext('2d'); o.fillStyle = '#000'; o.fillRect(0, 0, 800, 480); o.drawImage(part, 0, N4_STRIP_Y);
  return cv;
}

/** O fundo que vale para a página (a barra fixa usa o da página mostrada). null = sem fundo. */
export function bgOf(store: Store, pid: number): Background | null {
  let pg = store.getPage(pid); if (pg?.dock) pg = store.getPage(store.cfg.current);
  const b = pg?.bg ?? store.cfg.bg;
  return b && BG_FILE.test(b.file) ? b : null;
}

export type BgSource = { file: string; delays: number[]; frame(i: number): Promise<Canvas | Image> };
const cache = new Map<string, Promise<BgSource | null>>();

/** Largura e altura de um JPEG (marcador SOF), sem decodificar. */
function jpegSize(b: Buffer): { w: number; h: number } | null {
  for (let o = 2; o + 8 < b.length && b[o] === 0xff;) {
    const m = b[o + 1]!;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(o + 5), w: b.readUInt16BE(o + 7) };
    o += m === 0xff ? 1 : 2 + b.readUInt16BE(o + 2);
  }
  return null;
}

export function parseVideo(buf: Buffer): { w: number; h: number; delay: number; frames: Buffer[] } {
  const bad = () => new Error('vídeo de fundo inválido');
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'DKBG') throw bad();
  const w = buf.readUInt16BE(4), h = buf.readUInt16BE(6), n = buf.readUInt16BE(8), delay = buf.readUInt16BE(10);
  if (!w || !h || w > MAX_SIDE || h > MAX_SIDE || n < 1 || n > VIDEO_MAX_FRAMES || delay < 40 || delay > 1000) throw bad();
  const frames: Buffer[] = [];
  let o = 12;
  for (let k = 0; k < n; k++) {
    if (o + 4 > buf.length) throw bad();
    const len = buf.readUInt32BE(o); o += 4;
    if (len < 4 || o + len > buf.length || buf[o] !== 0xff || buf[o + 1] !== 0xd8) throw bad();
    const jpg = buf.subarray(o, o + len), size = jpegSize(jpg);   // o tamanho do cabeçalho do pacote não basta: cada quadro diz o seu
    if (!size || size.w > MAX_SIDE || size.h > MAX_SIDE) throw bad();
    frames.push(jpg); o += len;
  }
  if (o !== buf.length) throw bad();
  return { w, h, delay, frames };
}

/** Os quadros já no tamanho que o N4 usa; `frame(i)` desenha um por vez. */
async function gifSource(file: string, buf: Buffer): Promise<BgSource> {
  const g = await decodeAside(buf, { maxBytes: 128_000_000 }, { minDelay: 80, maxFrames: 120, maxBytes: Infinity });
  return { file, delays: g.frames.map((f) => f.delay), frame: async (i) => { const cv = createCanvas(g.w, g.h); cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(g.frames[i]!.rgba), g.w, g.h), 0, 0); return cv; } };
}
async function load(file: string): Promise<BgSource | null> {
  try {
    const buf = fs.readFileSync(path.join(UPLOADS, file));
    if (file.endsWith('.gif')) {
      try { return await gifSource(file, buf); } catch (e) { console.error('[fundo]', file, e instanceof Error ? e.message : e); }   // salvo antes dos limites: o arquivo fica, mostra o 1º quadro parado
    }
    if (file.endsWith('.bgv')) { const v = parseVideo(buf); return { file, delays: v.frames.map(() => v.delay), frame: (i) => loadImage(v.frames[i]!) }; }
    const img = await loadImage(buf);
    return { file, delays: [0], frame: async () => img };
  } catch (e) { console.error('[fundo]', file, e instanceof Error ? e.message : e); return null; }
}
/** Fonte do fundo, em cache pelo nome (os arquivos nunca são reescritos). */
export function bgSource(file: string): Promise<BgSource | null> {
  let p = cache.get(file);
  if (!p) { p = load(file); cache.set(file, p); while (cache.size > 6) cache.delete(cache.keys().next().value!); }
  return p;
}

/** Quadro que vale `elapsed` ms depois do começo (em laço). */
export function frameAt(src: BgSource, elapsed: number): number {
  const total = src.delays.reduce((a, b) => a + b, 0); if (src.delays.length < 2 || total <= 0) return 0;
  let t = ((elapsed % total) + total) % total;
  for (let i = 0; i < src.delays.length; i++) { t -= src.delays[i]!; if (t < 0) return i; }
  return 0;
}

/** O pedaço `rect` do quadro, esticado para cobrir `art` sem deformar. */
export function crop(img: Canvas | Image, art: Size, rect: Rect): Canvas {
  const cv = createCanvas(rect.w, rect.h), o = cv.getContext('2d'), s = Math.max(art.w / img.width, art.h / img.height), w = img.width * s, h = img.height * s;
  o.fillStyle = '#000'; o.fillRect(0, 0, rect.w, rect.h);
  o.drawImage(img, (art.w - w) / 2 - rect.x, (art.h - h) / 2 - rect.y, w, h);
  return cv;
}

/** Placa ESP (e a prévia dela): o pedaço do 1º quadro atrás do botão (pid, slot), na posição dele na tela. */
export async function espUnder(store: Store, pid: number, slot: number, useSpan = true): Promise<{ key: string; canvas: () => Promise<Canvas | null> } | null> {
  if (store.layout) return null;
  const b = bgOf(store, pid); if (!b) return null;
  const t = store.boardTiles(store.cfg.current, useSpan).find((x) => x.pid === pid && x.slot === slot) ?? store.tiles(pid, useSpan).find((x) => x.slot === slot);
  if (!t) return null;
  const art = { w: store.settings.screen.w, h: store.settings.screen.h }, rect = { x: t.x, y: t.y, w: t.w, h: t.h };
  return { key: `${b.file}@${rect.x},${rect.y},${art.w}x${art.h}`, canvas: async () => { const src = await bgSource(b.file); return src ? crop(await src.frame(0), art, rect) : null; } };
}

/** Fundo próprio de um botão (button.bg; placas ESP e D200; no N4 vale o fundo das configurações): imagem parada (.jpg) que vale mais que o fundo da página.
 *  Os arquivos nunca são reescritos, então cópias de botão/perfil dividem o mesmo. */
export const BTN_BG = /^bg_\d+_\d+\.jpg$/;
const stills = new Map<string, Image>();
/** O fundo do botão recortado para preencher w x h; null = não tem (ou o arquivo sumiu). */
export async function buttonBg(file: string | undefined, w: number, h: number): Promise<Canvas | null> {
  if (!file || !BTN_BG.test(file)) return null;
  let img = stills.get(file);
  if (!img) {
    try { img = await loadImage(fs.readFileSync(path.join(UPLOADS, file))); } catch (e) { console.error('[fundo]', file, e instanceof Error ? e.message : e); return null; }
    stills.set(file, img); while (stills.size > 64) stills.delete(stills.keys().next().value!);   // cabe uma página inteira
  }
  return crop(img, { w, h }, { x: 0, y: 0, w, h });
}
/** Há algum fundo atrás deste botão? (N4: o da página é a camada do aparelho, tratado lá.) */
export const hasBg = (store: Store, pid: number, slot: number): boolean => !!store.getButton(pid, slot)?.bg || (!store.layout && !!bgOf(store, pid));
/** Placa ESP: o que vai atrás dos quadros de cada botão animado (índice do botão na placa -> pixels). */
export async function animUnders(store: Store, tiles: Tile[]): Promise<Map<number, { sig: string; data: Uint8ClampedArray }>> {
  const out = new Map<number, { sig: string; data: Uint8ClampedArray }>();
  for (const t of tiles) {
    const b = store.view(t.pid, t.slot); if (!b || !(/\.gif$/i.test(b.image ?? '') || b.action?.type === 'plugin')) continue;
    const page = b.bg ? null : await espUnder(store, t.pid, t.slot), cv = b.bg ? await buttonBg(b.bg, t.w, t.h) : await page?.canvas();
    if (cv) out.set(t.i, { sig: b.bg ?? page!.key, data: cv.getContext('2d').getImageData(0, 0, t.w, t.h).data });
  }
  return out;
}

/** Imagem parada enviada pelo usuário: confere (formato e lado) e reduz para JPEG de até 1280 px. */
export async function stillJpeg(data: Buffer): Promise<Buffer> {
  let img: Image; try { img = await loadImage(data); } catch { throw new Error('imagem não reconhecida: use JPEG, PNG, GIF ou um vídeo MP4/WebM'); }
  if (!img.width || !img.height || img.width > 8192 || img.height > 8192) throw new Error('imagem de fundo inválida');
  const s = Math.min(1, MAX_SIDE / Math.max(img.width, img.height)), cv = createCanvas(Math.max(1, Math.round(img.width * s)), Math.max(1, Math.round(img.height * s))), o = cv.getContext('2d');
  o.fillStyle = '#000'; o.fillRect(0, 0, cv.width, cv.height); o.drawImage(img, 0, 0, cv.width, cv.height);
  return cv.toBuffer('image/jpeg', 90);
}

/** Confere o envio e grava em uploads/: GIF e vídeo como vieram, imagem reduzida para JPEG. Devolve o nome do arquivo. */
export async function saveBackground(data: Buffer): Promise<string> {
  let out = data, ext = 'jpg', gif: BgSource | null = null;
  if (data.length > BG_MAX_BYTES) throw new Error('arquivo de fundo grande demais (máximo 25 MB)');
  if (isGif(data)) { const bad = gifProblem(data, GIF_MAX_BYTES); if (bad) throw new Error(gifProblemText(bad)); gif = await gifSource('', data); ext = 'gif'; }
  else if (data.toString('latin1', 0, 4) === 'DKBG') { parseVideo(data); ext = 'bgv'; }
  else out = await stillJpeg(data);
  fs.mkdirSync(UPLOADS, { recursive: true });
  const name = `bg_${Date.now()}_${randomInt(1, 1e9)}.${ext}`; fs.writeFileSync(path.join(UPLOADS, name), out);
  if (gif) cache.set(name, Promise.resolve({ ...gif, file: name }));   // já decodificado: não repete
  return name;
}

/** Arquivos de fundo citados por uma configuração (das páginas e dos botões). */
export const bgFiles = (cfg: { bg?: Background; pages: { bg?: Background; buttons: { bg?: string }[] }[] }): string[] =>
  [cfg.bg?.file, ...cfg.pages.flatMap((p) => [p.bg?.file, ...p.buttons.map((b) => b.bg)])].filter((f): f is string => !!f && BG_FILE.test(f));
