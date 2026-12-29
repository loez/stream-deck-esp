// N4Driver: DeckDevice sobre um HidTransport. Toda escrita passa por UMA fila: cabeçalho + blocos de uma imagem nunca são intercalados com keepalive, LEDs ou outra imagem.
import * as P from './protocol.ts';
import type { DeckDevice, DeviceEvent, HidTransport, Rgba, Surface } from './types.ts';

export type DriverOpts = {
  serial?: string;
  keepaliveMs?: number;    // 10 s (sem isso o aparelho reinicia/apaga)
  brightness?: number;     // brilho usado na abertura
  releaseMs?: number;      // firmware sem "soltar" no knob: o driver gera o evento depois deste tempo
  writeTimeoutMs?: number;
  closeTimeoutMs?: number;
  now?: () => number;      // testes: relógio (detecção de suspensão do computador)
};
type Job = { key: string | null; run: () => Promise<void>; done: (() => void)[] };

class N4Driver implements DeckDevice {
  readonly info: { model: string; serial: string; firmware: string };
  private readonly t: HidTransport;
  private readonly o: DriverOpts;
  private queue: Job[] = [];
  private busy = false;
  private dead = false;
  private closing = false;
  private notified = false;
  private error: Error | null = null;
  private images = new Map<string, { id: number; jpeg: Buffer }>();   // o que deve estar na tela (reenviado ao acordar)
  private bg: Buffer | null = null;   // fundo que deve estar na tela
  private clearedAsleep = false;
  private light: number;
  private leds: { colors: (number | null)[]; brightness: number } | null = null;
  private asleep = false;
  private timer: NodeJS.Timeout | null = null;
  private lastTick = 0;
  private events: ((e: DeviceEvent) => void)[] = [];
  private closes: (() => void)[] = [];
  private dialDown = [false, false, false, false];
  private synthesized = [false, false, false, false];
  private releaseTimers: (NodeJS.Timeout | null)[] = [null, null, null, null];
  private releaseSeen = false;

  constructor(t: HidTransport, o: DriverOpts) {
    this.t = t; this.o = o; this.light = o.brightness ?? 50;
    this.info = { model: 'N4 Pro', serial: o.serial ?? '', firmware: '' };   // o protocolo não informa o firmware
    t.onReport((r) => this.onReport(r));
    t.onClose((err) => this.die(err ?? new Error('desconectado')));
  }

  async init(): Promise<void> {
    await this.enqueue(async () => {
      await this.send(P.wakeScreen());
      await this.send(P.brightness(this.light));
      await this.send(P.clearSurface(P.ALL_IDS));
      await this.send(P.commit());
    });
    if (this.dead) throw this.error ?? new Error('o aparelho não respondeu');
    const now = this.o.now ?? Date.now, every = this.o.keepaliveMs ?? 10_000;
    this.lastTick = now();
    this.timer = setInterval(() => {
      const t = now(), gap = t - this.lastTick; this.lastTick = t;
      // Buraco grande entre dois ciclos = o computador dormiu: o conteúdo (volátil) pode ter se perdido.
      if (gap > every * 2.5 && !this.asleep) void this.enqueue(() => this.restore(false), 'restore');
      else void this.enqueue(() => this.send(P.keepalive()), 'keepalive');   // só CONNECT, como o app oficial
    }, every);
    this.timer.unref?.();
  }

  // ---------- fila ----------
  private enqueue(run: () => Promise<void>, key: string | null = null, toEnd = false): Promise<void> {
    if (this.dead || this.closing) return Promise.resolve();
    return new Promise((resolve) => {
      const i = key === null ? -1 : this.queue.findIndex((j) => j.key === key);
      if (i < 0) this.queue.push({ key, run, done: [resolve] });
      else {   // ainda não começou: só a versão mais nova é enviada
        const job = this.queue[i]!; job.run = run; job.done.push(resolve);
        if (toEnd) { this.queue.splice(i, 1); this.queue.push(job); }
      }
      void this.pump();
    });
  }
  private async pump(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    for (let job = this.queue.shift(); job; job = this.queue.shift()) {
      try { if (!this.dead) await job.run(); } catch (e) { this.die(e as Error); }
      for (const f of job.done) f();
    }
    this.busy = false;
  }
  private drop(match: (key: string) => boolean): void {
    this.queue = this.queue.filter((j) => { if (j.key === null || !match(j.key)) return true; for (const f of j.done) f(); return false; });
  }
  private async raw(report: Buffer): Promise<void> {
    if (this.dead) throw new Error('aparelho fechado');
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([this.t.write(report), new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('tempo esgotado ao escrever no aparelho')), this.o.writeTimeoutMs ?? 5000); })]);
    } finally { clearTimeout(timer); }
  }
  /** Comando: só o que está na lista branca. */
  private send(report: Buffer): Promise<void> { P.assertAllowed(report); return this.raw(report); }
  private async sendImage(img: { id: number; jpeg: Buffer }): Promise<void> {
    const { header, chunks } = P.imageReports(img.id, img.jpeg);
    await this.send(header);
    for (const c of chunks) await this.raw(c);   // dados do JPEG anunciado no cabeçalho
  }
  private async sendBackground(jpeg: Buffer): Promise<void> {
    const { header, chunks } = P.backgroundReports(jpeg);
    await this.send(header);
    for (const c of chunks) await this.raw(c);
  }
  /** Quadro preto + BGCLE: tira o fundo sem escrever nada persistente. */
  private async removeBackground(): Promise<void> {
    await this.sendBackground(await P.encodeBackground(null));
    await this.send(P.clearBackground());
  }
  private async sendLeds(): Promise<void> {
    if (!this.leds) return;
    const { colors, brightness } = this.leds;
    // Tudo preto liga a animação arco-íris do firmware: nesse caso só zera o brilho.
    if (brightness <= 0 || !colors.some((c) => c)) return this.send(P.ledBrightness(0));
    await this.send(P.ledColors(colors));
    await this.send(P.ledBrightness(brightness));
  }
  /** Refaz a sessão e reenvia tudo (acordar, volta da suspensão). */
  private async restore(clearFirst: boolean): Promise<void> {
    if (this.asleep) return;
    await this.send(P.wakeScreen());
    await this.send(P.brightness(this.light));
    if (clearFirst) await this.send(P.clearSurface(P.ALL_IDS));
    for (const img of [...this.images.values()]) await this.sendImage(img);
    await this.send(P.commit());
    if (this.bg) await this.sendBackground(this.bg);   // depois das imagens: o fundo fica atrás delas
    await this.sendLeds();
  }

  // ---------- DeckDevice ----------
  async setImage(s: Surface, rgba: Rgba): Promise<void> {
    const img = { id: P.imageId(s), jpeg: P.encodeImage(s, rgba) }, key = `img:${img.id}`;
    this.images.set(key, img);
    if (this.asleep) return;
    await this.enqueue(() => this.sendImage(img), key);
  }
  async clear(s?: Surface): Promise<void> {
    const id = s ? P.imageId(s) : P.ALL_IDS;
    if (s) { this.images.delete(`img:${id}`); this.drop((k) => k === `img:${id}`); }
    else { this.images.clear(); this.drop((k) => k.startsWith('img:')); }
    if (this.asleep) { this.clearedAsleep = true; return; }
    await this.enqueue(async () => { await this.send(P.clearSurface(id)); await this.send(P.commit()); });
  }
  async setBackground(jpeg: Buffer | null): Promise<void> {
    if (!jpeg && !this.bg) return;
    this.bg = jpeg;
    if (this.asleep) return;
    await this.enqueue(() => (jpeg ? this.sendBackground(jpeg) : this.removeBackground()), 'bg');   // chave única: quadro atrasado é substituído
  }
  async commit(): Promise<void> { if (!this.asleep) await this.enqueue(() => this.send(P.commit()), 'commit', true); }
  async setBrightness(pct: number): Promise<void> {
    this.light = pct;
    if (!this.asleep) await this.enqueue(() => this.send(P.brightness(pct)), 'light');
  }
  async setLeds(colors: (number | null)[], brightness: number): Promise<void> {
    this.leds = { colors: [...colors], brightness };
    if (!this.asleep) await this.enqueue(() => this.sendLeds(), 'leds');
  }
  async sleep(): Promise<void> {
    if (this.asleep) return;
    this.asleep = true;
    this.drop((k) => k !== 'keepalive');
    // Sem HAN: depois dele as entradas podem parar e o toque não acordaria. Apaga LEDs, luz e telas; o keepalive continua.
    await this.enqueue(async () => {
      await this.send(P.ledBrightness(0));
      await this.send(P.brightness(0));
      await this.send(P.clearSurface(P.ALL_IDS));
      await this.send(P.commit());
    });
  }
  async wake(): Promise<void> {
    if (!this.asleep) return;
    this.asleep = false;
    const clear = this.clearedAsleep; this.clearedAsleep = false;
    await this.enqueue(() => this.restore(clear));
  }
  on(fn: (e: DeviceEvent) => void): void { this.events.push(fn); }
  onClose(fn: () => void): void { if (this.notified) queueMicrotask(fn); else this.closes.push(fn); }

  // ---------- entrada ----------
  private emit(e: DeviceEvent): void { for (const f of this.events) { try { f(e); } catch (err) { console.error('[n4] erro ao tratar evento:', err); } } }
  private onReport(r: Buffer): void {
    if (this.dead || this.closing) return;
    const e = P.decodeInput(r);
    if (!e) return;
    if (e.t === 'dialTurn' && this.releaseTimers[e.i]) this.armRelease(e.i);   // girando apertado: ainda está apertado
    if (e.t !== 'dialPress') return this.emit(e);
    const i = e.i;
    if (e.down) {
      this.releaseDial(i);
      this.dialDown[i] = true; this.synthesized[i] = false;
      this.emit(this.releaseSeen ? { ...e, release: true } : e);
      // Enquanto o firmware não provar que manda o "soltar", gera um para o knob não ficar preso.
      if (!this.releaseSeen) this.armRelease(i);
    } else {
      if (!this.synthesized[i] && !this.dialDown[i]) return;
      this.releaseSeen = true; this.synthesized[i] = false;
      this.releaseDial(i);
    }
  }
  private armRelease(i: number): void {
    if (this.releaseTimers[i]) clearTimeout(this.releaseTimers[i]!);
    this.releaseTimers[i] = setTimeout(() => { this.synthesized[i] = true; this.releaseDial(i); }, this.o.releaseMs ?? 500);
    this.releaseTimers[i]!.unref?.();
  }
  private releaseDial(i: number): void {
    if (this.releaseTimers[i]) clearTimeout(this.releaseTimers[i]!);
    this.releaseTimers[i] = null;
    if (!this.dialDown[i]) return;
    this.dialDown[i] = false;
    this.emit(this.synthesized[i] ? { t: 'dialPress', i, down: false, synthetic: true } : { t: 'dialPress', i, down: false });
  }

  // ---------- fim ----------
  private stopTimers(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const t of this.releaseTimers) if (t) clearTimeout(t);
    this.releaseTimers = [null, null, null, null];
  }
  private notify(): void { if (this.notified) return; this.notified = true; for (const f of this.closes) f(); }
  /** Cabo puxado ou erro de escrita: para tudo, sem mais escritas. */
  private die(err: Error): void {
    if (this.dead) return;
    this.dead = true; this.error = err;
    this.stopTimers();
    this.drop(() => true);
    for (const j of this.queue) for (const f of j.done) f();
    this.queue = [];
    void this.t.close().catch(() => {});
    this.notify();
  }
  private closed: Promise<void> | null = null;
  close(): Promise<void> {
    return (this.closed ??= (async () => {
      if (this.dead) return;
      this.stopTimers();
      this.drop(() => true);
      for (const j of this.queue) for (const f of j.done) f();
      this.queue = [];
      const last = this.enqueue(async () => { if (this.bg) await this.removeBackground(); await this.send(P.ledBrightness(0)); await this.send(P.disconnect()); await this.send(P.standby()); });   // CLE DC + HAN, como o app oficial; CLE DC não apaga os LEDs
      this.closing = true;
      let timer: NodeJS.Timeout | undefined;
      const deadline = new Promise<void>((r) => { timer = setTimeout(r, this.o.closeTimeoutMs ?? 500); });
      await Promise.race([last, deadline]);
      this.dead = true;
      await Promise.race([this.t.close().catch(() => {}), deadline]);
      clearTimeout(timer);
      this.notify();
    })());
  }
}

/** Inicializa o aparelho no transporte já aberto (lança se ele não aceitar a abertura). */
export async function openN4(transport: HidTransport, opts: DriverOpts = {}): Promise<DeckDevice> {
  const d = new N4Driver(transport, opts);
  await d.init();
  return d;
}
