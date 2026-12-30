// Perfis pelo servidor de verdade: a placa se apresenta com tamanhos de tela diferentes (/api/deck?w=&h=&ppi=) e cada tamanho ganha o seu perfil.
// Pastas temporárias, porta 8806, sem mDNS, sem plugins.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { ROOT } from '../src/env.ts';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-profh-')), DATA = path.join(TMP, 'data'), PORT = 8806, TOKEN = 'prof-test-token-0123456789abcdefghij';
const BOARD = { 'User-Agent': 'StreamDeckESP/1', 'X-Deck': TOKEN };
let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${detail}`); } };
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
    const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { let j: any; try { j = JSON.parse(Buffer.concat(ch).toString('utf8')); } catch { /* */ } resolve({ status: res.statusCode ?? 0, json: j }); });
  });
  r.on('error', reject); r.end(b);
});
const deck = (w: number, h: number, ppi: number) => req('GET', `/api/deck?w=${w}&h=${h}&ppi=${ppi}&cap=tiles`, undefined, BOARD).then((r) => r.json);
const setBtn = (pid: number, slot: number, label: string) => req('PUT', `/api/button/${pid}/${slot}`, { label, action: { type: 'text', text: label } });
let srv: ChildProcess;
function start(): Promise<void> {
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_DRYRUN: '1' } });
  return new Promise((res, rej) => { const t0 = Date.now(); const tick = () => req('GET', '/api/config').then(() => res(), () => (Date.now() - t0 > 15000 ? rej(new Error('servidor não subiu')) : setTimeout(tick, 200))); tick(); });
}
async function main() {
  fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, 'token'), TOKEN, { mode: 0o600 });
  await start();
  console.log('== placa grande, depois pequena, depois grande de novo');
  let d = await deck(1024, 600, 160); check((await req('GET', '/api/profiles')).json.profiles.length === 1, 'instalação nova: a primeira placa adota o perfil Principal');
  check((await req('PUT', '/api/settings', { cols: 8, rows: 6 })).status === 200, 'grade 8x6 na placa grande'); d = await deck(1024, 600, 160); const bigCols = d.cols, bigRows = d.rows;
  check(bigCols === 8 && bigRows === 6, 'a placa grande tem grade grande', `${bigCols}x${bigRows}`);
  const pid = (await req('GET', '/api/config')).json.current as number;
  for (const [slot, name] of [[0, 'A'], [13, 'B'], [30, 'C']] as const) await setBtn(pid, slot, name);
  let lst = (await req('GET', '/api/profiles')).json; check(lst.profiles.length === 1 && lst.active === 'main', 'começa com um perfil só');
  d = await deck(320, 240, 143);
  check(d.cols === 4 && d.rows === 2, 'a placa pequena recebe 4x2', `${d.cols}x${d.rows}`);
  lst = (await req('GET', '/api/profiles')).json;
  check(lst.profiles.length === 2 && lst.active !== 'main' && lst.board === '320x240', 'a placa pequena ganhou o próprio perfil');
  check(d.buttons.filter((b: any) => b.label).map((b: any) => b.label).join('') === 'ABC', 'os 3 botões aparecem na placa pequena', JSON.stringify(d.buttons.map((b: any) => b.label)));
  let stt = (await req('GET', '/api/status')).json; check(/320x240/.test(stt.profile.name) && stt.profile.notice === null, 'o status mostra o perfil e nenhum aviso');
  d = await deck(1024, 600, 160);
  check(d.cols === bigCols && d.rows === bigRows, 'voltar à placa grande: grade grande de novo');
  lst = (await req('GET', '/api/profiles')).json; check(lst.profiles.length === 2 && lst.active === 'main', 'sem perfil novo: volta ao Principal');
  d = await deck(320, 240, 143); lst = (await req('GET', '/api/profiles')).json; check(lst.profiles.length === 2 && lst.active !== 'main', 'e a pequena volta ao dela');

  console.log('\n== backup e importação com perfis');
  await deck(1024, 600, 160);
  const bk = (await req('GET', '/api/backup')).json;
  check(bk.profile?.name === 'Principal' && bk.profile.board === '1024x600', 'o backup diz de qual perfil e de qual tela veio', JSON.stringify(bk.profile));
  d = await deck(320, 240, 143); const smallId = (await req('GET', '/api/profiles')).json.active;
  const imp = (mode: string, body: unknown) => req('POST', '/api/backup' + (mode ? '?mode=' + mode : ''), body, { 'Content-Type': 'application/json' });
  let r = await imp('', bk);
  check(r.status === 200 && r.json.moved > 0 && r.json.grid === '4x2' && r.json.mode === 'replace', 'backup da placa grande na pequena: botões reposicionados para caber', JSON.stringify(r.json));
  d = await deck(320, 240, 143); check(d.buttons.filter((b: any) => b.label).map((b: any) => b.label).join('') === 'ABC', 'e os 3 botões ficam visíveis na placa pequena', JSON.stringify(d.buttons.map((b: any) => b.label)));
  lst = (await req('GET', '/api/profiles')).json; check(lst.profiles.length === 2 && lst.active === smallId, 'substituir mexeu só no perfil em uso (continuam 2 perfis)');
  const mainCfg = (await req('GET', '/api/config')).json; void mainCfg;
  r = await imp('new', bk); lst = (await req('GET', '/api/profiles')).json;
  check(r.status === 200 && r.json.mode === 'new' && lst.profiles.length === 3 && lst.active !== smallId && lst.profiles.some((p: any) => p.name.startsWith('Principal')), 'importar como perfil novo: cria um terceiro perfil e o usa', JSON.stringify(r.json));
  await deck(1024, 600, 160); check((await req('GET', '/api/config')).json.pages[0].buttons[30].label === 'C', 'o perfil Principal da placa grande continua intacto (botão na posição 30)');
  await deck(320, 240, 143); await req('POST', '/api/profiles/use', { id: smallId });

  console.log('\n== não cabe');
  await deck(1024, 600, 160);
  for (let i = 0; i < 24; i++) await setBtn(pid, i * 2 + 1, 'x' + i);
  const del = (await req('GET', '/api/profiles')).json.profiles.find((p: any) => p.id !== 'main').id;
  check((await req('DELETE', '/api/profiles/' + del)).status === 200, 'apaga o perfil da placa pequena');
  d = await deck(320, 240, 143);
  stt = (await req('GET', '/api/status')).json;
  check(stt.profile.notice?.kind === 'nofit' && stt.profile.notice.items[0].need > 16, 'status traz o aviso de "não cabe"', JSON.stringify(stt.profile.notice));
  check(d.buttons.every((b: any) => !b.label), 'a placa pequena recebe um perfil vazio');
  const use = await req('POST', '/api/profiles/use', { id: 'main' });
  check(use.status === 400 && /crie um perfil novo/.test(use.json.erro) && use.json.nofit.length > 0, 'usar o Principal na placa pequena: erro pedindo perfil novo', JSON.stringify(use.json));
  await deck(1024, 600, 160); const bigBk = (await req('GET', '/api/backup')).json; d = await deck(320, 240, 143);
  const before = JSON.stringify((await req('GET', '/api/config')).json.pages.map((x: any) => x.buttons.map((y: any) => y.label))), nProf = (await req('GET', '/api/profiles')).json.profiles.length;
  r = await imp('', bigBk);
  check(r.status === 400 && /não cabe/.test(r.json.erro) && r.json.nofit.length > 0 && r.json.from.name === 'Principal', 'backup grande demais para a placa: recusado com a lista do que não coube', JSON.stringify(r.json).slice(0, 200));
  check(JSON.stringify((await req('GET', '/api/config')).json.pages.map((x: any) => x.buttons.map((y: any) => y.label))) === before && (await req('GET', '/api/profiles')).json.profiles.length === nProf, 'e nada foi alterado (nem perfil novo)');
  r = await imp('new', bigBk); check(r.status === 400, 'como perfil novo também é recusado quando não cabe');
  check((await req('POST', '/api/profiles/dismiss', {})).status === 200 && (await req('GET', '/api/status')).json.profile.notice === null, 'o aviso pode ser dispensado');

  console.log('\n== criar, renomear e reiniciar');
  const cr = await req('POST', '/api/profiles/create', { name: 'Mesa' }); check(cr.status === 200 && cr.json.id, 'cria um perfil vazio e o usa');
  check((await req('PUT', '/api/profiles/' + cr.json.id, { name: 'Mesa 2' })).status === 200, 'renomeia');
  srv.kill(); await new Promise((r) => srv.once('exit', r)); await start();
  lst = (await req('GET', '/api/profiles')).json; check(lst.active === cr.json.id && lst.profiles.some((p: any) => p.name === 'Mesa 2'), 'depois de reiniciar o servidor, o perfil ativo e os nomes continuam');
}
main().catch((e) => { console.error(e); fails.push(String(e)); }).finally(() => {
  try { srv?.kill(); } catch { /* */ }
  console.log('\n' + '='.repeat(60) + `\n${checks} verificações, ${fails.length} falha(s)`); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); process.exit(fails.length ? 1 : 0);
});
