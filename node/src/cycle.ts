// "Várias ações (Alternar)": em que passo cada botão está e a aparência (título, ícone, cores) de cada passo. A aparência mostrada é a do passo que o PRÓXIMO toque vai
// executar. O passo atual é guardado pela própria ação (não pela posição): mover o botão leva junto; copiar ou editar os passos começa do 1º. Só em memória.
import type { Action, Button } from './config.ts';
import { HEX, ICON_ID } from './icones.ts';

export type Face = { title?: string; icon?: string; fg?: string; color?: string };
export const FACE_TITLE_MAX = 30;
const at = new WeakMap<Action, number>();

export const isCycle = (a: Action | null | undefined): a is Action => !!a && a.type === 'multi' && a.mode === 'cycle' && Array.isArray(a.steps) && a.steps.length > 0;
export const cycleIndex = (a: Action): number => (at.get(a) ?? 0) % (a.steps as Action[]).length;
export const setCycleIndex = (a: Action, i: number): void => { at.set(a, i % (a.steps as Action[]).length); };
export const hasFaces = (a: Action | null | undefined): boolean => isCycle(a) && (a.steps as Action[]).some((s) => !!s.face);
/** Aparência do estado atual do botão; null = a do próprio botão. */
export const faceOf = (b: Button | null | undefined): Face | null => (b && isCycle(b.action) ? ((b.action.steps as Action[])[cycleIndex(b.action)]!.face as Face | undefined) ?? null : null);
/** Entra na chave do cache de imagens. */
export const cycleTag = (a: Action | null | undefined): string => (hasFaces(a) ? `:cy:${cycleIndex(a!)}` : '');

export function cleanFace(f: unknown): Face | null {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  const F = f as Record<string, unknown>, out: Face = {};
  if (typeof F.title === 'string' && F.title.trim()) out.title = [...F.title.trim()].slice(0, FACE_TITLE_MAX).join('');
  if (typeof F.icon === 'string' && ICON_ID.test(F.icon)) out.icon = F.icon;
  if (typeof F.fg === 'string' && HEX.test(F.fg) && out.icon) out.fg = F.fg;
  if (typeof F.color === 'string' && HEX.test(F.color)) out.color = F.color;
  return Object.keys(out).length ? out : null;
}
