// Decodifica um GIF fora da linha principal: um GIF grande leva segundos e travaria teclas, knobs e a página.
import { parentPort, workerData } from 'node:worker_threads';
import { decodeGif, pickFrames } from './gif-decode.ts';
import type { DecodeOpts, AnimLimits } from './gif-decode.ts';

try {
  const { data, opts, pick } = workerData as { data: Uint8Array; opts: DecodeOpts; pick?: AnimLimits };
  const gif = decodeGif(Buffer.from(data.buffer, data.byteOffset, data.byteLength), opts);
  const sel = pick ? pickFrames(gif.frames.map((f) => f.delay), pick) : null;
  const frames = sel ? sel.idx.map((i, k) => ({ rgba: gif.frames[i]!.rgba, delay: sel.delay[k]! })) : gif.frames;
  parentPort!.postMessage({ w: gif.w, h: gif.h, frames }, frames.map((f) => f.rgba.buffer as ArrayBuffer));
} catch (e) { parentPort!.postMessage({ error: e instanceof Error ? e.message : String(e) }); }
