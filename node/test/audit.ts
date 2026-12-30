// Correções da auditoria da 1.7.1: pedidos que derrubavam ou davam 500, GIFs pesados (limites e decodificação fora da linha principal), fechar app no Linux,
// Squirrel no Windows, acentos no macOS, carrossel na placa, encerramento por IPC, extensão. Pastas temporárias, porta 8891, DECK_DRYRUN. AUDIT_HTTP=1: só o HTTP.
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { GifWriter } from 'omggif';

const HERE = path.resolve(import.meta.dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-audit-')), DATA = path.join(TMP, 'data'), PORT = 8891, TOKEN = 'audit-test-token-0123456789abcdefghij';
const BOARD = { 'User-Agent': 'StreamDeckESP/1', 'X-Deck': TOKEN };
const ENV = { ...process.env, DECK_DATA: DATA, DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_DRYRUN: '1' };
Object.assign(process.env, ENV);
let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail: unknown = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); } };
const section = (t: string) => console.log(`\n== ${t}`);
type Resp = { status: number; json: any };
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Resp> => new Promise((resolve) => {
  const b = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length) } : {}), ...headers } }, (res) => {
    const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { let j: any; try { j = JSON.parse(Buffer.concat(ch).toString('utf8')); } catch { /* binário */ } resolve({ status: res.statusCode || 0, json: j }); });
  });
  r.on('error', () => resolve({ status: 0, json: null })); r.end(b);
});
/** Pedido cru: caminhos que o http.request não deixa mandar. */
const raw = (line: string): Promise<string> => new Promise((resolve) => {
  let out = ''; const s = net.connect(PORT, '127.0.0.1', () => s.write(`${line}\r\nHost: localhost:${PORT}\r\nConnection: close\r\n\r\n`));
  s.on('data', (d) => (out += d)); s.on('close', () => resolve(out.split('\r\n')[0] ?? '')); s.on('error', () => resolve(''));
});
let srv!: ChildProcess, log = '';
async function start(ipc = false): Promise<void> {
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: HERE, env: ENV, stdio: ['ignore', 'pipe', 'pipe', ...(ipc ? ['ipc' as const] : [])] });
  for (const s of [srv.stdout!, srv.stderr!]) s.on('data', (d) => (log += d));
  for (let k = 0; k < 100; k++) { if ((await req('GET', '/api/config')).status === 200) return; await new Promise((r) => setTimeout(r, 150)); }
  throw new Error('servidor não subiu\n' + log);
}
const stop = () => new Promise<void>((r) => { if (srv.exitCode !== null) return r(); srv.once('exit', () => r()); srv.kill('SIGKILL'); });
const gif = (w: number, h: number, n: number): Buffer => {
  const buf = Buffer.alloc(Math.min(60_000_000, w * h * n * 2 + 4096)), g = new GifWriter(buf, w, h, { palette: [0, 0xff0000, 0x00ff00, 0x0000ff] }), px = new Uint8Array(w * h);
  for (let i = 0; i < n; i++) { px.fill(1 + (i % 3)); g.addFrame(0, 0, w, h, px, { delay: 10 }); }
  return Buffer.from(buf.subarray(0, g.end()));
};
/** Maior tempo de resposta do /api/status enquanto `work` roda. */
async function latencyDuring<T>(work: Promise<T>): Promise<{ r: T; worst: number }> {
  let done = false, worst = 0; void work.finally(() => { done = true; });
  while (!done) { const t = Date.now(); await req('GET', '/api/status'); worst = Math.max(worst, Date.now() - t); await new Promise((r) => setTimeout(r, 40)); }
  return { r: await work, worst };
}
const alive = async () => (await req('GET', '/api/status')).status === 200;

async function httpTests() {
  fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, 'token'), TOKEN, { mode: 0o600 });
  await start();
  section('pedidos malformados não derrubam nem dão erro interno');
  for (const line of ['GET // HTTP/1.1', 'GET //%zz HTTP/1.1', 'GET http:// HTTP/1.1', 'OPTIONS * HTTP/1.1', 'POST // HTTP/1.1']) {
    const st = await raw(line); check(/ (400|403|404) /.test(st) && await alive(), `"${line}" é recusado e o servidor continua de pé`, st || 'sem resposta');
    if (!(await alive())) await start();
  }
  let r = await req('POST', '/api/button/1/0/icon', 'null'); check(r.status === 400, 'corpo "null": 400', r);
  r = await req('DELETE', '/api/profiles/%E0%A4'); check(r.status === 400, '% malformado: 400', r);
  r = await req('POST', '/api/button/1/0/image', Buffer.alloc(26_500_000)); check(r.status === 413 && /25 MB/.test(r.json?.erro), 'imagem acima de 26 MB: 413 com o limite', r);
  const token = (await req('GET', '/api/notify/token')).json.token;
  r = await req('POST', '/api/notify', { title: 'x' }, { Host: `[::1]:${PORT}`, 'X-Deck-Notify': token, 'Content-Type': 'application/json' }); check(r.status === 200, 'aviso com Host [::1]:porta é aceito', r);

  section('GIF: limites de tamanho, dimensões, quadros e pixels');
  const small = gif(20, 20, 3);
  r = await req('POST', '/api/button/1/0/image', Buffer.concat([small, Buffer.alloc(10_100_000)])); check(r.status === 400 && /10 MB/.test(r.json?.erro), 'mais de 10 MB: recusado mostrando o limite', r);
  r = await req('POST', '/api/button/1/0/image', gif(2100, 8, 1)); check(r.status === 400 && /2048/.test(r.json?.erro), 'lado acima de 2048: recusado', r);
  r = await req('POST', '/api/button/1/0/image', gif(4, 4, 601)); check(r.status === 400 && /600/.test(r.json?.erro), 'mais de 600 quadros: recusado', r);
  r = await req('POST', '/api/button/1/0/image', gif(2000, 2000, 26)); check(r.status === 400 && /100 milhões/.test(r.json?.erro), 'pixels demais (poucos bytes): recusado', r);
  r = await req('POST', '/api/background', gif(2000, 2000, 26), { 'Content-Type': 'application/octet-stream' }); check(r.status === 400 && /100 milhões/.test(r.json?.erro), 'o mesmo no fundo', r);
  await req('PUT', '/api/settings', { lang: 'en' });
  r = await req('POST', '/api/button/1/0/image', gif(2100, 8, 1)); check(/too large/.test(r.json?.erro), 'a mensagem sai traduzida', r);
  await req('PUT', '/api/settings', { lang: 'pt' });

  section('GIF pesado dentro do limite não trava o servidor');
  const { r: up, worst } = await latencyDuring(req('POST', '/api/button/1/0/image', gif(2000, 2000, 24)));
  check(up.status === 200 && worst < 1000, `envio aceito e /api/status continuou respondendo (pior: ${worst} ms)`, up);
  const deck = () => req('GET', '/api/deck?cap=tiles,anim&fill=1000000', undefined, BOARD);
  check((await deck()).json.buttons[0].anim?.n > 1, 'a animação já sai pronta depois do envio');

  section('GIF acima dos limites já salvo: fica no disco, aparece parado');
  const name = (await req('GET', '/api/config')).json.pages[0].buttons[0].image as string, file = path.join(DATA, 'uploads', name), heavy = gif(2000, 2000, 40);
  fs.writeFileSync(file, heavy);
  const d = await latencyDuring(deck());
  check(d.r.status === 200 && d.r.json.buttons[0].anim === undefined && d.worst < 1000, `sem animação e sem travar (pior: ${d.worst} ms)`, d.r.json?.buttons?.[0]);
  check(fs.readFileSync(file).equals(heavy) && (await req('GET', '/api/preview/1/0.png')).status === 200, 'arquivo intacto e prévia do 1º quadro');
  const backup = (await req('GET', '/api/backup')).json;
  r = await req('POST', '/api/backup', backup, { 'Content-Type': 'application/json' }); check(r.status === 200 && r.json.large === 1, 'backup com GIF pesado importa sem perder o arquivo e avisa', r);

  section('encerramento pedido pelo app (IPC, como no Windows)');
  await stop(); await start(true);
  const code = await new Promise<number | null>((res) => { const t = setTimeout(() => res(null), 4000); srv.once('exit', (c) => { clearTimeout(t); res(c); }); srv.send({ quit: true }, () => {}); });
  check(code === 0, '{ quit: true } encerra o servidor com código 0', String(code));
}

async function unitTests() {
  const { quitCommand } = await import('../src/platform/linux.ts');
  const { squirrelExe } = await import('../src/platform/win.ts');
  const { UTF8 } = await import('../src/platform/mac.ts');
  const { renameRetry } = await import('../src/safe-file.ts');
  const { parseVideo } = await import('../src/background.ts');

  section('Linux: fechar um app não mata os processos de outros');
  const eq = (exec: string, want: unknown) => check(JSON.stringify(quitCommand(exec)) === JSON.stringify(want), `${exec} -> ${JSON.stringify(want)}`, quitCommand(exec));
  eq('/usr/bin/firefox %u', ['pkill', '-TERM', '-x', 'firefox']);
  eq('env BAMF=1 /snap/bin/foo %U', ['pkill', '-TERM', '-x', 'foo']);
  eq('python3 /opt/app/main.py %F', ['pkill', '-TERM', '-f', '^([^ ]*/)?python3( [^ ]+)* /opt/app/main\\.py( |$)']);
  eq('java -Xmx1g -jar /opt/x.jar', ['pkill', '-TERM', '-f', '^([^ ]*/)?java( [^ ]+)* -jar /opt/x\\.jar( |$)']);
  eq('flatpak run --branch=stable --command=spotify com.spotify.Client @@u %U @@', ['flatpak', 'kill', 'com.spotify.Client']);
  for (const x of ['sh -c "exec /opt/a"', 'bash', 'gtk-launch foo', 'python3 main.py', 'snap run foo', 'env -u X python3']) eq(x, null);
  const re = new RegExp((quitCommand('python3 /opt/app/main.py') as string[])[3]!);
  check(re.test('/usr/bin/python3 -u /opt/app/main.py --x') && !re.test('python3 /opt/other/main.py') && !re.test('python3 /opt/app/main.pyc'), 'o padrão casa só com o programa certo');

  section('Windows: Squirrel (Discord, Slack)');
  check(squirrelExe('C:\\Users\\u\\AppData\\Local\\Discord\\Update.exe', '--processStart Discord.exe') === 'Discord.exe', 'o programa vem do --processStart');
  check(squirrelExe('C:\\x\\Update.exe', '--processStartAndWait="slack.exe"') === 'slack.exe', 'com aspas');
  check(squirrelExe('C:\\x\\chrome.exe', '--processStart a.exe') === 'C:\\x\\chrome.exe' && squirrelExe('C:\\x\\Update.exe', '') === 'C:\\x\\Update.exe', 'outros atalhos ficam como estão');

  section('macOS: acentos na área de transferência sem LANG');
  if (process.platform === 'darwin') {
    const r = await new Promise<string>((res) => { let o = ''; const p = spawn(UTF8[0]!, [...UTF8.slice(1), 'locale', 'charmap'], { env: { PATH: process.env.PATH, LC_ALL: 'C' } }); p.stdout.on('data', (d) => (o += d)); p.on('close', () => res(o.trim())); });
    check(r === 'UTF-8', 'pbcopy/pbpaste rodam com localidade UTF-8 mesmo num ambiente sem LANG', r);
  }

  section('gravação: antivírus segurando o arquivo');
  let tries = 0; renameRetry('a', 'b', () => { if (++tries < 3) throw Object.assign(new Error('x'), { code: 'EPERM' }); }); check(tries === 3, 'EPERM passageiro: tenta de novo');
  let threw = false; try { renameRetry('a', 'b', () => { throw Object.assign(new Error('x'), { code: 'ENOSPC' }); }); } catch { threw = true; } check(threw, 'outro erro não é repetido');

  section('vídeo de fundo: cada quadro tem tamanho limitado');
  const jpg = (w: number, h: number) => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xff, 0xd9]);
  const video = (f: Buffer) => { const h = Buffer.alloc(12), len = Buffer.alloc(4); h.write('DKBG'); h.writeUInt16BE(800, 4); h.writeUInt16BE(480, 6); h.writeUInt16BE(1, 8); h.writeUInt16BE(83, 10); len.writeUInt32BE(f.length); return Buffer.concat([h, len, f]); };
  const bad = (f: Buffer) => { try { parseVideo(video(f)); return false; } catch { return true; } };
  check(!bad(jpg(800, 480)) && bad(jpg(8192, 8192)), 'JPEG 8192x8192 dentro de um vídeo "800x480" é recusado');

  section('carrossel: toque logo depois da troca automática vale o item que estava na tela');
  const { Store, emptyButton } = await import('../src/config.ts');
  const items = await import('../src/items.ts');
  const dir = fs.mkdtempSync(path.join(TMP, 'car-')), store = new Store(path.join(dir, 'config.json'), path.join(dir, 'settings.json'));
  const pid = store.cfg.current, b = store.getButton(pid, 0)!;
  Object.assign(b, emptyButton(), { action: { type: 'widget', kind: 'clock' }, car: { extra: [{ action: { type: 'widget', kind: 'date' }, label: '' }], switch: 'none', every: 5 } });
  const flip = (t: number) => { items.setVisible(b, 0); items.rotate(store, pid, 0, t, true); };
  const at = (seen: number | null, press: number) => { flip(1000); if (seen !== null) items.boardSaw(b, seen); items.unrotateIfUnseen(store, pid, 0, press); return items.visibleIndex(b); };
  check(at(null, 1800) === 0, 'a placa ainda não buscou a imagem nova: executa o anterior');
  check(at(1900, 2000) === 0, 'acabou de buscar: ainda o anterior');
  check(at(1500, 2500) === 1, 'já mostrava o novo há um tempo: executa o novo');
  check(at(null, 4500) === 1, 'sem busca há mais de 3 s: o novo');
  items.setVisible(b, 0); items.rotate(store, pid, 0, 1000); items.unrotateIfUnseen(store, pid, 0, 1100); check(items.visibleIndex(b) === 1, 'troca feita por toque não é desfeita');

  section('extensão: só repassa o aviso de site com permissão de notificar');
  const relay = fs.readFileSync(path.join(HERE, '..', 'extension', 'content-relay.js'), 'utf8');
  for (const [perm, want] of [['denied', 0], ['default', 0], ['granted', 1]] as const) {
    let sent = 0, on: (e: unknown) => void = () => {};
    const window = { addEventListener: (_: string, f: (e: unknown) => void) => { on = f; } };
    vm.runInNewContext(relay, { window, location: { hostname: 'x' }, Notification: { permission: perm }, chrome: { runtime: { sendMessage: () => { sent++; } } } });
    on({ source: window, data: { __deckNotify: 1, title: 't' } });
    check(sent === want, `permissão "${perm}": ${want ? 'repassa' : 'ignora'}`);
  }
}

try { if (!process.env.AUDIT_HTTP) await unitTests(); await httpTests(); }
catch (e) { fails.push('erro no teste'); console.log(e); }
finally { if (srv) await stop(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
console.log(`\n${'='.repeat(60)}\n${checks} verificações, ${fails.length} falha(s)`); fails.forEach((f) => console.log(' -', f));
process.exit(fails.length ? 1 : 0);
