// Verificação de versão nova e atualização com um clique (macOS, Windows e Linux). Sem dependências e sem Electron, para ser testado por node/test/update.ts.
// Fonte: a última Release pública do projeto no GitHub. Nenhuma chave e nenhum identificador do usuário vão no pedido.
// Regras: nada é instalado sem o clique; o pacote só vale se o SHA-256 bater com o "digest" da API; só URLs do repositório, por HTTPS;
// e a pasta atual nunca é apagada antes de a nova estar no lugar (a troca é feita pelo ajudante, update-helper.*, com o app já fechado).
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');

const REPO = 'loez/stream-deck-esp';
const PKG_NAME = 'streamdeck-app', BUNDLE_ID = 'io.github.loez.stream-deck-esp';
const STAGE_PREFIX = '.sdu-';
const MAX_PACKAGE = 600 * 1024 * 1024;
const PRODUCTION = { api: 'https://api.github.com', web: 'https://github.com' };

/** Erro com um código, para a tela escolher a frase (o texto remoto nunca vai para a tela). */
const fail = (code, message = code) => Object.assign(new Error(message), { code });

// ---------- origem das releases ----------
/** Só para teste: um endereço deste computador (loopback). Qualquer outra coisa é ignorada. */
function testOrigin(value) {
  try {
    const u = new URL(String(value));
    if (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) && !u.username && !u.password) return { api: u.origin, web: u.origin, test: true };
  } catch { /* não é URL */ }
  return null;
}
/** App empacotado: só o arquivo update-test.json posto DENTRO do app na hora de empacotar (quem escreve ali já poderia trocar o código). Pelo código-fonte: DECK_UPDATE_API. */
function originFor({ packaged, appDir, env }) {
  if (!packaged) return testOrigin(env.DECK_UPDATE_API) ?? PRODUCTION;
  try { return testOrigin(JSON.parse(fs.readFileSync(path.join(appDir, 'update-test.json'), 'utf8')).api) ?? PRODUCTION; } catch { return PRODUCTION; }
}

// ---------- versões e release ----------
const parseVersion = (v) => { const m = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(v)); return m ? [+m[1], +m[2], +m[3]] : null; };
function isNewer(candidate, current) {
  const a = parseVersion(candidate), b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
/** Os nomes que o release publica (app/scripts/pack.mjs). */
function assetName(version, platform, arch) {
  const sys = { darwin: 'mac', win32: 'windows', linux: 'linux' }[platform];
  return sys && /^(x64|arm64)$/.test(arch) ? `Stream-Deck-ESP-${version}-${sys}-${arch}.${platform === 'linux' ? 'tar.gz' : 'zip'}` : null;
}
const releasePage = (version, origin = PRODUCTION) => `${origin.web}/${REPO}/releases/tag/v${version}`;
const assetUrl = (version, name, origin = PRODUCTION) => `${origin.web}/${REPO}/releases/download/v${version}/${name}`;

/** Da resposta de /releases/latest: null (nada novo) ou { version, asset | null, reason }. */
function pickRelease(json, { current, platform, arch, origin = PRODUCTION }) {
  if (!json || typeof json !== 'object' || json.draft || json.prerelease) return null;
  const v = parseVersion(json.tag_name);
  if (!v || !String(json.tag_name).startsWith('v')) return null;
  const version = v.join('.');
  if (`v${version}` !== json.tag_name || !isNewer(version, current)) return null;
  const name = assetName(version, platform, arch);
  const a = Array.isArray(json.assets) ? json.assets.find((x) => x && x.name === name) : null;
  if (!a || (a.state && a.state !== 'uploaded')) return { version, asset: null, reason: 'no-package' };   // ex.: o pacote do Mac entra depois
  if (a.browser_download_url !== assetUrl(version, name, origin)) return { version, asset: null, reason: 'bad-url' };
  const sha = /^sha256:([0-9a-f]{64})$/i.exec(String(a.digest ?? ''));
  if (!sha) return { version, asset: null, reason: 'no-digest' };
  if (!Number.isSafeInteger(a.size) || a.size <= 0 || a.size > MAX_PACKAGE) return { version, asset: null, reason: 'bad-size' };
  return { version, asset: { name, url: a.browser_download_url, size: a.size, sha256: sha[1].toLowerCase() }, reason: null };
}

// ---------- rede ----------
/** Um redirecionamento só pode ir para o GitHub (os arquivos saem de *.githubusercontent.com), sempre por HTTPS. No teste, só a própria origem. */
function allowedUrl(url, origin = PRODUCTION) {
  let u; try { u = new URL(url); } catch { return false; }
  if (u.username || u.password) return false;
  if (origin.test) return u.origin === origin.web;
  if (u.protocol !== 'https:' || u.port) return false;
  if (u.hostname === 'api.github.com') return u.pathname.startsWith(`/repos/${REPO}/`);
  if (u.hostname === 'github.com') return u.pathname.startsWith(`/${REPO}/releases/`);
  return u.hostname.endsWith('.githubusercontent.com');
}
function get(url, origin, { timeoutMs = 20_000, headers = {} } = {}, hops = 0) {
  return new Promise((resolve, reject) => {
    if (!allowedUrl(url, origin)) return reject(fail('bad-url'));
    const req = (url.startsWith('https:') ? https : http).get(url, { headers: { 'User-Agent': 'Stream-Deck-ESP', ...headers } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (hops >= 5) return reject(fail('network', 'redirecionamentos demais'));
        let next; try { next = new URL(res.headers.location, url).href; } catch { return reject(fail('bad-url')); }
        return resolve(get(next, origin, { timeoutMs, headers }, hops + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(fail('network', `HTTP ${res.statusCode}`)); }
      resolve(res);
    });
    req.setTimeout(timeoutMs, () => req.destroy(fail('network', 'tempo esgotado')));   // vale para a conexão parada, inclusive no meio do download
    req.on('error', (e) => reject(e.code === 'network' ? e : fail('network', e.message)));
  });
}
async function fetchLatest(origin, opts) {
  const res = await get(`${origin.api}/repos/${REPO}/releases/latest`, origin, { ...opts, headers: { Accept: 'application/vnd.github+json' } });
  const chunks = []; let size = 0;
  await new Promise((resolve, reject) => {
    res.on('data', (c) => { size += c.length; if (size > 2_000_000) res.destroy(fail('network', 'resposta grande demais')); else chunks.push(c); });
    res.on('end', resolve); res.on('error', reject); res.on('aborted', () => reject(fail('network', 'conexão interrompida')));
  });
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw fail('network', 'resposta inválida'); }
}
async function downloadOnce(asset, dest, origin, { onProgress, timeoutMs }) {
  const res = await get(asset.url, origin, { timeoutMs });
  const hash = crypto.createHash('sha256'), fd = fs.openSync(dest, 'w'); let got = 0;
  try {
    await new Promise((resolve, reject) => {
      res.on('data', (c) => {
        got += c.length;
        if (got > asset.size) return res.destroy(fail('hash', 'arquivo maior que o publicado'));
        try { fs.writeSync(fd, c); } catch (e) { return res.destroy(fail('disk', e.message)); }
        hash.update(c); onProgress?.(got, asset.size);
      });
      res.on('end', resolve); res.on('error', reject); res.on('aborted', () => reject(fail('network', 'conexão interrompida')));
    });
  } finally { fs.closeSync(fd); }
  if (got !== asset.size) throw fail('network', 'download incompleto');
  if (hash.digest('hex') !== asset.sha256) throw fail('hash', 'o SHA-256 não confere');
}
/** Baixa com novas tentativas (rede) e confere tamanho e SHA-256. Se não conferir, o arquivo é apagado. */
async function download(asset, dest, origin, { onProgress, timeoutMs = 30_000, attempts = 4, retryMs = 3000 } = {}) {
  for (let n = 1; ; n++) {
    try { await downloadOnce(asset, dest, origin, { onProgress, timeoutMs }); return; }
    catch (e) {
      fs.rmSync(dest, { force: true });
      if (n >= attempts || e.code !== 'network') throw e.code ? e : fail('network', e.message);
      await new Promise((r) => setTimeout(r, retryMs * n));
    }
  }
}

// ---------- o que está instalado ----------
const writable = (dir) => { try { const t = fs.mkdtempSync(path.join(dir, '.sdu-w-')); fs.rmdirSync(t); return true; } catch { return false; } };
const isInside = (child, parent) => { const r = path.relative(parent, child); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
/** O que um pacote do Electron tem na raiz (Windows e Linux). Qualquer outra coisa na pasta é do usuário: não mexer. */
const RUNTIME = /^(Stream Deck ESP(\.exe)?|LICENSE|LICENSES\.chromium\.html|version|resources|locales|chrome-sandbox|chrome_crashpad_handler|snapshot_blob\.bin|v8_context_snapshot\.bin|icudtl\.dat|resources\.pak|chrome_100_percent\.pak|chrome_200_percent\.pak|vk_swiftshader_icd\.json|[\w.-]+\.dll|lib(EGL|GLESv2|ffmpeg|vulkan|vk_swiftshader)\.so(\.\d+)?)$/;

/** A pasta (ou .app) que pode ser trocada: { target } ou { reason } (só avisar e abrir a página). `keep`: pastas de dados que não podem estar dentro dela. */
function installTarget({ execPath, platform, packaged, keep = [], uid = process.getuid?.() }) {
  if (!packaged) return { reason: 'dev' };
  let exe; try { exe = fs.realpathSync(execPath); } catch { return { reason: 'layout' }; }
  let target;
  if (platform === 'darwin') {
    target = path.resolve(exe, '..', '..', '..');
    if (!target.endsWith('.app') || path.relative(target, exe) !== path.join('Contents', 'MacOS', 'Stream Deck ESP')) return { reason: 'layout' };
    if (/\/AppTranslocation\//.test(target) || target.startsWith('/Volumes/')) return { reason: 'readonly' };
  } else if (platform === 'win32' || platform === 'linux') {
    target = path.dirname(exe);
    if (path.basename(exe) !== (platform === 'win32' ? 'Stream Deck ESP.exe' : 'Stream Deck ESP')) return { reason: 'layout' };
    if (path.dirname(target) === target) return { reason: 'layout' };
    let entries; try { entries = fs.readdirSync(target); } catch { return { reason: 'layout' }; }
    if (!entries.every((e) => RUNTIME.test(e)) || !fs.existsSync(path.join(target, 'resources', 'app', 'package.json'))) return { reason: 'layout' };
    if (platform === 'linux') {   // chrome-sandbox com root/SUID foi ajustado à mão: um tar.gz não refaz isso e o app não abriria
      try { const s = fs.statSync(path.join(target, 'chrome-sandbox')); if (s.mode & 0o4000 || (s.uid === 0 && uid !== 0)) return { reason: 'sandbox' }; } catch { /* sem o arquivo */ }
    }
  } else return { reason: 'layout' };
  if (keep.some((k) => k && isInside(path.resolve(k), target))) return { reason: 'layout' };
  if (!writable(path.dirname(target)) || !writable(target)) return { reason: 'readonly' };
  return { target };
}

// ---------- extrair e conferir ----------
const run = (cmd, args, env) => new Promise((resolve, reject) => execFile(cmd, args, { env: env ? { ...process.env, ...env } : process.env, windowsHide: true, maxBuffer: 10_000_000, timeout: 600_000 }, (e, out, err) => (e ? reject(fail('extract', String(err || e.message).slice(0, 500))) : resolve(out))));
const powershell = () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const encoded = (script) => Buffer.from(script, 'utf16le').toString('base64');
/** Caminhos vão por variáveis de ambiente, nunca colados no texto do script. */
const UNZIP = "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory($env:SDESP_ZIP,$env:SDESP_OUT)";
async function extract(file, out, platform) {
  fs.mkdirSync(out, { recursive: true });
  if (platform === 'darwin') await run('/usr/bin/ditto', ['-x', '-k', file, out]);
  else if (platform === 'win32') await run(powershell(), ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(UNZIP)], { SDESP_ZIP: file, SDESP_OUT: out });
  else await run('tar', ['-xzf', file, '-C', out]);
}
/** A pasta/app extraído: tem que ser o nosso programa, na versão anunciada. No Mac, também a assinatura. */
async function verifyExtracted(out, { platform, version }) {
  const roots = fs.readdirSync(out).filter((n) => n !== '__MACOSX' && !n.startsWith('.'));
  if (roots.length !== 1) throw fail('package', 'o pacote não tem a forma esperada');
  const root = path.join(out, roots[0]);
  if (!fs.lstatSync(root).isDirectory()) throw fail('package');
  const res = platform === 'darwin' ? path.join(root, 'Contents', 'Resources', 'app') : path.join(root, 'resources', 'app');
  const exe = platform === 'darwin' ? path.join(root, 'Contents', 'MacOS', 'Stream Deck ESP') : path.join(root, platform === 'win32' ? 'Stream Deck ESP.exe' : 'Stream Deck ESP');
  let pkg; try { pkg = JSON.parse(fs.readFileSync(path.join(res, 'package.json'), 'utf8')); } catch { throw fail('package', 'sem package.json'); }
  if (pkg.name !== PKG_NAME || pkg.version !== version || !fs.existsSync(exe) || !fs.existsSync(path.join(res, 'main.cjs'))) throw fail('package', 'não é a versão anunciada');
  if (platform === 'darwin') {
    if (!roots[0].endsWith('.app')) throw fail('package');
    try {
      await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', root]);
      await run('/usr/bin/codesign', ['--verify', `-R=identifier "${BUNDLE_ID}"`, root]);
    } catch { throw fail('signature', 'a assinatura do app baixado não confere'); }
  }
  return root;
}

/** Baixa, confere e extrai numa pasta temporária AO LADO da instalação (mesmo disco: a troca é só renomear). Qualquer falha apaga a pasta e não toca no app. */
async function prepare({ release, target, platform, origin, onProgress, onPhase, downloadOptions }) {
  const stage = fs.mkdtempSync(path.join(path.dirname(target), STAGE_PREFIX));
  try {
    fs.writeFileSync(path.join(stage, 'marker.json'), JSON.stringify({ app: PKG_NAME, target }));
    const free = fs.statfsSync ? fs.statfsSync(stage) : null;
    if (free && free.bavail * free.bsize < release.asset.size * 5) throw fail('disk', 'pouco espaço em disco');
    const file = path.join(stage, release.asset.name);
    onPhase?.('downloading');
    await download(release.asset, file, origin, { ...downloadOptions, onProgress });
    onPhase?.('preparing');
    const next = await verifyExtracted((await extract(file, path.join(stage, 'n'), platform), path.join(stage, 'n')), { platform, version: release.version });
    fs.rmSync(file, { force: true });
    return { stage, next };
  } catch (e) {
    remove(stage);
    throw e.code && !/^E[A-Z]+$/.test(e.code) ? e : fail('disk', e.message);
  }
}
const remove = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* fica para a próxima abertura */ } };

/** Restos de atualizações anteriores (a versão antiga fica guardada até a nova abrir). Só apaga pastas nossas, marcadas com esta instalação. */
function cleanupStale(target) {
  const parent = path.dirname(target); let gone = 0;
  let names; try { names = fs.readdirSync(parent); } catch { return 0; }
  for (const n of names.filter((x) => x.startsWith(STAGE_PREFIX))) {
    const dir = path.join(parent, n);
    try {
      const m = JSON.parse(fs.readFileSync(path.join(dir, 'marker.json'), 'utf8'));
      if (m.app === PKG_NAME && m.target === target && fs.existsSync(target)) { remove(dir); gone++; }
    } catch { /* não é nossa */ }
  }
  return gone;
}

// ---------- ajudante que faz a troca com o app fechado ----------
const waitFile = async (file, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fs.existsSync(file)) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
/**
 * Copia o ajudante para a pasta temporária e o inicia solto do app. Só resolve depois que ele avisa que começou: se não começar, o app NÃO fecha.
 * plan: { stage, target, next, pid, result, relaunch: { args } | null }
 */
async function startHelper(plan, { platform, execPath, waitMs = 15_000 }) {
  const started = path.join(plan.stage, 'started'), planFile = path.join(plan.stage, 'plan.json');
  fs.writeFileSync(planFile, JSON.stringify({ ...plan, started, old: path.join(plan.stage, 'o') }));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  if (platform === 'win32') {
    // o PowerShell é do Windows: não depende do .exe que vai sair do lugar. O script vai codificado (sem interpolar nada) e o plano por variável de ambiente.
    const script = fs.readFileSync(path.join(__dirname, 'update-helper.ps1'), 'utf8');
    const args = ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded(script.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).map((l) => l.trim()).join('\n'))];
    const opts = { env: { ...env, SDESP_PLAN: planFile }, cwd: plan.stage, detached: true, stdio: 'ignore', windowsHide: true };
    let gone = false;
    spawn(powershell(), args, opts).on('error', () => { gone = true; }).on('exit', () => { gone = true; }).unref();
    // se ele já saiu sem avisar, não adianta esperar o prazo todo
    for (const t0 = Date.now(); Date.now() - t0 < waitMs && !gone && !fs.existsSync(started);) await new Promise((r) => setTimeout(r, 100));
    if (fs.existsSync(started)) return;
    // há máquinas em que o PowerShell solto não roda sem console: tenta por um "start" (a linha de comando continua sem nada de fora)
    spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'start', '""', '/min', powershell(), ...args], { ...opts, detached: false, windowsVerbatimArguments: true }).on('error', () => {}).unref();
  } else {
    const helper = path.join(plan.stage, 'update-helper.cjs');
    fs.copyFileSync(path.join(__dirname, 'update-helper.cjs'), helper);
    spawn(execPath, [helper, planFile], { env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, cwd: plan.stage, detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  }
  if (!(await waitFile(started, waitMs))) throw fail('helper', 'o ajudante de atualização não iniciou');
}

// ---------- pasta atual e reabertura ----------
/** No Windows, a pasta atual de um processo vivo não pode ser renomeada, e todo programa aberto pelo deck herda a nossa: quem sai dela é o app,
 *  logo ao abrir. Antes, os caminhos relativos vindos do ambiente viram absolutos, para continuarem apontando para o mesmo lugar. */
function leaveInstallDir(env = process.env, home = require('node:os').homedir()) {
  for (const k of ['DECK_DATA', 'DECK_CACHE', 'DECK_PLUGINS_DIR', 'DECK_LOGS']) if (env[k]) env[k] = path.resolve(env[k]);
  try { process.chdir(home); } catch { /* sem a pasta do usuário: fica onde está */ }
}
/** As opções da linha de comando que a versão nova precisa receber para abrir como a atual. */
const keptArgs = (argv, hidden) => [...argv.slice(1).filter((a) => a.startsWith('--user-data-dir=') || a === '--no-sandbox'), ...(hidden ? ['--hidden'] : [])];

// ---------- estado (usado pelo main.cjs: menu do ícone e página) ----------
/**
 * opts: { packaged, current, platform, arch, execPath, origin, settingsFile, resultFile, keep, log, onChange, quit, relaunchArgs(), download, pid }
 * Nada é instalado sem install(), que só vem de um clique. Falha numa verificação automática fica só no log.
 */
function createUpdater(opts) {
  const log = opts.log ?? (() => {}), origin = opts.origin ?? PRODUCTION;
  let auto = true, release = null, checking = null, installing = false, timer = null, first = null; let sweep;
  try { auto = JSON.parse(fs.readFileSync(opts.settingsFile, 'utf8')).check !== false; } catch { /* ligada de fábrica */ }
  const state = { current: opts.current, auto, phase: 'idle', latest: null, page: null, canInstall: false, reason: null, percent: 0, error: null, checkedAt: 0, updated: null };
  const set = (patch) => { Object.assign(state, patch); opts.onChange?.({ ...state }); };
  // resultado da troca anterior (escrito pelo ajudante)
  try {
    const r = JSON.parse(fs.readFileSync(opts.resultFile, 'utf8').replace(/^\uFEFF/, ''));
    fs.rmSync(opts.resultFile, { force: true });
    if (r.ok) state.updated = opts.current; else { state.phase = 'error'; state.error = 'swap'; log(`[atualização] a troca falhou: ${r.error}`); }
  } catch { /* não houve troca */ }
  const where = () => installTarget({ execPath: opts.execPath, platform: opts.platform, packaged: opts.packaged, keep: opts.keep });

  /** Uma verificação de cada vez: a pedida espera a automática e faz a própria (para saber dizer "sem internet"). Durante a instalação, nada. */
  async function check(manual = false) {
    while (checking) await checking;
    if (installing) return { ...state };
    checking = lookup(manual).finally(() => { checking = null; });
    await checking;
    return { ...state };
  }
  async function lookup(manual) {
    if (manual) set({ phase: 'checking', error: null });
    const kept = () => (state.error === 'swap' ? 'swap' : null);   // "a troca falhou" não some numa verificação automática
    try {
      const found = pickRelease(await fetchLatest(origin, opts.download), { current: opts.current, platform: opts.platform, arch: opts.arch, origin });
      release = found;
      const at = Date.now();
      // sem pacote para este sistema ainda (o do Mac entra depois): só aparece para quem pediu
      if (!found || (found.reason === 'no-package' && !manual)) set({ phase: 'idle', latest: null, page: null, canInstall: false, reason: null, error: null, checkedAt: at });
      else {
        const at2 = found.asset ? where() : { reason: found.reason };
        set({ phase: 'available', latest: found.version, page: releasePage(found.version, origin), canInstall: !!at2.target, reason: at2.reason ?? null, error: kept(), checkedAt: at });
      }
    } catch (e) {
      log(`[atualização] não consegui verificar: ${e.message}`);
      if (manual) set({ phase: state.latest ? 'available' : 'error', error: 'check' });
    }
  }

  async function install() {
    if (installing) return false;
    installing = true;
    let stage = null;
    try {
      while (checking) await checking;   // o clique vale mesmo no meio de uma verificação
      if (state.phase !== 'available' || !state.canInstall || !release?.asset) return false;
      const at = where();
      if (!at.target) { set({ canInstall: false, reason: at.reason }); return false; }
      set({ phase: 'downloading', percent: 0, error: null });
      let shown = 0;
      const p = await prepare({
        release, target: at.target, platform: opts.platform, origin, downloadOptions: opts.download,
        onProgress: (got, size) => { const pc = Math.floor((got * 100) / size); if (pc !== shown) { shown = pc; set({ percent: pc }); } },
        onPhase: (phase) => set({ phase }),
      });
      stage = p.stage;
      set({ phase: 'installing' });
      await (opts.startHelper ?? startHelper)({ stage, target: at.target, next: p.next, pid: opts.pid ?? process.pid, result: opts.resultFile, relaunch: { args: opts.relaunchArgs?.() ?? [] } }, { platform: opts.platform, execPath: opts.execPath });
      log(`[atualização] instalando ${release.version}: o app vai fechar`);
      opts.quit();
      return true;
    } catch (e) {
      log(`[atualização] falhou (${e.code ?? '?'}): ${e.message}`);
      if (stage) remove(stage);
      set({ phase: 'available', error: ['hash', 'network', 'disk', 'signature', 'package', 'extract', 'helper'].includes(e.code) ? e.code : 'other' });
      return false;
    } finally { if (!stage || state.phase !== 'installing') installing = false; }
  }

  function setAuto(on) {
    auto = !!on;
    try { fs.mkdirSync(path.dirname(opts.settingsFile), { recursive: true }); fs.writeFileSync(opts.settingsFile, JSON.stringify({ check: auto })); } catch (e) { log(`[atualização] não gravei a opção: ${e.message}`); }
    set({ auto });
    if (auto) void check(false);
  }
  /** Verifica um pouco depois de abrir e de tempos em tempos, só com a opção ligada. */
  function start({ delayMs = 15_000, everyMs = 6 * 3600_000 } = {}) {
    const at = where();
    if (at.target) { sweep = setTimeout(() => { if (!installing) cleanupStale(at.target); }, Math.min(delayMs, 20_000)); sweep.unref?.(); }   // o preparo de uma instalação em andamento não é resto
    const tick = () => { if (auto) void check(false); };
    first = setTimeout(tick, delayMs); first.unref?.();
    timer = setInterval(tick, everyMs); timer.unref?.();
    set({});   // a tela recebe o estado já na abertura (inclusive com a verificação desligada e o aviso de troca que falhou)
  }
  const stop = () => { clearTimeout(first); clearTimeout(sweep); clearInterval(timer); };
  return { start, stop, check, install, setAuto, get state() { return { ...state }; } };
}

module.exports = { createUpdater, REPO, PRODUCTION, STAGE_PREFIX, fail, testOrigin, originFor, parseVersion, isNewer, assetName, assetUrl, releasePage, pickRelease, allowedUrl, fetchLatest, download, installTarget, extract, verifyExtracted, prepare, cleanupStale, remove, startHelper, leaveInstallDir, keptArgs };
