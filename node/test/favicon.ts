// Teste do ícone do site (favicon.ts + POST /api/button/P/S/favicon): site de mentira local (porta aleatória) e servidor temporário (porta 8848, DECK_DRYRUN).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { ROOT } from '../src/env.ts';
import { siteUrl, iconCandidates, fetchSiteIcon, composeIcon, FaviconError } from '../src/favicon.ts';

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const section = (t: string) => console.log(`\n== ${t}`);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const png = (color: string, n = 64) => { const c = createCanvas(n, n), x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, n, n); return c.toBuffer('image/png'); };
const ico = (color: string) => { const p = png(color, 32), h = Buffer.alloc(22); h.writeUInt16LE(1, 2); h.writeUInt16LE(1, 4); h[6] = 32; h[7] = 32; h.writeUInt16LE(1, 10); h.writeUInt16LE(32, 12); h.writeUInt32LE(p.length, 14); h.writeUInt32LE(22, 18); return Buffer.concat([h, p]); };
const px = async (im: Awaited<ReturnType<typeof loadImage>>, x: number, y: number) => { const c = createCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0); return [...g.getImageData(x, y, 1, 1).data].slice(0, 3); };

const hits: string[] = []; let icoBroken = false;   // icoBroken: o /favicon.ico devolve uma página HTML (erro bonito)
const site = http.createServer((req, res) => {
  const u = req.url ?? '/'; hits.push(u);
  const html = (b: string) => { res.setHeader('Content-Type', 'text/html'); res.end(`<html><head>${b}</head><body></body></html>`); };
  if (u === '/a') return html(`<link rel="icon" href="/small.png" sizes="16x16"><link rel="apple-touch-icon" href="/apple.png" sizes="180x180"><link rel="icon" href="/x.svg" type="image/svg+xml">`);
  if (u === '/b') return html('<title>sem links</title>');
  if (u === '/c') return html(`<link rel='shortcut icon' href='/quebrado.png'><link rel="icon" href="/ok.png?v=1&amp;b=2">`);
  if (u === '/d') return html('');
  if (u === '/big') { res.setHeader('X-Lixo', 'x'.repeat(70000)); res.setHeader('Content-Type', 'text/html'); res.write(`<html><head><link rel="icon" href="/apple.png" sizes="144x144"></head><body>`); return res.end('y'.repeat(1_200_000)); }   // como o YouTube: cabeçalho enorme e página de >1 MB
  if (u === '/redir') { res.statusCode = 301; res.setHeader('Location', '/a'); return res.end(); }
  if (u === '/apple.png') { res.setHeader('Content-Type', 'image/png'); return res.end(png('#cc0000')); }
  if (u === '/small.png' || u.startsWith('/ok.png')) { res.setHeader('Content-Type', 'image/png'); return res.end(png('#00aa00')); }
  if (u === '/b/favicon.ico' || u === '/favicon.ico') { if (icoBroken) { res.setHeader('Content-Type', 'text/html'); return res.end('<html>404 bonita</html>'); } res.setHeader('Content-Type', 'image/x-icon'); return res.end(ico('#0000cc')); }
  if (u === '/dark') return html('<link rel="icon" href="/dark.png">');
  if (u === '/dark.png') { const c = createCanvas(64, 64), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(8, 8, 48, 48); res.setHeader('Content-Type', 'image/png'); return res.end(c.toBuffer('image/png')); }
  res.statusCode = 404; res.end('nada');
});

const PORT = 8848, TOKEN = 'tok-favicon-teste-aaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-favicon-')), DATA = path.join(TMP, 'data');
const req = (method: string, p: string, body?: unknown): Promise<{ status: number; json: any; raw: Buffer }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}) } }, (res) => { const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { const raw = Buffer.concat(ch); let j: any; try { j = JSON.parse(raw.toString('utf8')); } catch { /* */ } resolve({ status: res.statusCode ?? 0, json: j, raw }); }); });
  r.on('error', reject); r.end(b);
});
let srv: ChildProcess;

async function main() {
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(site.address() as { port: number }).port}`;

  section('endereço e candidatos');
  check(siteUrl('github.com')?.href === 'https://github.com/' && siteUrl('http://a.b/x')?.protocol === 'http:' && siteUrl('file:///etc/passwd') === null && siteUrl('javascript:alert(1)') === null && siteUrl('') === null && siteUrl('sem ponto') === null, 'só http/https; sem esquema vira https; file: e javascript: são recusados');
  const c = iconCandidates(`<link rel="icon" href="/s.png" sizes="16x16"><link rel="apple-touch-icon" href="a.png" sizes="180x180"><link rel="mask-icon" href="/m.svg"><link rel="icon" type="image/x-icon" href="/f.ico"><link rel="stylesheet" href="/x.css">`, new URL('https://ex.com/dir/p'));
  check(c[0] === 'https://ex.com/dir/a.png' && c.includes('https://ex.com/s.png') && !c.some((x) => /m\.svg|x\.css/.test(x)) && c[c.length - 1] === 'https://ex.com/favicon.ico', 'apple-touch-icon primeiro; mask-icon e CSS ignorados; /favicon.ico por último', c.join(' '));
  check(iconCandidates('<link rel="icon" href="/i.ico"><link rel="icon" href="/v.svg" type="image/svg+xml">', new URL('https://e.com'))[0] === 'https://e.com/v.svg', 'SVG vence ICO');

  section('download do ícone (site de mentira)');
  let im = await fetchSiteIcon(`${base}/a`); check((await px(im, 32, 32))[0] === 204, 'prefere o apple-touch-icon (vermelho) ao ícone pequeno');
  hits.length = 0; im = await fetchSiteIcon(`${base}/b`); check(im.width === 32 && (await px(im, 16, 16))[2] === 204, 'sem <link>: cai no /favicon.ico (ICO com PNG dentro)');
  im = await fetchSiteIcon(`${base}/c`); check((await px(im, 10, 10))[1] === 170, 'candidato quebrado (404): tenta o próximo (e entende &amp; no endereço)');
  im = await fetchSiteIcon(`${base}/big`); check((await px(im, 32, 32))[0] === 204, 'página de >1 MB com cabeçalho gigante (YouTube): lê o <head> e acha o ícone grande');
  im = await fetchSiteIcon(`${base}/redir`); check((await px(im, 32, 32))[0] === 204, 'segue redirecionamento (301) até a página');
  icoBroken = true;
  await fetchSiteIcon(`${base}/d`).then(() => check(false, 'página sem ícone e /favicon.ico que devolve HTML: erro'), (e) => check(e instanceof FaviconError && /não encontrei/.test(e.message), 'página sem ícone e /favicon.ico que devolve HTML: erro claro'));
  icoBroken = false;
  await fetchSiteIcon('isto não é um site').then(() => check(false, 'endereço inválido'), (e) => check(e instanceof FaviconError, 'endereço inválido: erro claro'));

  section('desenho no botão');
  const dark = await fetchSiteIcon(`${base}/dark`), light = await fetchSiteIcon(`${base}/c`);
  const red = await fetchSiteIcon(`${base}/a`), br = await loadImage(composeIcon(red, 100, 80));   // vermelho vivo (como o YouTube): aparece bem no escuro
  check((await px(br, 2, 2))[0] < 80, 'ícone vermelho vivo mantém o fundo escuro (não é "escuro" só por ter pouca luminância)');
  const bd = await loadImage(composeIcon(dark, 100, 80)), bl = await loadImage(composeIcon(light, 100, 80, 30));
  check(bd.width === 200 && bd.height === 160 && (await px(bd, 2, 2))[0] > 200, 'logo escuro ganha fundo claro (tamanho do botão x2)');
  check((await px(bl, 2, 2))[0] < 80 && (await px(bl, 100, 50))[1] === 170 && (await px(bl, 100, 150))[0] < 80, 'ícone colorido: fundo escuro; centralizado acima da faixa do nome');

  section('servidor');
  fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, 'token'), TOKEN, { mode: 0o600 });
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_NORES: '1', DECK_DRYRUN: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await req('GET', '/api/config')).status === 200) break; } catch { /* sobe */ } await sleep(250); }
  check((await req('PUT', '/api/button/1/0', { label: '', action: { type: 'url', url: `${base}/a` } })).status === 200, 'botão "Abrir um site" salvo');
  let r = await req('POST', '/api/button/1/0/favicon', {});
  let b0 = (await req('GET', '/api/config')).json.pages[0].buttons[0];
  check(r.status === 200 && /^p1_b0_\d+\.png$/.test(b0.image ?? ''), 'sem url no pedido: usa o endereço da ação do botão e grava a imagem', JSON.stringify(r.json));
  const first = b0.image; await sleep(5);
  r = await req('POST', '/api/button/1/0/favicon', { url: `${base}/b` }); b0 = (await req('GET', '/api/config')).json.pages[0].buttons[0];
  check(r.status === 200 && b0.image !== first && !fs.existsSync(path.join(DATA, 'uploads', first)), 'url no pedido (ação ainda não salva) vale; a imagem antiga é apagada');
  const pv = await req('GET', '/api/preview/1/0.png'); check(pv.status === 200 && pv.raw.subarray(1, 4).toString() === 'PNG', 'a prévia mostra o ícone');
  check((await req('POST', '/api/button/1/1/favicon', {})).status === 400, 'botão sem endereço: recusado');
  icoBroken = true; r = await req('POST', '/api/button/1/1/favicon', { url: `${base}/d` }); icoBroken = false; check(r.status === 400 && /ícone/.test(r.json.erro), 'site sem ícone: erro claro', JSON.stringify(r.json));
  check((await req('POST', '/api/button/1/1/favicon', { url: 'file:///etc/passwd' })).status === 400, 'file: é recusado');
}
main().catch((e) => { console.error('ERRO NO TESTE:', e); fails.push('erro: ' + e); }).finally(() => {
  srv?.kill(); site.close(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log('\n' + '='.repeat(60) + `\n${checks} verificações, ${fails.length} falha(s)`);
  if (fails.length) { for (const x of fails) console.log('  FALHA: ' + x); process.exit(1); }
});
