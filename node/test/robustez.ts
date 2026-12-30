// Perda de dados e segurança: arquivos corrompidos, limpeza de imagens, backup "sem segredos", cópias da importação, aviso de pareamento e tela bloqueada.
// Instância temporária na porta 8879, sem mDNS, sem plugins, em modo de teste (DRYRUN). Roda em macOS, Windows e Linux.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { PNG as PngLib } from 'pngjs';
import { ROOT } from '../src/env.ts';

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const section = (t: string) => console.log(`\n== ${t}`);
const PORT = 8879, TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-rob-')), DATA = path.join(TMP, 'data'), UP = path.join(DATA, 'uploads');
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any; text: string }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
    const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { const text = Buffer.concat(ch).toString('utf8'); let j: any; try { j = JSON.parse(text); } catch { /* */ } resolve({ status: res.statusCode || 0, json: j, text }); });
  });
  r.on('error', reject); r.end(b);
});
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let srv: ChildProcess | null = null;
async function start(): Promise<void> {
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_DRYRUN: '1', DECK_NORES: '1' }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  for (let i = 0; i < 100; i++) { try { await req('GET', '/api/config'); return; } catch { await sleep(150); } }
  throw new Error('servidor não subiu');
}
const stop = (): Promise<void> => new Promise((r) => { if (!srv) return r(); srv.once('exit', () => r()); srv.kill(); srv = null; });
const config = async () => (await req('GET', '/api/config')).json;
const actions = async () => (await config()).pages.flatMap((p: any) => p.buttons).filter((b: any) => b.action).length;
const status = async () => (await req('GET', '/api/status')).json;
const truncate = (f: string) => { const s = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, s.slice(0, s.length >> 1)); };
const quarantined = (dir: string, name: string) => fs.readdirSync(dir).filter((f) => f.startsWith(name + '.corrompido-'));

async function main() {
  section('app');
  check(spawnSync(process.execPath, ['--check', path.join(ROOT, '..', 'app', 'main.cjs')]).status === 0, 'app/main.cjs tem sintaxe válida');
  const im = new PngLib({ width: 8, height: 8 }); im.data.fill(200); const PNG = PngLib.sync.write(im);
  await start();
  section('config.json corrompido');
  await req('PUT', '/api/button/1/0', { label: 'Um', action: { type: 'hotkey', keys: 'cmd+c' } });
  await req('PUT', '/api/button/1/1', { label: 'Dois', action: { type: 'text', text: 'SEG-TEXTO' } });
  const cfgFile = path.join(DATA, 'config.json');
  check(fs.existsSync(cfgFile + '.bak'), 'existe cópia da última gravação boa');
  await stop(); truncate(cfgFile); const broken = fs.readFileSync(cfgFile, 'utf8'); await start();
  check(await actions() === 2, 'volta à última gravação boa, com os dois botões');
  check(quarantined(DATA, 'config.json').length === 1 && fs.readFileSync(path.join(DATA, quarantined(DATA, 'config.json')[0]!), 'utf8') === broken, 'o arquivo corrompido fica guardado, intacto');
  check((await status()).recoveries?.[0]?.from === 'bak', 'a página é avisada');
  check((await req('POST', '/api/notices/dismiss', {})).status === 200 && (await status()).recoveries.length === 0, 'o aviso pode ser dispensado');
  await stop(); truncate(cfgFile); fs.rmSync(cfgFile + '.bak'); await start();
  check(await actions() === 0 && quarantined(DATA, 'config.json').length === 2 && (await status()).recoveries[0].from === 'default', 'sem cópia boa: começa do zero, mas o original continua no disco');
  await stop(); for (const f of quarantined(DATA, 'config.json')) fs.rmSync(path.join(DATA, f)); await start();

  section('perfil corrompido não faz a importação apagar imagens');
  check((await req('POST', '/api/button/1/2/image', PNG, { 'Content-Type': 'image/png' })).json?.ok === true, 'imagem no perfil Principal');
  const img = (await config()).pages[0].buttons[2].image as string;
  const made = await req('POST', '/api/profiles/create', { name: 'Outro' }); check(made.status === 200, 'segundo perfil criado', made.text);
  const other = (await req('GET', '/api/profiles')).json.profiles.find((p: any) => p.name === 'Outro');
  await req('POST', '/api/profiles/use', { id: other.id });
  check((await req('GET', '/api/profiles')).json.active === other.id, 'o segundo perfil está em uso');
  await stop(); truncate(cfgFile); fs.rmSync(cfgFile + '.bak', { force: true }); await start();
  const bk = (await req('GET', '/api/backup')).text;
  check((await req('POST', '/api/backup', bk)).json?.ok === true, 'importação no perfil em uso');
  check(fs.existsSync(path.join(UP, img)), 'a imagem do perfil ilegível continua no disco');

  section('profiles.json corrompido');
  await stop(); const reg = path.join(DATA, 'profiles.json'); truncate(reg); await start();
  check((await req('GET', '/api/profiles')).json.profiles.length === 2 && quarantined(DATA, 'profiles.json').length === 1, 'volta a lista pela cópia; o original fica guardado');
  await stop(); truncate(reg); fs.rmSync(reg + '.bak'); await start();
  check((await req('GET', '/api/profiles')).json.profiles.some((p: any) => p.id === other.id), 'sem cópia: a lista é refeita pelas pastas em profiles/');
  await stop(); fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); await start();

  section('backup sem segredos');
  const hook = { type: 'webhook', url: 'http://SEG-USUARIO:SEG-SENHA@ha.local/api/x?token=SEG-QUERY&luz=sala', method: 'POST', body: '{"a":1}', headers: 'X-Auth-Token: SEG-CAB\nX-Meu-Secret: SEG-CAB2\nAccept: text/plain' };
  await req('PUT', '/api/button/1/0', { label: 'Hook', action: hook });
  const clean = (await req('GET', '/api/backup')).text, full = (await req('GET', '/api/backup?secrets=1')).text;
  check(!/SEG-/.test(clean), 'usuário/senha e chave na URL e cabeçalhos secretos ficam de fora', clean.match(/SEG-[A-Z0-9-]+/g)?.join(' '));
  const a = JSON.parse(clean).config.pages[0].buttons[0].action;
  check(a.url === 'http://ha.local/api/x?luz=sala' && a.headers === 'Accept: text/plain' && a.body === '{"a":1}', 'o resto da ação fica', JSON.stringify(a));
  check(['SEG-USUARIO', 'SEG-QUERY', 'SEG-CAB2'].every((x) => full.includes(x)), 'com ?secrets=1 tudo vai junto');

  section('cópias antes da importação');
  const bdir = path.join(DATA, 'backups'); fs.mkdirSync(bdir, { recursive: true }); fs.writeFileSync(path.join(bdir, 'antes-da-importacao-1700000000000.json'), '{}');
  for (let i = 0; i < 7; i++) { await req('POST', '/api/backup', full); await sleep(10); }
  const copies = fs.readdirSync(bdir);
  check(copies.filter((f) => f.endsWith('-auto.json')).length === 5, 'só as 5 últimas ficam', copies.join(' '));
  check(copies.includes('antes-da-importacao-1700000000000.json'), 'cópias de versões anteriores não são apagadas');
  if (process.platform !== 'win32') check(copies.every((f) => (fs.statSync(path.join(bdir, f)).mode & 0o077) === 0), 'só o dono lê');

  section('pareamento');
  await req('POST', '/api/pairing/start');
  check((await req('POST', '/api/pair', '', { 'User-Agent': 'StreamDeckESP/1' })).json?.token?.length >= 20, 'a placa recebe a chave na janela');
  check((await status()).paired === '127.0.0.1', 'a página mostra quem recebeu a chave');

  section('tela bloqueada');
  const token = fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim();
  await req('PUT', '/api/button/1/0', { label: 'k', action: { type: 'hotkey', keys: 'cmd+c' } });
  const press = () => req('POST', '/api/press/0', undefined, { 'X-Deck': token });
  const power = async (p: string) => { srv!.send({ power: p }); await sleep(250); };
  await power('lock-screen');
  const r = await press(); check(r.status === 423 && r.json.ok === false, 'por padrão, bloqueado: o toque é recusado (como no N4 e no D200)', r.text);
  check((await req('POST', '/api/swipe/next', undefined, { 'X-Deck': token })).status === 423, 'deslizar também é ignorado');
  check((await req('POST', '/api/lock-policy', '{"ignore":false}', { 'Content-Type': 'text/plain' })).status === 400, 'a opção só muda por JSON');
  check((await req('POST', '/api/lock-policy', { ignore: false })).json?.ignore === false && (await press()).status === 200, 'desligando a opção, a placa age mesmo bloqueada');
  await req('POST', '/api/lock-policy', { ignore: true });
  await power('unlock-screen');
  check((await press()).status === 200, 'desbloqueado: volta a agir');

  section('firmware antigo e modo autônomo');
  const poll = (cap: string) => req('GET', `/api/deck?w=320&h=240&ppi=143&cap=${cap}`, undefined, { 'X-Deck': token });
  const old = async () => (await req('GET', '/api/standalone')).json.oldFirmware;
  await req('PUT', '/api/button/1/0', { label: '', action: null });
  check((await req('POST', '/api/merge/1', { slot: 0, c: 4, r: 2 })).json?.ok === true, 'botão juntado na tela toda');
  await req('PUT', '/api/button/1/0', { label: 'Hook', action: { type: 'webhook', url: 'http://ha.local/x' } });
  await req('POST', '/api/standalone', { enabled: true, page: 1 });
  await poll('tiles,anim,slide');
  check(await old() === true, 'sem "saimg" e imagem acima de 64 KB: a página pede para atualizar o firmware');
  await poll('tiles,anim,slide,saimg');
  check(await old() === false, 'firmware novo: sem aviso');
  await req('PUT', '/api/button/1/0', { label: '', action: null }); await req('POST', '/api/unmerge/1/0', {});
  await poll('tiles,anim,slide');
  check(await old() === false, 'firmware antigo com imagens pequenas: sem aviso');

  section('recuperação interrompida: config.json sumido com .bak ao lado');
  await req('PUT', '/api/button/1/0', { label: 'fica', action: null });
  await stop();
  fs.rmSync(path.join(DATA, 'config.json'));
  await start();
  const back = await req('GET', '/api/config');
  check(back.text.includes('"fica"') && fs.existsSync(path.join(DATA, 'config.json')), 'os botões voltam do .bak (não abre vazio)');
}

main().catch((e) => { console.error(e); fails.push('erro: ' + e); }).finally(async () => {
  await stop(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log(`\n${'='.repeat(60)}\n${checks} verificações, ${fails.length} falha(s)`); process.exit(fails.length ? 1 : 0);
});
