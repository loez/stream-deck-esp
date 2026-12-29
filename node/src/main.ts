// Servidor do Stream Deck em TypeScript. Uso: npm start   (variáveis: DECK_PORT, DECK_DATA, DECK_NOMDNS=1, DECK_DRYRUN=1)
import fs from 'node:fs';
import { PORT, DATA, UPLOADS, CACHE, N4_MOCK, HID_ALLOWED, DEFAULT_NAMES } from './env.ts';
import { Workspaces } from './workspaces.ts';
import { createN4Manager } from './n4/manager.ts';
import { Store } from './config.ts';
import { Profiles } from './profiles.ts';
import { NOPLUGINS, NOFOCUS } from './env.ts';
import { AutoSwitch } from './focus.ts';
import { PluginHost } from './plugins.ts';
import { createServer, advertise, lanIps } from './server.ts';

// Erros de rede passageiros (multicast/mDNS sem permissão, rede caiu) não derrubam o servidor; qualquer outro erro inesperado ainda encerra.
process.on('uncaughtException', (e: NodeJS.ErrnoException) => {
  if (['EHOSTUNREACH', 'ENETUNREACH', 'EADDRNOTAVAIL', 'ENETDOWN'].includes(String(e?.code))) { console.log(`[rede] erro ignorado: ${e.message}`); return; }
  console.error(e); process.exit(1);
});
fs.mkdirSync(UPLOADS, { recursive: true }); fs.mkdirSync(CACHE, { recursive: true });
const store = new Store();
const profiles = new Profiles(store);   // perfil por tamanho de tela de placa (profiles.json); volta ao perfil que estava ativo
const focus = NOFOCUS ? null : new AutoSwitch(store);
const workspaces = new Workspaces({ store, profiles, focus }, { makeFocus: (st) => { if (NOFOCUS) return null; const f = new AutoSwitch(st); f.start(); return f; } });
let host: PluginHost | null = NOPLUGINS ? null : new PluginHost(store, workspaces);
if (host && !(await host.start())) host = null;   // porta dos plugins ocupada: segue sem plugins
focus?.start();
// MiraBox N4: o manager procura o aparelho (ou usa o virtual, DECK_N4=mock) e cria o workspace dele quando aparece
const n4 = DEFAULT_NAMES ? null : createN4Manager({ workspaces, host, dir: workspaces.n4Dir, allowHid: HID_ALLOWED, mock: N4_MOCK });
const server = createServer(store, host, focus, profiles, { workspaces, n4 });
/** Limpa e fecha o N4 antes de sair (no máximo 800 ms). */
const closeN4 = () => Promise.race([n4?.stop() ?? Promise.resolve(), new Promise<void>((r) => setTimeout(r, 800))]).catch(() => {});
// O app avisa quando o computador dorme/acorda e quando a tela bloqueia/desbloqueia (o N4 continua alimentado pelo USB e ficaria aceso)
const POWER = { suspend: ['sleep', true], resume: ['sleep', false], 'lock-screen': ['lock', true], 'unlock-screen': ['lock', false] } as const;
process.on('message', (m) => { const p = (m as { power?: unknown } | null)?.power; if (typeof p === 'string' && Object.hasOwn(POWER, p)) { const [why, on] = POWER[p as keyof typeof POWER]; n4?.setSuspended(why, on); } });
// Rodando dentro do app (Electron): se o app morrer sem avisar, o servidor não fica órfão segurando a porta
const parent = Number(process.env.DECK_PARENT_PID || 0);
if (parent) setInterval(() => { try { process.kill(parent, 0); } catch { console.log('app encerrado: servidor saindo'); void closeN4().finally(() => process.exit(0)); } }, 4000).unref();
server.listen(PORT, '0.0.0.0', () => {
  const stop = advertise(PORT), ips = lanIps();
  console.log(`Stream Deck (Node) rodando.\n  Configurar: http://localhost:${PORT}\n  Rede: ${ips.map((ip) => `${ip}:${PORT}`).join(', ')}  ${stop ? '(anunciado como _streamdeck._tcp)' : '(sem anúncio mDNS)'}\n  Dados: ${DATA}`);
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { stop?.(); for (const w of workspaces.all()) w.focus?.stop(); server.close(); void closeN4().finally(() => { host?.stop(); setTimeout(() => process.exit(0), 200); }); });   // o N4 solta as teclas dos plugins antes de o host parar
});
