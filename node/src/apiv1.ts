// API local com token (/api/v1/...), para a CLI (cli.ts) e o servidor MCP (mcp.ts).
// Só do próprio computador, só com o token de DATA/api-token (arquivo 0600) e sem Origin (não é para navegador).
// Não edita botões, não liga a permissão de comandos, não instala plugins, não devolve segredos e não toca em botões que executam comandos.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import { DATA } from './env.ts';
import { needsPermission } from './openpath.ts';
import { faceOf } from './cycle.ts';
import { itemsOf } from './items.ts';
import { press } from './press.ts';
import { boardBlocked } from './lock.ts';
import type { Button } from './config.ts';
import type { Workspace, Workspaces } from './workspaces.ts';

export const API_TOKEN_FILE = path.join(DATA, 'api-token');

/** Lê (ou cria) o token. O arquivo fica legível só pelo usuário. */
export function apiToken(file = API_TOKEN_FILE): string {
  try { const t = fs.readFileSync(file, 'utf8').trim(); if (t.length >= 20) { try { fs.chmodSync(file, 0o600); } catch { /* sistema sem permissões POSIX */ } return t; } } catch { /* cria abaixo */ }
  const t = crypto.randomBytes(24).toString('base64url');
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, t, { mode: 0o600 }); fs.chmodSync(file, 0o600);
  return t;
}

export type ApiDeps = {
  workspaces: Workspaces;
  board: () => { connected: boolean };
  display: () => Record<string, unknown>;
  displayOp: (op: string, value: number) => boolean;
  touched: () => void;
};

/** Há, em qualquer nível da ação, um comando (ou um programa/script que pede a permissão de comandos)? */
export const runsCommand = (a: unknown): boolean => {
  if (!a || typeof a !== 'object') return false;
  const x = a as Record<string, unknown>;
  if (x.type === 'command' || x.mode === 'command' || (x.type === 'open' && needsPermission(String(x.path ?? '')))) return true;
  return Object.values(x).some(runsCommand);
};

const summary = (b: Button, slot: number) => ({ slot, label: faceOf(b)?.title || b.label, type: b.action?.type ?? null, ...(b.alt ? { hold: b.alt.type } : {}), ...(b.car ? { carousel: itemsOf(b).length } : {}) });
const pagesOf = (ws: Workspace) => ws.store.cfg.pages.map((p) => ({ id: p.id, name: p.name, ...(p.parent !== undefined ? { parent: p.parent } : {}),
  buttons: p.buttons.flatMap((b, slot) => (b.action || b.label ? [summary(b, slot)] : [])) }));

function findPage(ws: Workspace, v: unknown) {
  if (v === undefined || v === null || v === '') return ws.store.getPage(ws.store.cfg.current);
  if (Number.isInteger(v)) return ws.store.getPage(v as number);
  const name = String(v).trim().toLowerCase();
  return ws.store.cfg.pages.find((p) => p.name.trim().toLowerCase() === name) ?? (/^\d+$/.test(name) ? ws.store.getPage(Number(name)) : undefined);
}

const reply = (res: http.ServerResponse, code: number, obj: unknown): void => {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' }); res.end(body);
};
async function body(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = []; let n = 0;
  for await (const c of req) { n += (c as Buffer).length; if (n > 4096) throw new Error('grande demais'); parts.push(c as Buffer); }
  const d = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('não é um objeto');
  return d;
}

export function createApiV1(deps: ApiDeps): (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => Promise<void> {
  const token = apiToken();
  const same = (a: string): boolean => { const x = Buffer.from(a), y = Buffer.from(token); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  return async (req, res, url) => {
    const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, ''), h = req.headers.host || '', host = h.startsWith('[') ? h.slice(0, h.indexOf(']') + 1) : h.split(':')[0]!;
    if (!['127.0.0.1', '::1'].includes(ip) || !['localhost', '127.0.0.1', '[::1]'].includes(host) || req.headers.origin) return reply(res, 403, { error: 'localhost only, not for browsers' });
    if (!same(/^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1] ?? '')) return reply(res, 401, { error: 'missing or invalid token' });
    const route = `${req.method} ${url.pathname.slice('/api/v1/'.length)}`, ws = (id: unknown): Workspace | null => (id === undefined || id === null || id === '' ? deps.workspaces.get('esp') : deps.workspaces.has(String(id)) ? deps.workspaces.get(String(id)) : null);
    if (route === 'GET status') return reply(res, 200, { api: 1, board: deps.board(), display: deps.display(),
      devices: deps.workspaces.all().map((w) => ({ id: w.id, page: { id: w.store.cfg.current, name: w.store.getPage(w.store.cfg.current)?.name }, pages: w.store.cfg.pages.length })) });
    if (route === 'GET pages') { const w = ws(url.searchParams.get('device')); return w ? reply(res, 200, { device: w.id, current: w.store.cfg.current, pages: pagesOf(w) }) : reply(res, 404, { error: 'unknown device' }); }
    if (!['POST page', 'POST press', 'POST display'].includes(route)) return reply(res, 404, { error: 'unknown route' });
    if (!/^application\/json/i.test(String(req.headers['content-type'] ?? ''))) return reply(res, 400, { error: 'content-type must be application/json' });
    let d: Record<string, unknown>; try { d = await body(req); } catch { return reply(res, 400, { error: 'invalid JSON body' }); }
    const w = ws(d.device); if (!w) return reply(res, 404, { error: 'unknown device' });
    if (route === 'POST display') {
      const op = String(d.op ?? ''), value = Number(d.value);
      if (!['on', 'off', 'toggle', 'up', 'down', 'set'].includes(op)) return reply(res, 400, { error: 'op must be on, off, toggle, up, down or set' });
      if (w.id !== 'esp') {   // N4 e D200: só o brilho (o apagar deles é por inatividade)
        if (op !== 'set' || !w.display?.set({ brightness: value })) return reply(res, 400, { error: 'this device only accepts op "set" with value 0-100' });
        return reply(res, 200, { ok: true, ...w.display.get() });
      }
      return deps.displayOp(op, value) ? reply(res, 200, { ok: true, ...deps.display() }) : reply(res, 400, { error: 'invalid value' });
    }
    const page = findPage(w, d.page); if (!page) return reply(res, 404, { error: 'unknown page' });
    if (route === 'POST page') {
      if (page.dock) return reply(res, 400, { error: 'the fixed bar is not a page' });
      w.store.switchTo(page.id); return reply(res, 200, { ok: true, page: { id: page.id, name: page.name } });
    }
    const slot = d.slot, hold = d.hold === true;
    if (typeof slot !== 'number' || !Number.isInteger(slot) || !w.store.validSlot(slot)) return reply(res, 400, { error: 'invalid slot' });
    const b = w.store.getButton(page.id, slot);
    if (!b || !(b.action || b.alt)) return reply(res, 404, { error: 'empty button' });
    if ([...itemsOf(b).map((x) => x.action), b.action, b.alt].some(runsCommand)) return reply(res, 403, { error: 'buttons that run commands cannot be pressed through the API' });
    if (boardBlocked()) return reply(res, 423, { error: 'computer is locked' });
    deps.touched();
    const r = await press(w.store, page.id, slot, { hold });
    return reply(res, 200, { ok: r.ok, message: r.msg });
  };
}
