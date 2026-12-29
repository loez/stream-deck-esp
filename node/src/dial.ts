// Giro de um knob (MiraBox N4 Pro). O knob guarda no slot de giro (48..55) uma ação `slider` (volume, volume de app, brilho, linha do tempo), `rotate` (uma ação por sentido, ou um modo
// pronto: trocar de página / brilho do aparelho) ou `plugin`. Apertar o knob é um botão comum (slot 56..63), tratado como tecla.
import { execStep } from './actions.ts';
import { runKnobCommand } from './command.ts';
import type { Action, Store } from './config.ts';
import { controlOf, hasKnobs } from './layout.ts';
import { nudge, isAbsolute } from './slider.ts';
import type { SliderAct } from './slider.ts';
import { hooks } from './hooks.ts';
import { tr } from './i18n.ts';
import type { DisplayPrefs } from './n4/prefs.ts';

export const DIAL_TYPES = ['slider', 'rotate', 'plugin'] as const;   // tipos de ação aceitos num knob (slot 48..55)
export const ROTATE_MODES = ['pages', 'deckBrightness', 'command'] as const;
export const DECK_STEP = 5;   // % de brilho do aparelho por passo
export type TurnResult = { text?: string; level?: number; err: string };   // level: 0..1000 (como levelOf do slider); err '' = deu certo

/** Ajustes do aparelho (brilho) de cada Store com knobs; quem cria o aparelho liga aqui. */
const displays = new WeakMap<Store, DisplayPrefs>();
export const bindDisplay = (store: Store, display: DisplayPrefs): void => { displays.set(store, display); };

const queue = new Map<string, Promise<unknown>>();   // ações por sentido: uma de cada vez por knob (não sobrepõe atalhos)
function inOrder<T>(k: string, fn: () => Promise<T>): Promise<T> {
  const p = (queue.get(k) ?? Promise.resolve()).then(fn, fn); queue.set(k, p);
  return p.finally(() => { if (queue.get(k) === p) queue.delete(k); });
}

/** Gira o knob do slot `slot` da página `pid`: delta > 0 = horário; held = girando com o knob apertado. */
export async function turn(store: Store, pid: number, slot: number, delta: number, held: boolean, display?: DisplayPrefs | null): Promise<TurnResult> {
  if (!hasKnobs(store.layout) || controlOf(slot).kind !== 'dial') return { err: 'este controle não gira' };
  const n = Math.max(-20, Math.min(20, Math.trunc(delta))), act = store.getButton(pid, slot)?.action, k = `${pid}:${slot}`;
  if (!n) return { err: '' };
  if (!act) return { err: 'botão sem ação' };
  try {
    if (act.type === 'slider') {
      const a = act as unknown as SliderAct, r = await nudge(k, a, n);
      if (r.err) return { err: r.err };
      if (!isAbsolute(a)) return { text: tr(a.mode === 'brightness' ? 'Brilho' : 'Linha do tempo'), err: '' };
      hooks.stateKick?.();   // o mudo pode ter mudado
      return { text: tr('Volume {n}%', { n: Math.round(r.level / 10) }), level: r.level, err: '' };
    }
    if (act.type === 'plugin') {
      if (!hooks.pluginDial) return { err: 'plugins desativados' };
      const [ok, msg] = await hooks.pluginDial(pid, slot, { t: 'rotate', ticks: n, held });
      return ok ? { ...(msg && msg !== 'ok' ? { text: msg } : {}), err: '' } : { err: msg };
    }
    if (act.type !== 'rotate') return { err: 'esta ação não gira' };
    const side = n > 0 ? 'right' : 'left', own = (held ? act[n > 0 ? 'holdRight' : 'holdLeft'] : null) as Action | null;
    if (!own && act.mode === 'pages') {
      const ids = store.topPages().map((p) => p.id), cur = ids.indexOf(store.topOf(store.cfg.current));
      store.switchTo(ids[(((cur + n) % ids.length) + ids.length) % ids.length]!);
      return { text: store.getPage(store.cfg.current)!.name, err: '' };
    }
    if (!own && act.mode === 'deckBrightness') {
      const d = display ?? displays.get(store); if (!d) return { err: 'aparelho indisponível' };
      const now = d.get().brightness, want = Math.max(10, Math.min(100, now + n * DECK_STEP));
      if (want !== now) d.set({ brightness: want });
      const got = d.get().brightness;
      return { text: tr('Brilho {n}%', { n: got }), level: got * 10, err: got === want ? '' : 'o brilho não mudou' };
    }
    const step = own ?? (act[side] as Action | null);
    // comando no giro: roda uma vez por rajada, com os passos em %d (não um processo por passo)
    const script: string | ((steps: number) => string) | null = !own && act.mode === 'command' ? String(act.command ?? '')
      : step?.type !== 'command' ? null
      : (steps: number) => { const s = ((held ? act[steps > 0 ? 'holdRight' : 'holdLeft'] : null) ?? act[steps > 0 ? 'right' : 'left']) as Action | null; return s?.type === 'command' ? String(s.down ?? '') : ''; };
    if (script !== null) { const [ok, msg] = await runKnobCommand(store.getButton(pid, slot)!, script, Math.trunc(delta)); return { err: ok ? '' : msg }; }   // sem o corte de ±20: os passos acumulados vão todos em %d
    if (!step) return { err: 'nada configurado para este sentido' };
    return await inOrder(k, async () => {
      for (let i = 0; i < Math.abs(n); i++) { const [ok, msg] = await execStep(step, { store, btn: [pid, slot] }); if (!ok) return { err: msg }; }
      hooks.stateKick?.();
      return { err: '' };
    });
  } catch (e) { return { err: e instanceof Error ? e.message : String(e) }; }
}
