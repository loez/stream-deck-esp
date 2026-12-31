// Comportamento do D200/D200H: teclas do aparelho -> ações; configuração -> imagens. Sem HTTP.
// Cada envio é um ZIP com o que mudou: as mudanças são juntadas (um commit por volta, no máximo um a cada COMMIT_MS) e a animação de GIF tem limites próprios (anim.ts).
import crypto from 'node:crypto';
import { press } from '../press.ts';
import { bindDisplay } from '../dial.ts';
import { levelOf, sliderVer } from '../slider.ts';
import { isTimer } from '../timers.ts';
import { stateTag } from '../state.ts';
import { hooks } from '../hooks.ts';
import type { Result } from '../hooks.ts';
import { toastFor } from '../actions.ts';
import { noticeOf } from '../notices.ts';
import { d200Slot } from '../layout.ts';
import { holdButton } from '../items.ts';
import type { Button } from '../config.ts';
import { renderSurface } from './surface.ts';
import { animOf, animFrame, ANIM_KEYS, ANIM_MS, ANIM_FRAME_BYTES } from './anim.ts';
import type { Anim } from './anim.ts';
import { getSaver, saverFrame, composeSaver, cut, d200Rect, D200_VIEW } from '../screensaver.ts';
import type { SaverFrame, SaverPrefs } from '../screensaver.ts';
import type { Toast } from './surface.ts';
import type { Workspace } from '../workspaces.ts';
import type { PluginApi, Timers } from '../n4/types.ts';
import { D200_TILES } from './types.ts';
import type { D200Device, D200Event, Rgba } from './types.ts';

export type RuntimeOpts = { host: PluginApi | null; now?: () => number; timers?: Timers };
export const HOLD_MS = 600, TICK_MS = 100, COMMIT_MS = 200, TOAST_MS = 1500;
const RETRY_MS = 2000;   // envio que falhou: tenta de novo depois disto
const QUIET_MS = 400;    // depois de um toque a animação espera: o envio da resposta vem primeiro

type Timer = ReturnType<typeof setTimeout>;
type KeyHeld = { pid: number; slot: number; plugin: boolean; fired: boolean; timer?: Timer; release?: () => void; car?: Button };
type Shown = { i: number; pid: number; slot: number };

export class Runtime {
  readonly ws: Workspace; readonly device: D200Device; readonly opts: RuntimeOpts;
  private now: () => number;
  private timers: Timers;
  private running = false;
  private interval?: ReturnType<typeof setInterval>;
  private keys = new Map<number, KeyHeld>();
  private pending = new Set<Promise<unknown>>();
  private toasts = new Map<number, Toast & { pid: number; until: number }>();
  private hashes = new Map<number, string>();
  private lastSig = '';
  private lastDisplay = '';
  private lastPaint = 0;
  private retryAt = 0;
  private dirty = true;
  private job: Promise<void> | null = null;
  private lastInput = 0;
  private asleep = false;
  private locked = false;
  private lockedAt = 0;
  private saverKey = '';
  private saverLight = -1;
  private anims = new Map<number, Anim>();
  private animAt = 0;

  constructor(ws: Workspace, device: D200Device, opts: RuntimeOpts) {
    this.ws = ws; this.device = device; this.opts = opts;
    bindDisplay(ws.store, ws.display!);
    this.now = opts.now ?? (() => Date.now());
    this.timers = opts.timers ?? { setTimeout, clearTimeout, setInterval, clearInterval };
  }

  /** Liga os eventos e o laço de desenho; pinta tudo. */
  start(): void {
    if (this.running) return;
    this.running = true; this.lastInput = this.now(); this.dirty = true;
    this.device.on((e) => { if (this.running) { try { this.input(e); } catch (err) { console.error('[d200] entrada', err); } } });
    this.interval = this.timers.setInterval(() => this.tick(), TICK_MS); (this.interval as { unref?: () => void })?.unref?.();
    this.tick();
  }

  /** Para os temporizadores (não fecha o aparelho: quem abriu fecha). */
  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    this.timers.clearInterval(this.interval);
    this.releaseAll();
    if (this.job) { let t: Timer | undefined; await Promise.race([this.job, new Promise<void>((r) => { t = setTimeout(r, 500); })]); clearTimeout(t); }   // aparelho travado não segura a saída
  }

  /** Espera o que está em andamento (entradas e desenho) terminar: para testes. */
  async flush(): Promise<void> {
    for (;;) {
      if (this.pending.size) { await Promise.allSettled([...this.pending]); continue; }
      if (this.job) { await this.job; continue; }
      this.lastPaint = 0; this.tick();
      if (!this.job && !this.pending.size) return;
    }
  }

  /** Computador bloqueado: apaga SEM soltar o aparelho (solto, ele acende a tela dele com o teclado próprio), ou mostra o screensaver; as teclas são ignoradas, sem acordar. */
  setLocked(on: boolean): void {
    if (on === this.locked) return;
    this.locked = on;
    this.saverKey = ''; this.saverLight = -1;
    if (on) { this.lockedAt = this.now(); this.releaseAll(); this.toasts.clear(); this.lockedTick(); }
    else { this.lastInput = this.now(); this.hashes.clear(); this.wake(); }   // tudo é reenviado: nenhuma tecla fica com a imagem do screensaver
  }

  private lockedTick(): void {
    const p = getSaver('d200'), f = saverFrame(p, this.lockedAt, this.now());
    if (p.mode !== 'screensaver' || f.expired) { if (!this.asleep) this.sleep(); return; }
    if (!this.running || this.job || this.now() < this.retryAt) return;
    if (f.key === this.saverKey && p.brightness === this.saverLight && !this.asleep) return;
    const job: Promise<void> = this.saverPaint(p, f).catch((e) => {
      this.hashes.clear(); this.saverKey = ''; this.retryAt = this.now() + RETRY_MS; console.error('[d200] screensaver', e instanceof Error ? e.message : e);
    }).finally(() => {
      if (this.job === job) this.job = null;
      if (!this.locked && this.running) { this.hashes.clear(); this.dirty = true; this.track(this.device.setBrightness(this.ws.display!.get().brightness)); }   // desbloqueou no meio: redesenha por cima
    });
    this.job = job;
  }

  private async saverPaint(p: SaverPrefs, f: SaverFrame): Promise<void> {
    this.saverKey = f.key;
    const scene = await composeSaver('d200', D200_VIEW.w, D200_VIEW.h, p, f), out: { i: number; rgba: Rgba; hash: string }[] = [];
    for (let i = 0; i < D200_TILES; i++) {
      const cv = cut(scene, d200Rect(i)), rgba = { w: cv.width, h: cv.height, data: cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data };
      const hash = crypto.createHash('sha1').update(rgba.data).digest('base64');
      if (this.hashes.get(i) !== hash) out.push({ i, rgba, hash });
    }
    if (!this.running || !this.locked) return;
    for (const x of out) { if (!this.locked) return; await this.device.setImage(x.i, x.rgba); }
    if (!this.locked) return;
    if (p.brightness !== this.saverLight) { this.saverLight = p.brightness; await this.device.setBrightness(p.brightness); }
    if (this.asleep) { this.asleep = false; await this.device.wake(); }   // as imagens já trocadas: o driver as envia antes de acender
    else if (out.length) await this.device.commit();
    for (const x of out) this.hashes.set(x.i, x.hash);
  }

  // ---------- entradas ----------
  private get store() { return this.ws.store; }
  private clear(t: Timer | undefined): void { if (t !== undefined) this.timers.clearTimeout(t); }
  private track(p: Promise<unknown>): void {
    const q = p.catch((e) => console.error('[d200]', e)).finally(() => this.pending.delete(q)); this.pending.add(q);
  }
  /** Solta o que ficou apertado SEM executar ação nenhuma. */
  private releaseAll(): void {
    for (const k of this.keys.values()) { this.clear(k.timer); this.freeCar(k); k.release?.(); if (k.plugin) this.opts.host?.pluginKey(k.pid, k.slot, false, true); }
    this.keys.clear();
  }

  private input(e: D200Event): void {
    if (this.locked) return;
    this.lastInput = this.now();
    if (this.asleep) { if (e.down) this.wake(); return; }   // o toque que acorda não vira ação
    if (!Number.isInteger(e.i) || e.i < 0 || e.i >= D200_TILES) return;
    if (e.down) this.keyDown(e.i); else this.keyUp(e.i);
  }

  private press(pid: number, slot: number, hold: boolean, i: number, held?: KeyHeld): void {
    this.track((async () => {
      const onRelease = held && ((up: () => void) => { if (this.keys.get(i) === held) held.release = up; else up(); });
      const r = await press(this.store, pid, slot, { hold, index: i, ...(onRelease ? { onRelease } : {}) });
      const b = this.store.view(pid, slot), said = r.msg !== 'ok' && (hold && b?.alt ? b.alt : b?.action)?.type === 'plugin';   // o plugin mandou um toast
      if ((!r.ok || said) && r.toast) this.toast(i, pid, { text: r.toast, err: !r.ok });   // fora isso, a tela só avisa o que deu errado
      this.dirty = true; this.tick();
    })());
  }

  private toast(i: number, pid: number, t: Toast): void {
    this.toasts.set(i, { ...t, pid: this.store.boardSource(i)?.pid ?? pid, until: this.now() + TOAST_MS }); this.dirty = true;   // a tela agora pode ser outra (pasta que volta sozinha)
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
    else if (b.alt || b.car || isTimer(b.action)) k.timer = this.timers.setTimeout(() => { k.fired = true; this.press(k.pid, k.slot, true, i, k); }, HOLD_MS);
    else { k.fired = true; this.press(k.pid, k.slot, false, i, k); }   // sem ação de segurar não há o que esperar: age já no aperto
  }

  private keyUp(i: number): void {
    const k = this.keys.get(i); if (!k) return;
    this.keys.delete(i); this.clear(k.timer); this.freeCar(k); k.release?.();   // "Executar comando": o que roda ao soltar
    if (k.plugin) {
      const host = this.opts.host!;
      host.pluginKey(k.pid, k.slot, false);
      const answer = host.pluginPress(k.pid, k.slot);   // logo depois do soltar: devolve o aviso do plugin sem repetir o `run`
      this.track((async () => { const r = await answer; this.pluginDone(i, k.pid, k.slot, r); })());
    } else if (!k.fired) this.press(k.pid, k.slot, false, i);
  }

  /** Resposta de um plugin: o erro e o toast dele viram aviso; deu certo numa subpasta "autoBack", volta à página de origem. */
  private pluginDone(i: number, pid: number, slot: number, [ok, msg]: Result): void {
    const here = this.store.getPage(pid);
    if (ok && here?.autoBack && here.parent !== undefined && this.store.getPage(here.parent) && this.store.cfg.current === pid) this.store.switchTo(here.parent, false);
    if ((!ok || msg !== 'ok') && this.store.getButton(pid, slot)) this.toast(i, pid, { text: toastFor(this.store, pid, slot, ok, msg), err: !ok });
    this.dirty = true; this.tick();
  }

  // ---------- saída ----------
  private tick(): void {
    if (!this.running) return;
    if (this.locked) { this.lockedTick(); return; }
    const now = this.now(), disp = this.ws.display!.get(), dkey = `${disp.brightness}:${disp.sleepMin}`;
    if (dkey !== this.lastDisplay) {
      const first = !this.lastDisplay; this.lastDisplay = dkey;
      if (this.asleep) { this.lastInput = now; this.wake(); return; }
      if (!first) this.lastInput = now;
      this.track(this.device.setBrightness(disp.brightness));
    }
    if (!this.asleep && disp.sleepMin > 0 && now - this.lastInput >= disp.sleepMin * 60_000) { this.releaseAll(); this.sleep(); return; }
    if (this.asleep || this.job) return;
    for (const [i, t] of this.toasts) if (t.until <= now) { this.toasts.delete(i); this.dirty = true; }
    if (now < this.retryAt || (this.lastPaint && now - this.lastPaint < COMMIT_MS)) return;   // junta as mudanças antes de enviar
    const sig = this.signature();
    if (!this.dirty && sig === this.lastSig) return this.animTick(now);
    this.lastPaint = now;
    this.run(this.paint(sig));
  }

  /** Um envio por vez (desenho ou quadro de animação). */
  private run(work: Promise<void>): void {
    const job: Promise<void> = work.catch((e) => {
      this.hashes.clear(); this.dirty = true; this.retryAt = this.now() + RETRY_MS; console.error('[d200] desenho', e instanceof Error ? e.message : e);
    }).finally(() => { if (this.job === job) this.job = null; });
    this.job = job;
  }

  private animTick(now: number): void {
    if (now < this.animAt || this.keys.size || now - this.lastInput < QUIET_MS) return;
    const due = [...this.anims].filter(([, a]) => a.next <= now + TICK_MS / 2);
    if (due.length) this.run(this.animate(now, due));
  }

  /** Avança os GIFs que venceram, num envio só. Se o aparelho estiver lento, o próximo espera o dobro do que este levou. */
  private async animate(now: number, due: [number, Anim][]): Promise<void> {
    const out: { i: number; hash: string }[] = [], started = Date.now();
    for (const [i, a] of due) {
      if (!this.running || this.asleep || this.locked || this.dirty) return;
      a.frame = (a.frame + 1) % a.idx.length; a.next = Math.max(a.next + a.delay[a.frame]!, now);
      const rgba = await animFrame(this.store, a, this.toastOf(i, a.pid)), hash = crypto.createHash('sha1').update(rgba.data).digest('base64');
      if (this.hashes.get(i) === hash) continue;
      await this.device.setImage(i, rgba, { maxBytes: ANIM_FRAME_BYTES }); out.push({ i, hash });
    }
    if (out.length && this.running && !this.asleep && !this.locked) { await this.device.commit(); for (const x of out) this.hashes.set(x.i, x.hash); }
    this.animAt = now + Math.max(ANIM_MS, 2 * (Date.now() - started));
  }

  private toastOf(i: number, pid: number): Toast | undefined {
    const t = this.toasts.get(i); if (t && t.pid === pid) return t;
    return noticeOf(pid, this.store.boardSource(i)?.slot ?? d200Slot(i));
  }

  private sleep(): void {
    this.asleep = true; this.toasts.clear();
    this.track((async () => { await this.job; if (this.asleep) await this.device.sleep(); })());
  }

  private wake(): void {
    this.asleep = false; this.dirty = true; this.lastPaint = 0;   // o driver reenvia o que estava na tela; aqui só vai o que mudou enquanto dormia
    this.track((async () => { await this.device.wake(); await this.device.setBrightness(this.ws.display!.get().brightness); this.tick(); })());
  }

  /** O que está em cada tecla agora. */
  private shown(): Shown[] {
    const pid = this.store.cfg.current;
    return Array.from({ length: D200_TILES }, (_, i) => { const src = this.store.boardSource(i); return { i, pid: src?.pid ?? pid, slot: src?.slot ?? d200Slot(i) }; });
  }

  private signature(): string {
    const st = this.store, out: unknown[] = [st.cfg.rev, st.cfg.current];
    for (const { pid, slot } of this.shown()) {
      const b = st.view(pid, slot); if (!b) continue;
      const k = `${pid}:${slot}`;
      out.push(k, st.revOf({ pid, slot }), sliderVer.get(k) ?? 0, levelOf(k), b.action ? stateTag(b.action) : '', b.action?.type === 'plugin' ? hooks.pluginVersion?.(b) ?? 0 : 0, b.dots?.[0] ?? '', noticeOf(pid, slot)?.seq ?? 0);
    }
    return out.join('|');
  }

  private async paint(sig: string): Promise<void> {
    this.dirty = false; this.lastSig = sig;
    const out: { i: number; rgba: Rgba; hash: string; anim: boolean }[] = [], anims = new Map<number, Anim>();
    for (const v of this.shown()) {
      let rgba: Rgba, anim: Anim | null = null;
      try {
        if (anims.size < ANIM_KEYS) anim = await animOf(this.store, v.pid, v.slot, this.now(), this.anims.get(v.i), () => { this.dirty = true; });
        if (anim) { anims.set(v.i, anim); rgba = await animFrame(this.store, anim, this.toastOf(v.i, v.pid)); }
        else {
          const cv = await renderSurface(this.store, v.pid, v.slot, this.toastOf(v.i, v.pid));
          rgba = { w: cv.width, h: cv.height, data: cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data };
        }
      } catch (e) { console.error(`[d200] não desenhou a tecla ${v.i}:`, e instanceof Error ? e.message : e); continue; }
      const hash = crypto.createHash('sha1').update(rgba.data).digest('base64');
      if (this.hashes.get(v.i) !== hash) out.push({ i: v.i, rgba, hash, anim: !!anim });
    }
    this.anims = anims;
    if (!this.running || this.asleep || this.locked || !out.length) { if (this.asleep) this.dirty = true; return; }
    for (const x of out) await this.device.setImage(x.i, x.rgba, x.anim ? { maxBytes: ANIM_FRAME_BYTES } : undefined);
    await this.device.commit();
    for (const x of out) this.hashes.set(x.i, x.hash);
  }
}
