// Ciclo de vida do D200/D200H: achar, abrir, religar (cabo puxado, computador que dormiu). Com o Ulanzi Studio aberto, hid.ts recusa abrir (ou solta o aparelho) e o estado fica 'busy'.
import fs from 'node:fs';
import path from 'node:path';
import { Runtime } from './runtime.ts';
import { VirtualD200 } from './mock.ts';
import { openD200 } from './driver.ts';
import { getSaver } from '../screensaver.ts';
import { loadHidBackend, findD200, BusyError } from './hid.ts';
import { tr } from '../i18n.ts';
import type { Workspaces } from '../workspaces.ts';
import type { PluginApi } from '../n4/types.ts';
import type { D200Device, D200Event, D200State, D200Status, HidBackend } from './types.ts';

export interface D200Manager {
  status(): D200Status;
  setEnabled(on: boolean): void;
  stop(): Promise<void>;
  /** O computador dorme/acorda ('sleep') ou a tela bloqueia/desbloqueia ('lock'). Apagado enquanto houver um dos dois. */
  setSuspended(why: 'sleep' | 'lock', on: boolean): void;
  /** Só com o aparelho virtual (DECK_D200=mock): injeta um evento. false = não é virtual. */
  inject(e: D200Event): boolean;
}
export type ManagerOpts = {
  workspaces: Workspaces; host: PluginApi | null;
  dir: string;            // DATA/d200 (o manager guarda a preferência e o modelo visto em <dir>/hid.json)
  allowHid: boolean;      // env.HID_ALLOWED: false = não abrir USB
  mock: boolean;          // env.D200_MOCK
  backend?: () => Promise<HidBackend | null>;   // testes: backend falso no lugar do node-hid
  open?: typeof openD200;                        // testes: driver falso
  scanMs?: number;
};

export function createD200Manager(o: ManagerOpts): D200Manager {
  const prefFile = path.join(o.dir, 'hid.json'), scanMs = o.scanMs ?? 2500;
  const open = o.open ?? openD200;
  let enabled = true, model: string | null = null;
  try { const p = JSON.parse(fs.readFileSync(prefFile, 'utf8')) as { enabled?: unknown; model?: unknown }; enabled = p.enabled !== false; if (typeof p.model === 'string') model = p.model; } catch { /* padrão: ligado */ }
  const savePrefs = () => { try { fs.mkdirSync(o.dir, { recursive: true }); fs.writeFileSync(prefFile, JSON.stringify({ enabled, ...(model ? { model } : {}) })); } catch { /* vale só até reiniciar */ } };
  let device: D200Device | null = null, runtime: Runtime | null = null, serial: string | undefined;
  const off = { sleep: false, lock: false };   // bloqueado: apagado ou screensaver, com o aparelho aberto; dormindo: aparelho fechado sem acender
  const saver = () => getSaver('d200').mode === 'screensaver';
  let plugged = false;
  let state: D200State = 'off', error: string | null = null, stopped = false;
  let timer: NodeJS.Timeout | undefined, scanning: Promise<void> | null = null, lastScan = 0, misses = 0;
  const set = (s: D200State, e: string | null = null) => {
    if (e && e !== error) console.log(`[d200] ${e}`);
    state = s; error = e;
  };

  const attach = (d: D200Device) => {
    const r = new Runtime(o.workspaces.ensureD200(), d, { host: o.host });
    device = d; runtime = r; misses = 0; set('connected');
    if (off.lock) r.setLocked(true); else void d.wake();   // o bloqueio pode ter mudado enquanto o aparelho abria
    if (model !== d.info.model) { model = d.info.model; savePrefs(); }
    d.onClose(() => {   // cabo puxado ou erro de USB: só para o runtime; a próxima volta procura de novo
      if (device !== d) return;
      device = null; runtime = null; void r.stop(); set(enabled && !stopped ? 'searching' : 'off');
      console.log('[d200] aparelho desconectado');
    });
    r.start();
    console.log(`[d200] conectado: ${d.info.model} ${d.info.serial}`);
  };
  const detach = async () => {
    const r = runtime, d = device, dark = off.sleep || (off.lock && !saver()); runtime = null; device = null;
    await r?.stop(); await d?.close({ dark }).catch((e) => console.error('[d200] fechar', e));
  };

  async function look(): Promise<void> {
    if (off.sleep) return;   // num despertar breve (dark wake) a tela continua apagada
    const t = Date.now(), slept = lastScan > 0 && t - lastScan > scanMs + 10_000; lastScan = t;
    if (slept && device) { await detach(); set('searching'); return; }   // o computador dormiu: reabre e repinta tudo
    const backend = await (o.backend ?? loadHidBackend)();
    if (!backend) { plugged = false; set('unavailable', tr('suporte a USB indisponível (node-hid)')); return; }
    const found = findD200(await backend.list());
    plugged = found.length > 0;
    if (stopped || !enabled || off.sleep) return;
    if (device) {
      if (found.length && (!serial || found.some((f) => f.serial === serial))) { misses = 0; return; }
      else if (++misses < 2) return;   // a enumeração às vezes falha uma vez
      else { await detach(); set('searching'); return; }
    }
    const info = found[0]; if (!info) { set('searching'); return; }
    let transport;
    try { transport = await backend.open(info.path); }
    catch (e) {   // Ulanzi Studio aberto (hid.ts nem tenta) ou outro programa com o aparelho
      set('busy', e instanceof BusyError ? tr('feche o Ulanzi Studio para usar o D200') : `${tr('não foi possível abrir o D200 (outro programa está usando?)')} ${e instanceof Error ? e.message : String(e)}`); return;
    }
    let d: D200Device;
    try { d = await open(transport, { ...(info.serial ? { serial: info.serial } : {}), asleep: off.lock && !saver() }); }
    catch (e) { await transport.close().catch(() => {}); set('unavailable', e instanceof Error ? e.message : String(e)); return; }
    if (stopped || !enabled || off.sleep) { await d.close({ dark: off.sleep }).catch(() => {}); return; }
    serial = info.serial;
    try { attach(d); } catch (e) { await d.close().catch(() => {}); throw e; }   // não deixa o aparelho aberto sem dono
  }
  const scan = () => {
    if (scanning || stopped || !enabled || off.sleep) return;
    scanning = look().catch((e) => set('unavailable', e instanceof Error ? e.message : String(e))).finally(() => { scanning = null; });
  };

  const turnOn = () => {
    if (stopped || off.sleep) return;
    if (o.mock) { if (!device) attach(new VirtualD200()); return; }
    if (!o.allowHid) { set('off'); return; }
    if (!timer) { set('searching'); timer = setInterval(scan, scanMs); timer.unref(); scan(); }
  };
  const turnOff = async () => {
    clearInterval(timer); timer = undefined; lastScan = 0; plugged = false;
    set('off');
    await scanning; await detach();
  };
  let closing: Promise<void> = Promise.resolve();
  if (enabled) turnOn();

  return {
    status: (): D200Status => {
      if (device) model = device.info.model;   // o aparelho pode informar o modelo depois de abrir
      return { enabled, state, model, serial: device?.info.serial || null, firmware: device?.info.firmware || null, error, plugged };
    },
    setEnabled: (on) => {
      enabled = on; savePrefs();
      if (on) void closing.then(() => { if (enabled) turnOn(); });
      else closing = turnOff();
      if (on && o.mock && !device) turnOn();
    },
    stop: async () => { stopped = true; await turnOff(); await closing; },
    setSuspended: (why, value) => {
      if (off[why] === value) return;
      off[why] = value;
      if (why === 'lock') { runtime?.setLocked(value); return; }
      lastScan = 0;
      if (value) closing = Promise.resolve(scanning).then(detach).then(() => { if (state === 'connected') set('searching'); });
      else void closing.then(() => { if (!enabled || stopped || off.sleep) return; if (o.mock) turnOn(); else scan(); });
    },
    inject: (e) => { if (!(device instanceof VirtualD200)) return false; device.emit(e); return true; },
  };
}
