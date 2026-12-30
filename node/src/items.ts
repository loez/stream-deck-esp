// Carrossel: um botão que alterna entre 2 a 8 widgets, monitores ou plugins. No config: o item 1 é o próprio botão (action + label) e os demais ficam em `car.extra`.
// Este é o único módulo que conhece a estrutura. A identidade de um item de plugin é o `actionid` (nunca o índice nem a posição).
// O item visível fica só na memória (ligado ao objeto do botão: acompanha mover/trocar). O render, o toque e os aparelhos usam viewOf(): uma cópia do botão com o item visível.
import type { Action, Button, Config, Page, Store } from './config.ts';
import { hooks } from './hooks.ts';
import { controlOf } from './layout.ts';

export type CarItem = { action: Action; label: string };
export type Carousel = { extra: CarItem[]; switch: 'tap' | 'hold' | 'none'; every?: number };
export type Item = { action: Action | null; label: string };
export const CAR_MAX = 8, EVERY_MIN = 5, EVERY_MAX = 3600, EVERY_DEF = 10;
export const CAR_TYPES: readonly string[] = ['widget', 'resources', 'plugin'];
export const CAR_SWITCH = ['tap', 'hold', 'none'] as const;

export const itemsOf = (b: Button): Item[] => [{ action: b.action, label: b.label }, ...(b.car?.extra ?? [])];
/** Todas as ações de um botão, inclusive as de dentro de sequências, giro, carrossel e "ao segurar". */
export function walkActions(b: Button, fn: (a: Action) => void): void {
  const walk = (v: unknown): void => {
    if (!v || typeof v !== 'object') return;
    if (typeof (v as Action).type === 'string') fn(v as Action);
    if ((v as Action).type !== 'plugin') for (const x of Object.values(v)) walk(x);   // dentro das configurações de plugin não se mexe
  };
  walk(b.action); walk(b.alt); for (const x of b.car?.extra ?? []) walk(x.action);
}

/** Carrossel vale em teclas, trechos da faixa do N4, janela do D200 e barra fixa; nunca em knob nem deslizar. */
export const carAllowed = (store: Pick<Store, 'knobs'>, slot: number): boolean => !store.knobs || ['key', 'zone'].includes(controlOf(slot).kind);

// since = 0: a contagem da troca automática ainda não começou. auto: a última troca foi sozinha (item anterior, quando, e quando a placa buscou a imagem nova)
type Auto = { prev: number; at: number; seen?: number };
const state = new WeakMap<Button, { i: number; since: number; auto?: Auto | undefined }>();
export const SEEN_GRACE_MS = 500, UNSEEN_GRACE_MS = 3000;
/** A placa buscou a imagem deste botão: a partir daqui o item novo está na tela. */
export function boardSaw(b: Button, now = Date.now()): void { const a = state.get(b)?.auto; if (a) a.seen ??= now; }
/** Toque logo depois da troca automática: quem tocou ainda via o item anterior. Volta para ele (devolve true). */
export function unrotateIfUnseen(store: Store, pid: number, slot: number, now = Date.now()): boolean {
  const b = store.getButton(pid, slot), s = b && state.get(b), a = s?.auto;
  if (!b?.car || !s || !a || (a.seen === undefined ? now - a.at >= UNSEEN_GRACE_MS : now - a.seen >= SEEN_GRACE_MS)) return false;
  state.set(b, { i: a.prev, since: now });
  store.bumpSlot(pid, slot); store.cfg.rev++; hooks.carChanged?.();
  return true;
}
const held = new WeakMap<Button, number>();
export const visibleIndex = (b: Button): number => (b.car ? Math.max(0, Math.min(state.get(b)?.i ?? 0, b.car.extra.length)) : 0);
const whole = (i: number): number => (Number.isInteger(i) ? i : 0);   // um índice quebrado (?item=0.5) não pode virar item inexistente
export function setVisible(b: Button, i: number): void { state.set(b, { i: whole(i), since: 0 }); }
/** Tecla apertada: a troca automática espera. */
export function holdButton(b: Button, on: boolean): void { held.set(b, Math.max(0, (held.get(b) ?? 0) + (on ? 1 : -1))); }

/** O botão como ele aparece agora (ou mostrando o item `index`). Sem carrossel: o próprio objeto. A cópia NUNCA é gravada. */
export function viewOf(b: Button, index?: number): Button {
  if (!b.car) return b;
  const all = itemsOf(b), i = Math.max(0, Math.min(whole(index ?? visibleIndex(b)), all.length - 1)), { car: _c, alt: _a, ...rest } = b;
  return { ...rest, action: all[i]!.action, label: all[i]!.label, color: null, image: null, dots: [i, all.length] };
}
/** O mesmo Store, mostrando o item `index` do botão (pid, slot): prévia de um item e perfil autônomo, sem mexer no que o aparelho mostra. */
export function itemStore(store: Store, pid: number, slot: number, index: number): Store {
  const s = Object.create(store) as Store;
  s.view = (p: number, i: number) => { const b = store.getButton(p, i); return b && p === pid && i === slot ? viewOf(b, index) : store.view(p, i); };
  return s;
}

/** Ajusta o que veio de fora (app antigo, arquivo editado): sem `action` o próximo item assume; sem extras o carrossel deixa de existir. Nada é jogado fora. */
export function normalize(b: Button): void {
  const c = b.car; if (c === undefined) return;
  if (!c || !Array.isArray(c.extra)) { delete b.car; return; }
  c.extra = c.extra.filter((x) => x?.action && typeof x.action === 'object').map((x) => ({ action: x.action, label: typeof x.label === 'string' ? x.label : '' }));
  if (!b.action && c.extra.length) { const first = c.extra.shift()!; b.action = first.action; b.label = first.label; }
  if (!c.extra.length) { delete b.car; return; }
  if (!CAR_SWITCH.includes(c.switch)) c.switch = 'tap';
  if (c.every !== undefined && !(Number.isInteger(c.every) && c.every >= EVERY_MIN)) delete c.every;
  if (c.switch === 'none' && !c.every) c.every = EVERY_DEF;
}

/** Tira os itens que casam com `match`. Se não sobrar nenhum, o botão fica sem ação (quem chama decide o resto). Devolve quantos saíram. */
export function removeItems(b: Button, match: (a: Action) => boolean): number {
  const all = itemsOf(b), shown = all[visibleIndex(b)], keep = all.filter((x): x is CarItem => !!x.action && !match(x.action)), gone = all.filter((x) => x.action).length - keep.length;
  if (!gone) return 0;
  b.action = keep[0]?.action ?? null;
  if (b.car) {
    b.label = keep[0]?.label ?? b.label;
    if (keep.length > 1) b.car.extra = keep.slice(1); else delete b.car;
    if (shown) setVisible(b, Math.max(0, keep.indexOf(shown as CarItem)));
  }
  return gone;
}

export type PluginItem = { pg: Page; slot: number; b: Button; index: number; action: Action; label: string };
/** Todo item de ação de plugin da configuração (botões e itens de carrossel). */
export function pluginItems(cfg: Config): PluginItem[] {
  const out: PluginItem[] = [];
  for (const pg of cfg.pages) pg.buttons.forEach((b, slot) => itemsOf(b).forEach((x, index) => { if (x.action?.type === 'plugin' && x.action.actionid) out.push({ pg, slot, b, index, action: x.action, label: x.label }); }));
  return out;
}
export const findItem = (cfg: Config, actionid: string): PluginItem | undefined => pluginItems(cfg).find((x) => String(x.action.actionid) === actionid);

/** Passa para o próximo item que funciona (plugin desinstalado ou com falha é pulado e continua guardado). */
export function rotate(store: Store, pid: number, slot: number, now = Date.now(), auto = false): boolean {
  const b = store.getButton(pid, slot); if (!b?.car) return false;
  const all = itemsOf(b), cur = visibleIndex(b);
  for (let k = 1; k < all.length; k++) {
    const j = (cur + k) % all.length, a = all[j]!.action;
    if (!a || hooks.itemBroken?.(a)) continue;
    state.set(b, { i: j, since: now, ...(auto ? { auto: { prev: cur, at: now } } : {}) });
    store.bumpSlot(pid, slot); store.cfg.rev++; hooks.carChanged?.();
    return true;
  }
  state.set(b, { i: cur, since: now });
  return false;
}
/** Troca automática ("a cada X segundos"): só conta nas páginas que o aparelho mostra e nunca com a tecla apertada. Chamada uma vez por segundo. */
export function autoRotate(store: Store, now = Date.now()): void {
  for (const pg of store.cfg.pages) pg.buttons.forEach((b, slot) => {
    if (!b.car?.every) return;
    const s = state.get(b) ?? { i: 0, since: 0 }; state.set(b, s);
    if (!store.isShown(pg.id)) s.since = 0;
    else if (!s.since || held.get(b)) s.since = now;
    else if (now - s.since >= b.car.every * 1000) rotate(store, pg.id, slot, now, true);
  });
}
