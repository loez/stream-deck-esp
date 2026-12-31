// Apagar a ESP por inatividade, "Alternar" entre sequências, título com cor/tamanho e a API local com token (com a CLI e o MCP).
// Instância temporária na porta 8871, sem mDNS e sem plugins, em modo de teste. O relógio do servidor é adiantado por um arquivo (só no teste).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lote-')), PORT = 8871, BASE = `http://127.0.0.1:${PORT}`;
const CLOCK = path.join(DIR, 'relogio'), PRE = path.join(DIR, 'relogio.mjs');
fs.writeFileSync(CLOCK, '0');
fs.writeFileSync(PRE, `import fs from 'node:fs'; const real = Date.now.bind(Date), read = fs.readFileSync.bind(fs); Date.now = () => { let o = 0; try { o = Number(read(${JSON.stringify(CLOCK)}, 'utf8')) || 0; } catch {} return real() + o; };`);

let checks = 0; const fails: string[] = [];
const check = (ok: unknown, what: string, detail: unknown = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${JSON.stringify(detail)}`); } };
const section = (t: string) => console.log(`\n== ${t}`);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const env = { ...process.env, DECK_DATA: DIR, DECK_CACHE: path.join(DIR, 'cache'), DECK_PORT: String(PORT), DECK_DRYRUN: '1', DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOHID: '1', DECK_NOFOCUS: '1', DECK_NORES: '1' };
let log = '';
const srv = spawn(process.execPath, ['--import', pathToFileURL(PRE).href, path.join(ROOT, 'src', 'main.ts')], { env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
srv.stdout!.on('data', (d) => { log += d; }); srv.stderr!.on('data', (d) => { log += d; });

const j = async (method: string, route: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ s: number; d: any }> => {
  const r = await fetch(BASE + route, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return { s: r.status, d: await r.json().catch(() => null) };
};

try {
  for (let k = 0; k < 200; k++) { try { await fetch(BASE + '/api/status'); break; } catch { await sleep(50); } }
  const token = fs.readFileSync(path.join(DIR, 'token'), 'utf8').trim(), board = { 'X-Deck': token, 'User-Agent': 'StreamDeckESP' };
  const deck = async (q = '') => (await j('GET', '/api/deck' + q, undefined, board)).d;
  const config = async () => (await j('GET', '/api/config')).d;
  const page = async () => (await config()).pages[0];
  const put = (i: number, b: unknown) => j('PUT', `/api/button/1/${i}`, b);

  section('apagar a tela por inatividade (ESP)');
  let offset = 0;
  const advance = async (s: number) => { for (let left = s; left > 0; left -= 20) { offset += Math.min(20, left) * 1000; fs.writeFileSync(CLOCK, String(offset)); await deck(); } };
  await deck(); await advance(600);
  check((await deck()).off === false, 'padrão: nunca apaga');
  check((await j('POST', '/api/display', { op: 'sleep', value: 1 })).d.sleepMin === 1, 'opção de 1 minuto aceita');
  check((await j('POST', '/api/display', { op: 'sleep', value: 999 })).s === 400, 'valor fora da faixa é recusado');
  await advance(40); check((await deck()).off === false, 'antes do tempo continua acesa');
  await advance(40); check((await deck()).off === true, 'depois de 1 minuto sem toque apaga');
  check((await deck('?woke=1')).off === false, 'o toque que acorda acende');
  await advance(80); check((await deck()).off === true, 'e volta a apagar depois');
  await j('POST', '/api/display', { op: 'on' }); check((await deck()).off === false, '"acender" do computador acende');
  await advance(40); await j('POST', '/api/press/0', {}, board); await advance(40);
  check((await deck()).off === false, 'o toque num botão reinicia a contagem');
  check(JSON.parse(fs.readFileSync(path.join(DIR, 'display.json'), 'utf8')).sleepMin === 1, 'a opção fica gravada');
  srv.send({ power: 'lock-screen' }); await sleep(100); await advance(120);
  check((await deck()).off === true, 'bloqueado com "manter a tela": o apagar por inatividade continua valendo');
  await j('POST', '/api/screensaver', { mode: 'off' }); await j('POST', '/api/display', { op: 'on' });
  check((await deck()).off === true, 'bloqueado com "apagar": manda a opção de bloqueio');
  await j('POST', '/api/screensaver', { mode: 'keep' });
  srv.send({ power: 'unlock-screen' }); await sleep(100);
  check((await deck()).off === false, 'ao desbloquear não apaga na hora');
  await j('POST', '/api/display', { op: 'sleep', value: 0 }); await advance(300);
  check((await deck()).off === false, '"nunca" desliga o apagar');

  section('"Alternar" entre sequências');
  const hot = (keys: string) => ({ type: 'hotkey', keys });
  const seq = (...steps: unknown[]) => ({ type: 'multi', mode: 'seq', steps });
  const cycle = (...steps: unknown[]) => ({ type: 'multi', mode: 'cycle', steps });
  let r = await put(1, { action: cycle(seq({ type: 'delay', ms: 1500 }, hot('a')), seq(hot('b'))) });
  check(r.s === 200, 'sequências dentro do Alternar são aceitas', r.d);
  check((await put(2, { action: seq(seq(hot('a'))) })).s === 400, 'sequência dentro de sequência continua recusada');
  check((await put(2, { action: cycle({ type: 'multi', mode: 'cycle', steps: [hot('a'), hot('b')] }, hot('c')) })).s === 400, 'Alternar dentro de Alternar é recusado');
  let t0 = performance.now(); r = await j('POST', '/api/test/1/1');
  check(r.d.ok && performance.now() - t0 < 1000, 'o toque responde sem esperar a sequência', r.d);
  r = await j('POST', '/api/test/1/1'); check(!r.d.ok && /rodando/.test(r.d.msg), 'toque durante a sequência é recusado', r.d);
  await sleep(1900); r = await j('POST', '/api/test/1/1'); check(r.d.ok && /2\/2/.test(r.d.msg), 'depois ela terminar, o próximo estado', r.d);
  await put(3, { action: cycle(seq({ type: 'delay', ms: 100 }, { type: 'open', path: path.join(DIR, 'nao-existe.txt') }), hot('b')) });
  await j('POST', '/api/test/1/3'); await sleep(500);
  r = await j('POST', '/api/test/1/3'); check(/1\/2/.test(r.d.msg), 'falhou no meio: o botão volta ao mesmo estado', r.d);
  await sleep(300);
  await put(4, { action: cycle(seq({ type: 'command', down: 'echo x' }), hot('b')) });
  r = await j('POST', '/api/test/1/4'); check(!r.d.ok && /comando/i.test(r.d.msg), 'sem permissão, comando dentro da sequência não roda', r.d);
  const bk = (await j('GET', '/api/backup')).d;
  r = await j('POST', '/api/backup', bk); check(r.s === 200 && (await page()).buttons[1].action.steps[0].type === 'multi', 'backup exporta e importa as sequências', r.d);

  section('cor e tamanho do título');
  await put(2, { label: 'Titulo', action: hot('c') });
  const rev = async () => (await deck()).buttons[2];
  const before = await rev();
  await put(2, { titleColor: '#ff0000', titleSize: 'lg' });
  let b5 = (await page()).buttons[2]; check(b5.titleColor === '#ff0000' && b5.titleSize === 'lg', 'cor e tamanho gravados', b5);
  const after = await rev();
  check(before.label === 'Titulo' && after.label === '' && after.img !== before.img, 'na ESP o título estilizado vai desenhado na imagem', [before, after]);
  const red = async () => { const png = PNG.sync.read(Buffer.from(await (await fetch(`${BASE}/api/preview/1/2.png`)).arrayBuffer())); let n = 0; for (let k = 0; k < png.data.length; k += 4) if (png.data[k]! > 200 && png.data[k + 1]! < 60 && png.data[k + 2]! < 60) n++; return n; };
  check(await red() > 20, 'a prévia mostra o título na cor escolhida');
  await put(2, { label: 'Outro' }); b5 = (await page()).buttons[2]; check(b5.titleColor === '#ff0000', 'salvar sem mandar os campos não os perde');
  await put(2, { titleColor: 'vermelho', titleSize: 'gigante' }); b5 = (await page()).buttons[2]; check(!b5.titleColor && !b5.titleSize, 'valores inválidos voltam ao padrão', b5);
  await put(2, { titleColor: '#00ff00', titleSize: 'xl' });
  const bk2 = (await j('GET', '/api/backup')).d; await j('POST', '/api/backup', bk2);
  b5 = (await page()).buttons[2]; check(b5.titleColor === '#00ff00' && b5.titleSize === 'xl', 'vai no backup', b5);
  await put(2, { label: '', action: null, color: null }); b5 = (await page()).buttons[2]; check(!b5.titleColor && !b5.titleSize, 'botão limpo não guarda o estilo', b5);

  section('API local com token');
  const tf = path.join(DIR, 'api-key'), api = fs.readFileSync(tf, 'utf8').trim(), auth = { Authorization: `Bearer ${api}` };
  check(api.length >= 30 && api !== token, 'token próprio, diferente do da placa');
  if (process.platform !== 'win32') check((fs.statSync(tf).mode & 0o777) === 0o600, 'arquivo do token só o dono lê');
  check((await j('GET', '/api/v1/status')).s === 401 && (await j('GET', '/api/v1/status', undefined, { Authorization: `Bearer ${token}` })).s === 401, 'sem token (ou com o da placa): 401');
  check((await j('GET', '/api/v1/status', undefined, { ...auth, Origin: BASE })).s === 403, 'pedido de navegador (Origin): 403');
  r = await j('GET', '/api/v1/status', undefined, auth); check(r.s === 200 && r.d.devices[0].id === 'esp', 'status', r.d);
  await put(6, { label: 'Atalho', action: hot('d') });
  await put(7, { label: 'Comando', action: { type: 'command', down: 'echo segredo-do-comando' } });
  await put(8, { label: 'Casa', action: { type: 'webhook', url: 'http://127.0.0.1:1/x?k=segredo-da-url', method: 'GET' } });
  r = await j('GET', '/api/v1/pages', undefined, auth);
  const listed = JSON.stringify(r.d); check(r.s === 200 && /Atalho/.test(listed) && !/segredo|echo/.test(listed), 'páginas e botões sem o conteúdo das ações', r.d);
  r = await j('POST', '/api/v1/press', { slot: 6 }, auth); check(r.s === 200 && r.d.ok, 'toca um botão', r.d);
  check((await j('POST', '/api/v1/press', { slot: 7 }, auth)).s === 403, 'botão de comando é recusado');
  await put(9, { action: cycle(seq({ type: 'command', down: 'echo x' }), hot('b')) });
  r = await j('POST', '/api/v1/press', { slot: 9 }, auth); check(r.s === 403, 'comando dentro de sequência também', r.d);
  check((await j('POST', '/api/v1/press', { slot: 11 }, auth)).s === 404, 'botão vazio: 404');
  check((await j('POST', '/api/v1/press', { slot: 999 }, auth)).s === 400, 'posição inválida: 400');
  check((await j('POST', '/api/v1/press', { slot: 6, page: 99 }, auth)).s === 404, 'página inexistente: 404');
  check((await j('POST', '/api/v1/press', { slot: 6, device: 'n4' }, auth)).s === 404, 'aparelho ausente: 404');
  r = await j('POST', '/api/v1/page', { page: 'Principal' }, auth); check(r.s === 200 && r.d.page.id === 1, 'troca de página pelo nome', r.d);
  r = await j('POST', '/api/v1/display', { op: 'set', value: 40 }, auth); check(r.s === 200 && r.d.pct === 40, 'brilho', r.d);
  check((await j('POST', '/api/v1/display', { op: 'poweroff' }, auth)).s === 400, 'desligar a placa não faz parte da API');
  for (const route of ['button/1/0', 'commands', 'plugins/install', 'backup']) check((await j('POST', '/api/v1/' + route, { enabled: true }, auth)).s === 404, `não existe /api/v1/${route}`);
  check((await j('PUT', '/api/v1/button/1/0', { action: { type: 'command' } }, auth)).s === 404, 'não dá para editar botões pela API');
  srv.send({ power: 'lock-screen' }); await sleep(100);
  check([200, 423].includes((await j('POST', '/api/v1/press', { slot: 6 }, auth)).s), 'com a tela bloqueada responde conforme a opção do computador');
  srv.send({ power: 'unlock-screen' });
  check(!log.includes(api), 'o token não aparece no log');

  section('CLI e MCP');
  Object.assign(process.env, { DECK_DATA: DIR, DECK_PORT: String(PORT) });
  const { run } = await import('../src/cli.ts');
  const { handle, TOOLS } = await import('../src/mcp.ts');
  const { tokenFiles } = await import('../src/api-client.ts');
  check(((await run(['status'])) as any).devices.length === 1, 'CLI status');
  check(((await run(['press', '6'])) as any).ok === true, 'CLI press');
  check(((await run(['display', 'set', '70'])) as any).pct === 70, 'CLI display set');
  await run(['press', '7']).then(() => check(false, 'CLI recusa comando'), (e) => check(/command/.test(e.message), 'CLI repassa a recusa de comando', e.message));
  await run(['xyz']).then(() => check(false, 'CLI ajuda'), (e) => check(/Usage/.test(e.message), 'CLI: comando desconhecido mostra a ajuda'));
  check(tokenFiles({}, 'darwin', '/h')[0]!.includes('Stream Deck ESP') && tokenFiles({ DECK_DATA: DIR })[0] === tf, 'CLI acha o token do app instalado ou de DECK_DATA');
  let m: any = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }); check(m.result.serverInfo.name === 'stream-deck-esp', 'MCP initialize');
  check(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }) === null, 'MCP: notificação sem resposta');
  m = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }); check(m.result.tools.length === TOOLS.length && TOOLS.length === 5, 'MCP tools/list');
  m = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'deck_press', arguments: { slot: 6 } } }); check(!m.result.isError && /"ok":true/.test(m.result.content[0].text), 'MCP deck_press', m);
  m = await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'deck_press', arguments: { slot: 7 } } }); check(m.result.isError === true, 'MCP recusa botão de comando', m);
  m = await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'nada' } }); check(m.error.code === -32602, 'MCP: ferramenta desconhecida');
  const mcp = spawn(process.execPath, [path.join(ROOT, 'src', 'mcp.ts')], { env, stdio: ['pipe', 'pipe', 'ignore'] });
  let out = ''; mcp.stdout!.on('data', (d) => { out += d; });
  mcp.stdin!.end(JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'deck_status' } }) + '\n');
  await new Promise((res) => mcp.on('exit', res)); check(/"id":9/.test(out) && /devices/.test(out), 'MCP por stdio', out);
} catch (e) { fails.push(String(e)); console.log(e, log.slice(-2000)); }
finally {
  srv.kill(); await new Promise((r) => (srv.exitCode !== null ? r(null) : srv.once('exit', r)));
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(`\n${checks - fails.length}/${checks} verificações passaram`);
process.exit(fails.length ? 1 : 0);
