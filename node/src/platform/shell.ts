// Parte comum de "Executar comando": sobe o interpretador que mac.ts, win.ts ou linux.ts escolheu, guarda a saída até um limite e mata a árvore do processo quando passa do tempo.
// Só a camada platform/ usa. Em DECK_DRYRUN nada é executado.
import { spawn } from 'node:child_process';
import os from 'node:os';
import { DRY } from '../env.ts';
import { cleanEnv } from '../exec.ts';
import type { ShellOpts, ShellResult } from './types.ts';

export function runShellProcess(file: string, args: string[], o: ShellOpts, kill: (pid: number) => void, verbatim = false): Promise<ShellResult> {
  if (DRY) { console.log('[dryrun] shell', file, args.join(' ').slice(0, 120)); return Promise.resolve({ code: 0, out: '', err: '', timedOut: false }); }
  return new Promise((resolve) => {
    const out: Buffer[] = [], err: Buffer[] = []; let nOut = 0, nErr = 0, done = false, timedOut = false, grace: NodeJS.Timeout | undefined;
    const finish = (code: number, extra = '') => {
      if (done) return; done = true; clearTimeout(timer); clearTimeout(grace);
      p?.stdout?.destroy(); p?.stderr?.destroy();
      resolve({ code, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') + extra, timedOut });
    };
    let p: ReturnType<typeof spawn> | undefined, timer: NodeJS.Timeout | undefined;
    try {
      p = spawn(file, args, { cwd: os.homedir(), env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: verbatim, detached: process.platform !== 'win32' });   // grupo próprio: dá para matar os filhos junto
    } catch (e) { finish(127, (e as Error).message); return; }
    timer = setTimeout(() => { timedOut = true; if (p!.pid) kill(p!.pid); grace = setTimeout(() => finish(124), 1000); }, o.timeout); timer.unref?.();
    p.stdout!.on('data', (d: Buffer) => { if (nOut < o.maxBytes) { out.push(d.subarray(0, o.maxBytes - nOut)); nOut += d.length; } });
    p.stderr!.on('data', (d: Buffer) => { if (nErr < o.maxBytes) { err.push(d.subarray(0, o.maxBytes - nErr)); nErr += d.length; } });
    p.on('error', (e) => finish(127, e.message));
    p.on('close', (code) => finish(timedOut ? 124 : code ?? -1));
    // um programa deixado em segundo plano segura a saída aberta: quando o comando em si termina, espera só um instante
    p.on('exit', (code) => { if (!done) { clearTimeout(grace); grace = setTimeout(() => finish(timedOut ? 124 : code ?? -1), 300); } });
  });
}

/** macOS e Linux: mata o grupo inteiro. */
export const killGroup = (pid: number): void => { try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* já saiu */ } } };
