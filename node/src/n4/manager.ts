// Ciclo de vida do N4: achar, abrir, religar (cabo puxado, Mac que dormiu). Com o app oficial aberto, hid.ts recusa abrir (ou solta o aparelho) e o estado fica 'busy'.
import fs from 'node:fs';
import path from 'node:path';
import { Runtime } from './runtime.ts';
import { VirtualDevice } from './mock.ts';
import { openN4 } from './driver.ts';
import { getSaver } from '../screensaver.ts';
import { loadHidBackend, findN4, BusyError } from './hid.ts';
import { tr } from '../i18n.ts';
import type { Workspaces } from '../workspaces.ts';
import type { DeckDevice, HidBackend, N4Manager, N4State, N4Status, PluginApi } from './types.ts';

export type ManagerOpts = {
  workspaces: Workspaces; host: PluginApi | null;
  dir: string;            // DATA/n4 (o manager guarda a preferência em <dir>/hid.json)
  allowHid: boolean;      // env.HID_ALLOWED: false = não abrir USB
  mock: boolean;          // env.N4_MOCK
  backend?: () => Promise<HidBackend | null>;   // testes: backend falso no lugar do node-hid
  open?: typeof openN4;                          // testes: driver falso
  scanMs?: number;
};

export function createN4Manager(o: ManagerOpts): N4Manager {
  const prefFile = path.join(o.dir, 'hid.json'), scanMs = o.scanMs ?? 2500;
  const open = o.open ?? openN4;
  let enabled = true;
  try { enabled = (JSON.parse(fs.readFileSync(prefFile, 'utf8')) as { enabled?: unknown }).enabled !== false; } catch { /* padrão: ligado */ }
  let device: DeckDevice | null = null, runtime: Runtime | null = null, serial: string | undefined;
  let suspended = false;   // dormindo, ou bloqueado no modo "apagar": aparelho apagado e solto
  const off = { sleep: false, lock: false };   // cada motivo liga e desliga o seu: acordar ainda bloqueado continua apagado
  let plugged = false;
  let state: N4State = 'off', error: string | null = null, stopped = false;
  let timer: NodeJS.Timeout | undefined, scanning: Promise<void> | null = null, lastScan = 0, misses = 0;
  const set = (s: N4State, e: string | null = null) => {
    if (e && e !== error) console.log(`[n4] ${e}`);
    state = s; error = e;
  };

  const attach = (d: DeckDevice) => {
    const r = new Runtime(o.workspaces.ensureN4(), d, { host: o.host });
    device = d; runtime = r; misses = 0; set('connected');
    d.onClose(() => {   // cabo puxado ou erro de USB: só para o runtime; a próxima volta procura de novo
      if (device !== d) return;
      device = null; runtime = null; void r.stop(); set(enabled && !stopped ? 'searching' : 'off');
      console.log('[n4] aparelho desconectado');
    });
    if (off.lock) r.setLocked(true);   // screensaver: não pisca o conteúdo normal
    r.start();
    console.log(`[n4] conectado: ${d.info.model} ${d.info.serial}`);
  };
  const detach = async () => {
    const r = runtime, d = device; runtime = null; device = null;
    await r?.stop(); await d?.close().catch((e) => console.error('[n4] fechar', e));
  };

  async function look(): Promise<void> {
    if (suspended) return;   // num despertar breve (dark wake) a tela continua apagada
    const t = Date.now(), slept = lastScan > 0 && t - lastScan > scanMs + 10_000; lastScan = t;
    if (slept && device) { await detach(); set('searching'); return; }   // o computador dormiu: reabre e repinta tudo
    const backend = await (o.backend ?? loadHidBackend)();
    if (!backend) { plugged = false; set('unavailable', tr('suporte a USB indisponível (node-hid)')); return; }
    const found = findN4(await backend.list());
    plugged = found.length > 0;
    if (stopped || !enabled || suspended) return;
    if (device) {
      if (found.length && (!serial || found.some((f) => f.serial === serial))) { misses = 0; return; }
      else if (++misses < 2) return;   // a enumeração às vezes falha uma vez
      else { await detach(); set('searching'); return; }
    }
    const info = found[0]; if (!info) { set('searching'); return; }
    let transport;
    try { transport = await backend.open(info.path); }
    catch (e) {   // app oficial aberto (hid.ts nem tenta) ou outro programa com o aparelho
      set('busy', e instanceof BusyError ? tr('feche o aplicativo oficial Stream Dock para usar o N4 Pro') : `${tr('não foi possível abrir o N4 Pro (outro programa está usando?)')} ${e instanceof Error ? e.message : String(e)}`); return;
    }
    let d: DeckDevice;
    try { d = await open(transport, info.serial ? { serial: info.serial } : {}); }
    catch (e) { await transport.close().catch(() => {}); set('unavailable', e instanceof Error ? e.message : String(e)); return; }
    if (stopped || !enabled || suspended) { await d.close().catch(() => {}); return; }
    serial = info.serial;
    try { attach(d); } catch (e) { await d.close().catch(() => {}); throw e; }   // não deixa o aparelho aberto (e exclusivo) sem dono
  }
  const scan = () => {
    if (scanning || stopped || !enabled || suspended) return;
    scanning = look().catch((e) => set('unavailable', e instanceof Error ? e.message : String(e))).finally(() => { scanning = null; });
  };

  const turnOn = () => {
    if (stopped) return;
    if (o.mock) { if (!device) attach(new VirtualDevice()); return; }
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
    status: (): N4Status => ({ enabled, state, serial: device?.info.serial ?? null, firmware: device?.info.firmware ?? null, error, plugged }),
    setEnabled: (on) => {
      enabled = on;
      try { fs.mkdirSync(o.dir, { recursive: true }); fs.writeFileSync(prefFile, JSON.stringify({ enabled: on })); } catch { /* vale só até reiniciar */ }
      if (on) void closing.then(() => { if (enabled) turnOn(); });
      else closing = turnOff();
      if (on && o.mock && !device) turnOn();
    },
    stop: async () => { stopped = true; await turnOff(); await closing; },
    setSuspended: (why, value) => {
      off[why] = value;
      const on = off.sleep || (off.lock && getSaver('n4').mode !== 'screensaver');
      if (why === 'lock') runtime?.setLocked(value);
      if (on === suspended) return;
      suspended = on; lastScan = 0;
      if (on) closing = Promise.resolve(scanning).then(detach).then(() => { if (state === 'connected') set('searching'); });   // fechar apaga LEDs e telas
      else void closing.then(() => { if (!enabled || stopped || suspended) return; if (o.mock) turnOn(); else scan(); });
    },
    inject: (e) => { if (!(device instanceof VirtualDevice)) return false; device.emit(e); return true; },
  };
}
