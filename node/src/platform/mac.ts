// macOS: osascript/System Events (atalhos, digitar), `open`, lsappinfo (app em foco), plutil/JXA/sips (apps e ícones), ditto (.zip).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { lineWatcher } from './watch.ts';
import type { RunningApp } from './types.ts';
import { ASSETS, DATA } from '../env.ts';
import { macMic } from './mic.ts';
import { unzipTo, checkZipSize } from './unzip.ts';
import { axError, runCmd } from '../exec.ts';
import { killGroup, runShellProcess } from './shell.ts';
import { slice, sleep, strip } from '../util.ts';
import type { AppInfo, BatteryInfo, Front, Key, NetCounters, NowPlaying, Platform, Result } from './types.ts';

const isDir = (p: string) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const run = (cmd: string, args: string[], timeout: number) => new Promise<boolean>((res) => execFile(cmd, args, { timeout }, (e) => res(!e)));
const out = (cmd: string, args: string[]) => new Promise<string>((res) => execFile(cmd, args, { timeout: 3000 }, (e, o) => res(e ? '' : String(o))));

/** Só entram no script valores já validados (lista branca): sem injeção. */
const CHAR_AS_CODE: Record<string, number> = { '=': 24 };   // `keystroke "="` com ⌘ não faz nada nos apps (medido no Chrome, layout Brazilian - Pro); o código da tecla física funciona (Zoom + = ⌘=)
export function keystrokeScript(mods: string[], key: Key): string {
  if (key[0] === 'char' && key[1] in CHAR_AS_CODE) key = ['code', CHAR_AS_CODE[key[1]]!];
  const using = mods.length ? ` using {${mods.map((m) => m + ' down').join(', ')}}` : '';
  return 'tell application "System Events" to ' + (key[0] === 'code' ? `key code ${key[1]}` : `keystroke "${key[1]}"`) + using;
}

const MAC_MUSIC: Record<string, string> = { spotify: 'Spotify', music: 'Music' };   // lista branca: só estes nomes entram no AppleScript
let lastAsn = '', lastFront: Front | null = null;
const bundleCache = new Map<string, string>();

/** Shell de LOGIN do usuário (-l): o app aberto pelo Finder tem um PATH mínimo. */
// Apps abertos (eventos de plugin): um osascript fica rodando e imprime o NSWorkspace a cada 3 s (sem permissão de Automação). O run loop precisa girar para a lista se atualizar; sai sozinho se o servidor morrer.
export const RUNNING_JXA = `ObjC.import('AppKit'); ObjC.bindFunction('getppid', ['int', []]);
function run() {
  const out = $.NSFileHandle.fileHandleWithStandardOutput, parent = $.getppid();
  while ($.getppid() === parent) {
    const list = $.NSWorkspace.sharedWorkspace.runningApplications, a = [];
    for (let i = 0; i < list.count; i++) { const x = list.objectAtIndex(i); a.push([ObjC.unwrap(x.bundleIdentifier) || '', ObjC.unwrap(x.localizedName) || '']); }
    out.writeData($(JSON.stringify(a) + '\\n').dataUsingEncoding($.NSUTF8StringEncoding));
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(3));
    delay(0.05);
  }
}`;
export const parseMacRunning = (line: string): RunningApp[] => (JSON.parse(line) as [string, string][]).map(([id, name]) => ({ ids: [id, name].filter(Boolean), name: name || id }));
const running = lineWatcher('/usr/bin/osascript', ['-l', 'JavaScript', '-e', RUNNING_JXA], parseMacRunning);

export const macShell = (env: NodeJS.ProcessEnv = process.env): string => [env.SHELL, '/bin/zsh', '/bin/sh'].find((s) => !!s && s.startsWith('/') && fs.existsSync(s)) ?? '/bin/sh';

/** pbcopy/pbpaste leem o texto pela localidade: aberto pelo Finder ou no login o app não tem LANG, e os acentos saíam trocados. */
export const UTF8 = ['env', '-u', 'LC_ALL', 'LC_CTYPE=UTF-8'];

/** Ibytes/Obytes das linhas `<Link#...>` do `netstat -ibn`, só de `en*` (Ethernet, Wi-Fi, adaptadores): VPN (utun), ponte e AWDL repetiriam o tráfego. */
export function parseMacNetstat(text: string): NetCounters | null {
  let rx = 0, tx = 0; const ifaces: Record<string, [number, number]> = {};
  for (const raw of text.split(/\r?\n/)) {
    const cols = raw.trim().split(/\s+/);
    if (cols.length < 10) continue;
    const name = cols[0]!.replace(/\*$/, ''), network = cols[2]!;   // "*" = interface desligada
    if (!network.startsWith('<Link#') || !/^en\d+$/.test(name) || ifaces[name]) continue;
    // Últimas 7 colunas de `netstat -ibn`: Ipkts Ierrs Ibytes Opkts Oerrs Obytes Coll (independe de Address estar vazio)
    const r = Number(cols[cols.length - 5]), t = Number(cols[cols.length - 2]);
    if (Number.isFinite(r) && Number.isFinite(t)) { ifaces[name] = [r, t]; rx += r; tx += t; }
  }
  return Object.keys(ifaces).length ? { rx, tx, ifaces } : null;
}
/** Lê porcentagem e estado de carregamento da saída de `pmset -g batt` no macOS (null em Macs de mesa sem bateria). */
export function parsePmsetBatt(text: string): BatteryInfo | null {
  for (const line of text.split(/\r?\n/)) {
    if (!/InternalBattery/i.test(line)) continue;
    const m = /(\d+)%;\s*([^;\n]+)/.exec(line);
    if (!m) continue;
    const pct = Math.max(0, Math.min(100, Number(m[1])));
    const st = m[2]!;
    const charging = /\bcharging\b/i.test(st) && !/\b(discharging|not charging)\b/i.test(st);
    return { percent: pct, charging };
  }
  return null;
}

/** O arquivo tem um "Abrir com" próprio (ex.: Abrir com o Terminal)? Então não dá para saber que ele só será mostrado. Fora do macOS não existe. */
export function hasOpenWith(p: string): boolean {
  if (process.platform !== 'darwin') return false;
  try { return execFileSync('/usr/bin/xattr', [p], { encoding: 'utf8', timeout: 3000 }).split('\n').includes('com.apple.LaunchServices.OpenWith'); }
  catch { return true; }   // não deu para conferir: não dá para afirmar que é só um documento
}

const mic = macMic((c) => runCmd(c, undefined, 5000), path.join(DATA, 'mic-volume.json'), path.join(ASSETS, 'mic.js'));

const mac: Platform = {
  id: 'darwin', osName: 'macOS',
  runShell(command, o) { return runShellProcess(macShell(), ['-lc', command], o, killGroup); },
  async openApp(name, p) {
    const cmd = p && isDir(p) ? ['open', '--', p] : name ? ['open', '-a', name] : null;
    if (!cmd) return [false, 'sem aplicativo'];
    const [rc, , err] = await runCmd(cmd); return [rc === 0, strip(err) || 'ok'];
  },
  async quitApp(target) {   // só fecha se estiver aberto: "tell application ... to quit" abriria um app fechado antes de fechá-lo
    const script = 'on run argv\n set a to item 1 of argv\n if application a is running then\n tell application a to quit\n return "fechado"\n end if\n return "nao estava aberto"\nend run';
    const [rc, o, err] = await runCmd(['osascript', '-e', script, '--', target]);
    return [rc === 0, rc === 0 ? strip(o) || 'ok' : slice(strip(err.split('\n').filter(Boolean).pop() ?? 'erro'), 0, 80)];
  },
  async openUrl(u) { const [rc, , err] = await runCmd(['open', '--', u]); return [rc === 0, strip(err) || 'ok']; },
  async openPath(p) { const [rc, , err] = await runCmd(['open', '--', p]); return [rc === 0, rc === 0 ? 'ok' : slice(strip(err.split('\n').filter(Boolean).pop() ?? 'erro'), 0, 80)]; },
  async hotkey(mods, key) { if (mods.includes('super')) return [false, 'o macOS não tem a tecla Windows: grave o atalho de novo']; const [rc, , err] = await runCmd(['osascript', '-e', keystrokeScript(mods, key)]); return [rc === 0, rc === 0 ? 'ok' : axError(err)]; },
  async typeText(t, enter) {   // cola o texto (⌘V): funciona com acentos e emojis; a área de transferência (só texto) é restaurada
    const [, old] = await runCmd([...UTF8, 'pbpaste']); await runCmd([...UTF8, 'pbcopy'], t);
    let [rc, , err] = await runCmd(['osascript', '-e', keystrokeScript(['command'], ['char', 'v'])]);
    if (rc === 0 && enter) { await sleep(150); [rc, , err] = await runCmd(['osascript', '-e', keystrokeScript([], ['code', 36])]); }
    await sleep(300); await runCmd([...UTF8, 'pbcopy'], old);
    return [rc === 0, rc === 0 ? 'ok' : axError(err)];
  },
  async media(k) {
    // Volume e mudo por AppleScript: o evento HID de tecla de volume é ignorado pelo macOS recente (o script devolvia "ok" e nada mudava). Passo de 1/16, como a tecla física.
    if (k === 'volup' || k === 'voldown') {
      const [rc, o] = await runCmd(['osascript', '-e', `set v to output volume of (get volume settings)\nset volume output volume (${k === 'volup' ? 'v + 6.25' : 'v - 6.25'})\nset volume without output muted\nreturn output volume of (get volume settings)`]);
      return [rc === 0, rc === 0 ? 'ok' : strip(o)];
    }
    if (k === 'playpause' || k === 'next' || k === 'prev') {   // mesmo motivo: a tecla HID não chega ao player. Controla direto o Spotify/Music (o que estiver tocando; senão o que estiver aberto) e só cai na tecla HID se nenhum estiver aberto
      const cmd = k === 'playpause' ? 'playpause' : k === 'next' ? 'next track' : 'previous track';
      for (const onlyPlaying of [true, false]) for (const app of Object.values(MAC_MUSIC)) {
        const [rc, o] = await runCmd(['osascript', '-e', `if application "${app}" is running then\ntell application "${app}"\n${onlyPlaying ? 'if player state is not playing then return "x"\n' : ''}${cmd}\nend tell\nreturn "ok"\nelse\nreturn "x"\nend if`]);
        if (rc === 0 && strip(o) === 'ok') return [true, 'ok'];
      }
    }
    if (k === 'brightup' || k === 'brightdown') {   // códigos de tecla de brilho do macOS (144/145) via System Events; a tecla HID não chega
      const [rc, o] = await runCmd(['osascript', '-e', `tell application "System Events" to key code ${k === 'brightup' ? 144 : 145}`]);
      return [rc === 0, rc === 0 ? 'ok' : axError(o)];
    }
    if (k === 'mute') { const [rc, o] = await runCmd(['osascript', '-e', 'set volume output muted (not (output muted of (get volume settings)))']); return [rc === 0, rc === 0 ? 'ok' : strip(o)]; }
    const [rc, , err] = await runCmd(['osascript', '-l', 'JavaScript', path.join(ASSETS, 'media.js'), k]); return [rc === 0, rc === 0 ? 'ok' : axError(err)]; },
  async front() {   // lsappinfo: nativo, sem permissão de Acessibilidade/Automação
    const asn = (await out('lsappinfo', ['front'])).trim();
    if (!asn.startsWith('ASN:')) return null;
    if (asn === lastAsn && lastFront) return lastFront;   // mesmo processo na frente: não precisa perguntar de novo
    const info = await out('lsappinfo', ['info', '-only', 'bundleid', '-only', 'name', asn]);
    const bundle = /bundleID="([^"]+)"/.exec(info)?.[1] ?? '', name = /^"([^"]+)"/.exec(info.trim())?.[1] ?? bundle;
    lastAsn = asn; lastFront = bundle ? { bundle, name } : null;
    return lastFront;
  },
  async runningApps() { return running.read(); },
  stopRunningApps() { running.stop(); },
  async resources(want) {   // GPU: ioreg (IOAccelerator, sem sudo; Apple Silicon e AMD/Intel). RAM como o Monitor de Atividade: anônima + fixa (wired) + comprimida
    const gpuTxt = await out('ioreg', ['-r', '-d', '1', '-w0', '-c', 'IOAccelerator']);
    const g = [...gpuTxt.matchAll(/"Device Utilization %"=(\d+)/g)].map((m) => Number(m[1]));
    const vm = await out('vm_stat', []), page = Number(/page size of (\d+) bytes/.exec(vm)?.[1] ?? 0);
    const n = (k: string) => Number(new RegExp(k + ':\\s+(\\d+)').exec(vm)?.[1] ?? NaN);
    const pages = n('Anonymous pages') + n('Pages wired down') + n('Pages occupied by compressor');
    const net = want?.net === false ? undefined : parseMacNetstat(await out('netstat', ['-ibn']));
    const battery = want?.battery === false ? undefined : parsePmsetBatt(await out('pmset', ['-g', 'batt']));
    return { gpu: g.length ? Math.min(100, Math.max(...g)) : null, ramUsed: page && Number.isFinite(pages) ? pages * page : null, ...(net !== undefined ? { net } : {}), ...(battery !== undefined ? { battery } : {}) };
  },
  async alert(message) { await runCmd(['osascript', '-e', 'on run argv\ndisplay notification (item 1 of argv) with title "Stream Deck" sound name "Glass"\nend run', '--', message], undefined, 5000); },
  micMuted: () => mic.micMuted(),
  micSetMuted: (m) => mic.micSetMuted(m),
  async muted() { const [rc, o] = await runCmd(['osascript', '-e', 'output muted of (get volume settings)']); return rc === 0 ? strip(o) === 'true' : null; },
  async nowPlaying() {   // Spotify e Music, só se já estiverem abertos (nunca abre); prefere o que está tocando
    let paused: NowPlaying | null = null;
    for (const [name, art] of [['Spotify', 'artwork url of current track'], ['Music', '""']] as const) {
      const [rc, o] = await runCmd(['osascript', '-e', `set sp to (ASCII character 31)\nif application "${name}" is running then\ntell application "${name}"\nset ps to player state as string\nif ps is "playing" or ps is "paused" then return ps & sp & (name of current track) & sp & (artist of current track) & sp & (${art})\nend tell\nend if\nreturn ""`]);
      if (rc !== 0) continue;
      const [st, title, artist, artUrl] = o.replace(/\n$/, '').split('\x1f'); if (!title && st !== 'playing' && st !== 'paused') continue;
      const np: NowPlaying = { app: name.toLowerCase(), state: st === 'playing' ? 'playing' : 'paused', title: title ?? '', artist: artist ?? '', ...(artUrl && /^https?:/.test(artUrl) ? { art: artUrl } : {}) };
      if (np.state === 'playing') return np; paused ??= np;
    }
    return paused;
  },
  // Um giro de knob numa chamada só (cada osascript custa ~0,1 s): lê, soma, grava (aumentar tira do mudo, como a tecla física) e devolve antes e depois.
  async volumeStep(delta) {
    const [rc, o] = await runCmd(['osascript', '-e', `set v to output volume of (get volume settings)\nset w to v + (${Math.round(delta)})\nif w > 100 then set w to 100\nif w < 0 then set w to 0\n${delta > 0 ? 'set volume output volume w without output muted' : 'set volume output volume w'}\nreturn (v as text) & "," & (w as text) & "," & (output volume of (get volume settings) as text)`]);
    const n = strip(o).split(',').map(Number); return rc === 0 && n.length === 3 && n.every(Number.isFinite) ? { before: n[0]!, want: n[1]!, after: n[2]! } : null;
  },
  async volumeGet() { const [rc, o] = await runCmd(['osascript', '-e', 'output volume of (get volume settings)']); const v = Number(strip(o)); return rc === 0 && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null; },
  async volumeSet(pct) { const [rc] = await runCmd(['osascript', '-e', `set volume output volume ${Math.round(Math.max(0, Math.min(100, pct)))}`]); return rc === 0; },
  async appVolumeStep(app, delta) {   // como volumeStep; nunca abre o app. O Spotify grava 1 abaixo do pedido: compensa para o passo ser igual nos dois sentidos
    const name = MAC_MUSIC[app]; if (!name) return null;
    const [rc, o] = await runCmd(['osascript', '-e', `if application "${name}" is running then\ntell application "${name}"\nset v to sound volume\nset w to v + (${Math.round(delta)})\nif w > 100 then set w to 100\nif w < 0 then set w to 0\nset sound volume to w\nif sound volume < w and w < 100 then set sound volume to w + 1\nreturn (v as text) & "," & (w as text) & "," & (sound volume as text)\nend tell\nelse\nreturn "x"\nend if`]);
    const n = strip(o).split(',').map(Number); return rc === 0 && n.length === 3 && n.every(Number.isFinite) ? { before: n[0]!, want: n[1]!, after: n[2]! } : null;
  },
  async appVolumeGet(app) {   // só lê se o app já estiver aberto (nunca abre o app)
    const name = MAC_MUSIC[app]; if (!name) return null;
    const [rc, o] = await runCmd(['osascript', '-e', `if application "${name}" is running then\ntell application "${name}" to return sound volume\nelse\nreturn "-1"\nend if`]); const v = Number(strip(o));
    return rc === 0 && Number.isFinite(v) && v >= 0 ? Math.min(100, v) : null;
  },
  async appVolumeSet(app, pct) {
    const name = MAC_MUSIC[app]; if (!name) return [false, 'app sem controle de volume'];
    const [rc, o, e] = await runCmd(['osascript', '-e', `if application "${name}" is running then\ntell application "${name}" to set sound volume to ${Math.round(Math.max(0, Math.min(100, pct)))}\nreturn "ok"\nelse\nreturn "fechado"\nend if`]);
    return rc !== 0 ? [false, axError(e)] : strip(o) === 'fechado' ? [false, 'app fechado'] : [true, 'ok'];
  },
  async audioApps() {   // só os que têm controle de volume próprio (Spotify, Music) e estão abertos
    const out: string[] = [];
    for (const [k, name] of Object.entries(MAC_MUSIC)) { const [rc, o] = await runCmd(['osascript', '-e', `application "${name}" is running`]); if (rc === 0 && strip(o) === 'true') out.push(k); }
    return out;
  },
  isAppPath: isDir,
  listApps() {
    const seen = new Set<string>(); const res: AppInfo[] = [];
    for (const d of ['/Applications', '/Applications/Utilities', '/System/Applications', '/System/Applications/Utilities', path.join(os.homedir(), 'Applications')]) {
      let names: string[] = [];
      try { names = fs.readdirSync(d); } catch { continue; }
      for (const n of names) if (n.endsWith('.app') && !seen.has(n)) { seen.add(n); res.push({ name: n.slice(0, -4), path: path.join(d, n) }); }
    }
    return res;
  },
  appId(appPath) {   // bundle id (com.apple.Safari...) lido do Info.plist
    if (!appPath.endsWith('.app')) return Promise.resolve('');
    const hit = bundleCache.get(appPath); if (hit !== undefined) return Promise.resolve(hit);
    return new Promise((res) => execFile('plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', path.join(appPath, 'Contents', 'Info.plist')], { timeout: 5000 }, (e, o) => { const id = e ? '' : String(o).trim(); bundleCache.set(appPath, id); res(id); }));
  },
  async extractIcon(real, f) {   // JXA (NSWorkspace) entrega 1024x1024 de 16 bits; sips reduz para 256 (decodificar o grande custava ~70 MB de RAM)
    const tmp = f.replace(/\.png$/, '.big.png');
    if (await run('osascript', ['-l', 'JavaScript', path.join(ASSETS, 'icon.js'), real, tmp], 20_000) && fs.existsSync(tmp)) {
      if (!(await run('sips', ['-z', '256', '256', tmp, '--out', f], 10_000)) || !fs.existsSync(f)) fs.copyFileSync(tmp, f);   // sem sips: usa o grande mesmo
      fs.rmSync(tmp, { force: true });
    }
    return fs.existsSync(f);
  },
  async pickPath(kind) {
    const script = { zip: 'choose file with prompt "Escolha o plugin (.zip)" of type {"public.zip-archive"}', folder: 'choose folder with prompt "Escolha a pasta do plugin"',
      dir: 'choose folder with prompt "Escolha a pasta a abrir"', file: 'choose file with prompt "Escolha o arquivo a abrir"' }[kind];
    const [rc, o] = await runCmd(['osascript', '-e', `POSIX path of (${script})`], undefined, 300_000);
    return rc === 0 ? o.trim().replace(/(?<=.)\/$/, '') : '';
  },
  unzip(zip, dest) { checkZipSize(zip); try { execFileSync('/usr/bin/ditto', ['-x', '-k', zip, dest], { timeout: 120_000, stdio: 'ignore' }); } catch { unzipTo(zip, dest); } },   // ditto preserva os atributos do Mac; sem ele (ou se falhar), o extrator em JS
  transient: new Set(['com.apple.dock', 'com.apple.loginwindow', 'com.apple.spotlight', 'com.apple.notificationcenterui', 'com.apple.controlcenter', 'com.apple.systemuiserver', 'com.apple.screencaptureui', 'com.apple.universalcontrol']),
};
export default mac;
