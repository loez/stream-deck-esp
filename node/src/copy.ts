// Copiar/duplicar botões e páginas. A "área de transferência" guarda uma FOTOGRAFIA (cópia funda) do botão ou da página, das subpastas que os botões dele abrem e
// das imagens: mudar ou apagar o original depois não muda o que será colado. Vale entre páginas, perfis e aparelhos; fica só na memória do servidor e o conteúdo
// (que pode ter segredos) nunca é devolvido à página.
// Regras: nada é herdado pela POSIÇÃO (o destino é substituído por inteiro; ações de plugin ganham actionid novo, com as configurações copiadas); o que o destino
// não suporta é recusado ou retirado, com aviso. Colar não muda a trava de "Executar comando"/"Abrir arquivo ou pasta": ela continua valendo na hora do toque.
import fs from 'node:fs';
import path from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';
import { UPLOADS } from './env.ts';
import { MAX_PAGES, PAGE_NAME_MAX, STRIDE, emptyButton } from './config.ts';
import type { Action, Button, Page, Store } from './config.ts';
import { cleanAction, ValueError } from './actions.ts';
import { isTimer, newTid } from './timers.ts';
import { CAR_TYPES, carAllowed, itemsOf } from './items.ts';
import { applyDefaultControls, controlOf } from './layout.ts';
import type { ControlKind } from './layout.ts';
import { invalidateRaw } from './render.ts';
import { removeUpload } from './safe-file.ts';
import { tr } from './i18n.ts';
import { slice } from './util.ts';

const MAX_TOTAL_PAGES = 200;
type Source = { file: string; kind: ControlKind };
export type Clip =
  | { what: 'button'; name: string; button: Button; folders: Page[]; files: Map<string, Buffer>; from: Source }
  | { what: 'page'; name: string; page: Page; folders: Page[]; files: Map<string, Buffer>; from: Source };
export type Failure = { erro: string; code: number; cheio?: boolean };
export type Done = { ok: true; id?: number; aviso?: string };

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const kindOf = (store: Store, slot: number): ControlKind => (store.knobs ? controlOf(slot).kind : 'key');
const face = (k: ControlKind): string => (k === 'zone' || k === 'dialPress' ? 'key' : k);
export const filled = (b: Button): boolean => !!(b.action || b.alt || b.image || (b.label && b.label.trim()) || b.color || b.bg);

/** Todas as ações de um botão, inclusive as de dentro de sequências, giro, carrossel e "ao segurar". */
function walkActions(b: Button, fn: (a: Action) => void): void {
  const walk = (v: unknown): void => {
    if (!v || typeof v !== 'object') return;
    if (typeof (v as Action).type === 'string') fn(v as Action);
    if ((v as Action).type !== 'plugin') for (const x of Object.values(v)) walk(x);   // dentro das configurações de plugin não se mexe
  };
  walk(b.action); walk(b.alt); for (const x of b.car?.extra ?? []) walk(x.action);
}

// ---------- copiar ----------
function folderPages(store: Store, buttons: Button[], seen: Set<number> = new Set()): Page[] {
  const out: Page[] = [];
  for (const b of buttons) {
    if (b.action?.type !== 'folder') continue;
    const pg = store.getPage(Number(b.action.page));
    if (!pg || pg.parent === undefined || pg.tmp || seen.has(pg.id)) continue;
    seen.add(pg.id); out.push(clone(pg), ...folderPages(store, pg.buttons, seen));
  }
  return out;
}
function readFiles(pages: Page[], buttons: Button[]): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const add = (f: string | null | undefined) => { if (f && !out.has(f)) try { out.set(f, fs.readFileSync(path.join(UPLOADS, path.basename(f)))); } catch { /* arquivo sumiu: a cópia fica sem ele */ } };
  for (const pg of pages) { add(pg.bg?.file); for (const b of pg.buttons) { add(b.image); add(b.bg); } }
  for (const b of buttons) { add(b.image); add(b.bg); }
  return out;
}
export function copyButton(store: Store, pid: number, slot: number): Clip | Failure {
  const pg = store.getPage(pid), b = store.getButton(pid, slot);
  if (!pg || pg.tmp || !b || !store.validSlot(slot)) return { erro: 'este botão não pode ser copiado', code: 400 };
  if (!filled(b)) return { erro: 'botão vazio: não há o que copiar', code: 400 };
  const button = clone(b), folders = folderPages(store, [button]);
  return { what: 'button', name: button.label || button.action?.type || '', button, folders, files: readFiles(folders, [button]), from: { file: store.file, kind: kindOf(store, slot) } };
}
export function copyPage(store: Store, pid: number): Clip | Failure {
  const pg = store.getPage(pid);
  if (!pg || pg.tmp || pg.dock || pg.parent !== undefined) return { erro: 'só dá para copiar uma página das abas', code: 400 };
  const page = clone(pg), folders = folderPages(store, page.buttons);
  return { what: 'page', name: page.name, page, folders, files: readFiles([page, ...folders], []), from: { file: store.file, kind: 'key' } };
}
export const clipSummary = (c: Clip | null): { what: string; name: string } | null => (c ? { what: c.what, name: c.name } : null);

// ---------- colar ----------
type Notes = Set<string>;
/** Ajusta o botão copiado ao controle de destino. null = não dá para colar ali (o motivo vai em `why`). */
function adapt(src: Button, from: ControlKind, store: Store, slot: number, notes: Notes): Button | { why: string } {
  const b = clone(src), kind = kindOf(store, slot), d200 = store.layout?.model === 'd200';
  delete b.dots;
  if (d200 && (itemsOf(b).some((x) => x.action?.type === 'slider') || b.alt?.type === 'slider')) return { why: 'este aparelho não tem controle deslizante' };
  if (face(from) !== face(kind) && itemsOf(b).some((x) => x.action?.type === 'plugin')) return { why: 'ação de plugin só pode ser colada no mesmo tipo de controle' };
  // o destino aceita esta ação? (as mesmas regras de quando se salva pela página)
  try { for (const x of itemsOf(b)) if (x.action && x.action.type !== 'plugin') cleanAction(x.action, false, store.layout ? { kind } : undefined); }
  catch (e) { return { why: e instanceof ValueError ? e.message : 'ação inválida' }; }
  if (b.alt && (kind === 'dial' || kind === 'swipe')) { delete b.alt; notes.add('a ação “ao segurar” não vale neste controle'); }
  if (b.bg && store.layout) { delete b.bg; notes.add('este aparelho não usa fundo por botão'); }
  if (b.car) {
    if (!carAllowed(store, slot) || (b.action && !CAR_TYPES.includes(b.action.type))) { delete b.car; notes.add('este controle não aceita carrossel: ficou só o primeiro item'); }
    else if (kind === 'zone' && b.car.switch === 'hold') { b.car.switch = 'tap'; notes.add('A faixa de toque não tem “segurar”: o carrossel passou a trocar de item ao tocar.'); }
  }
  return b;
}
/** Ids que identificam uma coisa só (plugin): a cópia ganha os seus. */
function freshIds(b: Button): void { walkActions(b, (a) => { if (a.type === 'plugin') a.actionid = randomUUID(); else if (isTimer(a)) a.tid = newTid(); }); }
let seq = 0;
/** Grava as imagens do botão colado: a do botão ganha nome novo; a de fundo mantém o nome (volta se tiver sido apagada). */
function writeImages(b: Button, files: Map<string, Buffer>, pid: number, slot: number): void {
  fs.mkdirSync(UPLOADS, { recursive: true });
  if (b.image) {
    const data = files.get(b.image);
    if (!data) b.image = null;
    else { const n = `p${pid}_b${slot}_${Date.now()}${seq++ % 1000}${path.extname(b.image)}`; fs.writeFileSync(path.join(UPLOADS, n), data); b.image = n; }
  }
  if (b.bg && !keepFile(b.bg, files)) delete b.bg;
}
function keepFile(name: string, files: Map<string, Buffer>): boolean {
  const p = path.join(UPLOADS, path.basename(name)); if (fs.existsSync(p)) return true;
  const data = files.get(name); if (!data) return false;
  fs.mkdirSync(UPLOADS, { recursive: true }); fs.writeFileSync(p, data); return true;
}
const touch = (b: Button): void => { b.imgrev = randomInt(1, 2 ** 30); };
const notePages = (notes: Notes): string | undefined => (notes.size ? [...notes].map((x) => tr(x)).join(' ') : undefined);

/** Instala as páginas copiadas (`roots` = a página colada, se houver, e as subpastas) com ids novos, acertando quem aponta para elas. `buttons` = botões soltos colados junto. */
function installPages(store: Store, clip: Clip, roots: Page[], loose: { b: Button; pid: number; slot: number }[], notes: Notes): Map<number, number> {
  const map = new Map<number, number>(), pages = [...roots, ...clip.folders].map(clone), ids = pages.map((p) => p.id);
  for (const id of ids) map.set(id, store.cfg.next_id++);
  const sameStore = store.file === clip.from.file;
  const retarget = (b: Button): void => walkActions(b, (a) => {
    if (a.type === 'folder' && a.page !== undefined) a.page = map.get(Number(a.page)) ?? 0;
    else if (a.type === 'page' && a.op === 'goto') {
      const to = map.get(Number(a.page));
      if (to !== undefined) a.page = to;
      else if (!sameStore || !store.getPage(Number(a.page))) { a.page = 0; notes.add('um botão “ir para página” apontava para uma página que não existe aqui: escolha o destino'); }
    }
  });
  const max = store.pageLen;
  pages.forEach((pg, k) => {
    const old = pg.id; pg.id = map.get(old)!;
    if (k >= roots.length) pg.parent = map.get(pg.parent!) ?? loose[0]?.pid ?? pg.parent;
    delete pg.apps; if (pg.bg?.file && !keepFile(pg.bg.file, clip.files)) delete pg.bg;
    const next: Button[] = Array.from({ length: max }, emptyButton);
    let hidden = 0;
    pg.buttons.forEach((src, slot) => {
      if (!filled(src)) return;
      if (slot >= max || (store.layout && !store.validSlot(slot))) { hidden++; return; }
      const b = adapt(src, kindFrom(slot), store, slot, notes);
      if ('why' in b) { notes.add(b.why); return; }
      if (b.span) { if (store.layout || (slot % STRIDE) + b.span.c > store.geom.cols || Math.floor(slot / STRIDE) + b.span.r > store.geom.rows) delete b.span; }
      retarget(b); freshIds(b); writeImages(b, clip.files, pg.id, slot); touch(b); next[slot] = b;
      if (!store.layout && slot >= store.slots) hidden++;
    });
    if (hidden) notes.add('alguns botões não aparecem na grade deste aparelho (ficam guardados)');
    pg.buttons = next;
    if (store.knobs) applyDefaultControls(pg.buttons);
  });
  for (const x of loose) retarget(x.b);
  store.cfg.pages.push(...pages);
  return map;
}
/** Tipo do controle de um slot numa página vinda de qualquer aparelho (slots 0..47 = teclas; 48..79 só existem no N4). */
const kindFrom = (slot: number): ControlKind => (slot >= 48 ? controlOf(slot).kind : 'key');

export function pasteButton(store: Store, clip: Clip, pid: number, slot: number, replace: boolean): Done | Failure {
  if (clip.what !== 'button') return { erro: 'o que foi copiado é uma página: use “Colar página”', code: 400 };
  const pg = store.getPage(pid), was = store.getButton(pid, slot);
  if (!pg || pg.tmp || !was || !store.validSlot(slot)) return { erro: 'posição inválida', code: 400 };
  if (!store.layout) for (let i = 0; i < pg.buttons.length; i++) {
    const sp = store.spanOf(pid, i);
    if (i !== slot && (sp.c > 1 || sp.r > 1) && store.rectSlots(i, sp.c, sp.r).includes(slot)) return { erro: 'esta posição faz parte de um botão juntado', code: 400 };
  }
  const notes: Notes = new Set(), b = adapt(clip.button, clip.from.kind, store, slot, notes);
  if ('why' in b) return { erro: b.why, code: 400 };
  if (filled(was) && !replace) return { erro: 'o botão de destino não está vazio', code: 409, cheio: true };
  if (store.cfg.pages.length + clip.folders.length > MAX_TOTAL_PAGES) return { erro: 'subpastas demais', code: 400 };
  // o tamanho: o do destino fica; um botão juntado copiado só leva o tamanho se couber ali
  const size = was.span; const want = b.span; delete b.span;
  installPages(store, clip, [], [{ b, pid, slot }], notes);
  freshIds(b); writeImages(b, clip.files, pid, slot); touch(b);
  if (b.label.trim() === '') delete b.labelPos;
  if (was.image) removeUpload(path.join(UPLOADS, was.image));
  pg.buttons[slot] = emptyButton();   // a junção é conferida com a célula ainda vazia (merge só aceita retângulo vazio)
  if (size) b.span = size;
  else if (want && !store.layout) { if (store.merge(pid, slot, want.c, want.r)) notes.add('o botão juntado não cabe ali: ficou em 1x1'); else b.span = pg.buttons[slot]!.span!; }
  pg.buttons[slot] = b;
  invalidateRaw(pid, slot); store.bumpSlot(pid, slot); store.gcFolders(); store.cfg.rev++; store.save();
  const aviso = notePages(notes);
  return { ok: true, ...(aviso ? { aviso } : {}) };
}

/** Cria uma página nova (nas abas) com o conteúdo copiado; `after` = id da página depois da qual ela entra. */
export function pastePage(store: Store, clip: Clip, after?: number): Done | Failure {
  if (clip.what !== 'page') return { erro: 'o que foi copiado é um botão: escolha o botão de destino', code: 400 };
  if (store.topPages().length >= MAX_PAGES) return { erro: `máximo de ${MAX_PAGES} páginas`, code: 400 };
  if (store.cfg.pages.length + clip.folders.length + 1 > MAX_TOTAL_PAGES) return { erro: 'subpastas demais', code: 400 };
  const notes: Notes = new Set(), at = after === undefined ? -1 : store.cfg.pages.findIndex((p) => p.id === after);
  const names = new Set(store.topPages().map((p) => p.name));
  let name = clip.page.name;
  for (let n = 1; names.has(name); n++) { const suf = n === 1 ? ` (${tr('cópia')})` : ` (${tr('cópia')} ${n})`; name = slice(clip.page.name, 0, PAGE_NAME_MAX - suf.length) + suf; }
  const map = installPages(store, clip, [clip.page], [], notes), id = map.get(clip.page.id)!, pg = store.getPage(id)!;
  pg.name = name; delete pg.parent;
  if (at >= 0) { store.cfg.pages.splice(store.cfg.pages.indexOf(pg), 1); store.cfg.pages.splice(at + 1, 0, pg); }
  if (clip.page.apps?.length) notes.add('os apps vinculados à página não foram copiados');
  store.cfg.rev++; store.save();
  const aviso = notePages(notes);
  return { ok: true, id, ...(aviso ? { aviso } : {}) };
}
