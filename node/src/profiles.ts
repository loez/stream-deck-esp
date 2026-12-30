// Perfis: cada perfil é um conjunto de páginas com a sua grade (config.json + settings.json). Cada MODELO de placa (tamanho da tela, ex. "320x240") usa um perfil;
// ao conectar uma placa de outro tamanho, o servidor monta uma CÓPIA do perfil atual compactada para a grade dela. Se os botões não couberem, avisa e cria um perfil vazio.
// O perfil "main" continua nos arquivos de sempre (data/config.json e data/settings.json); os outros ficam em data/profiles/<id>/.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomInt } from 'node:crypto';
import { DATA, UPLOADS } from './env.ts';
import { Store, emptyButton, newPage, loadCfg, readCfg, defaultCfg, STRIDE, dockCellsFor, validDockPos, ensureDockExit, D200_DOCK_SLOTS } from './config.ts';
import { writeAtomic, keepBackup, readJson, quarantine, hasQuarantined, reportRecovery, holdUploads } from './safe-file.ts';
import { CTL_BASE, D200, D200_WIDE_SLOT, isFactoryControl, hasKnobs } from './layout.ts';
import type { Config, Page, Button } from './config.ts';
import { DEFAULT_SETTINGS, DEFAULT_SCREEN, modelSettings, limitsFor, loadSettings, saveSettings, slotCount } from './settings.ts';
import type { Settings, Screen } from './settings.ts';
import { bgFiles } from './background.ts';
import { snapshot, toTrash } from './trash.ts';

const used = (b: Button): boolean => !!(b.action || b.image || (b.label && b.label.trim()) || b.color || b.bg);
/** Nomes de perfil que o servidor cria sozinho: o principal e as cópias por tamanho de tela ("Principal (1024x600)"). */
const AUTO_PROFILE = /^Principal( \(\d+x\d+\))*( \d+)?$/;
/** O usuário montou algo nesta configuração? Não contam: a página inicial vazia, os knobs de fábrica do N4 e o "Início" que a barra fixa ganha sozinha. */
export function cfgHasContent(cfg: Config, knobs = false): boolean {
  if (cfg.bg?.file) return true;
  const pages = cfg.pages.filter((p) => !p.tmp);
  if (pages.filter((p) => !p.dock).length > 1) return true;
  return pages.some((pg) => (!pg.dock && (pg.name !== 'Principal' || !!pg.apps?.length || !!pg.bg?.file)) || pg.buttons.some((b, slot) => {
    if (!used(b) && !b.alt && !b.car) return false;
    if (knobs && isFactoryControl(slot, b)) return false;
    const autoHome = pg.dock && b.action?.type === 'page' && b.action.op === 'home' && !b.alt && !b.car && !b.image && !b.color && !b.bg && !b.label?.trim();
    return !autoHome;
  }));
}
export type NoFit = { page: string; need: number; have: number };
export type Adapted = { cfg: Config; moved: number } | { nofit: NoFit[] };

/** Recoloca a faixa dos controles (slots >= CTL_BASE) numa página refeita. */
function keepControls(pg: Page, ctl: Button[]): void { if (!ctl.length) return; while (pg.buttons.length < CTL_BASE) pg.buttons.push(emptyButton()); pg.buttons.length = CTL_BASE; pg.buttons.push(...ctl); }

/** Monta a configuração para a grade `tgt`: páginas cujos botões já cabem ficam como estão; nas outras, os botões com conteúdo são reposicionados em ordem,
 *  ocupando o primeiro espaço livre (botões juntados são reduzidos se preciso). Não altera `cfg`. Se algum botão não couber, devolve onde faltou lugar. */
export function adaptConfig(cfg: Config, tgt: Settings, src?: Settings): Adapted {
  const out: Config = structuredClone(cfg), cols = tgt.cols, rows = tgt.rows, slots = Math.max(slotCount(tgt), STRIDE * rows), nofit: NoFit[] = [];
  if (tgt.model === 'd200') {   // sem fundo nem botões juntados; barra fixa só embaixo, em cima ou à esquerda (a janela larga não se divide)
    delete out.bg;
    if (out.dock && (!validDockPos(out.dock.pos, D200) || !out.pages.some((p) => p.id === out.dock!.id && p.dock))) { delete out.dock; out.pages = out.pages.filter((p) => !p.dock); }
    for (const pg of out.pages) { delete pg.bg; for (const b of pg.buttons) delete b.span; }
  }
  const sameGrid = !!src && src.cols === cols && src.rows === rows;   // mesma grade (o próprio backup): nada muda de lugar, nem o que está escondido sob a barra
  const dk = out.dock, blocked = new Set<number>(), absent = new Set<number>();   // células da grade tomadas pela barra fixa (índice linha*cols+coluna)
  if (tgt.model === 'd200') absent.add((Math.floor(D200_WIDE_SLOT / STRIDE)) * cols + (D200_WIDE_SLOT % STRIDE) + 1);
  for (const k of absent) blocked.add(k);
  if (dk) for (const c of dockCellsFor(dk.pos, cols, rows, tgt.model, dk.wide !== false)) blocked.add(c.k);
  const grow = (pg: Page) => { while (pg.buttons.length < slots) pg.buttons.push(emptyButton()); };
  let moved = 0;
  for (const pg of out.pages) {
    const items = pg.buttons.map((b, slot) => ({ b, slot })).filter((x) => x.slot < CTL_BASE && used(x.b));   // controles (slots >= CTL_BASE) não entram no encaixe
    if (pg.dock) {   // a barra fixa guarda os botões na linha/coluna dela (no D200 nos próprios slots das teclas)
      if (!dk) { grow(pg); continue; }
      const dockSlots = dockCellsFor(dk.pos, cols, rows, tgt.model, dk.wide !== false).map((c) => c.slot), allowed = new Set(dockSlots);
      const anyPos = (slot: number) => (tgt.model === 'd200' ? D200_DOCK_SLOTS.has(slot) : slot < cols || (slot % STRIDE === 0 && slot / STRIDE < rows));
      const ok = items.every((x) => allowed.has(x.slot)) || (sameGrid && items.every((x) => anyPos(x.slot)) && items.some((x) => allowed.has(x.slot) || (tgt.model === 'd200' && x.slot === D200_WIDE_SLOT)));
      if (ok) { grow(pg); continue; }
      if (items.length > dockSlots.length) { nofit.push({ page: pg.name, need: items.length, have: dockSlots.length }); continue; }
      const ctl = pg.buttons.slice(CTL_BASE);
      pg.buttons = Array.from({ length: slots }, emptyButton);
      items.forEach((x, j) => { const b = x.b; delete b.span; pg.buttons[dockSlots[j]!] = b; moved++; });
      keepControls(pg, ctl);
      continue;
    }
    const fits = items.every(({ b, slot }) => { const c = slot % STRIDE, r = Math.floor(slot / STRIDE), s = b.span ?? { c: 1, r: 1 }; return c + s.c <= cols && r + s.r <= rows && !(sameGrid ? absent : blocked).has(r * cols + c); });
    if (fits) { grow(pg); continue; }
    const taken = new Set<number>(blocked), place = (c: number, r: number): { col: number; row: number } | null => {
      for (let row = 0; row + r <= rows; row++) for (let col = 0; col + c <= cols; col++) {
        let free = true; for (let rr = 0; rr < r && free; rr++) for (let cc = 0; cc < c; cc++) if (taken.has((row + rr) * cols + col + cc)) { free = false; break; }
        if (free) return { col, row };
      }
      return null;
    };
    const buttons: Button[] = Array.from({ length: slots }, emptyButton); let fail = false;
    for (const { b } of items) {
      let c = Math.min(b.span?.c ?? 1, cols), r = Math.min(b.span?.r ?? 1, rows), at = place(c, r);
      if (!at && (c > 1 || r > 1)) { c = 1; r = 1; at = place(1, 1); }   // não coube juntado: tenta como botão simples
      if (!at) { fail = true; break; }
      for (let rr = 0; rr < r; rr++) for (let cc = 0; cc < c; cc++) taken.add((at.row + rr) * cols + at.col + cc);
      if (c > 1 || r > 1) b.span = { c, r }; else delete b.span;
      buttons[at.row * STRIDE + at.col] = b; moved++;
    }
    if (fail) { nofit.push({ page: pg.name, need: items.length, have: cols * rows - blocked.size }); continue; }
    const ctl = pg.buttons.slice(CTL_BASE);
    pg.buttons = buttons; keepControls(pg, ctl);
  }
  if (tgt.model === 'd200' && dk && !sameGrid) { const pg = out.pages.find((p) => p.id === dk.id); if (pg) { grow(pg); ensureDockExit(pg, dockCellsFor(dk.pos, cols, rows, tgt.model, dk.wide !== false)); } }   // barra vinda de outra placa (que tinha o deslizar)
  return nofit.length ? { nofit } : { cfg: out, moved };
}

type Meta = { id: string; name: string };
type Registry = { profiles: Meta[]; active: string; boards: Record<string, string> };   // boards: "320x240" -> id do perfil
export type Notice = { kind: 'nofit'; from: string; board: string; created: string; items: NoFit[] };
export const boardKey = (sc: Screen): string => `${sc.w}x${sc.h}`;

/** Grade inicial de uma tela: telas bem maiores que a da ES3C28P usam o máximo que cabe; as pequenas, a grade padrão (4x2). */
function defaultGrid(sc: Screen): { cols: number; rows: number } {
  const lim = limitsFor(sc), big = sc.w * sc.h > 2 * DEFAULT_SCREEN.w * DEFAULT_SCREEN.h;
  return big ? { cols: lim.cols[1], rows: lim.rows[1] } : { cols: Math.min(DEFAULT_SETTINGS.cols, lim.cols[1]), rows: Math.min(DEFAULT_SETTINGS.rows, lim.rows[1]) };
}
const slug = () => randomBytes(4).toString('hex');

export class Profiles {
  reg: Registry; notice: Notice | null = null;
  private regFile: string;
  readonly store: Store; readonly dir: string;
  /** Imagens usadas fora destes perfis (os outros aparelhos; workspaces.ts): uploads/ é compartilhada. */
  extraUsed: () => Set<string> = () => new Set();
  /** Os outros aparelhos também estão com os perfis legíveis? (workspaces.ts) */
  extraSafe: () => boolean = () => true;
  constructor(store: Store, dir: string = DATA) {
    this.store = store; this.dir = dir;
    this.regFile = path.join(dir, 'profiles.json');
    const r = this.openReg();
    this.reg = r ?? { profiles: [{ id: 'main', name: 'Principal' }], active: 'main', boards: {} };
    if (!r && fs.existsSync(this.files('main').settings)) this.reg.boards[boardKey(store.settings.screen)] = 'main';   // quem já usava o app: o perfil Principal pertence à placa da última grade salva
    if (!this.reg.profiles.some((p) => p.id === this.reg.active)) this.reg.active = this.reg.profiles[0]!.id;
    for (const [k, id] of Object.entries(this.reg.boards)) if (!this.reg.profiles.some((p) => p.id === id)) delete this.reg.boards[k];
    const act = this.reg.active; if (act !== 'main' && this.files(act).cfg !== store.file) store.loadFrom(this.files(act).cfg, this.files(act).settings);   // reinício: volta ao perfil que estava ativo
  }
  /** profiles.json. Corrompido: é posto de lado e a lista é refeita pelo .bak e pelas pastas de profiles/ (senão os outros perfis ficariam órfãos). */
  private openReg(): Registry | null {
    const parse = (file: string): Registry | 'missing' | 'bad' | 'unreadable' => {
      const r = readJson(file); if (r.state !== 'ok') return r.state;
      const j = r.value;
      return j && Array.isArray(j.profiles) && j.profiles.length && j.profiles.every((p: any) => typeof p?.id === 'string') && j.boards && typeof j.boards === 'object' ? j : 'bad';
    };
    const main = parse(this.regFile);
    if (main === 'missing') {
      const last = parse(this.regFile + '.bak'); if (typeof last === 'string') return null;   // nunca houve perfis além do principal
      reportRecovery({ file: this.regFile, copy: null, from: 'bak' }); this.rewriteReg(last); return last;   // recuperação interrompida
    }
    if (typeof main !== 'string') { keepBackup(this.regFile); return main; }
    // ilegível por permissão/trava: segue sem o registro, mas sem regravar por cima dele
    const copy = main === 'bad' ? quarantine(this.regFile) : null, bak = parse(this.regFile + '.bak');
    this.regReadOnly = copy === null;
    const reg: Registry = typeof bak !== 'string' ? bak : { profiles: [{ id: 'main', name: 'Principal' }], active: 'main', boards: {} };
    let ids: string[] = []; try { ids = fs.readdirSync(path.join(this.dir, 'profiles')); } catch { /* sem perfis extras */ }
    let n = 1;
    for (const id of ids) {
      if (reg.profiles.some((p) => p.id === id) || !fs.existsSync(this.files(id).cfg)) continue;
      reg.profiles.push({ id, name: `Recuperado ${n++}` });
      const sc = loadSettings(this.files(id).settings, this.store.layout?.model).screen; reg.boards[boardKey(sc)] ??= id;
    }
    if (typeof bak === 'string' && fs.existsSync(this.files('main').settings)) reg.boards[boardKey(this.store.settings.screen)] = 'main';
    reportRecovery({ file: this.regFile, copy, from: this.regReadOnly ? 'none' : typeof bak !== 'string' ? 'bak' : 'folders' });
    if (this.regReadOnly) holdUploads(); else this.rewriteReg(reg);
    return reg;
  }
  private rewriteReg(reg: Registry): void {
    try { writeAtomic(this.regFile, JSON.stringify(reg, null, 2)); } catch (e) { this.regReadOnly = true; holdUploads(); console.error('[perfis] não deu para regravar', this.regFile, e instanceof Error ? e.message : e); }
  }
  private regReadOnly = false;
  /** Dá para apagar imagens "sem uso" com segurança? Só se TODOS os perfis puderam ser lidos e não há arquivo corrompido guardado (ele ainda pode citar imagens). */
  safeToSweep(): boolean { return this.ownSafe() && this.extraSafe(); }
  ownSafe(): boolean {
    if (this.regReadOnly || this.store.readOnly || hasQuarantined(this.dir)) return false;
    return this.reg.profiles.every((p) => {
      const f = this.files(p.id).cfg; if (hasQuarantined(path.dirname(f))) return false;
      return p.id === this.reg.active || readCfg(f, slotCount(this.store.settings), this.storeOpts()).state === 'ok';
    });
  }
  files(id: string): { cfg: string; settings: string } { const d = id === 'main' ? this.dir : path.join(this.dir, 'profiles', id); return { cfg: path.join(d, 'config.json'), settings: path.join(d, 'settings.json') }; }
  private saveReg(): void { if (!this.regReadOnly) writeAtomic(this.regFile, JSON.stringify(this.reg, null, 2), { backup: true }); }
  get active(): Meta { return this.reg.profiles.find((p) => p.id === this.reg.active)!; }
  get(id: string): Meta | undefined { return this.reg.profiles.find((p) => p.id === id); }
  /** Dados de um perfil (o ativo vem da memória, os outros do disco). */
  read(id: string): { cfg: Config; settings: Settings } {
    if (id === this.reg.active) return { cfg: this.store.cfg, settings: this.store.settings };
    const f = this.files(id), settings = { ...loadSettings(f.settings, this.store.layout?.model), ...(this.store.settings.lang ? { lang: this.store.settings.lang } : {}) };
    return { cfg: loadCfg(f.cfg, slotCount(settings), this.storeOpts()), settings };
  }
  list() {
    return this.reg.profiles.map((p) => { const d = this.read(p.id); return { id: p.id, name: p.name, active: p.id === this.reg.active, screen: boardKey(d.settings.screen), grid: `${d.settings.cols}x${d.settings.rows}`, pages: d.cfg.pages.filter((x) => !x.dock && x.parent === undefined).length, boards: Object.entries(this.reg.boards).filter(([, id]) => id === p.id).map(([k]) => k) }; });
  }
  private storeOpts() { return { ...(this.store.layout ? { layout: this.store.layout } : {}), idBase: this.store.idBase }; }
  /** Todos os arquivos de imagem em uso, por estes perfis e pelos outros aparelhos (a limpeza de sobras não pode apagar nenhum). */
  usedImages(): Set<string> { const s = this.ownImages(); for (const f of this.extraUsed()) s.add(f); return s; }
  /** Só os arquivos de imagem destes perfis. */
  ownImages(): Set<string> { const s = new Set<string>(); for (const p of this.reg.profiles) { const c = this.read(p.id).cfg; for (const f of bgFiles(c)) s.add(f); for (const pg of c.pages) for (const b of pg.buttons) if (b.image) s.add(b.image); } return s; }

  /** Algum perfil tem coisa do usuário (botões, páginas, perfis criados por ele)? Arquivo ilegível conta como "tem": na dúvida, o aparelho não some. */
  hasContent(): boolean {
    if (!this.ownSafe()) return true;
    return this.reg.profiles.some((p) => !AUTO_PROFILE.test(p.name) || cfgHasContent(this.read(p.id).cfg, hasKnobs(this.store.layout)));
  }

  private uniqueName(base: string): string { let n = base, i = 2; while (this.reg.profiles.some((p) => p.name === n)) n = `${base} ${i++}`; return n; }
  /** Grava um perfil novo e devolve o id. As imagens enviadas são copiadas (cada perfil tem os próprios arquivos). */
  private write(name: string, cfg: Config, settings: Settings): string {
    const id = slug(), f = this.files(id); fs.mkdirSync(path.dirname(f.cfg), { recursive: true });
    let seq = 0;
    for (const pg of cfg.pages) pg.buttons.forEach((b, slot) => {
      if (!b.image) return; const ext = path.extname(b.image) || '.png', nn = `p${pg.id}_b${slot}_${Date.now()}${seq++}${ext}`;
      try { fs.copyFileSync(path.join(UPLOADS, b.image), path.join(UPLOADS, nn)); b.image = nn; b.imgrev = randomInt(1, 2 ** 30); } catch { b.image = null; }
    });
    writeAtomic(f.cfg, JSON.stringify(cfg, null, 2)); saveSettings(settings, f.settings);
    this.reg.profiles.push({ id, name: this.uniqueName(name) }); this.saveReg(); return id;
  }
  /** Grades candidatas para a tela `sc`, da mais confortável à maior que o tamanho mínimo do dedo permite (telas bem maiores que a de origem usam só a maior). */
  private candidates(base: Settings, sc: Screen): Settings[] {
    if (this.store.layout) return [{ ...base, ...modelSettings(this.store.layout.model), font: base.font, lang: base.lang }];
    const lim = limitsFor(sc), font = Math.min(Math.max(base.font, lim.font[0]), lim.font[1]), mk = (cols: number, rows: number): Settings => ({ ...base, screen: sc, cols, rows, font });
    if (sc.w * sc.h > base.screen.w * base.screen.h) return [mk(lim.cols[1], lim.rows[1])];
    const cmf = mk(Math.min(base.cols, defaultGrid(sc).cols), Math.min(base.rows, defaultGrid(sc).rows)), max = mk(Math.min(base.cols, lim.cols[1]), Math.min(base.rows, lim.rows[1]));
    return cmf.cols === max.cols && cmf.rows === max.rows ? [max] : [cmf, max];
  }
  /** Encaixa uma configuração (importada) na grade da placa `sc`: usa a grade do próprio `base` se a tela comporta; senão tenta a confortável e a maior permitida. Não grava nada. */
  fit(cfg: Config, base: Settings, sc: Screen): { cfg: Config; settings: Settings; moved: number } | { nofit: NoFit[] } {
    const lim = limitsFor(sc, this.store.layout?.model), own: Settings = { ...base, screen: sc, font: Math.min(Math.max(base.font, lim.font[0]), lim.font[1]), ...(this.store.layout ? { cols: modelSettings(this.store.layout.model).cols, rows: modelSettings(this.store.layout.model).rows, status: false, model: this.store.layout.model } : {}) };
    const list = base.cols <= lim.cols[1] && base.rows <= lim.rows[1] ? [own] : this.candidates(own, sc); let last: NoFit[] = [];
    for (const s of list) { const r = adaptConfig(cfg, s, base); if (!('nofit' in r)) return { cfg: r.cfg, settings: s, moved: r.moved }; last = r.nofit; }
    return { nofit: last };
  }
  /** Cria um perfil a partir de uma configuração importada (já encaixada por fit), liga à placa e o ativa. As imagens precisam já estar em uploads/. */
  addImported(name: string, fitted: { cfg: Config; settings: Settings }, sc: Screen): string {
    const id = this.write(name, fitted.cfg, fitted.settings); this.bind(sc, id); this.activate(id); this.notice = null; return id;
  }
  /** Perfil vazio já no tamanho da tela. */
  createEmpty(name: string, sc: Screen): string {
    if (this.store.layout) { const settings: Settings = { ...modelSettings(this.store.layout.model), lang: this.store.settings.lang }; return this.write(name, defaultCfg(slotCount(settings), this.storeOpts()), settings); }
    const { cols, rows } = defaultGrid(sc), settings: Settings = { ...DEFAULT_SETTINGS, lang: this.store.settings.lang, screen: sc, cols, rows, font: Math.min(Math.max(DEFAULT_SETTINGS.font, limitsFor(sc).font[0]), limitsFor(sc).font[1]) };
    return this.write(name, { rev: 1, next_id: 2, current: 1, pages: [newPage(1, 'Principal', slotCount(settings))], stride: STRIDE }, settings);
  }
  /** Cópia do perfil `srcId` compactada para a tela `sc`. Devolve o id novo ou onde faltou lugar. */
  copyFor(srcId: string, sc: Screen, name: string): { id: string; moved: number } | { nofit: NoFit[] } {
    const src = this.read(srcId); let last: NoFit[] = [];
    for (const tgt of this.candidates(src.settings, sc)) {   // tenta a grade confortável e, se não couber, a maior permitida
      const r = adaptConfig(src.cfg, tgt, src.settings);
      if (!('nofit' in r)) return { id: this.write(name, r.cfg, tgt), moved: r.moved };
      last = r.nofit;
    }
    return { nofit: last };
  }
  activate(id: string): void {
    if (id === this.reg.active || !this.get(id)) return;
    const f = this.files(id); this.store.loadFrom(f.cfg, f.settings); this.reg.active = id; this.saveReg();
  }
  bind(sc: Screen, id: string): void { this.reg.boards[boardKey(sc)] = id; this.saveReg(); }

  /** Uma placa se apresentou com a tela `sc`: escolhe (ou cria) o perfil dela e o ativa. Devolve true se algo mudou. */
  onScreen(sc: Screen): boolean {
    const key = boardKey(sc), bound = this.reg.boards[key];
    if (bound && this.get(bound)) { const sw = bound !== this.reg.active; this.activate(bound); return this.store.setScreen(sc) || sw; }
    const cur = this.store.settings.screen;
    if ((cur.w === sc.w && cur.h === sc.h) || !Object.values(this.reg.boards).includes(this.reg.active)) { this.bind(sc, this.reg.active); return this.store.setScreen(sc); }   // tela igual à do perfil ativo, ou perfil que ainda não é de nenhuma placa (instalação nova): a placa o adota
    const from = this.active, r = this.copyFor(from.id, sc, `${from.name} (${key})`);
    if ('nofit' in r) {   // não coube: a placa ganha um perfil vazio e o usuário é avisado
      const nid = this.createEmpty(`${from.name} (${key})`, sc); this.bind(sc, nid); this.activate(nid);
      this.notice = { kind: 'nofit', from: from.name, board: key, created: this.get(nid)!.name, items: r.nofit }; return true;
    }
    this.bind(sc, r.id); this.activate(r.id); this.notice = null; return true;
  }
  /** Usa o perfil `id` na placa de tela `sc`: se o perfil é de outro tamanho de tela, monta uma cópia compactada (ou devolve o erro). */
  use(id: string, sc: Screen): { ok: true; id: string } | { erro: string; nofit?: NoFit[] } {
    const p = this.get(id); if (!p) return { erro: 'perfil inexistente' };
    const d = this.read(id);
    if (d.settings.screen.w === sc.w && d.settings.screen.h === sc.h) { this.bind(sc, id); this.activate(id); this.store.setScreen(sc); return { ok: true, id }; }
    const r = this.copyFor(id, sc, `${p.name} (${boardKey(sc)})`);
    if ('nofit' in r) return { erro: `o perfil "${p.name}" não cabe nesta placa: crie um perfil novo`, nofit: r.nofit };
    this.bind(sc, r.id); this.activate(r.id); return { ok: true, id: r.id };
  }
  rename(id: string, name: string): boolean { const p = this.get(id); if (!p || !name) return false; p.name = name; this.saveReg(); return true; }
  remove(id: string): string | null {
    const p = this.get(id); if (!p) return 'perfil inexistente';
    if (id === this.reg.active) return 'não dá para apagar o perfil em uso: ative outro antes';
    if (this.reg.profiles.length <= 1) return 'precisa existir ao menos um perfil';
    const old = this.read(id).cfg, imgs = new Set([...bgFiles(old), ...old.pages.flatMap((pg) => pg.buttons.map((b) => b.image).filter(Boolean) as string[])]);
    if (!toTrash(this.files(id).cfg, [...snapshot(old).values()])) return 'não deu para guardar as configurações dos plugins: o perfil não foi apagado';
    this.reg.profiles = this.reg.profiles.filter((x) => x.id !== id); for (const [k, v] of Object.entries(this.reg.boards)) if (v === id) delete this.reg.boards[k];
    this.saveReg();
    if (id !== 'main') fs.rmSync(path.dirname(this.files(id).cfg), { recursive: true, force: true }); else { for (const f of [this.files('main').cfg, this.files('main').cfg + '.bak']) fs.rmSync(f, { force: true }); }
    if (this.safeToSweep()) { const still = this.usedImages(); for (const f of imgs) if (!still.has(f)) fs.rmSync(path.join(UPLOADS, f), { force: true }); }
    return null;
  }
}
