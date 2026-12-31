// Retransmissor dos hooks do Claude Code: recebe o evento pela entrada padrão e anota SÓ o estado da sessão em ./sessions/ (ao lado deste arquivo).
// Regras: nunca escreve na saída (não aprova nem nega nada), sempre sai com código 0, não usa rede e não guarda comando, argumentos, caminho,
// prompt, resposta nem transcript. O plugin copia este arquivo para ~/.stream-deck-claude-painel/ e os hooks apontam para a cópia.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const quit = () => process.exit(0);
process.on('uncaughtException', quit);
process.on('unhandledRejection', quit);
setTimeout(quit, 5000);   // entrada que nunca fecha não pode deixar o processo pendurado

const AT = Math.round(performance.timeOrigin * 1000) / 1000;   // hora em que o hook começou: ordena eventos que terminam fora de ordem
const MAX_INPUT = 32 * 1024 * 1024;
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, n);

/** Novo estado da sessão para este evento, ou null se ele não muda nada. */
function reduce(e, prev) {
  const agent = clean(e.agent_id, 64), was = prev?.state;
  const to = (state, reason = '', tool = '') => ({ state, reason, tool: clean(tool, 40), agent: state === 'waiting' ? agent : '' });
  switch (e.hook_event_name) {
    case 'SessionStart': return e.source === 'compact' ? (prev && was !== 'ended' ? to(was, prev.reason, prev.tool) : to('working')) : to('idle');
    case 'UserPromptSubmit': return to('working');
    case 'PreToolUse': return /^(AskUserQuestion|ExitPlanMode)$/.test(e.tool_name) ? to('waiting', e.tool_name === 'ExitPlanMode' ? 'plan' : 'question') : null;
    case 'PermissionRequest': return to('waiting', e.tool_name === 'ExitPlanMode' ? 'plan' : e.tool_name === 'AskUserQuestion' ? 'question' : 'permission', e.tool_name);
    case 'PostToolUse':
    case 'PostToolUseFailure':
    case 'PermissionDenied': return was === 'waiting' && (prev.agent || '') !== agent ? null : to('working');   // um subagente em paralelo não "responde" o pedido de outro
    case 'Elicitation': return to('waiting', 'question');
    case 'ElicitationResult': return to('working');
    case 'Notification': {
      const t = e.notification_type;
      if (t === 'permission_prompt') return was === 'waiting' ? null : to('waiting', 'permission');
      if (t === 'elicitation_dialog' || t === 'elicitation_url_dialog' || t === 'agent_needs_input') return to('waiting', 'question');
      if (t === 'elicitation_complete') return to('working');
      if (t === 'idle_prompt') return was === 'working' || was === 'waiting' ? to('idle') : null;
      return null;
    }
    case 'Stop': {
      if (agent) return null;
      const busy = Array.isArray(e.background_tasks) && e.background_tasks.some((t) => /^(subagent|workflow|teammate|cloud session)$/.test(t?.type) && !/^(completed|failed|killed|stopped)$/.test(t?.status));
      return busy ? to('working', 'background') : to('done');
    }
    case 'StopFailure': return agent ? null : to('error');
    case 'Interrupt': return agent ? null : to('idle');
    case 'SessionEnd': return to('ended');   // lápide: um hook atrasado não ressuscita a sessão; o plugin apaga depois
    default: return null;
  }
}

/** A pasta precisa ser nossa, real (sem atalho) e fechada para os outros usuários. */
function privateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = fs.lstatSync(dir);
  if (!st.isDirectory() || (process.getuid && st.uid !== process.getuid())) quit();
  if (process.platform !== 'win32' && (st.mode & 0o077)) fs.chmodSync(dir, 0o700);
  return dir;
}

function handle(e) {
  if (!e || typeof e.session_id !== 'string' || !e.session_id) return;
  const base = privateDir(path.dirname(fileURLToPath(import.meta.url))), dir = privateDir(path.join(base, 'sessions'));
  const file = path.join(dir, crypto.createHash('sha256').update(e.session_id).digest('hex').slice(0, 32) + '.json');
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  if (prev && prev.at > AT) return;   // já há um evento mais novo anotado
  const next = reduce(e, prev);
  if (!next) return;
  const project = clean(path.basename(String(process.env.CLAUDE_PROJECT_DIR || e.cwd || '')), 40) || prev?.project || '';
  const same = prev && prev.state === next.state;
  const rec = { v: 1, project, ...next, at: AT, since: same ? prev.since : AT, started: prev && prev.state !== 'ended' ? prev.started : AT };
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(rec), { mode: 0o600 });
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); break; }
    catch (err) { if (i >= 5) { fs.rmSync(tmp, { force: true }); throw err; } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); }   // no Windows o arquivo pode estar sendo lido
  }
}

const chunks = [];
let size = 0;
process.stdin.on('data', (c) => { size += c.length; if (size > MAX_INPUT) quit(); chunks.push(c); });
process.stdin.on('error', quit);
process.stdin.on('end', () => { try { handle(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch {} quit(); });
