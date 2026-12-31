// Servidor do Stream Deck em TypeScript. Uso: npm start   (variáveis: DECK_PORT, DECK_DATA, DECK_NOMDNS=1, DECK_DRYRUN=1)
import './net-defaults.ts';
import fs from 'node:fs';
import { PORT, DATA, UPLOADS, CACHE, N4_MOCK, D200_MOCK, HID_ALLOWED, DEFAULT_NAMES } from './env.ts';
import { Workspaces } from './workspaces.ts';
import { createN4Manager } from './n4/manager.ts';
import { createD200Manager } from './d200/manager.ts';
import { Store } from './config.ts';
import { Profiles } from './profiles.ts';
import { NOPLUGINS, NOFOCUS } from './env.ts';
import { AutoSwitch } from './focus.ts';
import { PluginHost } from './plugins.ts';
import { createServer, advertise, lanIps } from './server.ts';
import { setLocked, setSleeping, isLocked } from './lock.ts';
import { defaultAccess } from './access.ts';

// Erros de rede passageiros (multicast/mDNS sem permissão, rede caiu) não derrubam o servidor; qualquer outro erro inesperado ainda encerra.
process.on('uncaughtException', (e: NodeJS.ErrnoException) => {
  if (['EHOSTUNREACH', 'ENETUNREACH', 'EADDRNOTAVAIL', 'ENETDOWN'].includes(String(e?.code))) { console.log(`[rede] erro ignorado: ${e.message}`); return; }
  console.error(e); process.exit(1);
});
fs.mkdirSync(UPLOADS, { recursive: true }); fs.mkdirSync(CACHE, { recursive: true });
try { fs.chmodSync(DATA, 0o700); } catch { /* sistema sem permissões POSIX */ }   // a configuração tem segredos: outras contas não leem a pasta
void defaultAccess().warm();   // confere já se dá para identificar as conexões locais (e avisa no log se não der)
const store = new Store();
const profiles = new Profiles(store);   // perfil por tamanho de tela de placa (profiles.json); volta ao perfil que estava ativo
const focus = NOFOCUS ? null : new AutoSwitch(store);
const workspaces = new Workspaces({ store, profiles, focus }, { makeFocus: (st) => { if (NOFOCUS) return null; const f = new AutoSwitch(st); f.start(); return f; } });
let host: PluginHost | null = NOPLUGINS ? null : new PluginHost(store, workspaces);
if (host && !(await host.start())) host = null;   // porta dos plugins ocupada: segue sem plugins
focus?.start();
// MiraBox N4: o manager procura o aparelho (ou usa o virtual, DECK_N4=mock) e cria o workspace dele quando aparece
const n4 = DEFAULT_NAMES ? null : createN4Manager({ workspaces, host, dir: workspaces.n4Dir, allowHid: HID_ALLOWED, mock: N4_MOCK });
// Ulanzi D200/D200H: o mesmo esquema (DECK_D200=mock para o aparelho virtual)
const d200 = DEFAULT_NAMES ? null : createD200Manager({ workspaces, host, dir: workspaces.d200Dir, allowHid: HID_ALLOWED, mock: D200_MOCK });
const server = createServer(store, host, focus, profiles, { workspaces, n4, d200 });
/** Limpa e fecha os aparelhos USB antes de sair (no máximo 800 ms). */
const closeUsb = () => Promise.race([Promise.all([n4?.stop(), d200?.stop()]), new Promise<void>((r) => setTimeout(r, 800))]).catch(() => {});
// O app avisa quando o computador dorme/acorda e quando a tela bloqueia/desbloqueia (N4 e D200 continuam alimentados pelo USB e ficariam acesos; o que cada um mostra: screensaver.ts)
const POWER = { suspend: ['sleep', true], resume: ['sleep', false], 'lock-screen': ['lock', true], 'unlock-screen': ['lock', false] } as const;
process.on('message', (m) => { const p = (m as { power?: unknown } | null)?.power; if (typeof p === 'string' && Object.hasOwn(POWER, p)) { const [why, on] = POWER[p as keyof typeof POWER], changed = why !== 'lock' || isLocked() !== on; if (why === 'lock') setLocked(on); else setSleeping(on); if (changed) host?.power(why === 'lock' ? (on ? 'lock' : 'unlock') : on ? 'suspend' : 'resume'); n4?.setSuspended(why, on); d200?.setSuspended(why, on); } });
// Rodando dentro do app (Electron): se o app morrer sem avisar, o servidor não fica órfão segurando a porta
const parent = Number(process.env.DECK_PARENT_PID || 0);
if (parent) setInterval(() => { try { process.kill(parent, 0); } catch { console.log('app encerrado: servidor saindo'); void closeUsb().finally(() => process.exit(0)); } }, 4000).unref();
let stopAdvert: (() => void) | null = null, leaving = false;
/** Encerramento limpo: solta os aparelhos USB (teclas dos plugins inclusive) e só então para os plugins. */
function shutdown(): void {
  if (leaving) return; leaving = true;
  stopAdvert?.(); for (const w of workspaces.all()) w.focus?.stop(); server.close();
  void closeUsb().finally(() => { host?.stop(); setTimeout(() => process.exit(0), 200); });
}
// No Windows o kill() do app encerra o processo na hora, sem SIGTERM: o app pede pelo canal IPC.
process.on('message', (m) => { if ((m as { quit?: unknown } | null)?.quit === true) shutdown(); });
server.listen(PORT, '0.0.0.0', () => {
  const stop = advertise(PORT), ips = lanIps();
  console.log(`Stream Deck (Node) rodando.\n  Configurar: http://localhost:${PORT}\n  Rede: ${ips.map((ip) => `${ip}:${PORT}`).join(', ')}  ${stop ? '(anunciado como _streamdeck._tcp)' : '(sem anúncio mDNS)'}\n  Dados: ${DATA}`);
  stopAdvert = stop;
  process.send?.({ listening: true });   // o app só manda a chave do dono depois de saber que a porta é nossa
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, shutdown);
});
