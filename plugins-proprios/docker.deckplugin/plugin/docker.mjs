// Docker pela linha de comando: acha o executável por caminho completo, lista os contêineres e acompanha `docker events`.
// Nunca passa por shell: os argumentos vão em lista, e start/stop/unpause recebem só os IDs que o próprio `docker ps` devolveu.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';

/** Onde procurar o docker. O app aberto pelo Finder (ou pelo menu do sistema) tem PATH mínimo, por isso os locais conhecidos vêm antes do PATH. */
export function dockerCandidates(platform = process.platform, env = process.env, home = os.homedir()) {
  const p = platform === 'win32' ? path.win32 : path.posix, exe = platform === 'win32' ? 'docker.exe' : 'docker';
  const fixed = platform === 'win32'
    ? [p.join(env.ProgramFiles || 'C:\\Program Files', 'Docker', 'Docker', 'resources', 'bin', exe), p.join(env.ProgramData || 'C:\\ProgramData', 'DockerDesktop', 'version-bin', exe),
       p.join(home, '.rd', 'bin', exe), p.join(env.ProgramData || 'C:\\ProgramData', 'chocolatey', 'bin', exe)]
    : ['/usr/local/bin/docker', '/opt/homebrew/bin/docker', p.join(home, '.docker', 'bin', exe), p.join(home, '.orbstack', 'bin', exe), p.join(home, '.rd', 'bin', exe),
       ...(platform === 'darwin' ? ['/Applications/Docker.app/Contents/Resources/bin/docker', '/Applications/OrbStack.app/Contents/MacOS/xbin/docker'] : ['/usr/bin/docker', '/snap/bin/docker', p.join(home, 'bin', exe)])];
  const fromPath = String(env.PATH || env.Path || '').split(p.delimiter).filter((d) => p.isAbsolute(d)).map((d) => p.join(d, exe));
  return [...new Set([...fixed, ...fromPath])];
}
/** { cmd, pre } para executar o docker, ou null se não estiver instalado. DECK_DOCKER (usado nos testes) aponta um executável; .mjs roda com o Node. */
export function findDocker() {
  const forced = process.env.DECK_DOCKER;
  const file = (forced ? [forced] : dockerCandidates()).find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } });
  return !file ? null : file.endsWith('.mjs') ? { cmd: process.execPath, pre: [file] } : { cmd: file, pre: [] };
}

const FIELDS = ['{{.ID}}', '{{.Names}}', '{{.State}}', '{{.Status}}', '{{.Label "com.docker.compose.project"}}', '{{.Label "com.docker.compose.oneoff"}}'];
export function parsePs(text) {
  return String(text).split('\n').map((line) => line.replace(/\r$/, '').split('\t')).filter((f) => f.length === FIELDS.length && /^[0-9a-f]{6,}$/i.test(f[0]))
    .map(([id, names, state, status, project, oneoff]) => ({ id, name: names.split(',')[0], state: state.toLowerCase(), health: /\(unhealthy\)/.test(status) ? 'unhealthy' : /\(health: starting\)/.test(status) ? 'starting' : '',
      project: oneoff === 'True' ? '' : project }));
}

/** Estado de um grupo (um contêiner ou um projeto Compose): missing, unhealthy, restarting, paused, stopped, partial, starting ou running. */
export function summary(members) {
  const total = members.length, up = members.filter((c) => c.state === 'running' || c.state === 'restarting' || c.state === 'paused').length;
  const has = (fn) => members.some(fn);
  const state = !total ? 'missing' : has((c) => c.state === 'running' && c.health === 'unhealthy') ? 'unhealthy' : has((c) => c.state === 'restarting') ? 'restarting'
    : !up ? 'stopped' : members.every((c) => c.state === 'paused') ? 'paused' : up < total ? 'partial' : has((c) => c.health === 'starting') ? 'starting' : 'running';
  return { state, up, total };
}

const WATCHED = /^(create|start|stop|die|kill|destroy|rename|pause|unpause|restart|oom|update|health_status)\b/;   // o healthcheck gera exec_* sem parar: ignorados

export class Docker {
  /** onChange() é chamado quando o estado do Docker ou a lista muda. */
  constructor(onChange) {
    this.onChange = onChange; this.state = 'loading'; this.items = []; this.exe = null;   // loading | missing | off | denied | on
    this._timer = null; this._events = null; this._debounce = null; this._running = null; this._again = false; this._last = 0; this._spawned = 0; this._seen = '';
  }
  get watching() { return !!this._timer; }
  watch() {
    if (this._timer) return;
    this._timer = setInterval(() => this._tick(), 1000);
    void this.refresh();
  }
  close() {
    clearInterval(this._timer); clearTimeout(this._debounce); this._timer = null;
    const ev = this._events; this._events = null; ev?.kill();
  }
  _tick() {
    const age = Date.now() - this._last;
    if (age >= (this.state === 'on' ? 30_000 : 4000)) void this.refresh();   // ligado: os eventos avisam; isto é só uma rede de segurança
    else if (this.state === 'on') this._listen();
  }
  _exec(args, timeout = 10_000) {
    return new Promise((resolve) => execFile(this.exe.cmd, [...this.exe.pre, ...args], { timeout, windowsHide: true, maxBuffer: 8 << 20 },
      (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout), error: String(stderr || err?.message || '') })));
  }
  /** Relê a lista. Chamadas durante uma leitura em andamento esperam uma leitura nova. */
  refresh() {
    if (this._running) { this._again = true; return this._running; }
    this._running = (async () => { do { this._again = false; await this._read(); } while (this._again); })().finally(() => { this._running = null; });
    return this._running;
  }
  async _read() {
    this.exe = findDocker();
    let state = 'missing', items = [];
    if (this.exe) {
      const r = await this._exec(['ps', '--all', '--no-trunc', '--format', FIELDS.join('\t')]);
      if (r.ok) { state = 'on'; items = parsePs(r.stdout).sort((a, b) => a.name.localeCompare(b.name)); }
      else state = /permission denied/i.test(r.error) ? 'denied' : 'off';
    }
    this._last = Date.now();
    const seen = JSON.stringify([state, items]);
    this.state = state; this.items = items;
    if (state === 'on' && this._timer) this._listen();
    if (seen !== this._seen) { this._seen = seen; this.onChange(); }
  }
  _listen() {
    if (this._events || !this._timer || Date.now() - this._spawned < 3000) return;
    this._spawned = Date.now();
    let child;
    try { child = spawn(this.exe.cmd, [...this.exe.pre, 'events', '--filter', 'type=container', '--format', '{{.Action}}'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }); }
    catch { return; }
    this._events = child;
    let rest = '';
    child.stdout.on('data', (d) => {
      const lines = (rest + d).split('\n'); rest = lines.pop();
      if (!lines.some((l) => WATCHED.test(l))) return;
      clearTimeout(this._debounce); this._debounce = setTimeout(() => void this.refresh(), 150);
    });
    const ended = () => { if (this._events !== child) return; this._events = null; if (this._timer) void this.refresh(); };   // o serviço do Docker caiu: relê já
    child.on('error', ended); child.on('close', ended);
  }
  containers(target) { const c = this.items.filter((x) => (target.kind === 'project' ? x.project === target.name : x.name === target.name)); return target.name ? c : []; }
  projects() { return [...new Set(this.items.map((c) => c.project).filter(Boolean))].sort((a, b) => a.localeCompare(b)); }
  /** start | stop | unpause nos IDs dados. Nada mais é permitido. */
  async act(verb, ids) {
    if (!['start', 'stop', 'unpause'].includes(verb) || !ids.length || !ids.every((id) => /^[0-9a-f]{6,64}$/i.test(id))) return { ok: false, error: 'pedido inválido' };
    return this._exec([verb, ...ids], 120_000);
  }
}
