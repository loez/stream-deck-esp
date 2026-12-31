// Comportamento do N4: eventos do aparelho -> ações; configuração -> imagens e LEDs. Sem HTTP.
// Knobs: nada depende do "soltar" (há firmware que só manda o apertar). Sem precisar esperar, a ação sai no apertar; quando o knob tem ação de segurar
// ou de girar apertado, espera até HOLD_MS. Só depois de o aparelho mandar um "soltar" de knob é que segurar vale como segurar.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createCanvas } from '@napi-rs/canvas';
import type { Canvas } from '@napi-rs/canvas';
import { execStep } from '../actions.ts';
import { pickFrames } from '../anim.ts';
import type { GifFrames } from '../anim.ts';
import { gifLater, gifReady, gifSettle, sideFor } from '../gifs.ts';
import { press } from '../press.ts';
import { turn, bindDisplay } from '../dial.ts';
import { levelOf, sliderVer } from '../slider.ts';
import { isTimer } from '../timers.ts';
import { stateOf, stateTag } from '../state.ts';
import { hooks } from '../hooks.ts';
import type { Result } from '../hooks.ts';
import { toastFor } from '../actions.ts';
import { noticeOf } from '../notices.ts';
import { tr } from '../i18n.ts';
import { UPLOADS } from '../env.ts';
import { CTL, keySlot } from '../layout.ts';
import { holdButton } from '../items.ts';
import { drawDots, iconPlace } from '../render.ts';
import { displayLabel, barFor } from '../fit.ts';
import type { Button } from '../config.ts';
import { bgOf, bgSource, frameAt, n4Rect, n4Screen } from '../background.ts';
import type { BgSource } from '../background.ts';
import type { BgArea } from '../config.ts';
import { encodeBackground } from './protocol.ts';
import { renderSurface, showsKnob, drawToast, drawLabel, drawStateDot, toCanvas, rgbOf, displays, ACCENT, ALERT, BG } from './surface.ts';
import type { KnobInfo, Toast } from './surface.ts';
import type { Workspace } from '../workspaces.ts';
import { getSaver, saverFrame, composeSaver, cut, n4SaverRect, N4_VIEW } from '../screensaver.ts';
import type { SaverFrame, SaverPrefs } from '../screensaver.ts';
import type { DeckDevice, DeviceEvent, PluginApi, Rgba, Surface, Timers } from './types.ts';

export type RuntimeOpts = { host: PluginApi | null; now?: () => number; timers?: Timers };
export const HOLD_MS = 600, TURN_MS = 30, TICK_MS = 90, TOAST_MS = 1500;
const STUCK_MS = 10_000;          // "soltar" perdido: esquece o controle apertado
const PLUGIN_UP_MS = 300;         // aparelho sem "soltar": o plugin recebe o soltar logo depois
const WAKE_GESTURE_MS = 800;      // o toque que acorda não pode virar também um clique/deslizar
const ANIM_PER_TICK = 3;          // ~30 quadros/s somando todas as telas
const ANIM_MIN_DELAY = 100, ANIM_MAX_FRAMES = 64;
const BG_MS = 83;                   // fundo animado: no máximo ~12 quadros/s

type Timer = ReturnType<typeof setTimeout>;
type KeyHeld = { pid: number; slot: number; plugin: boolean; fired: boolean; timer?: Timer; release?: () => void; car?: Button };
type DialHeld = { pid: number; plugin: boolean; fired: boolean; turned: boolean; timer?: Timer };
type Turn = { pid: number; delta: number; held: boolean };
/** O fundo na tela agora; os quadros já codificados ficam guardados. */
type Back = { key: string; src: BgSource; area: BgArea; idx: number; frames: Map<number, Buffer> };
type Shown = { s: Surface; pid: number; slot: number } | { s: Surface; pid: null; slot: number };
type Anim = { sig: string; gif: GifFrames; upload: boolean; idx: number[]; delay: number[]; frame: number; next: number; cache: Map<number, Rgba>; pid: number; slot: number; s: Surface; toast?: Toast; over?: boolean };

const keyOf = (s: Surface) => `${s.kind}${s.i}`;
const SURFACES: Surface[] = [...Array.from({ length: 10 }, (_, i): Surface => ({ kind: 'key', i })), ...Array.from({ length: 4 }, (_, i): Surface => ({ kind: 'zone', i }))];
export class Runtime {
  readonly ws: Workspace; readonly device: DeckDevice; readonly opts: RuntimeOpts;
  private now: () => number;
  private timers: Timers;
  private running = false;
  private interval?: ReturnType<typeof setInterval>;
  private keys = new Map<number, KeyHeld>();
  private dials = new Map<number, DialHeld>();
  private releaseSeen = false;                       // o aparelho manda "soltar" de knob?
  private turns = new Map<number, Turn[]>();
  private turnTimers = new Map<number, Timer>();
  private turning = new Set<number>();
  private pending = new Set<Promise<unknown>>();
  private toasts = new Map<string, Toast & { pid: number; until: number }>();
  private levels = new Map<string, KnobInfo & { until: number }>();   // "pid:knob" -> o que o último giro devolveu
  private hashes = new Map<string, string>();
  private anims = new Map<string, Anim>();
  private back: Back | null = null;
  private bgTimer?: ReturnType<typeof setInterval>;
  private bgStart = 0;
  private bgBusy = false;
  private lastSig = '';
  private lastLeds = '';
  private lastDisplay = '';
  private dirty = true;
  private job: Promise<void> | null = null;
  private animTurn = 0;
  private lastInput = 0;
  private asleep = false;
  private gestureUntil = 0;
  private locked = false;
  private lockedAt = 0;
  private saverKey = '';
  private saverLight = -1;

  constructor(ws: Workspace, device: DeckDevice, opts: RuntimeOpts) {
    this.ws = ws; this.device = device; this.opts = opts;
    bindDisplay(ws.store, ws.display!); displays.set(ws.store, ws.display!);   // o knob de brilho mexe no aparelho; a prévia mostra o valor
    this.now = opts.now ?? (() => Date.now());
    this.timers = opts.timers ?? { setTimeout, clearTimeout, setInterval, clearInterval };
  }

  /** Liga os eventos e o laço de desenho; pinta tudo. */
  start(): void {
    if (this.running) return;
    this.running = true; this.lastInput = this.now(); this.dirty = true;
    this.device.on((e) => { if (this.running) { try { this.input(e); } catch (err) { console.error('[n4] entrada', err); } } });
    this.interval = this.timers.setInterval(() => this.tick(), TICK_MS); (this.interval as { unref?: () => void })?.unref?.();
    this.tick();
  }

  /** Para os temporizadores (não fecha o aparelho: quem abriu fecha). */
  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    this.timers.clearInterval(this.interval);
    this.releaseAll();
    for (const t of this.turnTimers.values()) this.clear(t);
    this.turns.clear(); this.turnTimers.clear(); this.anims.clear(); this.bgClock();
    if (this.job) { let t: Timer | undefined; await Promise.race([this.job, new Promise<void>((r) => { t = setTimeout(r, 500); })]); clearTimeout(t); }   // aparelho travado não segura a saída
  }

  /** Solta o que ficou apertado SEM executar ação nenhuma. */
  private releaseAll(): void {
    for (const k of this.keys.values()) { this.clear(k.timer); this.freeCar(k); k.release?.(); if (k.plugin) this.opts.host?.pluginKey(k.pid, k.slot, false, true); }
    this.keys.clear();
    for (const i of [...this.dials.keys()]) this.dropDial(i, true);
  }

  /** Espera o que está em andamento (entradas e desenho) terminar: para testes. */
  async flush(): Promise<void> {
    for (;;) {
      for (const [i, t] of [...this.turnTimers]) { this.clear(t); this.turnTimers.delete(i); this.runTurns(i); }
      if (this.pending.size) { await Promise.allSettled([...this.pending]); continue; }
      if (this.job) { await this.job; continue; }
      this.tick();
      if (!this.job && !this.pending.size) return;
    }
  }

  /** Computador bloqueado: nada é executado. Com o screensaver escolhido, mostra ele (no modo "apagar" quem apaga é o manager, fechando o aparelho). */
  setLocked(on: boolean): void {
    if (on === this.locked) return;
    this.locked = on; this.saverKey = ''; this.saverLight = -1; this.lastLeds = '';
    if (on) {
      this.lockedAt = this.now(); this.releaseAll(); this.toasts.clear(); this.levels.clear();
      for (const t of this.turnTimers.values()) this.clear(t);
      this.turns.clear(); this.turnTimers.clear(); this.anims.clear();
      this.tick(); return;
    }
    this.lastInput = this.now(); this.gestureUntil = this.now() + WAKE_GESTURE_MS;
    this.hashes.clear(); this.lastDisplay = ''; this.back = null; this.dirty = true;   // tudo é redesenhado e reenviado (brilho, LEDs e fundo também)
    if (this.asleep) this.wake(); else this.tick();
  }

  private lockedTick(): void {
    const p = getSaver('n4'), f = saverFrame(p, this.lockedAt, this.now());
    if (p.mode !== 'screensaver') return;
    if (f.expired) { if (!this.asleep) this.sleep(); return; }
    if (this.job || (f.key === this.saverKey && p.brightness === this.saverLight && !this.asleep)) return;
    this.run(() => this.saverPaint(p, f).catch((e) => { this.saverKey = ''; throw e; })
      .finally(() => { if (!this.locked) { this.hashes.clear(); this.lastDisplay = ''; this.lastLeds = ''; this.dirty = true; } }));   // desbloqueou no meio: redesenha por cima
  }

  private async saverPaint(p: SaverPrefs, f: SaverFrame): Promise<void> {
    this.saverKey = f.key; this.back = null; this.bgClock();
    const scene = await composeSaver('n4', N4_VIEW.w, N4_VIEW.h, p, f), out: { s: Surface; rgba: Rgba; hash: string }[] = [];
    for (const s of SURFACES) {
      const cv = cut(scene, n4SaverRect(s)), rgba: Rgba = { w: cv.width, h: cv.height, data: cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data };
      const hash = crypto.createHash('sha1').update(rgba.data).digest('base64');
      if (this.hashes.get(keyOf(s)) !== hash) out.push({ s, rgba, hash });
    }
    if (!this.running || !this.locked) return;
    for (const x of out) { if (!this.locked) return; await this.device.setImage(x.s, x.rgba); this.hashes.set(keyOf(x.s), x.hash); }
    if (p.brightness !== this.saverLight) { this.saverLight = p.brightness; await this.device.setBrightness(p.brightness); }
    if (!this.locked) return;
    const woke = this.asleep;
    if (woke) { this.asleep = false; await this.device.wake(); }   // as imagens já trocadas: o driver as envia ao acordar
    await this.device.setBackground(null);
    if (this.lastLeds !== 'off') { await this.device.setLeds([null, null, null, null], 0); this.lastLeds = 'off'; }
    if (out.length && !woke) await this.device.commit();
  }

  // ---------- entradas ----------
  private get store() { return this.ws.store; }
  private clear(t: Timer | undefined): void { if (t !== undefined) this.timers.clearTimeout(t); }
  private later(fn: () => void, ms: number): Timer { return this.timers.setTimeout(() => { try { fn(); } catch (e) { console.error('[n4]', e); } }, ms); }
  private track(p: Promise<unknown>): void {
    const q = p.catch((e) => console.error('[n4]', e)).finally(() => this.pending.delete(q)); this.pending.add(q);
  }

  private input(e: DeviceEvent): void {
    if (this.locked) return;
    const now = this.now(); this.lastInput = now;
    if (this.asleep) {   // qualquer entrada só acorda; o resto do gesto é engolido
      if (e.t === 'dialPress' && (e.down ? e.release : !e.synthetic)) this.releaseSeen = true;
      if ((e.t === 'key' || e.t === 'dialPress') && !e.down) return;
      if (e.t === 'touch') this.gestureUntil = now + WAKE_GESTURE_MS;
      this.wake(); return;
    }
    if (now < this.gestureUntil && (e.t === 'zoneTap' || e.t === 'swipe' || e.t === 'touch')) return;
    switch (e.t) {
      case 'key': if (e.i >= 0 && e.i < 10) { if (e.down) this.keyDown(e.i); else this.keyUp(e.i); } break;
      case 'zoneTap': if (e.i >= 0 && e.i < 4) this.zoneTap(e.i); break;
      case 'swipe': this.swipe(e.dir); break;
      case 'dialPress': if (e.i >= 0 && e.i < 4) { if (e.down) { if (e.release) this.releaseSeen = true; this.dialDown(e.i); } else this.dialUp(e.i, !!e.synthetic); } break;
      case 'dialTurn': if (e.i >= 0 && e.i < 4 && e.delta) this.dialTurn(e.i, e.delta); break;
      case 'touch': break;   // informativo
    }
  }

  /** Executa a ação do botão e mostra o aviso em `on` (null = só avisa se der erro, no primeiro trecho). */
  private press(pid: number, slot: number, hold: boolean, on: Surface | null, index?: number, held?: KeyHeld): void {
    this.track((async () => {
      const onRelease = held && index !== undefined ? (up: () => void) => { if (this.keys.get(index) === held) held.release = up; else up(); } : undefined;
      const r = await press(this.store, pid, slot, { hold, ...(index === undefined ? {} : { index }), ...(onRelease ? { onRelease } : {}) });
      const b = this.store.view(pid, slot), said = r.msg !== 'ok' && (hold && b?.alt ? b.alt : b?.action)?.type === 'plugin';   // o plugin mandou um toast
      if ((!r.ok || said) && r.toast) this.toast(on ?? { kind: 'zone', i: 0 }, pid, { text: r.toast, err: !r.ok });   // fora isso, sucesso não vira mensagem
      this.dirty = true; this.tick();
    })());
  }

  private toast(s: Surface, pid: number, t: Toast): void {
    const on = s.kind === 'zone' ? this.store.cfg.current : this.store.boardSource(s.i)?.pid ?? pid;   // a tela agora pode ser outra (pasta que volta sozinha)
    this.toasts.set(keyOf(s), { ...t, pid: on, until: this.now() + TOAST_MS }); this.dirty = true;
  }

  /** Resposta de um plugin: o erro e o toast dele viram aviso; um "ok" sem texto não cobre o ícone. */
  private pluginToast(s: Surface, pid: number, slot: number, [ok, msg]: Result): void {
    if ((ok && msg === 'ok') || !this.store.getButton(pid, slot)) return;
    this.toast(s, pid, { text: toastFor(this.store, pid, slot, ok, msg), err: !ok }); this.tick();
  }

  private autoBack(pid: number): void {
    const here = this.store.getPage(pid);
    if (here?.autoBack && here.parent !== undefined && this.store.getPage(here.parent) && this.store.cfg.current === pid) this.store.switchTo(here.parent, false);
  }

  private freeCar(k: KeyHeld): void { if (k.car) { holdButton(k.car, false); k.car = undefined; } }

  private keyDown(i: number): void {
    const old = this.keys.get(i); if (old) { this.clear(old.timer); this.freeCar(old); old.release?.(); if (old.plugin) this.opts.host?.pluginKey(old.pid, old.slot, false, true); }
    this.keys.delete(i);
    const src = this.store.boardSource(i); if (!src) return;
    const b = this.store.getButton(src.pid, src.slot); if (!b) return;
    const k: KeyHeld = { pid: src.pid, slot: src.slot, plugin: !!this.opts.host && b.action?.type === 'plugin' && !b.alt && !b.car, fired: false };
    if (b.car) { k.car = b; holdButton(b, true); }
    this.keys.set(i, k);
    if (k.plugin) this.opts.host!.pluginKey(k.pid, k.slot, true);
    else if (b.alt || b.car || isTimer(b.action)) k.timer = this.later(() => { k.fired = true; this.press(k.pid, k.slot, true, { kind: 'key', i }, i, k); }, HOLD_MS);
    else { k.fired = true; this.press(k.pid, k.slot, false, { kind: 'key', i }, i, k); }   // sem ação de segurar não há o que esperar: age já no aperto
  }

  private keyUp(i: number): void {
    const k = this.keys.get(i); if (!k) return;
    this.keys.delete(i); this.clear(k.timer); this.freeCar(k); k.release?.();   // "Executar comando": o que roda ao soltar
    if (k.plugin) {
      const host = this.opts.host!;
      host.pluginKey(k.pid, k.slot, false);
      const answer = host.pluginPress(k.pid, k.slot);   // logo depois do soltar: devolve o aviso do plugin sem repetir o `run`
      this.track((async () => { const r = await answer; if (r[0]) this.autoBack(k.pid); this.pluginToast({ kind: 'key', i }, k.pid, k.slot, r); this.dirty = true; this.tick(); })());
    }
    else if (!k.fired) this.press(k.pid, k.slot, false, { kind: 'key', i }, i);
  }

  private zoneTap(i: number): void {
    const pid = this.store.cfg.current, slot = CTL.zone + i;
    if (this.store.getButton(pid, slot)?.action) { this.press(pid, slot, false, { kind: 'zone', i }); return; }
    const dp = CTL.dialPress + i;   // trecho sem ação = o aperto do knob de baixo
    if (this.store.getButton(pid, dp)?.action) this.press(pid, dp, false, { kind: 'zone', i });
    else if (this.opts.host && this.store.getButton(pid, CTL.dial + i)?.action?.type === 'plugin') {
      const host = this.opts.host;
      this.track((async () => { await host.pluginDial(pid, CTL.dial + i, { t: 'down' }); this.pluginToast({ kind: 'zone', i }, pid, CTL.dial + i, await host.pluginDial(pid, CTL.dial + i, { t: 'up' })); })());
    }
  }

  private swipe(dir: 'left' | 'right'): void {
    const pid = this.store.cfg.current, slot = CTL.swipe + (dir === 'left' ? 0 : 1);
    if (this.store.getButton(pid, slot)?.action) { this.press(pid, slot, false, null); return; }
    this.track((async () => { await execStep({ type: 'page', op: dir === 'left' ? 'next' : 'prev' }, { store: this.store }); this.dirty = true; this.tick(); })());
  }

  private dialDown(i: number): void {
    this.dropDial(i);
    const pid = this.store.cfg.current, dp = this.store.getButton(pid, CTL.dialPress + i), a = this.store.getButton(pid, CTL.dial + i)?.action;
    const host = this.opts.host, plugin = !!host && a?.type === 'plugin' && !dp?.action;
    const d: DialHeld = { pid, plugin, fired: false, turned: false };
    this.dials.set(i, d);
    if (plugin) {
      this.track(host!.pluginDial(pid, CTL.dial + i, { t: 'down' }));
      d.timer = this.later(() => this.dropDial(i, this.releaseSeen), this.releaseSeen ? STUCK_MS : PLUGIN_UP_MS);   // "soltar" perdido não executa nada
      return;
    }
    const needsRelease = !!dp?.alt || isTimer(dp?.action) || (a?.type === 'rotate' && !!(a.holdLeft || a.holdRight));
    if (!needsRelease) {
      d.fired = true;
      if (dp?.action) this.press(pid, CTL.dialPress + i, false, { kind: 'zone', i });
      d.timer = this.later(() => this.dropDial(i), this.releaseSeen ? STUCK_MS : HOLD_MS);
      return;
    }
    d.timer = this.later(() => {
      if (!this.releaseSeen) {   // não dá para saber se continua apertado: vale como toque
        this.dials.delete(i);
        if (!d.turned && dp?.action) this.press(pid, CTL.dialPress + i, false, { kind: 'zone', i });
        return;
      }
      if (!d.turned && (dp?.alt || isTimer(dp?.action))) { d.fired = true; this.press(pid, CTL.dialPress + i, true, { kind: 'zone', i }); }
      d.timer = this.later(() => this.dials.delete(i), STUCK_MS);
    }, HOLD_MS);
  }

  private dropDial(i: number, cancel = false): void {
    const d = this.dials.get(i); if (!d) return;
    this.dials.delete(i); this.clear(d.timer);
    if (!d.plugin) return;
    const answer = this.opts.host!.pluginDial(d.pid, CTL.dial + i, cancel ? { t: 'up', cancel } : { t: 'up' });
    this.track(answer.then((r) => { if (r[0] && this.running) this.pluginToast({ kind: 'zone', i }, d.pid, CTL.dial + i, r); }));
  }

  private dialUp(i: number, synthetic: boolean): void {
    if (!synthetic) this.releaseSeen = true;
    const d = this.dials.get(i); if (!d) return;
    this.dropDial(i);
    if (!d.plugin && !d.fired && !d.turned && this.store.getButton(d.pid, CTL.dialPress + i)?.action) this.press(d.pid, CTL.dialPress + i, false, { kind: 'zone', i });
  }

  private dialTurn(i: number, delta: number): void {
    const d = this.dials.get(i), held = !!d;
    if (d) d.turned = true;
    const pid = this.store.cfg.current, q = this.turns.get(i) ?? [], last = q[q.length - 1];
    if (last && last.pid === pid && last.held === held) last.delta += delta; else q.push({ pid, delta, held });   // junta os passos da mesma rajada
    this.turns.set(i, q);
    if (!this.turnTimers.has(i)) this.turnTimers.set(i, this.later(() => { this.turnTimers.delete(i); this.runTurns(i); }, TURN_MS));
  }

  /** Um giro por vez em cada knob; o que chega enquanto isso se acumula para o próximo. */
  private runTurns(i: number): void {
    if (this.turning.has(i)) return;
    this.turning.add(i);
    this.track((async () => {
      try {
        for (let t = this.turns.get(i)?.shift(); t && this.running && !this.locked; t = this.turns.get(i)?.shift()) {
          if (t.delta) await this.applyTurn(i, t);
          this.dirty = true; this.tick();
        }
      } finally { this.turning.delete(i); }
    })());
  }

  private async applyTurn(i: number, t: Turn): Promise<void> {
    const slot = CTL.dial + i, a = this.store.getButton(t.pid, slot)?.action; if (!a) return;
    if (a.type === 'plugin') {
      const r = await this.opts.host?.pluginDial(t.pid, slot, { t: 'rotate', ticks: t.delta, held: t.held });
      if (r && !r[0]) this.toast({ kind: 'zone', i }, t.pid, { text: tr(r[1]), err: true });
      return;
    }
    const before = this.store.cfg.current, r = await turn(this.store, t.pid, slot, t.delta, t.held, this.ws.display);
    if (this.store.cfg.current !== before) return;   // trocou de página: a própria tela mostra
    if (r.err) { this.toast({ kind: 'zone', i }, t.pid, { text: tr(r.err), err: true }); return; }
    if (r.level === undefined && !r.text) return;
    const info = { ...(r.level === undefined ? {} : { level: r.level }), ...(r.text ? { text: r.text } : {}) };
    this.levels.set(`${t.pid}:${i}`, { ...info, until: this.now() + TOAST_MS });
    if (r.level === undefined) return;   // sem nível para mostrar (só "deu certo"): nada de aviso
    const label = this.store.getButton(t.pid, slot)?.label ?? '';
    this.toast({ kind: 'zone', i }, t.pid, { text: r.text || `${label ? label + ' ' : ''}${Math.round(r.level / 10)}%`, level: r.level });
  }

  // ---------- saída ----------
  private tick(): void {
    if (!this.running) return;
    if (this.locked) { this.lockedTick(); return; }
    const now = this.now(), disp = this.ws.display!.get(), dkey = JSON.stringify(disp);
    if (dkey !== this.lastDisplay) {
      const first = !this.lastDisplay; this.lastDisplay = dkey; this.dirty = true;
      if (this.asleep) { this.lastInput = now; this.wake(); return; }
      if (!first) this.lastInput = now;
      this.safe(this.device.setBrightness(disp.brightness));
    }
    if (!this.asleep && disp.sleepMin > 0 && now - this.lastInput >= disp.sleepMin * 60_000) { this.releaseAll(); this.sleep(); return; }   // ainda "apertado" depois disso tudo = soltar perdido
    if (this.asleep || this.job) return;
    for (const [k, t] of this.toasts) if (t.until <= now) { this.toasts.delete(k); this.dirty = true; }
    for (const [k, t] of this.levels) if (t.until <= now) { this.levels.delete(k); this.dirty = true; }
    const sig = this.signature();
    if (this.dirty || sig !== this.lastSig) this.run(() => this.paint(sig));
    else if (this.anims.size) this.run(() => this.animate());
  }

  private safe(p: Promise<void>): void { this.track(p); }
  private run(fn: () => Promise<void>): void {
    const job: Promise<void> = fn().catch((e) => { this.hashes.clear(); console.error('[n4] desenho', e instanceof Error ? e.message : e); }).finally(() => { if (this.job === job) this.job = null; });
    this.job = job;
  }

  private sleep(): void {
    this.asleep = true; this.toasts.clear(); this.lastLeds = '';
    // LEDs e sono entram na fila juntos: um toque no meio não pode deixar o aparelho dormindo com o runtime acordado
    this.track((async () => { await this.job; if (!this.asleep) return; await Promise.all([this.device.setLeds([null, null, null, null], 0), this.device.sleep()]); })());
  }

  private wake(): void {
    this.asleep = false; this.lastLeds = ''; this.dirty = true;   // as imagens não mudaram: o driver as reenvia; aqui só vai o que mudou enquanto dormia
    this.track((async () => { await this.device.wake(); await this.device.setBrightness(this.ws.display!.get().brightness); this.tick(); })());
  }

  /** O que está em cada tela agora. */
  private shown(): Shown[] {
    const pid = this.store.cfg.current;
    return SURFACES.map((s) => {
      if (s.kind === 'zone') return { s, pid, slot: CTL.zone + s.i };
      const src = this.store.boardSource(s.i);
      return src ? { s, pid: src.pid, slot: src.slot } : { s, pid: null, slot: keySlot(s.i) };
    });
  }

  private signature(): string {
    const st = this.store, out: unknown[] = [st.cfg.rev, st.cfg.current, this.lastDisplay];
    const add = (pid: number, slot: number) => {
      const b = st.view(pid, slot); if (!b) return;
      const k = `${pid}:${slot}`;
      out.push(k, st.revOf({ pid, slot }), sliderVer.get(k) ?? 0, levelOf(k), b.action ? stateTag(b.action) : '', b.action?.type === 'plugin' ? hooks.pluginVersion?.(b) ?? 0 : 0, b.dots?.[0] ?? '', noticeOf(pid, slot)?.seq ?? 0);
    };
    for (const v of this.shown()) if (v.pid !== null) add(v.pid, v.slot);
    for (let i = 0; i < 4; i++) { add(st.cfg.current, CTL.dial + i); add(st.cfg.current, CTL.dialPress + i); }
    return out.join('|');
  }

  private toastFor(v: Shown): Toast | undefined {
    const t = this.toasts.get(keyOf(v.s)); if (t && t.pid === v.pid) return t;
    return v.pid === null ? undefined : noticeOf(v.pid, v.slot);
  }

  private async paint(sig: string): Promise<void> {
    this.dirty = false; this.lastSig = sig;
    const out: { s: Surface; rgba: Rgba; hash: string }[] = [], animated = new Set<string>();
    const bg = bgOf(this.store, this.store.cfg.current), area = bg?.area ?? 'full', src = bg ? await bgSource(bg.file) : null;
    const key = src ? `${src.file}:${area}` : '';
    const changed = key !== (this.back?.key ?? '');
    if (changed) { this.back = src ? { key, src, area, idx: -1, frames: new Map() } : null; this.bgStart = this.now(); }
    for (const v of this.shown()) {
      const k = keyOf(v.s), toast = this.toastFor(v), over = !!this.back && !!n4Rect(v.s, area);
      let rgba: Rgba;
      try {
        const anim = v.pid === null ? null : await this.animFor(v.s, v.pid, v.slot);
        if (anim) { anim.toast = toast; anim.over = over; anim.cache.clear(); animated.add(k); rgba = this.frameOf(anim); }
        else {
          let cv;
          if (v.pid === null) { cv = createCanvas(112, 112); if (!over) { const o = cv.getContext('2d'); o.fillStyle = BG; o.fillRect(0, 0, 112, 112); } }
          else {
            const info: KnobInfo = v.s.kind === 'zone' ? { ...this.levels.get(`${v.pid}:${v.s.i}`) } : {};
            cv = await renderSurface(this.store, v.pid, v.slot, info, over ? createCanvas(v.s.kind === 'key' ? 112 : 176, 112) : null);
          }
          if (toast) drawToast(cv, toast);
          rgba = { w: cv.width, h: cv.height, data: cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, ...(over ? { alpha: true } : {}) };
        }
      } catch (e) { console.error(`[n4] não desenhou ${k}:`, e instanceof Error ? e.message : e); continue; }
      const hash = crypto.createHash('sha1').update(rgba.data).digest('base64');
      if (changed || this.hashes.get(k) !== hash) out.push({ s: v.s, rgba, hash });
    }
    for (const k of [...this.anims.keys()]) if (!animated.has(k)) this.anims.delete(k);
    this.bgClock();
    if (!this.running || this.asleep || this.locked) return;
    if (changed && !this.back) await this.device.setBackground(null);
    for (const x of out) { await this.device.setImage(x.s, x.rgba); this.hashes.set(keyOf(x.s), x.hash); }
    await this.paintLeds();
    if (out.length) await this.device.commit();
    if (changed && this.back) await this.bgFrame();   // depois das imagens: o fundo entra atrás delas
  }

  private async paintLeds(): Promise<void> {
    const st = this.store, pid = st.cfg.current;
    const colors = [0, 1, 2, 3].map((i) => {
      const dial = st.getButton(pid, CTL.dial + i), dp = st.getButton(pid, CTL.dialPress + i);
      if (!dial?.action && !dp?.action) return null;
      const state = stateOf(dp?.action) ?? stateOf(dial?.action);
      if (state === 'alert') return ALERT;
      const c = rgbOf(dial?.color) ?? ACCENT;
      return state === 'off' ? (c >> 2) & 0x3f3f3f : c;
    });
    const led = this.ws.display!.get().led, key = `${colors.join()}:${led}`;
    if (key === this.lastLeds) return;
    await this.device.setLeds(colors, led); this.lastLeds = key;
  }

  // ---------- fundo do aparelho ----------
  /** Liga o relógio dos quadros só enquanto há fundo animado. */
  private bgClock(): void {
    if (this.running && this.back && this.back.src.delays.length > 1) {
      if (this.bgTimer) return;
      this.bgTimer = this.timers.setInterval(() => { if (this.running && !this.asleep && !this.bgBusy) this.safe(this.bgFrame()); }, BG_MS);
      (this.bgTimer as { unref?: () => void }).unref?.();
    } else if (this.bgTimer) { this.timers.clearInterval(this.bgTimer); this.bgTimer = undefined; }
  }
  /** Manda o quadro da vez. Só o fundo viaja: os ícones ficam no aparelho. Não passa por `job`, para não atrasar toque nem redesenho. */
  private async bgFrame(): Promise<void> {
    const b = this.back; if (!b || this.bgBusy) return;
    const idx = b.src.delays.length > 1 ? frameAt(b.src, this.now() - this.bgStart) : 0;
    if (idx === b.idx) return;
    this.bgBusy = true;
    try {
      let jpeg = b.frames.get(idx);
      if (!jpeg) { jpeg = await encodeBackground(n4Screen(await b.src.frame(idx), b.area)); b.frames.set(idx, jpeg); }
      if (this.back !== b || !this.running || this.asleep) return;
      b.idx = idx; await this.device.setBackground(jpeg);
    } catch (e) { console.error('[n4] fundo', e instanceof Error ? e.message : e); this.back = null; this.bgClock(); }
    finally { this.bgBusy = false; }
  }

  // ---------- GIFs animados ----------
  private async animFor(s: Surface, pid: number, slot: number): Promise<Anim | null> {
    if (s.kind === 'zone' && showsKnob(this.store, pid, slot)) return null;
    const b = this.store.view(pid, slot); if (!b) return null;
    let src: { gif: GifFrames; sig: string } | null = null, upload = false;
    if (b.image) { if (/\.gif$/i.test(b.image)) { src = await this.uploadGif(path.join(UPLOADS, b.image), pid, slot); upload = true; } }
    else if (b.action?.type === 'plugin') { const a = hooks.pluginAnim?.(b); if (a) src = { gif: a.gif, sig: `plugin:${String(b.action.actionid)}:${a.ver}` }; }
    if (!src || src.gif.frames.length < 2) return null;
    const sig = `${pid}:${slot}:${src.sig}`, key = keyOf(s), old = this.anims.get(key);
    if (old?.sig === sig) return old;
    const { idx, delay } = pickFrames(src.gif.frames.map((f) => f.delay), { minDelay: ANIM_MIN_DELAY, maxFrames: ANIM_MAX_FRAMES, maxBytes: Infinity });
    const anim: Anim = { sig, gif: src.gif, upload, idx, delay, frame: 0, next: this.now() + delay[0]!, cache: new Map(), pid, slot, s };
    this.anims.set(key, anim); return anim;
  }

  /** GIF enviado: decodificado fora da linha principal. Se demorar, o botão fica parado e é redesenhado quando ficar pronto. */
  private async uploadGif(file: string, pid: number, slot: number): Promise<{ gif: GifFrames; sig: string } | null> {
    let mtime: number; try { mtime = fs.statSync(file).mtimeMs; } catch { return null; }
    const sig = `${file}:${mtime}`, box = this.store.boxOf(pid, slot), side = sideFor(box.w, box.h);
    let gif = gifReady(sig, side);
    if (gif === undefined) {
      const later = gifLater(sig, side, () => fs.readFileSync(file));
      await gifSettle([later], 500);
      gif = gifReady(sig, side);
      if (gif === undefined) void later.then(() => { this.dirty = true; });
    }
    return gif ? { gif, sig } : null;
  }

  private frameOf(a: Anim): Rgba {
    const hit = a.cache.get(a.frame); if (hit) return hit;
    const { w: W, h: H } = this.store.boxOf(a.pid, a.slot), cv = createCanvas(W, H), o = cv.getContext('2d');
    if (!a.over) { o.fillStyle = BG; o.fillRect(0, 0, W, H); }
    const src = toCanvas({ w: a.gif.w, h: a.gif.h, data: a.gif.frames[a.idx[a.frame]!]!.rgba });
    const bb = this.store.view(a.pid, a.slot)!, named = !!displayLabel(bb, (id) => this.store.getPage(id)?.name), s = Math.min(W / a.gif.w, H / a.gif.h);
    const p = a.upload ? { x: (W - a.gif.w * s) / 2, y: (H - a.gif.h * s) / 2, w: a.gif.w * s, h: a.gif.h * s } : iconPlace(a.gif.w, a.gif.h, W, H, named ? barFor(bb, this.store.boxOf(a.pid, a.slot)) : 0, bb.labelPos === 'top');
    o.drawImage(src, p.x, p.y, p.w, p.h);
    drawStateDot(o, this.store, a.pid, a.slot, W, H, a.over);
    const car = this.store.view(a.pid, a.slot); if (car?.dots) drawDots(o, car.dots, W, H, car.labelPos === 'top');
    drawLabel(o, this.store, a.pid, a.slot, 1, a.over);
    if (a.toast) drawToast(cv, a.toast, a.over);
    const rgba = { w: W, h: H, data: o.getImageData(0, 0, W, H).data, ...(a.over ? { alpha: true } : {}) };
    a.cache.set(a.frame, rgba); return rgba;
  }

  /** Avança os GIFs (poucos quadros por volta; se o aparelho está ocupado, a volta é pulada). */
  private async animate(): Promise<void> {
    const now = this.now(), due = [...this.anims.values()].filter((a) => a.next <= now + TICK_MS / 2);
    if (!due.length) return;
    const start = this.animTurn % due.length, pick = [...due.slice(start), ...due.slice(0, start)].slice(0, ANIM_PER_TICK);
    this.animTurn += pick.length;
    for (const a of pick) {
      if (!this.running || this.asleep || this.locked || this.dirty) break;
      a.frame = (a.frame + 1) % a.idx.length; a.next = Math.max(a.next + a.delay[a.frame]!, now);   // o laço anda em passos de TICK_MS: compensa para manter o ritmo do GIF
      await this.device.setImage(a.s, this.frameOf(a)); this.hashes.delete(keyOf(a.s));
    }
    await this.device.commit();
  }
}
