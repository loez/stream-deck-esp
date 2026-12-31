// Imagem do botão (73x84): imagem própria (recortada) ou símbolo/ícone de app sobre um degradê. O nome é desenhado pela placa (faixa de 32 px no rodapé).
// Título em cima (button.labelPos): o firmware só sabe desenhar a faixa embaixo, então o servidor a desenha na própria imagem e manda o nome vazio (boardLabel).
// Equivalente ao render() do servidor Python, com o canvas do Skia no lugar do Pillow. Texto: paridade exata; imagens: paridade perceptual (ver test/parity.ts).
import { fillCard, imageOverBg, overBg, outlined, plateColor, textShadow } from './card.ts';
import { lastResources, resVer, formatRate, formatDiskSize } from './resources.ts';
import { tr } from './i18n.ts';
import { notifCanvas } from './notify.ts';
import { isAbsolute, levelOf, sliderAxis, sliderColor } from './slider.ts';
import { widgetCanvas } from './widgets.ts';
import { isTimer, timerCanvas, timerKey } from './timers.ts';
import { cycleTag, faceOf } from './cycle.ts';
import { renderIcon } from './icones.ts';
import { stateOf, stateTag } from './state.ts';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { createCanvas, loadImage, GlobalFonts, ImageData } from '@napi-rs/canvas';
import { PNG } from 'pngjs';
import type { Canvas, Image, SKRSContext2D } from '@napi-rs/canvas';
import type { Store, Action } from './config.ts';
import type { Geom } from './settings.ts';
import { UPLOADS, DEFAULT_NAMES } from './env.ts';
import { appPath, appPathByBundle, appIconFile } from './apps.ts';
import { FONT_PATH, labelFit, displayLabel, titleOnTop, textWidth, metrics, barFor, titleStyled } from './fit.ts';
import { commandText } from './command-output.ts';
import type { Fit, FitBox } from './fit.ts';
import { hooks } from './hooks.ts';
import { hexRgb } from './util.ts';
import { pilResize, pilFit, fitInside } from './resample.ts';
import type { Raster } from './resample.ts';
import { espUnder, buttonBg, hasBg } from './background.ts';
import { noticeOf } from './notices.ts';
import { drawScaledToast } from './n4/surface.ts';

GlobalFonts.registerFromPath(FONT_PATH, 'MontserratDeck');
type Src = Canvas | Image;
type RGB = [number, number, number];

// ---------- conversões entre canvas e pixels crus ----------
const toRaster = (cv: Canvas): Raster => ({ w: cv.width, h: cv.height, data: new Uint8ClampedArray(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data) });
function toCanvas(r: Raster): Canvas { const cv = createCanvas(r.w, r.h); cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.data), r.w, r.h), 0, 0); return cv; }

// ---------- cor dominante do ícone (colorsys do Python) ----------
function rgbToHsv(r: number, g: number, b: number): RGB {
  const maxc = Math.max(r, g, b), minc = Math.min(r, g, b), v = maxc;
  if (minc === maxc) return [0, 0, v];
  const s = (maxc - minc) / maxc, rc = (maxc - r) / (maxc - minc), gc = (maxc - g) / (maxc - minc), bc = (maxc - b) / (maxc - minc);
  let h = r === maxc ? bc - gc : g === maxc ? 2 + rc - bc : 4 + gc - rc;
  h = (((h / 6) % 1) + 1) % 1;
  return [h, s, v];
}
function hsvToRgb(h: number, s: number, v: number): RGB {
  if (s === 0) return [v, v, v];
  let i = Math.trunc(h * 6); const f = h * 6 - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  i %= 6;
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i] as RGB;
}
function dominant(icon: Raster): RGB {
  const d = pilResize(icon, 24, 24, 'bicubic', true).data;   // icon.resize((24, 24)) do Pillow (bicúbico)
  const hsv: RGB[] = [];
  for (let k = 0; k < d.length; k += 4) if (d[k + 3]! > 200) hsv.push(rgbToHsv(d[k]! / 255, d[k + 1]! / 255, d[k + 2]! / 255));
  if (!hsv.length) return [60, 64, 80];
  const hs = hsv.sort((a, b) => -a[1] * a[2] - -b[1] * b[2]).slice(0, Math.max(1, Math.floor(hsv.length / 4)));   // sort estável como o sorted() do Python
  const h = ((Math.atan2(hs.reduce((a, t) => a + Math.sin(2 * Math.PI * t[0]), 0), hs.reduce((a, t) => a + Math.cos(2 * Math.PI * t[0]), 0)) / (2 * Math.PI)) % 1 + 1) % 1;
  const s = Math.min(1, Math.max(0.35, hs.reduce((a, t) => a + t[1], 0) / hs.length)), v = Math.max(0.55, hs.reduce((a, t) => a + t[2], 0) / hs.length);
  return hsvToRgb(h, s, v).map((c) => Math.trunc(c * 255)) as RGB;
}

// ---------- símbolos (RGBA branco 176x176) ----------
const PAGE_COLORS: Record<string, RGB> = { up: [112, 104, 160], next: [62, 99, 176], prev: [62, 99, 176], home: [52, 140, 104], back: [112, 104, 160], goto: [196, 128, 40] };
const NEW_COLORS: Record<string, RGB> = { folder: [38, 132, 148], quitapp: [196, 64, 72], url: [45, 120, 190], text: [150, 90, 170], hotkey: [88, 98, 112], media: [200, 64, 96], multi: [224, 150, 40], webhook: [112, 84, 200], homeassistant: [24, 150, 205], mqtt: [96, 70, 150], command: [52, 72, 88], open: [122, 128, 58] };
const KEYCAP: Record<string, string> = { return: 'Ret', enter: 'Ret', space: 'Spc', delete: 'Del', backspace: 'Del', forwarddelete: 'Fwd', escape: 'Esc', left: '<', right: '>', up: '^', down: 'v', pageup: 'PgU', pagedown: 'PgD' };

type Pt = [number, number];
const poly = (c: SKRSContext2D, pts: Pt[]) => { c.beginPath(); pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill(); };
const line = (c: SKRSContext2D, pts: Pt[], width: number, round = false) => { c.lineWidth = width; c.lineJoin = round ? 'round' : 'miter'; c.lineCap = 'butt'; c.beginPath(); pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); };
const rect = (c: SKRSContext2D, x0: number, y0: number, x1: number, y1: number) => c.fillRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1);   // Pillow: coordenadas finais inclusivas
const rrect = (c: SKRSContext2D, x0: number, y0: number, x1: number, y1: number, r: number, stroke = 0) => {
  c.beginPath();
  if (stroke) { const h = stroke / 2; c.roundRect(x0 + h, y0 + h, x1 - x0 + 1 - stroke, y1 - y0 + 1 - stroke, Math.max(0, r - h)); c.lineWidth = stroke; c.stroke(); }
  else { c.roundRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1, r); c.fill(); }
};
const ellipse = (c: SKRSContext2D, x0: number, y0: number, x1: number, y1: number, stroke = 0) => {
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, rx = (x1 - x0 + 1) / 2, ry = (y1 - y0 + 1) / 2;
  c.beginPath();
  if (stroke) { c.ellipse(cx, cy, rx - stroke / 2, ry - stroke / 2, 0, 0, Math.PI * 2); c.lineWidth = stroke; c.stroke(); } else { c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); c.fill(); }
};
const arc = (c: SKRSContext2D, x0: number, y0: number, x1: number, y1: number, a0: number, a1: number, stroke: number) => {
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, rx = (x1 - x0 + 1) / 2 - stroke / 2, ry = (y1 - y0 + 1) / 2 - stroke / 2, r = Math.PI / 180;
  c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, a0 * r, a1 * r); c.lineWidth = stroke; c.lineCap = 'butt'; c.stroke();
};

function glyphCanvas(draw: (c: SKRSContext2D) => void, mirror = false): Canvas {
  const cv = createCanvas(176, 176), c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.strokeStyle = '#fff';
  if (mirror) { c.translate(176, 0); c.scale(-1, 1); }
  draw(c); return cv;
}
/** Centraliza o texto como o Pillow: a caixa vai do topo da tinta até a linha de base (e do bearing/0 até o avanço) — não até o fundo da tinta. */
function centerText(c: SKRSContext2D, txt: string, px: number) {
  c.font = `${px}px MontserratDeck`; c.textBaseline = 'alphabetic';
  const m = c.measureText(txt), asc = metrics(px)[0];
  const bb0 = Math.min(0, Math.floor(-m.actualBoundingBoxLeft)), bb2 = Math.max(textWidth(txt, px), Math.ceil(m.actualBoundingBoxRight));
  const bb1 = asc - Math.ceil(m.actualBoundingBoxAscent), bb3 = Math.max(asc, asc + Math.ceil(m.actualBoundingBoxDescent));
  c.fillText(txt, 88 - (bb0 + bb2) / 2, 88 - (bb1 + bb3) / 2 + asc);
}

function pageGlyph(op: string): Canvas {
  if (op === 'next' || op === 'prev') return glyphCanvas((c) => { line(c, [[24, 88], [112, 88]], 22); poly(c, [[100, 36], [156, 88], [100, 140]]); }, op === 'prev');
  if (op === 'home') return glyphCanvas((c) => { poly(c, [[88, 18], [14, 84], [162, 84]]); rect(c, 36, 80, 140, 152); c.globalCompositeOperation = 'destination-out'; rect(c, 74, 108, 102, 152); });
  if (op === 'back' || op === 'up') return glyphCanvas((c) => { line(c, [[150, 148], [150, 78], [66, 78]], 22, true); poly(c, [[72, 36], [72, 120], [18, 78]]); });
  return glyphCanvas((c) => { rrect(c, 20, 38, 96, 80, 10); rrect(c, 20, 58, 156, 140, 14); });   // goto: pasta
}

/** [ícone branco, cor de fundo padrão] para ações que não são um app. */
function actionGlyph(act: Action): [Canvas, RGB] {
  const t = act.type;
  if (t === 'page') return [pageGlyph(act.op as string), PAGE_COLORS[act.op as string]!];
  if (t === 'folder') return [pageGlyph('goto'), NEW_COLORS.folder!];   // pasta
  if (t === 'rotate') {   // giro de knob: modo pronto usa o símbolo dele; ações por sentido, uma seta circular
    if (act.mode === 'pages') return [pageGlyph('goto'), PAGE_COLORS.goto!];
    if (act.mode === 'deckBrightness') return actionGlyph({ type: 'media', key: 'brightup' });
    return [glyphCanvas((c) => { arc(c, 26, 26, 150, 150, -60, 210, 18); poly(c, [[104, 8], [104, 68], [150, 40]]); }), [62, 99, 176]];
  }
  const cv = glyphCanvas((c) => {
    if (t === 'quitapp') { ellipse(c, 22, 22, 154, 154, 14); line(c, [[62, 62], [114, 114]], 16); line(c, [[114, 62], [62, 114]], 16); }
    else if (t === 'url') { ellipse(c, 18, 18, 158, 158, 13); ellipse(c, 62, 18, 114, 158, 11); line(c, [[18, 88], [158, 88]], 11); }
    else if (t === 'text') centerText(c, 'Aa', 96);
    else if (t === 'command') { rrect(c, 12, 26, 164, 150, 18, 12); line(c, [[42, 62], [72, 88], [42, 114]], 14); line(c, [[88, 118], [134, 118]], 14); }   // janela de terminal: >_
    else if (t === 'open') {   // pasta aberta com uma folha saindo
      line(c, [[18, 140], [18, 46], [62, 46], [80, 64], [132, 64], [132, 84]], 13, true); poly(c, [[14, 156], [46, 92], [170, 92], [138, 156]]);
      poly(c, [[98, 8], [134, 8], [152, 26], [152, 50], [98, 50]]);
    }
    else if (t === 'hotkey') {
      const key = String(act.keys || '').split('+').pop()!.trim().toLowerCase(); rrect(c, 16, 16, 160, 160, 30, 12);
      const cap = KEYCAP[key] ?? key.toUpperCase(); centerText(c, cap, cap.length === 1 ? 84 : cap.length === 2 ? 56 : 44);
    } else if (t === 'multi') {
      const mode = act.mode ?? 'seq';
      if (mode === 'par') for (const y of [34, 88, 142]) { line(c, [[16, y], [112, y]], 14); poly(c, [[100, y - 22], [160, y], [100, y + 22]]); }
      else if (mode === 'cycle') { arc(c, 26, 26, 150, 150, 200, 340, 16); poly(c, [[152, 70], [118, 70], [138, 100]]); arc(c, 26, 26, 150, 150, 20, 160, 16); poly(c, [[24, 106], [58, 106], [38, 76]]); }
      else if (mode === 'random') { rrect(c, 20, 20, 156, 156, 26, 13); for (const [x, y] of [[58, 58], [118, 58], [88, 88], [58, 118], [118, 118]] as Pt[]) ellipse(c, x - 11, y - 11, x + 11, y + 11); }
      else poly(c, [[104, 10], [34, 100], [82, 100], [64, 166], [142, 70], [94, 70]]);
    } else if (t === 'homeassistant') {   // casa
      poly(c, [[88, 14], [168, 84], [148, 84], [148, 162], [28, 162], [28, 84], [8, 84]]); c.globalCompositeOperation = 'destination-out'; rect(c, 72, 112, 104, 162); c.globalCompositeOperation = 'source-over';
    } else if (t === 'webhook') {   // gancho / elo de rede: três nós ligados
      line(c, [[48, 128], [88, 56], [128, 128]], 12); line(c, [[48, 128], [128, 128]], 12); ellipse(c, 24, 104, 72, 152); ellipse(c, 64, 32, 112, 80); ellipse(c, 104, 104, 152, 152);
    } else if (t === 'mqtt') {   // transmissão: ponto com ondas
      ellipse(c, 70, 70, 106, 106); arc(c, 40, 40, 136, 136, -50, 50, 12); arc(c, 14, 14, 162, 162, -50, 50, 12); arc(c, 40, 40, 136, 136, 130, 230, 12); arc(c, 14, 14, 162, 162, 130, 230, 12);
    } else if (t === 'media') {
      const k = act.key as string, spk: Pt[] = [[14, 68], [46, 68], [88, 32], [88, 144], [46, 108], [14, 108]];
      if (k === 'playpause') { poly(c, [[12, 28], [12, 148], [84, 88]]); rect(c, 102, 28, 126, 148); rect(c, 140, 28, 164, 148); }
      else if (k === 'next') { poly(c, [[28, 28], [28, 148], [116, 88]]); rect(c, 128, 28, 152, 148); }
      else if (k === 'prev') { poly(c, [[148, 28], [148, 148], [60, 88]]); rect(c, 24, 28, 48, 148); }
      else if (k === 'micmute') {   // microfone: cápsula, arco, haste e base; mudo = cortado por um traço
        rrect(c, 62, 14, 114, 106, 26); arc(c, 40, 38, 136, 134, 0, 180, 13); line(c, [[88, 134], [88, 158]], 13); line(c, [[58, 158], [118, 158]], 13);
        if (stateOf(act) === 'alert') { c.globalCompositeOperation = 'destination-out'; line(c, [[30, 22], [150, 148]], 34, true); c.globalCompositeOperation = 'source-over'; line(c, [[36, 28], [144, 142]], 15, true); }
      }
      else if (k === 'volup' || k === 'voldown' || k === 'mute') {
        poly(c, spk);
        if (k === 'mute') { line(c, [[112, 66], [160, 110]], 14); line(c, [[160, 66], [112, 110]], 14); }
        else { arc(c, 66, 54, 130, 122, -50, 50, 12); if (k === 'volup') arc(c, 48, 30, 152, 146, -50, 50, 12); }
      } else {   // brilho: sol
        ellipse(c, 58, 58, 118, 118);
        for (let ang = 0; ang < 360; ang += 45) { const cs = Math.cos((ang * Math.PI) / 180), sn = Math.sin((ang * Math.PI) / 180); line(c, [[88 + 44 * cs, 88 + 44 * sn], [88 + 72 * cs, 88 + 72 * sn]], 10); }
        if (k === 'brightdown') rect(c, 40, 150, 136, 162);
      }
    }
  });
  if (t === 'media' && act.key === 'micmute') { const st = stateOf(act); return [cv, st === 'alert' ? [184, 44, 52] : st === 'on' ? [34, 112, 82] : [72, 76, 92]]; }   // mudo = vermelho, aberto = verde, sem leitura = cinza
  return [cv, NEW_COLORS[t]!];
}

// ---------- o botão ----------
/** Decodifica a imagem com os valores CRUS dos pixels, ignorando o perfil de cor embutido (como o Pillow). Os ícones do macOS vêm em Display P3:
 *  o Skia os converteria para sRGB (cores mais saturadas) e o fundo/símbolos divergiriam do servidor Python, já validado visualmente na placa. */
async function decodeRaw(buf: Buffer): Promise<Raster> {
  if (buf.length > 33 && buf.readUInt32BE(0) === 0x89504e47) {
    const deep = buf[24] === 16;   // profundidade de bits no IHDR. 16 bits: o Pillow fica com o BYTE ALTO (v >> 8), então lemos os 16 bits crus
    const png = PNG.sync.read(buf, deep ? { skipRescale: true } : {}), src = png.data as unknown as ArrayLike<number>, px = new Uint8ClampedArray(png.width * png.height * 4);
    for (let k = 0; k < px.length; k++) px[k] = deep ? src[k]! >> 8 : src[k]!;
    return { w: png.width, h: png.height, data: px };
  }
  const im = await loadImage(buf), cv = createCanvas(im.width, im.height); cv.getContext('2d').drawImage(im, 0, 0); return toRaster(cv);   // JPEG/WebP/GIF: o Skia decodifica
}
export const decodeImageBuffer = (buf: Buffer): Promise<Raster> => decodeRaw(buf);   // para o host de plugins (valores crus, como o Pillow)
const imgCache = new Map<string, Raster>();
async function load(file: string): Promise<Raster | null> {
  try { const st = fs.statSync(file); const key = file + ':' + st.mtimeMs; let im = imgCache.get(key); if (!im) { im = await decodeRaw(fs.readFileSync(file)); imgCache.set(key, im); } return im; } catch { return null; }
}

/** App cujo ícone o botão sugere (usado quando não há imagem própria): o próprio app, o 1º app de uma sequência, ou o app vinculado à página de destino ("ir para"). */
async function iconAppPath(act: Action, store: Store, depth = 0): Promise<string | null> {
  if (depth > 2 || !act) return null;
  if (act.type === 'app' || act.type === 'quitapp') return appPath(act);
  if (DEFAULT_NAMES) return null;   // modo legado (paridade com o Python): sem ícone sugerido por sequência/página
  if (act.type === 'multi' && Array.isArray(act.steps)) { for (const st of act.steps) { const r = await iconAppPath(st, store, depth + 1); if (r) return r; } return null; }
  if (act.type === 'page' && act.op === 'goto') {
    const pg = store.getPage(Number(act.page));
    for (const a of pg?.apps ?? []) { const r = appPath({ type: 'app', app: a.name }) ?? (a.bundle ? await appPathByBundle(a.bundle) : null); if (r) return r; }
  }
  return null;
}

/** Ícone (PNG 256x256) do primeiro app vinculado à página, para a aba da página na configuração; null se não há. */
export async function pageIconFile(store: Store, pid: number): Promise<string | null> {
  for (const a of store.getPage(pid)?.apps ?? []) { const r = appPath({ type: 'app', app: a.name }) ?? (a.bundle ? await appPathByBundle(a.bundle) : null); if (r) { const f = await appIconFile(r); if (f) return f; } }
  return null;
}

/** Monitor de Recursos: anel (CPU, GPU, RAM, disco, bateria), rede (down/up) ou três barras/anéis (resumo). Exportado para testes. */
export function resourcesCanvas(kind: string, W: number, H: number, layout = 'auto', under: Canvas | null = null): Canvas {
  const out = createCanvas(W, H), o = out.getContext('2d'), r = lastResources();
  fillCard(o, W, H, under);
  const color = (v: number | null | undefined) => (v === null || v === undefined ? '#6b7280' : v >= 90 ? '#ef4444' : v >= 70 ? '#f59e0b' : '#22c55e');
  const batColor = (v: number | null | undefined) => (v === null || v === undefined ? '#6b7280' : v < 20 ? '#ef4444' : v < 50 ? '#f59e0b' : '#22c55e');
  const val = (k: string) => (!r ? null : k === 'ram' ? r.ram.percent : k === 'disk' ? (r.disk?.percent ?? null) : k === 'battery' ? (r.battery?.percent ?? null) : (r as any)[k] as number | null);
  const sz = Math.min(W, H);
  o.textAlign = 'center'; o.textBaseline = 'middle';
  if (kind === 'net') {   // rede: download (verde) e upload (azul) com setas vetoriais (independe de glifos da fonte)
    const downTxt = formatRate(r?.net?.downBps), upTxt = formatRate(r?.net?.upBps);
    const arrow = (cx: number, cy: number, s: number, down: boolean, col: string) => {
      o.save(); o.strokeStyle = col; o.fillStyle = col; o.lineWidth = Math.max(2, s * 0.24); o.lineCap = 'round'; o.lineJoin = 'round';
      const d = down ? 1 : -1;
      o.beginPath(); o.moveTo(cx, cy - d * s * 0.75); o.lineTo(cx, cy + d * s * 0.55); o.stroke();
      o.beginPath(); o.moveTo(cx - s * 0.55, cy + d * s * 0.15); o.lineTo(cx, cy + d * s * 0.8); o.lineTo(cx + s * 0.55, cy + d * s * 0.15); o.closePath(); o.fill();
      o.restore();
    };
    const fitPx = (txt: string, px: number, max: number) => { o.font = `bold ${px}px MontserratDeck`; const w = o.measureText(txt).width; return w > max ? Math.floor((px * max) / w) : px; };
    if (W >= H * 2) {   // botão largo (ex.: janela larga do D200): download à esquerda, upload à direita. Menos que isso (faixa do N4, 176x112) não cabe lado a lado
      const half = W / 2, lbl = Math.max(9, Math.round(H * 0.11)), as = Math.max(6, Math.round(H * 0.085)), max = half - 2 * Math.max(4, Math.round(half * 0.08));
      const big = Math.min(fitPx(downTxt, Math.max(12, Math.round(H * 0.22)), max), fitPx(upTxt, Math.max(12, Math.round(H * 0.22)), max));
      o.strokeStyle = '#374151'; o.lineWidth = Math.max(1, Math.round(H * 0.01)); o.beginPath(); o.moveTo(half, H * 0.16); o.lineTo(half, H * 0.84); o.stroke();
      const cols: [number, boolean, string, string, string][] = [[half * 0.5, true, '#22c55e', 'DOWN', downTxt], [half * 1.5, false, '#38bdf8', 'UP', upTxt]];
      for (const [cx, down, col, tag, txt] of cols) {
        arrow(cx - lbl * 1.7, H * 0.32, as, down, col);
        o.fillStyle = col; o.font = `bold ${lbl}px MontserratDeck`; o.textAlign = 'center'; o.fillText(tag, cx + as * 0.7, H * 0.32);
        o.fillStyle = '#f9fafb'; o.font = `bold ${big}px MontserratDeck`; o.fillText(txt, cx, H * 0.64);
      }
      return out;
    }
    // tecla: download em cima, upload embaixo; o texto encolhe para não passar sobre a seta
    const pad = Math.round(W * 0.07), as = Math.max(5, Math.round(sz * 0.085)), max = W - 2 * pad - Math.ceil(as * 1.5) - 3, base = Math.max(10, Math.round(sz * 0.175));
    const fs = Math.min(fitPx(downTxt, base, max), fitPx(upTxt, base, max));
    o.strokeStyle = '#374151'; o.lineWidth = 1; o.beginPath(); o.moveTo(pad, H / 2); o.lineTo(W - pad, H / 2); o.stroke();
    const rows: [number, boolean, string, string][] = [[H * 0.28, true, '#22c55e', downTxt], [H * 0.74, false, '#38bdf8', upTxt]];
    for (const [cy, down, col, txt] of rows) {
      arrow(pad + as * 0.7, cy, as, down, col);
      o.fillStyle = '#f9fafb'; o.font = `bold ${fs}px MontserratDeck`; o.textAlign = 'right'; o.fillText(txt, W - pad, cy);
    }
    return out;
  }
  if (kind === 'all' && (layout === 'line' || (layout !== 'rows' && W >= H * 1.5))) {   // em linha: três anéis lado a lado (automático: botão largo)
    const cw = W / 3, R = Math.max(6, Math.min(cw * 0.36, H * 0.3)), lw = Math.max(4, R * 0.28), cy = H * 0.44, big = Math.max(8, Math.round(R * 0.7)), small = Math.max(7, Math.round(R * 0.42));
    ['cpu', 'gpu', 'ram'].forEach((k, n) => {
      const v = val(k), cx = cw * n + cw / 2;
      o.lineWidth = lw; o.lineCap = 'round'; o.strokeStyle = '#374151'; o.beginPath(); o.arc(cx, cy, R, 0, Math.PI * 2); o.stroke();
      if (v !== null && v > 0) { o.strokeStyle = color(v); o.beginPath(); o.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(100, v) / 100); o.stroke(); }
      o.textAlign = 'center'; o.fillStyle = '#f9fafb'; o.font = `bold ${big}px MontserratDeck`; o.fillText(v === null ? '--' : String(v), cx, cy);
      o.fillStyle = '#9ca3af'; o.font = `bold ${small}px MontserratDeck`; o.fillText(k.toUpperCase(), cx, Math.min(H - small * 0.7, cy + R + lw * 0.5 + small * 0.9));
    });
    return out;
  }
  if (kind === 'all') {
    const rows = ['cpu', 'gpu', 'ram'], rh = H / 3, pad = Math.round(W * 0.07), fs = Math.max(9, Math.round(Math.min(rh * 0.36, W * 0.16)));
    rows.forEach((k, n) => {
      const v = val(k), y = n * rh, bh = Math.max(4, Math.round(rh * 0.14)), by = y + rh * 0.62, bw = W - 2 * pad;
      o.font = `bold ${fs}px MontserratDeck`; o.fillStyle = '#9ca3af'; o.textAlign = 'left'; o.fillText(k.toUpperCase(), pad, y + rh * 0.3);
      o.fillStyle = '#f9fafb'; o.textAlign = 'right'; o.fillText(v === null ? '--' : v + '%', W - pad, y + rh * 0.3);
      o.fillStyle = '#374151'; o.beginPath(); o.roundRect(pad, by, bw, bh, bh / 2); o.fill();
      if (v !== null) { o.fillStyle = color(v); o.beginPath(); o.roundRect(pad, by, Math.max(bh, bw * Math.min(100, v) / 100), bh, bh / 2); o.fill(); }
    });
    return out;
  }
  const v = val(kind), cx = W / 2, cy = H * 0.46, R = sz * 0.34, lw = Math.max(5, sz * 0.09);
  const ringCol = kind === 'battery' ? batColor(v) : color(v);
  o.lineWidth = lw; o.lineCap = 'round'; o.strokeStyle = '#374151'; o.beginPath(); o.arc(cx, cy, R, 0, Math.PI * 2); o.stroke();
  if (v !== null && v > 0) { o.strokeStyle = ringCol; o.beginPath(); o.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(100, v) / 100); o.stroke(); }
  o.fillStyle = '#f9fafb'; o.font = `bold ${Math.round(sz * 0.25)}px MontserratDeck`; o.fillText(v === null ? '--' : v + '%', cx, cy);
  if (kind === 'battery' && r?.battery?.charging) {   // raio vetorial discreto quando carregando
    const bs = Math.max(5, sz * 0.075), bx = cx, by = cy + R * 0.56;
    o.fillStyle = '#38bdf8'; o.beginPath();
    o.moveTo(bx + bs * 0.15, by - bs); o.lineTo(bx - bs * 0.55, by + bs * 0.05); o.lineTo(bx, by + bs * 0.05);
    o.lineTo(bx - bs * 0.15, by + bs); o.lineTo(bx + bs * 0.55, by - bs * 0.05); o.lineTo(bx, by - bs * 0.05);
    o.closePath(); o.fill();
  }
  if (kind === 'ram' && r) { o.fillStyle = '#9ca3af'; o.font = `bold ${Math.max(8, Math.round(sz * 0.12))}px MontserratDeck`; o.fillText(`${r.ram.usedGB}/${r.ram.totalGB} GB`, cx, cy + R + lw * 1.1); }
  else if (kind === 'disk' && r?.disk) { o.fillStyle = '#9ca3af'; o.font = `bold ${Math.max(8, Math.round(sz * 0.12))}px MontserratDeck`; o.fillText(formatDiskSize(r.disk.usedGB, r.disk.totalGB), cx, cy + R + lw * 1.1); }
  else if (kind === 'disk') { o.fillStyle = '#9ca3af'; o.font = `bold ${Math.max(8, Math.round(sz * 0.13))}px MontserratDeck`; o.fillText(tr('Disco').toUpperCase(), cx, cy + R + lw * 1.1); }
  else if (kind === 'battery') { o.fillStyle = '#9ca3af'; o.font = `bold ${Math.max(8, Math.round(sz * 0.12))}px MontserratDeck`; o.fillText((r?.battery?.charging ? tr('carregando') : tr('Bateria')).toUpperCase(), cx, cy + R + lw * 1.1); }
  else { o.fillStyle = '#9ca3af'; o.font = `bold ${Math.max(8, Math.round(sz * 0.13))}px MontserratDeck`; o.fillText(kind.toUpperCase(), cx, cy + R + lw * 1.1); }
  return out;
}

/** Controle deslizante: trilho escuro com o ícone do que ele controla e setas nas pontas (modos relativos). `level` (0-1000) só na prévia da página: na placa o preenchimento é desenhado pelo firmware (resposta imediata ao dedo). */
function sliderCanvas(act: Action, W: number, H: number, c: number, r: number, level: number | null, under: Canvas | null = null): Canvas {
  const out = createCanvas(W, H), o = out.getContext('2d'), pad = Math.max(3, Math.round(Math.min(W, H) * 0.06)), rr = Math.max(6, Math.min(W, H) * 0.16);
  const hex = (n: number) => '#' + n.toString(16).padStart(6, '0'), col = hex(sliderColor(act as any)), horiz = sliderAxis(act, c, r) === 'h';
  fillCard(o, W, H, under);
  o.save(); o.beginPath(); o.roundRect(pad, pad, W - 2 * pad, H - 2 * pad, rr); o.clip();
  if (!under) { o.fillStyle = '#242832'; o.fillRect(0, 0, W, H); }
  if (level !== null && isAbsolute(act)) {
    o.globalAlpha = under ? 1 : 0.55; o.fillStyle = col; const t = under ? 7 : horiz ? H : W;   // sobre o fundo: só uma barra, sem tingir o botão
    if (horiz) o.fillRect(0, under ? H - pad - t : 0, W * level / 1000, t); else o.fillRect(under ? pad : 0, H * (1 - level / 1000), t, H * level / 1000);
    o.globalAlpha = 1;
  }
  o.restore();
  const cx = W / 2, cy = H / 2, s = Math.min(W, H) * 0.3, mode = String(act.mode);
  o.fillStyle = '#f4f4f6'; o.strokeStyle = '#f4f4f6'; o.lineWidth = Math.max(2, s * 0.14); o.lineCap = 'round'; o.lineJoin = 'round';
  if (mode === 'volume' || mode === 'appvolume') {   // alto-falante com ondas
    o.beginPath(); o.moveTo(cx - s * 0.9, cy - s * 0.35); o.lineTo(cx - s * 0.45, cy - s * 0.35); o.lineTo(cx + s * 0.05, cy - s * 0.8); o.lineTo(cx + s * 0.05, cy + s * 0.8); o.lineTo(cx - s * 0.45, cy + s * 0.35); o.lineTo(cx - s * 0.9, cy + s * 0.35); o.closePath(); o.fill();
    o.beginPath(); o.arc(cx + s * 0.05, cy, s * 0.5, -0.9, 0.9); o.stroke(); o.beginPath(); o.arc(cx + s * 0.05, cy, s * 0.95, -0.9, 0.9); o.stroke();
  } else if (mode === 'brightness') {   // sol
    o.beginPath(); o.arc(cx, cy, s * 0.42, 0, Math.PI * 2); o.fill();
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; o.beginPath(); o.moveTo(cx + Math.cos(a) * s * 0.68, cy + Math.sin(a) * s * 0.68); o.lineTo(cx + Math.cos(a) * s * 0.95, cy + Math.sin(a) * s * 0.95); o.stroke(); }
  } else {   // linha do tempo: régua com marcador
    o.beginPath(); o.moveTo(cx - s, cy + s * 0.15); o.lineTo(cx + s, cy + s * 0.15); o.stroke();
    for (let k = -2; k <= 2; k++) { o.beginPath(); o.moveTo(cx + k * s * 0.5, cy + s * 0.15); o.lineTo(cx + k * s * 0.5, cy + s * (k === 0 ? 0.6 : 0.4)); o.stroke(); }
    o.fillStyle = col; o.beginPath(); o.moveTo(cx - s * 0.22, cy - s * 0.75); o.lineTo(cx + s * 0.22, cy - s * 0.75); o.lineTo(cx, cy - s * 0.3); o.closePath(); o.fill();
  }
  if (!isAbsolute(act)) {   // setas nas pontas (modos relativos): mostram a direção do arrasto
    o.fillStyle = col; const a = Math.max(5, Math.min(W, H) * 0.12), m = pad + a * 1.2;
    const tri = (x: number, y: number, dx: number, dy: number) => { o.beginPath(); o.moveTo(x + dx * a, y + dy * a); o.lineTo(x - dy * a * 0.8 - dx * a * 0.4, y + dx * a * 0.8 - dy * a * 0.4); o.lineTo(x + dy * a * 0.8 - dx * a * 0.4, y - dx * a * 0.8 - dy * a * 0.4); o.closePath(); o.fill(); };
    if (horiz) { tri(m, cy, -1, 0); tri(W - m, cy, 1, 0); } else { tri(cx, m, 0, -1); tri(cx, H - m, 0, 1); }
  }
  return out;
}

/** Botão com estado: bolinha no canto (verde = ligado, vermelha = alerta/mudo, cinza = desligado) e, desligado, a imagem escurecida. */
function withState(cv: Canvas, st: 'on' | 'off' | 'alert' | null, layer = false, inset = 0): Canvas {
  if (!st) return cv;
  const o = cv.getContext('2d'), W = cv.width, H = cv.height, r = Math.max(4, Math.round(Math.min(W, H) * 0.075)), cx = W - r - 3, cy = inset + r + 3;   // inset: faixa do título em cima (a bolinha fica logo abaixo dela)
  if (st === 'off') { o.save(); if (layer) o.globalCompositeOperation = 'source-atop'; o.fillStyle = 'rgba(0,0,0,0.5)'; o.fillRect(0, 0, W, H); o.restore(); }   // sobre o fundo do N4, escurece só o desenho, não a tecla
  o.beginPath(); o.arc(cx, cy, r + 1.5, 0, 7); o.fillStyle = 'rgba(0,0,0,0.65)'; o.fill();
  o.beginPath(); o.arc(cx, cy, r, 0, 7); o.fillStyle = st === 'on' ? '#35d07f' : st === 'alert' ? '#ff5c5c' : '#8b8d98'; o.fill();
  return cv;
}
/** Altura da faixa do título quando ele está em cima (0 = sem título ou embaixo). */
export function titleInset(store: Store, pid: number, i: number, tb: Geom): number {
  const b = store.view(pid, i); return b && titleOnTop(b, (id) => store.getPage(id)?.name) ? barFor(b, tb) : 0;
}
/** Imagens prontas (ícone escolhido, favicon) reservam o rodapé para o título. Com o título em cima, o desenho desce a altura da faixa, mas só quando o rodapé é liso (nada do desenho se perde). */
function clearTop(cv: Canvas, bar: number): Canvas {
  if (bar >= cv.height) return cv;
  const W = cv.width, H = cv.height, d = cv.getContext('2d').getImageData(0, 0, W, H).data;
  for (let k = (H - bar) * W * 4; k < d.length; k += 4) if (Math.abs(d[k]! - d[0]!) > 3 || Math.abs(d[k + 1]! - d[1]!) > 3 || Math.abs(d[k + 2]! - d[2]!) > 3 || Math.abs(d[k + 3]! - d[3]!) > 3) return cv;
  const out = createCanvas(W, H), o = out.getContext('2d');
  const row = new Uint8ClampedArray(W * 4); for (let x = 0; x < W; x++) row.set(d.slice(0, 4), x * 4);   // topo: a cor lisa do canto
  for (let y = 0; y < bar; y++) o.putImageData(new ImageData(row, W, 1), 0, y);
  o.putImageData(new ImageData(new Uint8ClampedArray(d.slice(0, W * (H - bar) * 4)), W, H - bar), 0, bar);
  return out;
}
/** Faixa do nome (ESP e prévia dele): `y` = topo da faixa, `k` = escala. */
function drawBar(c: SKRSContext2D, fit: Fit, W: number, y0: number, barH: number, k: number, plate?: number): void {   // plate: sobre fundo (0 = sem tarja, só o contorno)
  const px = fit.fs, [asc, desc] = metrics(px * k), lh = asc + desc, lines = fit.text.split('\n');
  c.save();
  if (plate !== 0) { c.fillStyle = plate === undefined ? 'rgba(0,0,0,0.549)' : plateColor(plate); c.fillRect(0, y0 * k, W * k, barH * k); }
  if (plate !== undefined) textShadow(c);
  let y = y0 * k + Math.floor((barH * k - lh * lines.length) / 2);
  c.fillStyle = fit.color ?? '#fff'; c.font = `${px * k}px MontserratDeck`; c.textBaseline = 'alphabetic';
  for (const ln of lines) { const x = (W * k - textWidth(ln, px * k)) / 2; if (plate === undefined) c.fillText(ln, x, y + asc); else outlined(c, ln, x, y + asc, k); y += lh; }
  c.restore();
}
/** Título que o SERVIDOR desenha na imagem da placa ESP (título em cima, ou botão sobre fundo: a placa poria uma tarja escura), ou null se quem desenha é a placa. */
export function bakedTitle(store: Store, pid: number, i: number, box: FitBox): Fit | null {
  const b = store.view(pid, i), pageName = (id: number) => store.getPage(id)?.name;
  if (store.layout || !b || !(titleOnTop(b, pageName) || hasBg(store, pid, i) || titleStyled(b) || commandText(b).includes('\n'))) return null;   // várias linhas, cor ou tamanho próprios: o firmware só desenha branco, na faixa padrão
  const f = labelFit(b, pageName, box); return f.text ? f : null;
}
/** Desenha o título gravado sobre uma imagem do botão, na posição dele (o estado do canvas pode vir sujo dos desenhos anteriores). */
export function drawBakedTitle(cv: Canvas, store: Store, pid: number, i: number, fit: Fit, tb: Geom): void {
  const bar = fit.bar ?? tb.bar;
  const c = cv.getContext('2d'); c.save(); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0; c.filter = 'none'; c.textAlign = 'left';
  drawBar(c, fit, cv.width, titleInset(store, pid, i, tb) ? 0 : cv.height - bar, bar, 1, hasBg(store, pid, i) ? store.cfg.plate ?? 0 : undefined); c.restore();
}
/** O que vai no /api/deck: com o título gravado na imagem a placa recebe o nome vazio (ele já está na imagem). */
export function boardLabel(store: Store, pid: number, i: number, box: FitBox): { label: string; fs: number } {
  const f = labelFit(store.view(pid, i)!, (id) => store.getPage(id)?.name, box);
  return { label: bakedTitle(store, pid, i, box) ? '' : f.text, fs: f.fs };
}
/** Onde o icone de plugin (w x h) fica no botao W x H: inteiro, sem distorcer. `bar` = altura da faixa do titulo (0 = sem titulo). Vale para a imagem parada e para os quadros de GIF. */
export function iconPlace(w: number, h: number, W: number, H: number, bar: number, top: boolean): { x: number; y: number; w: number; h: number } {
  const k = Math.min(W / w, H / h), dw = Math.max(1, Math.round(w * k)), dh = Math.max(1, Math.round(h * k)), free = H - bar;
  const y = !bar ? Math.trunc((H - dh) / 2) : top ? (dh <= free ? bar + Math.trunc((free - dh) / 2) : H - dh) : Math.max(0, Math.trunc((free - dh) / 2));
  return { x: Math.trunc((W - dw) / 2), y, w: dw, h: dh };
}
const D200_ICON = 1.75;   // as teclas do D200 têm 196 px em poucos milímetros: os tamanhos fixos (ícone 44/56 px) crescem junto
/** `under` = o pedaço do fundo atrás do botão (background.ts): o cartão fica translúcido sobre ele. Um `under` vazio (transparente) devolve a camada para compor depois.
 *  O fundo do próprio botão (button.bg) vale mais que `under`. Sobre um fundo, o botão é desenhado como camada transparente (card.ts: overBg). */
export async function renderButton(store: Store, pid: number, i: number, useSpan = true, withLevel = false, under: Canvas | null = null): Promise<Canvas> {
  const sp = useSpan ? store.spanOf(pid, i) : { c: 1, r: 1 }, inset = titleInset(store, pid, i, store.layout ? store.boxOf(pid, i) : store.tileBox(sp.c, sp.r));
  const b = store.view(pid, i), box = store.layout ? store.boxOf(pid, i) : store.tileBox(sp.c, sp.r), own = await buttonBg(b?.bg, box.w, box.h), bg = own ?? under;
  let cv = await renderButtonBase(store, pid, i, useSpan, withLevel, bg ? createCanvas(box.w, box.h) : null, !!own);
  if (bg) cv = overBg(cv, bg, ['widget', 'notif', 'resources', 'slider'].includes(String(b?.action?.type)) ? store.cfg.plate ?? 0 : 0);   // a placa só atrás de texto/widget, nunca de ícone
  const out = withState(cv, stateOf(b?.action), !!(under && store.layout && !own), inset);
  if (b?.dots) drawDots(out.getContext('2d'), b.dots, out.width, out.height, b.labelPos === 'top');
  return out;
}
/** Pontinhos do carrossel: no alto do botão (embaixo quando o título está em cima). */
export function drawDots(o: SKRSContext2D, [at, n]: [number, number], W: number, H: number, bottom: boolean): void {
  const r = Math.max(2, Math.round(Math.min(W, H) * 0.028)), step = Math.min(r * 3.2, (W - 2 * r) / n), w = step * (n - 1), x0 = (W - w) / 2, y = bottom ? H - r - 3 : r + 3;
  o.save(); o.globalAlpha = 1; o.globalCompositeOperation = 'source-over'; o.shadowColor = 'transparent'; o.filter = 'none';
  o.fillStyle = 'rgba(0,0,0,0.55)'; o.beginPath(); o.roundRect(x0 - r - 2, y - r - 2, w + 2 * r + 4, 2 * r + 4, r + 2); o.fill();
  for (let k = 0; k < n; k++) { o.beginPath(); o.arc(x0 + step * k, y, k === at ? r : r * 0.7, 0, Math.PI * 2); o.fillStyle = k === at ? '#ffffff' : '#8b8d98'; o.fill(); }
  o.restore();
}
async function renderButtonBase(store: Store, pid: number, i: number, useSpan: boolean, withLevel: boolean, under: Canvas | null, own: boolean): Promise<Canvas> {   // under: camada transparente quando há fundo
  const b = JSON.parse(JSON.stringify(store.view(pid, i)!)) as NonNullable<ReturnType<Store['getButton']>>;
  const sp = useSpan ? store.spanOf(pid, i) : { c: 1, r: 1 }, tb = store.layout ? store.boxOf(pid, i) : store.tileBox(sp.c, sp.r), kk = Math.max(1, Math.min(tb.w / store.geom.w, tb.h / store.geom.h)) * (store.layout?.model === 'd200' ? D200_ICON : 1);   // botão juntado: medidas do tile; ícones crescem junto (kk = 1 em botão 1x1)
  const live = store.view(pid, i)!;   // a cópia perde o texto da saída de comando (preso ao objeto da ação)
  const { w: W, h: H } = tb, bar = barFor(live, tb), named = displayLabel(live, (id) => store.getPage(id)?.name) !== '';   // sem título: não há faixa, e o ícone usa o botão todo
  const top = named && b.labelPos === 'top', oy = top ? bar : 0;   // título em cima: a área livre começa abaixo da faixa
  const avail = named ? H - bar : H;   // altura livre fora da faixa do nome (onde ficam ícone e símbolo)
  const avail1 = named ? store.geom.h - store.tileBox(1, 1).bar : store.geom.h, fitK = (sp.c > 1 || sp.r > 1) ? Math.min(W, avail) / Math.min(store.geom.w, avail1) : kk;   // botão juntado: o ícone cresce com o MENOR espaço livre (largura ou altura): tile largo ou alto também aproveita o espaço
  const big = Math.round((named ? 44 : 56) * Math.max(kk, fitK)), isz = Math.max(1, Math.min(big, avail - 8)), iy = isz === 44 ? Math.max(6, Math.floor((avail - 44) / 2)) : Math.floor((avail - isz) / 2);   // ícone: 44 px com nome (56 sem), menor em botões baixos
  const face = faceOf(live);
  if (face?.color) b.color = face.color;
  if (face?.icon) {   // ícone do estado atual do "Alternar" (pacote local): vale mais que a imagem do botão
    const png = await renderIcon(face.icon, face.fg ?? '#ffffff', face.color ?? b.color ?? '#2b2f3f', 2.5, W, H - oy, named && !top ? bar : 0);
    if (png) { const out = createCanvas(W, H), o = out.getContext('2d'); o.fillStyle = face.color ?? b.color ?? '#2b2f3f'; o.fillRect(0, 0, W, H); o.drawImage(await loadImage(png), 0, oy, W, H - oy); return out; }
  }
  if (b.image && fs.existsSync(path.join(UPLOADS, b.image))) {
    const up = await load(path.join(UPLOADS, b.image));
    if (up && under) {   // com fundo: a transparência vale
      if (!/\.gif$/i.test(b.image)) { const art = toCanvas(pilFit(up, W, H, 'lanczos', true)); return imageOverBg(top ? clearTop(art, bar) : art, under); }
      const out = createCanvas(W, H), o = out.getContext('2d'), k = Math.min(W / up.w, H / up.h); o.drawImage(under, 0, 0); o.drawImage(toCanvas(up), (W - up.w * k) / 2, (H - up.h * k) / 2, up.w * k, up.h * k); return out;
    }
    if (up) { const gif = /\.gif$/i.test(b.image), art = toCanvas(gif ? fitInside(up, W, H) : pilFit(up, W, H, 'lanczos')); return top && !gif ? clearTop(art, bar) : art; }   // GIF: inteiro no botão (sem cortar)   // ImageOps.fit(.convert("RGB"), (W, H), LANCZOS)
  }
  const act: Action = b.action || ({} as Action); let icon: Raster | null = null, base: RGB | null = null;
  if (act.type === 'plugin') {   // ícone enviado pelo plugin: mantém a proporção dentro do botão (quadrado fica centrado; largo preenche janelas largas como o D200/N4); cantos transparentes sobre fundo escuro
    const out = createCanvas(W, H), o = out.getContext('2d');
    if (!under) { o.fillStyle = '#16161a'; o.fillRect(0, 0, W, H); }
    const r = hooks.pluginIcon?.(b);
    if (r) {
      const p = iconPlace(r.w, r.h, W, H, named ? bar : 0, top);
      o.drawImage(toCanvas(pilResize(r, p.w, p.h, 'lanczos', true)), p.x, p.y);
    } else { const g = glyphCanvas((c) => centerText(c, '...', 84)); o.drawImage(toCanvas(pilResize(toRaster(g), isz, isz, 'lanczos', true)), Math.trunc((W - isz) / 2), iy + oy); }
    return out;
  }
  const see = under;
  // widgets, avisos e monitor preenchem o botão todo: com o título em cima são desenhados na área abaixo da faixa, para não ficarem por baixo dele
  const below = (draw: (h: number, u: Canvas | null) => Canvas): Canvas => {
    if (!top) return draw(H, see);
    const out = createCanvas(W, H), o = out.getContext('2d'), sub = see ? createCanvas(W, H - bar) : null;
    if (see) { o.drawImage(see, 0, 0, W, H); sub!.getContext('2d').drawImage(see, 0, -bar, W, H); } else { o.fillStyle = '#16161a'; o.fillRect(0, 0, W, H); }
    if (see) o.clearRect(0, bar, W, H - bar);   // o desenho traz o fundo da área dele
    o.drawImage(draw(H - bar, sub), 0, bar); return out;
  };
  if (isTimer(act)) return below((h, u) => timerCanvas(act, W, h, u));
  if (act.type === 'widget') return below((h, u) => widgetCanvas(String(act.kind), W, h, u));
  if (act.type === 'notif') return below((h, u) => {
    if (store.layout?.model !== 'd200') return notifCanvas(act, W, h, store, u);
    const small = notifCanvas(act, Math.round(W / D200_ICON), Math.round(h / D200_ICON), store, u), out = createCanvas(W, h);   // tela densa: desenha menor e amplia, senão a letra fica ilegível
    out.getContext('2d').drawImage(small, 0, 0, W, h); return out;
  });
  if (act.type === 'slider') return sliderCanvas(act, W, H, sp.c, sp.r, withLevel ? levelOf(`${pid}:${i}`) : null, see);
  if (act.type === 'resources') return below((h, u) => resourcesCanvas(String(act.res ?? 'all'), W, h, String(act.layout ?? 'auto'), u));
  const appFor = act.type === 'plugin' ? null : await iconAppPath(act, store);   // ícone do app ligado à ação (o próprio, o da sequência ou o da página de destino)
  if (act.type === 'app' || act.type === 'quitapp' || appFor) { const p = appFor; if (p) { const f = await appIconFile(p); icon = f ? await load(f) : null; } }
  if (!icon && ['page', 'url', 'text', 'hotkey', 'media', 'multi', 'folder', 'quitapp', 'webhook', 'homeassistant', 'mqtt', 'rotate', 'command', 'open'].includes(act.type)) { try { const [g, c] = actionGlyph(act); icon = toRaster(g); base = c; } catch { icon = null; } }
  const col: RGB = hexRgb(b.color) ?? base ?? (icon ? dominant(icon) : [52, 56, 72]);

  const grad = createCanvas(W, H), g = grad.getContext('2d');
  for (let y = 0; y < H; y++) {
    const k = 1.0 - 0.55 * (y / (H - 1));
    g.fillStyle = `rgb(${col.map((c) => Math.min(255, Math.trunc(c * k))).join(',')})`; g.fillRect(0, y, W, 1);
  }
  if (commandText(live).includes('\n') && avail < 32) {   // a saída ocupa quase o botão todo: só a cor atrás, sem ícone
    const out = createCanvas(W, H); if (!under) out.getContext('2d').drawImage(grad, 0, 0); return out;
  }
  if (icon) {
    const out = createCanvas(W, H), o = out.getContext('2d');
    if (!under) o.drawImage(grad, 0, 0);
    const ic = toCanvas(pilResize(icon, isz, isz, 'lanczos', true)), x = Math.trunc((W - isz) / 2), y = iy + oy;   // icon.resize((44, 44), LANCZOS)
    const sh = createCanvas(W, H), s = sh.getContext('2d');   // sombra: máscara alfa do ícone (110/255), deslocada (+2,+5) e desfocada (σ=4)
    s.drawImage(ic, x + 2, y + 5); s.globalCompositeOperation = 'source-in'; s.fillStyle = `rgba(0,0,0,${110 / 255})`; s.fillRect(0, 0, W, H);
    o.filter = 'blur(4px)'; o.drawImage(sh, 0, 0); o.filter = 'none';
    o.drawImage(ic, x, y);
    if (act.type === 'quitapp' && appFor) {   // "fechar": o ícone do app com um selo vermelho de X no canto
      const r = Math.max(6, Math.round(isz * 0.24)), bx = x + isz - r + 2, by = y + r - 2;
      o.fillStyle = '#e5484d'; o.beginPath(); o.arc(bx, by, r, 0, Math.PI * 2); o.fill();
      o.strokeStyle = '#fff'; o.lineWidth = Math.max(2, r / 4); o.lineCap = 'round'; const d = r * 0.42;
      o.beginPath(); o.moveTo(bx - d, by - d); o.lineTo(bx + d, by + d); o.moveTo(bx + d, by - d); o.lineTo(bx - d, by + d); o.stroke();
    }
    return out;
  }
  // botão vazio: um "+" discreto, esmaecido (blend 0,35 sobre o fundo escurecido)
  const cx = Math.trunc(W / 2), cy = oy + Math.floor(avail / 2), arm = Math.min(Math.round(11 * Math.max(kk, fitK)), Math.floor((avail - 4) / 2)), p = grad.getContext('2d'); p.fillStyle = '#fff';   // 26 e 11 na grade padrão
  p.beginPath(); p.roundRect(cx - 2, cy - arm, 5, 2 * arm + 1, 2); p.fill(); p.beginPath(); p.roundRect(cx - arm, cy - 2, 2 * arm + 1, 5, 2); p.fill();
  const out = createCanvas(W, H), o = out.getContext('2d');
  if (under) { if (!own) { o.globalAlpha = 0.3; o.fillStyle = '#fff'; o.fillRect(cx - 2, cy - arm, 5, 2 * arm + 1); o.fillRect(cx - arm, cy - 2, 2 * arm + 1, 5); } }   // fundo escolhido para o botão: sem o "+"
  else { o.fillStyle = `rgb(${col.map((c) => Math.trunc(c / 3)).join(',')})`; o.fillRect(0, 0, W, H); o.globalAlpha = 0.35; o.drawImage(grad, 0, 0); }
  o.globalAlpha = 1;
  return out;
}

/** RGB565 little-endian (o formato que a placa espera). */
export function toRgb565(cv: Canvas): Buffer {
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, out = Buffer.alloc(cv.width * cv.height * 2);
  for (let k = 0, o = 0; k < d.length; k += 4, o += 2) { const v = ((d[k]! >> 3) << 11) | ((d[k + 1]! >> 2) << 5) | (d[k + 2]! >> 3); out[o] = v & 255; out[o + 1] = v >> 8; }
  return out;
}

const rawCache = new Map<string, Buffer>();
/** Esquece a imagem em cache do botão (quando o conteúdo do slot troca de dono). */
export function invalidateRaw(pid: number, i: number): void { for (const k of [...rawCache.keys()]) if (k.startsWith(`${pid}:${i}:`)) rawCache.delete(k); }
/** O que, fora do botão, muda o ícone sugerido (apps vinculados às páginas de destino): entra na chave do cache. */
function iconDeps(act: Action | null | undefined, store: Store, depth = 0): string {
  if (!act || depth > 2) return '';
  if (act.type === 'page' && act.op === 'goto') return JSON.stringify(store.getPage(Number(act.page))?.apps ?? '');
  if (act.type === 'multi' && Array.isArray(act.steps)) return act.steps.map((st: Action) => iconDeps(st, store, depth + 1)).join('|');
  return '';
}
/** Aviso de plugin sobre a imagem (placa ESP e prévia dela), acima da faixa do nome que a placa desenha embaixo. */
function drawNotice(cv: Canvas, store: Store, pid: number, i: number, tb: Geom, k = 1): void {
  const n = noticeOf(pid, i); if (!n) return;
  const fit = labelFit(store.view(pid, i)!, (id) => store.getPage(id)?.name, tb), bar = fit.text && !titleInset(store, pid, i, tb) ? fit.bar ?? tb.bar : 0;
  drawScaledToast(cv, n, k * Math.min(1.75, Math.max(0.75, Math.min(tb.w, tb.h) / 112)), bar * k);
}
/** `notice` = false: sem o aviso de plugin (imagem que a placa guarda na flash, no modo autônomo). */
export async function renderRaw(store: Store, pid: number, i: number, useSpan = true, notice = true): Promise<Buffer> {
  const bt = store.view(pid, i)!, sp = useSpan ? store.spanOf(pid, i) : { c: 1, r: 1 }, g = store.tileBox(sp.c, sp.r), baked = bakedTitle(store, pid, i, g), key = `${pid}:${i}:${bt.imgrev}:${hooks.pluginVersion?.(bt) ?? 0}:${bt.action?.type === 'resources' || bt.action?.type === 'widget' || bt.action?.type === 'notif' ? resVer.get(`${pid}:${i}`) ?? 0 : ''}:${g.w}x${g.h}x${g.bar}:${iconDeps(bt.action, store)}:${stateTag(bt.action)}${cycleTag(bt.action)}${isTimer(bt.action) ? `:tm:${timerKey(bt.action!)}` : ''}${bt.dots ? `:car:${bt.dots.join('/')}` : ''}${baked ? `:top:${baked.fs}:${baked.bar ?? ''}:${baked.color ?? ''}:${bt.labelPos ?? ''}:${baked.text}` : ''}${hasBg(store, pid, i) ? `:bg:${bt.bg ?? ''}:${store.cfg.plate ?? 0}` : ''}${notice && noticeOf(pid, i) ? `:nt:${noticeOf(pid, i)!.seq}` : ''}`, under = bt.bg ? null : await espUnder(store, pid, i, useSpan), full = under ? `${key}:${under.key}` : key, hit = rawCache.get(full);
  if (hit) return hit;
  const cv = await renderButton(store, pid, i, useSpan, false, under ? await under.canvas() : null);
  if (baked) drawBakedTitle(cv, store, pid, i, baked, g);
  if (notice) drawNotice(cv, store, pid, i, g);
  const buf = toRgb565(cv);
  for (const k of [...rawCache.keys()]) if (k.startsWith(`${pid}:${i}:`)) rawCache.delete(k);
  rawCache.set(full, buf); return buf;
}

const revMemo = new WeakMap<Buffer, number>();
/** Versão da imagem do botão pelo CONTEÚDO (hash dos pixels + tamanho): a placa só baixa de novo quando a imagem de verdade muda. Botões iguais (os vazios, o "Início" repetido) têm a mesma versão,
 *  então trocar de página não rebaixa o que já está na tela; uma imagem que muda e volta ao que era também reaproveita. Nunca 0 (a placa usa 0 como "ainda não tenho"). */
export async function rawRev(store: Store, pid: number, i: number, useSpan = true): Promise<number> {
  const buf = await renderRaw(store, pid, i, useSpan); let v = revMemo.get(buf);
  if (v === undefined) { v = (crypto.createHash('sha1').update(buf).digest().readUInt32BE(0) & 0x7fffffff) || 1; revMemo.set(buf, v); }
  return v;
}

/** Como o botão aparece na placa (imagem + faixa do nome), em 2x (PNG). */
export async function renderPreview(store: Store, pid: number, i: number): Promise<Buffer> {
  const sp = store.spanOf(pid, i), tb = store.boxOf(pid, i), k = 2, { w: W, h: H, bar: BAR_H } = tb;
  const cv = createCanvas(W * k, H * k), c = cv.getContext('2d');
  c.drawImage(toCanvas(pilResize(toRaster(await renderButton(store, pid, i, true, true, await (await espUnder(store, pid, i))?.canvas() ?? null)), W * k, H * k, 'bicubic', false)), 0, 0);   // .resize((W*2, H*2), BICUBIC)
  const fit = labelFit(store.view(pid, i)!, (id) => store.getPage(id)?.name, tb);
  if (!fit.text) { drawNotice(cv, store, pid, i, tb, k); return cv.toBuffer('image/png'); }   // sem título: sem faixa preta
  const barH = fit.bar ?? BAR_H;
  drawBar(c, fit, W, titleInset(store, pid, i, tb) ? 0 : H - barH, barH, k, hasBg(store, pid, i) ? store.cfg.plate ?? 0 : undefined);
  drawNotice(cv, store, pid, i, tb, k);
  return cv.toBuffer('image/png');
}

/** Imagem enviada pelo usuário: recorta/redimensiona para o dobro do botão e devolve o PNG a guardar. */
export async function processUpload(data: Buffer, W: number, H: number): Promise<Buffer> {
  const im = await decodeRaw(data);
  return toCanvas(pilFit(im, W * 2, H * 2, 'lanczos', true)).toBuffer('image/png');   // guarda a transparência: o fundo do botão aparece em volta do ícone
}
