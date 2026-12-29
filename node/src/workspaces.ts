// Um espaço de trabalho por aparelho: páginas, perfis, página atual e troca automática independentes.
// esp = os arquivos de sempre em DATA; n4 = DATA/n4 (criado só quando um N4 aparece, com DECK_N4=mock, ou se já existe).
import fs from 'node:fs';
import path from 'node:path';
import { DATA, DEFAULT_NAMES } from './env.ts';
import { Store } from './config.ts';
import { Profiles } from './profiles.ts';
import { N4 } from './layout.ts';
import { DisplayPrefs } from './n4/prefs.ts';
import type { AutoSwitch } from './focus.ts';

export type WsId = 'esp' | 'n4';
export type Workspace = { id: WsId; store: Store; profiles: Profiles; focus: AutoSwitch | null; display: DisplayPrefs | null };
export const N4_ID_BASE = 10_000;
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
    if (!DEFAULT_NAMES && ['config.json', 'profiles.json'].some((f) => fs.existsSync(path.join(this.n4Dir, f)))) this.ensureN4();
  }
  get n4Dir(): string { return path.join(this.dir, 'n4'); }
  /** O workspace pedido; desconhecido, ausente ou ainda não criado -> esp. */
  get(id?: string | null): Workspace { return this.list.find((w) => w.id === id) ?? this.list[0]!; }
  has(id: string): boolean { return this.list.some((w) => w.id === id); }
  all(): Workspace[] { return this.list; }
  /** Avisa quando um workspace é criado (e já para os existentes). */
  onCreate(fn: (ws: Workspace) => void): void { this.listeners.push(fn); for (const w of this.list) fn(w); }
  private wire(ws: Workspace): void {
    ws.profiles.extraUsed = () => new Set(this.list.filter((w) => w !== ws).flatMap((w) => [...w.profiles.ownImages()]));   // uploads/ é compartilhada
  }
  /** Cria (ou devolve) o workspace do N4. */
  ensureN4(): Workspace {
    const found = this.list.find((w) => w.id === 'n4'); if (found) return found;
    if (DEFAULT_NAMES) throw new Error('o modo legado não tem N4');
    fs.mkdirSync(this.n4Dir, { recursive: true });
    const cfg = path.join(this.n4Dir, 'config.json'), isNew = !fs.existsSync(cfg);
    const store = new Store(cfg, path.join(this.n4Dir, 'settings.json'), { layout: N4, idBase: N4_ID_BASE });
    if (isNew) store.save();
    const profiles = new Profiles(store, this.n4Dir), ws: Workspace = { id: 'n4', store, profiles, focus: this.makeFocus(store), display: new DisplayPrefs(this.n4Dir) };
    this.list.push(ws); this.wire(ws);
    for (const f of this.listeners) f(ws);
    return ws;
  }
}
