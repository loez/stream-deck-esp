// Aparelho falso para testes e para a interface sem hardware. O transporte falso é o mesmo do N4.
import { tileSize } from './protocol.ts';
import { D200_WIDE } from './types.ts';
import type { D200Device, D200Event, Rgba } from './types.ts';
export { MockTransport } from '../n4/mock.ts';

const report = (cmd: number, payload: Buffer): Buffer => {
  const b = Buffer.alloc(1024);
  b[0] = 0x7c; b[1] = 0x7c; b.writeUInt16BE(cmd, 2); b.writeUInt32LE(payload.length, 4); payload.copy(b, 8);
  return b;
};
/** Relatórios de entrada como o aparelho manda (1024 bytes, sem report id). */
export const encodeInputForTest = (e: D200Event): Buffer => report(0x0101, Buffer.from([e.i === D200_WIDE ? 0 : 1, e.i, 1, e.down ? 1 : 0]));
export const encodeInfoForTest = (info: Record<string, string>): Buffer => report(0x0303, Buffer.from(JSON.stringify(info)));

/** D200Device falso: `images` tem o que está em cada tecla; emit() simula o usuário. */
export class VirtualD200 implements D200Device {
  readonly info = { model: 'D200H' as const, serial: 'VIRTUAL', firmware: '0', hardware: 'virtual' };
  images = new Map<number, Rgba>();
  commits = 0;
  brightness = 0;
  asleep = false;
  closed = false;
  closedDark = false;
  private events: ((e: D200Event) => void)[] = [];
  private closes: (() => void)[] = [];
  async setImage(i: number, rgba: Rgba): Promise<void> {
    const { w, h } = tileSize(i);
    if (rgba.w !== w || rgba.h !== h) throw new Error(`imagem da tecla ${i} precisa ser ${w}x${h}`);
    this.images.set(i, { w, h, data: new Uint8ClampedArray(rgba.data) });
  }
  async clear(i?: number): Promise<void> { if (i === undefined) this.images.clear(); else this.images.delete(i); }
  async commit(): Promise<void> { this.commits++; }
  async setBrightness(pct: number): Promise<void> { this.brightness = pct; }
  async sleep(): Promise<void> { this.asleep = true; }
  async wake(): Promise<void> { this.asleep = false; }
  on(fn: (e: D200Event) => void): void { this.events.push(fn); }
  onClose(fn: () => void): void { this.closes.push(fn); }
  emit(e: D200Event): void { for (const f of this.events) f(e); }
  async close(o: { dark?: boolean } = {}): Promise<void> { if (this.closed) return; this.closed = true; this.closedDark = !!o.dark; this.images.clear(); for (const f of this.closes) f(); }
}
