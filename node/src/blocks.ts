// Blocos prontos, modelos de página e perfis por aplicativo: o que aproveita uma tela grande (ex.: 8x6 = 48 botões) sem montar tudo à mão.
//  - BLOCOS: botões JUNTADOS já configurados (relógio 2x2, "Tocando agora" 3x3, controle de volume alto, mixer de áudio...), inseridos a partir de um botão vazio.
//  - MODELOS de página: "Painel" (dashboard de widgets) e "Mixer de áudio": uma página nova montada pelo empacotador, que usa o que couber na grade e evita a barra fixa.
//  - PERFIS por app: uma página nova com os atalhos do app (VS Code, Figma, Photoshop, Premiere, Chrome), vinculada ao app para trocar sozinha quando ele vem para a frente.
// Tudo é só configuração do servidor (nenhum firmware novo): a placa recebe botões juntados e deslizantes como sempre.
import type { DeviceLayout } from './layout.ts';
import { CTL, controlOf, hasKnobs, applyDefaultControls, D200_WIDE_SLOT } from './layout.ts';
import { tr } from './i18n.ts';
import { newPage, STRIDE } from './config.ts';
import type { Action, Button, Page, Store } from './config.ts';
import { platform } from './platform/index.ts';
import { slotOf } from './settings.ts';

export type Item = { dx: number; dy: number; c: number; r: number; action: Action; label?: string };
export type BlockDef = { id: string; name: string; desc: string; sizes: [number, number][]; make: (c: number, r: number) => Item[] };

const widget = (kind: string): Action => ({ type: 'widget', kind });
const one = (action: Action, label = ''): ((c: number, r: number) => Item[]) => (c, r) => [{ dx: 0, dy: 0, c, r, action, ...(label ? { label } : {}) }];

/** Canais do mixer por sistema: o geral e os apps que costumam ter som. No Mac só o Spotify e o Music têm controle de volume próprio. */
export function mixerChannels(os: string = platform.id): { label: string; action: Action }[] {
  const app = (label: string, key: string) => ({ label, action: { type: 'slider', mode: 'appvolume', app: key } as Action });
  const master = { label: 'Geral', action: { type: 'slider', mode: 'volume' } as Action };
  if (os === 'darwin') return [master, app('Spotify', 'spotify'), app('Música', 'music'), { label: 'Brilho', action: { type: 'slider', mode: 'brightness', sens: 24 } }];
  return [master, app('Spotify', 'spotify'), app('Discord', 'discord'), app('Chrome', 'chrome'), app('Firefox', 'firefox')];
}

export const BLOCKS: BlockDef[] = [
  { id: 'clock', name: 'Relógio', desc: 'Hora e data grandes', sizes: [[2, 2], [2, 1]], make: one(widget('clock')) },
  { id: 'weather', name: 'Clima', desc: 'Tempo e temperatura', sizes: [[2, 2], [2, 1]], make: one(widget('weather')) },
  { id: 'nowplaying', name: 'Tocando agora', desc: 'Capa e faixa; tocar = play/pausa', sizes: [[3, 3], [2, 2], [3, 1]], make: one(widget('nowplaying')) },
  { id: 'resources', name: 'Monitor de recursos', desc: 'CPU, GPU e RAM ao vivo', sizes: [[3, 2], [2, 2], [4, 1]], make: (c, r) => [{ dx: 0, dy: 0, c, r, action: { type: 'resources', res: 'all', ...(r === 1 ? { layout: 'line' } : {}) } }] },
  { id: 'notifications', name: 'Notificações', desc: 'Notificações do navegador; tocar abre o histórico', sizes: [[2, 2], [2, 1]], make: one(widget('notifications')) },
  { id: 'volume', name: 'Volume (deslizante alto)', desc: 'Volume geral do sistema', sizes: [[1, 4], [1, 3], [1, 2]], make: one({ type: 'slider', mode: 'volume' }, 'Volume') },
  { id: 'volume-h', name: 'Volume (deslizante largo)', desc: 'Volume geral do sistema', sizes: [[4, 1], [3, 1], [2, 1]], make: one({ type: 'slider', mode: 'volume', axis: 'h' }, 'Volume') },
  { id: 'brightness', name: 'Brilho (deslizante alto)', desc: 'Brilho da tela do computador (relativo)', sizes: [[1, 4], [1, 3], [1, 2]], make: one({ type: 'slider', mode: 'brightness', sens: 24 }, 'Brilho') },
  { id: 'mixer', name: 'Mixer de áudio', desc: 'Um deslizante por app (geral, Spotify...); cada um pode trocar de app depois', sizes: [[5, 4], [4, 4], [3, 3], [3, 2], [2, 2]],
    make: (c, r) => mixerChannels().slice(0, c).map((ch, k) => ({ dx: k, dy: 0, c: 1, r, action: ch.action, label: ch.label })) },
];
/** Aparelho com telas separadas: só as peças de 1x1 (deslizantes ficam de fora: não há arrasto; volume é nos knobs). */
const N4_BLOCKS: BlockDef[] = BLOCKS.filter((b) => ['clock', 'weather', 'nowplaying', 'resources', 'notifications'].includes(b.id))
  .map((b) => ({ ...b, sizes: [[1, 1]] as [number, number][], make: b.id === 'resources' ? one({ type: 'resources', res: 'all' }) : b.make }));
export const blockById = (id: unknown, layout: DeviceLayout | null = null): BlockDef | undefined => blocksFor(layout).find((b) => b.id === id);

// ---------- ocupação da grade ----------
/** Células da grade visível que a barra fixa toma (na página da própria barra: só as células dela). */
const dockCells = (store: Store): Set<number> => new Set(store.dockCells().map((c) => c.k));
const isEmpty = (b: Button | undefined): boolean => !!b && !b.action && !b.image && !(b.label && b.label.trim()) && !b.color && !b.bg;

const spanIn = (b: Button | undefined): { c: number; r: number } => { const s = b?.span; return s && Number.isInteger(s.c) && Number.isInteger(s.r) && s.c >= 1 && s.r >= 1 ? { c: s.c, r: s.r } : { c: 1, r: 1 }; };
/** Grade de ocupação (índice da placa -> ocupado?) da página: botões com conteúdo, células cobertas por botões juntados e as células da barra fixa (ela fica por cima da página). */
export function occupancy(store: Store, pg: Page): boolean[] {
  const g = store.geom, occ: boolean[] = new Array(g.count).fill(false);
  for (const k of dockCells(store)) occ[k] = true;
  for (let k = 0; k < g.count; k++) {
    const slot = slotOf(k, g.cols), b = pg.buttons[slot], sp = spanIn(b);
    if (!isEmpty(b) || sp.c > 1 || sp.r > 1) {
      occ[k] = true;
      for (let rr = 0; rr < sp.r; rr++) for (let cc = 0; cc < sp.c; cc++) { const q = (Math.floor(k / g.cols) + rr) * g.cols + (k % g.cols) + cc; if (q < g.count && k % g.cols + cc < g.cols) occ[q] = true; }
    }
  }
  return occ;
}
const fits = (store: Store, occ: boolean[], col: number, row: number, c: number, r: number): boolean => {
  const g = store.geom; if (col < 0 || row < 0 || col + c > g.cols || row + r > g.rows) return false;
  for (let rr = 0; rr < r; rr++) for (let cc = 0; cc < c; cc++) { const k = (row + rr) * g.cols + col + cc; if (k >= g.count || occ[k]) return false; }   // count: no D200 a célula depois da janela larga não existe
  return true;
};
function put(store: Store, pg: Page, occ: boolean[], col: number, row: number, it: Item): void {
  const g = store.geom, slot = slotOf(row * g.cols + col, g.cols), b = pg.buttons[slot]!;
  b.action = it.action; b.label = it.label ?? ''; b.imgrev++;
  if (it.c > 1 || it.r > 1) b.span = { c: it.c, r: it.r }; else delete b.span;
  for (let rr = 0; rr < it.r; rr++) for (let cc = 0; cc < it.c; cc++) occ[(row + rr) * g.cols + col + cc] = true;
}

/** Insere um bloco com o canto superior esquerdo em `slot` (o maior tamanho que couber). Devolve o erro (pt-BR) ou os slots mexidos. */
export function insertBlock(store: Store, pid: number, slot: number, id: unknown): { slots: number[] } | { erro: string } {
  const def = blockById(id, store.layout), pg = store.getPage(pid);
  if (!def) return { erro: 'bloco desconhecido' };
  if (!pg || !Number.isInteger(slot) || slot < 0 || slot >= pg.buttons.length) return { erro: 'posição inválida' };
  if (pg.dock) return { erro: 'blocos prontos não valem na barra fixa' };
  if (store.layout && !store.validSlot(slot)) return { erro: 'esta posição está fora da grade' };
  if (store.knobs && controlOf(slot).kind === 'zone') {   // trecho da faixa de toque: recebe a peça direto
    const b = pg.buttons[slot]!; if (!isEmpty(b)) return { erro: 'não cabe aqui: escolha um canto com botões vazios (ou limpe os botões da área)' };
    const it = def.make(1, 1)[0]!; b.action = it.action; b.label = it.label ?? ''; b.imgrev++;
    return { slots: [slot] };
  }
  const g = store.geom, col = slot % STRIDE, row = Math.floor(slot / STRIDE);
  if (col >= g.cols || row >= g.rows) return { erro: 'esta posição está fora da grade' };
  const occ = occupancy(store, pg);
  for (const [c, r] of def.sizes) {
    if (!fits(store, occ, col, row, c, r)) continue;
    const items = def.make(c, r), slots: number[] = [];
    if (items.some((it) => !fits(store, occ, col + it.dx, row + it.dy, it.c, it.r))) continue;
    for (const it of items) { put(store, pg, occ, col + it.dx, row + it.dy, it); slots.push(...store.rectSlots(slotOf((row + it.dy) * g.cols + col + it.dx, g.cols), it.c, it.r)); }
    return { slots };
  }
  return { erro: 'não cabe aqui: escolha um canto com botões vazios (ou limpe os botões da área)' };
}

// ---------- empacotador (modelos de página) ----------
/** Coloca os itens na primeira posição livre (linha por linha). Cada item tem tamanhos alternativos (do maior para o menor); o que não couber é pulado. Devolve quantos entraram. */
export function pack(store: Store, pg: Page, blocks: { id: string }[]): number {
  const g = store.geom, occ = occupancy(store, pg); let placed = 0;
  for (const b of blocks) {
    if (store.knobs && b.id.startsWith('n4-')) { placed += putControls(pg, b.id); continue; }
    if (b.id === 'd200-panel') { if (store.layout?.model === 'd200') placed += putD200(store, pg, occ); continue; }
    const def = blockById(b.id, store.layout); if (!def) continue;
    let done = false;
    for (const [c, r] of def.sizes) {
      if (done) break;
      for (let k = 0; k < g.count && !done; k++) {
        const col = k % g.cols, row = Math.floor(k / g.cols), items = def.make(c, r);
        if (items.every((it) => fits(store, occ, col + it.dx, row + it.dy, it.c, it.r))) { for (const it of items) put(store, pg, occ, col + it.dx, row + it.dy, it); done = true; placed++; }
      }
    }
  }
  return placed;
}

// ---------- knobs e faixa (N4) ----------
type Knob = { label: string; turn: Action; press?: { label: string; action: Action } };
const hotkey = (keys: string): Action => ({ type: 'hotkey', keys });
const turnKeys = (label: string, left: string, right: string, press?: { label: string; keys: string }): Knob =>
  ({ label, turn: { type: 'rotate', left: hotkey(left), right: hotkey(right) }, ...(press ? { press: { label: press.label, action: hotkey(press.keys) } } : {}) });
const volumeKnob = (label = 'Volume'): Knob => ({ label, turn: { type: 'slider', mode: 'volume' }, press: { label: 'Mudo', action: { type: 'media', key: 'mute' } } });
const pagesKnob: Knob = { label: 'Páginas', turn: { type: 'rotate', left: null, right: null, mode: 'pages' }, press: { label: 'Início', action: { type: 'page', op: 'home' } } };
function putKnob(pg: Page, i: number, k: Knob): void {
  const set = (slot: number, label: string, action: Action) => { const b = pg.buttons[slot]; if (b) { b.label = tr(label); b.action = structuredClone(action); b.imgrev++; } };
  set(CTL.dial + i, k.label, k.turn);
  if (k.press) set(CTL.dialPress + i, k.press.label, k.press.action);
}
/** Peças de modelo que vão nos knobs ou na faixa. Devolve quantas entraram. */
function putControls(pg: Page, id: string): number {
  if (id === 'n4-zones') {   // widgets na faixa de toque
    ['clock', 'weather', 'nowplaying', 'notifications'].forEach((kind, i) => { const b = pg.buttons[CTL.zone + i]!; b.action = widget(kind); b.imgrev++; });
    return 4;
  }
  const knobs: Knob[] = id === 'n4-mixer'
    ? mixerChannels().slice(0, 4).map((ch) => (ch.action.mode === 'volume' ? volumeKnob(ch.label)
      : ch.action.mode === 'appvolume' ? { label: ch.label, turn: { type: 'slider', mode: 'appvolume', app: ch.action.app }, press: { label: 'Play/Pausa', action: { type: 'media', key: 'playpause' } } }
      : { label: ch.label, turn: { type: 'slider', mode: 'brightness' } }))
    : [volumeKnob(), { label: 'Brilho', turn: { type: 'rotate', left: null, right: null, mode: 'deckBrightness' } },
      { label: 'Faixa', turn: { type: 'rotate', left: { type: 'media', key: 'prev' }, right: { type: 'media', key: 'next' } }, press: { label: 'Play/Pausa', action: { type: 'media', key: 'playpause' } } }, pagesKnob];
  knobs.forEach((k, i) => putKnob(pg, i, k));
  return knobs.length;
}
/** Knobs de um perfil de app: 1 = volume, 2 = desfazer/refazer, 3 = o mais útil do app, 4 = trocar de página. */
const PROFILE_KNOB: Record<string, Knob> = {
  vscode: turnKeys('Abas', 'cmd+option+left', 'cmd+option+right', { label: 'Fechar aba', keys: 'cmd+w' }),
  figma: turnKeys('Zoom', 'cmd+-', 'cmd+=', { label: 'Zoom 100%', keys: 'shift+0' }),
  photoshop: turnKeys('Zoom', 'cmd+-', 'cmd+=', { label: 'Ajustar tela', keys: 'cmd+0' }),
  premiere: turnKeys('Quadro', 'left', 'right', { label: 'Play/Pausa', keys: 'space' }),
  chrome: turnKeys('Abas', 'ctrl+shift+tab', 'ctrl+tab', { label: 'Nova aba', keys: 'cmd+t' }),
};
/** Botões 1x1 nas próximas células livres (atalhos de um perfil). Devolve quantos couberam. */
export function packKeys(store: Store, pg: Page, keys: { label: string; keys: string }[]): number {
  const g = store.geom, occ = occupancy(store, pg); let n = 0, k = 0;
  for (const key of keys) {
    while (k < g.count && occ[k]) k++;
    if (k >= g.count) break;
    put(store, pg, occ, k % g.cols, Math.floor(k / g.cols), { dx: 0, dy: 0, c: 1, r: 1, action: { type: 'hotkey', keys: key.keys }, label: key.label }); n++;
  }
  const pr = store.knobs ? PROFILES.find((p) => p.keys.length === keys.length && p.keys.every((x, i) => x.keys === keys[i]!.keys)) : undefined;
  if (pr) [volumeKnob(), turnKeys('Desfazer', 'cmd+z', 'cmd+shift+z'), PROFILE_KNOB[pr.id]!, pagesKnob].forEach((kn, i) => putKnob(pg, i, kn));
  return n;
}

/** "Painel" do D200: relógio na janela larga, widgets em cima e teclas de volume (não há knobs). Só ocupa o que estiver livre e fora da barra fixa. */
function putD200(store: Store, pg: Page, occ: boolean[]): number {
  const g = store.geom;
  const items: [number, Action, string][] = [[D200_WIDE_SLOT, widget('clock'), ''], [0, widget('weather'), ''], [1, widget('nowplaying'), ''], [2, { type: 'resources', res: 'all' }, ''], [3, widget('notifications'), ''],
    [8, { type: 'media', key: 'voldown' }, 'Volume -'], [9, { type: 'media', key: 'mute' }, 'Mudo'], [10, { type: 'media', key: 'volup' }, 'Volume +']];
  let n = 0;
  for (const [slot, action, label] of items) {
    const k = Math.floor(slot / STRIDE) * g.cols + (slot % STRIDE), b = pg.buttons[slot];
    if (b && !occ[k] && isEmpty(b)) { b.action = action; b.label = label && tr(label); b.imgrev++; occ[k] = true; n++; }
  }
  return n;
}

export type Template = { id: string; name: string; desc: string; blocks: string[]; pageName: string };
/** Modelos de página montados com blocos. O "Painel" usa os widgets grandes; o "Mixer" os deslizantes. A ordem é a prioridade. */
export const TEMPLATES: Template[] = [
  { id: 'dashboard', name: 'Painel (dashboard)', desc: 'Tocando agora, relógio, clima, recursos, notificações e volume', pageName: 'Painel', blocks: ['nowplaying', 'clock', 'weather', 'volume', 'resources', 'notifications', 'brightness'] },
  { id: 'mixer', name: 'Mixer de áudio', desc: 'Um deslizante de volume por app', pageName: 'Mixer', blocks: ['mixer', 'nowplaying', 'clock'] },
];
export const N4_TEMPLATES: Template[] = [
  { id: 'n4-dashboard', name: 'Painel N4', desc: 'Widgets na faixa de toque e knobs de volume, brilho, faixa e páginas', pageName: 'Painel', blocks: ['n4-zones', 'n4-knobs', 'resources'] },
  { id: 'n4-mixer', name: 'Mixer N4', desc: 'Volume por app nos 4 knobs', pageName: 'Mixer', blocks: ['n4-mixer', 'nowplaying', 'clock'] },
];
export const D200_TEMPLATES: Template[] = [
  { id: 'd200-dashboard', name: 'Painel D200', desc: 'Relógio na janela larga, widgets e teclas de volume', pageName: 'Painel', blocks: ['d200-panel'] },
];
/** Blocos e modelos oferecidos a um aparelho (layout null = placa ESP). */
export function blocksFor(layout: DeviceLayout | null): BlockDef[] { return layout ? N4_BLOCKS : BLOCKS; }
export function templatesFor(layout: DeviceLayout | null): Template[] { return !layout ? TEMPLATES : hasKnobs(layout) ? N4_TEMPLATES : D200_TEMPLATES; }
export const templateById = (id: unknown): Template | undefined => [...TEMPLATES, ...N4_TEMPLATES, ...D200_TEMPLATES].find((t) => t.id === id);

// ---------- perfis por aplicativo ----------
// `cmd` vira Ctrl fora do Mac (só atalhos iguais nos dois sistemas). `match`: pedaços do nome do app (minúsculas) para achar o app instalado/em foco.
export type Profile = { id: string; name: string; match: string[]; keys: { label: string; keys: string }[] };
export const PROFILES: Profile[] = [
  { id: 'vscode', name: 'VS Code', match: ['visual studio code', 'code', 'vscodium'], keys: [
    { label: 'Paleta', keys: 'cmd+shift+p' }, { label: 'Abrir arquivo', keys: 'cmd+p' }, { label: 'Terminal', keys: 'ctrl+`' }, { label: 'Barra lateral', keys: 'cmd+b' },
    { label: 'Buscar', keys: 'cmd+shift+f' }, { label: 'Comentar', keys: 'cmd+/' }, { label: 'Formatar', keys: 'shift+option+f' }, { label: 'Ir p/ linha', keys: 'ctrl+g' },
    { label: 'Definição', keys: 'f12' }, { label: 'Renomear', keys: 'f2' }, { label: 'Fechar aba', keys: 'cmd+w' }, { label: 'Desfazer', keys: 'cmd+z' },
    { label: 'Refazer', keys: 'cmd+shift+z' }, { label: 'Salvar', keys: 'cmd+s' }, { label: 'Linha abaixo', keys: 'shift+option+down' }, { label: 'Mover linha', keys: 'option+down' } ] },
  { id: 'figma', name: 'Figma', match: ['figma'], keys: [
    { label: 'Mover', keys: 'v' }, { label: 'Quadro', keys: 'f' }, { label: 'Retângulo', keys: 'r' }, { label: 'Elipse', keys: 'o' }, { label: 'Linha', keys: 'l' }, { label: 'Texto', keys: 't' }, { label: 'Pena', keys: 'p' }, { label: 'Comentar', keys: 'c' },
    { label: 'Agrupar', keys: 'cmd+g' }, { label: 'Desagrupar', keys: 'cmd+shift+g' }, { label: 'Duplicar', keys: 'cmd+d' }, { label: 'Componente', keys: 'cmd+option+k' },
    { label: 'Ajustar zoom', keys: 'shift+1' }, { label: 'Zoom 100%', keys: 'shift+0' }, { label: 'Desfazer', keys: 'cmd+z' }, { label: 'Refazer', keys: 'cmd+shift+z' } ] },
  { id: 'photoshop', name: 'Photoshop', match: ['photoshop'], keys: [
    { label: 'Mover', keys: 'v' }, { label: 'Pincel', keys: 'b' }, { label: 'Borracha', keys: 'e' }, { label: 'Laço', keys: 'l' }, { label: 'Varinha', keys: 'w' }, { label: 'Cortar', keys: 'c' }, { label: 'Texto', keys: 't' }, { label: 'Conta-gotas', keys: 'i' },
    { label: 'Desfazer', keys: 'cmd+z' }, { label: 'Refazer', keys: 'cmd+shift+z' }, { label: 'Nova camada', keys: 'cmd+shift+n' }, { label: 'Ajustar tela', keys: 'cmd+0' },
    { label: 'Zoom +', keys: 'cmd+=' }, { label: 'Zoom -', keys: 'cmd+-' }, { label: 'Salvar', keys: 'cmd+s' }, { label: 'Selec. tudo', keys: 'cmd+a' } ] },
  { id: 'premiere', name: 'Premiere Pro', match: ['premiere'], keys: [
    { label: 'Seleção', keys: 'v' }, { label: 'Lâmina', keys: 'c' }, { label: 'Play/Pausa', keys: 'space' }, { label: 'Marcar entrada', keys: 'i' }, { label: 'Marcar saída', keys: 'o' },
    { label: 'Ripple delete', keys: 'shift+delete' }, { label: 'Desfazer', keys: 'cmd+z' }, { label: 'Refazer', keys: 'cmd+shift+z' }, { label: 'Zoom +', keys: '=' }, { label: 'Zoom -', keys: '-' },
    { label: 'Quadro ←', keys: 'left' }, { label: 'Quadro →', keys: 'right' }, { label: 'Salvar', keys: 'cmd+s' }, { label: 'Exportar', keys: 'cmd+m' } ] },
  { id: 'chrome', name: 'Chrome', match: ['chrome', 'chromium', 'brave', 'edge'], keys: [
    { label: 'Nova aba', keys: 'cmd+t' }, { label: 'Fechar aba', keys: 'cmd+w' }, { label: 'Reabrir aba', keys: 'cmd+shift+t' }, { label: 'Próxima aba', keys: 'ctrl+tab' }, { label: 'Aba anterior', keys: 'ctrl+shift+tab' },
    { label: 'Recarregar', keys: 'cmd+r' }, { label: 'Endereço', keys: 'cmd+l' }, { label: 'Buscar', keys: 'cmd+f' }, { label: 'Favoritar', keys: 'cmd+d' }, { label: 'Zoom +', keys: 'cmd+=' }, { label: 'Zoom -', keys: 'cmd+-' }, { label: 'Janela anônima', keys: 'cmd+shift+n' } ] },
];
/** Perfil que combina com o nome (ou id) de um app, ou undefined. */
export function profileFor(nameOrBundle: string): Profile | undefined {
  const n = nameOrBundle.toLowerCase();
  return PROFILES.find((p) => p.match.some((m) => (m.length <= 4 ? new RegExp(`(^|[^a-z])${m}($|[^a-z])`).test(n) : n.includes(m))));   // "code" curto: só como palavra ("Code", não "Xcode")
}

/** Entre os apps instalados, o que melhor representa o perfil: o que combina com o primeiro nome da lista `match` (Google Chrome antes de Brave/Edge), sem utilitários ("Chrome Remote Desktop"); empate: nome mais curto. */
export function appForProfile<T extends { name: string }>(apps: T[], pr: Profile): T | undefined {
  const rank = (n: string) => { const l = n.toLowerCase(); const i = pr.match.findIndex((m) => (m.length <= 4 ? new RegExp(`(^|[^a-z])${m}($|[^a-z])`).test(l) : l.includes(m))); return i < 0 ? 99 : i; };
  return apps.filter((a) => profileFor(a.name)?.id === pr.id && !/remote|helper|updater|uninstall|crashpad/i.test(a.name))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.length - b.name.length)[0];
}

/** Onde fica o "Início" de uma página nova: o último botão. No D200, a última tecla comum (a janela larga fica livre para um widget). */
export const homeSlot = (store: Store): number => (store.layout?.model === 'd200' ? D200_WIDE_SLOT - 1 : (store.geom.rows - 1) * STRIDE + store.geom.cols - 1);

/** Cria (e devolve) uma página nova montada pelo modelo ou pelo perfil. */
export function buildPage(store: Store, name: string, fill: (pg: Page) => number): { page: Page; placed: number } {
  const page = newPage(store.cfg.next_id++, name, store.pageLen);
  const d200 = store.layout?.model === 'd200';
  if (d200 && !store.dockPage()) page.buttons[homeSlot(store)]!.action = { type: 'page', op: 'home' };   // sem deslizar, knobs nem barra fixa: a saída é reservada antes de encher a página
  const placed = fill(page);
  if (store.knobs) applyDefaultControls(page.buttons);   // os knobs que o modelo/perfil não usou
  const g = store.geom;
  if (!d200 && !store.dockPage()) { const home = homeSlot(store), b = page.buttons[home]; if (b && !occupancy(store, page)[g.count - 1]) b.action = { type: 'page', op: 'home' }; }   // sem barra fixa: o último botão volta ao início (como numa página nova)
  return { page, placed };
}
