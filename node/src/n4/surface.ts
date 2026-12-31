// Imagem de um controle do N4. Diferente do ESP, o N4 não desenha nada sozinho: a faixa do nome, o nível do slider, o ponto de estado,
// o estado do knob (trecho vazio da faixa) e o aviso curto são compostos aqui, sobre o desenho comum dos botões (render.ts).
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import type { Canvas, SKRSContext2D } from '@napi-rs/canvas';
import { renderButton, decodeImageBuffer } from '../render.ts';
import { labelFit, metrics, textWidth, titleOnTop, barFor } from '../fit.ts';
import { levelOf, isAbsolute, cleanApp } from '../slider.ts';
import { stateOf } from '../state.ts';
import { hooks } from '../hooks.ts';
import { tr } from '../i18n.ts';
import { UPLOADS } from '../env.ts';
import { CTL, controlOf } from '../layout.ts';
import { PLATE, textShadow, outlined, plateColor } from '../card.ts';
import { bgOf, bgSource, crop, n4Rect, N4_ART } from '../background.ts';
import type { Store, Button } from '../config.ts';
import type { Raster } from '../resample.ts';
import { noticeOf } from '../notices.ts';

export const BG = '#16161a';
export const ACCENT = 0x19d9c8;
export const ALERT = 0xff3b30;
const FONT = 'MontserratDeck';
export const hex = (n: number): string => '#' + n.toString(16).padStart(6, '0');
export const rgbOf = (color: string | null | undefined): number | null => { const m = /^#?([0-9a-f]{6})$/i.exec(color ?? ''); return m ? parseInt(m[1]!, 16) : null; };

/** O que o runtime sabe e a configuração não guarda: brilho do aparelho e o nível devolvido pelo último giro. */
export type KnobInfo = { brightness?: number; level?: number; text?: string };
export type Toast = { text: string; level?: number; err?: boolean };
/** O runtime liga aqui o aparelho de cada Store, para a prévia da página também mostrar o brilho. */
export const displays = new WeakMap<Store, { get(): { brightness: number } }>();

/** Botão sem nada configurado (trecho da faixa assim = mostra o knob). */
export const isBlank = (b: Button | undefined): boolean => !b || (!b.action && !b.alt && !b.image && !b.label && !b.color);
/** O trecho da faixa / knob `slot` mostra a visão do knob em vez de um botão? */
export const showsKnob = (store: Store, pid: number, slot: number): boolean => {
  const c = controlOf(slot); return c.kind === 'dial' || (c.kind === 'zone' && isBlank(store.getButton(pid, slot)));
};

export function toCanvas(r: Raster): Canvas {
  const cv = createCanvas(r.w, r.h); cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.data), r.w, r.h), 0, 0); return cv;
}

/** Faixa do nome (igual à que a placa ESP desenha e à prévia). `k` = escala. */
export function drawLabel(o: SKRSContext2D, store: Store, pid: number, slot: number, k = 1, over = false): void {
  const tb = store.boxOf(pid, slot), b = store.view(pid, slot); if (!b) return;
  const fit = labelFit(b, (id) => store.getPage(id)?.name, tb), { text, fs: px } = fit; if (!text) return;
  const { w: W, h: H } = tb, bar = fit.bar ?? tb.bar, y0 = titleOnTop(b, (id) => store.getPage(id)?.name) ? 0 : H - bar, [asc, desc] = metrics(px * k), lh = asc + desc, lines = text.split('\n');
  o.save(); o.fillStyle = over ? plateColor(store.cfg.plate ?? 0) : 'rgba(0,0,0,0.549)'; o.fillRect(0, y0 * k, W * k, bar * k); if (over) textShadow(o);
  let y = y0 * k + Math.floor((bar * k - lh * lines.length) / 2);
  o.fillStyle = fit.color ?? '#fff'; o.font = `${px * k}px ${FONT}`; o.textBaseline = 'alphabetic'; o.textAlign = 'left';
  for (const ln of lines) { const x = (W * k - textWidth(ln, px * k)) / 2; if (over) outlined(o, ln, x, y + asc, k); else o.fillText(ln, x, y + asc); y += lh; }
  o.restore();
}

/** Bolinha de estado (para os quadros de GIF, que não passam pelo renderButton). */
export function drawStateDot(o: SKRSContext2D, store: Store, pid: number, slot: number, W: number, H: number, over = false): void {
  const st = stateOf(store.view(pid, slot)?.action); if (!st) return;
  const r = Math.max(4, Math.round(Math.min(W, H) * 0.075)), cx = W - r - 3, b = store.view(pid, slot)!, cy = (titleOnTop(b, (id) => store.getPage(id)?.name) ? barFor(b, store.boxOf(pid, slot)) : 0) + r + 3;
  if (st === 'off') { o.save(); if (over) o.globalCompositeOperation = 'source-atop'; o.fillStyle = 'rgba(0,0,0,0.5)'; o.fillRect(0, 0, W, H); o.restore(); }
  o.beginPath(); o.arc(cx, cy, r, 0, 7); o.fillStyle = st === 'on' ? '#35d07f' : st === 'alert' ? '#ff5c5c' : '#8b8d98'; o.fill();
}

/** Corta o texto com reticências para caber em `max` px na fonte atual. */
function clip(o: SKRSContext2D, text: string, max: number): string {
  if (o.measureText(text).width <= max) return text;
  let t = text; while (t.length > 1 && o.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}

const bar = (o: SKRSContext2D, x: number, y: number, w: number, h: number, level: number, color: string) => {
  o.fillStyle = '#323744'; o.beginPath(); o.roundRect(x, y, w, h, h / 2); o.fill();
  if (level <= 0) return;
  o.fillStyle = color; o.beginPath(); o.roundRect(x, y, Math.max(h, w * Math.min(1000, level) / 1000), h, h / 2); o.fill();
};

/** O mesmo aviso numa imagem `k` vezes maior (ou menor) que a tela de 112 px, deixando `bottom` px livres embaixo. */
export function drawScaledToast(cv: Canvas, t: Toast, k: number, bottom = 0): void {
  const top = createCanvas(Math.round(cv.width / k), Math.round((cv.height - bottom) / k));
  drawToast(top, t); cv.getContext('2d').drawImage(top, 0, 0, cv.width, cv.height - bottom);
}

/** Aviso curto (~1,5 s) sobre a parte de baixo da tela. */
export function drawToast(cv: Canvas, t: Toast, over = false): void {
  const o = cv.getContext('2d'), W = cv.width, H = cv.height, px = 13;
  o.save(); o.font = `bold ${px}px ${FONT}`; o.textAlign = 'center'; o.textBaseline = 'middle';
  const lines: string[] = [];
  for (const word of t.text.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && o.measureText(`${last} ${word}`).width <= W - 8) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word);
  }
  const shown = lines.slice(0, 3); if (lines.length > 3) shown[2] += '…';
  const lh = px + 4, extra = t.level === undefined ? 0 : 14, h = Math.min(H, shown.length * lh + extra + 8), y0 = H - h;
  if (over) { o.clearRect(0, y0, W, h); o.fillStyle = PLATE; o.fillRect(0, y0, W, h); if (t.err) { o.fillStyle = hex(ALERT); o.fillRect(0, y0, W, 3); } textShadow(o); }   // mesma placa; o erro é a linha vermelha
  else { o.fillStyle = t.err ? 'rgba(120,20,20,0.94)' : 'rgba(10,12,16,0.92)'; o.fillRect(0, y0, W, h); }
  o.fillStyle = '#fff';
  shown.forEach((ln, k) => o.fillText(clip(o, ln, W - 8), W / 2, y0 + 4 + lh * k + lh / 2));
  if (t.level !== undefined) bar(o, 10, H - 14, W - 20, 8, t.level, hex(t.err ? ALERT : ACCENT));
  o.restore();
}

/** "Projetor: mudo / volume" que não cabe vira "mudo / volume". */
function shortName(o: SKRSContext2D, name: string, max: number): string {
  return o.measureText(name).width > max && name.includes(': ') ? name.slice(name.indexOf(': ') + 2) : name;
}

function knobName(store: Store, b: Button | undefined): string {
  if (!b) return '';
  if (b.label) return b.label;
  const a = b.action; if (!a) return '';
  // nome da ação, não o texto que o plugin manda: esse já aparece grande embaixo (ex.: o volume saía duas vezes)
  if (a.type === 'plugin') return hooks.pluginName?.(b) ?? tr('Plugin');
  if (a.type === 'slider') return a.mode === 'volume' ? tr('Volume') : a.mode === 'appvolume' ? cleanApp(a.app).replace(/^./, (c) => c.toUpperCase()) : a.mode === 'brightness' ? tr('Brilho') : tr('Linha do tempo');
  if (a.type === 'rotate') return a.mode === 'pages' ? tr('Páginas') : a.mode === 'deckBrightness' ? tr('Brilho') : tr('Girar');
  return '';
}

/** Visão automática do knob i (176x112): nome, valor/barra, página, ícone e texto de plugin, e o que o aperto faz. */
async function knobView(store: Store, pid: number, i: number, W: number, H: number, info: KnobInfo, k: number, under: Canvas | null): Promise<Canvas> {
  const cv = createCanvas(W * k, H * k), o = cv.getContext('2d'); o.scale(k, k);
  if (under) o.drawImage(under, 0, 0, W, H); else { o.fillStyle = BG; o.fillRect(0, 0, W, H); }
  const dial = store.getButton(pid, CTL.dial + i), press = store.getButton(pid, CTL.dialPress + i);
  if (isBlank(dial) && !press?.action && !press?.label) return cv;
  if (under) { o.fillStyle = plateColor(store.cfg.plate ?? 0); o.fillRect(0, 0, W, H); textShadow(o); }   // sombra: o texto continua legível sobre qualquer fundo
  const a = dial?.action, st = stateOf(press?.action) ?? stateOf(a), muted = st === 'alert';
  const color = hex(muted ? ALERT : rgbOf(dial?.color) ?? ACCENT);
  o.textBaseline = 'middle'; o.textAlign = 'center';
  o.fillStyle = '#c7cad4'; o.font = `bold 15px ${FONT}`; o.fillText(clip(o, shortName(o, knobName(store, dial) || knobName(store, press), W - 12), W - 12), W / 2, 16);

  let icon: Canvas | null = null;
  if (dial?.image) { try { icon = toCanvas(await decodeImageBuffer(fs.readFileSync(path.join(UPLOADS, dial.image)))); } catch { /* sem a imagem */ } }
  if (!icon && a?.type === 'plugin') { const r = hooks.pluginIcon?.(dial!); if (r) icon = toCanvas(r); }
  const iconW = icon ? 52 : 0, cx = iconW ? (W + iconW + 8) / 2 : W / 2, tw = W - iconW - 20;
  if (icon) { const s = Math.min(iconW / icon.width, iconW / icon.height), w = icon.width * s, h = icon.height * s; o.drawImage(icon, 8 + (iconW - w) / 2, 30 + (iconW - h) / 2, w, h); }

  const big = (text: string, px = 30, y = 52) => { o.fillStyle = muted ? hex(ALERT) : '#f4f4f6'; o.font = `bold ${px}px ${FONT}`; o.fillText(clip(o, text, tw), cx, y); };
  const gauge = (level: number) => bar(o, 14, 76, W - 28, 9, level, color);

  if (a?.type === 'slider' && isAbsolute(a)) {
    const level = info.level ?? levelOf(`${pid}:${CTL.dial + i}`);
    big(muted ? tr('mudo') : `${Math.round(level / 10)}%`); gauge(level);
  } else if (a?.type === 'rotate' && a.mode === 'deckBrightness') {
    if (info.brightness !== undefined) { big(`${info.brightness}%`); gauge(info.brightness * 10); } else big('‹  ›');
  } else if (a?.type === 'rotate' && a.mode === 'pages') {
    const top = store.topPages(), here = store.topOf(store.cfg.current), n = top.findIndex((p) => p.id === here);
    big(top[n]?.name ?? '', 20);
    const step = Math.min(14, (W - 28) / Math.max(1, top.length)), x0 = W / 2 - (step * (top.length - 1)) / 2;
    top.forEach((_, j) => { o.fillStyle = j === n ? color : '#4b5162'; o.beginPath(); o.arc(x0 + step * j, 80, j === n ? 4 : 3, 0, 7); o.fill(); });
  } else if (a?.type === 'plugin') {
    const lines = (info.text || hooks.pluginText?.(dial!) || '').split('\n').filter(Boolean).slice(0, 2);
    if (lines.length === 1) big(lines[0]!, 22); else lines.forEach((ln, j) => big(ln, 17, 44 + j * 22));
    if (info.level !== undefined) gauge(info.level);
  } else if (a) {
    big(info.text || '‹  ›', info.text ? 20 : 30);
    if (info.level !== undefined) gauge(info.level);
  }
  const pressName = press?.label || (press?.action ? labelFit(press, (id) => store.getPage(id)?.name, store.boxOf(pid, CTL.dialPress + i)).text.replace(/\n/g, ' ') : '');
  if (pressName) { o.fillStyle = '#7d8294'; o.font = `12px ${FONT}`; o.fillText(clip(o, `● ${pressName}`, W - 12), W / 2, 100); }
  o.fillStyle = color; o.fillRect(0, H - 3, W, 3);
  return cv;
}

/** Botão comum (tecla, trecho configurado, aperto, deslizar) no tamanho da tela dele, com a faixa do nome. */
async function face(store: Store, pid: number, slot: number, k: number, under: Canvas | null): Promise<Canvas> {
  const { w: W, h: H } = store.boxOf(pid, slot), cv = createCanvas(W * k, H * k), o = cv.getContext('2d');
  if (under) o.drawImage(under, 0, 0, W * k, H * k); else { o.fillStyle = BG; o.fillRect(0, 0, W * k, H * k); }
  const inner = under && createCanvas(W, H); inner?.getContext('2d').clearRect(0, 0, W, H);   // o fundo já está desenhado: o botão vem como camada
  const img = await renderButton(store, pid, slot, true, true, inner);
  if (!under && (img.width !== W || img.height !== H)) {   // desenho menor que a tela: centraliza, continuando a cor do canto
    const p = img.getContext('2d').getImageData(0, 0, 1, 1).data; o.fillStyle = `rgb(${p[0]},${p[1]},${p[2]})`; o.fillRect(0, 0, W * k, H * k);
  }
  o.drawImage(img, ((W - img.width) / 2) * k, ((H - img.height) / 2) * k, img.width * k, img.height * k);
  drawLabel(o, store, pid, slot, k, !!under);
  return cv;
}

function compose(store: Store, pid: number, slot: number, info: KnobInfo, k: number, under: Canvas | null): Promise<Canvas> {
  if (!showsKnob(store, pid, slot)) return face(store, pid, slot, k, under);
  const d = displays.get(store); if (d) info = { brightness: d.get().brightness, ...info };
  const { w, h } = store.boxOf(pid, slot); return knobView(store, pid, controlOf(slot).i, w, h, info, k, under);
}

/** O que a tela mostra para o botão (pid, slot), no tamanho store.boxOf(pid, slot). */
export function renderSurface(store: Store, pid: number, slot: number, info: KnobInfo = {}, under: Canvas | null = null): Promise<Canvas> { return compose(store, pid, slot, info, 1, under); }
/** PNG (2x) para a página de configuração (GET /api/preview?dev=n4). Slot de knob: a visão automática do trecho da faixa. */
export async function renderSurfacePreview(store: Store, pid: number, slot: number): Promise<Buffer> {
  // prévia: o fundo na posição que o controle ocupa no aparelho
  const c = controlOf(slot), b = bgOf(store, pid), at = c.kind === 'zone' || c.kind === 'dial' ? { kind: 'zone' as const, i: c.i } : c.kind === 'key' ? { kind: 'key' as const, i: Math.floor(slot / 8) * 5 + (slot % 8) } : null;
  const rect = b && at ? n4Rect(at, b.area ?? 'full') : null, src = rect ? await bgSource(b!.file) : null;
  const cv = await compose(store, pid, slot, {}, 2, src ? crop(await src.frame(0), N4_ART[b!.area ?? 'full'], rect!) : null), notice = noticeOf(pid, slot);
  if (notice) drawScaledToast(cv, notice, 2);
  return cv.toBuffer('image/png');
}
