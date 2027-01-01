// Stream Deck (app de barra de menu). O Electron é só a casca: o servidor é o mesmo código Node de ../node, compilado em ./server e rodando como
// PROCESSO FILHO (o próprio executável do Electron em modo Node: ELECTRON_RUN_AS_NODE). A placa depende do servidor, não da janela:
// fechar a janela destrói o Chromium (devolve a memória) e o servidor segue rodando; o ícone na barra de menu abre a janela de novo.
const { app, BrowserWindow, Tray, Menu, dialog, shell, nativeImage, session, powerMonitor } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const { watchLinuxLock } = require('./linux-lock.cjs');
const { isLinuxAutostartEnabled, setLinuxAutostart, syncLinuxAutostart } = require('./linux-autostart.cjs');
const { createUpdater, originFor, leaveInstallDir, keptArgs } = require('./update.cjs');
const { addOwnerHeader } = require('./owner-header.cjs');
const { answers, foreignOnPort } = require('./port-check.cjs');

leaveInstallDir();   // antes de tudo: nada (servidor, navegador, programas abertos) deve ficar com a pasta atual dentro do app
const PORT = Number(process.env.DECK_PORT || 8765);
const ORIGIN = `http://localhost:${PORT}`;
// "localhost" na janela é sempre o 127.0.0.1, onde o nosso servidor escuta (em ::1 poderia responder outro programa, e a janela manda a chave do dono)
app.commandLine.appendSwitch('host-resolver-rules', 'MAP localhost 127.0.0.1');
const SERVER_MAIN = path.join(__dirname, 'server', 'src', 'main.js');
const REPO = path.resolve(__dirname, '..');   // raiz do repositório (só em desenvolvimento)

// ---------- pastas de dados ----------
// App instalado: tudo na pasta de dados do app (macOS: ~/Library/Application Support/Stream Deck ESP). Em desenvolvimento (electron .): usa as pastas do repositório (data/ e node/plugins/).
// Qualquer DECK_* de fora (testes) vence.
function dirs() {
  if (app.isPackaged) {
    const base = app.getPath('userData');
    return { data: path.join(base, 'dados'), cache: path.join(base, 'cache'), plugins: path.join(base, 'plugins'), logs: process.env.DECK_LOGS || app.getPath('logs') };
  }
  return { data: path.join(REPO, 'data'), cache: path.join(REPO, 'data', 'cache'), plugins: path.join(REPO, 'node', 'plugins'), logs: path.join(os.tmpdir(), 'streamdeck-app-logs') };
}
const D = dirs();
for (const [k, v] of [['DECK_DATA', D.data], ['DECK_CACHE', D.cache], ['DECK_PLUGINS_DIR', D.plugins]]) if (!process.env[k]) process.env[k] = v;
const DATA = path.resolve(process.env.DECK_DATA);

// ---------- idioma (menu e diálogos do app; a página tem o dela, em /api/i18n) ----------
// O texto em português é a chave. A escolha é a mesma da página (settings.json -> lang); sem escolha, segue o idioma do sistema.
const EN = {
  'Não consegui importar tudo': 'Could not import everything', 'O servidor parou': 'The server stopped',
  'O servidor do Stream Deck caiu várias vezes seguidas.\nVeja o log em:\n{log}': 'The Stream Deck server crashed several times in a row.\nSee the log at:\n{log}',
  'Usar o que está rodando': 'Use the running one', 'Sair': 'Quit', 'Já existe um servidor do Stream Deck na porta {port}.': 'A Stream Deck server already exists on port {port}.',
  'Provavelmente é o node/iniciar.sh do projeto. Posso abrir a janela dele, ou você fecha aquele e abre o app de novo.': 'It is probably the project\'s node/iniciar.sh. I can open its window, or you can close that one and open the app again.',
  'A porta {port} está em uso por outra conta deste computador (ou por outro programa).': 'Port {port} is in use by another account on this computer (or by another program).',
  'Outro programa usa a porta {port}…': 'Another program is using port {port}…', 'Outro programa também está usando a porta {port}.': 'Another program is also using port {port}.',
  'O app continua funcionando, mas "localhost:{port}" no navegador pode abrir o outro programa. Use http://127.0.0.1:{port} ou mude a porta dele. No OBS, pode ser um plugin de outro fabricante (MiraBox, Ulanzi) ou o servidor WebSocket fora da porta padrão, 4455.': 'The app keeps working, but "localhost:{port}" in a browser may open the other program. Use http://127.0.0.1:{port} or change its port. In OBS, it may be a plugin from another vendor (MiraBox, Ulanzi) or the WebSocket server not on its default port, 4455.',
  'Abrir no navegador': 'Open in browser', 'OK': 'OK', 'Tentar de novo': 'Try again',
  'O app não consegue abrir assim. Feche o outro programa ou mude a porta dele e tente de novo. No OBS, pode ser um plugin de outro fabricante (MiraBox, Ulanzi) ou o servidor WebSocket fora da porta padrão, 4455.': 'The app cannot start like this. Close the other program or change its port, then try again. In OBS, it may be a plugin from another vendor (MiraBox, Ulanzi) or the WebSocket server not on its default port, 4455.',
  'O servidor não iniciou': 'The server did not start', 'Veja o log em:\n{log}': 'See the log at:\n{log}',
  'Iniciando…': 'Starting…', 'Servidor parado': 'Server stopped', 'Placa conectada ({ip})': 'Board connected ({ip})', 'Placa aguardando pareamento': 'Board waiting to pair', 'Aguardando a placa': 'Waiting for the board',
  'MiraBox N4 Pro conectado': 'MiraBox N4 Pro connected', 'MiraBox N4 Pro: procurando': 'MiraBox N4 Pro: searching', 'MiraBox N4 Pro: desligado': 'MiraBox N4 Pro: off',
  'MiraBox N4 Pro: feche o programa oficial (Stream Dock)': 'MiraBox N4 Pro: close the official app (Stream Dock)', 'MiraBox N4 Pro: USB indisponível': 'MiraBox N4 Pro: USB unavailable',
  '{d200} conectado': '{d200} connected', '{d200}: procurando': '{d200}: searching', '{d200}: desligado': '{d200}: off',
  '{d200}: feche o Ulanzi Studio': '{d200}: close Ulanzi Studio', '{d200}: USB indisponível': '{d200}: USB unavailable',
  'Abrir Stream Deck ESP': 'Open Stream Deck ESP', 'Parear placa ESP (90 s)': 'Pair ESP board (90 s)', 'Abrir ao ligar o Mac': 'Open when the Mac starts', 'Abrir ao iniciar o sistema': 'Open at system startup',
  'Verificar atualizações': 'Check for updates', 'Verificar atualizações automaticamente': 'Check for updates automatically', 'Atualizar para a versão {v}': 'Update to version {v}', 'Versão {v} disponível (abrir a página)': 'Version {v} available (open the page)',
  'Baixando a atualização… {p}%': 'Downloading the update… {p}%', 'Instalando a atualização…': 'Installing the update…', 'Atualizar agora': 'Update now', 'Abrir a página': 'Open the page', 'Depois': 'Later', 'Atualização': 'Update',
  'Há uma versão nova: {v}.': 'A new version is available: {v}.', 'Você já está na versão mais recente ({v}).': 'You already have the latest version ({v}).', 'O app fecha, troca de versão e abre de novo. Seus botões e ajustes não mudam.': 'The app closes, switches versions and opens again. Your buttons and settings do not change.',
  'Não consegui verificar agora. Confira a internet.': 'Could not check right now. Check your internet connection.', 'O download falhou. Confira a internet e tente de novo.': 'The download failed. Check your internet connection and try again.',
  'O arquivo baixado não confere com o publicado. Nada foi alterado.': 'The downloaded file does not match the published one. Nothing was changed.', 'A assinatura do app baixado não confere. Nada foi alterado.': 'The signature of the downloaded app does not match. Nothing was changed.',
  'Não consegui abrir o pacote baixado. Nada foi alterado.': 'Could not open the downloaded package. Nothing was changed.', 'Não há espaço ou permissão para preparar a atualização. Nada foi alterado.': 'Not enough space or permission to prepare the update. Nothing was changed.',
  'Não consegui iniciar a instalação. Nada foi alterado.': 'Could not start the installation. Nothing was changed.', 'Não foi possível trocar os arquivos. A versão anterior continua instalada.': 'Could not replace the files. The previous version is still installed.', 'A atualização falhou. Nada foi alterado.': 'The update failed. Nothing was changed.',
  'Rodando pelo código-fonte: atualize com git.': 'Running from source: update with git.', 'Sem permissão para escrever na pasta do app: baixe pela página.': 'No permission to write to the app folder: download it from the page.', 'Instalação fora do padrão: baixe pela página.': 'Non-standard installation: download it from the page.',
  'Esta versão não tem como ser conferida: baixe pela página.': 'This version cannot be verified: download it from the page.', 'Ainda não há pacote para este sistema.': 'There is no package for this system yet.',
  'Mostrar a pasta de dados': 'Show the data folder', 'Mostrar o log do servidor': 'Show the server log', 'Sair do Stream Deck ESP': 'Quit Stream Deck ESP',
};
function lang() {
  try { const l = JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8')).lang; if (l === 'pt' || l === 'en') return l; } catch { /* sem escolha ainda */ }
  return /^pt/i.test(app.getLocale()) ? 'pt' : 'en';
}
const L = (pt, vars) => { let o = lang() === 'en' ? (EN[pt] ?? pt) : pt; for (const k in vars || {}) o = o.replace(`{${k}}`, vars[k]); return o; };

// ---------- log do servidor (arquivo com rotação simples) ----------
fs.mkdirSync(D.logs, { recursive: true });
const LOG = path.join(D.logs, 'servidor.log');
// Limite também com o app aberto: passou de 2 MB, vira servidor.log.1 (só uma cópia: no máximo ~4 MB no total).
const LOG_MAX = 2_000_000;
let logSize = 0; try { logSize = fs.statSync(LOG).size; } catch { /* ainda não existe */ }
let logFd = fs.openSync(LOG, 'a');
function logWrite(data) {
  try {
    if (logSize > LOG_MAX) { fs.closeSync(logFd); try { fs.renameSync(LOG, LOG + '.1'); } catch { /* segue no mesmo arquivo */ } logFd = fs.openSync(LOG, 'w'); logSize = 0; }
    logSize += fs.writeSync(logFd, data);
  } catch { /* sem log é melhor que derrubar o app */ }
}
const log = (s) => logWrite(`[${new Date().toISOString()}] ${s}\n`);

// ---------- anúncio mDNS (a placa acha o servidor por _streamdeck._tcp) ----------
// macOS: feito aqui pelo `dns-sd`. Windows e Linux: o servidor Node anuncia sozinho (bonjour-service), então este trecho não faz nada.
// Registrado pelo `dns-sd` do macOS (que fala com o mDNSResponder do sistema). Mandar o multicast direto de dentro do app exige a permissão
// "Rede local" e falhava com EHOSTUNREACH; registrando pelo serviço do sistema o app não precisa dela. Fica rodando enquanto o app roda.
let adv = null;
function startAdvertise() {
  if (process.platform !== 'darwin' || process.env.DECK_NOMDNS || quitting) return;   // Windows/Linux: o próprio servidor anuncia (bonjour-service, em JS)
  const name = `Stream Deck (${os.hostname().split('.')[0]})`;
  adv = spawn('/usr/bin/dns-sd', ['-R', name, '_streamdeck._tcp', 'local', String(PORT), 'v=1'], { stdio: ['ignore', 'pipe', 'pipe'] });
  log(`[mdns] registrando "${name}" _streamdeck._tcp porta ${PORT} (dns-sd pid ${adv.pid})`);
  adv.stdout.on('data', (d) => { const line = String(d).trim().split('\n').slice(-1)[0]; if (/error|fail|conflict|collision|renam/i.test(line)) log('[mdns] ' + line); });   // o aviso de "registrado" se repetia sem parar
  adv.on('error', (e) => log('[mdns] erro: ' + e));
  adv.on('exit', (code) => { adv = null; if (!quitting) { log(`[mdns] dns-sd saiu (${code}); registrando de novo em 5 s`); setTimeout(startAdvertise, 5000); } });
}
function stopAdvertise() { try { adv && adv.kill('SIGTERM'); } catch { /* já saiu */ } }

// ---------- atualização (verificação e instalação com um clique: update.cjs) ----------
const UPDATE_ERRORS = {
  check: 'Não consegui verificar agora. Confira a internet.', network: 'O download falhou. Confira a internet e tente de novo.', hash: 'O arquivo baixado não confere com o publicado. Nada foi alterado.',
  signature: 'A assinatura do app baixado não confere. Nada foi alterado.', package: 'Não consegui abrir o pacote baixado. Nada foi alterado.', extract: 'Não consegui abrir o pacote baixado. Nada foi alterado.',
  disk: 'Não há espaço ou permissão para preparar a atualização. Nada foi alterado.', helper: 'Não consegui iniciar a instalação. Nada foi alterado.', swap: 'Não foi possível trocar os arquivos. A versão anterior continua instalada.', other: 'A atualização falhou. Nada foi alterado.',
};
const UPDATE_REASONS = { dev: 'Rodando pelo código-fonte: atualize com git.', readonly: 'Sem permissão para escrever na pasta do app: baixe pela página.', layout: 'Instalação fora do padrão: baixe pela página.', sandbox: 'Instalação fora do padrão: baixe pela página.', 'no-package': 'Ainda não há pacote para este sistema.' };
let updater = null;
function startUpdater() {
  const origin = originFor({ packaged: app.isPackaged, appDir: __dirname, env: process.env });
  if (origin.test) log(`[atualização] origem de TESTE: ${origin.api}`);
  updater = createUpdater({
    packaged: app.isPackaged, current: app.getVersion(), platform: process.platform, arch: process.arch, execPath: process.execPath, origin, log,
    settingsFile: path.join(DATA, 'update.json'), resultFile: path.join(DATA, 'update-result.json'), keep: [DATA, D.cache, D.plugins, D.logs], quit: () => app.quit(),
    relaunchArgs: () => keptArgs(process.argv, !win || win.isDestroyed()),
    onChange: () => { sendUpdateState(); if (tray) { const s = updater?.state; const sig = s ? `${s.phase}|${s.latest}|${s.auto}|${Math.floor(s.percent / 10)}` : ''; if (sig !== updateSig) { updateSig = sig; tray.setContextMenu(buildMenu()); } } },
  });
  updater.start();
}
let updateSig = '';
function sendUpdateState() { if (updater && child?.connected) child.send({ update: updater.state }, () => {}); }
/** Pedidos da página (chegam pelo servidor, só de localhost): o clique em "Atualizar" é o único caminho para instalar, além do menu. */
function updateRequest(m) {
  if (!updater) return;
  if (m.action === 'check') void updater.check(true);
  else if (m.action === 'install') void updater.install();
  else if (m.action === 'auto') updater.setAuto(m.value === true);
  sendUpdateState();
}
async function installFromMenu() {
  if (await updater.install()) return;
  const e = updater.state.error; if (e) dialog.showErrorBox(L('Atualização'), L(UPDATE_ERRORS[e] ?? UPDATE_ERRORS.other));
}
async function checkFromMenu() {
  const s = await updater.check(true);
  if (s.error === 'check') { dialog.showErrorBox(L('Atualização'), L(UPDATE_ERRORS.check)); return; }
  if (s.phase !== 'available') { await dialog.showMessageBox({ type: 'info', message: L('Você já está na versão mais recente ({v}).', { v: s.current }) }); return; }
  const r = await dialog.showMessageBox({ type: 'question', buttons: [s.canInstall ? L('Atualizar agora') : L('Abrir a página'), L('Depois')], defaultId: 0, cancelId: 1, message: L('Há uma versão nova: {v}.', { v: s.latest }),
    detail: s.canInstall ? L('O app fecha, troca de versão e abre de novo. Seus botões e ajustes não mudam.') : L(UPDATE_REASONS[s.reason] ?? 'Esta versão não tem como ser conferida: baixe pela página.') });
  if (r.response !== 0) return;
  if (s.canInstall) await installFromMenu(); else void shell.openExternal(s.page);
}
function updateMenu() {
  const s = updater?.state; if (!s) return [];
  const item = s.phase === 'downloading' ? { label: L('Baixando a atualização… {p}%', { p: s.percent }), enabled: false }
    : ['preparing', 'installing'].includes(s.phase) ? { label: L('Instalando a atualização…'), enabled: false }
    : s.phase === 'available' && s.canInstall ? { label: L('Atualizar para a versão {v}', { v: s.latest }), click: () => { void installFromMenu(); } }
    : s.phase === 'available' ? { label: L('Versão {v} disponível (abrir a página)', { v: s.latest }), click: () => { void shell.openExternal(s.page); } }
    : { label: L('Verificar atualizações'), enabled: s.phase !== 'checking', click: () => { void checkFromMenu(); } };
  return [item, { label: L('Verificar atualizações automaticamente'), type: 'checkbox', checked: s.auto, click: (m) => updater.setAuto(m.checked) }, { type: 'separator' }];
}

// ---------- servidor ----------
let child = null, serverUp = false, quitting = false, restarts = [], usingExternal = false, locked = false;
const get = (p, ms = 1500) => new Promise((resolve) => {
  const r = http.get({ host: '127.0.0.1', port: PORT, path: p, timeout: ms }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(b) }); } catch { resolve({ status: res.statusCode, json: null }); } }); });
  r.on('error', () => resolve(null)); r.on('timeout', () => { r.destroy(); resolve(null); });
});
const post = (p) => new Promise((resolve) => { const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method: 'POST', timeout: 2000 }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }); r.on('error', () => resolve(0)); r.end(); });
// Windows: o primeiro pedido espera compilar o PowerShell que identifica a conta, por isso o prazo maior
const waitServer = async (ms = process.platform === 'win32' ? 45000 : 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = await get('/api/status'); if (r && r.status === 200) return true; await new Promise((s) => setTimeout(s, 250)); } return false; };

function startServer() {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', DECK_PARENT_PID: String(process.pid), DECK_APP_VERSION: app.getVersion(), DECK_USB: '1', DECK_HID: '1', DECK_SELF_APP: [...new Set([app.getName(), path.basename(process.execPath), path.basename(process.execPath, path.extname(process.execPath)), 'io.github.loez.stream-deck-esp'])].join('|'), ...(process.platform === 'darwin' ? { DECK_NOMDNS: '1' } : {}) };   // o anúncio mDNS é feito por este processo (startAdvertise)   // o filho (e os plugins que ele inicia) rodam o executável do Electron como Node
  child = spawn(process.execPath, [SERVER_MAIN], { env, cwd: os.homedir(), stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });   // ipc: aviso de dormir/acordar
  log(`servidor iniciado (pid ${child.pid})`);
  child.on('message', (m) => { if (m?.listening) serverUp = true; if (m?.update) updateRequest(m.update); });
  setTimeout(() => { if (locked && child?.connected) child.send({ power: 'lock-screen' }, () => {}); }, 3000);   // reiniciou com a tela bloqueada: o servidor precisa saber
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => logWrite(d));
  child.on('exit', (code, sig) => {
    log(`servidor saiu (código ${code}, sinal ${sig})`); child = null; serverUp = false;
    if (quitting) return;
    const now = Date.now(); restarts = restarts.filter((t) => now - t < 60_000); restarts.push(now);
    if (restarts.length > 4) { dialog.showErrorBox(L('O servidor parou'), L('O servidor do Stream Deck caiu várias vezes seguidas.\nVeja o log em:\n{log}', { log: LOG })); return; }
    setTimeout(startServer, 1000 * restarts.length);   // volta sozinho, com espera crescente
  });
}
function stopServer() { return new Promise((resolve) => { if (!child) return resolve(); const c = child; const t = setTimeout(() => { try { c.kill('SIGKILL'); } catch { /* já saiu */ } resolve(); }, 3000); c.once('exit', () => { clearTimeout(t); resolve(); }); askQuit(c, resolve); }); }
// pelo IPC o servidor limpa os aparelhos e os plugins em todos os sistemas (no Windows o kill encerra na hora); sem IPC, SIGTERM
function askQuit(c, resolve) { const term = () => { try { c.kill('SIGTERM'); } catch { resolve(); } }; try { if (c.connected) c.send({ quit: true }, (e) => { if (e) term(); }); else term(); } catch { term(); } }

// outro programa na mesma porta (só em ::1; o nosso escuta em IPv4): avisa uma vez e deixa o item no menu enquanto durar
let portTaken = false, portWarned = false;
async function warnPort() {
  const r = await dialog.showMessageBox({ type: 'warning', buttons: [L('OK'), L('Abrir no navegador')], defaultId: 0, cancelId: 0, message: L('Outro programa também está usando a porta {port}.', { port: PORT }), detail: L('O app continua funcionando, mas "localhost:{port}" no navegador pode abrir o outro programa. Use http://127.0.0.1:{port} ou mude a porta dele. No OBS, pode ser um plugin de outro fabricante (MiraBox, Ulanzi) ou o servidor WebSocket fora da porta padrão, 4455.', { port: PORT }) });
  if (r.response === 1) void shell.openExternal(`http://127.0.0.1:${PORT}`);
}
async function checkPort() {
  const taken = await foreignOnPort(PORT);
  if (taken === portTaken) return;
  portTaken = taken; log(taken ? `porta ${PORT}: outro programa também responde nela` : `porta ${PORT}: livre de novo`);
  if (tray) tray.setContextMenu(buildMenu());
  if (taken && !portWarned) { portWarned = true; void warnPort(); }
}

async function ensureServer() {
  for (;;) {
    const existing = await get('/api/status');
    if (existing && existing.status === 200) {   // porta já ocupada por um servidor do Stream Deck (ex.: node/iniciar.sh)
      const r = await dialog.showMessageBox({ type: 'question', buttons: [L('Usar o que está rodando'), L('Sair')], defaultId: 0, cancelId: 1, message: L('Já existe um servidor do Stream Deck na porta {port}.', { port: PORT }), detail: L('Provavelmente é o node/iniciar.sh do projeto. Posso abrir a janela dele, ou você fecha aquele e abre o app de novo.') });
      if (r.response !== 0) return false;
      usingExternal = true; return true;
    }
    if (!existing && !(await answers('127.0.0.1', PORT))) break;   // porta livre
    // outro programa (ou o app de outra conta) já está com a porta: sem ela o nosso servidor não abre
    const r = await dialog.showMessageBox({ type: 'warning', buttons: [L('Tentar de novo'), L('Sair')], defaultId: 0, cancelId: 1, message: L('A porta {port} está em uso por outra conta deste computador (ou por outro programa).', { port: PORT }), detail: L('O app não consegue abrir assim. Feche o outro programa ou mude a porta dele e tente de novo. No OBS, pode ser um plugin de outro fabricante (MiraBox, Ulanzi) ou o servidor WebSocket fora da porta padrão, 4455.') });
    if (r.response !== 0) return false;
  }
  startServer();
  if (!(await waitServer())) {
    const busy = (await answers('127.0.0.1', PORT)) || (await foreignOnPort(PORT));
    dialog.showErrorBox(L('O servidor não iniciou'), (busy ? L('A porta {port} está em uso por outra conta deste computador (ou por outro programa).', { port: PORT }) + '\n\n' : '') + L('Veja o log em:\n{log}', { log: LOG })); return false;
  }
  return true;
}

// ---------- janela (criada sob demanda e destruída ao fechar) ----------
function originOf(url) { try { return new URL(url).origin; } catch { return ''; } }
let win = null;
function openWindow() {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  win = new BrowserWindow({
    width: 1180, height: 780, minWidth: 720, minHeight: 520, title: 'Stream Deck ESP', backgroundColor: '#1b1c20', show: false, autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; if (process.platform === 'darwin' && app.dock) app.dock.hide(); });   // sem janela: só o ícone da barra de menu
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (originOf(url) !== ORIGIN) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });   // origem exata: um prefixo aceitaria localhost:87650
  win.loadURL(ORIGIN + '/');
  if (process.platform === 'darwin' && app.dock) app.dock.show();
}

// ---------- ícone da barra de menu ----------
let tray = null, shown = '', status = { connected: false, key: 'Iniciando…' }, n4Key = '', d200Line = null, espShown = true;   // n4Key / d200Line: linhas dos aparelhos USB (vazias = nunca vistos)
const D200_STATES = { connected: '{d200} conectado', searching: '{d200}: procurando', off: '{d200}: desligado', busy: '{d200}: feche o Ulanzi Studio', unavailable: '{d200}: USB indisponível' };
const d200Text = () => (d200Line ? L(d200Line.key, { d200: d200Line.name }) : '');
const N4_STATES = { connected: 'MiraBox N4 Pro conectado', searching: 'MiraBox N4 Pro: procurando', off: 'MiraBox N4 Pro: desligado', busy: 'MiraBox N4 Pro: feche o programa oficial (Stream Dock)', unavailable: 'MiraBox N4 Pro: USB indisponível' };
function trayIcon() {
  if (process.platform === 'darwin') {   // modelo (só o alfa importa): o macOS pinta conforme o tema
    const img = nativeImage.createFromPath(path.join(__dirname, 'build', 'trayTemplate.png'));
    if (!img.isEmpty()) { img.setTemplateImage(true); return img; }
    return nativeImage.createEmpty();
  }
  const img = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));   // Windows/Linux: o ícone colorido do app (o modelo preto sumiria numa barra escura)
  return img.isEmpty() ? img : img.resize({ width: 20, height: 20 });
}
const statusText = () => L(status.key, status.vars);
const getLogin = () => (process.platform === 'linux' ? isLinuxAutostartEnabled() : app.getLoginItemSettings().openAtLogin);
const setLogin = (on) => {
  try {
    if (process.platform === 'linux') setLinuxAutostart(on, { execPath: process.execPath, iconPath: path.join(__dirname, 'build', 'icon.png') });
    else app.setLoginItemSettings({ openAtLogin: on, openAsHidden: true });
  } catch (e) { log(`início automático: ${e.message}`); }
};
function buildMenu() {
  const login = getLogin();
  return Menu.buildFromTemplate([
    { label: L('Abrir Stream Deck ESP'), click: openWindow },
    ...(espShown ? [{ label: statusText(), enabled: false }] : []),
    ...(n4Key ? [{ label: L(n4Key), enabled: false }] : []),
    ...(d200Line ? [{ label: d200Text(), enabled: false }] : []),
    ...(portTaken ? [{ label: L('Outro programa usa a porta {port}…', { port: PORT }), click: () => { void warnPort(); } }] : []),
    { type: 'separator' },
    { label: L('Parear placa ESP (90 s)'), click: async () => { await post('/api/pairing/start'); openWindow(); } },
    { label: process.platform === 'darwin' ? L('Abrir ao ligar o Mac') : L('Abrir ao iniciar o sistema'), type: 'checkbox', checked: login, enabled: app.isPackaged, click: (m) => { setLogin(m.checked); if (tray) tray.setContextMenu(buildMenu()); } },
    { type: 'separator' },
    { label: L('Mostrar a pasta de dados'), click: () => shell.openPath(DATA) },
    { label: L('Mostrar o log do servidor'), click: () => shell.showItemInFolder(LOG) },
    { type: 'separator' },
    ...updateMenu(),
    { label: L('Sair do Stream Deck ESP'), accelerator: 'CommandOrControl+Q', click: () => app.quit() },
  ]);
}
async function refreshStatus() {
  const [r, devs] = await Promise.all([get('/api/status', 1200), get('/api/devices', 1200)]);
  const n4 = Array.isArray(devs?.json) ? devs.json.find((d) => d.id === 'n4') : null;   // só aparece depois que o N4 foi visto
  n4Key = (n4 && N4_STATES[n4.status?.state]) || '';
  const d2 = Array.isArray(devs?.json) ? devs.json.find((d) => d.id === 'd200') : null;
  d200Line = d2 && D200_STATES[d2.status?.state] ? { key: D200_STATES[d2.status.state], name: String(d2.name) } : null;
  const s = r && r.json;
  // a linha da placa ESP sai do menu para quem só usa aparelho USB (mesma regra do seletor da página); 'Servidor parado' sempre aparece
  const shownDev = (d) => d.connected || d.present || d.configured, list = Array.isArray(devs?.json) ? devs.json : [];
  espShown = !s || list.some((d) => d.id === 'esp' && shownDev(d)) || !list.some((d) => d.id !== 'esp' && shownDev(d));
  status = !s ? { connected: false, key: 'Servidor parado' } : s.connected ? { connected: true, key: 'Placa conectada ({ip})', vars: { ip: s.board_ip } } : s.unpaired_ip ? { connected: false, key: 'Placa aguardando pareamento' } : { connected: false, key: 'Aguardando a placa' };
  const now = lang() + '|' + espShown + '|' + statusText() + '|' + n4Key + '|' + d200Text();   // o idioma entra na comparação: trocar de idioma refaz o menu
  if (tray && now !== shown) { shown = now; tray.setToolTip([espShown ? `Stream Deck ESP: ${statusText()}` : 'Stream Deck ESP', n4Key && L(n4Key), d200Text()].filter(Boolean).join('\n')); tray.setContextMenu(buildMenu()); }   // só refaz o menu se mudou (um menu aberto não fecha)
}

// ---------- ciclo de vida ----------
let stopLockWatch = () => {};
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => app.quit());   // encerrar pelo terminal também desliga o servidor
if (!app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', (_e, argv) => { if (!Array.isArray(argv) || !argv.includes('--hidden')) openWindow(); });
  app.on('activate', () => openWindow());                      // clique no ícone do Dock
  app.on('window-all-closed', () => { /* continua na barra de menu */ });
  app.on('before-quit', (e) => { if (quitting) return; quitting = true; updater?.stop(); stopAdvertise(); stopLockWatch(); if (child) { e.preventDefault(); stopServer().then(() => app.quit()); } });

  app.whenReady().then(async () => {
    if (process.platform === 'linux' && app.isPackaged) syncLinuxAutostart({ execPath: process.execPath, iconPath: path.join(__dirname, 'build', 'icon.png') });
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));   // a página não precisa de câmera, localização etc.
    addOwnerHeader(session.defaultSession, { keyFile: path.join(DATA, 'owner-key'), ports: [PORT, Number(process.env.DECK_PLUGIN_PORT || 3907)], enabled: () => !usingExternal && serverUp });   // sem o nosso servidor na porta, a chave não vai para ninguém
    tray = new Tray(trayIcon()); tray.setToolTip('Stream Deck ESP'); tray.setContextMenu(buildMenu());
    tray.on('click', () => { /* o menu abre sozinho */ });
    const sendPower = (power) => { log(`computador: ${power}`); if (power === 'lock-screen' || power === 'unlock-screen') locked = power === 'lock-screen'; if (child?.connected) child.send({ power }, () => {}); };
    for (const power of ['suspend', 'resume', 'lock-screen', 'unlock-screen']) powerMonitor.on(power, () => sendPower(power));
    stopLockWatch = watchLinuxLock(sendPower, log);
    if (!(await ensureServer())) { app.quit(); return; }
    if (!usingExternal) startAdvertise();
    startUpdater();
    await refreshStatus(); setInterval(refreshStatus, 5000);
    void checkPort(); setInterval(checkPort, 30_000);   // o outro programa pode abrir depois
    const startHidden = process.argv.includes('--hidden');
    const hidden = startHidden || (app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin);   // aberto no login ou com --hidden: fica só na barra de menu
    if (hidden) { if (app.dock) app.dock.hide(); } else openWindow();
    log(`app pronto: ${ORIGIN} (${usingExternal ? 'servidor externo' : 'servidor próprio'})`);
  });
}
