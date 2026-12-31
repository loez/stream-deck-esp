// Windows: PowerShell 5.1 (já vem no sistema) para tudo que não é só abrir algo: SendKeys (atalhos, digitar), keybd_event (mídia), GetForegroundWindow (app em foco),
// atalhos do Menu Iniciar (.lnk) como lista de apps, System.Drawing (ícones), diálogos do Windows Forms. O .zip é aberto em JS puro (unzip.ts).
// Todo valor vindo do usuário entra nos scripts por base64 (nunca concatenado): sem injeção. Scripts vão por -EncodedCommand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { lineWatcher } from './watch.ts';
import type { RunningApp } from './types.ts';
import { unzipTo } from './unzip.ts';
import { runCmd } from '../exec.ts';
import { runShellProcess } from './shell.ts';
import { strip } from '../util.ts';
import { keyName } from './types.ts';
import type { AppInfo, BatteryInfo, Front, Key, NetCounters, NowPlaying, Platform, PlatformResources, Result } from './types.ts';

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
/** Valor de texto dentro de um script PowerShell (decodificado em tempo de execução). */
export const psStr = (s: string) => `[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(s)}'))`;
/** Comando PowerShell que executa o script (erro -> stderr + código 1). */
export function psCmd(script: string, sta = false): string[] {
  const full = `$ErrorActionPreference='Stop'; try { ${script} } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }`;
  return ['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...(sta ? ['-STA'] : []), '-EncodedCommand', Buffer.from(full, 'utf16le').toString('base64')];
}
const ps = async (script: string, sta = false, timeout = 15_000): Promise<[number, string, string]> => runCmd(psCmd(script, sta), undefined, timeout);
const res = ([rc, o, e]: [number, string, string], okMsg = 'ok'): Result => [rc === 0, rc === 0 ? strip(o) || okMsg : (strip(e.split(/\r?\n/).filter(Boolean).pop() ?? 'erro').slice(0, 80))];

// ---------- atalhos (SendKeys) ----------
const SPECIAL: Record<string, string> = { enter: '{ENTER}', tab: '{TAB}', space: ' ', backspace: '{BACKSPACE}', escape: '{ESC}', delete: '{DELETE}', left: '{LEFT}', right: '{RIGHT}', down: '{DOWN}', up: '{UP}',
  home: '{HOME}', end: '{END}', pageup: '{PGUP}', pagedown: '{PGDN}' };
/** Texto do SendKeys para um atalho: ^ Ctrl, % Alt, + Shift ("command" vira Ctrl: o Windows não tem Cmd). A tecla Windows não existe no SendKeys: ver winKeyScript. */
export function sendKeysString(mods: string[], key: Key): string {
  const m = new Set(mods.map((x) => (x === 'command' ? 'control' : x)));
  const k = keyName(key);
  const body = SPECIAL[k] ?? (/^f([1-9]|1[0-2])$/.test(k) ? `{${k.toUpperCase()}}` : '+^%~(){}[]'.includes(k) ? `{${k}}` : k);
  return (m.has('control') ? '^' : '') + (m.has('option') ? '%' : '') + (m.has('shift') ? '+' : '') + body;
}
// Atalhos com a tecla Windows: o SendKeys não a tem, então as teclas são apertadas e soltas uma a uma (keybd_event, como nas teclas de mídia).
const WVK: Record<string, number> = { enter: 0x0d, tab: 0x09, space: 0x20, backspace: 0x08, escape: 0x1b, delete: 0x2e, left: 0x25, up: 0x26, right: 0x27, down: 0x28, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22 };
const WEXT = new Set([0x5b, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2e]);   // teclas "estendidas" (sem a marca, as setas virariam as do teclado numérico)
/** Script PowerShell de um atalho com a tecla Windows ('' = tecla sem código). Pontuação: VkKeyScanW acha a tecla no layout em uso. */
export function winKeyScript(mods: string[], key: Key): string {
  const k = keyName(key), m = new Set(mods.map((x) => (x === 'command' ? 'control' : x)));
  const f = /^f([1-9]|1[0-2])$/.exec(k)?.[1];
  const vk = WVK[k] ?? (f ? 0x6f + Number(f) : /^[a-z0-9]$/.test(k) ? k.toUpperCase().charCodeAt(0) : null);
  if (vk === null && k.length !== 1) return '';
  const held = [0x5b, ...(m.has('control') ? [0x11] : []), ...(m.has('option') ? [0x12] : []), ...(m.has('shift') ? [0x10] : [])];
  const ev = (code: number | string, up: boolean, ext: boolean) => `[W.K]::keybd_event(${code}, 0, ${(ext ? 1 : 0) | (up ? 2 : 0)}, 0)`;
  const main = vk ?? '$vk';
  return [KEYBD, ...(vk === null ? [`$s = [W.K]::VkKeyScanW([char]${k.charCodeAt(0)}); if ($s -eq -1) { throw 'tecla sem código neste layout' }; $vk = [byte]($s -band 255);`] : []),
    [...held.map((c) => ev(c, false, WEXT.has(c))), ev(main, false, vk !== null && WEXT.has(vk)), 'Start-Sleep -Milliseconds 30', ev(main, true, vk !== null && WEXT.has(vk)), ...[...held].reverse().map((c) => ev(c, true, WEXT.has(c)))].join('; ')].join(' ');
}
// Volume geral do Windows pela API Core Audio (COM) em C# compilado na hora pelo PowerShell: W.Vol.Get() devolve 0-1, W.Vol.Set(x) define.
const winApp = (app: string): string => app.toLowerCase().replace(/[^a-z0-9 ._-]/g, '');   // vai entre aspas simples no PowerShell: só caracteres seguros
const AUDIO = `Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
namespace W {
  [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioEndpointVolume { int _0(); int _1(); int _2(); int _3(); int SetMasterVolumeLevelScalar(float level, ref Guid ctx); int _5(); int GetMasterVolumeLevelScalar(out float level); int _7(); int _8(); int _9(); int _10(); int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx); int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m); }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDevice { int Activate(ref Guid id, int clsCtx, IntPtr p, out IAudioEndpointVolume v); }
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDeviceEnumerator { int _0(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); }
  [ComImport, Guid("BCDE0395-E52F-4F03-9F8A-9D5D3AF4B5E9")] class Enumerator { }
  public static class Vol {
    static IAudioEndpointVolume V() { IMMDevice d; ((IMMDeviceEnumerator)(new Enumerator())).GetDefaultAudioEndpoint(0, 1, out d); Guid g = typeof(IAudioEndpointVolume).GUID; IAudioEndpointVolume v; d.Activate(ref g, 23, IntPtr.Zero, out v); return v; }
    public static float Get() { float f; V().GetMasterVolumeLevelScalar(out f); return f; }
    public static bool Muted() { bool m; V().GetMute(out m); return m; }
    public static void Set(float x) { Guid g = Guid.Empty; V().SetMasterVolumeLevelScalar(x, ref g); }
    // microfone: dispositivo de captura padrão dos papéis "console" (0) e "comunicação" (2), que podem ser aparelhos diferentes
    static IAudioEndpointVolume M(int role) { IMMDevice d; ((IMMDeviceEnumerator)(new Enumerator())).GetDefaultAudioEndpoint(1, role, out d); Guid g = typeof(IAudioEndpointVolume).GUID; IAudioEndpointVolume v; d.Activate(ref g, 23, IntPtr.Zero, out v); return v; }
    public static bool MicMuted() { bool a, b; M(0).GetMute(out a); M(2).GetMute(out b); return a && b; }
    public static void MicSet(bool m) { Guid g = Guid.Empty; M(0).SetMute(m, ref g); M(2).SetMute(m, ref g); }
  }
}
'@;`;
// Volume por aplicativo: as sessões de áudio do Core Audio (IAudioSessionManager2), as mesmas do "Mixer de volume" do Windows. Casa o app pelo nome do processo (ex.: "discord" -> Discord.exe).
// Sai "-1" se o app não tem som tocando; "name=pct" por linha na listagem. Sem programas extras (C# compilado pelo PowerShell, como o AUDIO).
const SESSIONS = `Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices;
namespace WA {
  [Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface ISimpleAudioVolume { int SetMasterVolume(float l, ref Guid c); int GetMasterVolume(out float l); int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid c); int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m); }
  [Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionControl2 { int _0(); int _1(); int _2(); int _3(); int _4(); int _5(); int _6(); int _7(); int _8(); int _9(); int _10(); int GetProcessId(out uint pid); }
  [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionEnumerator { int GetCount(out int n); int GetSession(int i, out IAudioSessionControl2 s); }
  [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionManager2 { int _0(); int _1(); int GetSessionEnumerator(out IAudioSessionEnumerator e); }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDevice { int Activate(ref Guid id, int clsCtx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDeviceEnumerator { int _0(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); }
  [ComImport, Guid("BCDE0395-E52F-4F03-9F8A-9D5D3AF4B5E9")] class Enumerator { }
  public static class Mix {
    static IAudioSessionEnumerator E() { IMMDevice d; ((IMMDeviceEnumerator)(new Enumerator())).GetDefaultAudioEndpoint(0, 1, out d); Guid g = typeof(IAudioSessionManager2).GUID; object o; d.Activate(ref g, 23, IntPtr.Zero, out o); IAudioSessionEnumerator e; ((IAudioSessionManager2)o).GetSessionEnumerator(out e); return e; }
    static List<KeyValuePair<string, ISimpleAudioVolume>> All() {
      var r = new List<KeyValuePair<string, ISimpleAudioVolume>>(); IAudioSessionEnumerator e = E(); int n; e.GetCount(out n);
      for (int i = 0; i < n; i++) { IAudioSessionControl2 c; e.GetSession(i, out c); uint pid; c.GetProcessId(out pid); if (pid == 0) continue; string name; try { name = Process.GetProcessById((int)pid).ProcessName.ToLower(); } catch { continue; } r.Add(new KeyValuePair<string, ISimpleAudioVolume>(name, (ISimpleAudioVolume)c)); }
      return r;
    }
    public static int Get(string app) { foreach (var s in All()) if (s.Key.Contains(app)) { float f; s.Value.GetMasterVolume(out f); return (int)Math.Round(f * 100); } return -1; }
    public static int Set(string app, float x) { int k = 0; Guid g = Guid.Empty; foreach (var s in All()) if (s.Key.Contains(app)) { s.Value.SetMasterVolume(x, ref g); k++; } return k; }
    public static string List() { var seen = new HashSet<string>(); foreach (var s in All()) seen.Add(s.Key); return string.Join(",", seen); }
  }
}
'@;`;
// "Tocando agora": sessões de mídia do Windows (SMTC, Windows 10 1809+), a mesma API da tela de bloqueio/overlay de volume: Spotify, navegador (YouTube...), Groove, VLC etc.
// WinRT pelo PowerShell 5.1 (sem instalar nada). Sai um JSON em base64 (UTF-8: títulos com acento/emoji); a capa só é lida quando $want = 1 (é a parte cara).
export const SMTC = `Add-Type -AssemblyName System.Runtime.WindowsRuntime;
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + [char]96 + '1') })[0];
function Aw($op, $t) { $k = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); [void]$k.Wait(-1); $k.Result }
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime];
[void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime];
$mgr = Aw ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]);
$pick = $null; $pickSt = 0;
foreach ($s in $mgr.GetSessions()) { $st = [int]$s.GetPlaybackInfo().PlaybackStatus; if ($st -ne 4 -and $st -ne 5) { continue }; if ($pick -eq $null -or ($st -eq 4 -and $pickSt -ne 4)) { $pick = $s; $pickSt = $st } }
if ($pick -ne $null) {
  $p = Aw ($pick.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]);
  $o = @{ app = [string]$pick.SourceAppUserModelId; state = $(if ($pickSt -eq 4) { 'playing' } else { 'paused' }); title = [string]$p.Title; artist = [string]$p.Artist };
  if ($want -eq 1 -and $p.Thumbnail -ne $null) {
    $stm = Aw ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType]);
    if ($stm.Size -gt 0 -and $stm.Size -lt 4000000) { $r = [Windows.Storage.Streams.DataReader]::new($stm); [void](Aw ($r.LoadAsync([uint32]$stm.Size)) ([uint32])); $b = New-Object byte[] ([int]$stm.Size); $r.ReadBytes($b); $o.art = 'data:' + $stm.ContentType + ';base64,' + [Convert]::ToBase64String($b) }
  }
  [Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($o | ConvertTo-Json -Compress))))
}`;
/** Saída do script SMTC (JSON em base64, ou vazia = nada tocando) -> faixa. null se vazia ou inválida. */
export function parseNowPlaying(out: string): NowPlaying | null {
  const t = out.trim(); if (!t) return null;
  try {
    const j = JSON.parse(Buffer.from(t, 'base64').toString('utf8')) as Record<string, unknown>;
    if (j.state !== 'playing' && j.state !== 'paused') return null;
    const art = typeof j.art === 'string' && /^data:image\/[a-z+.-]+;base64,/i.test(j.art) ? j.art : undefined;
    return { app: String(j.app ?? '').toLowerCase(), state: j.state, title: String(j.title ?? ''), artist: String(j.artist ?? ''), ...(art ? { art } : {}) };
  } catch { return null; }
}
let artKey = '', artVal: string | undefined;   // a capa só é relida quando a faixa muda (o script com capa é bem mais pesado)
const FORMS = "Add-Type -AssemblyName System.Windows.Forms;";

// ---------- teclas de mídia (keybd_event) ----------
const VK: Record<string, number> = { mute: 0xAD, voldown: 0xAE, volup: 0xAF, next: 0xB0, prev: 0xB1, playpause: 0xB3 };
const KEYBD = "Add-Type -MemberDefinition '[DllImport(\"user32.dll\")] public static extern void keybd_event(byte b, byte s, int f, int e); [DllImport(\"user32.dll\", CharSet = CharSet.Unicode)] public static extern short VkKeyScanW(char c);' -Name K -Namespace W;";

// ---------- app em foco: um PowerShell fica rodando e imprime o app da frente a cada 0,6 s (abrir um por consulta custaria ~300 ms de CPU cada) ----------
export const FRONT_PS = `Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);' -Name F -Namespace W;
while ($true) { try { $h = [W.F]::GetForegroundWindow(); $p = [uint32]0; [void][W.F]::GetWindowThreadProcessId($h, [ref]$p); $pr = Get-Process -Id $p -ErrorAction Stop; [Console]::Out.WriteLine(($pr.ProcessName + '.exe').ToLower() + '|' + $pr.ProcessName) } catch { [Console]::Out.WriteLine('|') }; Start-Sleep -Milliseconds 600 }`;
let watcher: ReturnType<typeof spawn> | null = null, latest: Front | null = null, buf = '';
function startWatcher(): void {
  if (watcher) return;
  const full = FRONT_PS;
  const w = spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(full, 'utf16le').toString('base64')], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  watcher = w;
  w.stdout!.on('data', (d) => { buf += String(d); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); const [bundle, name] = line.split('|'); latest = bundle ? { bundle, name: name || bundle } : null; } });
  w.on('exit', () => { watcher = null; latest = null; });
  w.on('error', () => { watcher = null; });
}
process.on('exit', () => { try { watcher?.kill(); } catch { /* já saiu */ } });   // uma vez só (o monitor pode reiniciar muitas vezes)

// ---------- apps abertos (eventos de plugin): outro PowerShell, só enquanto um plugin pede; imprime os processos desta sessão a cada 3 s e sai se o servidor morrer ----------
export const runningPs = (parent: number): string => `[Console]::OutputEncoding = [Text.Encoding]::UTF8; $s = (Get-Process -Id $PID).SessionId
while (Get-Process -Id ${parent} -ErrorAction SilentlyContinue) { [Console]::Out.WriteLine(((@(Get-Process | Where-Object { $_.SessionId -eq $s } | ForEach-Object { $_.ProcessName }) | Sort-Object -Unique) -join '|')); Start-Sleep -Seconds 3 }`;
export const parseWinRunning = (line: string): RunningApp[] => line.split('|').filter(Boolean).map((n) => ({ ids: [n + '.exe', n], name: n }));
const running = lineWatcher('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(runningPs(process.pid), 'utf16le').toString('base64')], parseWinRunning);

// ---------- apps: atalhos do Menu Iniciar ----------
const startMenus = () => [path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')];
function scanLnk(dir: string, depth: number, out: AppInfo[]): void {
  let ents: fs.Dirent[] = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < 3) scanLnk(p, depth + 1, out); }
    else if (/\.lnk$/i.test(e.name) && !/uninstall|desinstal|remover|readme|leia-?me|license|licen[cç]a|documenta/i.test(e.name)) out.push({ name: e.name.slice(0, -4), path: p });
  }
}
/** Apps instalados com Squirrel (Discord, Slack...): o atalho aponta para Update.exe e o programa de verdade vem em --processStart. */
export function squirrelExe(target: string, args: string): string {
  if (path.win32.basename(target).toLowerCase() !== 'update.exe') return target;
  return /--processStart(?:AndWait)?[ =]+"?([^"\\/]+?\.exe)/i.exec(args)?.[1] ?? target;
}
let targets: Promise<Map<string, string>> | null = null;   // .lnk -> caminho do .exe (todos de uma vez: um PowerShell por atalho seria lento demais)
function lnkTargets(): Promise<Map<string, string>> {
  if (!targets) targets = (async () => {
    const m = new Map<string, string>();
    const roots = startMenus().map((r) => psStr(r)).join(',');
    const [rc, o] = await ps(`$s = New-Object -ComObject WScript.Shell; foreach ($r in @(${roots})) { if (Test-Path -LiteralPath $r) { Get-ChildItem -LiteralPath $r -Recurse -Filter *.lnk | ForEach-Object { $c = $s.CreateShortcut($_.FullName); [Console]::Out.WriteLine($_.FullName + '|' + $c.TargetPath + '|' + $c.Arguments) } } }`, false, 90_000);
    if (rc === 0) for (const l of o.split(/\r?\n/)) { const [lnk, target, ...args] = l.split('|'); if (lnk && target !== undefined) m.set(lnk, squirrelExe(target, args.join('|'))); }
    return m;
  })();
  return targets;
}
const exeOf = async (p: string): Promise<string> => /\.lnk$/i.test(p) ? (await lnkTargets()).get(p) ?? '' : p;

/** "Duplo clique" num arquivo ou pasta (ShellExecute). O Start-Process trataria [ ] como curinga; o caminho entra por base64. A pasta do item é a pasta de trabalho. */
export const openPathScript = (p: string): string => `$i = New-Object System.Diagnostics.ProcessStartInfo; $i.FileName = ${psStr(p)}; $i.UseShellExecute = $true; if ([IO.Directory]::Exists($i.FileName)) { $i.FileName = $i.FileName.TrimEnd('\\') + '\\' } elseif (-not [IO.File]::Exists($i.FileName)) { throw 'o arquivo ou a pasta não existe' }; $d = [IO.Path]::GetDirectoryName($i.FileName); if ($d) { $i.WorkingDirectory = $d }; [void][System.Diagnostics.Process]::Start($i)`;

/** Argumentos do cmd.exe para o texto do usuário. `/s /c "…"` entrega o texto como foi digitado (aspas, &&, |, %VAR%); um .ps1 no começo vira chamada ao PowerShell
 *  (no cmd ele só abriria no editor). .bat e .cmd o cmd já executa. O chcp deixa a saída em UTF-8. Precisa de windowsVerbatimArguments. */
export function winShellArgs(command: string): string[] {
  const m = /^\s*(?:&\s*)?(?:"([^"]+\.ps1)"|([^\s"&|<>^]+\.ps1))(?=$|[\s&|<>])([\s\S]*)$/i.exec(command);
  const text = m ? `powershell -NoProfile -ExecutionPolicy Bypass -File "${m[1] ?? m[2]}"${m[3]}` : command;
  return ['/d', '/s', '/c', `"chcp 65001>nul & ${text}"`];
}
const killTree = (pid: number): void => { spawn('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true }).on('error', () => {}); };

/** Interpreta a saída combinada (GPU=, NET=rx,tx,nome por placa, BAT=) do PowerShell em win.resources(). */
export function parseWinResources(text: string): PlatformResources {
  let gpu: number | null = null, net: NetCounters | null | undefined, battery: BatteryInfo | null | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (l.startsWith('GPU=')) { const v = Number(l.slice(4)); if (Number.isFinite(v)) gpu = Math.min(100, Math.max(0, v)); }
    else if (l.startsWith('NET=')) {
      const [a, b, ...rest] = l.slice(4).split(','), r = a ? Number(a) : NaN, t = b ? Number(b) : NaN;
      if (!Number.isFinite(r) || !Number.isFinite(t)) continue;
      const n: NetCounters = net ?? { rx: 0, tx: 0, ifaces: {} };
      n.rx += r; n.tx += t; n.ifaces![rest.join(',')] = [r, t]; net = n;
    }
    else if (l.startsWith('BAT=')) { const [p, c] = l.slice(4).split(','); battery = p && Number.isFinite(Number(p)) ? { percent: Math.min(100, Math.max(0, Math.round(Number(p)))), charging: c === '1' } : null; }
  }
  return { gpu, ramUsed: null, ...(net !== undefined ? { net } : {}), ...(battery !== undefined ? { battery } : {}) };
}

/** Rede só das placas físicas (VPN e adaptadores virtuais repetiriam o tráfego). */
export const PS_NET = `try { $p = @(Get-NetAdapter -Physical -ErrorAction Stop | ForEach-Object { $_.Name }); Get-NetAdapterStatistics -ErrorAction Stop | Where-Object { $p -contains $_.Name } | ForEach-Object { [Console]::Out.WriteLine("NET=$([long]$_.ReceivedBytes),$([long]$_.SentBytes),$($_.Name)") } } catch {}`;
/** "Carregando" vem de root\\wmi BatteryStatus.Charging: na tomada, Win32_Battery costuma dizer só "2" (ligado à rede), que fica como reserva sem o raio. */
export const PS_BAT = `try { $b = Get-CimInstance Win32_Battery -ErrorAction Stop | Select-Object -First 1; if ($b -and $null -ne $b.EstimatedChargeRemaining) { $w = $null; try { $w = @(Get-CimInstance -Namespace root\\wmi -ClassName BatteryStatus -ErrorAction Stop) } catch {}; $ch = if ($w) { if (@($w | Where-Object { $_.Charging }).Count) { 1 } else { 0 } } elseif ($b.BatteryStatus -in 6,7,8,9) { 1 } else { 0 }; [Console]::Out.WriteLine("BAT=$([int]$b.EstimatedChargeRemaining),$ch") } } catch {}`;

const win: Platform = {
  id: 'win32', osName: 'Windows',
  runShell(command, o) { return runShellProcess(process.env.ComSpec || 'cmd.exe', winShellArgs(command), o, killTree, true); },
  async openApp(name, p) {
    const target = p && fs.existsSync(p) ? p : name;
    if (!target) return [false, 'sem aplicativo'];
    return res(await ps(`Start-Process -FilePath (${psStr(target)})`));
  },
  async quitApp(target) {   // fecha a janela principal (como o botão X): só se estiver aberto
    return res(await ps(`$t = ${psStr(target)}; if ($t -like '*.lnk') { $c = (New-Object -ComObject WScript.Shell).CreateShortcut($t); $t = $c.TargetPath; if ([IO.Path]::GetFileName($t) -ieq 'Update.exe' -and $c.Arguments -match '--processStart(?:AndWait)?[ =]+"?([^"\\/]+?\.exe)') { $t = $Matches[1] } }; $n = [IO.Path]::GetFileNameWithoutExtension($t); $p = @(Get-Process -Name $n -ErrorAction SilentlyContinue); if ($p.Count) { $p | ForEach-Object { [void]$_.CloseMainWindow() }; 'fechado' } else { 'nao estava aberto' }`));
  },
  async openUrl(u) { return res(await ps(`Start-Process -FilePath (${psStr(u)})`)); },
  async hotkey(mods, key) {
    if (mods.includes('super')) { const s = winKeyScript(mods, key); return s ? res(await ps(s)) : [false, 'tecla sem código no Windows']; }
    return res(await ps(`${FORMS} [System.Windows.Forms.SendKeys]::SendWait(${psStr(sendKeysString(mods, key))})`, true));
  },
  async openPath(p) { return res(await ps(openPathScript(p))); },
  async typeText(t, enter) {   // cola (Ctrl+V): acentos e emojis funcionam; a área de transferência (só texto) é restaurada
    return res(await ps(`${FORMS} $old = Get-Clipboard -Raw -ErrorAction SilentlyContinue; Set-Clipboard -Value (${psStr(t)}); [System.Windows.Forms.SendKeys]::SendWait('^v');${enter ? " Start-Sleep -Milliseconds 150; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}');" : ''} Start-Sleep -Milliseconds 300; if ($old) { Set-Clipboard -Value $old } else { [System.Windows.Forms.Clipboard]::Clear() }`, true));
  },
  async media(k) {
    if (k in VK) { const v = VK[k]!; return res(await ps(`${KEYBD} [W.K]::keybd_event(${v}, 0, 0, 0); [W.K]::keybd_event(${v}, 0, 2, 0)`)); }
    if (k === 'brightup' || k === 'brightdown') {   // WMI: só em telas internas (notebooks); monitor externo não aceita
      const d = k === 'brightup' ? 10 : -10;
      return res(await ps(`$l = (Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness | Select-Object -First 1).CurrentBrightness; $n = [Math]::Min(100, [Math]::Max(0, $l + (${d}))); Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=1; Brightness=[byte]$n} | Out-Null`));
    }
    return [false, 'tecla de mídia inválida'];
  },
  async resources(want) {   // GPU (motor 3D), rede (placas físicas) e bateria numa chamada PowerShell só; RAM: genérico do Node
    const parts = [
      `try { $s = (Get-Counter '\\GPU Engine(*engtype_3D)\\Utilization Percentage' -ErrorAction Stop).CounterSamples | Measure-Object -Property CookedValue -Sum; [Console]::Out.WriteLine('GPU=' + [int]$s.Sum) } catch {}`,
      ...(want?.net === false ? [] : [PS_NET]),
      ...(want?.battery === false ? [] : [PS_BAT]),
    ];
    const [rc, o] = await ps(parts.join('; '), false, 8000);
    if (rc !== 0 && !o.trim()) return { gpu: null, ramUsed: null, ...(want?.net === false ? {} : { net: null }), ...(want?.battery === false ? {} : { battery: null }) };
    const parsed = parseWinResources(o);
    return { ...parsed, ...(want?.net !== false && parsed.net === undefined ? { net: null } : {}), ...(want?.battery !== false && parsed.battery === undefined ? { battery: null } : {}) };
  },
  async volumeGet() { const [rc, o] = await ps(`${AUDIO} [Math]::Round([W.Vol]::Get() * 100)`, false, 8000); const v = Number(o.trim()); return rc === 0 && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null; },   // Core Audio (IAudioEndpointVolume), sem programas extras
  async volumeSet(pct) { const [rc] = await ps(`${AUDIO} [W.Vol]::Set(${(Math.max(0, Math.min(100, pct)) / 100).toFixed(2)})`, false, 8000); return rc === 0; },
  async alert() { await ps('[System.Media.SystemSounds]::Exclamation.Play(); Start-Sleep -Milliseconds 1200', false, 8000); },   // só o som (sem instalar módulo de notificação)
  async micMuted() { const [rc, o] = await ps(`${AUDIO} [W.Vol]::MicMuted()`, false, 8000); return rc === 0 ? /true/i.test(o) : null; },
  async micSetMuted(m) {
    const [rc, o] = await ps(`${AUDIO} [W.Vol]::MicSet($${m}); [W.Vol]::MicMuted()`, false, 8000);
    if (rc !== 0) return [false, 'nenhum microfone encontrado'];
    return /true/i.test(o) === m ? [true, 'ok'] : [false, 'o microfone não mudou de estado'];
  },
  async muted() { const [rc, o] = await ps(`${AUDIO} [W.Vol]::Muted()`, false, 8000); return rc === 0 ? /true/i.test(o) : null; },
  async nowPlaying() {
    const np = parseNowPlaying((await ps(`$want = 0; ${SMTC}`, false, 10_000))[1]); if (!np) return null;
    const key = `${np.app}|${np.title}|${np.artist}`;
    if (key !== artKey) { artVal = parseNowPlaying((await ps(`$want = 1; ${SMTC}`, false, 15_000))[1])?.art; artKey = key; }
    return artVal ? { ...np, art: artVal } : np;
  },
  async appVolumeGet(app) { const [rc, o] = await ps(`${SESSIONS} [WA.Mix]::Get('${winApp(app)}')`, false, 8000); const v = Number(o.trim()); return rc === 0 && Number.isFinite(v) && v >= 0 ? Math.min(100, v) : null; },   // só do app que está com som (sessão de áudio)
  async appVolumeSet(app, pct) { const [rc, o] = await ps(`${SESSIONS} [WA.Mix]::Set('${winApp(app)}', ${(Math.max(0, Math.min(100, pct)) / 100).toFixed(2)})`, false, 8000); return rc !== 0 ? [false, 'erro ao ajustar o volume'] : Number(o.trim()) > 0 ? [true, 'ok'] : [false, 'app sem som tocando']; },
  async audioApps() { const [rc, o] = await ps(`${SESSIONS} [WA.Mix]::List()`, false, 8000); return rc === 0 ? o.trim().split(',').filter(Boolean) : []; },
  async front() { startWatcher(); return latest; },
  async runningApps() { return running.read(); },
  stopRunningApps() { running.stop(); },
  isAppPath: (p) => { try { return fs.statSync(p).isFile() || fs.statSync(p).isDirectory(); } catch { return false; } },
  listApps() {
    const out: AppInfo[] = [], seen = new Set<string>();
    for (const r of startMenus()) scanLnk(r, 0, out);
    return out.filter((a) => { const k = a.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  },
  async appId(appPath) { return path.basename(await exeOf(appPath)).toLowerCase(); },   // ex.: "chrome.exe" (casa com o app em foco)
  async extractIcon(appPath, out) {
    const [rc] = await ps(`Add-Type -AssemblyName System.Drawing; $p = ${psStr(appPath)}; if ($p -like '*.lnk') { $t = (New-Object -ComObject WScript.Shell).CreateShortcut($p).TargetPath; if ($t -and (Test-Path -LiteralPath $t)) { $p = $t } }; $i = [System.Drawing.Icon]::ExtractAssociatedIcon($p); $i.ToBitmap().Save(${psStr(out)}, [System.Drawing.Imaging.ImageFormat]::Png)`, false, 20_000);
    return rc === 0 && fs.existsSync(out);
  },
  async pickPath(kind) {
    const file = (filter: string, title: string) => `$d = New-Object System.Windows.Forms.OpenFileDialog; $d.Filter = '${filter}'; $d.Title = '${title}'; $d.DereferenceLinks = $false; if ($d.ShowDialog() -eq 'OK') { $d.FileName }`;
    const folder = (title: string) => `$d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = '${title}'; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }`;
    const dlg = kind === 'zip' ? `$d = New-Object System.Windows.Forms.OpenFileDialog; $d.Filter = 'Plugin (*.zip)|*.zip'; $d.Title = 'Escolha o plugin (.zip)'; if ($d.ShowDialog() -eq 'OK') { $d.FileName }`
      : kind === 'file' ? file('*.*|*.*', 'Escolha o arquivo a abrir') : folder(kind === 'dir' ? 'Escolha a pasta a abrir' : 'Escolha a pasta do plugin');
    const [rc, o] = await ps(`${FORMS} ${dlg}`, true, 300_000);
    return rc === 0 ? o.trim().replace(/(?<=[^:\\/])[\\/]$/, '') : '';   // "C:\\" fica: "C:" seria outro caminho
  },
  unzip: unzipTo,   // JS puro: não depende de tar/PowerShell
  transient: new Set(['searchhost.exe', 'startmenuexperiencehost.exe', 'shellexperiencehost.exe', 'lockapp.exe', 'taskmgr.exe', 'snippingtool.exe', 'screenclippinghost.exe']),
};
export default win;
