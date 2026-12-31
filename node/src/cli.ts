// Linha de comando: node src/cli.ts <comando>  (usa a API local com token; o app precisa estar aberto).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { call } from './api-client.ts';
import type { ApiCall } from './api-client.ts';

export const HELP = `Usage: node src/cli.ts <command> [options]
  status                     devices, current pages, screen
  pages                      pages and buttons
  page <id|name>             show a page on the device
  press <slot> [--page <id|name>] [--hold]
  display <on|off|toggle|up|down>
  display set <0-100>
Options: --device esp|n4|d200 (default esp)`;

export async function run(argv: string[], api: ApiCall = call): Promise<unknown> {
  const args: string[] = [], opt: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--hold') opt.hold = true;
    else if (a === '--device' || a === '--page') { const v = argv[++i]; if (v === undefined) throw new Error(HELP); opt[a.slice(2)] = v; }
    else args.push(a);
  }
  const [cmd, x, y] = args, dev = opt.device ? { device: String(opt.device) } : {};
  const num = (v: string | undefined): number => { if (v === undefined || !/^\d+$/.test(v)) throw new Error(HELP); return Number(v); };
  const pageRef = (v: string): number | string => (/^\d+$/.test(v) ? Number(v) : v);
  if (cmd === 'status') return api('GET', 'status');
  if (cmd === 'pages') return api('GET', `pages${opt.device ? `?device=${encodeURIComponent(String(opt.device))}` : ''}`);
  if (cmd === 'page' && x) return api('POST', 'page', { ...dev, page: pageRef(args.slice(1).join(' ')) });
  if (cmd === 'press') return api('POST', 'press', { ...dev, slot: num(x), ...(typeof opt.page === 'string' ? { page: pageRef(opt.page) } : {}), ...(opt.hold ? { hold: true } : {}) });
  if (cmd === 'display' && x) return api('POST', 'display', { ...dev, op: x, ...(x === 'set' ? { value: num(y) } : {}) });
  throw new Error(HELP);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {   // chamado direto (e não importado por um teste)
  run(process.argv.slice(2)).then((r) => console.log(JSON.stringify(r, null, 2)), (e) => { console.error((e as Error).message); process.exitCode = 1; });
}
