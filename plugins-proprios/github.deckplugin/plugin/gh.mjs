// Acha o GitHub CLI por caminho completo (o app aberto pelo Finder tem PATH mínimo) e pede o token da conta já logada (`gh auth token`).
// Sem shell. O token só fica na memória: nunca vai para log, arquivo ou mensagem de erro.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

/** Lugares onde o gh costuma estar, por sistema (o PATH vem primeiro). */
export function candidates(platform = process.platform, env = process.env, home = os.homedir()) {
  const win = platform === 'win32', p = win ? path.win32 : path.posix;
  const dirs = String((win ? env.Path ?? env.PATH : env.PATH) || '').split(p.delimiter).filter((d) => d && p.isAbsolute(d));
  if (win) {
    const local = env.LOCALAPPDATA || p.join(home, 'AppData', 'Local');
    for (const d of [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432]) if (d) dirs.push(p.join(d, 'GitHub CLI'));
    dirs.push(p.join(local, 'Programs', 'GitHub CLI'), p.join(local, 'Microsoft', 'WinGet', 'Links'), p.join(home, 'scoop', 'shims'), p.join(env.ProgramData || 'C:\\ProgramData', 'chocolatey', 'bin'));
  } else {
    dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/opt/local/bin', '/home/linuxbrew/.linuxbrew/bin', p.join(home, '.linuxbrew', 'bin'), p.join(home, '.local', 'bin'), '/snap/bin', '/run/current-system/sw/bin', p.join(home, '.nix-profile', 'bin'));
  }
  return [...new Set(dirs.map((d) => p.join(d, win ? 'gh.exe' : 'gh')))];
}

export function findGh({ platform = process.platform, env = process.env, home = os.homedir(), exists = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } } } = {}) {
  return candidates(platform, env, home).find(exists) ?? null;
}

/** Token da conta ativa do github.com no gh, ou null (sem gh, ou sem login). `DECK_GH` troca o executável (testes). */
export function ghToken(env = process.env) {
  const forced = env.DECK_GH;
  const exe = forced ? forced : findGh({ env });
  if (!exe || exe === 'none') return Promise.resolve(null);
  const script = /\.m?js$/.test(exe);
  const args = [...(script ? [exe] : []), 'auth', 'token', '--hostname', 'github.com'];
  // prazo longo de propósito: o gh pode estar renovando a credencial, e matá-lo no meio pode perder o login
  return new Promise((resolve) => execFile(script ? process.execPath : exe, args, { timeout: 60_000, windowsHide: true }, (err, stdout) => {
    const token = String(stdout || '').trim();
    resolve(!err && /^\S{8,}$/.test(token) ? token : null);
  }));
}
