// Instala e remove os hooks no settings.json do Claude Code. Só roda quando o usuário clica na tela do botão. Faz cópia de segurança,
// mexe apenas nas entradas do painel e nunca escreve se o arquivo não for um JSON válido. O conteúdo do arquivo não é registrado nem enviado a lugar nenhum.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DIR_NAME, hookScript, prepare, forget } from './store.mjs';

/** [evento, matcher] — https://code.claude.com/docs/en/hooks */
export const EVENTS = [
  ['SessionStart'], ['UserPromptSubmit'], ['PreToolUse', 'AskUserQuestion|ExitPlanMode'], ['PermissionRequest'], ['PermissionDenied'], ['PostToolUse'], ['PostToolUseFailure'],
  ['Notification', 'permission_prompt|idle_prompt|elicitation_dialog|elicitation_url_dialog|elicitation_complete|agent_needs_input'], ['Elicitation'], ['ElicitationResult'],
  ['Stop'], ['StopFailure'], ['Interrupt'], ['SessionEnd'],
];

export const settingsFile = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');

function nodeCandidates(platform, env, home) {
  const j = platform === 'win32' ? path.win32.join : path.posix.join;
  if (platform === 'win32') return [env.ProgramFiles && j(env.ProgramFiles, 'nodejs', 'node.exe'), env.LOCALAPPDATA && j(env.LOCALAPPDATA, 'Programs', 'nodejs', 'node.exe'), env.LOCALAPPDATA && j(env.LOCALAPPDATA, 'Volta', 'bin', 'node.exe')].filter(Boolean);
  return [...(platform === 'darwin' ? ['/opt/homebrew/bin/node'] : []), '/usr/local/bin/node', '/usr/bin/node', j(home, '.volta', 'bin', 'node')];
}
const usable = (file) => { try { const r = spawnSync(file, ['--version'], { encoding: 'utf8', timeout: 4000, windowsHide: true }); return r.status === 0 && Number(/^v(\d+)/.exec(r.stdout)?.[1]) >= 18; } catch { return false; } };

/**
 * Com o que os hooks vão rodar o retransmissor, sempre por caminho completo: um Node instalado; senão o próprio programa que roda o plugin
 * (no app, o Electron em modo Node). Devolve o "handler" do hook, sem os campos async.
 */
export function runner(o = {}) {
  const { platform = process.platform, env = process.env, home = os.homedir(), electron = !!process.versions.electron, execPath = process.execPath, script = hookScript(), test = usable } = o;
  const node = nodeCandidates(platform, env, home).find((f) => test(f));
  if (node) return { type: 'command', command: node, args: [script] };
  if (!electron) return { type: 'command', command: execPath, args: [script] };
  const exe = env.APPIMAGE || execPath;   // no AppImage o execPath muda a cada abertura
  if (platform !== 'win32') return { type: 'command', command: '/usr/bin/env', args: ['ELECTRON_RUN_AS_NODE=1', exe, script] };
  const q = (s) => '"' + s.replace(/\\/g, '/').replace(/[$`"]/g, '\\$&') + '"';
  return { type: 'command', command: `ELECTRON_RUN_AS_NODE=1 ${q(exe)} ${q(script)}`, shell: 'bash' };   // Windows sem Node: precisa do Git for Windows
}

/** Os blocos de "hooks" do painel. Tudo assíncrono (não atrasa o Claude Code e não pode decidir nada), menos o SessionEnd, que seria cortado na saída. */
export function hookBlocks(handler = runner()) {
  return Object.fromEntries(EVENTS.map(([event, matcher]) => [event, [{ ...(matcher ? { matcher } : {}), hooks: [{ ...handler, ...(event === 'SessionEnd' ? {} : { async: true }) }] }]]));
}

export const isOurs = (h) => [h?.command, ...(Array.isArray(h?.args) ? h.args : [])].join(' ').replace(/\\/g, '/').includes(`/${DIR_NAME}/hook.mjs`);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Cópia de `settings` sem nenhuma entrada do painel; o resto fica como estava. */
export function strip(settings) {
  const out = structuredClone(settings);
  if (!isObj(out.hooks)) return out;
  let removed = false;
  for (const [event, groups] of Object.entries(out.hooks)) {
    if (!Array.isArray(groups)) continue;
    const kept = groups.flatMap((g) => {
      if (!Array.isArray(g?.hooks) || !g.hooks.some(isOurs)) return [g];
      removed = true;
      const hooks = g.hooks.filter((h) => !isOurs(h));
      return hooks.length ? [{ ...g, hooks }] : [];
    });
    if (kept.length || !groups.length) out.hooks[event] = kept;
    else delete out.hooks[event];
  }
  if (removed && !Object.keys(out.hooks).length) delete out.hooks;
  return out;
}

export function merge(settings, blocks) {
  const out = strip(settings);
  out.hooks ??= {};
  for (const [event, groups] of Object.entries(blocks)) out.hooks[event] = [...(out.hooks[event] ?? []), ...groups];
  return out;
}

class Refused extends Error { constructor(code) { super(code); this.code = code; } }

function load() {
  let file = settingsFile(), text = null;
  try { file = fs.realpathSync(file); } catch (e) { if (e.code !== 'ENOENT') throw new Refused('unreadable'); }   // settings.json que é atalho: grava no destino
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw new Refused('unreadable'); }
  if (text === null || !text.trim()) return { file, text, settings: {} };
  let settings;
  try { settings = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Refused('invalid'); }
  if (!isObj(settings) || (settings.hooks !== undefined && (!isObj(settings.hooks) || !Object.values(settings.hooks).every(Array.isArray)))) throw new Refused('invalid');
  return { file, text, settings };
}

/** 'installed' | 'partial' (faltam eventos ou o caminho do programa mudou) | 'none' | 'invalid' | 'unreadable'. */
export function status() {
  let s;
  try { s = load().settings; } catch (e) { return e.code || 'unreadable'; }
  const ours = EVENTS.filter(([event]) => (s.hooks?.[event] ?? []).some((g) => g?.hooks?.some(isOurs)));
  const any = Object.values(s.hooks ?? {}).some((gs) => gs.some((g) => g?.hooks?.some(isOurs)));
  if (!any) return 'none';
  const exists = (h) => (h.shell ? true : [h.command, ...(h.args ?? []).filter((a) => path.isAbsolute(a))].every((f) => fs.existsSync(f)));
  const ok = ours.length === EVENTS.length && Object.values(s.hooks).every((gs) => gs.every((g) => (g?.hooks ?? []).filter(isOurs).every(exists)));
  return ok ? 'installed' : 'partial';
}

function write(file, before, settings) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let backup = '', mode = 0o600;
  if (before !== null) {
    mode = fs.statSync(file).mode & 0o777;
    backup = `${file}.backup-claude-painel-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    fs.writeFileSync(backup, before, { mode: 0o600, flag: 'wx' });
  }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n', { mode });
  let now = null;
  try { now = fs.readFileSync(file, 'utf8'); } catch {}
  if (now !== before) { fs.rmSync(tmp, { force: true }); throw new Refused('changed'); }   // alguém gravou no meio: não passa por cima
  try { fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }   // a cópia temporária leva o conteúdo do settings.json: não fica para trás
  return backup;
}

/** Roda o retransmissor como o Claude Code rodaria e confere que o estado apareceu. */
export function selfTest(handler = runner()) {
  prepare();
  const session = `autoteste-${process.pid}-${Date.now()}`, id = createHash('sha256').update(session).digest('hex').slice(0, 32);
  const file = path.join(path.dirname(hookScript()), 'sessions', `${id}.json`);
  const env = { ...process.env };
  delete env.CLAUDE_PROJECT_DIR;
  const [cmd, args, extra] = handler.shell ? [process.env.APPIMAGE || process.execPath, [hookScript()], { ELECTRON_RUN_AS_NODE: '1' }] : [handler.command, handler.args, {}];
  try {
    const r = spawnSync(cmd, args, { input: JSON.stringify({ session_id: session, hook_event_name: 'SessionStart', source: 'startup' }), env: { ...env, ...extra }, timeout: 8000, windowsHide: true, encoding: 'utf8' });
    return r.status === 0 && !r.stdout && fs.existsSync(file);
  } finally { forget(id); }
}

/** Devolve { backup }. Lança erro com .code: 'invalid' | 'unreadable' | 'changed' | 'selftest'. */
export function install() {
  const handler = runner();
  if (!selfTest(handler)) throw new Refused('selftest');
  const { file, text, settings } = load();
  return { backup: write(file, text, merge(settings, hookBlocks(handler))) };
}

export function uninstall() {
  const { file, text, settings } = load();
  const next = strip(settings);
  if (text === null || JSON.stringify(next) === JSON.stringify(settings)) return { backup: '' };
  return { backup: write(file, text, next) };
}
