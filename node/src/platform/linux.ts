// Linux: xdg-open, arquivos .desktop (lista de apps e ícones), xdotool (X11/XWayland), wtype/ydotool (atalhos e digitar no Wayland),
// kdotool/hyprctl/swaymsg (app em foco no Wayland), playerctl/pactl/brightnessctl (mídia, volume, brilho) com teclas XF86 do xdotool como reserva,
// zenity/kdialog (seletor); o .zip é aberto em JS puro (unzip.ts).
// Ferramentas que faltam geram uma mensagem dizendo qual instalar (ver docs/PLATAFORMAS.md).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { unzipTo } from './unzip.ts';
import { cleanEnv, feedCmd, runCmd } from '../exec.ts';
import { DRY } from '../env.ts';
import { killGroup, runShellProcess } from './shell.ts';
import { pyRepr, sleep, strip } from '../util.ts';
import { keyName } from './types.ts';
import { linuxMic } from './mic.ts';
import type { AppInfo, BatteryInfo, Key, NetCounters, NowPlaying, Platform, Result, RunningApp } from './types.ts';

const out = (cmd: string, args: string[]) => new Promise<string>((r) => execFile(cmd, args, { timeout: 3000 }, (e, o) => r(e ? '' : String(o))));
const missing = (tool: string, how: string): Result => [false, `instale ${tool}${how ? ` (${how})` : ''}`];
const fail = (e: string): Result => [false, strip(e.split(/\r?\n/).filter(Boolean).pop() ?? 'erro').slice(0, 80)];

// ---------- atalhos (xdotool no X11; wtype / ydotool no Wayland) ----------
const XSPECIAL: Record<string, string> = { enter: 'Return', tab: 'Tab', space: 'space', backspace: 'BackSpace', escape: 'Escape', delete: 'Delete', left: 'Left', right: 'Right', down: 'Down', up: 'Up',
  home: 'Home', end: 'End', pageup: 'Prior', pagedown: 'Next' };
const XPUNCT: Record<string, string> = { '-': 'minus', '=': 'equal', '[': 'bracketleft', ']': 'bracketright', ';': 'semicolon', "'": 'apostrophe', ',': 'comma', '.': 'period', '/': 'slash', '`': 'grave' };
const linuxMods = (mods: string[]): string[] => {
  const m = new Set(mods.map((x) => (x === 'command' ? 'control' : x)));
  return [m.has('super') ? 'super' : '', m.has('control') ? 'ctrl' : '', m.has('option') ? 'alt' : '', m.has('shift') ? 'shift' : ''].filter(Boolean);
};
const linuxSym = (key: Key): string => {
  const k = keyName(key);
  return XSPECIAL[k] ?? (/^f([1-9]|1[0-2])$/.test(k) ? k.toUpperCase() : XPUNCT[k] ?? k);
};
/** Argumento do `xdotool key` (ex.: "ctrl+shift+a"); "command" vira Ctrl: o Linux não tem Cmd. */
export function xdotoolKey(mods: string[], key: Key): string {
  return [...linuxMods(mods), linuxSym(key)].join('+');
}
/** Argumentos do `wtype` para um atalho no Wayland (wlroots: Sway, Hyprland…). */
export function wtypeKeyArgs(mods: string[], key: Key): string[] {
  const held = linuxMods(mods);
  const w = held.map((x) => (x === 'super' ? 'logo' : x));   // nome do wtype para a tecla Super
  return [...w.flatMap((x) => ['-M', x]), '-k', linuxSym(key), ...[...w].reverse().flatMap((x) => ['-m', x])];
}
// Códigos evdev (linux/input-event-codes.h) para `ydotool key` (funciona em todos os compositores Wayland, incluindo KDE Plasma e GNOME).
const YMODS: Record<string, number> = { ctrl: 29, alt: 56, shift: 42, super: 125 };
const YKEYS: Record<string, number> = {
  escape: 1, '1': 2, '2': 3, '3': 4, '4': 5, '5': 6, '6': 7, '7': 8, '8': 9, '9': 10, '0': 11, '-': 12, '=': 13, backspace: 14, tab: 15,
  q: 16, w: 17, e: 18, r: 19, t: 20, y: 21, u: 22, i: 23, o: 24, p: 25, '[': 26, ']': 27, enter: 28,
  a: 30, s: 31, d: 32, f: 33, g: 34, h: 35, j: 36, k: 37, l: 38, ';': 39, "'": 40, '`': 41, '\\': 43,
  z: 44, x: 45, c: 46, v: 47, b: 48, n: 49, m: 50, ',': 51, '.': 52, '/': 53, space: 57,
  f1: 59, f2: 60, f3: 61, f4: 62, f5: 63, f6: 64, f7: 65, f8: 66, f9: 67, f10: 68, f11: 87, f12: 88,
  home: 102, up: 103, pageup: 104, left: 105, right: 106, end: 107, down: 108, pagedown: 109, delete: 111,
};
/** Argumentos do `ydotool key` (ex.: ["29:1", "46:1", "46:0", "29:0"] para ctrl+c). */
export function ydotoolKeyArgs(mods: string[], key: Key): string[] {
  const code = YKEYS[keyName(key)];
  if (code === undefined) return [];
  const held = linuxMods(mods).map((x) => YMODS[x]!);
  return [...held.map((c) => `${c}:1`), `${code}:1`, `${code}:0`, ...[...held].reverse().map((c) => `${c}:0`)];
}
/** ydotool 0.1.8 (Ubuntu 24.04, Debian 12) não entende códigos: "29:1" seria lido como a tecla "2". O `help` dele lista "recorder". */
export const isOldYdotool = (help: string): boolean => /^\s*recorder\s*$/m.test(help);
/** Atalho no formato da 0.1.8 (nomes separados por "+"). O espaço vai como caractere: o nome "space" seria lido como a letra "s". */
export function ydotoolOldKey(mods: string[], key: Key): string {
  const k = keyName(key), names: Record<string, string> = { escape: 'esc', space: ' ' };
  return [...linuxMods(mods), names[k] ?? k].join('+');
}
/** O `ydotool type` só digita ASCII: acentos e emojis vão pela área de transferência. */
export const needsPaste = (text: string): boolean => /[^\t\n\x20-\x7e]/.test(text);
/** Classe da janela em foco a partir do JSON de `hyprctl activewindow -j`. */
export function parseHyprFront(text: string): string {
  try { const j = JSON.parse(text); return String(j?.class || j?.initialClass || '').trim(); } catch { return ''; }
}
/** Classe/app_id da janela em foco a partir do JSON de `swaymsg -t get_tree`. */
export function parseSwayFront(text: string): string {
  const walk = (n: any): string => {
    if (!n || typeof n !== 'object') return '';
    if (n.focused) return String(n.app_id || n.window_properties?.class || '').trim();
    for (const list of [n.nodes, n.floating_nodes]) if (Array.isArray(list)) for (const c of list) { const r = walk(c); if (r) return r; }
    return '';
  };
  try { return walk(JSON.parse(text)); } catch { return ''; }
}
// ---------- volume por aplicativo (PulseAudio/PipeWire: "sink inputs") ----------
export type SinkInput = { index: number; name: string; bin: string; key: string; pct: number };
/** Lê a saída de `pactl list sink-inputs` (texto): um bloco por app que está tocando, com o nome, o executável e o volume (%). */
export function parseSinkInputs(text: string): SinkInput[] {
  const out: SinkInput[] = [];
  for (const blk of text.split(/^Sink Input #/m).slice(1)) {
    const index = Number(/^(\d+)/.exec(blk)?.[1]), name = /application\.name = "([^"]*)"/.exec(blk)?.[1] ?? '', bin = /application\.process\.binary = "([^"]*)"/.exec(blk)?.[1] ?? '', pct = Number(/Volume:[^\n]*?(\d+)%/.exec(blk)?.[1]);
    if (!Number.isInteger(index) || !Number.isFinite(pct)) continue;
    out.push({ index, name, bin, key: (bin || name).toLowerCase().replace(/[^a-z0-9 ._-]/g, ''), pct: Math.min(100, pct) });
  }
  return out;
}
/** Os sink inputs cujo nome ou executável contém o app pedido (minúsculas). */
export const matchSinkInputs = (list: SinkInput[], app: string): SinkInput[] => { const k = app.toLowerCase(); return k ? list.filter((i) => i.name.toLowerCase().includes(k) || i.bin.toLowerCase().includes(k)) : []; };
const sinkInputs = async (): Promise<SinkInput[]> => { const [rc, o] = await runCmd(['pactl', 'list', 'sink-inputs'], undefined, 3000); return rc === 0 ? parseSinkInputs(o) : []; };

const wayland = () => (process.env.XDG_SESSION_TYPE || '').toLowerCase() === 'wayland' || (!process.env.XDG_SESSION_TYPE && !!process.env.WAYLAND_DISPLAY);
const isKde = () => !!process.env.KDE_FULL_SESSION || /\bkde\b/i.test(process.env.XDG_CURRENT_DESKTOP || '');
/** KDE (KWin) e GNOME (Mutter) não implementam o protocolo virtual-keyboard do wtype: prioriza ydotool. */
const noVirtualKeyboard = () => isKde() || /\bgnome\b/i.test(process.env.XDG_CURRENT_DESKTOP || '');
type InputBackend = 'wtype' | 'ydotool' | 'xdotool';
const inputOrder = (): InputBackend[] => (wayland() ? (noVirtualKeyboard() ? ['ydotool', 'wtype', 'xdotool'] : ['wtype', 'ydotool', 'xdotool']) : ['xdotool']);
let oldYdotool: boolean | null = null;
async function ydotoolIsOld(): Promise<boolean> {
  if (DRY) return false;
  if (oldYdotool === null) { const [rc, o, e] = await runCmd(['ydotool', 'help'], undefined, 3000); if (rc === 127) return false; oldYdotool = isOldYdotool(o + '\n' + e); }
  return oldYdotool;
}
/** Comando do ydotool para um atalho (lista vazia = tecla que ele não tem). */
async function ydotoolCmd(mods: string[], key: Key): Promise<string[]> {
  const codes = ydotoolKeyArgs(mods, key);
  return !codes.length ? [] : ['ydotool', 'key', ...((await ydotoolIsOld()) ? [ydotoolOldKey(mods, key)] : codes)];
}
/** Cola o texto (acentos no KDE/GNOME) e devolve o que estava na área de transferência. */
async function pasteText(t: string, enter: boolean): Promise<Result> {
  const [had, old] = await runCmd(['wl-paste', '--no-newline', '--type', 'text/plain'], undefined, 2000);
  const copied = await feedCmd(['wl-copy'], t);
  if (copied !== 0) return copied === 127 ? missing('wl-clipboard', 'texto com acento no Wayland') : fail('wl-copy falhou');
  await sleep(100);
  let [rc, , err] = await runCmd(await ydotoolCmd(['control'], ['char', 'v']));
  if (rc === 0 && enter) { await sleep(150); [rc, , err] = await runCmd(await ydotoolCmd([], ['code', 36])); }
  await sleep(300); if (had === 0) await feedCmd(['wl-copy'], old);
  return rc === 0 ? [true, 'ok'] : rc === 127 ? missing(NOWAYLAND, '') : fail(err);
}
const NOX = 'xdotool (X11/XWayland; no Wayland use wtype ou ydotool)';
const NOWAYLAND = 'wtype ou ydotool (Wayland; no KDE/GNOME use ydotool)';

// ---------- mídia ----------
const MEDIA: Record<string, { cmds: string[][]; xf86: string }> = {
  playpause: { cmds: [['playerctl', 'play-pause']], xf86: 'XF86AudioPlay' },
  next: { cmds: [['playerctl', 'next']], xf86: 'XF86AudioNext' },
  prev: { cmds: [['playerctl', 'previous']], xf86: 'XF86AudioPrev' },
  volup: { cmds: [['pactl', 'set-sink-volume', '@DEFAULT_SINK@', '+5%'], ['wpctl', 'set-volume', '@DEFAULT_AUDIO_SINK@', '5%+']], xf86: 'XF86AudioRaiseVolume' },
  voldown: { cmds: [['pactl', 'set-sink-volume', '@DEFAULT_SINK@', '-5%'], ['wpctl', 'set-volume', '@DEFAULT_AUDIO_SINK@', '5%-']], xf86: 'XF86AudioLowerVolume' },
  mute: { cmds: [['pactl', 'set-sink-mute', '@DEFAULT_SINK@', 'toggle'], ['wpctl', 'set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle']], xf86: 'XF86AudioMute' },
  brightup: { cmds: [['brightnessctl', 'set', '+10%']], xf86: 'XF86MonBrightnessUp' },
  brightdown: { cmds: [['brightnessctl', 'set', '10%-']], xf86: 'XF86MonBrightnessDown' },
};
let lastMprisPlayer = '';
/** Escolhe qual instância MPRIS controlar no `playerctl`: o primeiro tocando; senão o último que estava tocando (se ainda pausado); senão o primeiro pausado. */
export function pickMprisPlayer(output: string, last = ''): string {
  let firstPaused = '', lastPaused = '';
  for (const line of output.split(/\r?\n/)) {
    const [st, inst] = line.split('\x1f'); if (!inst) continue;
    if (st === 'Playing') return inst;
    if (st === 'Paused') { firstPaused ||= inst; if (last && inst === last) lastPaused = inst; }
  }
  return lastPaused || firstPaused;
}
/** Lê a saída de `playerctl -a metadata` escolhendo o player tocando; senão o último tocando (se ainda pausado); senão o primeiro pausado. */
export function parseMprisNowPlaying(output: string, last = ''): { now: NowPlaying | null; instance: string } {
  let firstPaused: { now: NowPlaying; instance: string } | null = null, lastPaused: { now: NowPlaying; instance: string } | null = null;
  for (const line of output.split(/\r?\n/)) {
    const [st, title, artist, art, app, inst] = line.split('\x1f'); if (st !== 'Playing' && st !== 'Paused') continue;
    const instance = inst || app || '';
    const now: NowPlaying = { app: app ?? '', state: st === 'Playing' ? 'playing' : 'paused', title: title ?? '', artist: artist ?? '', ...(art && /^(https?|file):/.test(art) ? { art } : {}) };
    if (now.state === 'playing') return { now, instance };
    firstPaused ??= { now, instance };
    if (last && instance === last) lastPaused = { now, instance };
  }
  return lastPaused ?? firstPaused ?? { now: null, instance: '' };
}

// ---------- apps: arquivos .desktop ----------
const appDirs = () => ['/usr/share/applications', '/usr/local/share/applications', path.join(os.homedir(), '.local', 'share', 'applications'), '/var/lib/flatpak/exports/share/applications',
  path.join(os.homedir(), '.local', 'share', 'flatpak', 'exports', 'share', 'applications'), '/var/lib/snapd/desktop/applications'];
export type Desktop = { name: string; exec: string; icon: string; wmClass: string; show: boolean };
/** Lê o que interessa de um .desktop (seção [Desktop Entry], chaves sem tradução). */
export function parseDesktop(text: string): Desktop {
  const d: Desktop = { name: '', exec: '', icon: '', wmClass: '', show: true };
  let inEntry = false, isApp = true;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (l.startsWith('[')) { inEntry = l === '[Desktop Entry]'; continue; }
    if (!inEntry || !l || l.startsWith('#')) continue;
    const i = l.indexOf('='); if (i < 0) continue;
    const k = l.slice(0, i), v = l.slice(i + 1).trim();
    if (k === 'Name') d.name = v; else if (k === 'Exec') d.exec = v; else if (k === 'Icon') d.icon = v; else if (k === 'StartupWMClass') d.wmClass = v;
    else if (k === 'NoDisplay' || k === 'Hidden') { if (v === 'true') d.show = false; }
    else if (k === 'Type') isApp = v === 'Application';
  }
  if (!isApp) d.show = false;
  return d;
}
const readDesktop = (p: string): Desktop | null => { try { return parseDesktop(fs.readFileSync(p, 'utf8')); } catch { return null; } };
/** Nome do executável de uma linha Exec= (ignora env, aspas e códigos %U). */
export function execName(exec: string): string {
  const toks = exec.match(/"[^"]*"|\S+/g) ?? [];
  const t = toks.find((x) => x !== 'env' && !/^[A-Za-z_]+=/.test(x) && !x.startsWith('%')) ?? '';
  return path.basename(t.replace(/^"|"$/g, ''));
}
// interpretadores e lançadores: o nome do processo é deles, não do aplicativo (`pkill -x python3` mataria todos os Python do usuário)
const INTERPRETER = /^(python[0-9.]*|node|nodejs|java|ruby|perl|php[0-9.]*|sh|bash|dash|zsh|fish|mono|wine(64)?|gjs|electron[0-9]*)$/;
const LAUNCHER = /^(gtk-launch|gio|xdg-open|snap|flatpak|env|systemd-run|gamescope|sudo|pkexec|nohup|nice)$/;
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Comando que fecha só o aplicativo desta linha Exec= (ou nome de executável). null = não dá para saber qual processo é dele. */
export function quitCommand(exec: string): string[] | null {
  const toks = (exec.match(/"(?:\\.|[^"])*"|\S+/g) ?? []).map((t) => t.replace(/^"|"$/g, '')).filter((t) => !/^%[a-zA-Z]$/.test(t));
  while (toks.length && (/^[A-Za-z_]\w*=/.test(toks[0]!) || path.basename(toks[0]!) === 'env')) {
    if (path.basename(toks.shift()!) === 'env') while (toks[0]?.startsWith('-')) { if (toks.shift() === '-u') toks.shift(); }
  }
  if (!toks.length) return null;
  const exe = path.basename(toks[0]!), args = toks.slice(1);
  if (exe === 'flatpak') {
    const id = args[0] === 'run' ? args.slice(1).find((t) => !t.startsWith('-')) : undefined;
    return id && /^[\w-]+(\.[\w-]+)+$/.test(id) ? ['flatpak', 'kill', id] : null;
  }
  if (INTERPRETER.test(exe)) {   // casa pela linha de comando inteira: o interpretador MAIS o programa que ele roda
    if (args.includes('-c') || args.includes('-e')) return null;
    const at = args.findIndex((t) => t === '-m' || t === '-jar'), flag = at >= 0 ? args[at]! : '';
    const what = flag ? args[at + 1] : args.find((t) => !t.startsWith('-'));
    if (!what || (flag !== '-m' && !path.posix.isAbsolute(what))) return null;   // caminho relativo ("main.py") casaria com o de outro programa
    return ['pkill', '-TERM', '-f', `^([^ ]*/)?${escapeRe(exe)}( [^ ]+)* ${flag ? `${escapeRe(flag)} ` : ''}${escapeRe(what)}( |$)`];
  }
  if (LAUNCHER.test(exe)) return null;
  return ['pkill', '-TERM', '-x', exe.slice(0, 15)];   // pkill -x compara só os 15 primeiros caracteres do nome do processo
}
const isSafeName = (s: string): boolean => !!s && s !== '.' && !/[/\\\0]|\.\./.test(s);
const isSafeRelDir = (s: string): boolean => !!s && !path.isAbsolute(s) && !/[\0\\]/.test(s) && !s.split('/').includes('..');
/** Diretórios base de temas de ícones (XDG_DATA_HOME, ~/.icons, XDG_DATA_DIRS e exports do Flatpak). */
export function iconBases(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string[] {
  const dataHome = env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME) ? env.XDG_DATA_HOME : path.join(home, '.local', 'share');
  const dataDirs = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter((d) => !!d && path.isAbsolute(d));
  return [...new Set([
    path.join(dataHome, 'icons'),
    path.join(home, '.icons'),
    ...dataDirs.map((d) => path.join(d, 'icons')),
    '/var/lib/flatpak/exports/share/icons',
    path.join(home, '.local', 'share', 'flatpak', 'exports', 'share', 'icons'),
  ])];
}
const ICON_SUBS = [
  '512x512/apps', '256x256/apps', 'scalable/apps', 'apps/scalable', '128x128/apps', '96x96/apps',
  '64x64/apps', '48x48/apps', 'apps/64', 'apps/48', '64/apps', '48/apps', '32x32/apps', 'apps/32', '32/apps',
  'scalable/legacy', '256x256/legacy', '128x128/legacy', '64x64/legacy', '48x48/legacy', '32x32/legacy',
  'scalable/categories', '256x256/categories', '128x128/categories', '64x64/categories', '48x48/categories', 'categories/32',
  'scalable/preferences', 'preferences/32',
];
/** Lê uma chave simples de arquivo INI (opcionalmente dentro de uma [seção]), removendo aspas. */
function parseIniKey(text: string, section: string, key: string): string {
  let inSec = !section;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || l.startsWith('#') || l.startsWith(';')) continue;
    if (l.startsWith('[')) { inSec = !section || l === `[${section}]`; continue; }
    if (!inSec) continue;
    const i = l.indexOf('='); if (i < 0) continue;
    if (l.slice(0, i).trim() === key) return l.slice(i + 1).trim().replace(/^["']|["']$/g, '');
  }
  return '';
}
const readText = (p: string): string => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
/** Tema de ícones ativo do usuário lido dos arquivos de configuração (KDE kdeglobals/kdedefaults, GTK 4/3 settings.ini, .gtkrc-2.0). */
export function detectIconTheme(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  const cfg = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(home, '.config');
  const cfgDirs = (env.XDG_CONFIG_DIRS ?? '/etc/xdg').split(':').filter((d) => !!d && path.isAbsolute(d));
  const kde = !!env.KDE_FULL_SESSION || /\bkde\b/i.test(env.XDG_CURRENT_DESKTOP || '');
  const kdeSources: [string, string, string][] = [
    [path.join(cfg, 'kdeglobals'), 'Icons', 'Theme'],
    [path.join(cfg, 'kdedefaults', 'kdeglobals'), 'Icons', 'Theme'],
    ...cfgDirs.map((d): [string, string, string] => [path.join(d, 'kdeglobals'), 'Icons', 'Theme']),
  ];
  const sources: [string, string, string][] = [
    ...(kde ? kdeSources : []),
    [path.join(cfg, 'gtk-4.0', 'settings.ini'), 'Settings', 'gtk-icon-theme-name'],
    [path.join(cfg, 'gtk-3.0', 'settings.ini'), 'Settings', 'gtk-icon-theme-name'],
    [path.join(home, '.gtkrc-2.0'), '', 'gtk-icon-theme-name'],
    ...(!kde ? kdeSources : []),
  ];
  for (const [f, sec, key] of sources) {
    const v = parseIniKey(readText(f), sec, key);
    if (isSafeName(v)) return v;
  }
  return kde ? 'breeze' : '';
}
/** Tema de ícones ativo: no GNOME consulta gsettings primeiro (evita arquivo GTK antigo vencer o tema em uso); senão lê os arquivos de configuração. */
export async function activeIconTheme(
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
  gnomeQuery: () => Promise<string> = async () => (await out('gsettings', ['get', 'org.gnome.desktop.interface', 'icon-theme'])).trim().replace(/^['"]|['"]$/g, ''),
): Promise<string> {
  if (/\bgnome\b/i.test(env.XDG_CURRENT_DESKTOP || '')) {
    const g = (await gnomeQuery()).trim().replace(/^['"]|['"]$/g, '');
    if (isSafeName(g)) return g;
  }
  return detectIconTheme(env, home);
}
let cachedTheme: { at: number; value: string } | null = null;
async function cachedActiveIconTheme(): Promise<string> {
  const now = Date.now();
  if (cachedTheme && now - cachedTheme.at < 10_000) return cachedTheme.value;
  const value = await activeIconTheme();
  cachedTheme = { at: now, value };
  return value;
}
/** Expande a cadeia de herança (`Inherits=` em `index.theme`) a partir do tema ativo, ignorando `hicolor` no meio e colocando-o sempre por último. */
export function resolveIconThemes(primary: string, bases: string[] = iconBases()): string[] {
  const seen = new Set<string>(), out: string[] = [], queue: string[] = isSafeName(primary) ? [primary] : [];
  while (queue.length && out.length < 16) {
    const t = queue.shift()!.trim();
    if (!isSafeName(t) || t === 'hicolor' || seen.has(t)) continue;
    seen.add(t); out.push(t);
    for (const b of bases) {
      const idx = readText(path.join(b, t, 'index.theme'));
      if (!idx) continue;
      const inh = parseIniKey(idx, 'Icon Theme', 'Inherits');
      if (inh) for (const next of inh.split(',')) { const n = next.trim(); if (isSafeName(n) && n !== 'hicolor' && !seen.has(n)) queue.push(n); }
      break;
    }
  }
  out.push('hicolor');
  return out;
}
type ThemeDir = { dir: string; size: number; scale: number; scalable: boolean; context: string };
/** Lê `Directories=` (e `ScaledDirectories=`) de um `index.theme` e ordena da melhor opção para botão até a menor/simbólica. */
export function parseThemeDirs(text: string): string[] {
  const rawList = [parseIniKey(text, 'Icon Theme', 'Directories'), parseIniKey(text, 'Icon Theme', 'ScaledDirectories')].filter(Boolean).join(',');
  const dirs = [...new Set(rawList.split(',').map((s) => s.trim()).filter((s) => isSafeRelDir(s) && !/(^|\/)stock(\/|$)/i.test(s)))];
  if (!dirs.length) return [];
  const dirSet = new Set(dirs), meta = new Map<string, ThemeDir>();
  let cur: ThemeDir | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || l.startsWith('#') || l.startsWith(';')) continue;
    if (l.startsWith('[') && l.endsWith(']')) {
      const sec = l.slice(1, -1);
      cur = dirSet.has(sec) ? { dir: sec, size: 0, scale: 1, scalable: false, context: '' } : null;
      if (cur) meta.set(sec, cur);
      continue;
    }
    if (!cur) continue;
    const i = l.indexOf('='); if (i < 0) continue;
    const k = l.slice(0, i).trim(), v = l.slice(i + 1).trim();
    if (k === 'Size') cur.size = Number(v) || 0;
    else if (k === 'Scale') cur.scale = Number(v) || 1;
    else if (k === 'Type') cur.scalable = v.toLowerCase() === 'scalable';
    else if (k === 'Context') cur.context = v.toLowerCase();
  }
  const tier = (d: ThemeDir): number => {
    if (/(^|\/)symbolic(\/|$)/i.test(d.dir) || d.context === 'animations') return 4;
    if (!d.scalable && d.size > 0 && d.size * d.scale < 32) return 3;
    if (d.context === 'applications' || /(^|\/)apps(\/|$)/i.test(d.dir)) return 0;
    if (['legacy', 'categories', 'preferences', 'places', 'devices'].includes(d.context) || /(^|\/)(legacy|categories|preferences|places|devices)(\/|$)/i.test(d.dir)) return 1;
    return 2;
  };
  const score = (d: ThemeDir): number => (d.scalable ? Math.max(d.size * d.scale, 200) : d.size * d.scale);
  return dirs
    .map((dir) => meta.get(dir) ?? { dir, size: 0, scale: 1, scalable: /scalable/i.test(dir), context: '' })
    .sort((a, b) => tier(a) - tier(b) || score(b) - score(a))
    .map((d) => d.dir);
}
const themeDirCache = new Map<string, { mtime: number; dirs: string[] }>();
function themeDirs(theme: string, bases: string[]): string[] {
  for (const b of bases) {
    const f = path.join(b, theme, 'index.theme');
    let mtime = 0;
    try { mtime = fs.statSync(f).mtimeMs; } catch { continue; }
    const hit = themeDirCache.get(f);
    if (hit && hit.mtime === mtime) return hit.dirs.length ? hit.dirs : ICON_SUBS;
    const dirs = parseThemeDirs(readText(f));
    themeDirCache.set(f, { mtime, dirs });
    return dirs.length ? dirs : ICON_SUBS;
  }
  return ICON_SUBS;
}
/** Procura um ícone pelo nome no tema ativo do sistema, na cadeia de herança (até hicolor) e em /usr/share/pixmaps. */
export function iconSearch(name: string, opts: { theme?: string; bases?: string[]; pixmaps?: string } = {}): string | null {
  if (path.isAbsolute(name)) return fs.existsSync(name) ? name : null;
  const clean = name.replace(/\.(png|svg|xpm)$/i, '');
  if (!isSafeName(clean)) return null;
  const bases = opts.bases ?? iconBases();
  const themes = resolveIconThemes(opts.theme ?? detectIconTheme(), bases);
  for (const theme of themes) {
    const present = bases.filter((b) => fs.existsSync(path.join(b, theme)));
    if (!present.length) continue;
    const subs = themeDirs(theme, present);
    for (const sub of subs) {
      for (const b of present) {
        const dir = path.join(b, theme, sub);
        if (!fs.existsSync(dir)) continue;
        for (const ext of ['png', 'svg']) {
          const f = path.join(dir, `${clean}.${ext}`);
          if (fs.existsSync(f)) return f;
        }
      }
    }
  }
  const pixmaps = opts.pixmaps ?? '/usr/share/pixmaps';
  for (const ext of ['png', 'svg']) { const f = path.join(pixmaps, `${clean}.${ext}`); if (fs.existsSync(f)) return f; }
  return null;
}

/** Interfaces que repetem o tráfego de uma placa (VPN, ponte, contêiner, máquina virtual): só valem como reserva quando nenhuma física é reconhecida. */
const VIRTUAL_NET = /^(veth|docker|br-|virbr|tun|tap|wg|tailscale|zt|vmnet|vboxnet|ppp|bond|dummy|podman|cni|flannel|cali|kube)/;
/** Bytes recebidos/enviados em /proc/net/dev, só das placas físicas (sem `lo`). Se nenhuma for reconhecida (contêiner), usa as que não têm nome de virtual. */
export function parseProcNetDev(text: string, isPhysical: (iface: string) => boolean = () => false): NetCounters | null {
  const all: [string, number, number][] = [];
  for (const raw of text.split(/\r?\n/)) {
    const idx = raw.indexOf(':'); if (idx < 0) continue;
    const iface = raw.slice(0, idx).trim();
    if (!iface || iface === 'lo') continue;
    const cols = raw.slice(idx + 1).trim().split(/\s+/);
    if (cols.length < 9) continue;
    const r = Number(cols[0]), t = Number(cols[8]);
    if (Number.isFinite(r) && Number.isFinite(t)) all.push([iface, r, t]);
  }
  const phys = all.filter(([n]) => isPhysical(n)), use = phys.length ? phys : all.filter(([n]) => !VIRTUAL_NET.test(n));
  if (!use.length) return null;
  return { rx: use.reduce((a, x) => a + x[1], 0), tx: use.reduce((a, x) => a + x[2], 0), ifaces: Object.fromEntries(use.map(([n, r, t]) => [n, [r, t] as [number, number]])) };
}
/** Placa de verdade (PCI, USB...): o kernel liga a interface a um dispositivo; as virtuais não têm. */
const hasNetDevice = (iface: string): boolean => fs.existsSync(`/sys/class/net/${iface}/device`);
/** Lê a bateria do computador em /sys/class/power_supply (ignora periféricos com scope=Device, como mouse/fone). */
export function readLinuxBattery(powerDir = '/sys/class/power_supply'): BatteryInfo | null {
  let entries: string[];
  try { entries = fs.readdirSync(powerDir); } catch { return null; }
  const pcts: number[] = []; let charging = false;
  for (const name of entries) {
    const dir = path.join(powerDir, name);
    const type = readText(path.join(dir, 'type')).trim();
    if (type !== 'Battery') continue;
    const scope = readText(path.join(dir, 'scope')).trim();
    if (scope && scope !== 'System') continue;   // periféricos USB/Bluetooth (hidpp_battery_*, etc.)
    const txt = readText(path.join(dir, 'capacity')).trim(), cap = Number(txt);
    if (!txt || !Number.isFinite(cap)) continue;   // sem leitura não é 0%
    pcts.push(Math.max(0, Math.min(100, Math.round(cap))));
    if (/^charging$/i.test(readText(path.join(dir, 'status')).trim())) charging = true;
  }
  if (!pcts.length) return null;
  return { percent: Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length), charging };
}

/** Apps abertos (eventos de plugin): lê /proc direto, sem processo nenhum, e só os processos deste usuário. Vale em X11 e Wayland. Identifica pelo nome do processo (comm, até 15 letras) e pelo arquivo do argv[0]. */
export async function readProc(root = '/proc', uid = process.getuid?.()): Promise<RunningApp[] | null> {
  let pids: string[];
  try { pids = (await fs.promises.readdir(root)).filter((d) => /^\d+$/.test(d)); } catch { return null; }
  const found = await Promise.all(pids.map(async (pid): Promise<RunningApp | null> => {
    try {
      const dir = `${root}/${pid}`;
      if (uid !== undefined && (await fs.promises.stat(dir)).uid !== uid) return null;
      const comm = (await fs.promises.readFile(`${dir}/comm`, 'utf8')).trim();
      const argv0 = (await fs.promises.readFile(`${dir}/cmdline`, 'utf8')).split('\0')[0]!;
      if (!argv0) return null;   // thread do kernel ou zumbi
      return { ids: [comm, argv0.slice(argv0.lastIndexOf('/') + 1)], name: comm };
    } catch { return null; }   // o processo saiu no meio da leitura
  }));
  return found.filter((x): x is RunningApp => x !== null);
}

/** Shell de LOGIN do usuário (-l): aberto pelo menu do sistema, o app tem um PATH mais curto que o do terminal. */
export const linuxShell = (env: NodeJS.ProcessEnv = process.env): string => [env.SHELL, '/bin/bash', '/bin/sh'].find((s) => !!s && s.startsWith('/') && fs.existsSync(s)) ?? '/bin/sh';

const linux: Platform = {
  id: 'linux', osName: 'Linux',
  runShell(command, o) { return runShellProcess(linuxShell(), ['-lc', command], o, killGroup); },
  async openApp(name, p) {
    if (p && /\.desktop$/.test(p)) {   // gio launch (glib) ou gtk-launch; a saída vai para /dev/null para o comando não ficar preso ao app aberto
      const [rc, , err] = await runCmd(['sh', '-c', 'gio launch "$0" >/dev/null 2>&1 || gtk-launch "$1" >/dev/null 2>&1', p, path.basename(p)]);
      return rc === 0 ? [true, 'ok'] : fail(err || 'não consegui abrir');
    }
    if (!name) return [false, 'sem aplicativo'];
    const byName = linux.listApps().find((a) => a.name.toLowerCase() === name.toLowerCase());
    if (byName) return linux.openApp(name, byName.path);
    const [rc, , err] = await runCmd(['sh', '-c', 'command -v "$0" >/dev/null 2>&1 && { nohup "$0" >/dev/null 2>&1 & }', name]);   // nome de um comando no PATH
    return rc === 0 ? [true, 'ok'] : fail(err || 'aplicativo não encontrado');
  },
  async quitApp(target) {   // SIGTERM ao processo (fecha como Ctrl+C no app); só se estiver rodando
    let exec = `"${target}"`;
    if (/\.desktop$/.test(target)) { const d = readDesktop(target); if (d) exec = d.exec; }
    else { const a = linux.listApps().find((x) => x.name.toLowerCase() === target.toLowerCase()); const d = a && readDesktop(a.path); if (d) exec = d.exec; }
    const cmd = quitCommand(exec);
    if (!cmd) return [false, 'não dá para fechar com segurança: este atalho abre por um interpretador ou lançador'];
    const [rc, , err] = await runCmd(cmd);
    if (cmd[0] === 'flatpak') return rc === 0 ? [true, 'fechado'] : rc === 127 ? missing('flatpak', '') : /not running|não está/i.test(err) ? [true, 'nao estava aberto'] : fail(err);
    return rc === 0 ? [true, 'fechado'] : rc === 1 ? [true, 'nao estava aberto'] : rc === 127 ? missing('pkill', 'procps') : fail(err);
  },
  async openUrl(u) { const [rc, , err] = await runCmd(['xdg-open', u]); return rc === 127 ? missing('xdg-utils', '') : [rc === 0, strip(err) || 'ok']; },
  // xdg-open direto (sem shell). A saída é descartada: o programa aberto herdaria o canal e o pedido ficaria preso até ele fechar.
  async openPath(p) {
    if (DRY) { console.log('[dryrun]', pyRepr(['xdg-open', p]), ''); return [true, 'ok']; }
    return new Promise<Result>((done) => {
      const child = spawn('xdg-open', [p], { stdio: 'ignore', detached: true, env: cleanEnv() });
      const timer = setTimeout(() => done([true, 'ok']), 3000);   // continua rodando = é o próprio programa que abriu
      child.on('error', (e: NodeJS.ErrnoException) => { clearTimeout(timer); done(e.code === 'ENOENT' ? missing('xdg-utils', '') : fail(e.message)); });
      child.on('exit', (rc) => { clearTimeout(timer); done(rc === 0 ? [true, 'ok'] : fail('não consegui abrir')); });
      child.unref();
    });
  },
  async hotkey(mods, key) {
    let last = '', sawAny = false;
    for (const backend of inputOrder()) {
      let cmd: string[];
      if (backend === 'wtype') cmd = ['wtype', ...wtypeKeyArgs(mods, key)];
      else if (backend === 'ydotool') {
        cmd = await ydotoolCmd(mods, key);
        if (!cmd.length) continue;
      } else if (sawAny) break;   // há ferramenta de Wayland e ela falhou: o "ok" do xdotool não chegaria à janela
      else cmd = ['xdotool', 'key', '--clearmodifiers', xdotoolKey(mods, key)];
      const [rc, , err] = await runCmd(cmd);
      if (rc === 0) return [true, 'ok'];
      if (rc !== 127) { sawAny = true; if (err) last = err; }
    }
    return sawAny ? fail(last) : missing(wayland() ? NOWAYLAND : NOX, '');
  },
  async typeText(t, enter) {
    let last = '', sawAny = false;
    for (const backend of inputOrder()) {
      if (backend === 'xdotool' && sawAny) break;
      if (backend === 'ydotool' && needsPaste(t)) {
        const [installed] = await runCmd(['ydotool', 'help'], undefined, 3000);
        if (installed === 127) continue;
        return pasteText(t, enter);
      }
      const [cmd, input, enterCmd]: [string[], string | undefined, string[]] = backend === 'wtype'
        ? [['wtype', '--', t], undefined, ['wtype', '-k', 'Return']]
        : backend === 'ydotool'
          ? [['ydotool', 'type', '--file', '-'], t, await ydotoolCmd([], ['code', 36])]
          : [['xdotool', 'type', '--clearmodifiers', '--delay', '5', '--', t], undefined, ['xdotool', 'key', 'Return']];
      const [rc, , err] = await runCmd(cmd, input);
      if (rc === 0) {
        if (!enter) return [true, 'ok'];
        const [rc2, , err2] = await runCmd(enterCmd);
        return rc2 === 0 ? [true, 'ok'] : fail(err2);
      }
      if (rc !== 127) { sawAny = true; if (err) last = err; }
    }
    return sawAny ? fail(last) : missing(wayland() ? NOWAYLAND : NOX, '');
  },
  async media(k) {
    const m = MEDIA[k]; if (!m) return [false, 'tecla de mídia inválida'];
    let last = '';
    const cmds = [...m.cmds];
    // playerctl sem -p manda sempre para o 1º player da lista (ex.: aba pausada do navegador), mesmo com outro tocando: escolhe o ativo primeiro
    if (cmds[0]?.[0] === 'playerctl') {
      const [rc, o] = await runCmd(['playerctl', '-a', 'metadata', '--format', '{{status}}\x1f{{playerInstance}}'], undefined, 2000);
      const target = rc === 0 ? pickMprisPlayer(o, lastMprisPlayer) : '';
      if (target) {
        const [rc2, , err2] = await runCmd(['playerctl', '-p', target, ...cmds[0].slice(1)]);
        if (rc2 === 0) { lastMprisPlayer = target; return [true, 'ok']; }
        return fail(err2);   // com player escolhido, não insistir sem -p: o comando iria para o 1º da lista (outro player)
      }
    }
    for (const c of cmds) { const [rc, , err] = await runCmd(c); if (rc === 0) return [true, 'ok']; last = rc === 127 ? '' : err; }
    const [rc, , err] = await runCmd(['xdotool', 'key', m.xf86]);   // reserva: a tecla de mídia virtual (o ambiente gráfico trata)
    if (rc === 0) return [true, 'ok'];
    return rc === 127 ? missing(`${m.cmds[0]![0]} (ou xdotool)`, '') : fail(last || err);
  },
  async front() {   // classe da janela ativa (= StartupWMClass do .desktop): Wayland (hyprctl/swaymsg/kdotool) ou X11/XWayland (xdotool)
    let cls = '';
    if (wayland()) {
      if (process.env.HYPRLAND_INSTANCE_SIGNATURE) cls = parseHyprFront(await out('hyprctl', ['activewindow', '-j']));
      else if (process.env.SWAYSOCK) cls = parseSwayFront(await out('swaymsg', ['-t', 'get_tree']));
      else if (isKde()) cls = (await out('kdotool', ['getactivewindow', 'getwindowclassname'])).trim();
    }
    if (!cls) cls = (await out('xdotool', ['getactivewindow', 'getwindowclassname'])).trim();
    if (!cls) return null;
    return { bundle: cls.toLowerCase(), name: cls };
  },
  runningApps: () => readProc(),
  isAppPath: (p) => /\.desktop$/.test(p) && fs.existsSync(p),
  listApps() {
    const seen = new Set<string>(), res: AppInfo[] = [];
    for (const dir of appDirs()) {
      let names: string[] = []; try { names = fs.readdirSync(dir); } catch { continue; }
      for (const n of names) {
        if (!n.endsWith('.desktop') || seen.has(n)) continue;
        const p = path.join(dir, n), d = readDesktop(p);
        if (!d || !d.show || !d.name) continue;
        seen.add(n); res.push({ name: d.name, path: p });
      }
    }
    return res;
  },
  async resources(want) {   // GPU: nvidia-smi (NVIDIA) ou gpu_busy_percent do kernel (AMD); RAM: MemTotal - MemAvailable; rede e bateria via /proc e /sys
    let gpu: number | null = null;
    const [rc, o] = await runCmd(['nvidia-smi', '--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'], undefined, 3000);
    if (rc === 0) { const v = o.split(/\r?\n/).map(Number).filter(Number.isFinite); if (v.length) gpu = Math.max(...v); }
    if (gpu === null) try {
      const vs: number[] = [];
      for (const c of fs.readdirSync('/sys/class/drm')) if (/^card\d+$/.test(c)) { try { vs.push(Number(fs.readFileSync(`/sys/class/drm/${c}/device/gpu_busy_percent`, 'utf8'))); } catch { /* sem o arquivo */ } }
      if (vs.length && vs.every(Number.isFinite)) gpu = Math.max(...vs);
    } catch { /* sem /sys/class/drm */ }
    let ramUsed: number | null = null;
    try { const m = fs.readFileSync('/proc/meminfo', 'utf8'), kb = (k: string) => Number(new RegExp('^' + k + ':\\s+(\\d+)', 'm').exec(m)?.[1]); const t = kb('MemTotal'), a = kb('MemAvailable'); if (t && Number.isFinite(a)) ramUsed = (t - a) * 1024; } catch { /* genérico */ }
    const net = want?.net === false ? undefined : parseProcNetDev(readText('/proc/net/dev'), hasNetDevice);
    const battery = want?.battery === false ? undefined : readLinuxBattery();
    return { gpu, ramUsed, ...(net !== undefined ? { net } : {}), ...(battery !== undefined ? { battery } : {}) };
  },
  async alert(message) {
    await runCmd(['notify-send', '-a', 'Stream Deck', 'Stream Deck', message], undefined, 4000);
    const sound = '/usr/share/sounds/freedesktop/stereo/complete.oga';
    if (fs.existsSync(sound)) await runCmd(['paplay', sound], undefined, 8000);
  },
  micMuted: () => linuxMic((c) => runCmd(c, undefined, 3000)).micMuted(),
  micSetMuted: (m) => linuxMic((c) => runCmd(c, undefined, 3000)).micSetMuted(m),
  async muted() {   // PulseAudio/PipeWire; senão ALSA
    let [rc, o] = await runCmd(['pactl', 'get-sink-mute', '@DEFAULT_SINK@'], undefined, 3000);
    if (rc === 0) return /yes|sim/i.test(o);
    [rc, o] = await runCmd(['wpctl', 'get-volume', '@DEFAULT_AUDIO_SINK@'], undefined, 3000);
    return rc === 0 ? /MUTED/.test(o) : null;
  },
  async nowPlaying() {   // MPRIS via playerctl: primeiro player que está tocando; senão o último tocando (se ainda pausado); senão o primeiro pausado
    const [rc, o] = await runCmd(['playerctl', '-a', 'metadata', '--format', '{{status}}\x1f{{title}}\x1f{{artist}}\x1f{{mpris:artUrl}}\x1f{{playerName}}\x1f{{playerInstance}}'], undefined, 3000);
    if (rc !== 0) return null;
    const { now, instance } = parseMprisNowPlaying(o, lastMprisPlayer);
    if (now?.state === 'playing' && instance) lastMprisPlayer = instance;
    return now;
  },
  async volumeGet() {   // PulseAudio/PipeWire (pactl); senão ALSA (amixer)
    let [rc, o] = await runCmd(['pactl', 'get-sink-volume', '@DEFAULT_SINK@'], undefined, 3000);
    let m = rc === 0 ? /(\d+)%/.exec(o) : null;
    if (!m) { [rc, o] = await runCmd(['amixer', 'sget', 'Master'], undefined, 3000); m = rc === 0 ? /\[(\d+)%\]/.exec(o) : null; }
    return m ? Math.max(0, Math.min(100, Number(m[1]))) : null;
  },
  async volumeSet(pct) {
    const p = Math.round(Math.max(0, Math.min(100, pct)));
    const [rc] = await runCmd(['pactl', 'set-sink-volume', '@DEFAULT_SINK@', `${p}%`], undefined, 3000);
    return rc === 0 || (await runCmd(['amixer', '-q', 'sset', 'Master', `${p}%`], undefined, 3000))[0] === 0;
  },
  async appVolumeGet(app) {   // PulseAudio/PipeWire: o volume do app que está tocando (qualquer um); o Spotify também pelo MPRIS (playerctl)
    const ins = matchSinkInputs(await sinkInputs(), app);
    if (ins.length) return ins[0]!.pct;
    if (app !== 'spotify') return null;
    const [rc, o] = await runCmd(['playerctl', '-p', 'spotify', 'volume'], undefined, 3000); const v = Number(o.trim());
    return rc === 0 && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v * 100))) : null;
  },
  async appVolumeSet(app, pct) {
    const p = Math.round(Math.max(0, Math.min(100, pct))), ins = matchSinkInputs(await sinkInputs(), app);
    if (ins.length) { let ok = false; for (const i of ins) ok = (await runCmd(['pactl', 'set-sink-input-volume', String(i.index), `${p}%`], undefined, 3000))[0] === 0 || ok; return ok ? [true, 'ok'] : [false, 'erro ao ajustar o volume']; }
    if (app !== 'spotify') return [false, 'app sem som tocando'];
    const [rc, , e] = await runCmd(['playerctl', '-p', 'spotify', 'volume', String(Math.max(0, Math.min(1, pct / 100)).toFixed(2))], undefined, 3000);
    return rc === 0 ? [true, 'ok'] : [false, rc === 127 ? 'instale o playerctl' : 'Spotify fechado'];
  },
  async audioApps() { return [...new Set((await sinkInputs()).map((i) => i.key))]; },
  async appId(appPath) {   // WM_CLASS (StartupWMClass) ou o nome do executável: casa com a classe da janela em foco
    const d = readDesktop(appPath); if (!d) return '';
    return (d.wmClass || execName(d.exec) || path.basename(appPath, '.desktop')).toLowerCase();
  },
  async iconCacheKey() { return cachedActiveIconTheme(); },
  async extractIcon(appPath, dest) {
    const d = readDesktop(appPath);
    const theme = await cachedActiveIconTheme();
    const src = d?.icon ? iconSearch(d.icon, { theme }) : null;
    if (!src) return false;
    if (src.endsWith('.png')) { fs.copyFileSync(src, dest); return true; }
    try {   // SVG: o canvas desenha em 256x256
      const { createCanvas, loadImage } = await import('@napi-rs/canvas');
      const img = await loadImage(fs.readFileSync(src)), cv = createCanvas(256, 256), c = cv.getContext('2d'); c.drawImage(img, 0, 0, 256, 256);
      fs.writeFileSync(dest, cv.toBuffer('image/png')); return true;
    } catch { return false; }
  },
  async pickPath(kind) {
    const tries: string[][] = kind === 'file' ? [['zenity', '--file-selection', '--title=Escolha o arquivo a abrir'], ['kdialog', '--getopenfilename', os.homedir()]]
      : kind === 'dir' ? [['zenity', '--file-selection', '--directory', '--title=Escolha a pasta a abrir'], ['kdialog', '--getexistingdirectory', os.homedir()]]
      : kind === 'zip'
      ? [['zenity', '--file-selection', '--title=Escolha o plugin (.zip)', '--file-filter=*.zip'], ['kdialog', '--getopenfilename', os.homedir(), '*.zip']]
      : [['zenity', '--file-selection', '--directory', '--title=Escolha a pasta do plugin'], ['kdialog', '--getexistingdirectory', os.homedir()]];
    for (const c of tries) { const [rc, o] = await runCmd(c, undefined, 300_000); if (rc === 0) return o.trim().replace(/(?<=.)\/$/, ''); if (rc !== 127) return ''; }
    return '';   // sem zenity/kdialog: a página pede para colar o caminho
  },
  unzip: unzipTo,   // JS puro: não depende de unzip/bsdtar instalados
  transient: new Set([]),
};
export default linux;
