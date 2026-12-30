// Contratos do MiraBox N4 Pro. CONGELADO (WP0): quem precisar mudar algo aqui avisa em vez de editar.
// Camadas: hid.ts/mock.ts (HidTransport: relatórios crus) -> driver.ts (DeckDevice: aparelho) -> runtime.ts (comportamento) -> manager.ts (conectar/desconectar).
import type { Result } from '../hooks.ts';

/** Relatórios HID crus. Implementações: NodeHidTransport (hid.ts), MockTransport (mock.ts). */
export interface HidTransport {
  write(report: Buffer): Promise<void>;   // um relatório de saída, com o report id
  onReport(fn: (r: Buffer) => void): void;
  onClose(fn: (err?: Error) => void): void;
  close(): Promise<void>;
}
export type HidInfo = { path: string; vendorId: number; productId: number; usagePage?: number; usage?: number; interface?: number; serial?: string; product?: string };
export interface HidBackend {
  list(): Promise<HidInfo[]>;
  open(path: string): Promise<HidTransport>;
}
export type DeviceEvent =
  | { t: 'key'; i: number; down: boolean }          // 0..9, linha por linha a partir do canto superior esquerdo
  | { t: 'zoneTap'; i: number }                     // 0..3
  | { t: 'touch'; x: number; y: number }            // ponto cru, informativo
  | { t: 'swipe'; dir: 'left' | 'right' }
  // 0..3 da esquerda para a direita. synthetic = "soltar" gerado pelo driver; release (no apertar) = o aparelho já provou que manda o "soltar"
  | { t: 'dialPress'; i: number; down: boolean; synthetic?: boolean; release?: boolean }
  | { t: 'dialTurn'; i: number; delta: number };    // +1 = horário
export type Surface = { kind: 'key' | 'zone'; i: number };
export type Rgba = { w: number; h: number; data: Uint8ClampedArray; alpha?: boolean };   // alpha: manter a transparência (há fundo atrás)
// (o fundo do aparelho é uma camada à parte, ver setBackground)   // em pé, como o usuário vê; o driver gira/codifica
/** Aparelho (semântico). Implementações: N4Driver (driver.ts), VirtualDevice (mock.ts). */
export interface DeckDevice {
  readonly info: { model: string; serial: string; firmware: string };
  setImage(s: Surface, rgba: Rgba): Promise<void>;
  clear(s?: Surface): Promise<void>;   // sem argumento: tudo
  setBackground(jpeg: Buffer | null): Promise<void>;   // fundo de tela inteira já codificado (volátil); null = tirar
  commit(): Promise<void>;             // mostra o que foi enviado
  setBrightness(pct: number): Promise<void>;                             // 0..100
  setLeds(colors: (number | null)[], brightness: number): Promise<void>; // 4 posições, 0xRRGGBB (null = apagado); brightness 0..100
  sleep(): Promise<void>; wake(): Promise<void>;
  on(fn: (e: DeviceEvent) => void): void;
  onClose(fn: () => void): void;
  close(): Promise<void>;              // limpa tela e LEDs se der
}
export type N4State = 'off' | 'searching' | 'connected' | 'unavailable' | 'busy';
/** `plugged`: a última busca achou o aparelho no USB (mesmo que ele não tenha aberto). */
export type N4Status = { plugged?: boolean; enabled: boolean; state: N4State; serial: string | null; firmware: string | null; error: string | null };
export interface N4Manager {
  status(): N4Status;
  setEnabled(on: boolean): void;
  stop(): Promise<void>;
  /** O computador dorme/acorda ('sleep') ou a tela bloqueia/desbloqueia ('lock'). Apagado enquanto houver um dos dois. */
  setSuspended(why: 'sleep' | 'lock', on: boolean): void;
  /** Só com o aparelho virtual (DECK_N4=mock): injeta um evento. false = não é virtual. */
  inject(e: DeviceEvent): boolean;
}
/** Evento de knob entregue a um plugin. */
export type DialEvent = { t: 'down' } | { t: 'up'; cancel?: boolean } | { t: 'rotate'; ticks: number; held: boolean };
/** O que o runtime usa do host de plugins (PluginHost implementa; testes passam um falso). `slot` de pluginDial é o do knob (48..55). */
export interface PluginApi {
  pluginPress(pid: number, slot: number): Promise<Result>;
  pluginKey(pid: number, slot: number, down: boolean, cancel?: boolean): void;   // cancel: soltar sem executar (saída, soltar perdido)
  pluginDial(pid: number, slot: number, ev: DialEvent): Promise<Result>;
}
export type Timers = { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout; setInterval: typeof setInterval; clearInterval: typeof clearInterval };
