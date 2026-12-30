// Decodificação de GIF sem nada do servidor: roda na linha de decodificação (gif-worker.ts) e nos testes. Aqui ficam também os limites.
import { GifReader } from 'omggif';
import { pilResize } from './resample.ts';

/** Limite de tamanho de um GIF novo (envio, fundo, ícone de plugin). Os já salvos continuam valendo até GIF_STORED_BYTES. */
export const GIF_MAX_BYTES = 10_000_000, GIF_STORED_BYTES = 25_000_000;
/** O tempo e a memória da decodificação dependem dos pixels (largura x altura x quadros), não dos bytes: um GIF minúsculo pode levar segundos. */
export const GIF_MAX_SIDE = 2048, GIF_MAX_FRAMES = 600, GIF_MAX_PIXELS = 100_000_000;
export const GIF_KEEP_SIDE = 640, GIF_KEEP_FRAMES = 120, GIF_KEEP_BYTES = 48_000_000;
export type GifFrames = { w: number; h: number; frames: { rgba: Uint8ClampedArray; delay: number }[] };   // quadros já compostos (tela cheia, RGBA); delay em ms
export type GifProblem = 'bytes' | 'side' | 'frames' | 'pixels' | 'bad';

export const isGif = (buf: Buffer): boolean => buf.length > 13 && buf.toString('latin1', 0, 4) === 'GIF8';

/** Confere os limites sem decodificar os quadros (só percorre os blocos do arquivo). null = dentro dos limites. */
export function gifProblem(buf: Buffer, maxBytes = GIF_STORED_BYTES): GifProblem | null {
  if (buf.length > maxBytes) return 'bytes';
  let r: GifReader; try { r = new GifReader(buf); } catch { return 'bad'; }
  const W = r.width, H = r.height, n = r.numFrames();
  if (!W || !H || n < 1) return 'bad';
  if (W > GIF_MAX_SIDE || H > GIF_MAX_SIDE) return 'side';
  if (n > GIF_MAX_FRAMES) return 'frames';
  return W * H * n > GIF_MAX_PIXELS ? 'pixels' : null;
}
export const gifProblemText = (p: GifProblem): string => ({
  bytes: 'GIF grande demais (máximo 10 MB)',
  side: 'GIF com dimensões grandes demais (máximo 2048x2048 pixels)',
  frames: 'GIF com quadros demais (máximo 600)',
  pixels: 'GIF pesado demais: reduza as dimensões ou a duração (máximo de 100 milhões de pixels somando todos os quadros, ex.: 480x480 com 430 quadros)',
  bad: 'GIF inválido',
})[p];

export type DecodeOpts = { side?: number; maxBytes?: number };   // side: os quadros só precisam cobrir um quadrado desse lado; maxBytes: teto dos quadros guardados
/** Decodifica um GIF compondo cada quadro sobre o anterior (disposal 0/1 mantém, 2 limpa a área, 3 restaura). Lança Error se inválido ou acima dos limites. */
export function decodeGif(buf: Buffer, opts: DecodeOpts = {}): GifFrames {
  const bad = gifProblem(buf); if (bad) throw new Error(gifProblemText(bad));
  const r = new GifReader(buf), W = r.width, H = r.height, n = r.numFrames();
  const sc = Math.min(1, GIF_KEEP_SIDE / Math.max(W, H), opts.side ? Math.max(opts.side / W, opts.side / H) : 1), ow = Math.max(1, Math.round(W * sc)), oh = Math.max(1, Math.round(H * sc));
  const keep = Math.max(2, Math.min(GIF_KEEP_FRAMES, Math.floor((opts.maxBytes ?? GIF_KEEP_BYTES) / (ow * oh * 4)))), step = Math.ceil(n / keep);   // quadros demais: guarda 1 a cada `step`
  const canvas = new Uint8ClampedArray(W * H * 4), frames: GifFrames['frames'] = [];
  let saved: Uint8ClampedArray | null = null, prev: ReturnType<GifReader['frameInfo']> | null = null;
  for (let i = 0; i < n; i++) {
    const info = r.frameInfo(i);
    if (prev) {   // descarte do quadro anterior, aplicado antes de desenhar o atual
      if (prev.disposal === 2) { for (let y = prev.y; y < Math.min(H, prev.y + prev.height); y++) canvas.fill(0, (y * W + prev.x) * 4, (y * W + Math.min(W, prev.x + prev.width)) * 4); }
      else if (prev.disposal === 3 && saved) canvas.set(saved);
    }
    saved = info.disposal === 3 ? canvas.slice() : null;
    r.decodeAndBlitFrameRGBA(i, canvas);
    const d = (info.delay || 0) * 10;   // centésimos -> ms; 0/1 centésimo = "o mais rápido possível": navegadores usam 100 ms
    const dd = d < 20 ? 100 : d;
    if (i % step === 0) frames.push({ rgba: sc < 1 ? pilResize({ w: W, h: H, data: canvas }, ow, oh, 'bicubic', true).data : canvas.slice(), delay: dd });
    else frames[frames.length - 1]!.delay += dd;   // quadro descartado: o tempo dele vai para o anterior
    prev = info;
  }
  return { w: ow, h: oh, frames };
}

export type AnimLimits = { minDelay: number; maxFrames: number; maxBytes: number };   // atraso mínimo entre quadros (ms), máximo de quadros e de bytes (todos os quadros do botão)
/** Escolhe quais quadros ficam (e quanto cada um dura): atraso mínimo e teto de quadros. Descarta os quadros "curtos demais" somando o tempo ao anterior. */
export function pickFrames(delays: number[], lim: AnimLimits): { idx: number[]; delay: number[] } {
  let idx: number[] = [], delay: number[] = [];
  delays.forEach((d, i) => { if (idx.length && delay[delay.length - 1]! < lim.minDelay) delay[delay.length - 1]! += d; else { idx.push(i); delay.push(d); } });
  if (idx.length > lim.maxFrames) {   // ainda demais: reduz uniformemente (cada grupo mantém o 1º quadro e soma o tempo)
    const step = Math.ceil(idx.length / lim.maxFrames), ni: number[] = [], nd: number[] = [];
    for (let k = 0; k < idx.length; k += step) { ni.push(idx[k]!); nd.push(delay.slice(k, k + step).reduce((a, b) => a + b, 0)); }
    idx = ni; delay = nd;
  }
  return { idx, delay };
}
