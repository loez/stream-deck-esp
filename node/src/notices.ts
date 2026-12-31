// Avisos passageiros dos plugins (toast e button.alert): somem sozinhos. Quem desenha consulta `noticeOf` (N4 e D200 no laço, placa ESP e prévias na imagem);
// a página de configuração mostra `latestNotice` (vem no /api/status). Nada é gravado.
import { controlOf, CTL } from './layout.ts';

export type Notice = { text: string; err: boolean; seq: number };
export const NOTICE_MS = 4000;      // a placa ESP consulta a cada ~1,5 s e ainda baixa a imagem: menos que isso ela mal mostraria
const MERGE_MS = 1000;              // alert() e toast() do mesmo erro chegam juntos, em qualquer ordem
const PAGE_MS = 10_000;
type Live = Notice & { at: number; bare: boolean };
const live = new Map<string, Live>();   // "pagina:slot"
let seq = 0, page: (Notice & { at: number }) | null = null;

/** Aviso só para a página (o aparelho já o mostrou como resultado do toque). */
export function announce(text: string, err: boolean): void { page = { text, err, seq: ++seq, at: Date.now() }; }
export function latestNotice(): Notice | null { return page && Date.now() - page.at < PAGE_MS ? { text: page.text, err: page.err, seq: page.seq } : null; }

/** Aviso fora de um toque, preso a um botão. `bare` = só o alert(), sem texto do plugin. */
export function postNotice(pid: number, slot: number, text: string, err: boolean, bare = false): void {
  const k = `${pid}:${slot}`, now = Date.now(), prev = live.get(k), near = prev && now - prev.at < MERGE_MS ? prev : undefined;
  if (near && bare && !near.bare) { text = near.text; bare = false; }
  err ||= !!near?.err;
  announce(text, err);
  live.set(k, { text, err, bare, at: now, seq });
}

const at = (pid: number, slot: number): Notice | undefined => {
  const n = live.get(`${pid}:${slot}`); if (!n) return undefined;
  if (Date.now() - n.at >= NOTICE_MS) { live.delete(`${pid}:${slot}`); return undefined; }
  return n;
};
/** O aviso que o botão mostra agora. No N4, o trecho da faixa também mostra o do knob de baixo. */
export function noticeOf(pid: number, slot: number): Notice | undefined {
  const c = controlOf(slot);
  return at(pid, slot) ?? (c.kind === 'zone' ? at(pid, CTL.dial + c.i) ?? at(pid, CTL.dialPress + c.i) : undefined);
}
