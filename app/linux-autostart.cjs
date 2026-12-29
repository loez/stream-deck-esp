// Início automático no Linux (XDG Autostart: ~/.config/autostart/stream-deck-esp.desktop).
// O Electron não implementa app.setLoginItemSettings no Linux; este módulo cria/remove o .desktop e inicia oculto na bandeja (--hidden).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FILE_NAME = 'stream-deck-esp.desktop';

function autostartDir(env = process.env, home = os.homedir()) {
  const cfg = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(home, '.config');
  return path.join(cfg, 'autostart');
}

function autostartFile(env = process.env, home = os.homedir()) {
  return path.join(autostartDir(env, home), FILE_NAME);
}

/** Escapa caminho para o campo Exec= segundo a especificação XDG Desktop Entry (field codes + aspas + escape de string). */
function quoteExecArg(s) {
  const quoted = String(s).replace(/%/g, '%%').replace(/[\\"$`]/g, '\\$&');
  return `"${quoted.replace(/\\/g, '\\\\')}"`;
}

/** Em AppImage, process.execPath aponta para dentro de APPDIR (/tmp/.mount_…); APPIMAGE guarda o caminho real. Só vale quando execPath está dentro de APPDIR (evita APPIMAGE herdada de outro app). */
function targetExec(execPath = process.execPath, env = process.env) {
  if (env.APPIMAGE && env.APPDIR) {
    const rel = path.relative(path.resolve(env.APPDIR), path.resolve(execPath));
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return env.APPIMAGE;
  }
  return execPath;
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

/** Se o início automático estiver ligado e o executável mudou de pasta (ex.: tar.gz movido/atualizado), atualiza o Exec= no .desktop. */
function syncLinuxAutostart(opts = {}) {
  const env = opts.env ?? process.env;
  const home = opts.home ?? os.homedir();
  if (!isLinuxAutostartEnabled(env, home)) return false;
  const file = autostartFile(env, home);
  const execPath = targetExec(opts.execPath ?? process.execPath, env);
  const wantExec = `Exec=${quoteExecArg(execPath)} --hidden`;
  try {
    const cur = fs.readFileSync(file, 'utf8');
    if (cur.split(/\r?\n/).some((l) => l.trim() === wantExec)) return false;
  } catch {
    return false;
  }
  try { fs.writeFileSync(file, desktopEntry(execPath, opts.iconPath ?? ''), 'utf8'); } catch (e) { console.error('[autostart] não deu para atualizar', file, e.message); return false; }
  return true;
}

module.exports = { autostartDir, autostartFile, quoteExecArg, targetExec, desktopEntry, isLinuxAutostartEnabled, setLinuxAutostart, syncLinuxAutostart };
