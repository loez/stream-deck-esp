#!/usr/bin/env node
// Catálogo da loja de plugins: index.json + um .zip por plugin de plugins-proprios/, lidos do GIT (nunca da pasta de trabalho). Usado pelo workflow `loja`.
//   node tools/loja.mjs --out <pasta> [--ref HEAD] [--previous index.json] [--assets assets.json] [--repo <pasta>]
// --previous: o índice publicado agora. --assets: [{name, digest: "sha256:..."}] dos arquivos já publicados (nenhum é sobrescrito).
// Saída: <pasta>/index.json e, em <pasta>/zips/, só os .zip que ainda não existem.
// Versão publicada: a do plugin.json. Se o conteúdo mudou e ela não subiu, o patch sobe sozinho (só no pacote publicado; o repositório não é alterado),
// para a loja oferecer a atualização. Os .zip são determinísticos: sem compressão, ordem e datas fixas.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const { values: arg } = parseArgs({ options: { out: { type: 'string' }, ref: { type: 'string', default: 'HEAD' }, previous: { type: 'string' }, assets: { type: 'string' }, repo: { type: 'string', default: '.' } } });
if (!arg.out) { console.error('uso: node tools/loja.mjs --out <pasta> [--ref HEAD] [--previous index.json] [--assets assets.json] [--repo <pasta>]'); process.exit(2); }

const ROOT = 'plugins-proprios';
const SYSTEMS = ['darwin', 'win32', 'linux'];
const MAX_ZIP = 20 * 1024 * 1024, MAX_ICON = 64 * 1024;
const SECRET_NAME = /(^|\/)(config|devices|channels|buttons)\.json$|\.(pem|key|crt|p12|pfx|env|secret)$|(^|\/)\.env/i;
const SECRET_TEXT = /-----BEGIN [A-Z ]*PRIVATE KEY-----\r?\n[A-Za-z0-9+/]{40}|\bgh[pousr]_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}|\bAKIA[0-9A-Z]{16}\b/;

class Falha extends Error {}
const fail = (m) => { throw new Falha(m); };
const git = (...a) => execFileSync('git', ['-C', arg.repo, '-c', 'core.quotepath=off', ...a], { maxBuffer: 1 << 28 });
const text = (...a) => git(...a).toString('utf8').trim();
const parts = (v) => String(v).split('.').map(Number);
const newer = (a, b) => { const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const patch = (v) => { const [a, b, c] = parts(v); return `${a}.${b}.${c + 1}`; };
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const readJson = (f, what) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fail(`${what} ilegível: ${f}`); } };

/** Arquivos do plugin na ref, já sem os que não vão no pacote (arquivos de ponto). Recusa atalhos, arquivos ignorados pelo git e segredos. */
function filesOf(commit, dir) {
  const base = `${ROOT}/${dir}/`, out = [];
  const entries = git('ls-tree', '-r', '-z', commit, '--', base).toString('utf8').split('\0').filter(Boolean).map((l) => { const [meta, file] = l.split('\t'); const [mode, type, blob] = meta.split(' '); return { mode, type, blob, file }; });
  const ignored = spawnSync('git', ['-C', arg.repo, 'check-ignore', '--no-index', '--stdin', '-z'], { input: entries.map((e) => e.file).join('\0') + '\0', encoding: 'utf8' });
  if (ignored.status === 0) fail(`${dir}: há arquivo ignorado pelo git no repositório: ${ignored.stdout.split('\0').filter(Boolean).join(', ')}`);
  if (ignored.status !== 1) fail(`${dir}: git check-ignore falhou`);
  for (const e of entries) {
    const rel = e.file.slice(base.length);
    if (e.type !== 'blob' || (e.mode !== '100644' && e.mode !== '100755')) fail(`${dir}: "${rel}" é um atalho ou submódulo: não vai para a loja`);
    if (rel.includes('\\')) fail(`${dir}: nome de arquivo inválido: ${rel}`);
    if (SECRET_NAME.test(rel)) fail(`${dir}: "${rel}" parece um arquivo de segredo ou de dados do usuário`);
    if (rel.split('/').some((x) => x.startsWith('.'))) continue;
    const data = git('cat-file', 'blob', e.blob);
    if (SECRET_TEXT.test(data.toString('latin1'))) fail(`${dir}: "${rel}" contém o que parece uma chave ou token`);
    out.push({ rel, data });
  }
  return out.sort((a, b) => (a.rel < b.rel ? -1 : 1));
}

function manifestOf(dir, files) {
  const get = (rel) => files.find((f) => f.rel === rel)?.data;
  let j; try { j = JSON.parse(get('plugin.json').toString('utf8')); } catch { fail(`${dir}: plugin.json ausente ou inválido`); }
  for (const k of ['id', 'name', 'version', 'description', 'main', 'icon', 'minApp', 'status']) if (typeof j[k] !== 'string' || !j[k]) fail(`${dir}: plugin.json sem "${k}"`);
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(j.id)) fail(`${dir}: id inválido`);
  for (const k of ['version', 'minApp']) if (!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(j[k])) fail(`${dir}: "${k}" precisa ser x.y.z`);
  if (!Array.isArray(j.systems) || !j.systems.length || j.systems.some((s) => !SYSTEMS.includes(s))) fail(`${dir}: "systems" precisa listar ${SYSTEMS.join(', ')}`);
  if (j.status !== 'stable' && j.status !== 'experimental') fail(`${dir}: "status" precisa ser stable ou experimental`);
  for (const k of ['needs', 'notice']) if (j[k] !== undefined && typeof j[k] !== 'string') fail(`${dir}: "${k}" precisa ser texto`);
  if (!Array.isArray(j.actions) || !j.actions.length) fail(`${dir}: sem actions`);
  for (const rel of [j.main, j.icon, 'LICENSE', 'README.md']) if (!get(rel)) fail(`${dir}: falta o arquivo "${rel}"`);
  const ext = path.extname(j.icon).slice(1).toLowerCase(), mime = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[ext];
  if (!mime || get(j.icon).length > MAX_ICON) fail(`${dir}: o ícone precisa ser svg, png, jpg ou webp de até 64 KB`);
  return { j, icon: `data:${mime};base64,${get(j.icon).toString('base64')}` };
}

/** .zip "stored" com a pasta do plugin na raiz; datas fixas (01/01/1980) e nomes em UTF-8: os mesmos arquivos dão os mesmos bytes. */
function zip(dir, files) {
  const local = [], central = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(`${dir}/${f.rel}`), crc = zlib.crc32(f.data), n = f.data.length;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(0x21, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(n, 18); lh.writeUInt32LE(n, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(0x21, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(n, 20); ch.writeUInt32LE(n, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    local.push(lh, name, f.data); central.push(ch, name); off += 30 + name.length + n;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...local, cd, end]);
}

function main() {
  const commit = text('rev-parse', '--verify', `${arg.ref}^{commit}`);
  let previous = null;
  if (arg.previous && fs.existsSync(arg.previous)) { previous = readJson(arg.previous, 'índice anterior'); if (previous.schema !== 1 || !Array.isArray(previous.plugins)) fail('índice anterior de um formato desconhecido'); }
  const taken = new Map((arg.assets ? readJson(arg.assets, 'lista de arquivos publicados') : []).map((a) => [a.name, String(a.digest ?? '').replace(/^sha256:/, '')]));
  const dirs = text('ls-tree', '-d', '--name-only', commit, '--', `${ROOT}/`).split('\n').map((d) => d.slice(ROOT.length + 1)).filter((d) => /^[A-Za-z0-9][A-Za-z0-9._-]*\.deckplugin$/.test(d)).sort();
  if (!dirs.length) fail(`nenhum plugin em ${ROOT}/`);
  fs.mkdirSync(path.join(arg.out, 'zips'), { recursive: true });
  const plugins = [], ids = new Set();
  for (const dir of dirs) {
    const tree = text('rev-parse', `${commit}:${ROOT}/${dir}`), files = filesOf(commit, dir), { j, icon } = manifestOf(dir, files);
    if (ids.has(j.id)) fail(`${dir}: id repetido (${j.id})`);
    ids.add(j.id);
    const old = previous?.plugins.find((p) => p.dir === dir);
    if (old && old.id !== j.id) fail(`${dir}: o id mudou (${old.id} -> ${j.id}): quem já instalou ficaria sem atualização`);
    let pkg;
    if (old && old.tree === tree) pkg = { version: old.version, zip: old.zip, sha256: old.sha256, size: old.size };
    else {
      let version = !old || newer(j.version, old.version) ? j.version : patch(old.version);
      for (;;) {
        const name = `${dir}-${version}.zip`, own = files.map((f) => (f.rel !== 'plugin.json' || version === j.version ? f : { rel: f.rel, data: Buffer.from(JSON.stringify({ ...j, version }, null, 2) + '\n') }));
        const data = zip(dir, own), hash = sha256(data);
        if (taken.has(name) && taken.get(name) !== hash) { version = patch(version); continue; }   // esse nome já foi publicado com outro conteúdo: nunca sobrescreve
        if (data.length > MAX_ZIP) fail(`${dir}: pacote grande demais (máximo 20 MB)`);
        if (!taken.has(name)) fs.writeFileSync(path.join(arg.out, 'zips', name), data);
        pkg = { version, zip: name, sha256: hash, size: data.length };
        break;
      }
      if (pkg.version !== j.version) console.log(`::warning::${dir}: o conteúdo mudou sem subir a versão; publicado como ${pkg.version} (o plugin.json diz ${j.version})`);
      console.log(`${dir} ${pkg.version}: ${old ? 'atualizado' : 'novo'} (${pkg.size} bytes)`);
    }
    const i18n = {};
    for (const [lang, dict] of Object.entries(j.locales ?? {})) {
      const o = {}; for (const k of ['name', 'description', 'needs', 'notice']) if (j[k] && typeof dict?.[j[k]] === 'string') o[k] = dict[j[k]];
      i18n[lang] = o;
    }
    plugins.push({ id: j.id, dir, version: pkg.version, name: j.name, description: j.description, i18n, icon, minApp: j.minApp, systems: j.systems, status: j.status, needs: j.needs ?? '', notice: j.notice ?? '', zip: pkg.zip, sha256: pkg.sha256, size: pkg.size, tree });
  }
  const same = previous && isDeepStrictEqual(previous.plugins, plugins);
  fs.writeFileSync(path.join(arg.out, 'index.json'), same ? fs.readFileSync(arg.previous) : JSON.stringify({ schema: 1, generated: new Date().toISOString(), commit, plugins }, null, 1) + '\n');
  console.log(same ? 'catálogo sem mudanças' : `catálogo com ${plugins.length} plugin(s)`);
}

try { main(); } catch (e) { if (!(e instanceof Falha)) throw e; console.error(`::error::${e.message}`); process.exit(1); }
