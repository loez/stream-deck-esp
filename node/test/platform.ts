// Testa a camada de sistema (src/platform): montagem de atalhos, leitura de .desktop, segurança dos scripts do PowerShell e os comandos gerados no Windows e no Linux
// (modo DECK_DRYRUN: só imprime, então roda em qualquer sistema). Uso: DECK_DRYRUN=1 node test/platform.ts
process.env.DECK_DRYRUN = '1';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const FRONT_TMP = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'deck-plat-')), 'front'); process.env.DECK_FRONT_FILE = FRONT_TMP;   // app em foco simulado

import { isDeepStrictEqual } from 'node:util';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { autostartFile, desktopEntry, targetExec, isLinuxAutostartEnabled, setLinuxAutostart, syncLinuxAutostart } = require('../../app/linux-autostart.cjs');
const { default: win, sendKeysString, psCmd, psStr } = await import('../src/platform/win.ts');
const { default: linux, isOldYdotool, ydotoolOldKey, needsPaste, xdotoolKey, wtypeKeyArgs, ydotoolKeyArgs, parseHyprFront, parseSwayFront, parseDesktop, execName } = await import('../src/platform/linux.ts');
const { default: mac, keystrokeScript } = await import('../src/platform/mac.ts');
const { parseHotkey, ACTIONS } = await import('../src/actions.ts');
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
fs.rmSync(autoHome, { recursive: true, force: true });

console.log('\n' + '='.repeat(60) + `\n${total} verificações, ${fails} falha(s)`);
process.exit(fails ? 1 : 0);
