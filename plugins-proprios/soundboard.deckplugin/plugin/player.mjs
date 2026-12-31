// Tocador: um processo por som, sempre com o programa do próprio sistema, achado por caminho completo (o app aberto pelo Finder tem PATH mínimo).
// O arquivo vai como argumento (nunca por shell) e só se encerram os processos iniciados aqui.
//   macOS: afplay · Windows: PowerShell do Windows + System.Windows.Media.MediaPlayer (play.ps1) · Linux: pw-play, paplay ou aplay (o primeiro que funcionar)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PS1 = path.join(path.dirname(fileURLToPath(import.meta.url)), 'play.ps1');
const LINUX_DIRS = ['/usr/bin', '/usr/local/bin', '/bin'];
const RETRY_MS = 1500;   // falha mais rápida que isto: o programa não funciona neste computador, tenta o próximo
const LOOP_MS = 250;     // intervalo mínimo entre repetições: um arquivo vazio não vira um laço de processos

/** Comandos possíveis para tocar `file` com `volume` de 0 a 1, em ordem de preferência. `loops`: o próprio programa repete; `noVolume`: não aceita volume. */
export function commands({ file, volume, loop, platform = process.platform, env = process.env, exists = fs.existsSync }) {
  const v = Math.max(0, Math.min(1, volume));
  if (env.DECK_SOUNDBOARD_PLAYER) return [{ cmd: process.execPath, args: [env.DECK_SOUNDBOARD_PLAYER, file, v.toFixed(3), loop ? '1' : '0'] }];   // testes: tocador falso
  if (platform === 'darwin') return exists('/usr/bin/afplay') ? [{ cmd: '/usr/bin/afplay', args: ['-v', v.toFixed(3), file] }] : [];
  if (platform === 'win32') {
    const ps = path.win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return exists(ps) ? [{ cmd: ps, loops: true, args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', PS1, '-Sound', file, '-Volume', String(Math.round(v * 100)), ...(loop ? ['-Loop'] : [])] }] : [];
  }
  const dirs = [...LINUX_DIRS, ...String(env.PATH || '').split(':').filter((d) => d.startsWith('/'))];
  const find = (name) => dirs.map((d) => path.posix.join(d, name)).find((f) => exists(f));
  const num = { ...env, LC_NUMERIC: 'C' }; delete num.LC_ALL;   // pw-play lê o número conforme o idioma: em pt-BR "0.5" viraria outra coisa
  const pw = find('pw-play'), pa = find('paplay'), al = find('aplay');
  return [
    ...(pw ? [{ cmd: pw, args: [`--volume=${v.toFixed(3)}`, file], env: num }] : []),
    ...(pa ? [{ cmd: pa, args: [`--volume=${Math.round(v * 65536)}`, file] }] : []),
    ...(al && /\.(wav|au|voc)$/i.test(file) ? [{ cmd: al, args: ['-q', file], noVolume: true }] : []),   // aplay só lê estes formatos e não tem volume
  ];
}

export class Sounds {
  playing = new Map();   // chave (id do botão) -> sessão

  /** Toca; `volume` é uma função, lida a cada (re)início. `onEnd(erro | null)` só quando acaba sozinho (não ao parar). */
  play(key, { file, volume, loop }, onEnd) {
    this.stop(key);
    const s = { child: null, timer: null };
    this.playing.set(key, s);
    const mine = () => this.playing.get(key) === s;
    const finish = (error) => { if (!mine()) return; this.playing.delete(key); onEnd(error); };
    const run = (i) => {
      const list = commands({ file, volume: volume(), loop });
      const c = list[i];
      if (!c) return finish(new Error('nenhum programa de som para este arquivo'));
      const t0 = Date.now();
      let err = '', done = false;
      const next = (error) => {
        if (done || !mine()) return;
        done = true;
        if (error) return Date.now() - t0 < RETRY_MS && i + 1 < list.length ? run(i + 1) : finish(error);
        if (loop && !c.loops) { s.timer = setTimeout(run, Math.max(0, LOOP_MS - (Date.now() - t0)), i); return; }
        finish(null);
      };
      try {
        s.child = spawn(c.cmd, c.args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, ...(c.env ? { env: c.env } : {}) });
      } catch (e) { return next(e); }
      s.child.stderr.on('data', (d) => { err = (err + d).slice(-300); });
      s.child.on('error', next);
      s.child.on('close', (code, signal) => next(code === 0 ? null : new Error(`${path.basename(c.cmd)} saiu com ${code ?? signal}: ${err.trim()}`)));
    };
    run(0);
  }

  has(key) { return this.playing.has(key); }
  get size() { return this.playing.size; }
  /** Para o som desta chave; devolve se havia um. */
  stop(key) {
    const s = this.playing.get(key);
    if (!s) return false;
    this.playing.delete(key);
    clearTimeout(s.timer);
    s.child?.kill();
    return true;
  }
  stopAll() { for (const key of [...this.playing.keys()]) this.stop(key); }
}
