// Pasta privada do painel (~/.stream-deck-claude-painel): a cópia do retransmissor e um arquivo de estado por sessão.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIR_NAME = '.stream-deck-claude-painel';
export const baseDir = () => path.join(os.homedir(), DIR_NAME);
export const hookScript = () => path.join(baseDir(), 'hook.mjs');
const sessionsDir = () => path.join(baseDir(), 'sessions');
const STATES = new Set(['working', 'waiting', 'done', 'idle', 'error', 'ended']);

function privateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = fs.lstatSync(dir);
  if (!st.isDirectory() || (process.getuid && st.uid !== process.getuid())) throw new Error(`pasta não confiável: ${dir}`);
  if (process.platform !== 'win32' && (st.mode & 0o077)) fs.chmodSync(dir, 0o700);
}

/** Cria as pastas e põe (ou atualiza) a cópia do retransmissor. */
export function prepare() {
  privateDir(baseDir());
  privateDir(sessionsDir());
  const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'hook.mjs'), 'utf8');
  let cur = '';
  try { cur = fs.readFileSync(hookScript(), 'utf8'); } catch {}
  if (cur !== src) { const tmp = `${hookScript()}.${process.pid}.tmp`; fs.writeFileSync(tmp, src, { mode: 0o600 }); fs.renameSync(tmp, hookScript()); }
}

const drop = (f) => { try { fs.rmSync(f, { force: true }); } catch {} };

/** Sessões vivas, na ordem em que começaram. Apaga as encerradas e as paradas há mais de `hours` horas. */
export function readSessions(hours = 12, now = Date.now()) {
  let names = [];
  try { names = fs.readdirSync(sessionsDir()); } catch { return []; }
  const out = [];
  for (const n of names) {
    const file = path.join(sessionsDir(), n);
    if (n.endsWith('.tmp')) { try { if (now - fs.statSync(file).mtimeMs > 60_000) drop(file); } catch {} continue; }
    if (!/^[0-9a-f]{32}\.json$/.test(n)) continue;
    let s;
    try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    if (!s || !STATES.has(s.state) || !Number.isFinite(s.at)) continue;
    if (s.state === 'ended') { if (now - s.at > 60_000) drop(file); continue; }
    if (now - s.at > hours * 3600_000) { drop(file); continue; }
    out.push({ id: n.slice(0, -5), project: String(s.project || '').slice(0, 40), state: s.state, reason: String(s.reason || ''), tool: String(s.tool || '').slice(0, 40), since: Number(s.since) || s.at, started: Number(s.started) || s.at, at: s.at });
  }
  return out.sort((a, b) => a.started - b.started || a.id.localeCompare(b.id));
}

export const forget = (id) => { if (/^[0-9a-f]{32}$/.test(id)) drop(path.join(sessionsDir(), `${id}.json`)); };
export const forgetAll = () => readSessions(Infinity).forEach((s) => forget(s.id));
