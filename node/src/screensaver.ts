// O que cada aparelho mostra com a tela do computador bloqueada: apagar (padrão dos aparelhos USB), manter (padrão das placas ESP, o comportamento de sempre)
// ou screensaver (porta-retrato): as imagens do usuário em rodízio, relógio/data e o aviso "Bloqueado". Sem imagem, um desenho próprio (fundo, cadeado e relógio).
// A cena é montada aqui inteira e recortada para cada tela; nada dela vem das páginas, então não aparece nome, rótulo, notificação nem uso do computador.
// O repouso do computador tem ajustes próprios (`sleep*`), independentes dos do bloqueio: apagar (padrão) e, só nas placas ESP, manter a tela ou um screensaver
// de imagem parada (sem o computador ninguém redesenha: sem rodízio, relógio ou data). N4 e D200 não seguram imagem sem o computador: sempre apagam.
// Ajustes e imagens ficam em DATA/screensaver (por aparelho; na placa ESP, por tamanho de tela).
import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { Canvas, Image, SKRSContext2D } from '@napi-rs/canvas';
import { DATA } from './env.ts';
import { readJson, writeAtomic } from './safe-file.ts';
import { stillJpeg, BG_MAX_BYTES, n4Rect } from './background.ts';
import { isGif, gifProblem, gifProblemText, GIF_MAX_BYTES } from './gif-decode.ts';
import { clockParts } from './widgets.ts';
import { textWidth } from './fit.ts';
import { tr, getLang } from './i18n.ts';
import './render.ts';   // registra a fonte MontserratDeck

export type SaverMode = 'keep' | 'off' | 'screensaver';
/** interval: segundos por imagem; brightness: % enquanto bloqueado; offMin: apaga depois de N minutos bloqueado (0 = nunca). */
export type SaverPrefs = { mode: SaverMode; sleep: SaverMode; sleepChosen: boolean; sleepImage: string; sleepBrightness: number; images: string[]; interval: number; clock: boolean; date: boolean; brightness: number; offMin: number };
export const SAVER_MAX_IMAGES = 12;
export const SAVER_FILE = /^ss_\d+_\d+\.jpg$/;
const KEY = /^(n4|d200|esp:\d{3,4}x\d{3,4})$/;
const RANGE = { interval: [15, 3600], brightness: [10, 100], sleepBrightness: [10, 100], offMin: [0, 720] } as const;

const dir = path.join(DATA, 'screensaver'), imgDir = path.join(dir, 'img'), prefsFile = path.join(dir, 'prefs.json');
/** A placa ESP tem o modo "manter" (o que ela sempre fez); os aparelhos USB já apagavam. */
export const modesFor = (key: string): SaverMode[] => (key.startsWith('esp') ? ['keep', 'off', 'screensaver'] : ['off', 'screensaver']);
/** O que dá para fazer no repouso. N4 e D200 sem o keepalive do computador voltam à tela deles (ou apagam): só apagar. */
export const sleepsFor = (key: string): SaverMode[] => (key.startsWith('esp') ? ['off', 'keep', 'screensaver'] : ['off']);
export const defaultsFor = (key: string): SaverPrefs => ({ mode: modesFor(key)[0]!, sleep: 'off', sleepChosen: false, sleepImage: '', sleepBrightness: 40, images: [], interval: 60, clock: true, date: true, brightness: 40, offMin: 0 });

let all: Record<string, unknown> | null = null, revision = 0;
const load = (): Record<string, unknown> => {
  if (all) return all;
  const r = readJson(prefsFile);
  return (all = r.state === 'ok' && r.value && typeof r.value === 'object' ? r.value as Record<string, unknown> : {});
};

/** Só o que é válido entra; o resto fica como estava em `base`. */
function clean(key: string, v: any, base: SaverPrefs): SaverPrefs {
  const out = { ...base };
  if (modesFor(key).includes(v?.mode)) out.mode = v.mode;
  if (sleepsFor(key).includes(v?.sleep)) { out.sleep = v.sleep; out.sleepChosen = true; }
  if (typeof v?.sleepChosen === 'boolean') out.sleepChosen = v.sleepChosen;   // false: ninguém escolheu o repouso (placa com modo autônomo continua como antes)
  if (Array.isArray(v?.images)) out.images = [...new Set<string>(v.images.filter((f: unknown) => typeof f === 'string' && SAVER_FILE.test(f) && fs.existsSync(path.join(imgDir, f))))].slice(0, SAVER_MAX_IMAGES);
  if (v?.sleepImage === '' || (typeof v?.sleepImage === 'string' && SAVER_FILE.test(v.sleepImage) && fs.existsSync(path.join(imgDir, v.sleepImage)))) out.sleepImage = v.sleepImage;
  for (const k of ['interval', 'brightness', 'sleepBrightness', 'offMin'] as const) if (Number.isInteger(v?.[k]) && v[k] >= RANGE[k][0] && v[k] <= RANGE[k][1]) out[k] = v[k];
  for (const k of ['clock', 'date'] as const) if (typeof v?.[k] === 'boolean') out[k] = v[k];
  return out;
}

export const getSaver = (key: string): SaverPrefs => clean(key, load()[key], defaultsFor(key));
export const hasSaver = (key: string): boolean => Object.hasOwn(load(), key);
function store(key: string, p: SaverPrefs): SaverPrefs {
  all = { ...load(), [key]: p }; revision++;
  fs.mkdirSync(dir, { recursive: true }); writeAtomic(prefsFile, JSON.stringify(all));
  return p;
}
/** Muda os ajustes; devolve null se algum campo pedido é inválido (nada muda). `images` serve para reordenar ou tirar. */
export function setSaver(key: string, patch: unknown): SaverPrefs | null {
  if (!KEY.test(key) || !patch || typeof patch !== 'object') return null;
  const p = patch as Record<string, unknown>, before = getSaver(key), next = clean(key, p, before);
  for (const [k, v] of Object.entries(p)) if (!(k in next) || (k === 'images' ? !Array.isArray(v) || v.length !== next.images.length || v.some((f, i) => f !== next.images[i] || !before.images.includes(f as string)) : (next as any)[k] !== v)) return null;
  if (next.sleepImage && next.sleepImage !== before.sleepImage) return null;   // só a que foi enviada para o repouso (ou nenhuma)
  store(key, next); drop(filesOf(before));
  return next;
}
const filesOf = (p: SaverPrefs): string[] => [...p.images, ...(p.sleepImage ? [p.sleepImage] : [])];
/** Apaga os arquivos citados que nenhum aparelho usa mais. */
function drop(files: string[]): void {
  const used = new Set(Object.keys(load()).flatMap((k) => filesOf(getSaver(k))));
  for (const f of files) if (!used.has(f)) { fs.rmSync(path.join(imgDir, f), { force: true }); decoded.delete(f); }
}
function writeImage(jpg: Buffer): string {
  fs.mkdirSync(imgDir, { recursive: true });
  const name = `ss_${Date.now()}_${randomInt(1, 1e9)}.jpg`; fs.writeFileSync(path.join(imgDir, name), jpg);
  return name;
}
/** Mesmas regras do fundo: até 25 MB, lado até 8192; GIF vira o 1º quadro. Lança Error com a razão. */
export async function addSaverImage(key: string, data: Buffer, forSleep = false): Promise<string> {
  if (!KEY.test(key) || (forSleep && !sleepsFor(key).includes('screensaver'))) throw new Error('pedido inválido');
  if (data.length > BG_MAX_BYTES) throw new Error('arquivo de fundo grande demais (máximo 25 MB)');
  if (isGif(data)) { const bad = gifProblem(data, GIF_MAX_BYTES); if (bad) throw new Error(gifProblemText(bad)); }
  const jpg = await stillJpeg(data), p = getSaver(key);
  if (forSleep) { const name = writeImage(jpg); store(key, { ...p, sleepImage: name }); drop(filesOf(p)); return name; }   // uma só: a nova substitui
  if (p.images.length >= SAVER_MAX_IMAGES) throw new Error(`máximo de ${SAVER_MAX_IMAGES} imagens`);
  const name = writeImage(jpg); store(key, { ...p, images: [...p.images, name] });
  return name;
}
export const saverImagePath = (name: string): string | null => (SAVER_FILE.test(name) && fs.existsSync(path.join(imgDir, name)) ? path.join(imgDir, name) : null);

/** Para o backup: null se o usuário nunca mexeu nos ajustes deste aparelho. */
export function exportSaver(key: string): { prefs: SaverPrefs; files: Record<string, string> } | null {
  if (!hasSaver(key)) return null;
  const prefs = getSaver(key), files: Record<string, string> = {};
  for (const f of filesOf(prefs)) { try { files[f] = fs.readFileSync(path.join(imgDir, f)).toString('base64'); } catch { /* sumiu: fica sem ela */ } }
  return { prefs, files };
}
/** Restaura o que veio num backup (as imagens passam pelas mesmas conferências de um envio). false = o backup não traz screensaver válido. */
export async function importSaver(key: string, data: unknown): Promise<boolean> {
  const d = data as { prefs?: any; files?: Record<string, unknown> } | null;
  if (!KEY.test(key) || !d?.prefs || typeof d.prefs !== 'object') return false;
  const images: string[] = [];
  const restore = async (f: unknown): Promise<string> => {
    const b64 = typeof f === 'string' && SAVER_FILE.test(f) ? d.files?.[f] : undefined; if (typeof b64 !== 'string') return '';
    try { return writeImage(await stillJpeg(Buffer.from(b64, 'base64'))); } catch { return ''; }   // imagem inválida: não entra
  };
  for (const f of Array.isArray(d.prefs.images) ? d.prefs.images.slice(0, SAVER_MAX_IMAGES) : []) { const name = await restore(f); if (name) images.push(name); }
  const sleepImage = sleepsFor(key).includes('screensaver') ? await restore(d.prefs.sleepImage) : '';
  const before = getSaver(key), mode = modesFor(key).includes(d.prefs.mode) ? d.prefs.mode : d.prefs.mode === 'keep' ? 'off' : before.mode;
  store(key, { ...clean(key, { ...d.prefs, images: undefined, sleepImage: undefined, mode }, defaultsFor(key)), images, sleepImage });
  drop(filesOf(before));
  return true;
}

// ---------- o momento ----------
export type SaverFrame = { image: number; minute: number; step: number; expired: boolean; key: string; at: number };
/** O que muda com o tempo: a imagem da vez, o minuto (relógio e leve deslocamento) e se já passou o "apagar depois de". */
export function saverFrame(p: SaverPrefs, since: number, now: number): SaverFrame {
  const image = p.images.length ? Math.floor(Math.max(0, now - since) / (p.interval * 1000)) % p.images.length : -1;
  const minute = Math.floor(now / 60_000), expired = p.offMin > 0 && now - since >= p.offMin * 60_000;
  return { image, minute, step: Math.floor(minute / 10), expired, key: `${revision}:${image}:${minute}:${getLang()}`, at: now };
}

// ---------- desenho ----------
export type SaverKind = 'esp' | 'n4' | 'd200';
export type Rect = { x: number; y: number; w: number; h: number };
/** Tela virtual de cada aparelho: as teclas são janelas nela, com os vãos, para a imagem continuar de uma para a outra. */
export const N4_VIEW = { w: 800, h: 480 }, D200_VIEW = { w: 1244, h: 720 };
const D200_PITCH = 262;
export const d200Rect = (i: number): Rect => (i === 13 ? { x: 3 * D200_PITCH, y: 2 * D200_PITCH, w: 458, h: 196 } : { x: (i % 5) * D200_PITCH, y: Math.floor(i / 5) * D200_PITCH, w: 196, h: 196 });
export const n4SaverRect = (s: { kind: 'key' | 'zone'; i: number }): Rect => n4Rect(s, 'full')!;

const FONT = 'MontserratDeck', ACCENT = '#19d9c8';
/** Deslocamento lento contra marca na tela: 9 posições, uma por passo. */
const DRIFT: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const drift = (n: number, k: number): [number, number] => { const [x, y] = DRIFT[((n % 9) + 9) % 9]!; return [Math.round(x * k), Math.round(y * k)]; };

const decoded = new Map<string, Image>();
async function picture(name: string): Promise<Image | null> {
  let img = decoded.get(name); if (img) return img;
  try { img = await loadImage(fs.readFileSync(path.join(imgDir, name))); } catch { return null; }
  decoded.set(name, img); while (decoded.size > SAVER_MAX_IMAGES) decoded.delete(decoded.keys().next().value!);
  return img;
}

/** Fundo próprio, para quando não há imagem: noite azul-petróleo com dois clarões que andam devagar. */
function defaultArt(o: SKRSContext2D, W: number, H: number, step: number): void {
  const g = o.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0b1020'); g.addColorStop(0.55, '#0d1b2a'); g.addColorStop(1, '#08252a');
  o.fillStyle = g; o.fillRect(0, 0, W, H);
  const [dx, dy] = drift(step, W * 0.03);
  for (const [cx, cy, r, color] of [[0.8, 0.15, 0.6, '25,217,200'], [0.12, 0.9, 0.55, '120,96,255']] as const) {
    const x = W * cx + dx, y = H * cy + dy, rg = o.createRadialGradient(x, y, 0, x, y, W * r);
    rg.addColorStop(0, `rgba(${color},0.20)`); rg.addColorStop(1, `rgba(${color},0)`); o.fillStyle = rg; o.fillRect(0, 0, W, H);
  }
}
/** Cadeado desenhado em traços; `s` = altura total, (x, y) = centro. */
function padlock(o: SKRSContext2D, x: number, y: number, s: number, color: string): void {
  const bw = s * 0.78, bh = s * 0.56, top = y - s / 2;
  o.save();
  o.strokeStyle = color; o.lineWidth = Math.max(1.5, s * 0.11); o.lineCap = 'round';
  o.beginPath(); o.arc(x, top + s * 0.3, s * 0.23, Math.PI, 0); o.lineTo(x + s * 0.23, top + s * 0.46); o.moveTo(x - s * 0.23, top + s * 0.3); o.lineTo(x - s * 0.23, top + s * 0.46); o.stroke();
  o.fillStyle = color; o.beginPath(); o.roundRect(x - bw / 2, top + s - bh, bw, bh, s * 0.12); o.fill();
  o.fillStyle = 'rgba(8,16,24,0.85)'; o.beginPath(); o.arc(x, top + s - bh * 0.56, s * 0.07, 0, 7); o.fill(); o.fillRect(x - s * 0.028, top + s - bh * 0.56, s * 0.056, bh * 0.28);
  o.restore();
}
/** Tamanho da fonte (até `px`) em que o texto cabe em `max`. */
const fitPx = (text: string, px: number, max: number): number => Math.max(8, Math.min(px, Math.floor((max * px) / Math.max(1, textWidth(text, px)))));
function write(o: SKRSContext2D, text: string, x: number, y: number, px: number, color: string, align: 'left' | 'center' = 'center'): void {
  o.save(); o.font = `${px}px ${FONT}`; o.fillStyle = color; o.textAlign = align; o.textBaseline = 'middle';
  o.shadowColor = 'rgba(0,0,0,0.75)'; o.shadowBlur = Math.max(2, px * 0.12); o.shadowOffsetY = 1;
  o.fillText(text, x, y); o.restore();
}
/** Etiqueta "cadeado + Bloqueado" centrada em (cx, cy), com altura h. */
function badge(o: SKRSContext2D, cx: number, cy: number, h: number, max: number): void {
  const label = tr('Bloqueado'), px = fitPx(label, Math.round(h * 0.5), max - h * 1.6), tw = textWidth(label, px), w = tw + h * 1.45;
  o.fillStyle = 'rgba(6,10,16,0.62)'; o.beginPath(); o.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2); o.fill();
  padlock(o, cx - w / 2 + h * 0.62, cy, h * 0.58, ACCENT);
  write(o, label, cx - w / 2 + h * 1.1, cy + 1, px, '#f4f4f6', 'left');
}
/** Relógio e/ou data centrados em (cx, cy) numa caixa de `max` de largura; `big` = tamanho da hora. */
function clockBlock(o: SKRSContext2D, p: { time: string; date: string }, cx: number, cy: number, big: number, max: number): void {
  const t = p.time ? fitPx(p.time, big, max) : 0, small = Math.max(10, Math.round(big * 0.3)), d = p.date ? fitPx(p.date, small, max) : 0;
  const total = t + d + (t && d ? d * 0.35 : 0); let y = cy - total / 2;
  if (t) { write(o, p.time, cx, y + t / 2, t, '#ffffff'); y += t + d * 0.35; }
  if (d) write(o, p.date, cx, y + d / 2, d, '#d5dae6');
}
const shade = (o: SKRSContext2D, r: Rect, radius = 0) => { o.fillStyle = 'rgba(6,10,16,0.58)'; o.beginPath(); o.roundRect(r.x, r.y, r.w, r.h, radius); o.fill(); };

export type ComposeOpts = {
  noClock?: boolean;   // o computador está indo dormir: a hora ficaria parada na tela
  dark?: boolean;      // modo "apagar" na placa ESP: só o aviso sobre preto (é o que aparece se alguém tocar e a tela acordar)
  sleep?: boolean;     // cena do repouso (só ESP): imagem parada, sem relógio nem "Bloqueado"; com `dark`, preto
};
/** A cena inteira do aparelho (ESP: a tela; N4 e D200: a tela virtual que as teclas recortam). */
export async function composeSaver(kind: SaverKind, W: number, H: number, prefs: SaverPrefs, f: SaverFrame, opts: ComposeOpts = {}): Promise<Canvas> {
  const cv = createCanvas(W, H), o = cv.getContext('2d');
  if (opts.dark) { o.fillStyle = '#000'; o.fillRect(0, 0, W, H); if (!opts.sleep) badge(o, W / 2, H / 2, Math.round(H * 0.14), W * 0.8); return cv; }
  const name = opts.sleep ? prefs.sleepImage : f.image >= 0 ? prefs.images[f.image]! : '';
  const img = name ? await picture(name) : null;
  if (img) {   // cobre a tela, um pouco ampliada: a folga deixa a imagem andar
    const s = Math.max(W / img.width, H / img.height) * 1.04, w = img.width * s, h = img.height * s, [dx, dy] = drift(f.step, Math.min(W, H) * 0.012);
    o.drawImage(img, (W - w) / 2 + dx, (H - h) / 2 + dy, w, h);
  } else defaultArt(o, W, H, opts.sleep ? 0 : f.step);
  if (opts.sleep) {
    if (img) { const s = Math.max(W / img.width, H / img.height); o.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s); }   // parada e centrada
    else write(o, tr('Em repouso'), W / 2, H / 2, fitPx(tr('Em repouso'), Math.round(H * 0.11), W * 0.8), '#d5dae6');
    return cv;
  }

  const c = clockParts(new Date(f.at));
  const text = { time: prefs.clock && !opts.noClock ? c.hm : '', date: prefs.date && !opts.noClock ? c.date : '' };
  if (kind === 'd200') {
    const r = d200Rect(13), [dx, dy] = drift(f.minute, 5), has = !!(text.time || text.date);
    shade(o, r);
    if (has) clockBlock(o, text, r.x + r.w / 2 + dx, r.y + 68 + dy, 88, r.w - 40);
    badge(o, r.x + r.w / 2 + dx, r.y + (has ? 163 : 98) + dy, has ? 40 : 60, r.w - 24);
    if (!img) { const k = d200Rect(7); padlock(o, k.x + k.w / 2 + dx, k.y + k.h / 2 + dy, 110, ACCENT); }
  } else if (kind === 'n4') {
    const a = n4SaverRect({ kind: 'zone', i: 0 }), b = n4SaverRect({ kind: 'zone', i: 3 }), [dx, dy] = drift(f.minute, 3);
    if (text.time || text.date) { shade(o, a); clockBlock(o, text, a.x + a.w / 2 + dx, a.y + a.h / 2 + dy, 50, a.w - 16); }
    shade(o, b); padlock(o, b.x + b.w / 2 + dx, b.y + 42 + dy, 46, ACCENT); write(o, tr('Bloqueado'), b.x + b.w / 2 + dx, b.y + 88 + dy, fitPx(tr('Bloqueado'), 22, b.w - 16), '#f4f4f6');
    if (!img) { const k = n4SaverRect({ kind: 'key', i: 2 }); padlock(o, k.x + k.w / 2 + dx, k.y + k.h / 2 + dy, 70, ACCENT); }
  } else {
    const u = H / 240, [dx, dy] = drift(f.minute, 4 * u);
    if (img) {
      if (text.time || text.date) {
        const g = o.createLinearGradient(0, H * 0.5, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.66)'); o.fillStyle = g; o.fillRect(0, H * 0.5, W, H * 0.5);
        const x = 16 * u + dx; let y = H - 16 * u + dy;
        if (text.date) { const px = fitPx(text.date, Math.round(17 * u), W * 0.8); write(o, text.date, x + 2 * u, y - px / 2, px, '#e4e8f2', 'left'); y -= px + 5 * u; }
        if (text.time) { const px = fitPx(text.time, Math.round(54 * u), W * 0.8); write(o, text.time, x, y - px / 2, px, '#ffffff', 'left'); }
      }
      const h = Math.round(24 * u), label = tr('Bloqueado'), bw = textWidth(label, Math.round(h * 0.5)) + h * 1.45;
      badge(o, W - bw / 2 - 12 * u + dx, 12 * u + h / 2 + dy, h, W * 0.7);
    } else if (text.time || text.date) {
      padlock(o, W / 2 + dx, H * 0.2 + dy, 44 * u, ACCENT);
      clockBlock(o, text, W / 2 + dx, H * 0.52 + dy, Math.round(74 * u), W * 0.86);
      badge(o, W / 2 + dx, H * 0.84 + dy, Math.round(28 * u), W * 0.8);
    } else {
      padlock(o, W / 2 + dx, H * 0.4 + dy, 90 * u, ACCENT);
      badge(o, W / 2 + dx, H * 0.75 + dy, Math.round(32 * u), W * 0.8);
    }
  }
  return cv;
}

export function cut(src: Canvas, r: Rect): Canvas {
  const cv = createCanvas(r.w, r.h); cv.getContext('2d').drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h); return cv;
}

/** Prévia da página: o que se vê no aparelho (N4 e D200 só pelas janelas das teclas). */
export async function saverPreview(kind: SaverKind, W: number, H: number, prefs: SaverPrefs, image: number, forSleep = false, now = Date.now()): Promise<Buffer> {
  const f = { ...saverFrame(prefs, now, now), image: prefs.images.length ? Math.max(0, Math.min(prefs.images.length - 1, image | 0)) : -1 };
  const view = kind === 'n4' ? N4_VIEW : kind === 'd200' ? D200_VIEW : { w: W, h: H };
  const scene = await composeSaver(kind, view.w, view.h, prefs, f, { sleep: forSleep && kind === 'esp' });
  if (kind === 'esp') return scene.toBuffer('image/png');
  const rects = kind === 'd200' ? Array.from({ length: 14 }, (_, i) => d200Rect(i)) : [...Array.from({ length: 10 }, (_, i) => n4SaverRect({ kind: 'key', i })), ...Array.from({ length: 4 }, (_, i) => n4SaverRect({ kind: 'zone', i }))];
  const m = 24, cv = createCanvas(view.w + 2 * m, view.h + 2 * m), o = cv.getContext('2d');
  o.fillStyle = '#05060a'; o.fillRect(0, 0, cv.width, cv.height);
  for (const r of rects) { o.save(); o.beginPath(); o.roundRect(r.x + m, r.y + m, r.w, r.h, kind === 'd200' ? 22 : 12); o.clip(); o.drawImage(cut(scene, r), r.x + m, r.y + m); o.restore(); }
  return cv.toBuffer('image/png');
}
