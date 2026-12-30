// API do N4 pelo servidor de verdade com o aparelho virtual (DECK_N4=mock). Pasta temporária, porta 8810, sem mDNS, sem plugins, sem USB.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { ROOT } from '../src/env.ts';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-n4h-')), DATA = path.join(TMP, 'data'), PORT = 8810, TOKEN = 'n4-test-token-0123456789abcdefghij';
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
function start(mock: boolean): Promise<void> {
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_CACHE: path.join(TMP, 'cache'), DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_N4: mock ? 'mock' : '' } });
  return new Promise((res, rej) => { const t0 = Date.now(); const tick = () => req('GET', '/api/config').then(() => res(), () => (Date.now() - t0 > 15000 ? rej(new Error('servidor não subiu')) : setTimeout(tick, 200))); tick(); });
}
const stop = async () => { srv.kill(); await new Promise((r) => srv.once('exit', r)); };
const cfg = async (dev = '') => (await req('GET', '/api/config' + (dev ? '?dev=' + dev : ''))).json;

async function main() {
  fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, 'token'), TOKEN, { mode: 0o600 });
  console.log('== sem N4');
  await start(false);
  let r = await req('GET', '/api/devices');
  check(r.json.length === 1 && r.json[0].id === 'esp', 'só o ESP na lista');
  check((await req('GET', '/api/config?dev=n4')).status === 404 && !fs.existsSync(path.join(DATA, 'n4')), 'dev=n4 sem N4: 404 e nada criado');
  check((await req('GET', '/n4.js')).status === 200 && (await req('GET', '/n4.css')).status === 200, 'arquivos da página do N4 servidos');
  await stop();

  console.log('== aparelho virtual');
  await start(true);
  r = await req('GET', '/api/devices');
  check(r.json.length === 2 && r.json[1].id === 'n4' && r.json[1].connected === true && r.json[1].status.state === 'connected', 'N4 virtual conectado');
  const espBefore = JSON.stringify(await cfg());
  let c = await cfg('n4');
  check(c.current === 10001 && c.pages[0].buttons.length === 80, 'config do N4 separada');
  r = await req('GET', '/api/settings?dev=n4');
  check(r.json.model === 'n4pro' && r.json.cols === 5 && r.json.layout.dials === 4 && r.json.ctl.zone === 64 && Number.isInteger(r.json.led) && Number.isInteger(r.json.brightness) && Number.isInteger(r.json.sleepMin), 'settings?dev=n4 traz o layout', JSON.stringify(r.json));
  r = await req('GET', '/api/settings'); check(!('model' in r.json) && !('led' in r.json) && r.json.cols === 4, 'settings do ESP como antes');
  check((await req('PUT', '/api/settings?dev=n4', { cols: 4 })).status === 400, 'grade do N4 é fixa');
  check((await req('PUT', '/api/button/10001/0?dev=n4', { label: 'tecla', action: { type: 'text', text: 'a' } })).status === 200, 'edita uma tecla do N4');
  check((await req('PUT', '/api/button/10001/64?dev=n4', { label: 'faixa', action: { type: 'text', text: 'z' } })).status === 200, 'edita um trecho da faixa');
  check((await req('PUT', '/api/button/10001/5?dev=n4', { label: 'x' })).status === 404 && (await req('PUT', '/api/button/1/64', { label: 'x' })).status === 404, 'slot inválido: 404 (inclusive controle no ESP)');
  check((await req('PUT', '/api/button/10001/0', { label: 'x' })).status === 404, 'página do N4 não existe no ESP');
  check(JSON.stringify(await cfg()) === espBefore, 'config do ESP intacta');
  r = await req('GET', '/api/preview/10001/0.png?dev=n4'); check(r.status === 200 && r.buf.readUInt32BE(16) >= 112, 'prévia de tecla');
  check((await req('GET', '/api/preview/10001/48.png?dev=n4')).status === 200, 'prévia de knob');
  r = await req('POST', '/api/page?dev=n4', { name: 'Dois' }); const two = r.json.id;
  { const pg = (await req('GET', '/api/config?dev=n4')).json.pages.find((p: any) => p.id === two); check(pg.buttons[51]?.action?.mode === 'pages' && pg.buttons[59]?.action?.op === 'home' && pg.buttons[48]?.action?.mode === 'volume', 'página nova no N4 traz os knobs padrão (volta pelo mesmo knob)'); }
  { const put = async (label: string, action: unknown) => { await req('PUT', `/api/button/${two}/48?dev=n4`, { label, action }); return (await req('GET', '/api/config?dev=n4')).json.pages.find((p: any) => p.id === two).buttons[48].label; };
    check(await put('Volume', { type: 'slider', mode: 'volume', step: 10 }) === 'Volume', 'knob padrão que continua sendo volume mantém o nome');
    check(await put('Volume', { type: 'slider', mode: 'scrub' }) === '', 'trocar a ação do knob padrão solta o nome antigo');
    await put('Meu', { type: 'slider', mode: 'volume' }); check(await put('Meu', { type: 'slider', mode: 'scrub' }) === 'Meu', 'nome escolhido pelo usuário fica');
    await put('', { type: 'slider', mode: 'volume' }); }
  c = await cfg('n4'); check(two > 10001 && c.pages[1].buttons.length === 80, 'página nova do N4');
  r = await req('POST', `/api/current/${two}?dev=n4`); check(r.status === 200, 'troca a página do N4');
  r = await req('GET', '/api/deck?w=320&h=240&ppi=143&cap=tiles', undefined, BOARD);
  check(r.status === 200 && r.json.cols === 4 && (await cfg('n4')).current === two && (await cfg()).current === 1, 'a placa ESP pedindo /api/deck não mexe no N4');
  r = await req('GET', '/api/deck?dev=n4&cap=tiles', undefined, BOARD); check(r.status === 200 && r.json.cols === 4, 'rotas da placa ignoram ?dev=');
  r = await req('GET', '/api/status?dev=n4'); check(r.json.current === two && r.json.n4.state === 'connected' && r.json.pv && r.json.profile.board === '800x480', 'status do N4');
  r = await req('GET', '/api/status'); check(r.json.current === 1 && !('n4' in r.json) && r.json.press === null, 'status do ESP como antes');
  r = await req('POST', '/api/swap/10001/48/51?dev=n4'); check(r.status === 200 && (await cfg('n4')).pages[0].buttons[48].action.mode === 'pages', 'troca knobs');
  check((await req('POST', '/api/swap/10001/0/48?dev=n4')).status === 400, 'não troca tecla com knob');
  check((await req('POST', '/api/merge/10001?dev=n4', { slot: 0, c: 2, r: 1 })).status === 400, 'não junta no N4');
  r = await req('POST', '/api/test/10001/0?dev=n4'); check(r.status === 200 && r.json.ok === true, 'testar uma tecla');
  check((await req('POST', '/api/test/10001/0?dev=n4&turn=1')).status === 400 && (await req('POST', '/api/test/10001/48?dev=n4&turn=1')).status === 200, 'testar giro só em knob');
  r = await req('POST', '/api/n4/display', { brightness: 55 }); check(r.status === 200 && r.json.brightness === 55, 'brilho do N4');
  check((await req('POST', '/api/n4/mock/event', { t: 'dialTurn', i: 0, delta: 1 })).status === 200 && (await req('POST', '/api/n4/mock/event', { t: 'key', i: 99, down: true })).status === 400, 'evento no aparelho virtual');
  check((await req('POST', '/api/n4/display', { brightness: 55 }, { 'Content-Type': 'text/plain' })).status === 400 && (await req('POST', '/api/n4', { enabled: true }, { Origin: 'http://exemplo.com' })).status === 403, 'exige JSON e mesma origem');
  r = await req('POST', '/api/n4', { enabled: false }); check(r.json.state === 'off', 'desliga');
  r = await req('POST', '/api/n4', { enabled: true }); check(r.json.state === 'connected', 'religa');

  console.log('== idioma e backup');
  await req('PUT', '/api/settings?dev=n4', { lang: 'en' });
  check((await req('GET', '/api/settings')).json.lang === 'en' && (await req('GET', '/api/settings?dev=n4')).json.lang === 'en', 'o idioma é um só');
  await req('PUT', '/api/settings', { lang: 'pt' });
  const bk = (await req('GET', '/api/backup?dev=n4')).json;
  r = await req('POST', '/api/backup?dev=n4', bk); c = await cfg('n4');
  check(r.status === 200 && r.json.grid === '5x2' && c.pages[0].buttons[67].label === 'faixa' && c.pages[0].id === 10001, 'backup do N4 vai e volta', JSON.stringify(r.json));
  r = await req('POST', '/api/backup', bk); c = await cfg();
  check(r.status === 200 && c.pages.every((p: any) => p.id < 10000 && p.buttons.length <= 48), 'backup do N4 importado no ESP: ids e slots do ESP', JSON.stringify(r.json));
  await stop();
  await start(false);
  check((await cfg('n4')).pages[0].buttons[67].label === 'faixa' && (await req('GET', '/api/devices')).json[1].connected === false, 'sem aparelho, o N4 já configurado continua editável');
  await stop();
}
main().catch((e) => { console.error(e); fails.push(String(e)); }).finally(() => {
  try { srv?.kill(); } catch { /* */ }
  console.log('\n' + '='.repeat(60) + `\n${checks} verificações, ${fails.length} falha(s)`); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); process.exit(fails.length ? 1 : 0);
});
