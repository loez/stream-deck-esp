// Aparelhos falsos para testes e para a interface sem hardware (DECK_N4=mock). O WP1 pode ampliar (encodeInputForTest); não remover membros.
import { DIAL_PRESS, DIAL_TURN, SWIPE, ZONE_TAP } from './protocol.ts';
import type { DeckDevice, DeviceEvent, HidTransport, Rgba, Surface } from './types.ts';

/** Transporte falso: guarda os relatórios escritos; inject() simula a entrada. */
export class MockTransport implements HidTransport {
  writes: Buffer[] = [];
  closed = false;
  private reports: ((r: Buffer) => void)[] = [];
  private closes: ((err?: Error) => void)[] = [];
  async write(report: Buffer): Promise<void> { if (this.closed) throw new Error('transporte fechado'); this.writes.push(Buffer.from(report)); }
  onReport(fn: (r: Buffer) => void): void { this.reports.push(fn); }
  onClose(fn: (err?: Error) => void): void { this.closes.push(fn); }
  inject(report: Buffer): void { for (const f of this.reports) f(report); }
  /** Simula o cabo sendo puxado. */
  fail(err: Error = new Error('desconectado')): void { if (this.closed) return; this.closed = true; for (const f of this.closes) f(err); }
  async close(): Promise<void> { if (this.closed) return; this.closed = true; for (const f of this.closes) f(); }
}

/** Relatório de entrada como o aparelho manda (512 bytes, sem report id). `swipe` segue o mapa de protocol.ts. */
export function encodeInputForTest(e: DeviceEvent): Buffer {
  const b = Buffer.alloc(512);
  if (e.t === 'touch') { b.write('ACK', 0, 'latin1'); b.write('ARX', 4, 'latin1'); b.writeUInt16BE(e.x, 10); b.writeUInt16BE(e.y, 12); return b; }
  const find = <T>(map: Record<number, T>, ok: (v: T) => boolean): number => Number(Object.keys(map).find((k) => ok(map[Number(k)]!)));
  const code = e.t === 'key' ? e.i + 1
    : e.t === 'dialPress' ? find(DIAL_PRESS, (i) => i === e.i)
    : e.t === 'dialTurn' ? find(DIAL_TURN, (v) => v.i === e.i && v.delta === Math.sign(e.delta))
    : e.t === 'zoneTap' ? find(ZONE_TAP, (i) => i === e.i)
    : find(SWIPE, (d) => d === e.dir);
  b.write('ACK', 0, 'latin1'); b.write('OK', 5, 'latin1'); b[9] = code;
  b[10] = (e.t === 'key' || e.t === 'dialPress') && e.down ? 1 : 0;
  return b;
}

export const surfaceKey = (s: Surface): string => `${s.kind}${s.i}`;   // 'key0'..'key9', 'zone0'..'zone3'

/** DeckDevice falso: `images` tem o que está em cada superfície; emit() simula o usuário. */
export class VirtualDevice implements DeckDevice {
  readonly info = { model: 'N4 Pro (virtual)', serial: 'VIRTUAL', firmware: '0' };
  images = new Map<string, Rgba>();
  sent: string[] = [];      // chaves de superfície, na ordem dos setImage
  commits = 0;
  background: Buffer | null = null;
  backgrounds = 0;          // quantos fundos foram enviados
  brightness = 0;
  leds: (number | null)[] = [null, null, null, null];
  ledBrightness = 0;
  asleep = false;
  closed = false;
  private events: ((e: DeviceEvent) => void)[] = [];
  private closes: (() => void)[] = [];
  async setImage(s: Surface, rgba: Rgba): Promise<void> { this.images.set(surfaceKey(s), { w: rgba.w, h: rgba.h, data: new Uint8ClampedArray(rgba.data) }); this.sent.push(surfaceKey(s)); }
  async clear(s?: Surface): Promise<void> { if (s) this.images.delete(surfaceKey(s)); else this.images.clear(); }
  async setBackground(jpeg: Buffer | null): Promise<void> { this.background = jpeg; if (jpeg) this.backgrounds++; }
  async commit(): Promise<void> { this.commits++; }
  async setBrightness(pct: number): Promise<void> { this.brightness = pct; }
  async setLeds(colors: (number | null)[], brightness: number): Promise<void> { this.leds = [...colors]; this.ledBrightness = brightness; }
  async sleep(): Promise<void> { this.asleep = true; }
  async wake(): Promise<void> { this.asleep = false; }
  on(fn: (e: DeviceEvent) => void): void { this.events.push(fn); }
  onClose(fn: () => void): void { this.closes.push(fn); }
  emit(e: DeviceEvent): void { for (const f of this.events) f(e); }
  async close(): Promise<void> { if (this.closed) return; this.closed = true; this.images.clear(); this.leds = [null, null, null, null]; for (const f of this.closes) f(); }
}
