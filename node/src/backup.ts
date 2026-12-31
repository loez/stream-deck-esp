// Backup da configuração: UM arquivo .json (botões, páginas, imagens enviadas e ajustes da grade) para guardar ou levar a outro computador.
// Segredos (token do Home Assistant, senha do MQTT, cabeçalhos e ajustes de plugin com nome de segredo, usuário/senha e chaves na URL) ficam FORA por padrão; o usuário escolhe incluí-los.
// O endereço, o corpo do webhook e o texto de "Digitar texto" vão como estão (a página avisa): não dá para saber o que neles é segredo. Plugins e modo autônomo não entram (têm instalação/ajustes próprios).
import { isTitleSize } from './fit.ts';
import fs from 'node:fs';
import path from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';
import { UPLOADS } from './env.ts';
import { cleanAction, NO_HOLD, ValueError } from './actions.ts';
import { emptyButton, restride, STRIDE, MAX_PAGES, MAX_SLOTS, validDockPos } from './config.ts';
import type { Action, Background, Button, Config, Page, Store } from './config.ts';
import { bgFiles, BG_FILE, BTN_BG } from './background.ts';
import { PLATES } from './card.ts';
import { CAR_MAX, CAR_TYPES, EVERY_MAX, normalize } from './items.ts';
import { TOTAL_SLOTS, controlOf, hasKnobs } from './layout.ts';
import type { DeviceLayout } from './layout.ts';

export const BACKUP_FORMAT = 'streamdeck-esp-backup';
const IMG = /^p\d+_b\d+_\d+\.(png|gif)$/;

/** Nomes de ajuste de plugin (e de parâmetro de URL) que guardam segredo. */
const SECRET_NAME = /^(pass|pwd|key|auth|sig)$|passw|passphrase|secret|token|api[-_]?key|access[-_]?key|private[-_]?key|client[-_]?key|credential|authorization|cookie/i;
const SECRET_HEADER = /auth|cookie|key|token|secret|passw|session|signature/i;
/** Tira usuário/senha e parâmetros secretos de uma URL; o resto (inclusive o caminho) fica, e ela continua válida. */
function stripUrl(v: string): string {
  let u: URL; try { u = new URL(v); } catch { return v; }
  const bad = [...u.searchParams.keys()].filter((k) => SECRET_NAME.test(k));
  if (!u.username && !u.password && !bad.length) return v;
  u.username = ''; u.password = ''; for (const k of bad) u.searchParams.delete(k);
  return u.toString();
}
/** Ajustes de plugin: cada plugin dá os nomes que quer, então vale o nome do campo. */
function stripSettings(a: any): any {
  if (Array.isArray(a)) return a.map(stripSettings);
  if (typeof a === 'string') return stripUrl(a);
  if (!a || typeof a !== 'object') return a;
  return Object.fromEntries(Object.entries(a).filter(([k]) => !SECRET_NAME.test(k)).map(([k, v]) => [k, stripSettings(v)]));
}

/** Cópia profunda da ação sem os campos secretos. */
function stripSecrets(a: any): any {
  if (Array.isArray(a)) return a.map(stripSecrets);
  if (!a || typeof a !== 'object') return a;
  const o: Record<string, any> = {};
  for (const [k, v] of Object.entries(a)) {
    if (k === 'token' || k === 'pass') continue;
    if (k === 'headers' && typeof v === 'string') { const h = v.split('\n').filter((l) => !SECRET_HEADER.test(l.split(':')[0]!)).join('\n'); if (h) o[k] = h; continue; }
    if (k === 'url' && typeof v === 'string') { o[k] = stripUrl(v); continue; }
    if (k === 'settings' && a.type === 'plugin') { o[k] = stripSettings(v); continue; }
    o[k] = stripSecrets(v);
  }
  return o;
}

const SAFETY = /^antes-da-importacao-.*\.json$/, AUTO = /^antes-da-importacao-.*-auto\.json$/, KEEP = 5;
/** Cópia do perfil em uso antes de uma importação (leva segredos: só o dono lê). Guarda as 5 últimas; cópias de versões anteriores do app não são apagadas. */
export function saveSafetyCopy(dir: string, backup: unknown): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `antes-da-importacao-${new Date().toISOString().replace(/[:.]/g, '-')}-auto.json`), JSON.stringify(backup), { mode: 0o600 });
  const all = fs.readdirSync(dir);
  for (const f of all.filter((x) => SAFETY.test(x))) { try { fs.chmodSync(path.join(dir, f), 0o600); } catch { /* sem permissões POSIX */ } }
  for (const f of all.filter((x) => AUTO.test(x)).sort().slice(0, -KEEP)) fs.rmSync(path.join(dir, f), { force: true });
}

export type BackupProfile = { name: string; board: string };   // de qual perfil e de qual tamanho de tela é o backup
export function exportBackup(store: Store, secrets: boolean, profile?: BackupProfile): Record<string, unknown> {
  const cfg: Config = JSON.parse(JSON.stringify(store.cfg));
  const files: Record<string, string> = {};
  for (const pg of cfg.pages) for (const b of pg.buttons) {
    if (!secrets && b.action) b.action = stripSecrets(b.action);
    if (!secrets && b.alt) b.alt = stripSecrets(b.alt);
    if (!secrets) for (const x of b.car?.extra ?? []) x.action = stripSecrets(x.action);
    if (b.image && IMG.test(b.image)) { try { files[b.image] = fs.readFileSync(path.join(UPLOADS, b.image)).toString('base64'); } catch { b.image = null; } }
  }
  for (const f of bgFiles(cfg)) { try { files[f] = fs.readFileSync(path.join(UPLOADS, f)).toString('base64'); } catch { /* sem o arquivo: a página fica sem fundo */ } }
  const { screen: _screen, ...settings } = store.settings;   // a tela é da placa conectada, não do backup
  return { format: BACKUP_FORMAT, version: cfg.pages.some((p) => p.buttons.some((b) => b.car)) ? 2 : 1, created: new Date().toISOString(), secrets, ...(profile ? { profile } : {}), settings, config: cfg, files };
}

/** Fundo vindo de um backup: só arquivo que veio junto (ou '' = sem fundo na página). */
function cleanBg(v: any, files: Record<string, Buffer>): Background | null {
  if (!v || typeof v.file !== 'string' || (v.file !== '' && !(BG_FILE.test(v.file) && files[v.file]))) return null;
  return { file: v.file, ...(v.area === 'strip' || v.area === 'full' ? { area: v.area } : {}) };
}

/** Tira todo "Executar comando" e "Abrir arquivo ou pasta" (botão, segurar, passos de sequência, lados do knob): usado quando quem importa não confirmou. Devolve quantos saíram. */
export function stripCommands(cfg: Config): number {
  let n = 0;
  const clean = (a: any): any => {
    if (!a || typeof a !== 'object') return a;
    if (a.type === 'command' || a.type === 'open' || (a.type === 'rotate' && a.mode === 'command')) { n++; return null; }   // inclui o comando no giro de knob
    if (a.type === 'multi' && Array.isArray(a.steps)) {
      const steps = a.steps.map(clean).filter(Boolean), min = a.mode === 'cycle' || a.mode === 'random' ? 2 : 1;
      return steps.length >= min ? { ...a, steps } : steps.length === 1 && steps[0].type === 'multi' ? steps[0] : steps.length ? { ...a, mode: 'seq', steps } : null;
    }
    if (a.type === 'rotate') {
      const o = { ...a }; for (const k of ['left', 'right', 'holdLeft', 'holdRight']) if (o[k]) o[k] = clean(o[k]);
      return o.mode || o.left || o.right || o.holdLeft || o.holdRight ? o : null;
    }
    return a;
  };
  for (const pg of cfg.pages) for (const b of pg.buttons) { if (b.action) b.action = clean(b.action); if (b.alt) { const al = clean(b.alt); if (al) b.alt = al; else delete b.alt; }
    if (b.car) { b.car.extra = b.car.extra.map((x) => ({ ...x, action: clean(x.action) })).filter((x) => x.action); normalize(b); } }
  return n;
}

/** Confere o arquivo e devolve a configuração limpa + as imagens; lança Error com a razão (em português). */
export function parseBackup(raw: unknown, slots: number, layout: DeviceLayout | null = null): { cfg: Config; files: Record<string, Buffer>; settings: Record<string, unknown>; profile: Partial<BackupProfile> } {
  const d = raw as any;
  if (!d || typeof d !== 'object' || d.format !== BACKUP_FORMAT) throw new Error('este arquivo não é um backup do Stream Deck ESP');
  if (d.version !== 1 && d.version !== 2) throw new Error('versão de backup não suportada');
  const c = d.config; if (!c || !Array.isArray(c.pages) || !c.pages.length || c.pages.length > MAX_PAGES * 4) throw new Error('backup sem páginas válidas');
  const files: Record<string, Buffer> = {}; const rawFiles = d.files && typeof d.files === 'object' ? d.files : {};
  for (const [n, v] of Object.entries(rawFiles)) if ((IMG.test(n) || BG_FILE.test(n)) && typeof v === 'string') files[n] = Buffer.from(v, 'base64');
  const from = Number(c.stride) || 4, ids = new Set<number>(), pages: Page[] = [], plug = new Set<string>();
  for (const p of c.pages) {
    if (!p || !Number.isInteger(p.id) || p.id < 1 || ids.has(p.id) || !Array.isArray(p.buttons)) throw new Error('página inválida no backup');
    ids.add(p.id);
    const buttons: Button[] = (from !== STRIDE ? restride(p.buttons, from, STRIDE) : p.buttons).slice(0, hasKnobs(layout) ? TOTAL_SLOTS : MAX_SLOTS).map((b: any, slot: number): Button => {
      const ctx = layout ? { kind: hasKnobs(layout) ? controlOf(slot).kind : 'key' as const } : undefined;   // D200: tudo é tecla (sem deslizante)
      const o = emptyButton();
      if (!b || typeof b !== 'object') return o;
      o.label = typeof b.label === 'string' ? b.label.slice(0, 30) : '';
      if (b.labelPos === 'top') o.labelPos = 'top';
      if (typeof b.titleColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.titleColor)) o.titleColor = b.titleColor;
      if (isTitleSize(b.titleSize)) o.titleSize = b.titleSize;
      o.color = typeof b.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : null;
      if (typeof b.image === 'string' && files[b.image]) o.image = b.image;
      if (typeof b.bg === 'string' && BTN_BG.test(b.bg) && files[b.bg] && !hasKnobs(layout)) o.bg = b.bg;   // N4: sem fundo por botão
      if (b.span && Number.isInteger(b.span.c) && Number.isInteger(b.span.r) && b.span.c >= 1 && b.span.r >= 1 && b.span.c <= 8 && b.span.r <= 6) o.span = { c: b.span.c, r: b.span.r };
      if (b.action && typeof b.action === 'object') {
        if (b.action.type === 'plugin') o.action = b.action as Action;   // o host de plugins confere; sem o plugin instalado a ação fica inerte
        else { try { o.action = cleanAction(b.action, false, ctx); } catch (e) { if (!(e instanceof ValueError)) throw e; o.action = null; } }
      }
      if (b.alt && typeof b.alt === 'object' && ctx?.kind !== 'dial' && ctx?.kind !== 'swipe' && !NO_HOLD.includes(b.alt.type) && b.alt.type !== 'plugin') { try { const al = cleanAction(b.alt, false, ctx); if (al) o.alt = al; } catch (e) { if (!(e instanceof ValueError)) throw e; } }
      // carrossel: só onde ele existe (tecla, faixa, janela, barra fixa) e só com os tipos aceitos; o que não vale não entra (item 1 recusado: o próximo assume, ver normalize)
      const zone = hasKnobs(layout) && controlOf(slot).kind === 'zone';
      if ((!o.action || CAR_TYPES.includes(o.action.type)) && b.car && Array.isArray(b.car.extra) && (!hasKnobs(layout) || controlOf(slot).kind === 'key' || zone)) {
        const extra = b.car.extra.slice(0, CAR_MAX - 1).flatMap((x: any) => {
          const a = x?.action; if (!a || typeof a !== 'object' || !CAR_TYPES.includes(a.type)) return [];
          let act: Action | null = a.type === 'plugin' ? a as Action : null;
          if (!act) { try { act = cleanAction(a, false, ctx); } catch (e) { if (!(e instanceof ValueError)) throw e; } }
          return act ? [{ action: act, label: typeof x.label === 'string' ? x.label.slice(0, 30) : '' }] : [];
        });
        const every = Number.isInteger(b.car.every) && b.car.every <= EVERY_MAX ? b.car.every : undefined;
        o.car = { extra, switch: zone && b.car.switch === 'hold' ? 'tap' : b.car.switch, ...(every ? { every } : {}) };
        delete o.alt; normalize(o);
        if (o.car) for (const x of [o as { action: Action | null }, ...o.car.extra]) if (x.action?.type === 'plugin') {   // identidade única: repetido dentro do arquivo ganha id novo
          if (plug.has(String(x.action.actionid))) x.action = { ...x.action, actionid: randomUUID() };
          plug.add(String(x.action!.actionid));
        }
      }
      o.imgrev = randomInt(1, 2 ** 30);   // versão nova: o cache de imagens e a placa não confundem com as de antes
      return o;
    });
    while (buttons.length < (hasKnobs(layout) ? TOTAL_SLOTS : slots)) buttons.push(emptyButton());
    const pg: Page = { id: p.id, name: typeof p.name === 'string' && p.name.trim() ? p.name.slice(0, 20) : `Página ${p.id}`, buttons };
    if (Array.isArray(p.apps)) pg.apps = p.apps.filter((a: any) => a && typeof a.name === 'string' && typeof a.bundle === 'string').slice(0, 10).map((a: any) => ({ name: a.name.slice(0, 100), bundle: a.bundle.slice(0, 200) }));
    if (Number.isInteger(p.parent)) pg.parent = p.parent;
    if (p.autoBack === true) pg.autoBack = true;
    if (p.dock === true) pg.dock = true;   // a página da barra fixa
    const pbg = cleanBg(p.bg, files); if (pbg) pg.bg = pbg;
    pages.push(pg);
  }
  for (const pg of pages) if (pg.parent !== undefined && !ids.has(pg.parent)) delete pg.parent;
  const cur = ids.has(c.current) && !pages.find((p) => p.id === c.current)?.dock ? c.current : pages.find((p) => p.parent === undefined && !p.dock)?.id ?? pages[0]!.id;
  const cfg: Config = { rev: 1, next_id: Math.max(Number(c.next_id) || 0, ...pages.map((p) => p.id + 1)), current: cur, pages, ...(c.autoswitch === false ? { autoswitch: false } : {}), stride: STRIDE };
  if (pages.some((p) => p.id === c.home && p.parent === undefined && !p.dock)) cfg.home = c.home;
  if (c.dock && typeof c.dock === 'object' && validDockPos(c.dock.pos, layout) && pages.some((p) => p.id === c.dock.id && p.dock)) cfg.dock = { id: c.dock.id, pos: c.dock.pos, ...(layout?.model === 'd200' && c.dock.pos === 'bottom' && c.dock.wide === false ? { wide: false } : {}) };
  const all = cleanBg(c.bg, files); if (all?.file) cfg.bg = all;
  if (c.plate && PLATES.includes(c.plate)) cfg.plate = c.plate;
  const pr = d.profile && typeof d.profile === 'object' ? d.profile : {};
  return { cfg, files, settings: d.settings && typeof d.settings === 'object' ? d.settings : {}, profile: { ...(typeof pr.name === 'string' && pr.name.trim() ? { name: pr.name.trim().slice(0, 40) } : {}), ...(typeof pr.board === 'string' && /^\d{3,4}x\d{3,4}$/.test(pr.board) ? { board: pr.board } : {}) } };
}
