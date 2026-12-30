// Um espaço de trabalho por aparelho: páginas, perfis, página atual e troca automática independentes.
// esp = os arquivos de sempre em DATA; n4 = DATA/n4 e d200 = DATA/d200 (criados só quando o aparelho aparece, com DECK_N4/DECK_D200=mock, ou se a pasta já existe).
import fs from 'node:fs';
import path from 'node:path';
import { DATA, DEFAULT_NAMES } from './env.ts';
import { Store } from './config.ts';
import type { Button } from './config.ts';
import { Profiles } from './profiles.ts';
import { N4, D200 } from './layout.ts';
import type { DeviceLayout } from './layout.ts';
import { DisplayPrefs } from './n4/prefs.ts';
import { walkActions } from './items.ts';
import type { TimerRef } from './timers.ts';
import type { AutoSwitch } from './focus.ts';

export type WsId = 'esp' | 'n4' | 'd200';
export type Workspace = { id: WsId; store: Store; profiles: Profiles; focus: AutoSwitch | null; display: DisplayPrefs | null };
export const N4_ID_BASE = 10_000, D200_ID_BASE = 20_000;
const USB: Record<'n4' | 'd200', { layout: DeviceLayout; idBase: number }> = { n4: { layout: N4, idBase: N4_ID_BASE }, d200: { layout: D200, idBase: D200_ID_BASE } };
export type WsOpts = { dir?: string; makeFocus?: (store: Store) => AutoSwitch | null };

export class Workspaces {
  readonly dir: string;
  private list: Workspace[];
  private listeners: ((ws: Workspace) => void)[] = [];
  private makeFocus: (store: Store) => AutoSwitch | null;
  constructor(esp: { store: Store; profiles: Profiles; focus?: AutoSwitch | null }, opts: WsOpts = {}) {
    this.dir = opts.dir ?? DATA; this.makeFocus = opts.makeFocus ?? (() => null);
    this.list = [{ id: 'esp', store: esp.store, profiles: esp.profiles, focus: esp.focus ?? null, display: null }];
    this.wire(this.list[0]!);
    for (const id of ['n4', 'd200'] as const) if (!DEFAULT_NAMES && ['config.json', 'profiles.json'].some((f) => fs.existsSync(path.join(this.dir, id, f)))) this.ensure(id);
  }
  get n4Dir(): string { return path.join(this.dir, 'n4'); }
  /** O workspace pedido; desconhecido, ausente ou ainda não criado -> esp. */
  get(id?: string | null): Workspace { return this.list.find((w) => w.id === id) ?? this.list[0]!; }
  has(id: string): boolean { return this.list.some((w) => w.id === id); }
  all(): Workspace[] { return this.list; }
  /** Algum botão (de qualquer aparelho e perfil) ainda tem esta contagem? Com um perfil ilegível responde que sim: na dúvida, o aviso toca. */
  hasTimer(t: TimerRef): boolean {
    const has = (b: Button): boolean => { let found = false; walkActions(b, (a) => { if (a.tid === t.tid && a.kind === t.kind && Number(a.seconds) === t.seconds) found = true; }); return found; };
    return this.list.some((w) => w.profiles.reg.profiles.some((p) => w.profiles.read(p.id).cfg.pages.some((pg) => pg.buttons.some(has)))) || !this.list.every((w) => w.profiles.ownSafe());
  }
  /** Avisa quando um workspace é criado (e já para os existentes). */
  onCreate(fn: (ws: Workspace) => void): void { this.listeners.push(fn); for (const w of this.list) fn(w); }
  private wire(ws: Workspace): void {
    ws.profiles.extraUsed = () => new Set(this.list.filter((w) => w !== ws).flatMap((w) => [...w.profiles.ownImages()]));   // uploads/ é compartilhada
    ws.profiles.extraSafe = () => this.list.every((w) => w === ws || w.profiles.ownSafe());
  }
  get d200Dir(): string { return path.join(this.dir, 'd200'); }
  /** Cria (ou devolve) o workspace do N4. */
  ensureN4(): Workspace { return this.ensure('n4'); }
  /** Cria (ou devolve) o workspace do Ulanzi D200/D200H. */
  ensureD200(): Workspace { return this.ensure('d200'); }
  private ensure(id: 'n4' | 'd200'): Workspace {
    const found = this.list.find((w) => w.id === id); if (found) return found;
    if (DEFAULT_NAMES) throw new Error('o modo legado não tem aparelhos USB');
    const dir = path.join(this.dir, id); fs.mkdirSync(dir, { recursive: true });
    const cfg = path.join(dir, 'config.json'), isNew = !fs.existsSync(cfg);
    const store = new Store(cfg, path.join(dir, 'settings.json'), USB[id]);
    if (isNew) store.save();
    const profiles = new Profiles(store, dir), ws: Workspace = { id, store, profiles, focus: this.makeFocus(store), display: new DisplayPrefs(dir) };
    this.list.push(ws); this.wire(ws);
    for (const f of this.listeners) f(ws);
    return ws;
  }
}
