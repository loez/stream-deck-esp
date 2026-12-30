// Quem aparece no seletor de aparelhos da página (GET /api/devices: connected, present, configured). Pasta temporária, porta 8822, aparelhos virtuais, sem mDNS, sem plugins, sem USB.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { ROOT } from '../src/env.ts';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-sw-')), PORT = 8822, TOKEN = 'sw-test-token-0123456789abcdefghij';
const BOARD = { 'User-Agent': 'StreamDeckESP/1', 'X-Deck': TOKEN };
let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
    const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { let j: any; try { j = JSON.parse(Buffer.concat(ch).toString('utf8')); } catch { /* */ } resolve({ status: res.statusCode || 0, json: j }); });
  });
  r.on('error', reject); r.end(b);
});
let srv: ChildProcess | undefined, DATA = '';
async function stop() { if (!srv) return; const s = srv; srv = undefined; s.kill(); await new Promise((r) => s.once('exit', r)); }
/** Sobe o servidor na pasta `name` (a mesma pasta em outra chamada = reinício), com os aparelhos virtuais pedidos. */
async function start(name: string, mocks: ('n4' | 'd200')[] = []): Promise<void> {
  await stop();
  DATA = path.join(TMP, name); fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, 'token'), TOKEN, { mode: 0o600 });
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_CACHE: path.join(TMP, 'cache'), DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_N4: mocks.includes('n4') ? 'mock' : '', DECK_D200: mocks.includes('d200') ? 'mock' : '' } });
  const t0 = Date.now();
  while (!(await req('GET', '/api/config').then(() => true, () => false))) { if (Date.now() - t0 > 15000) throw new Error('servidor não subiu'); await new Promise((r) => setTimeout(r, 200)); }
}
const devices = async (): Promise<any[]> => (await req('GET', '/api/devices')).json;
/** A mesma regra da página (web/n4.js). */
const shown = async (): Promise<string> => (await devices()).filter((d) => d.connected || d.present || d.configured).map((d) => d.id).join(',');
const expect = async (ids: string, what: string) => { const got = await shown(); check(got === ids, what, `esperado [${ids}], veio [${got}]`); };
const put = async (p: string, body: unknown) => { const r = await req('PUT', p, body); if (r.status !== 200) check(false, 'PUT ' + p, JSON.stringify(r.json)); return r.json; };
const label = (pid: number, slot: number, text: string, dev = '') => put(`/api/button/${pid}/${slot}${dev}`, { label: text });
const clear = (pid: number, slot: number, dev = '') => put(`/api/button/${pid}/${slot}${dev}`, { label: '', action: null });

async function main() {
  console.log('== instalação nova, nada ligado');
  await start('nova');
  await expect('', 'nenhum aparelho no seletor (nem a ESP)');
  let d = await devices();
  check(d.length === 1 && d[0].id === 'esp' && d[0].configured === false && d[0].present === false && d[0].pairing === false, 'a ESP segue na lista, sem sinal e sem configuração', JSON.stringify(d));

  console.log('== pareamento e placa ESP');
  await req('POST', '/api/pairing/start');
  await expect('esp', 'janela de pareamento aberta: a ESP aparece');
  check((await devices())[0].pairing === true, 'e avisa que está pareando');
  await req('POST', '/api/pairing/stop');
  await expect('', 'janela fechada: some');
  await req('GET', '/api/deck?w=320&h=240&ppi=143', undefined, { 'User-Agent': 'StreamDeckESP/1', 'X-Deck': 'errado' });
  await expect('esp', 'placa sem parear pedindo: a ESP aparece');
  await start('placa');
  check((await req('GET', '/api/deck?w=320&h=240&ppi=143&cap=tiles', undefined, BOARD)).status === 200, 'placa pareada consulta');
  d = await devices(); check(d[0].connected === true && d[0].present === true && d[0].configured === false, 'conectada, ainda sem nada montado', JSON.stringify(d));
  await req('GET', '/api/deck?w=1024&h=600&ppi=170&cap=tiles', undefined, BOARD);
  check(fs.existsSync(path.join(DATA, 'profiles')), 'uma segunda tela criou a cópia automática do perfil');
  await start('placa');
  await expect('', 'reinício sem a placa: perfis criados sozinhos e vazios não contam');

  console.log('== só N4 / só D200, sem nunca ter tido ESP');
  await start('so-n4', ['n4']);
  await expect('n4', 'só o N4 ligado: só ele');
  await start('so-n4');
  await expect('', 'N4 desligado, só com os knobs de fábrica: some');
  await start('so-d200', ['d200']);
  await expect('d200', 'só o D200 ligado: só ele');
  check((await req('PUT', '/api/dock?dev=d200', { pos: 'bottom' })).status === 200, 'liga a barra fixa (ganha o "Início" sozinho)');
  await start('so-d200');
  await expect('', 'barra fixa só com o "Início" automático não conta');

  console.log('== instalação antiga: config.json da ESP sem nada');
  fs.mkdirSync(path.join(TMP, 'antiga'), { recursive: true });
  fs.writeFileSync(path.join(TMP, 'antiga', 'config.json'), JSON.stringify({ rev: 3, buttons: Array.from({ length: 8 }, () => ({ label: '', action: null, color: null, image: null, imgrev: 1 })) }));
  await start('antiga', ['n4']);
  await expect('n4', 'ESP padrão antiga não aparece');

  console.log('== o que conta como configuração');
  await label(1, 0, 'meu');
  await expect('esp,n4', 'um botão na ESP');
  await clear(1, 0);
  await expect('n4', 'apagado o botão, a ESP some');
  const pg = (await req('POST', '/api/page', { name: 'Jogos' })).json.id;
  await expect('esp,n4', 'uma segunda página');
  await req('DELETE', `/api/page/${pg}`);
  await expect('n4', 'apagada a página, some');
  await put('/api/page/1', { name: 'Trabalho' });
  await expect('esp,n4', 'página renomeada');
  await put('/api/page/1', { name: 'Principal' });
  const made = await req('POST', '/api/profiles/create', { name: 'Casa' });
  check(made.status === 200, 'cria um perfil', JSON.stringify(made.json));
  await expect('esp,n4', 'um perfil criado pelo usuário');

  console.log('== as três configuradas, nenhuma ligada');
  await start('tres', ['n4', 'd200']);
  await expect('n4,d200', 'N4 e D200 ligados, vazios');
  await label(1, 0, 'esp'); await label(10001, 0, 'n4', '?dev=n4'); await label(20001, 0, 'd200', '?dev=d200');
  await start('tres');
  await expect('esp,n4,d200', 'as três seguem no seletor, com o indicador apagado');
  check((await devices()).every((x) => !x.connected), 'nenhuma conectada');

  console.log('== N4: knob de fábrica mudado e uso desligado');
  await start('knob', ['n4']);
  await put('/api/button/10001/48?dev=n4', { label: 'Meu volume', action: { type: 'slider', mode: 'volume' } });
  await start('knob');
  await expect('n4', 'knob de fábrica com nome do usuário conta');
  await start('desligado', ['n4']);
  check((await req('POST', '/api/n4', { enabled: false })).status === 200, 'desliga o uso do N4');
  await expect('n4', 'uso desligado pelo usuário: continua no seletor para religar');

  await stop(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log(`\n${checks} verificações, ${fails.length} falha(s)`); process.exit(fails.length ? 1 : 0);
}
main().catch(async (e) => { console.error(e); await stop(); process.exit(1); });
