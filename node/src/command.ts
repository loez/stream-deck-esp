// Ação "Executar comando": permissão (local, desligada por padrão), limite de execuções, arquivo de saída e texto na tecla. Quem executa é a camada platform/.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA, DRY } from './env.ts';
import { tr } from './i18n.ts';
import { platform } from './platform/index.ts';
import { setCommandText, commandText } from './command-output.ts';
import type { Action, Store } from './config.ts';

export const COMMAND_MAX = 2000, FILE_MAX = 400;
export const MAX_RUNNING = 4;                 // toques novos além disso são recusados
export const TOUCH_WAIT_MS = 1200;            // o toque espera até isto; depois segue e o comando continua rodando
export const TIMEOUT_MS = 10 * 60_000;        // depois disto é encerrado, com aviso no log e na tecla
export const OUTPUT_MAX = 256 * 1024;
const UP_WAIT_MS = 5000;                      // o "ao soltar" espera o "ao apertar" terminar (até isto), para não passar na frente
type Result = [boolean, string];

// ---------- permissão: fica SÓ neste computador (fora de settings.json, perfis e backup) ----------
const file = () => path.join(DATA, 'commands.json');
export function commandsAllowed(): boolean { try { return JSON.parse(fs.readFileSync(file(), 'utf8')).allow === true; } catch { return false; } }
export function allowCommands(allow: boolean): void { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(file(), JSON.stringify({ allow }), { mode: 0o600 }); }
export const DISABLED = 'comandos desligados: ative em Configurações';
const TIMED_OUT = 'comando encerrado: passou do tempo limite';

export const expandHome = (p: string): string => (p === '~' || p.startsWith('~/') || p.startsWith('~\\') ? os.homedir() + p.slice(1) : p);
export const SHOW_LINES = 8, SHOW_COLS = 60;   // o que se guarda para "mostrar na tecla"; o que couber é decidido no desenho (fit.ts)
const outputLines = (s: string): string => s.replace(/\x1b\[[0-9;?]*[a-z]/gi, '').split(/\r?\n/).map((l) => l.replace(/[\x00-\x1f\x7f]/g, ' ').trim()).filter((l) => l).slice(0, SHOW_LINES).map((l) => l.slice(0, SHOW_COLS)).join('\n');

let running = 0, seq = 0;
export const runningCommands = (): number => running;

type Done = { result: Result; out: string };
async function exec(command: string, out: string, timeout: number): Promise<Done> {
  running++;
  try {
    const r = await platform.runShell(command, { timeout, maxBytes: OUTPUT_MAX });
    let result: Result = [true, 'ok'];
    if (r.timedOut) result = [false, TIMED_OUT];
    else if (r.code !== 0) result = [false, tr('código {n}', { n: r.code })];   // o stderr pode repetir o comando (e a senha): não vai para log nem aviso
    if (out && !DRY) { try { if (fs.existsSync(out) && !fs.statSync(out).isFile()) throw new Error('não é arquivo'); fs.writeFileSync(out, r.out + r.err); } catch { if (result[0]) result = [false, 'não deu para gravar o arquivo de saída']; } }
    if (!result[0]) console.log(`[comando] falhou (código ${r.code}${r.timedOut ? ', tempo esgotado' : ''}): ${result[1]}`);   // o texto do comando não vai para o log: pode ter senha
    return { result, out: outputLines(r.out) || (result[0] ? '' : result[1]) };   // stderr também não vai para a tecla
  } catch (e) { return { result: [false, e instanceof Error ? e.message : String(e)], out: '' }; }
  finally { running--; }
}

export type CommandCtx = { store: Store; btn?: [number, number]; onRelease?: (up: () => void) => void; wait?: boolean };
export type CommandOpts = { timeout?: number };

/** `down` agora; `up` quando a tecla soltar (ctx.onRelease) ou, sem soltar de verdade, logo depois do `down`. wait (passo de sequência) = só volta quando terminar. */
export async function runCommandAction(a: Action, ctx: CommandCtx, o: CommandOpts = {}): Promise<Result> {
  if (!commandsAllowed()) return [false, DISABLED];
  const down = String(a.down ?? '').trim(), up = String(a.up ?? '').trim(), timeout = o.timeout ?? TIMEOUT_MS;
  if (!down) return [false, 'comando vazio'];
  const out = a.file ? expandHome(String(a.file)) : '';
  if (out && !path.isAbsolute(out)) return [false, 'arquivo de saída: use o caminho completo'];
  if (running >= MAX_RUNNING) return [false, 'há comandos demais em execução'];

  const show = (text: string, n: number, keep: boolean) => {
    if (!a.show || !ctx.btn || (keep && !text)) return;
    const [pid, slot] = ctx.btn, b = ctx.store.getButton(pid, slot);
    if (!b || (b.action !== a && b.alt !== a)) return;   // o botão mudou enquanto o comando rodava
    const before = commandText(b);
    setCommandText(a, text, n);
    if (commandText(b) === before) return;   // mesmo texto: nada é redesenhado nem reenviado
    b.imgrev++; ctx.store.bumpSlot(pid, slot); ctx.store.cfg.rev++;
  };
  const start = (command: string, file: string, isUp: boolean): Promise<Done> => {
    const n = ++seq, p = exec(command, file, timeout);
    void p.then((d) => show(d.out, n, isUp));
    return p;
  };
  const first = start(down, out, false);
  if (up) {
    const release = () => {
      let timer: NodeJS.Timeout | undefined;
      void Promise.race([first, new Promise<void>((r) => { timer = setTimeout(r, UP_WAIT_MS); timer.unref?.(); })]).then(() => {
        clearTimeout(timer);
        if (commandsAllowed() && running < MAX_RUNNING * 2) void start(up, '', true); else console.log('[comando] o "ao soltar" não rodou (desligado ou comandos demais)');
      });
    };
    if (ctx.onRelease) ctx.onRelease(release); else release();   // chamado ANTES de qualquer await: o aparelho guarda já no aperto
  }
  if (ctx.wait) return (await first).result;
  let timer: NodeJS.Timeout | undefined;
  const r = await Promise.race([first.then((d) => d.result), new Promise<Result>((res) => { timer = setTimeout(() => res([true, 'executando…']), TOUCH_WAIT_MS); })]);
  clearTimeout(timer);
  return r;
}

// ---------- giro de knob: os passos se acumulam enquanto o comando anterior roda (um processo por vez em cada knob) ----------
const PENDING_MAX = 1000;
const turning = new WeakMap<object, { pending: number; busy: boolean; command: string | ((steps: number) => string) }>();
/** %d = passos com sinal (negativo = anti-horário), sempre um inteiro nosso. Não mexe em variáveis do cmd.exe como %date%. */
export const turnCommand = (command: string, steps: number): string => command.replace(/%d(?![A-Za-z_]+(?::[^%"]*)?%)/g, () => String(Math.trunc(steps)));

/** `owner` = o knob (um processo por vez em cada um, nos dois sentidos); `command` em função escolhe o comando pelo sinal do acumulado. */
export async function runKnobCommand(owner: object, command: string | ((steps: number) => string), delta: number): Promise<Result> {
  if (!commandsAllowed()) return [false, DISABLED];
  if (!command) return [false, 'comando vazio'];
  const s = turning.get(owner) ?? { pending: 0, busy: false, command }; turning.set(owner, s);
  s.command = command;
  s.pending = Math.max(-PENDING_MAX, Math.min(PENDING_MAX, s.pending + Math.trunc(delta)));
  if (s.busy || !s.pending) return [true, 'ok'];
  if (running >= MAX_RUNNING) { s.pending = 0; return [false, 'há comandos demais em execução']; }
  s.busy = true;
  let answer!: (r: Result) => void;
  const first = new Promise<Result>((r) => { answer = r; });
  void (async () => {
    try {
      while (s.pending && commandsAllowed()) {
        if (running >= MAX_RUNNING) { console.log('[comando] giro descartado: há comandos demais em execução'); break; }
        const steps = s.pending; s.pending = 0;
        const text = typeof s.command === 'function' ? s.command(steps) : s.command;
        if (!text) continue;
        const d = await exec(turnCommand(text, steps), '', TIMEOUT_MS);
        answer(d.result);
        if (d.result[1] === TIMED_OUT) break;   // passos acumulados durante um comando travado não valem mais
      }
    } finally { s.pending = 0; s.busy = false; answer([true, 'ok']); }
  })();
  let timer: NodeJS.Timeout | undefined;
  const r = await Promise.race([first, new Promise<Result>((res) => { timer = setTimeout(() => res([true, 'executando…']), TOUCH_WAIT_MS); })]);
  clearTimeout(timer);
  return r;
}
