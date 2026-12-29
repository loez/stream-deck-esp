// Monitora bloqueio/desbloqueio de tela no Linux via D-Bus (o Electron não dispara lock-screen/unlock-screen no Linux).
// Escuta ActiveChanged em org.freedesktop.ScreenSaver (KDE, XFCE, LXQt) e nas variantes GNOME, Cinnamon e MATE.
const { spawn } = require('node:child_process');

const LOCK_INTERFACES = [
  'org.freedesktop.ScreenSaver',
  'org.gnome.ScreenSaver',
  'org.cinnamon.ScreenSaver',
  'org.mate.ScreenSaver',
];

const SIGNAL_RE = /^signal\b.*interface=org\.(?:freedesktop|gnome|cinnamon|mate)\.ScreenSaver;\s*member=ActiveChanged\b/;
const HEADER_RE = /^(?:signal|method call|method return|error)\b/;
const BOOL_RE = /^\s*boolean\s+(true|false)\b/;

/** Argumentos do `dbus-monitor` para receber só os sinais de bloqueio de tela. */
function dbusMonitorArgs() {
  return ['--session', ...LOCK_INTERFACES.map((iface) => `type='signal',interface='${iface}',member='ActiveChanged'`)];
}

/** Parser incremental da saída de `dbus-monitor`; deduplica eventos repetidos (ex.: GNOME emite em duas interfaces). */
function createLockParser(onEvent) {
  let buf = '';
  let awaitingBool = false;
  let locked = null;
  return function feed(chunk) {
    buf += String(chunk);
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (SIGNAL_RE.test(line)) { awaitingBool = true; continue; }
      if (awaitingBool) {
        const m = BOOL_RE.exec(line);
        if (m) {
          awaitingBool = false;
          const next = m[1] === 'true';
          if (next !== locked) { locked = next; onEvent(next ? 'lock-screen' : 'unlock-screen'); }
          continue;
        }
        if (HEADER_RE.test(line)) awaitingBool = false;
      }
    }
  };
}

/** Inicia `dbus-monitor` em segundo plano no Linux e devolve função para encerrá-lo. */
function watchLinuxLock(onEvent, log = () => {}, spawnFn = spawn) {
  if (process.platform !== 'linux') return () => {};
  let proc = null;
  try {
    proc = spawnFn('dbus-monitor', dbusMonitorArgs(), { stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (e) {
    log(`[lock] dbus-monitor indisponível: ${e.message}`);
    return () => {};
  }
  const feed = createLockParser(onEvent);
  proc.stdout?.on('data', feed);
  proc.on('error', (e) => { log(`[lock] dbus-monitor erro: ${e.code || e.message}`); proc = null; });
  proc.on('exit', () => { proc = null; });
  return () => { try { proc && proc.kill('SIGTERM'); } catch { /* já saiu */ } proc = null; };
}

module.exports = { LOCK_INTERFACES, dbusMonitorArgs, createLockParser, watchLinuxLock };
