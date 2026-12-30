// Testa a camada de sistema (src/platform): montagem de atalhos, leitura de .desktop, segurança dos scripts do PowerShell e os comandos gerados no Windows e no Linux
// (modo DECK_DRYRUN: só imprime, então roda em qualquer sistema). Uso: DECK_DRYRUN=1 node test/platform.ts
process.env.DECK_DRYRUN = '1';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const FRONT_TMP = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'deck-plat-')), 'front'); process.env.DECK_FRONT_FILE = FRONT_TMP;   // app em foco simulado

import { isDeepStrictEqual } from 'node:util';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { dbusMonitorArgs, createLockParser, watchLinuxLock } = require('../../app/linux-lock.cjs');
const { autostartFile, desktopEntry, targetExec, isLinuxAutostartEnabled, setLinuxAutostart, syncLinuxAutostart } = require('../../app/linux-autostart.cjs');
const { default: win, sendKeysString, winKeyScript, openPathScript, psCmd, psStr, parseWinResources } = await import('../src/platform/win.ts');
const { default: linux, isOldYdotool, ydotoolOldKey, needsPaste, xdotoolKey, wtypeKeyArgs, ydotoolKeyArgs, parseHyprFront, parseSwayFront, parseDesktop, execName, iconBases, detectIconTheme, activeIconTheme, resolveIconThemes, parseThemeDirs, iconSearch, parseProcNetDev, readLinuxBattery, pickMprisPlayer, parseMprisNowPlaying } = await import('../src/platform/linux.ts');
const { default: mac, keystrokeScript, parseMacNetstat, parsePmsetBatt } = await import('../src/platform/mac.ts');
const { parseHotkey, cleanAction, ACTIONS } = await import('../src/actions.ts');
const { readDisk, diskFromStat, netRate, readResources, NET_GAP_MS, formatRate, formatDiskSize, resKey, _setLastResourcesForTest } = await import('../src/resources.ts');
const { platform } = await import('../src/platform/index.ts');
const { resourcesCanvas } = await import('../src/render.ts');
const { effectiveLabel } = await import('../src/fit.ts');
const { appForProfile, PROFILES } = await import('../src/blocks.ts');

let fails = 0, total = 0;
const check = (ok: boolean, msg: string, extra = '') => { total++; if (!ok) fails++; console.log(`  ${ok ? '✓' : '✗'} ${msg}${ok ? '' : ' ' + extra}`); };
const eq = (a: unknown, b: unknown, msg: string) => check(isDeepStrictEqual(a, b), msg, `\n      esperado=${JSON.stringify(b)}\n      obtido  =${JSON.stringify(a)}`);
const hk = (s: string) => parseHotkey(s);
/** Captura as linhas "[dryrun] [...]" que runCmd imprime. */
async function capture(fn: () => Promise<unknown>): Promise<string[]> {
  const lines: string[] = [], orig = console.log;
  console.log = (...a: unknown[]) => { const s = a.join(' '); if (s.startsWith('[dryrun]')) lines.push(s); else orig(...a); };
  try { await fn(); } finally { console.log = orig; }
  return lines;
}

console.log('\n== Windows: atalhos (SendKeys)');
eq(sendKeysString(...(hk('ctrl+c').slice(0, 2) as [string[], any])), '^c', 'ctrl+c -> ^c');
eq(sendKeysString(...(hk('cmd+shift+4').slice(0, 2) as [string[], any])), '^+4', 'cmd+shift+4 -> ^+4 (cmd vira Ctrl)');
eq(sendKeysString(...(hk('alt+f4').slice(0, 2) as [string[], any])), '%{F4}', 'alt+f4 -> %{F4}');
eq(sendKeysString(...(hk('enter').slice(0, 2) as [string[], any])), '{ENTER}', 'enter -> {ENTER}');
eq(sendKeysString(...(hk('ctrl+left').slice(0, 2) as [string[], any])), '^{LEFT}', 'ctrl+left -> ^{LEFT}');
eq(sendKeysString([], ['char', '['] as any), '{[}', 'caractere especial entre chaves');

console.log('\n== Tecla Windows/Super ("cmd" continua igual)');
const sup = (t: string) => hk(t).slice(0, 2) as [string[], any];
eq(hk('win+d')[0], ['super'], 'win -> super'); eq(hk('super+d')[0], ['super'], 'super -> super');
eq(sendKeysString(...sup('cmd+d')), '^d', 'cmd+d segue Ctrl+D no Windows');
const wd = winKeyScript(...sup('win+d'));
check(/keybd_event\(91, 0, 1, 0\).*keybd_event\(68, 0, 0, 0\).*keybd_event\(68, 0, 2, 0\).*keybd_event\(91, 0, 3, 0\)/s.test(wd) && !wd.includes('SendKeys') && !wd.includes('(17,'), 'Win+D: aperta Win, D e solta na ordem inversa', wd);
check(/\(91, 0, 1, 0\).*\(16, 0, 0, 0\).*\(37, 0, 1, 0\).*\(37, 0, 3, 0\).*\(16, 0, 2, 0\).*\(91, 0, 3, 0\)/s.test(winKeyScript(...sup('win+shift+left'))), 'Win+Shift+←: setas como teclas estendidas');
check(winKeyScript(...sup('win+f4')).includes('(115, 0, 0, 0)') && winKeyScript(...sup('win+.')).includes('VkKeyScanW([char]46)'), 'F4 pelo código; pontuação pelo layout');
let w = await capture(() => win.hotkey(...sup('win+d'))); check(w.length === 1 && w[0]!.includes('powershell'), 'Windows: hotkey com Win chama o PowerShell', w.join());
eq(xdotoolKey(...sup('win+d')), 'super+d', 'xdotool: super+d');
eq(xdotoolKey(...sup('cmd+d')), 'ctrl+d', 'xdotool: cmd+d segue ctrl+d');
eq(wtypeKeyArgs(...sup('win+d')), ['-M', 'logo', '-k', 'd', '-m', 'logo'], 'wtype: logo');
eq(ydotoolKeyArgs(...sup('win+d')), ['125:1', '32:1', '32:0', '125:0'], 'ydotool: KEY_LEFTMETA');
const refused = await mac.hotkey(...sup('win+d')); check(!refused[0] && /Windows/.test(refused[1]), 'macOS: recusa em vez de virar outro atalho', refused.join());

console.log('\n== Abrir arquivo ou pasta: comando de cada sistema');
eq(await capture(() => linux.openPath('/tmp/a b.pdf')), ["[dryrun] ['xdg-open', '/tmp/a b.pdf'] "], 'Linux: xdg-open com o caminho como argumento');
w = await capture(() => mac.openPath('/tmp/a.pdf')); check(w.length === 1 && w[0]!.startsWith("[dryrun] ['open', '--', '/tmp/a.pdf']"), 'macOS: open -- caminho', w.join());
const hostile = "C:\\x\\a'; calc; [1].pdf", ops = openPathScript(hostile);
check(!ops.includes('calc') && ops.includes(psStr(hostile)) && ops.includes('UseShellExecute'), 'Windows: caminho por base64, sem interpolar', ops);
check(ops.includes("[IO.Directory]::Exists($i.FileName)) { $i.FileName = $i.FileName.TrimEnd('\\') + '\\' }") && ops.includes('elseif (-not [IO.File]::Exists($i.FileName)) { throw') && ops.indexOf('TrimEnd') < ops.indexOf('Process]::Start'), 'Windows: pasta vai com barra no fim (não executa a "pasta.bat" vizinha)', ops);

console.log('\n== Linux: atalhos (xdotool, wtype e ydotool)');
eq(xdotoolKey(...(hk('cmd+c').slice(0, 2) as [string[], any])), 'ctrl+c', 'cmd+c -> ctrl+c');
eq(xdotoolKey(...(hk('ctrl+alt+left').slice(0, 2) as [string[], any])), 'ctrl+alt+Left', 'ctrl+alt+left -> ctrl+alt+Left');
eq(xdotoolKey(...(hk('shift+f12').slice(0, 2) as [string[], any])), 'shift+F12', 'shift+f12 -> shift+F12');
eq(xdotoolKey(...(hk('ctrl+[').slice(0, 2) as [string[], any])), 'ctrl+bracketleft', 'pontuação vira keysym');
eq(xdotoolKey(...(hk('pagedown').slice(0, 2) as [string[], any])), 'Next', 'pagedown -> Next');
eq(wtypeKeyArgs(...(hk('cmd+c').slice(0, 2) as [string[], any])), ['-M', 'ctrl', '-k', 'c', '-m', 'ctrl'], 'wtype: cmd+c');
eq(wtypeKeyArgs(...(hk('ctrl+alt+shift+z').slice(0, 2) as [string[], any])), ['-M', 'ctrl', '-M', 'alt', '-M', 'shift', '-k', 'z', '-m', 'shift', '-m', 'alt', '-m', 'ctrl'], 'wtype: múltiplos modificadores soltos na ordem inversa');
eq(wtypeKeyArgs(...(hk('ctrl+[').slice(0, 2) as [string[], any])), ['-M', 'ctrl', '-k', 'bracketleft', '-m', 'ctrl'], 'wtype: pontuação vira keysym');
eq(wtypeKeyArgs(...(hk('enter').slice(0, 2) as [string[], any])), ['-k', 'Return'], 'wtype: tecla sem modificador');
eq(ydotoolKeyArgs(...(hk('cmd+c').slice(0, 2) as [string[], any])), ['29:1', '46:1', '46:0', '29:0'], 'ydotool: cmd+c');
eq(ydotoolKeyArgs(...(hk('ctrl+alt+left').slice(0, 2) as [string[], any])), ['29:1', '56:1', '105:1', '105:0', '56:0', '29:0'], 'ydotool: ctrl+alt+left');
eq(ydotoolKeyArgs(...(hk('shift+f12').slice(0, 2) as [string[], any])), ['42:1', '88:1', '88:0', '42:0'], 'ydotool: shift+f12');
eq(ydotoolKeyArgs(...(hk('enter').slice(0, 2) as [string[], any])), ['28:1', '28:0'], 'ydotool: enter');

console.log('\n== Linux: ydotool antigo (0.1.8) e texto com acento');
check(isOldYdotool('Usage: ydotool <cmd> <args>\nAvailable commands:\n  type\n  recorder\n  mousemove\n  key\n  click\n'), 'help da 0.1.8 é reconhecido');
check(!isOldYdotool('Usage: ydotool <cmd> <args>\nAvailable commands:\n  click\n  mousemove\n  type\n  key\n  debug\n  bakers\n'), 'help da 1.x não é confundido');
eq(ydotoolOldKey(...(hk('cmd+shift+c').slice(0, 2) as [string[], any])), 'ctrl+shift+c', '0.1.8: nomes em vez de códigos');
eq(ydotoolOldKey(...(hk('ctrl+space').slice(0, 2) as [string[], any])), 'ctrl+ ', '0.1.8: espaço como caractere ("space" viraria "s")');
eq(ydotoolOldKey(...(hk('alt+esc').slice(0, 2) as [string[], any])), 'alt+esc', '0.1.8: escape -> esc');
check(!needsPaste('oi, tudo bem?\n\t~') && needsPaste('ação') && needsPaste('ok 👍'), 'só o que não é ASCII precisa ser colado');

console.log('\n== Linux: app em foco no Wayland (parsers)');
eq(parseHyprFront('{"class":"firefox","title":"Docs"}'), 'firefox', 'hyprctl: lê class');
eq(parseHyprFront('{"class":"","initialClass":"org.kde.dolphin"}'), 'org.kde.dolphin', 'hyprctl: fallback para initialClass');
eq(parseHyprFront('invalido'), '', 'hyprctl: JSON inválido devolve vazio');
eq(parseSwayFront('{"nodes":[{"nodes":[{"focused":true,"app_id":"Alacritty"}]}]}'), 'Alacritty', 'swaymsg: lê app_id da janela em foco');
eq(parseSwayFront('{"floating_nodes":[{"focused":true,"window_properties":{"class":"Steam"}}]}'), 'Steam', 'swaymsg: fallback para window_properties.class em XWayland');
eq(parseSwayFront('{"nodes":[]}'), '', 'swaymsg: sem janela focada devolve vazio');

console.log('\n== macOS: script igual ao de sempre');
eq(keystrokeScript(...(hk('cmd+shift+4').slice(0, 2) as [string[], any])), 'tell application "System Events" to keystroke "4" using {command down, shift down}', 'cmd+shift+4');
eq(keystrokeScript(...(hk('cmd+=').slice(0, 2) as [string[], any])), 'tell application "System Events" to key code 24 using {command down}', 'cmd+= usa o código da tecla (keystroke "=" não funciona com ⌘)');
eq(keystrokeScript(...(hk('cmd+-').slice(0, 2) as [string[], any])), 'tell application "System Events" to keystroke "-" using {command down}', 'cmd+- continua como caractere');

console.log('\n== Linux: arquivos .desktop');
const d = parseDesktop('[Desktop Entry]\nType=Application\nName=Firefox\nName[pt_BR]=Navegador\nExec=env MOZ_ENABLE=1 /usr/lib/firefox/firefox %u\nIcon=firefox\nStartupWMClass=firefox\n[Desktop Action new]\nName=Nova janela\nExec=firefox --new-window\n');
eq([d.name, d.icon, d.wmClass, d.show], ['Firefox', 'firefox', 'firefox', true], 'campos da seção principal (sem traduções nem ações)');
eq(execName(d.exec), 'firefox', 'executável ignora env, variável e %u');
eq(parseDesktop('[Desktop Entry]\nType=Application\nName=X\nNoDisplay=true\n').show, false, 'NoDisplay=true some da lista');
eq(parseDesktop('[Desktop Entry]\nType=Link\nName=X\n').show, false, 'só Type=Application entra');
eq(execName('"/opt/Meu App/app" --flag %F'), 'app', 'Exec com aspas');

console.log('\n== Windows: os scripts do PowerShell não recebem texto do usuário cru');
const evil = `"; Remove-Item -Recurse C:\\ ; '`;
const script = Buffer.from(psCmd(`Write-Output (${psStr(evil)})`).at(-1)!, 'base64').toString('utf16le');
check(!script.includes('Remove-Item') && script.includes('FromBase64String'), 'valor entra por base64 (sem injeção)');
check(psCmd('1').includes('-EncodedCommand') && psCmd('1', true).includes('-STA'), 'usa -EncodedCommand e -STA quando pedido');

console.log('\n== comandos gerados (dry-run)');
let l = await capture(() => win.openUrl('https://exemplo.com/?a=1&b=2'));
check(l.length === 1 && l[0]!.includes("'powershell'") && !l[0]!.includes('exemplo'), 'Windows: abrir site via PowerShell com a URL em base64', l.join('|'));
l = await capture(() => linux.openUrl('https://exemplo.com/?a=1&b=2'));
eq(l, ["[dryrun] ['xdg-open', 'https://exemplo.com/?a=1&b=2'] "], 'Linux: xdg-open com a URL como argumento');
async function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void>) {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) { prev[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { await fn(); } finally { for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}
await withEnv({ XDG_SESSION_TYPE: 'x11', WAYLAND_DISPLAY: undefined, XDG_CURRENT_DESKTOP: undefined, KDE_FULL_SESSION: undefined }, async () => {
  l = await capture(() => linux.hotkey(...(hk('cmd+c').slice(0, 2) as [string[], any])));
  eq(l, ["[dryrun] ['xdotool', 'key', '--clearmodifiers', 'ctrl+c'] "], 'Linux X11: atalho via xdotool');
  l = await capture(() => linux.typeText('oi', true));
  eq(l, ["[dryrun] ['xdotool', 'type', '--clearmodifiers', '--delay', '5'] ", "[dryrun] ['xdotool', 'key', 'Return'] "], 'Linux X11: digitar + Enter via xdotool');
});
await withEnv({ XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'sway', KDE_FULL_SESSION: undefined }, async () => {
  l = await capture(() => linux.hotkey(...(hk('cmd+c').slice(0, 2) as [string[], any])));
  eq(l, ["[dryrun] ['wtype', '-M', 'ctrl', '-k', 'c'] "], 'Linux Wayland (wlroots): atalho via wtype');
  l = await capture(() => linux.typeText('oi', true));
  eq(l, ["[dryrun] ['wtype', '--', 'oi'] ", "[dryrun] ['wtype', '-k', 'Return'] "], 'Linux Wayland (wlroots): digitar + Enter via wtype');
});
await withEnv({ XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'KDE', KDE_FULL_SESSION: 'true' }, async () => {
  l = await capture(() => linux.hotkey(...(hk('cmd+c').slice(0, 2) as [string[], any])));
  eq(l, ["[dryrun] ['ydotool', 'key', '29:1', '46:1', '46:0'] "], 'Linux Wayland (KDE): atalho via ydotool');
  l = await capture(() => linux.typeText('oi', true));
  eq(l, ["[dryrun] ['ydotool', 'type', '--file', '-'] oi", "[dryrun] ['ydotool', 'key', '28:1', '28:0'] "], 'Linux Wayland (KDE): digitar (stdin) + Enter via ydotool');
  l = await capture(() => linux.typeText('ação', true));
  check(l.some((x) => x.includes("['wl-copy'] ação")) && l.some((x) => x.includes("'29:1', '47:1'")) && !l.some((x) => x.includes("'ydotool', 'type'")), 'Linux Wayland (KDE): acento vai pela área de transferência e Ctrl+V', l.join('|'));
});
l = await capture(() => linux.media('volup'));
check(l.length === 1 && l[0]!.includes("'pactl'") && l[0]!.includes('+5%'), 'Linux: volume + via pactl', l.join('|'));
l = await capture(() => linux.openApp('Firefox', ''));
check(l.length >= 1 && l[0]!.includes("'sh'") , 'Linux: abrir app sem .desktop cai no comando do PATH', l.join('|'));
l = await capture(() => linux.quitApp('/usr/share/applications/firefox.desktop'));
check(l.length === 1 && l[0]!.includes("'pkill'") && l[0]!.includes("'-x'"), 'Linux: fechar app via pkill -x', l.join('|'));
l = await capture(() => mac.openApp('Safari', ''));
eq(l, ["[dryrun] ['open', '-a', 'Safari'] "], 'macOS: open -a (inalterado)');
l = await capture(() => mac.openUrl('https://exemplo.com'));
eq(l, ["[dryrun] ['open', '--', 'https://exemplo.com'] "], 'macOS: open -- url (inalterado)');

console.log('\n== listas e identificadores em máquina sem os apps');
check(Array.isArray(linux.listApps()) && Array.isArray(win.listApps()) && Array.isArray(mac.listApps()), 'listApps devolve lista (vazia se não há apps) sem lançar');
check(linux.isAppPath('/nao/existe.desktop') === false && linux.isAppPath('/etc/hostname') === false, 'Linux: isAppPath exige .desktop existente');

console.log('\n== atalho não vai para o nosso próprio app');
const call = (act: string, a: any) => (ACTIONS as any)[act](a, {});
fs.writeFileSync(FRONT_TMP, 'com.google.Chrome|Google Chrome'); process.env.DECK_SELF_APP = 'Stream Deck ESP|io.github.loez.stream-deck-esp';
let r = await call('hotkey', { keys: 'cmd+=' }); check(r[0] === true, 'Chrome na frente: o atalho é enviado', JSON.stringify(r));
fs.writeFileSync(FRONT_TMP, 'io.github.loez.stream-deck-esp|Stream Deck ESP');
r = await call('hotkey', { keys: 'cmd+=' }); check(r[0] === false && /próprio Stream Deck/.test(r[1]), 'nosso app na frente (pelo bundle): recusa o atalho', JSON.stringify(r));
r = await call('text', { text: 'oi' }); check(r[0] === false, 'nosso app na frente: recusa digitar texto', JSON.stringify(r));
fs.writeFileSync(FRONT_TMP, 'x.y|stream deck esp'); r = await call('hotkey', { keys: 'cmd+=' }); check(r[0] === false, 'nosso app na frente (pelo nome): recusa', JSON.stringify(r));
delete process.env.DECK_SELF_APP; r = await call('hotkey', { keys: 'cmd+=' }); check(r[0] === true, 'sem DECK_SELF_APP (servidor avulso): não bloqueia', JSON.stringify(r));

console.log('\n== vínculo do perfil escolhe o app certo');
const chromeP = PROFILES.find((x) => x.id === 'chrome')!, ap = (...n: string[]) => n.map((name) => ({ name }));
eq(appForProfile(ap('Brave Browser', 'Chrome Remote Desktop', 'Google Chrome', 'Microsoft Edge'), chromeP)?.name, 'Google Chrome', 'Google Chrome vence Brave, Edge e Chrome Remote Desktop');
eq(appForProfile(ap('Brave Browser', 'Microsoft Edge'), chromeP)?.name, 'Brave Browser', 'sem o Chrome: usa o próximo da lista (Brave)');
eq(appForProfile(ap('Chrome Remote Desktop', 'Safari'), chromeP), undefined, 'só utilitário/outro app: sem vínculo');

console.log('\n== Linux: bloqueio de tela via D-Bus (app/linux-lock.cjs)');
const lockArgs = dbusMonitorArgs();
check(lockArgs[0] === '--session' && lockArgs.some((a: string) => a.includes('org.freedesktop.ScreenSaver')) && lockArgs.some((a: string) => a.includes('org.gnome.ScreenSaver')) && lockArgs.some((a: string) => a.includes('org.xfce.ScreenSaver')), 'dbus-monitor escuta sessão e interfaces ScreenSaver (incluindo XFCE)');
const lockEvs: string[] = [];
const feedLock = createLockParser((ev: string) => lockEvs.push(ev));
feedLock("signal time=1.0 sender=org.freedesktop.DBus -> destination=:1.5 serial=2 path=/org/freedesktop/DBus; interface=org.freedesktop.DBus; member=NameAcquired\n   string \":1.5\"\n");
feedLock("signal time=2.0 sender=:1.12 -> destination=(null destination) serial=55 path=/ScreenSaver; interface=org.freedesktop.ScreenSaver; member=ActiveChanged\n   boolean true\n");
feedLock("signal time=2.1 sender=:1.12 -> destination=(null destination) serial=56 path=/org/freedesktop/ScreenSaver; interface=org.freedesktop.ScreenSaver; member=ActiveChanged\n   boolean true\n");
feedLock("signal time=3.0 sender=:1.12 -> destination=(null destination) serial=57 path=/ScreenSaver; interface=org.freedesktop.ScreenSaver; member=Active");
feedLock("Changed\n   boolean ");
feedLock("false\n");
feedLock("signal time=3.5 sender=:1.20 -> destination=(null destination) serial=58 path=/org/xfce/ScreenSaver; interface=org.xfce.ScreenSaver; member=ActiveChanged\n   boolean true\n");
feedLock("signal time=3.6 sender=:1.20 -> destination=(null destination) serial=59 path=/org/xfce/ScreenSaver; interface=org.xfce.ScreenSaver; member=ActiveChanged\n   boolean false\n");
feedLock("signal time=4.0 sender=:1.12 -> destination=(null destination) serial=60 path=/ScreenSaver; interface=org.freedesktop.ScreenSaver; member=ActiveChanged\nsignal time=4.1 sender=:1.99 path=/Other; interface=org.example.Other; member=Ping\n   boolean true\n");
eq(lockEvs, ['lock-screen', 'unlock-screen', 'lock-screen', 'unlock-screen'], 'parser detecta lock/unlock (freedesktop + XFCE), deduplica KDE em dois caminhos, aceita linha partida e ignora outros sinais');
// Teste de watchLinuxLock com spawnFn falso (emissão, log de saída inesperada com stderr e stop())
const fakeProc: any = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), killed: '', kill(sig: string) { fakeProc.killed = sig; } });
const watchEvs: string[] = [], watchLogs: string[] = [];
watchLinuxLock((ev: string) => watchEvs.push(ev), (m: string) => watchLogs.push(m), () => fakeProc, 'linux');
fakeProc.stdout.emit('data', "signal time=1.0 path=/ScreenSaver; interface=org.freedesktop.ScreenSaver; member=ActiveChanged\n   boolean true\n");
fakeProc.stderr.emit('data', 'Failed to open connection to session bus\n');
fakeProc.emit('exit', 1, null);
eq(watchEvs, ['lock-screen'], 'watchLinuxLock repassa evento do stdout');
check(watchLogs.length === 1 && /código 1/.test(watchLogs[0]!) && /session bus/.test(watchLogs[0]!), 'watchLinuxLock registra código de saída e stderr quando cai sozinho', watchLogs.join('|'));
const fakeProc2: any = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), killed: '', kill(sig: string) { fakeProc2.killed = sig; fakeProc2.emit('exit', 0, sig); } });
const stopLogs: string[] = [];
const stopWatch2 = watchLinuxLock(() => {}, (m: string) => stopLogs.push(m), () => fakeProc2, 'linux');
stopWatch2();
check(fakeProc2.killed === 'SIGTERM' && stopLogs.length === 0, 'stop() encerra com SIGTERM sem registrar falha');

console.log('\n== Linux: início automático via XDG Autostart (app/linux-autostart.cjs)');
const autoHome = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-autostart-'));
const autoEnv = { XDG_CONFIG_HOME: path.join(autoHome, 'cfg') };
check(isLinuxAutostartEnabled(autoEnv, autoHome) === false, 'desativado quando o .desktop não existe');
eq(autostartFile({ XDG_CONFIG_HOME: 'relativo/cfg' }, autoHome), path.join(autoHome, '.config', 'autostart', 'stream-deck-esp.desktop'), 'XDG_CONFIG_HOME relativo é ignorado');
setLinuxAutostart(true, { execPath: '/opt/Stream Deck ESP/Stream Deck ESP', iconPath: '/opt/Stream Deck ESP/icon.png', env: autoEnv, home: autoHome });
check(isLinuxAutostartEnabled(autoEnv, autoHome) === true, 'ativar cria o .desktop e reporta ligado');
const autoTxt = fs.readFileSync(autostartFile(autoEnv, autoHome), 'utf8');
check(autoTxt.includes('Exec="/opt/Stream Deck ESP/Stream Deck ESP" --hidden') && autoTxt.includes('X-KDE-autostart-after=panel'), '.desktop cita caminhos com espaço e passa --hidden', autoTxt);
check(syncLinuxAutostart({ execPath: '/opt/Stream Deck ESP/Stream Deck ESP', env: autoEnv, home: autoHome }) === false, 'sync não regrava quando Exec= já bate');
check(syncLinuxAutostart({ execPath: '/opt/novo/Stream Deck ESP', iconPath: '/opt/novo/icon.png', env: autoEnv, home: autoHome }) === true
  && fs.readFileSync(autostartFile(autoEnv, autoHome), 'utf8').includes('Exec="/opt/novo/Stream Deck ESP" --hidden'), 'sync atualiza Exec= quando o app muda de pasta');
eq(targetExec('/tmp/.mount_abc/app', { APPDIR: '/tmp/.mount_abc', APPIMAGE: '/home/u/App.AppImage' }), '/home/u/App.AppImage', 'AppImage usa o caminho real quando execPath está dentro de APPDIR');
eq(targetExec('/opt/app/bin', { APPDIR: '/tmp/.mount_other', APPIMAGE: '/home/u/Outro.AppImage' }), '/opt/app/bin', 'APPIMAGE herdada de outro processo é ignorada');
eq(targetExec('/tmp/.mount_abc2/app', { APPDIR: '/tmp/.mount_abc', APPIMAGE: '/home/u/Outro.AppImage' }), '/tmp/.mount_abc2/app', 'prefixo parecido com APPDIR não engana targetExec');
check(desktopEntry('/a/b "c"$d\\e%f').includes('Exec="/a/b \\\\"c\\\\"\\\\$d\\\\\\\\e%%f" --hidden'), 'quoteExecArg escapa %, aspas, $ e barra invertida conforme Desktop Entry Spec', desktopEntry('/a/b "c"$d\\e%f'));
fs.writeFileSync(autostartFile(autoEnv, autoHome), autoTxt + 'Hidden=true\n');
check(isLinuxAutostartEnabled(autoEnv, autoHome) === false, 'Hidden=true conta como desativado');
check(syncLinuxAutostart({ execPath: '/opt/outro/app', env: autoEnv, home: autoHome }) === false, 'sync não reativa quando Hidden=true');
setLinuxAutostart(false, { env: autoEnv, home: autoHome });
check(!fs.existsSync(autostartFile(autoEnv, autoHome)), 'desativar remove o .desktop');
fs.rmSync(autoHome, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });

console.log('\n== Linux: temas de ícones (detectIconTheme, activeIconTheme, resolveIconThemes, parseThemeDirs, iconSearch)');
const iconTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-icons-'));
const iconCfg = path.join(iconTmp, 'cfg'), iconBase = path.join(iconTmp, 'icons'), iconPix = path.join(iconTmp, 'pixmaps');
fs.mkdirSync(path.join(iconCfg, 'gtk-3.0'), { recursive: true });
fs.mkdirSync(path.join(iconCfg, 'kdedefaults'), { recursive: true });
fs.writeFileSync(path.join(iconCfg, 'kdeglobals'), '[General]\nName=x\n[Icons]\nTheme=Tela-circle-dark\n');
fs.writeFileSync(path.join(iconCfg, 'gtk-3.0', 'settings.ini'), '[Settings]\ngtk-icon-theme-name=Papirus\n');
eq(detectIconTheme({ XDG_CONFIG_HOME: iconCfg, KDE_FULL_SESSION: 'true' }, iconTmp), 'Tela-circle-dark', 'KDE prioriza kdeglobals [Icons] Theme');
eq(detectIconTheme({ XDG_CONFIG_HOME: iconCfg, XDG_CURRENT_DESKTOP: 'XFCE' }, iconTmp), 'Papirus', 'fora do KDE prioriza gtk-3.0/settings.ini');
// KDE: kdedefaults/kdeglobals e fallback breeze quando não há [Icons] Theme em kdeglobals
const kdeDefCfg = path.join(iconTmp, 'kdedef');
fs.mkdirSync(path.join(kdeDefCfg, 'kdedefaults'), { recursive: true });
fs.writeFileSync(path.join(kdeDefCfg, 'kdedefaults', 'kdeglobals'), '[Icons]\nTheme=breeze-dark\n');
eq(detectIconTheme({ XDG_CONFIG_HOME: kdeDefCfg, KDE_FULL_SESSION: 'true' }, iconTmp), 'breeze-dark', 'KDE lê kdedefaults/kdeglobals quando kdeglobals não define tema');
const kdeEmptyCfg = path.join(iconTmp, 'kdeempty');
fs.mkdirSync(kdeEmptyCfg, { recursive: true });
eq(detectIconTheme({ XDG_CONFIG_HOME: kdeEmptyCfg, XDG_CONFIG_DIRS: kdeEmptyCfg, KDE_FULL_SESSION: 'true' }, iconTmp), 'breeze', 'KDE sem tema salvo usa breeze por padrão');
// GNOME: gsettings vence um settings.ini antigo
eq(await activeIconTheme({ XDG_CONFIG_HOME: iconCfg, XDG_CURRENT_DESKTOP: 'GNOME' }, iconTmp, async () => "'Adwaita'"), 'Adwaita', 'GNOME prioriza gsettings antes de settings.ini');
eq(await activeIconTheme({ XDG_CONFIG_HOME: iconCfg, XDG_CURRENT_DESKTOP: 'GNOME' }, iconTmp, async () => ''), 'Papirus', 'GNOME cai em settings.ini se gsettings vier vazio');
// XDG_DATA_HOME / XDG_DATA_DIRS
const bases = iconBases({ XDG_DATA_HOME: path.join(iconTmp, 'data'), XDG_DATA_DIRS: '/usr/local/share:/opt/share:relativo' }, iconTmp);
check(bases[0] === path.join(iconTmp, 'data', 'icons') && bases.includes(path.join('/usr/local/share', 'icons')) && bases.includes(path.join('/opt/share', 'icons')) && !bases.some((b) => b.startsWith('relativo')), 'iconBases usa XDG_DATA_HOME e XDG_DATA_DIRS absolutos', bases.join('|'));
// hicolor sempre por último, mesmo aparecendo no meio do Inherits (ex.: Papirus-Dark -> breeze-dark,hicolor -> breeze)
fs.mkdirSync(path.join(iconBase, 'Papirus-Dark', 'scalable', 'apps'), { recursive: true });
fs.mkdirSync(path.join(iconBase, 'breeze-dark', 'apps', '48'), { recursive: true });
fs.mkdirSync(path.join(iconBase, 'breeze', 'apps', '48'), { recursive: true });
fs.mkdirSync(path.join(iconBase, 'Adwaita', '48x48', 'legacy'), { recursive: true });
fs.mkdirSync(path.join(iconBase, 'Adwaita', '16x16', 'legacy'), { recursive: true });
fs.mkdirSync(path.join(iconBase, 'Adwaita', 'symbolic', 'apps'), { recursive: true });
fs.mkdirSync(path.join(iconBase, 'hicolor', '256x256', 'apps'), { recursive: true });
fs.mkdirSync(iconPix, { recursive: true });
fs.writeFileSync(path.join(iconBase, 'Papirus-Dark', 'index.theme'), '[Icon Theme]\nName=Papirus-Dark\nInherits=breeze-dark,hicolor,../malicioso\n');
fs.writeFileSync(path.join(iconBase, 'breeze-dark', 'index.theme'), '[Icon Theme]\nName=Breeze Dark\nInherits=breeze,hicolor\n');
fs.writeFileSync(path.join(iconBase, 'breeze', 'index.theme'), '[Icon Theme]\nName=Breeze\nInherits=Papirus-Dark\n');   // ciclo intencional
eq(resolveIconThemes('Papirus-Dark', [iconBase]), ['Papirus-Dark', 'breeze-dark', 'breeze', 'hicolor'], 'hicolor fica sempre por último e sem loop nem tema inválido');
// Adwaita: lê Directories= do index.theme (ex.: 48x48/legacy antes de 16x16/legacy e symbolic/apps)
fs.writeFileSync(path.join(iconBase, 'Adwaita', 'index.theme'), '[Icon Theme]\nName=Adwaita\nDirectories=16x16/legacy,48x48/legacy,symbolic/apps,../escape\n\n[16x16/legacy]\nSize=16\nContext=Legacy\nType=Fixed\n\n[48x48/legacy]\nSize=48\nContext=Legacy\nType=Fixed\n\n[symbolic/apps]\nSize=16\nContext=Applications\nType=Scalable\n');
eq(parseThemeDirs(fs.readFileSync(path.join(iconBase, 'Adwaita', 'index.theme'), 'utf8')), ['48x48/legacy', '16x16/legacy', 'symbolic/apps'], 'parseThemeDirs prioriza 48x48/legacy sobre 16x16 e symbolic e ignora ..');
const adwCalc48 = path.join(iconBase, 'Adwaita', '48x48', 'legacy', 'accessories-calculator.png');
const adwCalc16 = path.join(iconBase, 'Adwaita', '16x16', 'legacy', 'accessories-calculator.png');
const adwCalcSym = path.join(iconBase, 'Adwaita', 'symbolic', 'apps', 'accessories-calculator.svg');
const papirusFirefox = path.join(iconBase, 'Papirus-Dark', 'scalable', 'apps', 'firefox.svg');
const hicolorFirefox = path.join(iconBase, 'hicolor', '256x256', 'apps', 'firefox.png');
const breezeTerm = path.join(iconBase, 'breeze', 'apps', '48', 'utilities-terminal.svg');
const hicolorTerm = path.join(iconBase, 'hicolor', '256x256', 'apps', 'utilities-terminal.png');
const hicolorOnly = path.join(iconBase, 'hicolor', '256x256', 'apps', 'meuapp.png');
const pixOnly = path.join(iconPix, 'antigo.png');
for (const f of [adwCalc48, adwCalc16, adwCalcSym, papirusFirefox, hicolorFirefox, breezeTerm, hicolorTerm, hicolorOnly, pixOnly]) fs.writeFileSync(f, 'x');
eq(iconSearch('firefox', { theme: 'Papirus-Dark', bases: [iconBase], pixmaps: iconPix }), papirusFirefox, 'tema ativo vence hicolor');
eq(iconSearch('firefox.png', { theme: 'Papirus-Dark', bases: [iconBase], pixmaps: iconPix }), papirusFirefox, 'remove extensão opcional no nome do ícone');
eq(iconSearch('utilities-terminal', { theme: 'Papirus-Dark', bases: [iconBase], pixmaps: iconPix }), breezeTerm, 'tema herdado depois de hicolor no Inherits vence hicolor');
eq(iconSearch('accessories-calculator', { theme: 'Adwaita', bases: [iconBase], pixmaps: iconPix }), adwCalc48, 'Adwaita encontra 48x48/legacy antes de 16x16 e symbolic');
eq(iconSearch('meuapp', { theme: 'Papirus-Dark', bases: [iconBase], pixmaps: iconPix }), hicolorOnly, 'cai em hicolor quando não existe no tema');
eq(iconSearch('antigo', { theme: 'Papirus-Dark', bases: [iconBase], pixmaps: iconPix }), pixOnly, 'cai em pixmaps como último recurso');
eq(iconSearch('../etc/passwd', { theme: 'Papirus-Dark', bases: [iconBase], pixmaps: iconPix }), null, 'recusa nome de ícone com .. ou /');
eq(iconSearch('sub/icon', { theme: 'Papirus-Dark', bases: [iconBase], pixmaps: iconPix }), null, 'recusa nome de ícone com barra');
eq(iconSearch(pixOnly, { theme: 'Papirus-Dark', bases: [iconBase], pixmaps: iconPix }), pixOnly, 'caminho absoluto em Icon= continua aceito');
fs.rmSync(iconTmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });

console.log('\n== Monitor de Recursos: disco, rede (up/down) e bateria (Linux, macOS, Windows)');
// Linux: /proc/net/dev
const procNet = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 9999999     100    0    0    0     0          0         0  9999999     100    0    0    0     0       0          0
 veth1: 5000000      50    0    0    0     0          0         0  5000000      50    0    0    0     0       0          0
  eth0: 1000000      10    0    0    0     0          0         0   250000       5    0    0    0     0       0          0
 wlan0:  500000       8    0    0    0     0          0         0   125000       4    0    0    0     0       0          0`;
eq(parseProcNetDev(procNet), { rx: 1500000, tx: 375000, ifaces: { eth0: [1000000, 250000], wlan0: [500000, 125000] } }, 'Linux /proc/net/dev sem placa reconhecida: ignora lo e veth');
eq(parseProcNetDev('Inter-|\n    lo: 10 1 0 0 0 0 0 0 10 1 0 0 0 0 0 0\n'), null, 'Linux /proc/net/dev só com lo devolve null');
const vpnNet = procNet + `
docker0: 700000 1 0 0 0 0 0 0 700000 1 0 0 0 0 0 0
br-ab12: 700000 1 0 0 0 0 0 0 700000 1 0 0 0 0 0 0
  tun0: 900000 1 0 0 0 0 0 0 900000 1 0 0 0 0 0 0`;
eq(parseProcNetDev(vpnNet)?.rx, 1500000, 'Linux sem placa reconhecida: VPN, docker0 e br-* não somam');
eq(parseProcNetDev(vpnNet, (n) => n === 'eth0'), { rx: 1000000, tx: 250000, ifaces: { eth0: [1000000, 250000] } }, 'Linux conta só as placas físicas');
// Linux: /sys/class/power_supply
const pwrTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-pwr-'));
check(readLinuxBattery(pwrTmp) === null, 'Linux sem bateria (desktop) devolve null');
fs.mkdirSync(path.join(pwrTmp, 'hidpp_battery_0'));
fs.writeFileSync(path.join(pwrTmp, 'hidpp_battery_0', 'type'), 'Battery\n');
fs.writeFileSync(path.join(pwrTmp, 'hidpp_battery_0', 'scope'), 'Device\n');
fs.writeFileSync(path.join(pwrTmp, 'hidpp_battery_0', 'capacity'), '55\n');
check(readLinuxBattery(pwrTmp) === null, 'Linux ignora bateria de periférico (scope=Device)');
fs.mkdirSync(path.join(pwrTmp, 'BAT9'));
fs.writeFileSync(path.join(pwrTmp, 'BAT9', 'type'), 'Battery\n');
fs.writeFileSync(path.join(pwrTmp, 'BAT9', 'capacity'), '\n');
check(readLinuxBattery(pwrTmp) === null, 'Linux: capacity vazio não vira bateria 0%');
fs.mkdirSync(path.join(pwrTmp, 'BAT0'));
fs.writeFileSync(path.join(pwrTmp, 'BAT0', 'type'), 'Battery\n');
fs.writeFileSync(path.join(pwrTmp, 'BAT0', 'scope'), 'System\n');
fs.writeFileSync(path.join(pwrTmp, 'BAT0', 'capacity'), '82\n');
fs.writeFileSync(path.join(pwrTmp, 'BAT0', 'status'), 'Charging\n');
eq(readLinuxBattery(pwrTmp), { percent: 82, charging: true }, 'Linux lê BAT0 (porcentagem e carregando)');
fs.mkdirSync(path.join(pwrTmp, 'BAT1'));
fs.writeFileSync(path.join(pwrTmp, 'BAT1', 'type'), 'Battery\n');
fs.writeFileSync(path.join(pwrTmp, 'BAT1', 'capacity'), '60\n');
fs.writeFileSync(path.join(pwrTmp, 'BAT1', 'status'), 'Discharging\n');
eq(readLinuxBattery(pwrTmp), { percent: 71, charging: true }, 'Linux faz média quando há duas baterias do sistema');
fs.rmSync(pwrTmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });

// macOS: netstat -ibn e pmset -g batt
const macNet = `Name       Mtu   Network       Address            Ipkts Ierrs     Ibytes    Opkts Oerrs     Obytes  Coll
lo0        16384 <Link#1>                         12345     0   12345678    12345     0   12345678     0
en0        1500  <Link#6>      aa:bb:cc:dd:ee:ff  98765     0  200000000    54321     0   50000000     0
en0        1500  192.168.1/24  192.168.1.10       98765     -  200000000    54321     -   50000000     -
utun0      1380  <Link#12>                          100     0    1000000       50     0     500000     0
bridge0    1500  <Link#13>   aa:bb:cc:dd:ee:00    100     0    7000000       50     0    7000000     0
en5*       1500  <Link#14>   aa:bb:cc:dd:ee:01      0     0          0        0     0          0     0`;
eq(parseMacNetstat(macNet), { rx: 200000000, tx: 50000000, ifaces: { en0: [200000000, 50000000], en5: [0, 0] } }, 'macOS netstat -ibn conta só en*, sem VPN/ponte/lo e sem duplicar IPv4');
eq(parsePmsetBatt("Now drawing from 'AC Power'\n -InternalBattery-0 (id=123)\t84%; charging; 0:42 remaining present: true\n"), { percent: 84, charging: true }, 'macOS pmset: carregando');
eq(parsePmsetBatt("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=123)\t37%; discharging; 3:10 remaining present: true\n"), { percent: 37, charging: false }, 'macOS pmset: na bateria');
eq(parsePmsetBatt("Now drawing from 'AC Power'\n -InternalBattery-0 (id=123)\t100%; AC attached; not charging present: true\n"), { percent: 100, charging: false }, 'macOS pmset: conectado sem carregar');
eq(parsePmsetBatt("Now drawing from 'AC Power'\n"), null, 'macOS pmset sem bateria (Mac de mesa) devolve null');

// Windows: saída combinada do PowerShell
eq(parseWinResources('GPU=35\nNET=4000000,1500000,Ethernet\nNET=1,2,Wi-Fi, 2\nBAT=64,1\n'), { gpu: 35, ramUsed: null, net: { rx: 4000001, tx: 1500002, ifaces: { Ethernet: [4000000, 1500000], 'Wi-Fi, 2': [1, 2] } }, battery: { percent: 64, charging: true } }, 'Windows parseWinResources lê GPU, NET e BAT');
eq(parseWinResources('GPU=12\nNET=100,200,Ethernet\n'), { gpu: 12, ramUsed: null, net: { rx: 100, tx: 200, ifaces: { Ethernet: [100, 200] } } }, 'Windows desktop sem bateria omite BAT');

// Formatação, disco real, ações e desenho (quadrado e janela larga)
const dk = await readDisk();
check(dk !== null && dk.percent >= 0 && dk.percent <= 100 && dk.totalGB > 0, 'readDisk lê o disco principal via statfsSync', JSON.stringify(dk));
eq([formatRate(null), formatRate(200), formatRate(48 * 1024), formatRate(12.4 * 1024 * 1024), formatRate(125 * 1024 * 1024)], ['--', '0 KB/s', '48 KB/s', '12.4 MB/s', '125 MB/s'], 'formatRate formata taxa de rede e evita ruído ocioso');
eq([formatDiskSize(312.4, 512.0, 1000), formatDiskSize(1240, 2000, 1000)], ['312/512 GB', '1.2/2.0 TB'], 'formatDiskSize formata GB e TB');
eq([formatDiskSize(1000, 1000, 1024), formatDiskSize(1024, 2048, 1024)], ['1000/1000 GB', '1.0/2.0 TB'], 'formatDiskSize no Windows usa TB binário');
// reserva do root (bfree > bavail): 1000 blocos, 400 livres, 350 para o usuário -> usado 600, percentual 600/950, como o df
eq(diskFromStat({ blocks: 1000, bfree: 400, bavail: 350, bsize: 1e9 }, 1000), { percent: 63, usedGB: 600, totalGB: 1000 }, 'disco: a reserva do root não conta como usada');
eq(await readDisk('/x', async () => { throw new Error('sem acesso'); }), null, 'readDisk: erro vira null');
const n1 = { rx: 100, tx: 10, ifaces: { eth0: [100, 10] as [number, number] } };
eq(netRate(n1, { rx: 9e9 + 300, tx: 30, ifaces: { eth0: [300, 30], usb0: [9e9, 0] } }, 2), { downBps: 100, upBps: 10 }, 'rede: interface que aparece não vira pico');
eq(netRate(n1, { rx: 5, tx: 5, ifaces: { eth0: [5, 5] } }, 2), null, 'rede: contador zerado não dá taxa');
{   // leitura em andamento sem rede/bateria não pode responder a quem pede rede/bateria; amostra velha só vira base
  const real = platform.resources, realNow = Date.now; let clock = realNow() + 100_000, rx = 1000;
  Date.now = () => clock;
  platform.resources = async (want) => { await new Promise((r) => setTimeout(r, 20)); rx += 2000; return { gpu: null, ramUsed: null, ...(want?.net ? { net: { rx, tx: rx } } : {}), ...(want?.battery ? { battery: { percent: 50, charging: false } } : {}) }; };
  try {
    const a = readResources({ net: false, battery: false }), b = readResources({ net: true, battery: true });
    await a; const rb = await b;
    eq(rb.battery, { percent: 50, charging: false }, 'readResources: pedido de bateria durante outra leitura não volta null');
    clock += 2000; eq((await readResources()).net, { downBps: 1000, upBps: 1000 }, 'rede: taxa entre duas amostras próximas');
    clock += NET_GAP_MS + 1; eq((await readResources()).net, null, 'rede: depois de uma pausa não mostra a média do intervalo');
    clock += 2000; eq((await readResources()).net, { downBps: 1000, upBps: 1000 }, 'rede: volta a medir na amostra seguinte');
  } finally { platform.resources = real; Date.now = realNow; _setLastResourcesForTest(null); }
}
// texto da rede: não passa das bordas nem sobre as setas, mesmo com o maior valor
_setLastResourcesForTest({ cpu: 1, gpu: 1, ram: { percent: 1, usedGB: 1, totalGB: 8 }, disk: null, net: { downBps: 1023 * 1024, upBps: 99.9 * 1024 * 1024 }, battery: null });
for (const [w, h] of [[73, 45], [73, 96], [121, 88], [176, 112], [112, 112], [96, 96], [196, 196], [458, 196], [224, 112], [121, 276], [504, 88], [1014, 88]] as const) {
  const d = resourcesCanvas('net', w, h).getContext('2d').getImageData(0, 0, w, h).data, wide = w >= h * 2;
  const pad = wide ? 3 : Math.round(w * 0.07), arrowEnd = wide ? 0 : pad + Math.max(5, Math.round(Math.min(w, h) * 0.085)) * 1.25;
  let bad = 0, white = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; if (d[k]! > 225 && d[k + 1]! > 225 && d[k + 2]! > 225) { white++; if (x < Math.max(pad, arrowEnd) || x > w - pad + 1 || (wide && Math.abs(x - w / 2) < 3)) bad++; } }
  check(white > 20 && bad === 0, `rede ${w}x${h}: texto inteiro, sem invadir setas nem bordas`, `brancos=${white} fora=${bad}`);
}
const sampleRes = { cpu: 25, gpu: 40, ram: { percent: 50, usedGB: 16, totalGB: 32 }, disk: { percent: 64, usedGB: 312, totalGB: 512 }, net: { downBps: 12.4 * 1024 * 1024, upBps: 256 * 1024 }, battery: { percent: 84, charging: true } };
eq([resKey('disk', sampleRes), resKey('net', sampleRes), resKey('battery', sampleRes)], ['64|312/512 GB', '12.4 MB/s|256 KB/s', '84|1'], 'resKey gera chaves estáveis para disco, rede e bateria');
check(['disk', 'net', 'battery'].every((k) => cleanAction({ type: 'resources', res: k })?.res === k), 'cleanAction aceita disk, net e battery');
eq(['disk', 'net', 'battery'].map((res) => effectiveLabel({ label: '', action: { type: 'resources', res }, color: null, image: null, imgrev: 1 }, () => '')), ['Disco', 'Rede', 'Bateria'], 'rótulo padrão em fit.ts para disco, rede e bateria');
_setLastResourcesForTest(sampleRes);
const cDisk = resourcesCanvas('disk', 196, 196).toBuffer('image/png');
const cNetSq = resourcesCanvas('net', 196, 196).toBuffer('image/png');
const cNetWide = resourcesCanvas('net', 458, 196).toBuffer('image/png');
const cBatChg = resourcesCanvas('battery', 196, 196).toBuffer('image/png');
_setLastResourcesForTest({ ...sampleRes, battery: { percent: 15, charging: false } });
const cBatLow = resourcesCanvas('battery', 196, 196).toBuffer('image/png');
_setLastResourcesForTest({ ...sampleRes, battery: null, net: null, disk: null });
const cBatNull = resourcesCanvas('battery', 196, 196).toBuffer('image/png');
check(cDisk.length > 500 && cNetSq.length > 500 && cNetWide.length > 500 && cBatChg.length > 500 && !cBatChg.equals(cBatLow) && !cBatLow.equals(cBatNull), 'resourcesCanvas desenha disco, rede (196x196 e 458x196) e bateria (carregando, baixa e sem bateria)');
_setLastResourcesForTest(null);

console.log('\n== Linux MPRIS (escolha do player ativo no playerctl)');
eq(pickMprisPlayer('Paused\x1ffirefox.instance_1_356\nPaused\x1fkdeconnect.mpris\nPlaying\x1fspotify\n'), 'spotify', 'pickMprisPlayer prefere o player tocando em vez do 1º pausado');
eq(pickMprisPlayer('Paused\x1ffirefox.instance_1_356\nPaused\x1fspotify\n', 'spotify'), 'spotify', 'pickMprisPlayer mantém o último player tocando quando pausado');
eq(pickMprisPlayer('Paused\x1ffirefox.instance_1_356\nPaused\x1fvlc\n', 'spotify'), 'firefox.instance_1_356', 'pickMprisPlayer cai no 1º pausado se o anterior fechou');
eq(pickMprisPlayer('Stopped\x1fmpv\n'), '', 'pickMprisPlayer ignora players parados');
eq(parseMprisNowPlaying('Paused\x1fWhatsApp\x1f\x1f\x1ffirefox\x1ffirefox.instance_1\nPlaying\x1fIn the End\x1fLinkin Park\x1fhttps://x/a.jpg\x1fspotify\x1fspotify\n'),
  { now: { app: 'spotify', state: 'playing', title: 'In the End', artist: 'Linkin Park', art: 'https://x/a.jpg' }, instance: 'spotify' }, 'parseMprisNowPlaying escolhe o player tocando e guarda a instância');
eq(parseMprisNowPlaying('Paused\x1fWhatsApp\x1f\x1f\x1ffirefox\x1ffirefox.instance_1\nPaused\x1fIn the End\x1fLinkin Park\x1f\x1fspotify\x1fspotify\n', 'spotify'),
  { now: { app: 'spotify', state: 'paused', title: 'In the End', artist: 'Linkin Park' }, instance: 'spotify' }, 'parseMprisNowPlaying mantém a música pausada do último player ativo em vez de pular para outra aba');

console.log('\n' + '='.repeat(60) + `\n${total} verificações, ${fails} falha(s)`);
process.exit(fails ? 1 : 0);
