// Ajustes do APARELHO N4 (valem para todos os perfis): brilho da tela, brilho dos LEDs e tempo para apagar. DATA/n4/display.json.
import fs from 'node:fs';
import path from 'node:path';

export type N4Display = { brightness: number; led: number; sleepMin: number };   // 0..100, 0..100, minutos (0 = nunca)
export const DISPLAY_DEFAULT: N4Display = { brightness: 80, led: 60, sleepMin: 10 };
const RANGE: Record<keyof N4Display, [number, number]> = { brightness: [10, 100], led: [0, 100], sleepMin: [0, 240] };

export class DisplayPrefs {
  private value: N4Display = { ...DISPLAY_DEFAULT };
  private listeners: ((d: N4Display) => void)[] = [];
  private file: string;
  constructor(dir: string) {
    this.file = path.join(dir, 'display.json');
    try { this.merge(JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch { /* padrão */ }
  }
  get(): N4Display { return { ...this.value }; }
  private merge(d: any): boolean {
    let ok = false;
    for (const k of Object.keys(RANGE) as (keyof N4Display)[]) { const v = d?.[k]; if (Number.isInteger(v) && v >= RANGE[k][0] && v <= RANGE[k][1]) { this.value[k] = v; ok = true; } }
    return ok;
  }
  /** Aplica os campos válidos; false se nenhum era válido ou algum estava fora da faixa. */
  set(patch: unknown): boolean {
    const p = (patch ?? {}) as Record<string, unknown>, keys = (Object.keys(RANGE) as (keyof N4Display)[]).filter((k) => k in p);
    if (!keys.length || keys.some((k) => { const v = p[k] as number; return !Number.isInteger(v) || v < RANGE[k][0] || v > RANGE[k][1]; })) return false;
    this.merge(p);
    try { fs.writeFileSync(this.file, JSON.stringify(this.value)); } catch { /* vale só até reiniciar */ }
    for (const f of this.listeners) f(this.get());
    return true;
  }
  onChange(fn: (d: N4Display) => void): void { this.listeners.push(fn); }
}
