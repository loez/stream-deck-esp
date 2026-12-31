// Contratos do Ulanzi D200 / D200H. Camadas: hid.ts/mock.ts (relatórios crus) -> driver.ts (aparelho) -> runtime.ts (comportamento) -> manager.ts (conectar/desconectar).
// HidTransport, HidBackend, Rgba e PluginApi são os mesmos do N4.
import type { HidBackend, HidTransport, Rgba } from '../n4/types.ts';
export type { HidBackend, HidTransport, Rgba };

/** 13 teclas + a janela larga (índice 13, duas colunas). Índice = linha*5 + coluna. */
export const D200_KEYS = 13, D200_WIDE = 13, D200_TILES = 14;
/** Imagens que o aparelho espera (janela larga conferida num D200H, firmware 5.3.6). */
export const D200_KEY_PX = { w: 196, h: 196 } as const, D200_WIDE_PX = { w: 458, h: 196 } as const;

export type D200Event = { t: 'key'; i: number; down: boolean };   // i: 0..13 (13 = janela larga)

/** Aparelho (semântico). Implementações: D200Driver (driver.ts), VirtualD200 (mock.ts). */
export interface D200Device {
  readonly info: { model: 'D200' | 'D200H' | 'D200X'; serial: string; firmware: string; hardware: string };
  /** Guarda a imagem (em pé, 196x196; índice 13: D200_WIDE_PX). Só vai para o aparelho no commit(). */
  setImage(i: number, rgba: Rgba, o?: { maxBytes?: number }): Promise<void>;   // maxBytes: teto menor para quadros de animação
  clear(i?: number): Promise<void>;          // sem argumento: tudo (preto)
  commit(): Promise<void>;                   // envia o que mudou (um ZIP: página inteira ou parcial)
  setBrightness(pct: number): Promise<void>; // 0..100
  sleep(): Promise<void>; wake(): Promise<void>;
  on(fn: (e: D200Event) => void): void;
  onClose(fn: () => void): void;
  close(o?: { dark?: boolean }): Promise<void>;   // apaga a tela se der e solta o aparelho; dark = deixa o brilho em 0 (computador indo dormir)
}

// driver.ts exporta:  openD200(transport: HidTransport, opts?: { serial?: string; asleep?: boolean }): Promise<D200Device>
// hid.ts exporta:     loadHidBackend(deps?): Promise<HidBackend | null>, findD200(list), BusyError (Ulanzi Studio aberto)
// mock.ts exporta:    class VirtualD200 implements D200Device { emit(e: D200Event): void; images: Map<number, Rgba>; brightness: number; commits: number }

export type D200State = 'off' | 'searching' | 'connected' | 'unavailable' | 'busy';
/** `plugged`: a última busca achou o aparelho no USB (mesmo que ele não tenha aberto). */
export type D200Status = { plugged?: boolean; enabled: boolean; state: D200State; model: string | null; serial: string | null; firmware: string | null; error: string | null };
