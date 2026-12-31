// Atualização do app (app/update.cjs e os ajudantes): servidor de releases falso em 127.0.0.1 e uma "instalação" falsa numa pasta temporária
// com espaço e acento. A troca de pasta é a de verdade, com o ajudante do sistema em que o teste roda (Node no macOS/Linux, PowerShell no Windows).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync, fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { ROOT } from '../src/env.ts';

const U = createRequire(import.meta.url)('../../app/update.cjs');
const PLAT = process.platform, WIN = PLAT === 'win32', MAC = PLAT === 'darwin';
const TMP = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'deck atualização '));
let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail: unknown = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${detail ? JSON.stringify(detail) : ''}`); } };
const section = (t: string) => console.log(`\n== ${t}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (fn: () => boolean, ms = 30_000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(100); } return false; };
const codeOf = async (p: Promise<unknown>) => { try { await p; return 'ok'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };

// ---------- instalação e pacote falsos ----------
const ROOT_NAME = MAC ? 'Stream Deck ESP.app' : `Stream Deck ESP-${PLAT}-${process.arch}`;
const EXE = MAC ? path.join('Contents', 'MacOS', 'Stream Deck ESP') : WIN ? 'Stream Deck ESP.exe' : 'Stream Deck ESP';
const RES = MAC ? path.join('Contents', 'Resources', 'app') : path.join('resources', 'app');
function makeApp(dir: string, version: string, pkgName = 'streamdeck-app') {
  fs.mkdirSync(path.join(dir, RES), { recursive: true }); fs.mkdirSync(path.dirname(path.join(dir, EXE)), { recursive: true });
  fs.writeFileSync(path.join(dir, RES, 'package.json'), JSON.stringify({ name: pkgName, version }));
  fs.writeFileSync(path.join(dir, RES, 'main.cjs'), '// ' + version);
  fs.writeFileSync(path.join(dir, EXE), `#!/bin/sh\nprintf '%s' "$*" > "$(dirname "$0")/abriu.txt"\n`, { mode: 0o755 });
  if (MAC) {
    fs.writeFileSync(path.join(dir, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Stream Deck ESP</string><key>CFBundleIdentifier</key><string>io.github.loez.stream-deck-esp</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`);
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', dir], { stdio: 'ignore' });
  }
}
const versionIn = (dir: string) => { try { return JSON.parse(fs.readFileSync(path.join(dir, RES, 'package.json'), 'utf8')).version as string; } catch { return null; } };
/** Compacta do mesmo jeito que o release (app/scripts/pack.mjs). */
function pack(src: string, out: string) {
  if (MAC) execFileSync('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', src, out]);
  else if (WIN) execFileSync('powershell', ['-NoProfile', '-Command', '$ProgressPreference="SilentlyContinue"; Compress-Archive -LiteralPath $env:S -DestinationPath $env:D -Force'], { env: { ...process.env, S: src, D: out } });
  else execFileSync('tar', ['-czf', out, '-C', path.dirname(src), path.basename(src)]);
}
function makePackage(version: string, opts: { pkgName?: string; declared?: string } = {}) {
  const dir = fs.mkdtempSync(path.join(TMP, 'pacote ')), name = U.assetName(opts.declared ?? version, PLAT, process.arch) as string;
  makeApp(path.join(dir, ROOT_NAME), version, opts.pkgName);
  pack(path.join(dir, ROOT_NAME), path.join(dir, name));
  return { name, data: fs.readFileSync(path.join(dir, name)) };
}
function install(version: string) {
  const parent = fs.mkdtempSync(path.join(TMP, 'instalação ')), target = path.join(parent, ROOT_NAME);
  makeApp(target, version);
  return { parent, target, execPath: path.join(target, EXE) };
}

// ---------- releases falsas ----------
type Fake = { version: string; name: string; data: Buffer; sha?: string; size?: number; cut?: boolean; redirect?: string; noDigest?: boolean; hits: string[] };
let fake: Fake;
const server = http.createServer((req, res) => {
  fake.hits.push(req.url ?? '');
  const assetPath = `/loez/stream-deck-esp/releases/download/v${fake.version}/${fake.name}`;
  if (req.url === '/repos/loez/stream-deck-esp/releases/latest') {
    const sha = fake.sha ?? crypto.createHash('sha256').update(fake.data).digest('hex');
    return res.end(JSON.stringify({ tag_name: `v${fake.version}`, assets: [{ name: fake.name, state: 'uploaded', size: fake.size ?? fake.data.length, digest: fake.noDigest ? null : `sha256:${sha}`, browser_download_url: origin.web + assetPath }] }));
  }
  if (req.url === assetPath) {
    if (fake.redirect) { res.writeHead(302, { Location: fake.redirect }); return res.end(); }
    res.writeHead(200, { 'Content-Length': fake.data.length });
    if (fake.cut) { res.write(fake.data.subarray(0, fake.data.length >> 1)); return void setTimeout(() => res.destroy(), 100); }
    return res.end(fake.data);
  }
  res.writeHead(404); res.end();
});
let origin: { api: string; web: string; test: boolean };

function updater(at: { execPath: string }, extra: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(TMP, 'dados ')), seen: string[] = [], calls = { helper: 0, quit: 0 };
  let plan: any = null;
  const u = U.createUpdater({
    packaged: true, current: '1.0.0', platform: PLAT, arch: process.arch, execPath: at.execPath, origin, settingsFile: path.join(dir, 'update.json'), resultFile: path.join(dir, 'update-result.json'), keep: [dir],
    quit: () => { calls.quit++; }, onChange: (s: { phase: string }) => { if (seen.at(-1) !== s.phase) seen.push(s.phase); }, download: { retryMs: 20, attempts: 3, timeoutMs: 5000 },
    startHelper: async (p: unknown) => { calls.helper++; plan = p; }, ...extra,
  });
  return { u, dir, seen, calls, plan: () => plan };
}

async function main() {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  origin = U.testOrigin(`http://127.0.0.1:${(server.address() as { port: number }).port}`);

  section('versões, nomes e endereços');
  check(U.isNewer('1.10.0', '1.9.9') && U.isNewer('2.0.0', '1.99.99') && !U.isNewer('1.0.0', '1.0.0') && !U.isNewer('1.0.0', '1.0.1') && !U.isNewer('1.0.1-beta', '1.0.0'), 'comparação de versões');
  const rel = (tag: string, extra: object = {}) => ({ tag_name: tag, assets: [{ name: 'Stream-Deck-ESP-1.2.0-windows-x64.zip', size: 10, digest: 'sha256:' + 'a'.repeat(64), state: 'uploaded', browser_download_url: 'https://github.com/loez/stream-deck-esp/releases/download/v1.2.0/Stream-Deck-ESP-1.2.0-windows-x64.zip' }], ...extra });
  const ctx = { current: '1.1.0', platform: 'win32', arch: 'x64' };
  check(U.pickRelease(rel('v1.2.0'), ctx)?.asset?.sha256 === 'a'.repeat(64), 'release oficial mais nova, com SHA-256');
  check(U.pickRelease(rel('v1.2.0'), { ...ctx, current: '1.2.0' }) === null && U.pickRelease(rel('v1.2.0'), { ...ctx, current: '1.3.0' }) === null, 'versão igual ou mais antiga: nada');
  check([rel('v1.2.0', { draft: true }), rel('v1.2.0', { prerelease: true }), rel('1.2.0'), rel('v1.2.0; rm -rf'), null].every((r) => U.pickRelease(r, ctx) === null), 'rascunho, prévia e tag estranha são ignorados');
  check(U.pickRelease(rel('v1.2.0'), { ...ctx, platform: 'darwin', arch: 'arm64' })?.reason === 'no-package', 'sem pacote para o sistema');
  const tweak = (k: string, v: unknown) => { const r = rel('v1.2.0') as any; r.assets[0][k] = v; return U.pickRelease(r, ctx)?.reason; };
  check(tweak('digest', null) === 'no-digest' && tweak('digest', 'md5:abc') === 'no-digest', 'sem SHA-256: recusado');
  check(tweak('browser_download_url', 'https://github.com/outro/repo/releases/download/v1.2.0/x.zip') === 'bad-url' && tweak('browser_download_url', 'http://github.com/loez/stream-deck-esp/releases/download/v1.2.0/Stream-Deck-ESP-1.2.0-windows-x64.zip') === 'bad-url', 'URL de fora do repositório ou sem HTTPS: recusada');
  check(['https://github.com/loez/stream-deck-esp/releases/download/v1/a', 'https://api.github.com/repos/loez/stream-deck-esp/releases/latest', 'https://release-assets.githubusercontent.com/x?y=1', 'https://objects.githubusercontent.com/x'].every((x) => U.allowedUrl(x)), 'endereços do GitHub aceitos');
  check(['http://github.com/loez/stream-deck-esp/releases/download/v1/a', 'https://github.com/outro/x/releases/download/v1/a', 'https://githubusercontent.com.mal.example/x', 'https://u:p@github.com/loez/stream-deck-esp/releases/x', 'https://github.com:8443/loez/stream-deck-esp/releases/x', 'file:///etc/passwd', origin.web + '/x'].every((x) => !U.allowedUrl(x)), 'os outros são recusados');
  check(U.testOrigin('http://evil.example:80') === null && U.testOrigin('http://127.0.0.1.evil.example') === null && U.testOrigin('https://127.0.0.1:1') === null, 'origem de teste só neste computador');
  const appDir = fs.mkdtempSync(path.join(TMP, 'app '));
  check(U.originFor({ packaged: true, appDir, env: { DECK_UPDATE_API: origin.api } }).api === 'https://api.github.com', 'app empacotado ignora a variável de ambiente');
  check(U.originFor({ packaged: false, appDir, env: { DECK_UPDATE_API: origin.api } }).api === origin.api, 'pelo código-fonte a variável vale');
  fs.writeFileSync(path.join(appDir, 'update-test.json'), JSON.stringify({ api: 'https://evil.example' }));
  check(U.originFor({ packaged: true, appDir, env: {} }).api === 'https://api.github.com', 'arquivo de teste com endereço de fora é ignorado');

  const good = makePackage('1.1.0');
  const release = (over: Partial<Fake> = {}) => { fake = { version: '1.1.0', name: good.name, data: good.data, hits: [], ...over }; };

  section('download');
  const asset = async () => U.pickRelease(await U.fetchLatest(origin), { current: '1.0.0', platform: PLAT, arch: process.arch, origin }).asset;
  const dest = path.join(TMP, 'baixado ç');
  release(); await U.download(await asset(), dest, origin);
  check(fs.readFileSync(dest).equals(good.data), 'arquivo certo passa');
  fs.rmSync(dest);
  release({ sha: '0'.repeat(64) });
  check((await codeOf(U.download(await asset(), dest, origin, { retryMs: 10 }))) === 'hash' && !fs.existsSync(dest), 'hash errado: recusado e apagado');
  release({ cut: true });
  check((await codeOf(U.download(await asset(), dest, origin, { retryMs: 10, attempts: 3 }))) === 'network' && !fs.existsSync(dest) && fake.hits.filter((h) => h.endsWith(good.name)).length === 3, 'conexão cortada: 3 tentativas e nada fica');
  release({ redirect: 'https://evil.example/x' });
  check((await codeOf(U.download(await asset(), dest, origin, { retryMs: 10 }))) === 'bad-url', 'redirecionamento para fora: recusado');

  section('o que pode ser trocado');
  const a = install('1.0.0'), where = (o: object = {}) => U.installTarget({ execPath: a.execPath, platform: PLAT, packaged: true, ...o });
  check(where().target === a.target, 'instalação normal');
  check(where({ packaged: false }).reason === 'dev', 'pelo código-fonte: só avisa');
  check(where({ keep: [path.join(a.target, 'dados')] }).reason === 'layout', 'dados dentro da pasta do app: não mexe');
  if (!MAC) { fs.writeFileSync(path.join(a.target, 'meu documento.txt'), 'x'); check(where().reason === 'layout', 'arquivo do usuário na pasta: não mexe'); fs.rmSync(path.join(a.target, 'meu documento.txt')); }
  if (!WIN && process.getuid?.() !== 0) { fs.chmodSync(a.parent, 0o555); check(where().reason === 'readonly', 'sem permissão de escrita: só avisa'); fs.chmodSync(a.parent, 0o755); }
  else console.log('  - sem permissão de escrita: não testado neste sistema/usuário');

  section('verificação: nunca instala sozinha');
  release();
  let t = updater(a);
  await t.u.check(false);
  check(t.u.state.phase === 'available' && t.u.state.latest === '1.1.0' && t.u.state.canInstall, 'avisa a versão nova', t.u.state);
  check(t.calls.helper === 0 && t.calls.quit === 0 && !fake.hits.some((h) => h.endsWith(good.name)), 'sem clique não baixa nem instala');
  release({ version: '1.0.0', name: U.assetName('1.0.0', PLAT, process.arch) }); t = updater(a); await t.u.check(true);
  check(t.u.state.phase === 'idle' && t.u.state.latest === null && !(await t.u.install()), 'versão igual: nada a fazer');
  t = updater(a, { origin: U.testOrigin('http://127.0.0.1:1') });
  await t.u.check(false); check(t.u.state.phase === 'idle' && t.u.state.error === null, 'sem internet (automática): silêncio', t.u.state);
  await t.u.check(true); check(t.u.state.error === 'check', 'sem internet (pedida): avisa');
  release(); t = updater(a);
  check(t.u.state.auto === true, 'verificação automática ligada de fábrica');
  t.u.setAuto(false); t.u.start({ delayMs: 10, everyMs: 20 }); await sleep(150); t.u.stop();
  check(fake.hits.length === 0 && JSON.parse(fs.readFileSync(path.join(t.dir, 'update.json'), 'utf8')).check === false, 'desligada: nenhum pedido, e a escolha é gravada');
  release(); t = updater(a); await t.u.check(false);
  const busy = t.u.check(false); check((await t.u.install()) && t.calls.helper === 1, 'clique no meio de uma verificação não se perde', t.u.state); await busy;
  check(!(await t.u.install()) && t.calls.helper === 1, 'segundo clique, já instalando: nada');
  U.remove(t.plan().stage);
  release({ noDigest: true }); t = updater(a); await t.u.check(false);
  check(t.u.state.phase === 'available' && !t.u.state.canInstall && t.u.state.reason === 'no-digest' && !(await t.u.install()), 'sem como conferir: não instala');

  section('abertura do app');
  release(); t = updater(a); t.u.setAuto(false);
  const states: any[] = [], quiet = updater(a, { settingsFile: path.join(t.dir, 'update.json'), onChange: (s: object) => states.push(s) });
  quiet.u.start({ delayMs: 60_000 }); quiet.u.stop();
  check(states.length > 0 && states[0].auto === false && states[0].phase === 'idle', 'verificação desligada: a tela recebe o estado assim que o app abre', states);
  release(); let kept = false;
  t = updater(a, { startHelper: async (p: { stage: string }) => { await sleep(300); kept = fs.existsSync(p.stage); U.remove(p.stage); } });
  await t.u.check(false);
  const running = t.u.install(); t.u.start({ delayMs: 1, everyMs: 60_000 });
  check((await running) && kept, 'a limpeza da abertura não apaga o preparo de uma instalação em andamento', t.u.state); t.u.stop();
  check(JSON.stringify(U.keptArgs(['app', '--user-data-dir=/x y', '--no-sandbox', '--outra', '--hidden'], true)) === JSON.stringify(['--user-data-dir=/x y', '--no-sandbox', '--hidden']) && U.keptArgs(['app'], false).length === 0, 'a reabertura mantém --user-data-dir, --no-sandbox e o modo escondido');

  // o app sai da própria pasta: um programa aberto por ele (e que continua vivo) não impede a troca (no Windows, a pasta atual não se renomeia)
  const inst = install('1.0.0'), pidFile = path.join(TMP, 'aberto.json');
  execFileSync(process.execPath, ['-e', `
    const env = { DECK_DATA: 'dados-rel' };
    require(process.env.U).leaveInstallDir(env);
    const c = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { detached: true, stdio: 'ignore' }); c.unref();
    require('node:fs').writeFileSync(process.env.OUT, JSON.stringify({ pid: c.pid, cwd: process.cwd(), data: env.DECK_DATA }));
  `], { cwd: inst.target, env: { ...process.env, U: path.join(ROOT, '..', 'app', 'update.cjs'), OUT: pidFile } });
  const opened = JSON.parse(fs.readFileSync(pidFile, 'utf8'));
  try {
    check(path.relative(inst.target, opened.cwd).startsWith('..') && opened.data === path.join(inst.target, 'dados-rel'), 'a pasta atual sai do app e os caminhos relativos continuam valendo', opened);
    let moved = false; try { fs.renameSync(inst.target, inst.target + ' antiga'); moved = true; } catch { /* presa */ }
    check(moved, 'com o programa ainda aberto, a pasta do app pode ser trocada');
  } finally { try { process.kill(opened.pid); } catch { /* já saiu */ } }
  const mainSrc = fs.readFileSync(path.join(ROOT, '..', 'app', 'main.cjs'), 'utf8');
  check(/^leaveInstallDir\(\);/m.test(mainSrc) && !/cwd:\s*path\.\w+\(__dirname/.test(mainSrc), 'o main.cjs sai da pasta ao abrir e não põe o servidor dentro dela');
  check(/enabled: \(\) => !usingExternal && serverUp/.test(mainSrc), 'a chave do dono só vai quando o nosso servidor está na porta');

  section('instalar: falhas não tocam no app');
  const leftovers = () => fs.readdirSync(a.parent).filter((n) => n !== ROOT_NAME);
  for (const [over, code, what] of [[{ sha: '1'.repeat(64) }, 'hash', 'hash errado'], [{ cut: true }, 'network', 'download cortado']] as const) {
    release(over); t = updater(a); await t.u.check(false);
    const ok = await t.u.install();
    check(!ok && t.u.state.error === code && t.calls.helper === 0 && t.calls.quit === 0 && versionIn(a.target) === '1.0.0' && !leftovers().length, `${what}: app intacto e sem sobras`, { e: t.u.state.error, l: leftovers() });
  }
  for (const [pkg, what] of [[makePackage('1.0.9', { declared: '1.1.0' }), 'versão diferente da anunciada'], [makePackage('1.1.0', { pkgName: 'outro-app' }), 'outro programa']] as const) {
    release({ data: pkg.data }); t = updater(a); await t.u.check(false);
    check(!(await t.u.install()) && t.u.state.error === 'package' && versionIn(a.target) === '1.0.0' && !leftovers().length, `${what}: recusado`, t.u.state);
  }
  if (MAC) {
    const dir = fs.mkdtempSync(path.join(TMP, 'adulterado ')); makeApp(path.join(dir, ROOT_NAME), '1.1.0');
    fs.appendFileSync(path.join(dir, ROOT_NAME, RES, 'main.cjs'), '\n// mexido depois de assinar'); pack(path.join(dir, ROOT_NAME), path.join(dir, 'p.zip'));
    release({ data: fs.readFileSync(path.join(dir, 'p.zip')) }); t = updater(a); await t.u.check(false);
    check(!(await t.u.install()) && t.u.state.error === 'signature' && versionIn(a.target) === '1.0.0' && !leftovers().length, 'assinatura não confere: recusado', t.u.state);
  }

  section('instalar: caminho feliz e troca com o ajudante real');
  release(); t = updater(a); await t.u.check(false);
  check((await t.u.install()) && t.calls.helper === 1 && t.calls.quit === 1, 'um clique: baixa, confere e pede para fechar', t.u.state);
  check(['downloading', 'preparing', 'installing'].every((p) => t.seen.includes(p)), 'as etapas aparecem para a tela', t.seen);
  const plan = t.plan();
  check(versionIn(a.target) === '1.0.0' && versionIn(plan.next) === '1.1.0', 'antes da troca: app atual intacto e a nova pronta ao lado');
  const sleeper = () => spawn(process.execPath, ['-e', 'setTimeout(() => {}, 4000)'], { stdio: 'ignore' });
  const resultOf = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
  const real = async (p: object, execPath = process.execPath) => U.startHelper(p, { platform: PLAT, execPath, waitMs: 30_000 });
  let app = sleeper();
  const result = path.join(t.dir, 'update-result.json');
  await real({ ...plan, pid: app.pid, result, relaunch: PLAT === 'linux' ? { args: ['--hidden', 'com espaço'] } : null });
  await sleep(800);
  check(versionIn(a.target) === '1.0.0' && !fs.existsSync(result), 'com o app aberto, o ajudante espera');
  check(await until(() => fs.existsSync(result) && fs.readFileSync(result, 'utf8').includes('}')), 'o ajudante termina depois que o app fecha');
  check(resultOf(result).ok === true && versionIn(a.target) === '1.1.0', 'versão nova no lugar', resultOf(result));
  check(versionIn(path.join(plan.stage, 'o')) === '1.0.0', 'a anterior fica guardada até a nova abrir');
  if (PLAT === 'linux') check(await until(() => fs.existsSync(path.join(a.target, 'abriu.txt'))) && fs.readFileSync(path.join(a.target, 'abriu.txt'), 'utf8') === '--hidden com espaço', 'reabre o app com os argumentos');
  const other = path.join(a.parent, '.sdu-outra'); fs.mkdirSync(other); fs.writeFileSync(path.join(other, 'marker.json'), JSON.stringify({ app: 'streamdeck-app', target: '/outra/instalação' }));
  check(U.cleanupStale(a.target) === 1 && !fs.existsSync(plan.stage) && fs.existsSync(other), 'na abertura seguinte limpa só o que é desta instalação');
  const next = U.createUpdater({ packaged: true, current: '1.1.0', platform: PLAT, arch: process.arch, execPath: a.execPath, origin, settingsFile: path.join(t.dir, 'update.json'), resultFile: result, quit: () => {} });
  check(next.state.updated === '1.1.0' && !fs.existsSync(result), 'a versão nova lê o resultado uma vez');

  section('falha no meio da troca: restaura');
  const b = install('1.0.0'), stage = fs.mkdtempSync(path.join(b.parent, '.sdu-')), result2 = path.join(TMP, 'resultado 2.json');
  fs.writeFileSync(path.join(stage, 'marker.json'), JSON.stringify({ app: 'streamdeck-app', target: b.target }));
  app = sleeper();
  // a "versão nova" fica dentro da própria pasta atual: some quando a atual é renomeada, e o segundo passo falha
  await real({ stage, target: b.target, next: path.join(b.target, MAC ? 'Contents' : 'resources'), pid: app.pid, result: result2, relaunch: null });
  check(await until(() => fs.existsSync(result2) && fs.readFileSync(result2, 'utf8').includes('}'), 60_000), 'o ajudante anota a falha');
  check(resultOf(result2).ok === false && versionIn(b.target) === '1.0.0' && !fs.existsSync(path.join(stage, 'o')), 'a versão anterior volta para o lugar', resultOf(result2));
  const failed = U.createUpdater({ packaged: true, current: '1.0.0', platform: PLAT, arch: process.arch, execPath: b.execPath, origin, settingsFile: path.join(TMP, 's.json'), resultFile: result2, quit: () => {} });
  check(failed.state.error === 'swap', 'a próxima abertura avisa que a troca falhou');
  release(); await failed.check(false);
  check(failed.state.phase === 'available' && failed.state.error === 'swap', 'o aviso continua depois da verificação automática', failed.state);
  if (!WIN) {
    const s2 = fs.mkdtempSync(path.join(b.parent, '.sdu-'));
    check((await codeOf(U.startHelper({ stage: s2, target: b.target, next: b.target, pid: 1, result: result2, relaunch: null }, { platform: PLAT, execPath: path.join(TMP, 'não existe'), waitMs: 1000 }))) === 'helper', 'ajudante que não inicia: erro (o app não fecha)');
  }

  section('página <-> app (servidor, só localhost)');
  const probe = http.createServer(); await new Promise<void>((r) => probe.listen(0, '0.0.0.0', r));   // porta livre: outra suíte pode estar rodando
  const PORT = (probe.address() as { port: number }).port; probe.close();
  const data = fs.mkdtempSync(path.join(TMP, 'servidor '));
  const env = { ...process.env, DECK_DATA: data, DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_DRYRUN: '1' };
  const got: any[] = [], srv = fork(path.join(ROOT, 'src', 'main.ts'), [], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  let listening = false;
  srv.on('message', (m: any) => { if (m?.listening) { listening = true; return; } got.push(m?.update); if (m?.update?.action === 'state') srv.send({ update: { phase: 'available', latest: '9.9.9' } }); });
  const call = (method: string, body?: string, headers: Record<string, string> = {}) => new Promise<{ status: number; json: any }>((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, method, path: '/api/update', headers }, (res) => { let s = ''; res.on('data', (c) => (s += c)); res.on('end', () => { try { resolve({ status: res.statusCode!, json: JSON.parse(s) }); } catch { resolve({ status: res.statusCode!, json: null }); } }); });
    r.setTimeout(5000, () => r.destroy(new Error('tempo esgotado'))); r.on('error', reject); r.end(body);
  });
  try {
    let up = false; for (let i = 0; i < 100 && !up; i++) { up = await call('GET').then((r) => r.json?.supported === true, () => false); if (!up) await sleep(200); }
    const json = { 'Content-Type': 'application/json' };
    check((await call('GET')).json.latest === '9.9.9', 'a página vê o estado mandado pelo app');
    check(got.length > 0 && listening, 'o servidor avisa o app quando está na porta');
    const n = got.length;
    check((await call('POST', '{"action":"install"}', { 'Content-Type': 'text/plain' })).status === 400 && (await call('POST', '{"action":"install"}', { ...json, Origin: 'https://evil.example' })).status === 403 && (await call('POST', '{"action":"install"}', { ...json, Host: 'evil.example' })).status === 403, 'outro site não consegue mandar instalar');
    check((await call('POST', '{"action":"apagar"}', json)).status === 400 && got.length === n, 'pedido desconhecido não chega ao app');
    check((await call('POST', '{"action":"install"}', json)).status === 200 && await until(() => got.some((m) => m?.action === 'install'), 3000), 'o clique da página chega ao app');
  } finally { const gone = new Promise((r) => srv.once('exit', r)); srv.kill(); await gone; }
}

main().catch((e) => { console.error(e); fails.push(String(e)); }).finally(async () => {
  server.close(); server.closeAllConnections();
  await sleep(500);
  try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* sobra na pasta temporária */ }
  console.log(`\n${'='.repeat(60)}\n${checks} verificações, ${fails.length} falha(s)`); process.exit(fails.length ? 1 : 0);
});
