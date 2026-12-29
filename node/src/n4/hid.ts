// Backend node-hid (carregado com import() dinâmico). Só enxerga e abre a interface proprietária do N4, e nunca enquanto o app oficial (Stream Dock) estiver rodando:
// os dois escrevendo juntos misturam os blocos de imagem (pode travar o painel) e as ações disparam em dobro.
import { execFile } from 'node:child_process';
import { HID_ALLOWED, OS } from '../env.ts';
import { PRODUCT_IDS, USAGE, USAGE_PAGE, VENDOR_ID } from './protocol.ts';
import type { HidBackend, HidInfo, HidTransport } from './types.ts';

/** Erro de open() quando o app oficial está aberto (o manager mostra 'busy'). Também chega no onClose se ele for aberto depois. */
export class BusyError extends Error {
  code = 'EBUSY';
  constructor() { super('o app Stream Dock está aberto'); this.name = 'BusyError'; }
}

type Exec = (cmd: string, args: string[]) => Promise<{ ok: boolean; out: string }>;
const exec: Exec = (cmd, args) => new Promise((res) => execFile(cmd, args, { timeout: 3000 }, (e, out) => res({ ok: !e, out: String(out) })));

/** O app oficial está rodando? (Só consulta a lista de processos.) */
export async function officialAppRunning(os: string = OS, run: Exec = exec): Promise<boolean> {
  if (os === 'win32') return /"Stream ?Dock[^"]*\.exe"/i.test((await run('tasklist', ['/FO', 'CSV', '/NH'])).out);
  if (os === 'darwin') return (await run('pgrep', ['-f', '/Stream ?Dock[^/]*\\.app/Contents/'])).ok;
  return (await run('pgrep', ['-x', 'StreamDock'])).ok;
}

/** Só a interface proprietária do N4 (nunca a de teclado). */
export function findN4(list: HidInfo[]): HidInfo[] {
  return list.filter((d) => d.vendorId === VENDOR_ID && (PRODUCT_IDS as readonly number[]).includes(d.productId) && d.usagePage === USAGE_PAGE && d.usage === USAGE);
}

type RawDevice = {
  on(ev: 'data', fn: (b: Buffer) => void): unknown;
  on(ev: 'error', fn: (e: Error) => void): unknown;
  write(data: Buffer): Promise<number>;
  close(): Promise<void>;
};
export type HidModule = {
  devicesAsync(vid: number, pid: number): Promise<{ path?: string; vendorId: number; productId: number; usagePage?: number; usage?: number; interface?: number; serialNumber?: string; product?: string }[]>;
  HIDAsync: { open(path: string, options?: { nonExclusive?: boolean }): Promise<RawDevice> };
};
export type HidDeps = { hid?: HidModule; appRunning?: () => Promise<boolean>; watchMs?: number };

function transport(dev: RawDevice, appRunning: () => Promise<boolean>, watchMs: number): HidTransport {
  let closed = false, error: Error | undefined, closing: Promise<void> | null = null;
  const reports: ((r: Buffer) => void)[] = [], closes: ((err?: Error) => void)[] = [];
  const close = (err?: Error): Promise<void> => {
    if (closing) return closing;
    closed = true; error = err; clearInterval(watch);
    closing = dev.close().catch(() => {});
    for (const f of closes) f(err);
    return closing;
  };
  // Se o app oficial for aberto depois, solta o aparelho sem escrever mais nada.
  const watch = setInterval(() => { void appRunning().then((yes) => { if (yes && !closed) void close(new BusyError()); }, () => {}); }, watchMs);
  watch.unref?.();
  dev.on('data', (b) => { if (!closed) for (const f of reports) f(b); });
  dev.on('error', (e) => { void close(e); });
  return {
    async write(report) {
      if (closed) throw new Error('aparelho fechado');
      await dev.write(report);
    },
    onReport: (fn) => { reports.push(fn); },
    onClose: (fn) => { if (closed) queueMicrotask(() => fn(error)); else closes.push(fn); },
    close: () => close(),
  };
}

/** null = node-hid ausente ou bloqueado (o manager fica em 'unavailable'). `deps` é para testes. */
export async function loadHidBackend(deps: HidDeps = {}): Promise<HidBackend | null> {
  let hid = deps.hid;
  if (!hid) {
    if (!HID_ALLOWED) return null;   // instâncias de teste nunca tocam no USB
    try {
      const mod = (await import('node-hid')) as unknown as { default?: HidModule & { getHidapiVersion(): string } };
      const lib = (mod.default ?? mod) as HidModule & { getHidapiVersion(): string };
      lib.getHidapiVersion();   // carrega o binário nativo agora, para falhar aqui
      hid = lib;
    } catch (e) { console.error('[n4] node-hid indisponível:', (e as Error).message); return null; }
  }
  const lib = hid, appRunning = deps.appRunning ?? (() => officialAppRunning());
  const list = async (): Promise<HidInfo[]> => (await lib.devicesAsync(VENDOR_ID, 0)).filter((d) => d.path)
    .map((d) => ({ path: d.path!, vendorId: d.vendorId, productId: d.productId, usagePage: d.usagePage, usage: d.usage, interface: d.interface, serial: d.serialNumber, product: d.product }));
  return {
    list,
    async open(path) {
      if (await appRunning()) throw new BusyError();
      if (!findN4(await list()).some((d) => d.path === path)) throw new Error('não é a interface de controle do N4');
      const dev = await lib.HIDAsync.open(path, { nonExclusive: false });   // exclusivo (padrão do macOS)
      return transport(dev, appRunning, deps.watchMs ?? 5000);
    },
  };
}
