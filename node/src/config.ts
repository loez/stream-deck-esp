// Configuração (config.json): páginas, cada uma com N botões. "current" é a página mostrada na placa.
// Mesmo formato do servidor Python: {"rev","next_id","current","pages":[{"id","name","buttons":[{label,action,color,image,imgrev} x N]}]}
import fs from 'node:fs';
import { CFG_FILE, UPLOADS, DEFAULT_NAMES } from './env.ts';
import path from 'node:path';
import { setLang } from './i18n.ts';
import { randomInt } from 'node:crypto';
import { loadSettings, saveSettings, geometry, slotCount, slotOf, tileBox, STRIDE, MAX_SLOTS, MARGIN_X, GAP } from './settings.ts';
import { CTL, TOTAL_SLOTS, D200_WIDE_SLOT, controlOf, slotsOf, hasKnobs, applyDefaultControls, d200Slot } from './layout.ts';
import type { DeviceLayout } from './layout.ts';
import { writeAtomic, keepBackup, readJson, quarantine, reportRecovery, holdUploads, removeUpload } from './safe-file.ts';
import { randomUUID } from 'node:crypto';
import { normalize, viewOf } from './items.ts';
import type { Carousel } from './items.ts';
import { keepOriginal, lost, snapshot, toTrash, keepPrevious } from './trash.ts';
import type { Kept } from './trash.ts';
import type { Settings, Geom, Screen } from './settings.ts';
export { STRIDE, MAX_SLOTS };

// Cada página guarda os botões numa grade virtual de STRIDE colunas ("slot" = linha*STRIDE + coluna; 8 colunas) e tem pelo menos STRIDE*linhas slots.
// A grade escolhida (settings.ts) mostra só uma parte dela; o resto fica guardado, escondido, e volta se a grade crescer.
// Configurações antigas (4 colunas virtuais) são migradas ao carregar: cada botão mantém linha e coluna (só muda o número do slot); o original fica em config.json.bak-stride4.
/** Versão inicial das imagens dos botões (o campo "img" do /api/deck: a placa só baixa de novo quando ele MUDA, comparando por igualdade). Recomeçar do 1 a cada reinício
 *  do servidor fazia o valor novo coincidir com o que a placa já guardava, e ela ficava com a imagem antiga (ex.: "..."). Agora cada execução parte de um número aleatório
 *  (dentro de int32, que é o que a placa lê), então valores de execuções diferentes não se confundem. Modo legado = 1, como o servidor Python (paridade nos testes). */
const REV0 = DEFAULT_NAMES ? 1 : randomInt(1, 2 ** 30);
export const LABEL_MAX = 30, MAX_PAGES = 20, PAGE_NAME_MAX = 20;

export type Action = { type: string; [k: string]: any };
/** Tamanho do título em relação à fonte da grade (ausente = normal). */
export type TitleSize = 'sm' | 'lg' | 'xl';
export type Button = { label: string; action: Action | null; alt?: Action | null;   // alt: ação ao SEGURAR o botão na placa
   color: string | null; image: string | null; imgrev: number; span?: { c: number; r: number };
   labelPos?: 'top'; titleColor?: string; titleSize?: TitleSize; bg?: string; car?: Carousel; dots?: [number, number] };   // car: carrossel (items.ts); dots: só nas cópias de viewOf() [visível, total]
    // bg: imagem de fundo própria do botão (arquivo em uploads/; background.ts)   // span: botão juntado (ocupa c colunas x r linhas a partir deste slot); ausente = 1x1. labelPos: título em cima (ausente = embaixo, o padrão)
/** Um botão como a placa o desenha: retângulo em pixels e índice da placa (linha*colunas + coluna) do canto superior esquerdo. */
export type Tile = { pid: number; slot: number; i: number; c: number; r: number; x: number; y: number; w: number; h: number };   // pid: a página dona do botão (a atual, ou a barra fixa)
/** Fundo atrás dos botões (background.ts). file '' = esta página não usa fundo, mesmo havendo um para todas. area só vale no N4. */
export type BgArea = 'strip' | 'full';
export type Background = { file: string; area?: BgArea };
export type Page = { id: number; name: string; buttons: Button[]; apps?: { name: string; bundle: string }[];   // apps: a página aparece quando um deles está em foco
  bg?: Background; parent?: number; autoBack?: boolean; tmp?: boolean; dock?: boolean };   // dock: a BARRA FIXA (página oculta que a placa mostra sobre qualquer página; ver Store.dockCells)   // tmp: página temporária só em memória (histórico de notificações, notify.ts): nunca é gravada   // parent: é uma SUBPASTA (página oculta, criada por um botão "Subpasta" da página parent); autoBack: depois de uma ação nela, volta à página de origem
export const DOCK_POS = ['bottom', 'top', 'left', 'right'] as const;
export const D200_DOCK_POS = ['bottom', 'top', 'left'] as const;   // D200: à direita não existe porque a janela larga ocupa as duas últimas colunas da última linha
export type DockPos = typeof DOCK_POS[number];
/** Posição aceita pela barra fixa neste aparelho (no D200, qualquer lado exceto à direita). */
export const validDockPos = (pos: unknown, layout: DeviceLayout | null = null): pos is DockPos =>
  ((layout?.model === 'd200' ? D200_DOCK_POS : DOCK_POS) as readonly string[]).includes(String(pos));
/** Células da barra fixa na grade: j = posição na barra, k = índice na placa, slot = slot na página da barra.
 *  No D200 cada botão da barra mora no próprio slot da tecla (ex.: embaixo = 16, 17, 18 e, com wide = true, 19) para a janela larga manter o tamanho 458x196. */
export function dockCellsFor(pos: DockPos, cols: number, rows: number, model?: string, wide = true): { j: number; k: number; slot: number }[] {
  if (model === 'd200') {
    const ks = pos === 'bottom' ? (wide ? [10, 11, 12, 13] : [10, 11, 12]) : pos === 'top' ? [0, 1, 2, 3, 4] : pos === 'left' ? [0, 5, 10] : [];
    return ks.map((k, j) => ({ j, k, slot: d200Slot(k) }));
  }
  const horiz = pos === 'bottom' || pos === 'top', n = horiz ? cols : rows, out: { j: number; k: number; slot: number }[] = [];
  for (let j = 0; j < n; j++) {
    const k = pos === 'bottom' ? (rows - 1) * cols + j : pos === 'top' ? j : pos === 'left' ? j * cols : j * cols + cols - 1;
    out.push({ j, k, slot: horiz ? j : j * STRIDE });
  }
  return out;
}
const filled = (b: Button | undefined): boolean => !!(b && (b.action || b.image || (b.label && b.label.trim()) || b.color || b.bg));
/** Todos os slots que a barra do D200 pode usar, em qualquer posição. */
export const D200_DOCK_SLOTS: ReadonlySet<number> = new Set(D200_DOCK_POS.flatMap((p) => dockCellsFor(p, 5, 3, 'd200').map((c) => c.slot)));
/** D200 (sem deslizar nem knobs): a barra cobre o "Voltar" e o "Início" das páginas, então ela mesma precisa ter uma saída. Sem nenhuma, põe "Início" na 1ª célula livre. */
export function ensureDockExit(pg: Page, cells: { slot: number }[]): void {
  const exit = (b: Button | undefined) => b?.action?.type === 'page' && (b.action.op === 'home' || b.action.op === 'up');
  if (cells.some((c) => exit(pg.buttons[c.slot]))) return;
  const free = cells.find((c) => !filled(pg.buttons[c.slot]));
  if (free) pg.buttons[free.slot] = { ...emptyButton(), action: { type: 'page', op: 'home' }, imgrev: 1 };
}
/** Barra fixa: uma linha (embaixo/em cima) ou coluna (esquerda/direita) da grade que mostra sempre os botões da página `id`, em qualquer página. No D200 com `pos === 'bottom'`, `wide: false` deixa a janela larga livre por página. */
export type Dock = { id: number; pos: DockPos; wide?: boolean };
export type Config = { rev: number; next_id: number; current: number; pages: Page[]; autoswitch?: boolean; stride?: number; dock?: Dock; home?: number; bg?: Background; plate?: number };   // plate: opacidade (%) das placas sobre o fundo (ausente = 0, transparente)   // home: página principal escolhida (ausente = a primeira)   // stride: colunas da grade virtual (ausente = 4, formato antigo)   // autoswitch: false desliga a troca automática

export const emptyButton = (): Button => ({ label: '', action: null, color: null, image: null, imgrev: 1 });
export const newPage = (id: number, name: string, slots: number): Page => ({ id, name, buttons: Array.from({ length: slots }, emptyButton) });

/** Refaz o vetor de botões de uma página de `from` para `to` colunas virtuais, mantendo linha e coluna de cada botão. */
export function restride(buttons: Button[], from: number, to: number): Button[] {
  const rows = Math.ceil(buttons.length / from), out: Button[] = Array.from({ length: rows * to }, emptyButton);
  buttons.forEach((b, i) => { const r = Math.floor(i / from), c = i % from; if (c < to) out[r * to + c] = b; });
  return out;
}

/** Aparelho ligado por USB ao servidor: `layout` diz qual (no N4 liga os slots 48..79); `idBase` = início da faixa de ids de página (N4: 10000, a primeira é a 10001; D200: 20000). */
export type StoreOpts = { layout?: DeviceLayout; idBase?: number };
export const ID_SPAN = 10_000;
const TMP_PAGE_IDS = 900_000;

/** Configuração nova (uma página "Principal"). */
export function defaultCfg(N: number, opts: StoreOpts = {}): Config {
  const knobs = hasKnobs(opts.layout), id = (opts.idBase ?? 0) + 1, pg = newPage(id, 'Principal', knobs ? TOTAL_SLOTS : N);
  if (knobs) applyDefaultControls(pg.buttons);
  return { rev: 1, next_id: id + 1, current: id, pages: [pg], ...(DEFAULT_NAMES ? {} : { stride: STRIDE }) };   // config nova já nasce no formato atual (sem isso o próximo carregamento a migraria de novo)
}

/** Garante que todos os ids de página estão na faixa (idBase, idBase+ID_SPAN) — importação de um backup de outro aparelho. Se precisar mudar, renumera páginas (e quem aponta para elas),
 *  renomeia as imagens do backup (`files`) e dá actionid novo às ações de plugin. Altera `cfg` e `files`. Devolve true se mudou. */
export function rebaseIds(cfg: Config, files: Record<string, Buffer>, idBase: number): boolean {
  if (cfg.pages.every((p) => p.id >= TMP_PAGE_IDS || (p.id > idBase && p.id < idBase + ID_SPAN))) return false;   // ids altos = páginas especiais (histórico de notificações)
  const map = new Map(cfg.pages.map((p, k) => [p.id, idBase + 1 + k])), to = (v: unknown): any => map.get(Number(v)) ?? v;
  const walk = (a: any): void => {
    if (!a || typeof a !== 'object') return;
    if ((a.type === 'page' || a.type === 'folder') && a.page !== undefined) a.page = to(a.page);
    if (a.type === 'plugin') { a.actionid = randomUUID(); return; }
    if (a.type === 'widget' && a.tid) a.tid = randomUUID();   // cronômetro/contagem: a cópia em outro aparelho conta separado
    for (const v of Object.values(a)) walk(v);
  };
  const old = { ...files }; for (const n of Object.keys(files)) delete files[n];
  let seq = 0;
  for (const pg of cfg.pages) {
    pg.id = to(pg.id); if (pg.parent !== undefined) pg.parent = to(pg.parent);
    pg.buttons.forEach((b, slot) => {
      walk(b.action); walk(b.alt); for (const x of b.car?.extra ?? []) walk(x.action);
      if (b.image && old[b.image]) { const n = `p${pg.id}_b${slot}_${Date.now()}${seq++}${path.extname(b.image)}`; files[n] = old[b.image]!; b.image = n; }
    });
  }
  for (const f of [cfg.bg?.file, ...cfg.pages.flatMap((p) => [p.bg?.file, ...p.buttons.map((b) => b.bg)])]) if (f && old[f]) files[f] = old[f]!;   // os fundos guardam o nome
  cfg.current = to(cfg.current); if (cfg.home !== undefined) cfg.home = to(cfg.home); if (cfg.dock) cfg.dock = { ...cfg.dock, id: to(cfg.dock.id) };
  cfg.next_id = idBase + 1 + cfg.pages.length;
  return true;
}

export type CfgRead = { state: 'ok'; cfg: Config } | { state: 'missing' | 'bad' | 'unreadable' };
/** Lê um config.json sem efeitos colaterais (só a cópia .bak-stride da migração): distingue "não existe" de "corrompido". */
export function readCfg(file: string, N: number, opts: StoreOpts = {}): CfgRead {
  const read = readJson(file);
  if (read.state !== 'ok') return { state: read.state };
  const len = hasKnobs(opts.layout) ? TOTAL_SLOTS : N, max = hasKnobs(opts.layout) ? TOTAL_SLOTS : MAX_SLOTS;
  try {
    let c: any = read.value;
    if (!('pages' in c)) {   // formato antigo (uma página só): vira a página "Principal"
      const btns: Button[] = (c.buttons || []).slice(0, N);
      while (btns.length < N) btns.push(emptyButton());
      c = { rev: c.rev ?? 1, next_id: 2, current: 1, pages: [{ id: 1, name: 'Principal', buttons: btns }] };
    }
    const from = Number(c.stride) || 4;
    if (!DEFAULT_NAMES && from !== STRIDE) {   // migra a grade virtual de `from` para STRIDE colunas (cada botão mantém linha e coluna); guarda uma cópia da configuração original
      try { const bak = `${file}.bak-stride${from}`; if (!fs.existsSync(bak)) fs.copyFileSync(file, bak); } catch { /* sem cópia: segue */ }
      for (const pg of c.pages) pg.buttons = restride(pg.buttons, from, STRIDE);
    }
    if (!DEFAULT_NAMES) c.stride = STRIDE;
    for (const pg of c.pages) {
      while (pg.buttons.length < len) pg.buttons.push(emptyButton());
      pg.buttons = pg.buttons.slice(0, max);
      for (const b of pg.buttons) normalize(b);
    }
    if (!c.pages.some((pg: Page) => pg.id === c.current && !pg.dock)) c.current = (c.pages.find((pg: Page) => !pg.dock) ?? c.pages[0]).id;
    if (c.dock && !validDockPos(c.dock.pos, opts.layout)) delete c.dock;
    if (c.dock && !c.pages.some((pg: Page) => pg.id === c.dock.id && pg.dock)) delete c.dock;   // a página da barra sumiu: barra desligada
    if (c.dock && (opts.layout?.model !== 'd200' || c.dock.pos !== 'bottom' || c.dock.wide !== false)) delete c.dock.wide;
    return { state: 'ok', cfg: c as Config };
  } catch {
    return { state: 'bad' };   // JSON válido, mas sem a estrutura de uma configuração
  }
}
/** Configuração para CONSULTA (perfil que não está em uso): a do arquivo; se ele está corrompido, a última gravação boa; senão, uma nova. */
export function loadCfg(file: string, N: number, opts: StoreOpts = {}): Config {
  let r = readCfg(file, N, opts);
  if (r.state === 'bad' || r.state === 'unreadable') r = readCfg(file + '.bak', N, opts);
  return r.state === 'ok' ? r.cfg : defaultCfg(N, opts);
}

export class Store {
  cfg: Config;
  onSave: (() => void)[] = [];               // ouvintes: o host de plugins reconcilia atribuições e páginas ativas a cada mudança salva
  history: number[] = [];                    // páginas visitadas (ação "voltar"); só em memória
  dockRev: number[];                         // idem a viewRev, para os botões da barra fixa: NÃO sobe a cada troca de página (a placa não baixa a barra de novo)
  viewRev: number[];                         // por slot: muda quando o que a placa deve mostrar naquele botão muda (troca de página ou edição da página atual)
  readonly layout: DeviceLayout | null;      // null = placa ESP (só a grade); senão, um aparelho ligado por USB ao servidor
  readonly idBase: number;
  private opts: StoreOpts;
  file: string;                              // arquivo do perfil carregado (muda em loadFrom)
  settings: Settings; geom: Geom;            // grade e fonte escolhidas (settings.json, ao lado do config.json)
  constructor(file: string = CFG_FILE, settingsFile?: string, opts: StoreOpts = {}) {
    this.file = file; this.settingsFile = settingsFile;
    this.opts = opts; this.layout = opts.layout ?? null; this.idBase = opts.idBase ?? 0;
    const n = hasKnobs(this.layout) ? TOTAL_SLOTS : MAX_SLOTS; this.viewRev = Array(n).fill(REV0); this.dockRev = Array(n).fill(REV0 + 500_000);
    this.settings = loadSettings(settingsFile, this.layout?.model); if (!this.layout) setLang(this.settings.lang); this.geom = geometry(this.settings);   // o idioma é do app: só o Store do ESP o define
    const before = fs.existsSync(file) ? Number((() => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).stride; } catch { return 4; } })()) || 4 : STRIDE;
    this.cfg = this.open(file); this.known = snapshot(this.cfg);
    if (!DEFAULT_NAMES && before !== STRIDE && fs.existsSync(file)) this.save();   // grava a configuração já migrada
  }
  /** O arquivo do perfil não pôde ser lido nem posto de lado: não gravar por cima dele. */
  readOnly = false;
  private known = new Map<string, Kept>();    // itens de plugin da última gravação (trash.ts)
  /** Carrega o perfil para USO. Arquivo corrompido: é posto de lado, a última gravação boa volta (e é regravada) e o usuário é avisado. */
  private open(file: string): Config {
    const n = slotCount(this.settings), r = readCfg(file, n, this.opts);
    this.readOnly = false;
    if (r.state === 'ok') { keepOriginal(file); keepBackup(file); return r.cfg; }   // a cópia única vem antes de qualquer gravação   // instalação que ainda não tinha .bak passa a ter já na abertura
    if (r.state === 'missing') {   // sumiu com cópia boa ao lado: recuperação interrompida (disco cheio, queda) não vira configuração vazia
      const last = readCfg(file + '.bak', n, this.opts); if (last.state !== 'ok') return defaultCfg(n, this.opts);
      reportRecovery({ file, copy: null, from: 'bak' }); this.rewrite(file, last.cfg); return last.cfg;
    }
    // "não consegui ler" (permissão, arquivo preso) não é corrupção: o arquivo fica onde está e não é sobrescrito
    const copy = r.state === 'bad' ? quarantine(file) : null, bak = readCfg(file + '.bak', n, this.opts), cfg = bak.state === 'ok' ? bak.cfg : defaultCfg(n, this.opts);
    this.readOnly = copy === null;
    reportRecovery({ file, copy, from: this.readOnly ? 'none' : bak.state === 'ok' ? 'bak' : 'default' });
    if (this.readOnly) holdUploads(); else this.rewrite(file, cfg);
    return cfg;
  }
  /** Regrava o arquivo recuperado; se não der (disco cheio), nada mais é gravado nem apagado nesta sessão, e o .bak fica como está. */
  private rewrite(file: string, cfg: Config): void {
    try { writeAtomic(file, JSON.stringify(cfg, null, 2)); } catch (e) { this.readOnly = true; holdUploads(); console.error('[config] não deu para regravar', file, e instanceof Error ? e.message : e); }
  }
  private settingsFile?: string;
  /** Troca o perfil carregado: guarda o atual e carrega a configuração e a grade de outros arquivos (o idioma é do app, não do perfil). Quem ouve onSave reconcilia plugins e páginas. */
  loadFrom(file: string, settingsFile: string): void {
    this.save();
    const lang = this.settings.lang;
    this.file = file; this.settingsFile = settingsFile;
    this.settings = { ...loadSettings(settingsFile, this.layout?.model), ...(lang ? { lang } : {}) }; this.geom = geometry(this.settings);
    this.cfg = this.open(file); this.known = snapshot(this.cfg); this.history = [];
    this.bumpAll(); this.save();
  }
  /** Slots guardados por página (4 x linhas). */
  get slots(): number { return slotCount(this.settings); }
  /** Tamanho do vetor de botões de uma página (com controles: TOTAL_SLOTS). */
  get pageLen(): number { return this.knobs ? TOTAL_SLOTS : this.slots; }
  /** Tem controles fora da grade (N4)? */
  get knobs(): boolean { return hasKnobs(this.layout); }
  /** Este slot pode ser editado/acionado neste aparelho? */
  validSlot(i: number): boolean { return Number.isInteger(i) && (this.layout ? slotsOf(this.layout).includes(i) : i >= 0 && i < this.slots); }
  /** Medidas da imagem do botão (pid, slot): na grade, o tile; no N4, a tela do controle (knob e faixa: 176x112, o trecho da faixa). */
  boxOf(pid: number, slot: number): Geom {
    if (!this.layout) { const sp = this.spanOf(pid, slot); return this.tileBox(sp.c, sp.r); }
    if (this.layout.model === 'd200') { const w = this.layout.wide; return slot === D200_WIDE_SLOT ? { ...this.geom, w: w.w, h: w.h, textW: w.w - 7 } : this.geom; }
    const kind = controlOf(slot).kind; if (kind === 'key' || kind === 'swipe') return this.geom;
    const z = this.layout.zones; return { ...this.geom, w: z.w, h: z.h, textW: z.w - 7 };
  }
  /** Índice do botão na placa (linha*colunas + coluna) -> slot da página; null se fora da grade. */
  slotOfBoard(i: number): number | null { return Number.isInteger(i) && i >= 0 && i < this.geom.count ? slotOf(i, this.settings.cols) : null; }
  /** Muda a grade/fonte: guarda, completa as páginas com slots vazios e faz a placa reler tudo. */
  /** A placa informou o tamanho/densidade da tela (/api/deck?w=&h=&ppi=): se mudou, a geometria é recalculada e a placa relê tudo. */
  setScreen(sc: Screen): boolean {
    const cur = this.settings.screen;
    if (cur.w === sc.w && cur.h === sc.h && cur.ppi === sc.ppi) return false;
    this.setSettings({ ...this.settings, screen: sc }); return true;
  }
  setSettings(s: Settings): void {
    this.settings = s; if (!this.layout) setLang(s.lang); this.geom = geometry(s); saveSettings(s, this.settingsFile);
    this.padPages(this.cfg);
    this.bumpAll(); this.save();
  }

  private padPages(c: Config): void { for (const pg of c.pages) while (pg.buttons.length < this.pageLen) pg.buttons.push(emptyButton()); }
  save(): void {
    if (this.layout) this.padPages(this.cfg);   // páginas criadas com `slots` ganham a faixa dos controles
    const cur = this.getPage(this.cfg.current), out = this.cfg.pages.some((p) => p.tmp) ? { ...this.cfg, pages: this.cfg.pages.filter((p) => !p.tmp), current: cur?.tmp ? (cur.parent !== undefined && this.getPage(cur.parent) ? cur.parent : this.cfg.pages[0]!.id) : this.cfg.current } : this.cfg;
    if (!this.readOnly) {   // o que ia sumir vai para a lixeira; se não der, vale uma cópia do arquivo anterior (e sem ela, nada é regravado)
      const items = snapshot(out);
      if (toTrash(this.file, lost(this.known, items)) || keepPrevious(this.file)) { writeAtomic(this.file, JSON.stringify(out, null, 2), { backup: true }); this.known = items; }
    }
    for (const f of this.onSave) { try { f(); } catch (e) { console.error('[onSave]', e); } }
  }
  getPage(pid: number): Page | undefined { return this.cfg.pages.find((p) => p.id === pid); }
  /** Tamanho (em células) do botão neste slot; 1x1 se não foi juntado ou o valor guardado é inválido. */
  spanOf(pid: number, slot: number): { c: number; r: number } {
    if (this.layout) return { c: 1, r: 1 };   // telas fisicamente separadas: não há botões juntados
    const s = this.getButton(pid, slot)?.span;
    return s && Number.isInteger(s.c) && Number.isInteger(s.r) && s.c >= 1 && s.r >= 1 && (s.c > 1 || s.r > 1) ? { c: s.c, r: s.r } : { c: 1, r: 1 };
  }
  /** Medidas (px, faixa do nome, texto) de um botão de c x r células. */
  tileBox(c: number, r: number): Geom { return tileBox(this.geom, c, r); }
  /** Botões da página como a placa os desenha. Um botão juntado só aparece inteiro dentro da grade visível; se não cabe, fica escondido e as células dele aparecem sozinhas.
   *  `useSpans = false`: cada célula é um botão 1x1 (firmware que não conhece botões juntados). */
  tiles(pid: number, useSpans = true, blocked?: Set<number>): Tile[] {
    const pg = this.getPage(pid), g = this.geom, out: Tile[] = [], claimed: boolean[] = new Array(g.count).fill(false);
    if (!pg) return out;
    if (blocked) for (const k of blocked) claimed[k] = true;   // células tomadas pela barra fixa: os botões da página nelas ficam guardados, escondidos
    for (let k = 0; k < g.count; k++) {
      if (claimed[k]) continue;
      const col = k % g.cols, row = Math.floor(k / g.cols), slot = slotOf(k, g.cols);
      let { c, r } = useSpans ? this.spanOf(pid, slot) : { c: 1, r: 1 };
      if (c > 1 || r > 1) {
        if (col + c > g.cols || row + r > g.rows) { claimed[k] = true; continue; }   // não cabe na grade atual: escondido (guardado)
        if (blocked) { let hit = false; for (let rr = 0; rr < r; rr++) for (let cc = 0; cc < c; cc++) if (blocked.has((row + rr) * g.cols + col + cc)) hit = true; if (hit) { claimed[k] = true; continue; } }   // invade a barra fixa: escondido
        let free = true; for (let rr = 0; rr < r; rr++) for (let cc = 0; cc < c; cc++) if (claimed[(row + rr) * g.cols + col + cc]) free = false;
        if (!free) { c = 1; r = 1; }   // cruza outro botão juntado (não deveria acontecer): mostra 1x1
      }
      for (let rr = 0; rr < r; rr++) for (let cc = 0; cc < c; cc++) claimed[(row + rr) * g.cols + col + cc] = true;
      const tb = tileBox(g, c, r);
      out.push({ pid, slot, i: k, c, r, x: MARGIN_X + col * (g.w + GAP), y: g.top + row * (g.h + GAP), w: tb.w, h: tb.h });
    }
    return out;
  }
  // ---------- barra fixa ----------
  /** Página da barra fixa, se ela está ligada. */
  dockPage(): Page | undefined { const d = this.cfg.dock; return d ? this.getPage(d.id) : undefined; }
  /** Células da barra na grade atual: j = posição na barra, k = índice na placa, slot = onde o botão fica guardado na página da barra. */
  dockCells(): { j: number; k: number; slot: number }[] {
    const d = this.cfg.dock, g = this.geom; if (!d || !this.dockPage()) return [];
    return dockCellsFor(d.pos, g.cols, g.rows, this.layout?.model, d.wide !== false);
  }
  /** Botões da barra como a placa os desenha (juntados só ao longo da barra). */
  dockTiles(useSpans = true): Tile[] {
    const d = this.cfg.dock, pg = this.dockPage(), g = this.geom, cells = this.dockCells(), out: Tile[] = [];
    if (!d || !pg) return out;
    const horiz = d.pos === 'bottom' || d.pos === 'top';
    for (let j = 0; j < cells.length; j++) {
      const cell = cells[j]!, sp = useSpans ? this.spanOf(pg.id, cell.slot) : { c: 1, r: 1 }, along = horiz ? sp.c : sp.r, n = Math.min(Math.max(1, along), cells.length - j);   // não passa do fim da barra
      let free = true; for (let q = 1; q < n; q++) { const b = pg.buttons[cells[j + q]!.slot]; if (b && (b.action || b.image || b.label || b.color || b.bg)) free = false; }   // células cobertas por um botão juntado são ignoradas; se alguma tiver conteúdo (grade mudou), mostra 1x1
      const len = free ? n : 1, c = horiz ? len : 1, r = horiz ? 1 : len, col = cell.k % g.cols, row = Math.floor(cell.k / g.cols), tb = tileBox(g, c, r);
      out.push({ pid: pg.id, slot: cell.slot, i: cell.k, c, r, x: MARGIN_X + col * (g.w + GAP), y: g.top + row * (g.h + GAP), w: tb.w, h: tb.h });
      j += len - 1;
    }
    return out;
  }
  /** Botões que a PLACA mostra com a página `pid`: os da página (menos as células da barra fixa) mais os da barra. Sem barra: o mesmo que tiles(). */
  boardTiles(pid: number, useSpans = true): Tile[] {
    const cells = this.dockCells(); if (!cells.length) return this.tiles(pid, useSpans);
    return [...this.tiles(pid, useSpans, new Set(cells.map((c) => c.k))), ...this.dockTiles(useSpans)];
  }
  /** O botão que a placa toca/arrasta no índice `bi` da grade: página e slot de origem (a barra fixa vale em qualquer página). null = não existe ali. */
  boardSource(bi: number, useSpans = true): { pid: number; slot: number } | null {
    const t = this.boardTiles(this.cfg.current, useSpans).find((x) => x.i === bi); return t ? { pid: t.pid, slot: t.slot } : null;
  }
  /** Versão da imagem de um botão da placa (a barra tem a própria, que não muda a cada página). */
  revOf(t: Pick<Tile, 'pid' | 'slot'>): number { return t.pid === this.cfg.dock?.id ? this.dockRev[t.slot]! : this.viewRev[t.slot]!; }
  /** A página está na placa agora (é a atual ou é a barra fixa)? */
  isShown(pid: number): boolean { return pid === this.cfg.current || pid === this.cfg.dock?.id; }
  /** Avisa que o botão (pid, slot) mudou: sobe a versão se a placa o mostra. Devolve true se subiu. */
  bumpSlot(pid: number, slot: number): boolean {
    let did = false;
    if (pid === this.cfg.current) { this.viewRev[slot]!++; did = true; }
    if (pid === this.cfg.dock?.id) { this.dockRev[slot]!++; did = true; }
    return did;
  }
  /** D200: cada posição usa teclas diferentes; o conteúdo das teclas acompanha a barra, ocupando as células livres dela (o que não couber fica guardado). */
  private followDock(pg: Page, cells: { slot: number }[]): void {
    const shown = new Set(cells.map((c) => c.slot)), free = cells.map((c) => c.slot).filter((s) => !filled(pg.buttons[s]));
    for (const from of [...D200_DOCK_SLOTS].sort((a, b) => a - b)) {
      if (from === D200_WIDE_SLOT || shown.has(from) || !filled(pg.buttons[from])) continue;   // o da janela larga é próprio dela: fica guardado e volta com a barra embaixo
      const to = free.shift(); if (to === undefined) return;
      pg.buttons[to] = pg.buttons[from]!; pg.buttons[from] = emptyButton();
    }
  }
  /** Liga/muda/desliga a barra fixa. Ao ligar pela primeira vez cria a página dela (oculta). */
  setDock(pos: DockPos | null, wide = true): void {
    if (pos === null) { delete this.cfg.dock; this.bumpAll(); this.save(); return; }
    if (!validDockPos(pos, this.layout)) return;
    let pg = this.dockPage();
    if (!pg) { pg = newPage(this.cfg.next_id++, 'Barra fixa', this.slots); pg.dock = true; this.cfg.pages.push(pg); }
    this.cfg.dock = { id: pg.id, pos, ...(this.layout?.model === 'd200' && pos === 'bottom' && !wide ? { wide: false } : {}) };
    if (this.layout?.model === 'd200') { const cells = this.dockCells(); this.followDock(pg, cells); ensureDockExit(pg, cells); }
    for (const b of pg.buttons) delete b.span;   // a orientação mudou: os botões juntados antigos não valem mais (o conteúdo fica)
    this.bumpAll(); this.save();
  }
  /** Retângulo (em slots da grade virtual) ocupado por um botão c x r ancorado em `slot`. */
  rectSlots(slot: number, c: number, r: number): number[] {
    const col = slot % STRIDE, row = Math.floor(slot / STRIDE), out: number[] = [];
    for (let rr = 0; rr < r; rr++) for (let cc = 0; cc < c; cc++) out.push((row + rr) * STRIDE + col + cc);
    return out;
  }
  /** Junta c x r células a partir de `slot` num só botão. Devolve a mensagem de erro, ou null se deu certo. Só vale se TODAS as células (retângulo contínuo, então todas conectadas) estão vazias: sem ação, imagem, título nem cor. */
  merge(pid: number, slot: number, c: number, r: number): string | null {
    const pg = this.getPage(pid); if (!pg) return 'página inexistente';
    if (this.layout) return 'este aparelho não permite juntar botões';
    if (!Number.isInteger(slot) || slot < 0 || slot >= pg.buttons.length) return 'posição inválida';
    if (!Number.isInteger(c) || !Number.isInteger(r) || c < 1 || r < 1 || (c === 1 && r === 1)) return 'tamanho inválido (para voltar a 1x1 use Separar)';
    const col = slot % STRIDE, row = Math.floor(slot / STRIDE);
    if (pg.dock) {   // barra fixa: só junta ao longo da própria barra
      const horiz = this.cfg.dock?.pos === 'bottom' || this.cfg.dock?.pos === 'top';
      if (horiz ? (r !== 1 || row !== 0 || col + c > this.geom.cols) : (c !== 1 || col !== 0 || row + r > this.geom.rows)) return 'na barra fixa só dá para juntar ao longo dela';
    } else
    if (col + c > this.geom.cols || row + r > this.geom.rows) return 'não cabe na grade';   // a grade VISÍVEL (um botão que passa dela ficaria escondido)
    const mine = new Set(this.rectSlots(slot, c, r));
    for (let i = 0; i < pg.buttons.length; i++) {   // não pode cruzar outro botão juntado
      if (i === slot) continue; const sp = this.spanOf(pid, i); if (sp.c === 1 && sp.r === 1) continue;
      if (this.rectSlots(i, sp.c, sp.r).some((x) => mine.has(x))) return 'cruza outro botão juntado: separe-o primeiro';
    }
    const busy = this.rectSlots(slot, c, r).filter((x) => { const b = pg.buttons[x]!; return !!(b.action || b.image || (b.label && b.label.trim()) || b.color || b.bg); });
    if (busy.length) return busy.length === 1 ? 'só dá para juntar botões vazios: um dos botões tem conteúdo (limpe-o primeiro)' : `só dá para juntar botões vazios: ${busy.length} dos botões têm conteúdo (limpe-os primeiro)`;
    pg.buttons[slot]!.span = { c, r }; return null;
  }
  unmerge(pid: number, slot: number): boolean {
    const b = this.getButton(pid, slot); if (!b || !b.span) return false; delete b.span; return true;
  }
  /** Troca dois controles de lugar (só com layout). Tecla <-> trecho da faixa vale; knob <-> knob leva junto o aperto e o trecho da faixa; os demais só entre iguais.
   *  Devolve os slots que mudaram (para redesenhar) ou o erro. Não salva. */
  swapControls(pid: number, a: number, b: number): { slots: number[] } | { erro: string } {
    const pg = this.getPage(pid); if (!pg || !this.knobs || a === b || !this.validSlot(a) || !this.validSlot(b)) return { erro: 'posições inválidas' };
    const x = controlOf(a), y = controlOf(b), face = (k: string) => (k === 'zone' ? 'key' : k);
    if (face(x.kind) !== face(y.kind)) return { erro: 'estes controles não podem trocar de lugar' };
    const pairs: [number, number][] = x.kind === 'dial' ? [[a, b], [CTL.dialPress + x.i, CTL.dialPress + y.i], [CTL.zone + x.i, CTL.zone + y.i]] : [[a, b]];
    for (const [i, j] of pairs) [pg.buttons[i], pg.buttons[j]] = [pg.buttons[j]!, pg.buttons[i]!];
    return { slots: pairs.flat() };
  }
  /** Páginas que aparecem como abas (as subpastas ficam ocultas). */
  topPages(): Page[] { return this.cfg.pages.filter((p) => p.parent === undefined && !p.dock); }
  /** A página principal: a escolhida pelo usuário ou, sem escolha (ou se ela sumiu), a primeira. */
  homeId(): number { const top = this.topPages(); return (top.find((p) => p.id === this.cfg.home) ?? top[0]!).id; }
  /** A página de topo que contém esta (a própria, se não é subpasta). */
  topOf(pid: number): number { let pg = this.getPage(pid), n = 0; while (pg && pg.parent !== undefined && n++ < 20) pg = this.getPage(pg.parent); return pg ? pg.id : pid; }
  /** Apaga subpastas que nenhum botão "Subpasta" aponta mais (botão limpo, trocado ou página apagada), com as imagens enviadas delas. Retorna true se mudou algo. */
  gcFolders(): boolean {
    let changed = false;
    for (;;) {
      const used = new Set<number>();
      for (const pg of this.cfg.pages) for (const b of pg.buttons) if (b.action?.type === 'folder' && Number.isInteger(Number(b.action.page))) used.add(Number(b.action.page));
      const dead = this.cfg.pages.filter((p) => p.parent !== undefined && !p.tmp && !used.has(p.id));
      if (!dead.length) return changed;
      for (const pg of dead) {
        for (const bb of pg.buttons) if (bb.image) removeUpload(path.join(UPLOADS, bb.image));
        this.cfg.pages.splice(this.cfg.pages.indexOf(pg), 1); this.history = this.history.filter((h) => h !== pg.id);
        if (this.cfg.current === pg.id) { this.cfg.current = pg.parent !== undefined && this.getPage(pg.parent) ? pg.parent : this.cfg.pages[0]!.id; this.bumpAll(); }
      }
      changed = true;
    }
  }
  /** O botão como o aparelho o mostra (carrossel: o item visível). Sem carrossel é o próprio getButton. */
  view(pid: number, i: number): Button | undefined { const b = this.getButton(pid, i); return b && viewOf(b); }
  getButton(pid: number, i: number): Button | undefined {
    const pg = this.getPage(pid);
    return pg && i >= 0 && i < pg.buttons.length ? pg.buttons[i] : undefined;
  }
  /** Troca a configuração inteira (importação de backup): páginas completadas até o tamanho da grade, versões novas para a placa e a página redesenharem tudo. */
  replaceConfig(c: Config): void {
    c.rev = this.cfg.rev + 1; this.cfg = c; this.history = [];
    this.padPages(c);
    this.bumpAll(); this.save();
  }
  bumpAll(dock = true): void { for (let k = 0; k < this.viewRev.length; k++) { this.viewRev[k]!++; if (dock) this.dockRev[k]!++; } this.cfg.rev++; }
  /** Muda a página mostrada na placa (guarda o histórico para "voltar"). */
  switchTo(pid: number, push = true): void {
    if (pid === this.cfg.current || !this.getPage(pid) || this.getPage(pid)!.dock) return;
    if (push) { this.history.push(this.cfg.current); this.history.splice(0, Math.max(0, this.history.length - 20)); }
    this.cfg.current = pid; this.bumpAll(false); this.save();   // a barra fixa não muda com a página: sua versão fica
  }
}
