// GIFs decodificados: sempre fora da linha principal, um por vez (limita a memória), já reduzidos ao tamanho pedido, num cache único
// (placa, N4 e ícones de plugin) limitado em bytes.
import { Worker } from 'node:worker_threads';
import type { AnimLimits, DecodeOpts, GifFrames } from './gif-decode.ts';

const CACHE_BYTES = 128_000_000, TIMEOUT_MS = 90_000;
let chain: Promise<unknown> = Promise.resolve();
/** Decodifica numa linha à parte; lança Error se o GIF for inválido ou passar dos limites. */
export function decodeAside(buf: Buffer, opts: DecodeOpts = {}, pick?: AnimLimits): Promise<GifFrames> {
  const run = () => new Promise<GifFrames>((ok, no) => {
    const w = new Worker(new URL(import.meta.url.endsWith('.js') ? './gif-worker.js' : './gif-worker.ts', import.meta.url), { workerData: { data: new Uint8Array(buf), opts, pick } });
    const end = () => { clearTimeout(timer); void w.terminate(); };
    const timer = setTimeout(() => { end(); no(new Error('GIF inválido')); }, TIMEOUT_MS);
    w.once('message', (m: GifFrames & { error?: string }) => { end(); if (m.error) no(new Error(m.error)); else ok(m); });
    w.once('error', (e) => { end(); no(e); }); w.once('exit', () => no(new Error('GIF inválido')));
  });
  const p = chain.then(run, run); chain = p.catch(() => {});
  return p;
}

/** Lado (quadrado) que cobre um botão w x h: poucos degraus, para botões parecidos dividirem a mesma decodificação. */
export const sideFor = (w: number, h: number): number => [128, 200, 256, 384].find((s) => s >= Math.max(w, h)) ?? 640;

type Entry = { g: GifFrames | null; side: number; bytes: number };
const cache = new Map<string, Entry>(), pending = new Map<string, Promise<GifFrames | null>>();
export function gifPut(key: string, side: number, g: GifFrames | null): void {
  cache.delete(key); cache.set(key, { g, side, bytes: g ? g.w * g.h * 4 * g.frames.length : 0 });
  let total = 0; for (const e of cache.values()) total += e.bytes;
  for (const [k, e] of cache) { if (total <= CACHE_BYTES && cache.size <= 64) break; if (k === key) continue; cache.delete(k); total -= e.bytes; }
}
/** O que já está pronto: os quadros; null = não dá para animar (inválido ou acima dos limites); undefined = ainda não decodificado. */
export function gifReady(key: string, side: number): GifFrames | null | undefined {
  const e = cache.get(key); if (!e || (e.g && e.side < side)) return undefined;
  cache.delete(key); cache.set(key, e); return e.g;
}
/** Os quadros, decodificando se preciso (pedidos iguais ao mesmo tempo dividem a decodificação). `load` lê o arquivo só na hora. */
export function gifLater(key: string, side: number, load: () => Buffer): Promise<GifFrames | null> {
  const hit = gifReady(key, side); if (hit !== undefined) return Promise.resolve(hit);
  const k = `${key}@${side}`;
  let p = pending.get(k);
  if (!p) {
    p = (async () => decodeAside(load(), { side }))().catch((e) => { console.log(`[gif] ${key.split(/[\\/]/).pop()}: ${e instanceof Error ? e.message : e}`); return null; })
      .then((g) => { gifPut(key, side, g); pending.delete(k); return g; });
    pending.set(k, p);
  }
  return p;
}
/** Espera as decodificações por no máximo `ms` (o que não ficar pronto aparece parado e anima depois). */
export async function gifSettle(list: Promise<unknown>[], ms: number): Promise<void> {
  if (!list.length) return;
  let t: NodeJS.Timeout | undefined;
  await Promise.race([Promise.all(list), new Promise<void>((r) => { t = setTimeout(r, ms); })]);
  clearTimeout(t);
}
