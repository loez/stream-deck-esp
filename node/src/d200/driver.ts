// D200Driver: D200Device sobre um HidTransport. Não há envio por tecla: cada commit() vira um ZIP (página inteira ou parcial).
// Toda escrita passa por UMA fila: os relatórios de um ZIP nunca são intercalados com keepalive, brilho ou outro ZIP.
import * as P from './protocol.ts';
import { tr } from '../i18n.ts';
import { buildZip } from './zip.ts';
import { D200_TILES, D200_WIDE } from './types.ts';
import type { D200Device, D200Event, HidTransport, Rgba } from './types.ts';

export type D200Opts = {
  serial?: string;            // do USB, se o aparelho não responder o pedido de informação
  brightness?: number;        // brilho usado na abertura
  asleep?: boolean;           // abre já apagado (replug com o computador bloqueado)
  format?: P.ImageFormat;     // 'png' (padrão) ou 'jpeg'
  partial?: boolean;          // false = nunca mandar 0x000d (cada commit é a página inteira)
  partialMax?: number;        // acima disto (teclas mudadas) vai a página inteira
  maxZipBytes?: number;       // divide a página em 0x0001 + 0x000d (~190 KB é o teto relatado na geração RK)
  maxImageBytes?: number;     // PNG maior que isto vira JPEG
  keepaliveMs?: number;       // 2 s
  drainMs?: number;           // espera pelas respostas antes do 1º ZIP
  zipGapMs?: number;          // intervalo mínimo entre ZIPs
  writeTimeoutMs?: number;
  closeTimeoutMs?: number;
  now?: () => number;         // testes: relógio (detecção de suspensão do computador)
};
type Tile = P.Encoded & { rgba: Rgba };
// O D200H deixa vazia a imagem (tecla ou janela larga) cujo nome ele já recebeu antes: cada ZIP leva um número próprio, que só cresce e
// parte do relógio, para não repetir entre os ZIPs de um mesmo envio, entre reconexões nem entre reinícios do app.
let lastSeq = 0;
const nextSeq = (): string => (lastSeq = Math.max(lastSeq + 1, Date.now())).toString(36);
type Job = { key: string | null; run: () => Promise<void>; done: (() => void)[] };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const WIRE_OVERHEAD = 4000, PER_TILE = 420;   // folga para pad.txt, cabeçalhos do ZIP e o manifest
const black = (i: number): Rgba => { const { w, h } = P.tileSize(i); return { w, h, data: new Uint8ClampedArray(w * h * 4) }; };
let blanks: { key: Tile; wide: Tile } | null = null;
function blank(i: number): Tile {
  if (!blanks) {
    const make = (n: number): Tile => { const rgba = black(n); return { ...P.encodeTile(n, rgba), rgba }; };
    blanks = { key: make(0), wide: make(D200_WIDE) };
  }
  return i === D200_WIDE ? blanks.wide : blanks.key;
}

const FULL_EVERY = 200;   // envios parciais seguidos antes de uma página inteira
class D200Driver implements D200Device {
  readonly info: { model: 'D200' | 'D200H' | 'D200X'; serial: string; firmware: string; hardware: string };
  private readonly t: HidTransport;
  private readonly o: D200Opts;
  private queue: Job[] = [];
  private busy = false;
  private dead = false;
  private closing = false;
  private notified = false;
  private error: Error | null = null;
  private tiles: Tile[] = [];                 // o que deve estar na tela
  private shown: (string | null)[] = [];      // nome do que o aparelho já recebeu
  private needFull = true;
  private light: number;
  private asleep = false;
  private lastZip = 0;
  private lastTick = 0;
  private partials = 0;
  private timer: NodeJS.Timeout | null = null;
  private events: ((e: D200Event) => void)[] = [];
  private closes: (() => void)[] = [];

  constructor(t: HidTransport, o: D200Opts) {
    this.t = t; this.o = o; this.light = o.brightness ?? 50; this.asleep = !!o.asleep;
    this.info = { model: P.modelOf(o.serial ?? ''), serial: o.serial ?? '', firmware: '', hardware: '' };
    for (let i = 0; i < D200_TILES; i++) { this.tiles.push(blank(i)); this.shown.push(null); }
    t.onReport((r) => this.onReport(r));
    t.onClose((err) => this.die(err ?? new Error(tr('desconectado'))));
  }

  async init(): Promise<void> {
    await this.enqueue(() => this.handshake());
    if (this.dead) throw this.error ?? new Error(tr('o aparelho não respondeu'));
    const now = this.o.now ?? Date.now, every = this.o.keepaliveMs ?? 2000;
    this.lastTick = now();
    this.timer = setInterval(() => {
      const t = now(), gap = t - this.lastTick; this.lastTick = t;
      // Buraco grande entre dois ciclos = o computador dormiu: o aparelho voltou à tela dele e não guarda a página.
      // Apagado, o handshake repõe o brilho 0 e render() não envia nada.
      if (gap > Math.max(every * 2.5, 5000)) void this.enqueue(async () => { await this.handshake(); await this.render(true); }, 'restore');
      else void this.enqueue(() => this.send(P.smallWindow()), 'keepalive');
    }, every);
    this.timer.unref?.();
  }
  /** Relógio/keepalive + pedido de informação, espera as respostas (sem isso a geração RK não desenha o 1º ZIP), brilho e estilo. */
  private async handshake(): Promise<void> {
    await this.send(P.smallWindow());
    await this.send(P.getInfo());
    await sleep(this.o.drainMs ?? 250);
    await this.send(P.brightness(this.asleep ? 0 : this.light));
    await this.send(P.standbyOff());
    await this.send(P.labelStyle());
  }

  // ---------- fila ----------
  private enqueue(run: () => Promise<void>, key: string | null = null): Promise<void> {
    if (this.dead || this.closing) return Promise.resolve();
    return new Promise((resolve) => {
      const job = key === null ? undefined : this.queue.find((j) => j.key === key);
      if (job) { job.run = run; job.done.push(resolve); }   // ainda não começou: só a versão mais nova é enviada
      else this.queue.push({ key, run, done: [resolve] });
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
  private dropAll(): void { const q = this.queue; this.queue = []; for (const j of q) for (const f of j.done) f(); }
  private async raw(report: Buffer): Promise<void> {
    if (this.dead) throw new Error(tr('aparelho fechado'));
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([this.t.write(report), new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error(tr('tempo esgotado ao escrever no aparelho'))), this.o.writeTimeoutMs ?? 5000); })]);
    } finally { clearTimeout(timer); }
  }
  /** Comando: só o que está na lista branca. */
  private send(report: Buffer): Promise<void> { P.assertAllowed(report); return this.raw(report); }
  /** false = não deu para montar o ZIP (nada foi escrito; o aparelho segue aberto). */
  private async sendZip(cmd: typeof P.CMD.page | typeof P.CMD.partial, tiles: [number, P.Encoded][]): Promise<boolean> {
    let reports: Buffer[];
    const seq = nextSeq();   // um número por ZIP: imagens iguais dentro dele continuam sendo um arquivo só
    const named = tiles.map(([i, e]): [number, P.Encoded] => [i, { ...e, name: e.name.replace(/\.(\w+)$/, `-${seq}.$1`) }]);
    try { reports = P.zipReports(cmd, buildZip(P.pageEntries(named))); }
    catch (e) { console.error('[d200] página não enviada:', (e as Error).message); return false; }
    const [first, ...rest] = reports;
    const wait = this.lastZip + (this.o.zipGapMs ?? 60) - Date.now();
    if (wait > 0) await sleep(wait);
    await this.send(first!);
    for (const c of rest) await this.raw(c);   // continuação do ZIP anunciado no cabeçalho
    this.lastZip = Date.now();
    return true;
  }

  // ---------- montagem ----------
  private static cost(tiles: [number, P.Encoded][]): number {
    const files = new Map(tiles.map(([, e]) => [e.name, e.data.length]));
    return WIRE_OVERHEAD + tiles.length * PER_TILE + [...files.values()].reduce((a, b) => a + b, 0);
  }
  /** Manda o que mudou. Roda dentro da fila e lê o estado atual, então commits acumulados viram um só envio. */
  private async render(forceFull = false): Promise<void> {
    if (this.asleep) return;
    const partial = this.o.partial !== false, limit = this.o.maxZipBytes ?? 180_000;
    let full = forceFull || this.needFull || this.partials >= FULL_EVERY;   // cada parcial leva nomes novos: de tempos em tempos a página inteira recomeça
    const changed = this.tiles.flatMap((t, i) => (t.name !== this.shown[i] ? [i] : []));
    if (!full && !changed.length) return;
    if (!partial || changed.filter((i) => i !== D200_WIDE).length > (this.o.partialMax ?? 6)) full = true;
    const sent = this.tiles.slice();   // o que este envio leva (setImage durante a escrita fica para o próximo)
    const pick = (i: number): [number, P.Encoded] => [i, sent[i]!];
    const keys = (full ? sent.map((_, i) => i) : changed).filter((i) => i !== D200_WIDE);
    let list: [number, P.Encoded][] = [...keys, D200_WIDE].map(pick);
    if (!partial) {   // sem parcial não há como dividir: baixa a qualidade até caber
      for (const q of P.JPEG_STEPS) {
        if (D200Driver.cost(list) <= limit) break;
        list = list.map(([i]) => [i, P.encodeTile(i, sent[i]!.rgba, 'jpeg', this.o.maxImageBytes, q)]);
      }
      if (!(await this.sendZip(P.CMD.page, list))) return;
    } else {
      const wide = pick(D200_WIDE);   // vai em todo ZIP
      let group: [number, P.Encoded][] = [wide], cmd: typeof P.CMD.page | typeof P.CMD.partial = full ? P.CMD.page : P.CMD.partial;
      for (const i of keys) {
        if (group.length > 1 && D200Driver.cost([...group, pick(i)]) > limit) {
          if (!(await this.sendZip(cmd, group))) return;
          group = [wide]; cmd = P.CMD.partial;
        }
        group.push(pick(i));
      }
      if (!(await this.sendZip(cmd, group))) return;
    }
    for (const i of [...keys, D200_WIDE]) this.shown[i] = sent[i]!.name;
    this.needFull = false;
    this.partials = full ? 0 : this.partials + 1;
  }

  // ---------- D200Device ----------
  async setImage(i: number, rgba: Rgba, o: { maxBytes?: number } = {}): Promise<void> {
    const copy: Rgba = { w: rgba.w, h: rgba.h, data: new Uint8ClampedArray(rgba.data) };
    this.tiles[i] = { ...P.encodeTile(i, copy, this.o.format ?? 'png', o.maxBytes ?? this.o.maxImageBytes), rgba: copy };
  }
  async clear(i?: number): Promise<void> {
    if (i === undefined) for (let k = 0; k < D200_TILES; k++) this.tiles[k] = blank(k);
    else { P.tileSize(i); this.tiles[i] = blank(i); }
  }
  async commit(): Promise<void> { if (!this.asleep) await this.enqueue(() => this.render(), 'commit'); }
  async setBrightness(pct: number): Promise<void> {
    this.light = pct;
    if (!this.asleep) await this.enqueue(() => this.send(P.brightness(this.asleep ? 0 : this.light)), 'light');
  }
  async sleep(): Promise<void> {
    if (this.asleep) return;
    this.asleep = true;
    await this.enqueue(() => this.send(P.brightness(0)));   // as teclas seguem reportando; o keepalive continua
  }
  async wake(): Promise<void> {
    if (!this.asleep) return;
    this.asleep = false;
    await this.enqueue(async () => { await this.send(P.brightness(this.light)); await this.render(true); });
  }
  on(fn: (e: D200Event) => void): void { this.events.push(fn); }
  onClose(fn: () => void): void { if (this.notified) queueMicrotask(fn); else this.closes.push(fn); }

  // ---------- entrada ----------
  private onReport(r: Buffer): void {
    if (this.dead || this.closing) return;
    const e = P.decodeInput(r);
    if (!e || e.t === 'zipOk') return;   // 0x010b só diz que o ZIP chegou
    if (e.t === 'info') {
      const { serial, firmware, hardware } = e.info;
      if (serial) { this.info.serial = serial; this.info.model = P.modelOf(`${serial} ${this.o.serial ?? ''}`); }
      this.info.firmware = firmware; this.info.hardware = hardware;
      return;
    }
    // No D200, apertar a janela larga faz o firmware alternar o modo interno dela (mostrando o relógio nativo por cima até o próximo keepalive): devolve o modo 2 na hora.
    if (e.i === D200_WIDE && !this.asleep) void this.enqueue(() => this.send(P.smallWindow()), 'keepalive');
    for (const f of this.events) { try { f(e); } catch (err) { console.error('[d200] erro ao tratar evento:', err); } }
  }

  // ---------- fim ----------
  private stopTimers(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
  private notify(): void { if (this.notified) return; this.notified = true; for (const f of this.closes) f(); }
  /** Cabo puxado ou erro de escrita: para tudo, sem mais escritas. */
  private die(err: Error): void {
    if (this.dead) return;
    this.dead = true; this.error = err;
    this.stopTimers();
    this.dropAll();
    void this.t.close().catch(() => {});
    this.notify();
  }
  private closed: Promise<void> | null = null;
  close(o: { dark?: boolean } = {}): Promise<void> {
    return (this.closed ??= (async () => {
      if (this.dead) return;
      this.stopTimers();
      this.dropAll();
      // Tela preta (volátil); sem o keepalive o aparelho volta sozinho à tela dele. O brilho volta, para essa tela não ficar escura;
      // com `dark` (computador indo dormir) fica em 0, para o aparelho não acender sozinho.
      const last = this.enqueue(async () => {
        if (o.dark) await this.send(P.brightness(0));   // primeiro: pode não haver tempo para o resto
        await this.sendZip(P.CMD.page, this.tiles.map((_, i): [number, P.Encoded] => [i, blank(i)]));
        if (this.asleep && !o.dark) await this.send(P.brightness(this.light));
      });
      this.closing = true;
      let timer: NodeJS.Timeout | undefined;
      const deadline = new Promise<void>((r) => { timer = setTimeout(r, this.o.closeTimeoutMs ?? 800); });
      await Promise.race([last, deadline]);
      this.dead = true;
      await Promise.race([this.t.close().catch(() => {}), deadline]);
      clearTimeout(timer);
      this.notify();
    })());
  }
}

/** Inicializa o aparelho no transporte já aberto (lança se ele não aceitar a abertura). A página só vai no primeiro commit(). */
export async function openD200(transport: HidTransport, opts: D200Opts = {}): Promise<D200Device> {
  const d = new D200Driver(transport, opts);
  await d.init();
  return d;
}
