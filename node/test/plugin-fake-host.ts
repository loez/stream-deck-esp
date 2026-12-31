// Apoio aos testes dos plugins do repositório: um host FALSO (protocolo v2) numa porta livre, rodando o serviço real do plugin numa cópia temporária da pasta.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { WebSocketServer, type WebSocket } from 'ws';
import { ROOT } from '../src/env.ts';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let checks = 0; const fails: string[] = [];
export const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${detail}`); } };
export const finish = () => { console.log(`\n${checks - fails.length}/${checks} verificações passaram`); process.exit(fails.length ? 1 : 0); };
export const until = async <T>(fn: () => T | undefined | false, ms = 5000): Promise<T | undefined> => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(20); } return undefined; };
export const pluginDir = (name: string) => path.join(ROOT, '..', 'plugins-proprios', name);
/** O ícone (SVG em data URI) de uma mensagem button.set, como texto. */
export const svgOf = (m: any): string => Buffer.from(String(m?.image?.data ?? '').split(',')[1] ?? '', 'base64').toString('utf8');

export async function fakeHost(name: string, o: { env?: Record<string, string>; global?: Record<string, any>; files?: Record<string, unknown> } = {}) {
  const src = pluginDir(name), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-plugin-test-'));
  fs.cpSync(src, dir, { recursive: true });
  for (const [f, v] of Object.entries(o.files ?? {})) fs.writeFileSync(path.join(dir, f), JSON.stringify(v));
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise((r) => wss.once('listening', r));
  const port = (wss.address() as { port: number }).port;
  const got: any[] = [], buttons = new Map<string, any>();
  let sock!: WebSocket;
  const host = { global: o.global ?? {} as Record<string, any>, got, buttons, output: '', dir, manifest, send: (m: object) => sock.send(JSON.stringify(m)),
    add(short: string, id: string, settings: Record<string, any> = {}, key = '0_0') { const b = { id, action: `${manifest.id}.${short}`, key }; buttons.set(id, { ...b, settings }); host.send({ type: 'button.add', ...b, settings }); },
    press(id: string) { const b = buttons.get(id); host.send({ type: 'button.press', ...b }); },
    rotate(id: string, ticks: number) { host.send({ type: 'button.rotate', ...buttons.get(id), ticks, pressed: false }); },
    ui(id: string, payload: object) { host.send({ type: 'message', ...buttons.get(id), payload }); },
    clear() { got.length = 0; },
    face: (id: string) => svgOf(got.filter((m) => m.type === 'button.set' && m.id === id).at(-1)),
    /** Arquivo de imagem (relativo ao plugin) e texto do botão: "resources/x.png|texto". Arquivo que não existe vira "AUSENTE". */
    shown: (id: string) => { const m = got.filter((x) => x.type === 'button.set' && x.id === id).at(-1), f = m?.image?.file; return `${f ? (fs.existsSync(path.join(dir, f)) || fs.existsSync(path.join(src, f)) ? f : 'AUSENTE') : ''}|${m?.text ?? ''}`; },
    stop() { child.kill(); wss.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); },
  };
  wss.on('connection', (ws) => { sock = ws; ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString()); got.push(m);
    if (m.type === 'global.get') host.send({ type: 'global.settings', settings: host.global });
    if (m.type === 'global.set') { host.global = m.settings; host.send({ type: 'global.settings', settings: m.settings }); }
    if (m.type === 'button.settings.save') { const b = buttons.get(m.id); if (b) { b.settings = m.settings; host.send({ type: 'button.settings', ...b }); } }
  }); });
  const child = spawn(process.execPath, [manifest.main, '127.0.0.1', String(port), 'pt-BR'], { cwd: dir, env: { ...process.env, ...o.env }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout!.on('data', (d) => { host.output += d; }); child.stderr!.on('data', (d) => { host.output += d; });
  await until(() => got.find((m) => m.type === 'hello'));
  return host;
}

/** Regras que valem para qualquer plugin do repositório. */
export function checkPackage(name: string): void {
  const dir = pluginDir(name), m = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
  check(fs.readFileSync(path.join(dir, 'plugin', 'deck-plugin.mjs'), 'utf8') === fs.readFileSync(path.join(ROOT, '..', 'sdk', 'deck-plugin.mjs'), 'utf8'), 'a cópia do SDK é igual a sdk/deck-plugin.mjs');
  check(fs.existsSync(path.join(dir, m.main)) && m.actions.every((a: any) => fs.existsSync(path.join(dir, a.ui)) && fs.existsSync(path.join(dir, a.icon))), 'manifesto aponta para arquivos que existem');
  check(m.actions.every((a: any) => m.locales.en[a.name] && m.locales.en[a.tooltip]) && !!m.locales.en[m.name] && !!m.locales.en[m.description], 'nomes e dicas têm tradução para o inglês');
  check(['README.md', 'README.en.md', 'LICENSE'].every((f) => fs.existsSync(path.join(dir, f))), 'tem README (pt e en) e LICENSE');
  const files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(dir, f)).isFile());
  check(!files.some((f) => /node_modules|\.pem$|config\.json$|devices\.json$|buttons\.json$/.test(f)), 'não leva node_modules, certificados nem arquivos de dados');
}
