// Início automático no Linux (XDG Autostart: ~/.config/autostart/stream-deck-esp.desktop).
// O Electron não implementa app.setLoginItemSettings no Linux; este módulo cria/remove o .desktop e inicia oculto na bandeja (--hidden).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FILE_NAME = 'stream-deck-esp.desktop';

function autostartDir(env = process.env, home = os.homedir()) {
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'autostart');
}

function autostartFile(env = process.env, home = os.homedir()) {
  return path.join(autostartDir(env, home), FILE_NAME);
}

/** Escapa caminho para o campo Exec= segundo a especificação XDG Desktop Entry. */
function quoteExecArg(s) {
  return `"${String(s).replace(/[\\"$`]/g, '\\$&')}"`;
}

/** Em AppImage, process.execPath aponta para /tmp/.mount_… (temporário); APPIMAGE guarda o caminho real. */
function targetExec(execPath = process.execPath, env = process.env) {
  return env.APPIMAGE || execPath;
}

function desktopEntry(execPath, iconPath = '') {
  const lines = [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=Stream Deck ESP',
    'Comment=Stream Deck ESP',
    `Exec=${quoteExecArg(execPath)} --hidden`,
    ...(iconPath ? [`Icon=${iconPath}`] : []),
    'Terminal=false',
    'StartupNotify=false',
    'X-GNOME-Autostart-enabled=true',
    'X-KDE-autostart-after=panel',
  ];
  return lines.join('\n') + '\n';
}

function isLinuxAutostartEnabled(env = process.env, home = os.homedir()) {
  try {
    const text = fs.readFileSync(autostartFile(env, home), 'utf8');
    if (/^\s*Hidden\s*=\s*true\b/m.test(text)) return false;
    if (/^\s*X-GNOME-Autostart-enabled\s*=\s*false\b/m.test(text)) return false;
    return true;
  } catch {
    return false;
  }
}

function setLinuxAutostart(enabled, opts = {}) {
  const env = opts.env ?? process.env;
  const home = opts.home ?? os.homedir();
  const file = autostartFile(env, home);
  if (!enabled) {
    fs.rmSync(file, { force: true });
    return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const execPath = targetExec(opts.execPath ?? process.execPath, env);
  fs.writeFileSync(file, desktopEntry(execPath, opts.iconPath ?? ''), 'utf8');
  return true;
}

module.exports = { autostartDir, autostartFile, quoteExecArg, targetExec, desktopEntry, isLinuxAutostartEnabled, setLinuxAutostart };
