// Decodifica o GIF de fundo fora da linha principal: um GIF grande leva segundos e travaria teclas, knobs e a página.
import { parentPort, workerData } from 'node:worker_threads';
import { decodeGif, pickFrames } from './anim.ts';

try {
  const gif = decodeGif(Buffer.from(workerData as Uint8Array));
  const { idx, delay } = pickFrames(gif.frames.map((f) => f.delay), { minDelay: 80, maxFrames: 120, maxBytes: Infinity });
  const frames = idx.map((i) => Uint8ClampedArray.from(gif.frames[i]!.rgba));
  parentPort!.postMessage({ w: gif.w, h: gif.h, delays: delay, frames }, frames.map((f) => f.buffer as ArrayBuffer));
} catch (e) { parentPort!.postMessage({ error: e instanceof Error ? e.message : String(e) }); }
