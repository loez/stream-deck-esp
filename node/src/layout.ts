// Aparelhos com controles fora da grade (MiraBox N4 Pro): cada controle é um Button comum, guardado numa faixa reservada de Page.buttons.
// Slots 0..47 = grade (linha*8 + coluna); 48..79 = controles. Configurações do ESP nunca passam de 47, então os arquivos dele não mudam.
import { tr } from './i18n.ts';
import { EN } from './locales/en.ts';
import type { Button } from './config.ts';

export const CTL_BASE = 48;
export const CTL = { dial: 48, dialPress: 56, zone: 64, swipe: 72 } as const;
export const TOTAL_SLOTS = 80;
export type ControlKind = 'key' | 'dial' | 'dialPress' | 'zone' | 'swipe';
export type N4Layout = {
  model: 'n4pro';
  keys: { cols: 5; rows: 2; w: 112; h: 112 };
  zones: { n: 4; w: 176; h: 112 };   // faixa de toque: um trecho acima de cada knob
  dials: 4; leds: 4; swipe: true;
};
/** Ulanzi D200/D200H: grade 5x3 sem knobs nem faixa; a janela larga é um botão comum que ocupa as colunas 3 e 4 da última linha (o slot 20 não existe). */
export type D200Layout = {
  model: 'd200';
  keys: { cols: 5; rows: 3; w: 196; h: 196 };
  wide: { slot: 19; w: 458; h: 196 };
};
export type DeviceLayout = N4Layout | D200Layout;
export const D200_WIDE_SLOT = 19;
export const D200: D200Layout = { model: 'd200', keys: { cols: 5, rows: 3, w: 196, h: 196 }, wide: { slot: D200_WIDE_SLOT, w: 458, h: 196 } };
/** Aparelho com controles fora da grade (knobs, faixa): só o N4. Um layout sem isso guarda as páginas como as da placa ESP. */
export const hasKnobs = (l: DeviceLayout | null | undefined): l is N4Layout => l?.model === 'n4pro';
/** Tecla i do D200 (0..13, linha por linha; 13 = janela larga) -> slot da página. */
export const d200Slot = (i: number): number => Math.floor(i / 5) * 8 + (i % 5);

export const N4: N4Layout = { model: 'n4pro', keys: { cols: 5, rows: 2, w: 112, h: 112 }, zones: { n: 4, w: 176, h: 112 }, dials: 4, leds: 4, swipe: true };

const KEY_STRIDE = 8;   // = STRIDE de config.ts (o modo legado, com STRIDE 4, não tem N4)
/** Tecla i (0..9, linha por linha a partir do canto superior esquerdo) -> slot da página. */
export const keySlot = (i: number): number => Math.floor(i / N4.keys.cols) * KEY_STRIDE + (i % N4.keys.cols);
/** Slot do controle `kind` número i (swipe: 0 = para a esquerda, 1 = para a direita). */
export const ctlSlot = (kind: ControlKind, i: number): number => (kind === 'key' ? keySlot(i) : CTL[kind] + i);
/** Que controle é este slot (assume um slot válido; ver slotsOf). */
export function controlOf(slot: number): { kind: ControlKind; i: number } {
  if (slot >= CTL.swipe) return { kind: 'swipe', i: slot - CTL.swipe };
  if (slot >= CTL.zone) return { kind: 'zone', i: slot - CTL.zone };
  if (slot >= CTL.dialPress) return { kind: 'dialPress', i: slot - CTL.dialPress };
  if (slot >= CTL.dial) return { kind: 'dial', i: slot - CTL.dial };
  return { kind: 'key', i: Math.floor(slot / KEY_STRIDE) * N4.keys.cols + (slot % KEY_STRIDE) };
}
/** Todos os slots válidos do aparelho. */
export function slotsOf(l: DeviceLayout): number[] {
  const n = (count: number, f: (i: number) => number) => Array.from({ length: count }, (_, i) => f(i));
  if (l.model === 'd200') return n(14, d200Slot);
  return [...n(l.keys.cols * l.keys.rows, keySlot), ...n(l.dials, (i) => CTL.dial + i), ...n(l.dials, (i) => CTL.dialPress + i), ...n(l.zones.n, (i) => CTL.zone + i), ...(l.swipe ? [CTL.swipe, CTL.swipe + 1] : [])];
}

const DEFAULT_CONTROLS: { slot: number; name: string; action: NonNullable<Button['action']> }[] = [
  { slot: CTL.dial + 0, name: 'Volume', action: { type: 'slider', mode: 'volume' } },
  { slot: CTL.dialPress + 0, name: 'Mudo', action: { type: 'media', key: 'mute' } },
  { slot: CTL.dial + 1, name: 'Brilho', action: { type: 'rotate', left: null, right: null, mode: 'deckBrightness' } },
  { slot: CTL.dial + 3, name: 'Páginas', action: { type: 'rotate', left: null, right: null, mode: 'pages' } },
  { slot: CTL.dialPress + 3, name: 'Início', action: { type: 'page', op: 'home' } },
];

/** Este slot está como veio de fábrica (a ação padrão do knob, sem nome nem aparência escolhidos pelo usuário)? */
export function isFactoryControl(slot: number, b: Button): boolean {
  const d = DEFAULT_CONTROLS.find((c) => c.slot === slot);
  if (!d || !b.action || b.alt || b.car || b.image || b.color || b.bg || (b.label && b.label !== d.name && b.label !== EN[d.name])) return false;
  return Object.keys(b.action).length === Object.keys(d.action).length && Object.entries(d.action).every(([k, v]) => b.action![k] === v);
}

/** O nome é o que veio de fábrica e a ação nova faz outra coisa: o nome antigo não vale mais (nome escolhido pelo usuário fica). */
export function staleDefaultName(slot: number, old: Button, next: Button['action']): boolean {
  const d = DEFAULT_CONTROLS.find((c) => c.slot === slot);
  if (!d || (old.label !== d.name && old.label !== EN[d.name])) return false;
  const same = (a: Button['action']) => !!a && (['type', 'mode', 'key', 'op'] as const).every((k) => a[k] === d.action[k]);
  return same(old.action) && !same(next);
}

/** Controles de toda página NOVA: knob 1 = volume (apertar = mudo), 2 = brilho do aparelho, 4 = trocar de página (apertar = início).
 *  Só preenche knob totalmente vazio (giro e aperto): o que um modelo já configurou fica. Sem isso o knob de páginas levaria a uma página sem saída. */
export function applyDefaultControls(buttons: Button[]): void {
  const empty = [0, 1, 2, 3].map((i) => !buttons[CTL.dial + i]?.action && !buttons[CTL.dialPress + i]?.action);
  const set = (slot: number, label: string, action: Button['action']) => { const b = buttons[slot]; if (b && empty[(slot - CTL.dial) % 8]) { b.label = label; b.action = action; } };
  for (const c of DEFAULT_CONTROLS) set(c.slot, tr(c.name), { ...c.action });
}
