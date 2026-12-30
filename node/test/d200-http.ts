// API do D200 pelo servidor de verdade com o aparelho virtual (DECK_D200=mock). Pasta temporária, porta 8820, sem mDNS, sem plugins, sem USB.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { ROOT } from '../src/env.ts';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-d2h-')), DATA = path.join(TMP, 'data'), PORT = 8820, TOKEN = 'd200-test-token-0123456789abcdefgh';
const BOARD = { 'User-Agent': 'StreamDeckESP/1', 'X-Deck': TOKEN };
let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
type Resp = { status: number; json: any; buf: Buffer };
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Resp> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
    const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { const buf = Buffer.concat(ch); let j: any; try { j = JSON.parse(buf.toString('utf8')); } catch { /* */ } resolve({ status: res.statusCode || 0, json: j, buf }); });
  });
  r.on('error', reject); r.end(b);
});
let srv: ChildProcess;
function start(mock: boolean, n4 = ''): Promise<void> {
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_CACHE: path.join(TMP, 'cache'), DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_N4: n4, DECK_D200: mock ? 'mock' : '' } });
  return new Promise((res, rej) => { const t0 = Date.now(); const tick = () => req('GET', '/api/config').then(() => res(), () => (Date.now() - t0 > 15000 ? rej(new Error('servidor não subiu')) : setTimeout(tick, 200))); tick(); });
}
const stop = async () => { srv.kill(); await new Promise((r) => srv.once('exit', r)); };
const cfg = async (dev = '') => (await req('GET', '/api/config' + (dev ? '?dev=' + dev : ''))).json;

async function main() {
  fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, 'token'), TOKEN, { mode: 0o600 });
  console.log('== sem D200');
  await start(false);
  let r = await req('GET', '/api/devices');
  check(r.json.length === 1 && r.json[0].id === 'esp', 'só o ESP na lista');
  check((await req('GET', '/api/config?dev=d200')).status === 404 && !fs.existsSync(path.join(DATA, 'd200')), 'dev=d200 sem aparelho: 404 e nada criado');
  check((await req('GET', '/d200.js')).status === 200, 'script da página servido');
  await stop();

  console.log('== aparelho virtual');
  await start(true);
  r = await req('GET', '/api/devices');
  check(r.json.length === 2 && r.json[1].id === 'd200' && r.json[1].name === 'Ulanzi D200H' && r.json[1].connected === true, 'D200H virtual conectado', JSON.stringify(r.json));
  const espBefore = JSON.stringify(await cfg());
  let c = await cfg('d200');
  check(c.current === 20001 && c.pages[0].buttons.length === 24, 'config separada');
  r = await req('GET', '/api/settings?dev=d200');
  check(r.json.model === 'd200' && r.json.cols === 5 && r.json.rows === 3 && r.json.geom.count === 14 && r.json.layout.wide.slot === 19 && !r.json.ctl && Number.isInteger(r.json.brightness), 'settings?dev=d200', JSON.stringify(r.json));
  r = await req('GET', '/api/settings'); check(!('model' in r.json) && r.json.cols === 4, 'settings do ESP como antes');
  check((await req('PUT', '/api/settings?dev=d200', { cols: 4 })).status === 400, 'grade fixa');
  check((await req('PUT', '/api/button/20001/19?dev=d200', { label: 'larga', action: { type: 'text', text: 'a' } })).status === 200, 'edita a janela larga');
  check((await req('PUT', '/api/button/20001/20?dev=d200', { label: 'x' })).status === 404 && (await req('PUT', '/api/button/20001/48?dev=d200', { label: 'x' })).status === 404, 'slot 20 e knobs: 404');
  check((await req('PUT', '/api/button/20001/0?dev=d200', { action: { type: 'slider', mode: 'volume' } })).status === 400, 'deslizante recusado');
  check((await req('POST', '/api/swap/20001/19/20?dev=d200')).status === 400, 'não arrasta para o slot 20');
  check((await req('POST', '/api/swap/20001/19/0?dev=d200')).status === 200 && (await cfg('d200')).pages[0].buttons[0].label === 'larga', 'arrasta da janela larga para uma tecla');
  check((await req('POST', '/api/block/20001/20?dev=d200', { id: 'clock' })).status === 400, 'bloco no slot 20: 400');
  check((await req('POST', '/api/merge/20001?dev=d200', { slot: 1, c: 2, r: 1 })).status === 400, 'não junta');
  check((await req('PUT', '/api/dock?dev=d200', { pos: 'right' })).status === 400, 'barra fixa à direita recusada no D200');
  r = await req('PUT', '/api/dock?dev=d200', { pos: 'bottom' }); const dockId = r.json.dock?.id;
  check(r.status === 200 && r.json.dock?.pos === 'bottom' && Number.isInteger(dockId), 'liga barra fixa embaixo no D200', JSON.stringify(r.json));
  check((await req('PUT', `/api/button/${dockId}/19?dev=d200`, { label: 'barra larga', action: { type: 'widget', kind: 'clock' } })).status === 200, 'edita a janela larga da barra fixa');
  check((await req('POST', `/api/block/${dockId}/16?dev=d200`, { id: 'clock' })).status === 400, 'bloco pronto recusado na barra fixa');
  r = await req('GET', `/api/preview/${dockId}/19.png?dev=d200`); check(r.status === 200 && r.buf.readUInt32BE(16) === 458 && r.buf.readUInt32BE(20) === 196, 'prévia da janela larga na barra fixa 458x196');
  check((await req('PUT', '/api/dock?dev=d200', { pos: 'top' })).json.dock?.pos === 'top' && (await req('PUT', '/api/dock?dev=d200', { pos: 'left' })).json.dock?.pos === 'left', 'barra fixa em cima e à esquerda');
  r = await req('PUT', '/api/dock?dev=d200', { pos: 'bottom', wide: false });
  check(r.status === 200 && r.json.dock?.pos === 'bottom' && r.json.dock?.wide === false, 'barra fixa embaixo (só as 3 teclas)');
  check((await req('PUT', '/api/dock?dev=d200', { pos: 'bottom' })).json.dock?.pos === 'bottom' && (await cfg('d200')).dock?.wide === undefined, 'volta barra fixa para embaixo (linha toda)');
  check((await req('POST', '/api/background/clear?dev=d200', {})).status === 400, 'sem fundo nesta versão');
  r = await req('GET', '/api/preview/20001/0.png?dev=d200'); check(r.status === 200 && r.buf.readUInt32BE(16) === 196 && r.buf.readUInt32BE(20) === 196, 'prévia de tecla 196x196');
  r = await req('GET', '/api/preview/20001/19.png?dev=d200'); check(r.status === 200 && r.buf.readUInt32BE(16) === 458, 'prévia da janela larga 458x196');
  r = await req('POST', '/api/page?dev=d200', { name: 'Dois' }); const two = r.json.id;
  { const pg = (await cfg('d200')).pages.find((p: any) => p.id === two); check(two > 20001 && pg.buttons[18].action?.op === 'home' && !pg.buttons[20].action, 'página nova: Início na última tecla'); }
  r = await req('POST', '/api/page/template?dev=d200', { template: 'd200-dashboard' }); check(r.status === 200, 'modelo de página');
  r = await req('GET', '/api/blocks?dev=d200'); check(r.json.templates.length === 1 && r.json.blocks.every((b: any) => b.c === 1 && b.r === 1), 'catálogo do D200');
  r = await req('POST', `/api/current/${two}?dev=d200`); check(r.status === 200, 'troca a página');
  r = await req('GET', '/api/status?dev=d200'); check(r.json.current === two && r.json.d200.state === 'connected' && r.json.d200.model === 'D200H' && r.json.profile.board === '960x540', 'status');
  r = await req('GET', '/api/deck?w=320&h=240&ppi=143&cap=tiles', undefined, BOARD); check(r.status === 200 && r.json.cols === 4 && (await cfg()).current === 1, 'a placa ESP não mexe no D200');
  r = await req('POST', '/api/d200/display', { brightness: 55 }); check(r.status === 200 && r.json.brightness === 55, 'brilho');
  check((await req('POST', '/api/d200/mock/event', { t: 'key', i: 13, down: true })).status === 200 && (await req('POST', '/api/d200/mock/event', { t: 'key', i: 14, down: true })).status === 400, 'evento no aparelho virtual');
  check((await req('POST', '/api/d200', { enabled: true }, { Origin: 'http://exemplo.com' })).status === 403 && (await req('POST', '/api/d200/display', { brightness: 55 }, { 'Content-Type': 'text/plain' })).status === 400, 'exige JSON e mesma origem');
  r = await req('POST', '/api/d200', { enabled: false }); check(r.json.state === 'off', 'desliga');
  r = await req('GET', '/api/devices'); check(r.json[1].connected === false && r.json[1].name === 'Ulanzi D200H', 'desligado continua na lista, com o modelo');
  check((await req('POST', '/api/d200', { enabled: true })).json.ok === true, 'religa');
  r = await req('GET', '/api/backup?dev=d200&secrets=0'); const bk = r.json;
  r = await req('POST', '/api/backup?dev=d200', bk);
  { const afterBk = await cfg('d200'), dp = afterBk.pages.find((p: any) => p.id === afterBk.dock?.id);
    check(r.status === 200 && r.json.grid === '5x3' && afterBk.dock?.pos === 'bottom' && dp?.buttons[19]?.label === 'barra larga', 'exporta e importa o próprio backup (com barra fixa)', JSON.stringify(r.json)); }
  check((await req('PUT', '/api/dock?dev=d200', { pos: 'bottom', wide: false })).json.dock?.wide === false, 'liga só as 3 teclas antes do backup');
  r = await req('GET', '/api/backup?dev=d200&secrets=0'); const bk3 = r.json;
  r = await req('POST', '/api/backup?dev=d200', bk3);
  check(r.status === 200 && (await cfg('d200')).dock?.wide === false, 'backup preserva wide: false na barra fixa embaixo');
  check((await req('PUT', '/api/dock?dev=d200', { pos: 'off' })).json.dock === null, 'desliga barra fixa');
  check(JSON.stringify(await cfg()) === espBefore, 'config do ESP intacta');
  await stop();

  console.log('== idioma trocado pela aba de um aparelho USB');
  await start(true, 'mock');
  const rev = async (dev: string) => (await cfg(dev)).rev as number, before = [await rev(''), await rev('n4'), await rev('d200')];
  check((await req('PUT', '/api/settings?dev=d200', { lang: 'en' })).status === 200, 'troca o idioma');
  const after = [await rev(''), await rev('n4'), await rev('d200')];
  check(after.every((v, i) => v > before[i]!), 'ESP, N4 e D200 redesenham', `${before} -> ${after}`);
  await stop();

  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log(`\n${'='.repeat(60)}\n${checks} verificações, ${fails.length} falha(s)`); process.exit(fails.length ? 1 : 0);
}
main().catch((e) => { console.error(e); srv?.kill(); process.exit(1); });
