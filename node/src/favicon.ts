// Ícone de um site (botão "Abrir um site"): o servidor baixa o ícone DIRETO do site que o usuário digitou (nenhum serviço de terceiros: o domínio não vai para outro lugar)
// e o desenha centralizado num botão. Ordem de busca: <link rel="apple-touch-icon"> (PNG grande), <link rel="icon"> (maior primeiro, SVG/PNG antes de ICO) e /favicon.ico.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import type { Image } from '@napi-rs/canvas';

const UA = 'Mozilla/5.0 (compatible; StreamDeckESP)';
export class FaviconError extends Error {}

/** Endereço normalizado (http/https) a partir do que o usuário digitou na ação "Abrir um site"; null se não der. */
export function siteUrl(raw: unknown): URL | null {
  let u = String(raw ?? '').trim(); if (!u) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) { if (u.includes('.') && !u.includes(' ')) u = 'https://' + u; else return null; }
  try { const x = new URL(u); return x.protocol === 'http:' || x.protocol === 'https:' ? x : null; } catch { return null; }
}

type Cand = { url: string; score: number };
/** Candidatos a ícone no HTML da página (mais prováveis primeiro). */
export function iconCandidates(html: string, base: URL): string[] {
  const out: Cand[] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0], attr = (n: string) => new RegExp(`\\b${n}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag), val = (n: string) => { const r = attr(n); return r ? (r[2] ?? r[3] ?? r[4] ?? '') : ''; };
    const rel = val('rel').toLowerCase(), href = val('href').trim(); if (!href || !/\bicon\b|apple-touch-icon/.test(rel) || /mask-icon/.test(rel)) continue;
    let url: string; try { url = new URL(href.replace(/&amp;/g, '&'), base).href; } catch { continue; }
    if (!/^https?:/i.test(url)) continue;
    const size = Math.max(0, ...[...val('sizes').matchAll(/(\d+)x\d+/g)].map((x) => Number(x[1]))), type = val('type').toLowerCase();
    let score = rel.includes('apple-touch-icon') ? 1000 : 500;
    score += /svg/.test(type) || /\.svg(\?|$)/i.test(url) ? 200 : /\.ico(\?|$)/i.test(url) || /icon$/.test(type) ? -100 : 0;   // SVG vence (nítido em qualquer tamanho); ICO é o último recurso
    score += Math.min(size, 512) / 4;
    out.push({ url, score });
  }
  const list = out.sort((a, b) => b.score - a.score).map((c) => c.url);
  const ico = new URL('/favicon.ico', base).href;
  if (!list.includes(ico)) list.push(ico);
  return [...new Set(list)];
}

async function get(url: string, max: number): Promise<{ buf: Buffer; type: string; url: string }> {
  const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(6000), headers: { 'User-Agent': UA, Accept: '*/*' } });
  if (!r.ok) { await r.body?.cancel().catch(() => {}); throw new FaviconError(`HTTP ${r.status}`); }
  const len = Number(r.headers.get('content-length') ?? 0); if (len > max) { await r.body?.cancel().catch(() => {}); throw new FaviconError('arquivo grande demais'); }
  const chunks: Buffer[] = []; let size = 0;
  for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) { size += c.length; if (size > max) throw new FaviconError('arquivo grande demais'); chunks.push(Buffer.from(c)); }
  return { buf: Buffer.concat(chunks), type: (r.headers.get('content-type') ?? '').toLowerCase(), url: r.url || url };
}

/** Baixa o melhor ícone do site: devolve a imagem já decodificada. Lança FaviconError (mensagem para o usuário) se nenhum servir. */
export async function fetchSiteIcon(raw: unknown): Promise<Image> {
  const base = siteUrl(raw); if (!base) throw new FaviconError('endereço inválido');
  let cands: string[] = [];
  try { const page = await get(base.href, 600_000); if (/html/.test(page.type) || /<html|<head/i.test(page.buf.subarray(0, 2000).toString('utf8'))) cands = iconCandidates(page.buf.toString('utf8'), new URL(page.url)); } catch { /* sem página: tenta só o /favicon.ico */ }
  if (!cands.length) cands = [new URL('/favicon.ico', base).href];
  for (const url of cands.slice(0, 6)) {
    try {
      const f = await get(url, 2_000_000); if (/html|text\/plain/.test(f.type)) continue;   // muitos sites devolvem a página de erro no lugar do ícone
      const im = await loadImage(f.buf); if (im.width >= 8 && im.height >= 8) return im;
    } catch { /* próximo candidato */ }
  }
  throw new FaviconError('não encontrei o ícone deste site');
}

/** Luminância média (0-1) dos pixels opacos: logos escuros precisam de fundo claro. */
function darkness(im: Image): number {
  const s = 32, cv = createCanvas(s, s), c = cv.getContext('2d'); c.drawImage(im, 0, 0, s, s);
  const d = c.getImageData(0, 0, s, s).data; let sum = 0, n = 0;
  for (let k = 0; k < d.length; k += 4) if (d[k + 3]! > 128) { sum += (0.2126 * d[k]! + 0.7152 * d[k + 1]! + 0.0722 * d[k + 2]!) / 255; n++; }
  return n ? sum / n : 1;
}
/** Desenha o ícone centralizado num botão W x H (px), acima da faixa do nome (bar px, 0 = sem nome). Fundo escuro; claro se o ícone for escuro. Devolve PNG (2x, como o envio de imagem). */
export function composeIcon(im: Image, W: number, H: number, bar = 0): Buffer {
  const k = 2, w = W * k, h = H * k, cv = createCanvas(w, h), c = cv.getContext('2d');
  c.fillStyle = darkness(im) < 0.3 ? '#eef0f6' : '#2b2f3f'; c.fillRect(0, 0, w, h);
  const room = h - bar * k, side = Math.min(w, room) * 0.62, sc = side / Math.max(im.width, im.height), dw = im.width * sc, dh = im.height * sc;
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
  c.drawImage(im, (w - dw) / 2, (room - dh) / 2, dw, dh);
  return cv.toBuffer('image/png');
}
