// Servidor MCP (stdio, JSON-RPC 2.0, uma mensagem por linha) sobre a API local com token: node src/mcp.ts
// Ferramentas: consultar, trocar de página, tocar um botão e brilho. Não edita botões nem executa botões de comando (a API recusa).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import { call } from './api-client.ts';
import type { ApiCall } from './api-client.ts';

const device = { type: 'string', enum: ['esp', 'n4', 'd200'], description: 'Device (default: esp)' };
const page = { type: ['integer', 'string'], description: 'Page id or name (default: current page)' };
const tool = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []) => ({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false } });
export const TOOLS = [
  tool('deck_status', 'Devices, current page of each one and board screen state.'),
  tool('deck_pages', 'Pages and buttons (slot, label, action type) of a device.', { device }),
  tool('deck_switch_page', 'Show a page on the device.', { device, page }, ['page']),
  tool('deck_press', 'Press a configured button, as if touched. Buttons that run commands are refused.', { device, page, slot: { type: 'integer', minimum: 0 }, hold: { type: 'boolean' } }, ['slot']),
  tool('deck_display', 'Turn the board screen on/off or change its brightness.', { device, op: { type: 'string', enum: ['on', 'off', 'toggle', 'up', 'down', 'set'] }, value: { type: 'integer', minimum: 0, maximum: 100 } }, ['op']),
];

function callTool(name: string, a: Record<string, unknown>, api: ApiCall): Promise<unknown> {
  if (name === 'deck_status') return api('GET', 'status');
  if (name === 'deck_pages') return api('GET', `pages${a.device ? `?device=${encodeURIComponent(String(a.device))}` : ''}`);
  if (name === 'deck_switch_page') return api('POST', 'page', { device: a.device, page: a.page });
  if (name === 'deck_press') return api('POST', 'press', { device: a.device, page: a.page, slot: a.slot, hold: a.hold });
  return api('POST', 'display', { device: a.device, op: a.op, value: a.value });
}

/** Uma mensagem JSON-RPC -> resposta (null = notificação, não se responde). */
export async function handle(msg: any, api: ApiCall = call): Promise<Record<string, unknown> | null> {
  if (!msg || typeof msg !== 'object' || msg.id === undefined || msg.id === null) return null;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id, result }), fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: msg.id, error: { code, message } });
  if (msg.method === 'initialize') return ok({ protocolVersion: typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'stream-deck-esp', version: '1' } });
  if (msg.method === 'ping') return ok({});
  if (msg.method === 'tools/list') return ok({ tools: TOOLS });
  if (msg.method === 'tools/call') {
    const name = String(msg.params?.name ?? '');
    if (!TOOLS.some((t) => t.name === name)) return fail(-32602, 'unknown tool');
    try { return ok({ content: [{ type: 'text', text: JSON.stringify(await callTool(name, msg.params?.arguments ?? {}, api)) }] }); }
    catch (e) { return ok({ content: [{ type: 'text', text: (e as Error).message }], isError: true }); }
  }
  return fail(-32601, 'method not found');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {   // chamado direto (e não importado por um teste)
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim()) return;
    let msg: unknown; try { msg = JSON.parse(line); } catch { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }) + '\n'); return; }
    void handle(msg).then((r) => { if (r) process.stdout.write(JSON.stringify(r) + '\n'); });
  });
}
