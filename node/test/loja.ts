// Loja de plugins, de ponta a ponta: o gerador (tools/loja.mjs) sobre um repositório git temporário e o app instalando de um GitHub falso (DECK_STORE_URL).
// Instâncias temporárias (porta 8872, plugins 3972, loja 8972); nada sai do computador.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-loja-test-')), DATA = path.join(TMP, 'data'), PLUG = path.join(TMP, 'plugins'), REPO = path.join(TMP, 'repo'), OUT = path.join(TMP, 'out');
// o host também é usado direto (desfazer): as pastas precisam valer antes de importar o código
process.env.DECK_DATA = path.join(TMP, 'data-unit'); process.env.DECK_PLUGINS_DIR = path.join(TMP, 'plugins-unit');
const { ROOT } = await import('../src/env.ts');
const { storeSource, allowedUrl, checkStoreZip, parseIndex, officialOrigin } = await import('../src/loja.ts');
const { PluginHost } = await import('../src/plugins.ts');

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const section = (t: string) => console.log(`\n== ${t}`);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const until = async (fn: () => Promise<boolean>, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch { /* ainda não */ } await sleep(100); } return false; };
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const GEN = path.join(ROOT, '..', 'tools', 'loja.mjs');

/** .zip "stored" mínimo, para montar pacotes que o gerador nunca faria. */
function makeZip(files: [string, string, number?][]): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = []; let off = 0;
  for (const [name, content, mode] of files) {
    const nb = Buffer.from(name), data = Buffer.from(content), crc = zlib.crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(0x0314, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(((mode ?? 0o100644) << 16) >>> 0, 38); ch.writeUInt32LE(off, 42);
    parts.push(lh, nb, data); central.push(ch, nb); off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

// ---------- repositório git temporário ----------
const git = (...a: string[]) => execFileSync('git', ['-C', REPO, '-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }).trim();
const write = (rel: string, content: string) => { fs.mkdirSync(path.dirname(path.join(REPO, rel)), { recursive: true }); fs.writeFileSync(path.join(REPO, rel), content); };
const commit = (msg: string) => { git('add', '-A'); git('commit', '-q', '-m', msg); };
const manifest = (id: string, name: string, version: string, extra: Record<string, unknown> = {}) => JSON.stringify({ id, name, version, description: 'Plugin de teste <b>&"</b>', icon: 'icon.svg', main: 'plugin/app.js', minApp: '1.13.0', systems: ['darwin', 'win32', 'linux'], status: 'stable', actions: [{ id: id + '.a', name: 'Ação', states: [] }], locales: { en: { [name]: name + ' EN' } }, ...extra }, null, 2) + '\n';
function addPlugin(dir: string, id: string, name: string, version = '1.0.0', extra: Record<string, unknown> = {}) {
  const base = `plugins-proprios/${dir}/`;
  write(base + 'plugin.json', manifest(id, name, version, extra));
  write(base + 'plugin/app.js', 'setInterval(() => {}, 1000); // ' + version);
  write(base + 'icon.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>'); write(base + 'LICENSE', 'MIT'); write(base + 'README.md', 'oi');
}
/** Roda o gerador como o workflow: com o índice e os arquivos "já publicados". */
const published = new Map<string, Buffer>(); let index: any = null, indexText = '';
function generate(publish = true): { ok: boolean; out: string; index: any; zips: string[] } {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const prev = path.join(TMP, 'anterior.json'), assets = path.join(TMP, 'assets.json');
  if (indexText) fs.writeFileSync(prev, indexText); else fs.rmSync(prev, { force: true });
  fs.writeFileSync(assets, JSON.stringify([...published].map(([name, data]) => ({ name, digest: 'sha256:' + sha(data) }))));
  const r = spawnSync(process.execPath, [GEN, '--repo', REPO, '--out', OUT, '--previous', prev, '--assets', assets], { encoding: 'utf8' });
  if (r.status !== 0) return { ok: false, out: r.stdout + r.stderr, index: null, zips: [] };
  const text = fs.readFileSync(path.join(OUT, 'index.json'), 'utf8'), zips = fs.readdirSync(path.join(OUT, 'zips')).sort();
  const ix = JSON.parse(text);
  if (publish) { for (const z of zips) published.set(z, fs.readFileSync(path.join(OUT, 'zips', z))); indexText = text; index = ix; }
  return { ok: true, out: r.stdout, index: ix, zips };
}
const entry = (id: string) => index.plugins.find((p: any) => p.id === id);

// ---------- GitHub falso ----------
const GH = 8972, PORT = 8872;
let override: { index?: string | null; zips: Map<string, Buffer>; redirect?: string } = { zips: new Map() };
const gh = http.createServer((q, s) => {
  const url = q.url ?? '';
  if (url === '/index.json') { const body = override.index !== undefined ? override.index : indexText; if (!body) { s.writeHead(404); return s.end(); } s.writeHead(200); return s.end(body); }
  const rel = /^\/releases\/(.+)$/.exec(url)?.[1];
  if (rel) { s.writeHead(302, { Location: override.redirect ?? `/blob/${rel}` }); return s.end(); }   // como o GitHub: a Release redireciona
  const name = decodeURIComponent(/^\/blob\/(.+)$/.exec(url)?.[1] ?? ''), data = override.zips.get(name) ?? published.get(name);
  if (!data) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'Content-Length': data.length }); s.end(data);
});
const listen = () => new Promise<void>((r) => gh.listen(GH, '127.0.0.1', () => r()));
const close = () => new Promise<void>((r) => { gh.closeAllConnections(); gh.close(() => r()); });

// ---------- app ----------
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => { const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { let j: any; try { j = JSON.parse(Buffer.concat(ch).toString('utf8')); } catch { /* */ } resolve({ status: res.statusCode ?? 0, json: j }); }); });
  r.on('error', reject); r.end(b);
});
const view = async (reuse = false) => (await req('GET', '/api/store' + (reuse ? '?cache=1' : ''))).json;
const item = async (id: string) => (await view()).plugins.find((p: any) => p.id === id);
const install = (id: string, confirm?: boolean) => req('POST', '/api/store/install', { id, ...(confirm ? { confirm } : {}) });
const installed = async (id: string) => (await req('GET', '/api/plugins')).json.plugins.find((p: any) => p.uuid === id);
const read = (...p: string[]) => fs.readFileSync(path.join(PLUG, ...p), 'utf8');
const leftovers = () => fs.readdirSync(PLUG).filter((d) => d.startsWith('.loja-'));
let srv: ChildProcess | undefined;
async function startApp(appVersion = '1.14.0') {
  srv?.kill(); await sleep(300);
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_PLUGINS_DIR: PLUG, DECK_PORT: String(PORT), DECK_PLUGIN_PORT: '3972', DECK_ULANZI_DIR: path.join(TMP, 'sem-ulanzi'), DECK_NOMDNS: '1', DECK_NOFOCUS: '1', DECK_NORES: '1', DECK_DRYRUN: '1', DECK_STORE_URL: `http://127.0.0.1:${GH}`, DECK_APP_VERSION: appVersion }, stdio: 'ignore' });
  if (!await until(async () => (await req('GET', '/api/config')).status === 200, 15000)) throw new Error('servidor de teste não subiu');
}

async function main() {
  fs.mkdirSync(REPO, { recursive: true }); fs.mkdirSync(PLUG, { recursive: true });
  git('init', '-q'); write('.gitignore', '*.bin\n');
  addPlugin('a.deckplugin', 'com.t.a', 'Alfa', '1.0.0', { needs: 'Nada demais', notice: 'Aviso <script>' }); addPlugin('b.deckplugin', 'com.t.b', 'Beta'); commit('um');

  section('gerador');
  write('plugins-proprios/a.deckplugin/nao-rastreado.txt', 'x');
  let g = generate(); fs.rmSync(path.join(REPO, 'plugins-proprios/a.deckplugin/nao-rastreado.txt'));
  check(g.ok && g.zips.join() === 'a.deckplugin-1.0.0.zip,b.deckplugin-1.0.0.zip', 'um .zip por plugin, com <pasta>-<versão>.zip', g.out);
  const a = entry('com.t.a');
  check(a.dir === 'a.deckplugin' && a.minApp === '1.13.0' && a.status === 'stable' && a.needs === 'Nada demais' && a.notice === 'Aviso <script>' && a.i18n.en.name === 'Alfa EN' && a.icon.startsWith('data:image/svg+xml;base64,') && /^[0-9a-f]{40}$/.test(a.tree) && index.schema === 1 && /^[0-9a-f]{40}$/.test(index.commit), 'o índice tem os campos esperados', JSON.stringify(a));
  const zipA = published.get(a.zip)!;
  check(sha(zipA) === a.sha256 && zipA.length === a.size && !zipA.includes('nao-rastreado'), 'SHA-256 e tamanho conferem; arquivo fora do git não entra');
  checkStoreZip(zipA, 'a.deckplugin'); check(true, 'o pacote passa na conferência do app');
  check(parseIndex(JSON.parse(indexText)).length === 2, 'o app aceita o índice do gerador');
  const firstText = indexText; published.clear(); indexText = ''; g = generate();
  check(published.get(a.zip)!.equals(zipA), '.zip determinístico: gerar de novo dá os mesmos bytes');
  indexText = firstText; g = generate();
  check(g.ok && !g.zips.length && indexText === firstText, 'sem mudanças: índice igual byte a byte e nada a enviar', g.out);

  write('plugins-proprios/b.deckplugin/config.json', '{"token":"x"}'); commit('segredo');
  g = generate(); check(!g.ok && /segredo/.test(g.out), 'config.json versionado: falha', g.out);
  git('rm', '-q', 'plugins-proprios/b.deckplugin/config.json'); write('plugins-proprios/b.deckplugin/chave.txt', 'ghp_' + 'a'.repeat(36)); commit('token');
  g = generate(); check(!g.ok && /chave ou token/.test(g.out), 'token dentro de um arquivo: falha', g.out);
  git('rm', '-q', 'plugins-proprios/b.deckplugin/chave.txt'); write('plugins-proprios/b.deckplugin/x.bin', 'x'); git('add', '-f', 'plugins-proprios/b.deckplugin/x.bin'); git('commit', '-q', '-m', 'ignorado');
  g = generate(); check(!g.ok && /ignorado pelo git/.test(g.out), 'arquivo ignorado forçado no git: falha', g.out);
  git('rm', '-q', '-f', 'plugins-proprios/b.deckplugin/x.bin');
  const link = git('hash-object', '-w', path.join('plugins-proprios', 'b.deckplugin', 'LICENSE'));
  git('update-index', '--add', '--cacheinfo', `120000,${link},plugins-proprios/b.deckplugin/atalho`); git('commit', '-q', '-m', 'atalho');
  g = generate(); check(!g.ok && /atalho/.test(g.out), 'link simbólico: falha', g.out);
  git('rm', '-q', '--cached', 'plugins-proprios/b.deckplugin/atalho'); git('rm', '-q', 'plugins-proprios/b.deckplugin/LICENSE'); git('commit', '-q', '-m', 'sem licença');
  g = generate(); check(!g.ok && /LICENSE/.test(g.out), 'sem LICENSE: falha', g.out);
  write('plugins-proprios/b.deckplugin/LICENSE', 'MIT'); commit('licença');

  section('GitHub e endereços');
  check(storeSource('http://127.0.0.1:1').test && !storeSource('http://evil.example').test && !storeSource('https://127.0.0.1').test && !storeSource('http://localhost:1').test && storeSource(undefined).index.startsWith('https://raw.githubusercontent.com/loez/stream-deck-esp/plugins-index/'), 'a origem é fixa; a troca só vale para 127.0.0.1');
  const prod = storeSource(undefined), ok = (u: string) => allowedUrl(new URL(u), prod);
  check(ok('https://github.com/x') && ok('https://release-assets.githubusercontent.com/x') && ok('https://objects.githubusercontent.com/x') && !ok('http://github.com/x') && !ok('https://github.com.evil.example/x') && !ok('https://evilgithubusercontent.com/x') && !ok('https://u@github.com/x') && !ok('https://github.com:444/x'), 'redirecionamentos: só HTTPS no GitHub');

  await listen(); override.index = null; await startApp();
  section('loja ainda não publicada');
  let v = await view();
  check(v.plugins.length === 0 && /ainda não foi publicada/.test(v.erro) && v.offline, 'índice inexistente (404): mensagem clara', JSON.stringify(v));

  section('instalar');
  override.index = undefined;
  v = await view();
  const ia = v.plugins.find((p: any) => p.id === 'com.t.a');
  check(!v.erro && !v.offline && v.appVersion === '1.14.0' && ia.state === 'install' && ia.canInstall && ia.notice === 'Aviso <script>' && !ia.sha256, 'lista com estado calculado no servidor', JSON.stringify(ia));
  const rev0 = (await req('GET', '/api/status')).json.pluginsRev;
  let r = await install('com.t.a');
  check(r.status === 200 && r.json.name === 'Alfa' && r.json.updated === false, 'instala (seguindo o redirecionamento)', JSON.stringify(r.json));
  check(read('a.deckplugin', 'plugin', 'app.js').includes('1.0.0') && !leftovers().length, 'arquivos na pasta de plugins, sem sobras');
  check(JSON.parse(fs.readFileSync(path.join(DATA, 'plugin-origins.json'), 'utf8'))['com.t.a'] === officialOrigin('a.deckplugin') && officialOrigin('a.deckplugin') === 'github:loez/stream-deck-esp/plugins-proprios/a.deckplugin', 'origem salva igual à da instalação por URL');
  check((await req('GET', '/api/status')).json.pluginsRev > rev0 && (await view(true)).plugins[0].state === 'installed', 'pluginsRev sobe e o estado vira "instalado"');

  section('atualizar');
  r = await req('POST', '/api/button/1/0/plugin', { plugin: 'com.t.a', action: 'com.t.a.a' });
  check(r.status === 200 && await until(async () => (await installed('com.t.a')).running), 'plugin em uso (processo rodando)', JSON.stringify(r.json));
  for (const [f, c] of [['config.json', '{"meu":1}'], ['buttons.json', '{"b":2}'], ['cert.pem', 'CERT'], ['sobra.js', 'velho']] as const) fs.writeFileSync(path.join(PLUG, 'a.deckplugin', f), c);
  write('plugins-proprios/a.deckplugin/plugin/app.js', 'setInterval(() => {}, 1000); // mudou sem subir a versão'); commit('a muda');
  g = generate();
  check(g.ok && entry('com.t.a').version === '1.0.1' && g.zips.join() === 'a.deckplugin-1.0.1.zip' && /::warning::/.test(g.out), 'conteúdo mudou sem subir a versão: publica com o patch seguinte e avisa', g.out);
  let it = await item('com.t.a');
  check(it.state === 'update' && it.installedVersion === '1.0.0' && it.confirm === '', 'a loja oferece a atualização sem perguntar (veio daqui)', JSON.stringify(it));
  r = await install('com.t.a');
  check(r.status === 200 && r.json.updated === true && read('a.deckplugin', 'plugin', 'app.js').includes('mudou') && JSON.parse(read('a.deckplugin', 'plugin.json')).version === '1.0.1', 'atualiza; o plugin.json instalado tem a versão publicada', JSON.stringify(r.json));
  check(read('a.deckplugin', 'config.json') === '{"meu":1}' && read('a.deckplugin', 'buttons.json') === '{"b":2}' && read('a.deckplugin', 'cert.pem') === 'CERT', 'config.json, buttons.json e certificados preservados');
  check(!fs.existsSync(path.join(PLUG, 'a.deckplugin', 'sobra.js')) && !leftovers().length, 'código antigo não sobra');
  check(await until(async () => (await installed('com.t.a')).running) && (await installed('com.t.a')).uses === 1, 'o plugin volta a rodar e o botão continua');

  section('versões');
  write('plugins-proprios/a.deckplugin/plugin.json', manifest('com.t.a', 'Alfa', '1.0.1', { needs: 'outra coisa' })); commit('a muda de novo');
  g = generate(); check(g.ok && entry('com.t.a').version === '1.0.2', 'plugin.json atrás da publicada: segue do que está publicado', g.out);
  addPlugin('a.deckplugin', 'com.t.a', 'Alfa', '2.0.0'); commit('a 2.0');
  published.set('a.deckplugin-2.0.0.zip', Buffer.from('outro conteúdo')); const held = published.get('a.deckplugin-2.0.0.zip')!;
  g = generate(); check(g.ok && entry('com.t.a').version === '2.0.1' && published.get('a.deckplugin-2.0.0.zip') === held, 'nome de .zip já publicado com outro conteúdo: não sobrescreve', g.out);

  section('pacote adulterado');
  const now = () => read('a.deckplugin', 'plugin.json');
  const before = now(), e = entry('com.t.a'), good = published.get(e.zip)!, bad = Buffer.from(good); bad[bad.length - 30]! ^= 1;
  override.zips.set(e.zip, bad);
  r = await install('com.t.a');
  check(r.status === 400 && /não confere/.test(r.json.erro) && now() === before, 'SHA-256 errado: nada muda', r.json?.erro);
  override.zips.set(e.zip, Buffer.concat([good, Buffer.alloc(10)]));
  r = await install('com.t.a'); check(r.status === 400 && /grande demais/.test(r.json.erro), 'maior que o anunciado: recusado', r.json?.erro);
  const forge = (zip: Buffer) => { override.zips.set(e.zip, zip); override.index = JSON.stringify({ ...index, plugins: [{ ...e, sha256: sha(zip), size: zip.length }] }); };
  const inside = (m: string, extra: [string, string, number?][] = []) => makeZip([['a.deckplugin/plugin.json', m], ['a.deckplugin/plugin/app.js', '//'], ...extra]);
  for (const [what, zip] of [['id divergente', inside(manifest('com.t.outro', 'X', e.version))], ['versão divergente', inside(manifest('com.t.a', 'X', '9.9.9'))], ['outro formato', makeZip([['a.deckplugin/manifest.json', '{"Name":"x","UUID":"com.t.a","CodePath":"a.js","Type":"JavaScript","Actions":[{"UUID":"u"}]}']])]] as const) {
    forge(zip); r = await install('com.t.a');
    check(r.status === 400 && /não é o plugin anunciado/.test(r.json.erro) && now() === before, `${what}: recusado`, r.json?.erro);
  }
  const m = manifest('com.t.a', 'X', e.version);
  for (const [what, zip] of [['"../"', inside(m, [['a.deckplugin/../../fora.txt', 'x']])], ['arquivo fora da pasta', inside(m, [['fora.txt', 'x']])], ['barra invertida', inside(m, [['a.deckplugin/..\\fora.txt', 'x']])], ['link simbólico', inside(m, [['a.deckplugin/atalho', '/etc/passwd', 0o120777]])], ['nome repetido', inside(m, [['a.deckplugin/plugin.json', m]])], ['lixo', Buffer.from('não é zip')]] as const) {
    forge(zip); r = await install('com.t.a');
    check(r.status === 400 && /não é seguro/.test(r.json.erro) && now() === before && !fs.existsSync(path.join(TMP, 'fora.txt')), `.zip com ${what}: recusado`, r.json?.erro);
  }
  override = { zips: new Map(), redirect: 'http://example.invalid/x.zip' };
  r = await install('com.t.a'); check(r.status === 400 && /inesperado/.test(r.json.erro) && now() === before, 'redirecionamento para fora: recusado', r.json?.erro);
  override = { zips: new Map() };

  section('índice inválido');
  for (const [what, body, msg] of [['não é JSON', '<html>', /inválido/], ['formato novo', '{"schema":2,"plugins":[]}', /atualize o app/], ['nome de arquivo com caminho', JSON.stringify({ ...index, plugins: [{ ...e, zip: '../x.zip' }] }), /inválido/], ['pasta com caminho', JSON.stringify({ ...index, plugins: [{ ...e, dir: '../x.deckplugin', zip: `../x.deckplugin-${e.version}.zip` }] }), /inválido/], ['ícone remoto', JSON.stringify({ ...index, plugins: [{ ...e, icon: 'https://example.invalid/i.png' }] }), /inválido/]] as const) {
    override.index = body; v = await view();
    check(msg.test(v.erro) && v.plugins.every((p: any) => !p.canInstall), `${what}: recusado, mostra a lista guardada sem instalar`, v.erro);
    r = await install('com.t.a'); check(r.status === 400, `${what}: não instala`);
  }
  override.index = undefined;

  section('pedidos de fora');
  r = await req('POST', '/api/store/install', JSON.stringify({ id: 'com.t.b' }), { 'Content-Type': 'text/plain' }); check(r.status === 400, 'text/plain: recusado');
  r = await req('POST', '/api/store/install', { id: 'com.t.b' }, { Origin: 'https://site-malicioso.example' }); check(r.status === 403, 'outra origem de página: 403');
  r = await install('com.t.nao-existe'); check(r.status === 400 && /não está na loja/.test(r.json.erro), 'id desconhecido', r.json?.erro);

  section('plugin de outra origem');
  const other = makeZip([['plugin.json', manifest('com.t.b', 'Beta', '0.9.0')], ['plugin/app.js', '// fork'], ['config.json', '{"segredo":1}']]);
  r = await req('POST', '/api/plugins/upload', other, { 'Content-Type': 'application/zip' });
  check(r.status === 200, 'instalado por .zip', JSON.stringify(r.json));
  it = await item('com.t.b'); check(it.state === 'update' && /não veio da loja/.test(it.confirm), 'a loja pede confirmação', JSON.stringify(it));
  const dirB = (await installed('com.t.b')).dir;
  r = await install('com.t.b'); check(r.status === 400 && r.json.confirm === true && read(dirB, 'plugin', 'app.js') === '// fork', 'sem confirmar, nada muda', JSON.stringify(r.json));
  r = await install('com.t.b', true); check(r.status === 200 && read(dirB, 'plugin', 'app.js').includes('1.0.0') && read(dirB, 'config.json') === '{"segredo":1}', 'confirmando, atualiza na mesma pasta', JSON.stringify(r.json));

  section('pasta vinculada');
  const srcB = path.join(TMP, 'codigo-b'); fs.cpSync(path.join(PLUG, dirB), srcB, { recursive: true });
  await req('POST', '/api/plugins/dev', { uuid: 'com.t.b', link: srcB });
  addPlugin('b.deckplugin', 'com.t.b', 'Beta', '1.1.0'); commit('b 1.1'); generate();
  it = await item('com.t.b'); r = await install('com.t.b', true);
  check(it.state === 'linked' && !it.canInstall && r.status === 400 && /vinculado/.test(r.json.erro), 'não mexe em plugin vinculado (desenvolvimento)', JSON.stringify(r.json));
  await req('POST', '/api/plugins/dev', { uuid: 'com.t.b', unlink: true });
  await req('DELETE', '/api/plugins/com.t.b');

  section('versão do Ulanzi instalada');
  const old = path.join(PLUG, 'com.t.beta.ulanziPlugin'); fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, 'manifest.json'), JSON.stringify({ Name: 'Beta antigo', UUID: 'com.t.b', Version: '9.0.0', CodePath: 'app.js', Type: 'JavaScript', Actions: [{ UUID: 'com.t.b.a' }] }));
  fs.writeFileSync(path.join(old, 'app.js'), '//'); fs.writeFileSync(path.join(old, 'config.json'), '{"ulanzi":1}');
  await startApp();
  it = await item('com.t.b'); check(it.state === 'ulanzi' && /Ulanzi/.test(it.confirm), 'oferece substituir, com confirmação', JSON.stringify(it));
  r = await install('com.t.b'); check(r.status === 400 && r.json.confirm && fs.existsSync(old), 'sem confirmar, fica');
  r = await install('com.t.b', true);
  check(r.status === 200 && !fs.existsSync(old) && read('b.deckplugin', 'config.json') === '{"ulanzi":1}' && (await installed('com.t.b')).dir === 'b.deckplugin' && !leftovers().length, 'troca pela versão da loja e leva a configuração', JSON.stringify(r.json));

  section('versão do app e sistema');
  addPlugin('c.deckplugin', 'com.t.c', 'Gama', '1.0.0', { minApp: '9.0.0' }); addPlugin('d.deckplugin', 'com.t.d', 'Delta', '1.0.0', { systems: [process.platform === 'linux' ? 'darwin' : 'linux'] }); commit('c d'); generate();
  v = await view();
  const st = (id: string) => v.plugins.find((p: any) => p.id === id);
  check(st('com.t.c').state === 'app' && !st('com.t.c').canInstall && st('com.t.d').state === 'unsupported', 'requer app mais novo / não suportado', JSON.stringify(v.plugins.map((p: any) => p.state)));
  r = await install('com.t.c'); check(r.status === 400 && /9\.0\.0/.test(r.json.erro), 'o servidor também recusa pela versão', r.json?.erro);
  r = await install('com.t.d'); check(r.status === 400 && /sistema/.test(r.json.erro), 'e pelo sistema', r.json?.erro);
  await startApp('');
  v = await view(); check(v.appVersion === '' && v.plugins.find((p: any) => p.id === 'com.t.c').state === 'install', 'sem saber a versão do app, só avisa (a tela mostra o aviso)', JSON.stringify(v.appVersion));

  section('sem internet');
  await close();
  v = await view();
  check(v.offline && v.plugins.length === 4 && v.fetchedAt > 0 && v.plugins.every((p: any) => !p.canInstall) && /conexão/.test(v.erro), 'mostra a lista guardada, com a data, sem instalar', JSON.stringify(v.erro));
  r = await install('com.t.c'); check(r.status === 400 && /conexão/.test(r.json.erro), 'instalar sem conexão: recusado', r.json?.erro);
  srv?.kill();

  section('desfazer e recuperar');
  const UNIT = process.env.DECK_PLUGINS_DIR!, mk = (dir: string, version: string) => { fs.mkdirSync(path.join(dir, 'plugin'), { recursive: true }); fs.writeFileSync(path.join(dir, 'plugin.json'), manifest('com.t.u', 'U', version)); fs.writeFileSync(path.join(dir, 'plugin', 'app.js'), '// ' + version); };
  mk(path.join(UNIT, 'u.deckplugin'), '1.0.0'); mk(path.join(TMP, 'novo'), '1.1.0');
  fs.mkdirSync(process.env.DECK_DATA!, { recursive: true });
  const { Store } = await import('../src/config.ts');
  const host = new PluginHost(new Store()); host.scan();
  let msg = ''; try { await host.replacePlugin(path.join(TMP, 'novo'), { id: 'com.t.u', dir: 'u.deckplugin', version: '2.0.0', origin: 'x' }); } catch (x) { msg = (x as Error).message; }
  check(!!msg && fs.readFileSync(path.join(UNIT, 'u.deckplugin', 'plugin', 'app.js'), 'utf8') === '// 1.0.0' && !fs.readdirSync(UNIT).some((d) => d.startsWith('.loja-')), 'falha depois da troca: a versão anterior volta', msg);
  const stuck = path.join(UNIT, '.loja-x'); fs.mkdirSync(stuck, { recursive: true });
  fs.renameSync(path.join(UNIT, 'u.deckplugin'), path.join(stuck, 'anterior')); fs.writeFileSync(path.join(stuck, 'troca.json'), '{"from":"u.deckplugin","to":"u.deckplugin"}');
  (host as unknown as { recoverSwaps(): void }).recoverSwaps();
  check(fs.existsSync(path.join(UNIT, 'u.deckplugin', 'plugin.json')) && !fs.existsSync(stuck), 'app fechado no meio da troca: ao abrir, a anterior volta');
  host.stop();

  section('plugins do repositório');
  const real = path.join(TMP, 'real'), rr = spawnSync(process.execPath, [GEN, '--repo', path.join(ROOT, '..'), '--out', real], { encoding: 'utf8' });
  check(rr.status === 0, 'o catálogo de plugins-proprios/ (HEAD) é gerado sem erro', rr.stdout + rr.stderr);
  if (rr.status === 0) {
    const all = parseIndex(JSON.parse(fs.readFileSync(path.join(real, 'index.json'), 'utf8')));
    for (const p of all) checkStoreZip(fs.readFileSync(path.join(real, 'zips', p.zip)), p.dir);
    check(all.length >= 11, `${all.length} plugins no catálogo, todos com pacote seguro`);
  }
}
main().catch((e) => { console.error('ERRO NO TESTE:', e); fails.push('erro: ' + e); }).finally(() => {
  srv?.kill(); gh.closeAllConnections(); gh.close(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log('\n' + '='.repeat(60) + `\n${checks} verificações, ${fails.length} falha(s)`);
  if (fails.length) { for (const x of fails) console.log('  FALHA: ' + x); process.exit(1); }
  process.exit(0);
});
