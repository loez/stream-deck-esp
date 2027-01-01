// Loja de plugins: lê o catálogo do projeto (index.json na branch plugins-index), baixa o .zip escolhido da Release `plugins`, confere e entrega ao host.
// Origem FIXA: a tela manda só o id; nenhum endereço vem dela nem do catálogo (que só traz o nome do arquivo). Nenhum dado ou identificador do usuário vai no pedido.
// Só consulta quando a tela pede; sem internet, mostra a última lista guardada e não instala.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA, OS } from './env.ts';
import { getLang, tr } from './i18n.ts';
import { unzipTo } from './platform/unzip.ts';
import { writeAtomic } from './safe-file.ts';
import { readManifest } from './plugins.ts';
import type { PluginHost } from './plugins.ts';

const REPO = 'loez/stream-deck-esp';
export type Source = { index: string; zips: string; test: boolean };
const OFFICIAL: Source = { index: `https://raw.githubusercontent.com/${REPO}/plugins-index/index.json`, zips: `https://github.com/${REPO}/releases/download/plugins/`, test: false };
/** DECK_STORE_URL só vale para um servidor de teste neste computador (http://127.0.0.1:porta); qualquer outra coisa é ignorada. */
export function storeSource(value = process.env.DECK_STORE_URL): Source {
  try {
    const u = new URL(String(value));
    if (u.protocol === 'http:' && u.hostname === '127.0.0.1' && !u.username && !u.password) return { index: `${u.origin}/index.json`, zips: `${u.origin}/releases/`, test: true };
  } catch { /* sem troca */ }
  return OFFICIAL;
}
/** De onde veio um plugin instalado pela loja: o mesmo registro da instalação pela URL da pasta dele. */
export const officialOrigin = (dir: string): string => `github:${REPO}/plugins-proprios/${dir}`.toLowerCase();

const MAX_INDEX = 1024 * 1024, MAX_ZIP = 20 * 1024 * 1024, MAX_UNZIPPED = 50 * 1024 * 1024, MAX_FILES = 2000;

export type Entry = { id: string; dir: string; version: string; name: string; description: string; i18n: Record<string, Record<string, string>>; icon: string; minApp: string; systems: string[]; status: 'stable' | 'experimental'; needs: string; notice: string; zip: string; sha256: string; size: number };
export type State = 'install' | 'update' | 'installed' | 'ulanzi' | 'app' | 'unsupported' | 'linked';
export type Item = { id: string; version: string; name: string; description: string; needs: string; notice: string; icon: string; status: string; minApp: string; state: State; installedVersion: string; confirm: string; canInstall: boolean };
export type StoreView = { offline: boolean; erro: string; fetchedAt: number; appVersion: string; plugins: Item[] };

const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
export function isNewer(a: string, b: string): boolean {
  const x = a.split('.').map((n) => parseInt(n, 10) || 0), y = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
/** Confere o catálogo inteiro; qualquer campo fora do esperado recusa tudo. */
export function parseIndex(raw: unknown): Entry[] {
  const j = raw as { schema?: unknown; plugins?: unknown };
  const bad = () => new Error(tr('o catálogo da loja veio inválido'));
  if (!j || typeof j !== 'object') throw bad();
  if (typeof j.schema === 'number' && j.schema > 1) throw new Error(tr('a loja mudou de formato: atualize o app'));
  if (j.schema !== 1 || !Array.isArray(j.plugins) || j.plugins.length > 200) throw bad();
  const ids = new Set<string>();
  return j.plugins.map((p: any): Entry => {
    const ok = p && typeof p === 'object'
      && str(p.id, 120) && /^[A-Za-z0-9._-]+$/.test(p.id) && !ids.has(p.id)
      && str(p.dir, 100) && /^[A-Za-z0-9][A-Za-z0-9._-]*\.deckplugin$/.test(p.dir)
      && str(p.version, 20) && VERSION.test(p.version) && str(p.minApp, 20) && VERSION.test(p.minApp)
      && str(p.name, 100) && p.name && str(p.description, 600) && str(p.needs, 600) && str(p.notice, 600)
      && (p.status === 'stable' || p.status === 'experimental')
      && Array.isArray(p.systems) && p.systems.every((s: unknown) => s === 'darwin' || s === 'win32' || s === 'linux')
      && p.zip === `${p.dir}-${p.version}.zip` && str(p.sha256, 64) && /^[0-9a-f]{64}$/.test(p.sha256)
      && Number.isInteger(p.size) && p.size > 0 && p.size <= MAX_ZIP
      && str(p.icon, 100_000) && /^data:image\/(png|svg\+xml|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(p.icon);
    if (!ok) throw bad();
    ids.add(p.id);
    const i18n: Entry['i18n'] = {};
    for (const [lang, dict] of Object.entries(p.i18n && typeof p.i18n === 'object' ? p.i18n : {}).slice(0, 20)) {
      i18n[lang] = Object.fromEntries(Object.entries(dict && typeof dict === 'object' ? dict : {}).filter(([k, v]) => ['name', 'description', 'needs', 'notice'].includes(k) && str(v, 600))) as Record<string, string>;
    }
    return { id: p.id, dir: p.dir, version: p.version, name: p.name, description: p.description, i18n, icon: p.icon, minApp: p.minApp, systems: p.systems, status: p.status, needs: p.needs, notice: p.notice, zip: p.zip, sha256: p.sha256, size: p.size };
  });
}

/** Destino de um pedido ou redirecionamento: HTTPS no GitHub (ou, em teste, o mesmo servidor local). */
export function allowedUrl(url: URL, src: Source): boolean {
  if (url.username || url.password) return false;
  if (src.test) return url.origin === new URL(src.index).origin;
  return url.protocol === 'https:' && !url.port && (url.hostname === 'github.com' || url.hostname.endsWith('.githubusercontent.com'));
}
class NotFound extends Error {}
async function get(address: string, max: number, src: Source): Promise<Buffer> {
  let url = new URL(address);
  const signal = AbortSignal.timeout(60_000);
  for (let hop = 0; ; hop++) {
    if (!allowedUrl(url, src) || hop > 5) throw new Error(tr('a loja redirecionou para um endereço inesperado'));
    let res: Response;
    try { res = await fetch(url, { redirect: 'manual', signal, headers: { 'User-Agent': 'StreamDeckESP' } }); }
    catch { throw new Error(tr('sem conexão com a loja (sem internet?)')); }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { await res.body?.cancel(); url = new URL(res.headers.get('location')!, url); continue; }
    if (res.status === 404) { await res.body?.cancel(); throw new NotFound(); }
    if (!res.ok || !res.body) { await res.body?.cancel(); throw new Error(tr('a loja respondeu {n}', { n: res.status })); }
    const chunks: Uint8Array[] = []; let got = 0;
    try {
      for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) { got += c.length; if (got > max) break; chunks.push(c); }
    } catch { throw new Error(tr('o download foi interrompido')); }
    if (got > max) throw new Error(tr('arquivo da loja grande demais'));
    return Buffer.concat(chunks);
  }
}

/** Antes de extrair: tudo dentro de `<dir>/`, sem "..", sem atalhos, sem nomes repetidos e com tamanho razoável. */
export function checkStoreZip(buf: Buffer, dir: string): void {
  const bad = () => new Error(tr('o pacote do plugin não é seguro: nada foi instalado'));
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw bad();
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16), total = 0;
  if (!count || count > MAX_FILES) throw bad();
  const seen = new Set<string>();
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw bad();
    const usize = buf.readUInt32LE(p + 24), nlen = buf.readUInt16LE(p + 28), attrs = buf.readUInt32LE(p + 38);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen), segments = name.replace(/\/$/, '').split('/');
    p += 46 + nlen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    total += usize;
    if (total > MAX_UNZIPPED || segments[0] !== dir || name.includes('\\') || name.includes('\0') || segments.some((s) => !s || s === '.' || s === '..') || ((attrs >>> 16) & 0o170000) === 0o120000 || seen.has(name.toLowerCase())) throw bad();
    seen.add(name.toLowerCase());
  }
}

export class ConfirmNeeded extends Error {}

export class PluginStore {
  private host: PluginHost; private src: Source; private file = path.join(DATA, 'loja-cache.json'); private busy = false;
  private last?: { entries: Entry[]; fetchedAt: number; offline: boolean; erro: string };
  readonly appVersion: string; private os: string;
  constructor(host: PluginHost, opts: { appVersion?: string; os?: string; source?: Source } = {}) {
    this.host = host; this.src = opts.source ?? storeSource(); this.os = opts.os ?? OS;
    const v = opts.appVersion ?? process.env.DECK_APP_VERSION ?? '';
    this.appVersion = VERSION.test(v) ? v : '';   // sem o app (npm start): só dá para avisar
  }

  private async fetchIndex(): Promise<Entry[]> {
    let body: Buffer;
    try { body = await get(this.src.index, MAX_INDEX, this.src); }
    catch (e) { throw e instanceof NotFound ? new Error(tr('a loja de plugins ainda não foi publicada')) : e; }
    let json: unknown; try { json = JSON.parse(body.toString('utf8')); } catch { throw new Error(tr('o catálogo da loja veio inválido')); }
    const entries = parseIndex(json), fetchedAt = Date.now();
    this.last = { entries, fetchedAt, offline: false, erro: '' };
    try { writeAtomic(this.file, JSON.stringify({ fetchedAt, index: json })); } catch { /* sem cópia para usar sem internet */ }
    return entries;
  }
  private cached(): { entries: Entry[]; fetchedAt: number } {
    try { const c = JSON.parse(fs.readFileSync(this.file, 'utf8')); return { entries: parseIndex(c.index), fetchedAt: Number(c.fetchedAt) || 0 }; } catch { return { entries: [], fetchedAt: 0 }; }
  }
  /** `reuse`: usa a última consulta (para redesenhar depois de instalar, sem ir à rede de novo). */
  async view(reuse = false): Promise<StoreView> {
    if (!reuse || !this.last) {
      try { await this.fetchIndex(); }
      catch (e) { this.last = { ...this.cached(), offline: true, erro: e instanceof Error ? e.message : String(e) }; }
    }
    const { entries, fetchedAt, offline, erro } = this.last!;
    return { offline, erro, fetchedAt, appVersion: this.appVersion, plugins: entries.map((e) => this.item(e, offline)) };
  }

  private item(e: Entry, offline: boolean): Item {
    const L = (k: 'name' | 'description' | 'needs' | 'notice') => (getLang() === 'pt' ? undefined : e.i18n[getLang()]?.[k]) ?? e[k];
    const have = this.host.installedInfo(e.id);
    let state: State;
    if (have && !have.ulanzi && !isNewer(e.version, have.version)) state = 'installed';
    else if (!e.systems.includes(this.os)) state = 'unsupported';
    else if (this.appVersion && isNewer(e.minApp, this.appVersion)) state = 'app';
    else if (have?.linked) state = 'linked';
    else state = have ? (have.ulanzi ? 'ulanzi' : 'update') : 'install';
    return { id: e.id, version: e.version, name: L('name'), description: L('description'), needs: L('needs'), notice: L('notice'), icon: e.icon, status: e.status, minApp: e.minApp, state, installedVersion: have?.version ?? '',
      confirm: have && (state === 'update' || state === 'ulanzi') ? this.question(e, have) : '', canInstall: !offline && (state === 'install' || state === 'update' || state === 'ulanzi') };
  }
  /** Pergunta a fazer antes de substituir o que está instalado (vazio: veio daqui mesmo, não precisa). */
  private question(e: Entry, have: { ulanzi: boolean; origin: string; name: string }): string {
    if (have.ulanzi) return tr('O plugin "{name}" instalado é a versão do Ulanzi. Substituir pela versão da loja? Os seus botões e configurações ficam.', { name: have.name });
    return have.origin === officialOrigin(e.dir) ? '' : tr('O plugin "{name}" instalado não veio da loja nem do repositório oficial. Substituir pela versão da loja? Ela terá acesso às configurações e segredos guardados por ele.', { name: have.name });
  }

  async install(id: string, confirmed = false): Promise<{ name: string; updated: boolean }> {
    if (this.busy) throw new Error(tr('já há uma instalação em andamento'));
    this.busy = true;
    let tmp = '';
    try {
      const e = (await this.fetchIndex()).find((x) => x.id === id);   // sempre o catálogo de agora: sem internet não instala
      if (!e) throw new Error(tr('este plugin não está na loja'));
      if (!e.systems.includes(this.os)) throw new Error(tr('este plugin não funciona neste sistema'));
      if (this.appVersion && isNewer(e.minApp, this.appVersion)) throw new Error(tr('este plugin requer o app {v} ou mais novo', { v: e.minApp }));
      const have = this.host.installedInfo(id);
      if (have?.linked) throw new Error(tr('este plugin está vinculado a uma pasta de código: desvincule antes'));
      const ask = have ? this.question(e, have) : '';
      if (ask && !confirmed) throw new ConfirmNeeded(ask);
      let data: Buffer;
      try { data = await get(this.src.zips + encodeURIComponent(e.zip), e.size, this.src); }
      catch (x) { throw x instanceof NotFound ? new Error(tr('o pacote deste plugin não foi encontrado na loja')) : x; }
      if (data.length !== e.size || crypto.createHash('sha256').update(data).digest('hex') !== e.sha256) throw new Error(tr('o pacote baixado não confere com o catálogo: nada foi instalado'));
      checkStoreZip(data, e.dir);
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-loja-'));
      const zip = path.join(tmp, 'plugin.zip'), out = path.join(tmp, 'x');
      fs.writeFileSync(zip, data, { mode: 0o600 });
      unzipTo(zip, out);
      const root = path.join(out, e.dir), m = readManifest(root);
      if (m.fmt !== 'deck' || m.id !== e.id || m.version !== e.version) throw new Error(tr('o pacote não é o plugin anunciado no catálogo: nada foi instalado'));
      const main = path.resolve(root, m.main);
      if (!m.jsOk || !main.startsWith(root + path.sep) || !fs.existsSync(main)) throw new Error(tr('o pacote não é o plugin anunciado no catálogo: nada foi instalado'));
      await this.host.replacePlugin(root, { id: e.id, dir: e.dir, version: e.version, origin: officialOrigin(e.dir) });
      return { name: this.item(e, false).name, updated: !!have };
    } finally { this.busy = false; if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); }
  }
}
