// Cliente da API local com token (/api/v1), usado pela CLI (cli.ts) e pelo servidor MCP (mcp.ts). Sem dependências.
// Onde está o token: DECK_TOKEN, ou o arquivo api-token em DECK_DATA; sem eles, a pasta de dados do app instalado e, por fim, <repositório>/data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function tokenFiles(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform, home: string = os.homedir()): string[] {
  if (env.DECK_DATA) return [path.join(path.resolve(env.DECK_DATA), 'api-token')];
  const app = 'Stream Deck ESP';
  const base = platform === 'darwin' ? path.join(home, 'Library', 'Application Support') : platform === 'win32' ? env.APPDATA || path.join(home, 'AppData', 'Roaming') : env.XDG_CONFIG_HOME || path.join(home, '.config');
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
  return [path.join(base, app, 'dados', 'api-token'), path.join(repo, 'api-token')];
}

function token(): string {
  if (process.env.DECK_TOKEN) return process.env.DECK_TOKEN.trim();
  const files = tokenFiles();
  for (const f of files) { try { return fs.readFileSync(f, 'utf8').trim(); } catch { /* próximo */ } }
  throw new Error(`token file not found (${files.join(', ')}). Start the Stream Deck ESP app once, or set DECK_DATA / DECK_TOKEN.`);
}

export type ApiCall = (method: 'GET' | 'POST', route: string, body?: Record<string, unknown>) => Promise<any>;
export const call: ApiCall = async (method, route, body) => {
  const port = Number(process.env.DECK_PORT || 8765);
  let r: Response;
  try {
    r = await fetch(`http://127.0.0.1:${port}/api/v1/${route}`, { method, signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${token()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  } catch (e) {
    if ((e as Error).message.startsWith('token file')) throw e;
    throw new Error(`Stream Deck ESP is not answering on port ${port}`);
  }
  const data = await r.json().catch(() => null) as any;
  if (!r.ok) throw new Error(data?.error ?? `HTTP ${r.status}`);
  return data;
};
