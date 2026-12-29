// "Mostrar na tecla": a primeira linha da saída do último comando de cada ação. Só em memória; presa ao objeto da ação (editar o botão limpa).
import type { Action, Button } from './config.ts';

const texts = new WeakMap<Action, { text: string; seq: number }>();
export function setCommandText(a: Action, text: string, seq: number): void {
  const old = texts.get(a); if (!old || old.seq <= seq) texts.set(a, { text, seq });   // um comando velho que demorou não apaga o mais novo
}
/** Texto que o botão mostra por causa de um comando ('' = nenhum): entre a ação e a de segurar, a que rodou por último. */
export function commandText(b: Button): string {
  let best: { text: string; seq: number } | undefined;
  for (const a of [b.action, b.alt]) { if (a?.type !== 'command' || !a.show) continue; const v = texts.get(a); if (v && (!best || v.seq > best.seq)) best = v; }
  return best?.text ?? '';
}
