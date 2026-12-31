// GIF animado no D200/D200H. O aparelho não anima nada sozinho: cada quadro é a tecla redesenhada e enviada num ZIP, pelo mesmo cabo que leva o resto.
// Por isso os limites são curtos (poucas teclas, poucos quadros por segundo, quadro pequeno) e a animação para quando há toque, tela bloqueada ou repouso.
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { pickFrames } from '../gif-decode.ts';
import type { GifFrames } from '../gif-decode.ts';
import { gifLater, gifReady, gifSettle, sideFor } from '../gifs.ts';
import { iconPlace, drawDots } from '../render.ts';
import { drawLabel, drawStateDot, toCanvas, BG } from '../n4/surface.ts';
import { drawToast } from './surface.ts';
import type { Toast } from './surface.ts';
import { barFor, displayLabel } from '../fit.ts';
import { buttonBg } from '../background.ts';
import { UPLOADS } from '../env.ts';
import { hooks } from '../hooks.ts';
import type { Store } from '../config.ts';
import type { Rgba } from './types.ts';

export const ANIM_KEYS = 4;            // teclas animadas ao mesmo tempo (as demais ficam paradas); menos que o driver precisa para reenviar a página toda
export const ANIM_MS = 250;            // no máximo ~4 envios por segundo
export const ANIM_MAX_FRAMES = 20;     // quadros guardados por tecla (os demais são pulados, somando os atrasos)
export const ANIM_FRAME_BYTES = 14_000;   // cada quadro (acima disso o driver usa JPEG com menos qualidade)

export type Anim = { sig: string; gif: GifFrames; upload: boolean; idx: number[]; delay: number[]; frame: number; next: number; cache: Map<number, Rgba>; pid: number; slot: number };

/** A animação desta tecla (GIF enviado pelo usuário ou de um plugin), ou null. `old` é reaproveitada se a origem não mudou. `later` avisa quando a decodificação terminar. */
export async function animOf(store: Store, pid: number, slot: number, now: number, old: Anim | undefined, later: () => void): Promise<Anim | null> {
  const b = store.view(pid, slot); if (!b) return null;
  let src: { gif: GifFrames; sig: string } | null = null, upload = false;
  if (b.image) {
    if (!/\.gif$/i.test(b.image)) return null;
    const file = path.join(UPLOADS, b.image);
    let mtime: number; try { mtime = fs.statSync(file).mtimeMs; } catch { return null; }
    const box = store.boxOf(pid, slot), side = sideFor(box.w, box.h), key = `${file}:${mtime}`;
    let gif = gifReady(key, side);
    if (gif === undefined) {
      const wait = gifLater(key, side, () => fs.readFileSync(file));
      await gifSettle([wait], 300);
      gif = gifReady(key, side);
      if (gif === undefined) void wait.then(later);   // demorou: a tecla fica parada e anima quando ficar pronto
    }
    if (gif) { src = { gif, sig: key }; upload = true; }
  } else if (b.action?.type === 'plugin') { const a = hooks.pluginAnim?.(b); if (a) src = { gif: a.gif, sig: `plugin:${String(b.action.actionid)}:${a.ver}` }; }
  if (!src || src.gif.frames.length < 2) return null;
  const sig = `${pid}:${slot}:${src.sig}`;
  if (old?.sig === sig) { old.cache.clear(); return old; }   // título, estado etc. podem ter mudado: redesenha os quadros
  let { idx, delay } = pickFrames(src.gif.frames.map((f) => f.delay), { minDelay: ANIM_MS, maxFrames: ANIM_MAX_FRAMES, maxBytes: Infinity });
  if (idx.length < 2) { idx = [0, Math.floor(src.gif.frames.length / 2)]; delay = [ANIM_MS, ANIM_MS]; }   // volta mais curta que um envio: alterna dois quadros
  return { sig, gif: src.gif, upload, idx, delay, frame: 0, next: now + delay[0]!, cache: new Map(), pid, slot };
}

/** A tecla com o quadro da vez: fundo do botão, GIF, ponto de estado, título e aviso. */
export async function animFrame(store: Store, a: Anim, toast?: Toast): Promise<Rgba> {
  const hit = !toast && a.cache.get(a.frame); if (hit) return hit;
  const { w: W, h: H } = store.boxOf(a.pid, a.slot), cv = createCanvas(W, H), o = cv.getContext('2d'), b = store.view(a.pid, a.slot)!;
  const under = await buttonBg(b.bg, W, H);
  if (under) o.drawImage(under, 0, 0); else { o.fillStyle = BG; o.fillRect(0, 0, W, H); }
  const named = !!displayLabel(b, (id) => store.getPage(id)?.name), s = Math.min(W / a.gif.w, H / a.gif.h);
  const p = a.upload ? { x: (W - a.gif.w * s) / 2, y: (H - a.gif.h * s) / 2, w: a.gif.w * s, h: a.gif.h * s } : iconPlace(a.gif.w, a.gif.h, W, H, named ? barFor(b, store.boxOf(a.pid, a.slot)) : 0, b.labelPos === 'top');
  o.drawImage(toCanvas({ w: a.gif.w, h: a.gif.h, data: a.gif.frames[a.idx[a.frame]!]!.rgba }), p.x, p.y, p.w, p.h);
  drawStateDot(o, store, a.pid, a.slot, W, H);
  if (b.dots) drawDots(o, b.dots, W, H, b.labelPos === 'top');
  drawLabel(o, store, a.pid, a.slot, 1, !!under);
  if (toast) drawToast(cv, toast);
  const rgba = { w: W, h: H, data: o.getImageData(0, 0, W, H).data };
  if (!toast) a.cache.set(a.frame, rgba);
  return rgba;
}
