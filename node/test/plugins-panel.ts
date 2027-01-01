// O painel lateral acompanha os plugins instalados por fora (API, outra janela, loja): o servidor sobe `pluginsRev` e a página relê e redesenha
// biblioteca, seletor de ação e lista, sem destruir o iframe do plugin nem o campo em edição. Instância temporária (porta 8871, plugins 3971).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { ROOT } from '../src/env.ts';

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${detail}`); } };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const PORT = 8871, BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-panel-')), PLUG = path.join(TMP, 'plugins'), SRC = path.join(TMP, 'fonte', 'um');
const api = async (p: string, init?: RequestInit) => (await fetch(BASE + p, init)).json() as Promise<any>;
const writePlugin = (version: string) => {
  fs.mkdirSync(path.join(SRC, 'plugin'), { recursive: true });
  fs.writeFileSync(path.join(SRC, 'plugin.json'), JSON.stringify({ id: 'com.t.um', name: 'Um', version, main: 'plugin/app.js', actions: [{ id: 'com.t.um.a', name: 'Ação', states: [] }] }));
  fs.writeFileSync(path.join(SRC, 'plugin', 'app.js'), 'setInterval(() => {}, 1000);');
};

console.log('== servidor: pluginsRev sobe quando os plugins mudam');
writePlugin('1.0.0'); fs.mkdirSync(PLUG, { recursive: true });
const srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: path.join(TMP, 'data'), DECK_PORT: String(PORT), DECK_PLUGIN_PORT: '3971', DECK_PLUGINS_DIR: PLUG, DECK_NOMDNS: '1', DECK_NOFOCUS: '1', DECK_NORES: '1', DECK_DRYRUN: '1' }, stdio: 'ignore' });
try {
  for (let i = 0; i < 100; i++) { try { await api('/api/status'); break; } catch { await sleep(100); } }
  const rev = async () => (await api('/api/status')).pluginsRev as number;
  const post = (p: string, body: unknown) => api(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let last = await rev();
  check(typeof last === 'number' && (await api('/api/plugins')).rev === last, '/api/status e /api/plugins informam o mesmo número');
  const rose = async (what: string) => { const now = await rev(); check(now > last, what, `${last} -> ${now}`); last = now; };
  await post('/api/plugins/import', { path: SRC }); await rose('instalar sobe');
  writePlugin('1.0.1');
  await post('/api/plugins/dev', { uuid: 'com.t.um', link: SRC }); await rose('atualizar pela pasta vinculada sobe');
  await post('/api/plugins/dev', { uuid: 'com.t.um', reload: true }); await rose('recarregar sobe');
  await post('/api/plugins/dev', { uuid: 'com.t.um', unlink: true });
  check(await rev() === last, 'sem mudança nos plugins, o número fica igual');
  await api('/api/plugins/com.t.um', { method: 'DELETE' }); await rose('apagar sobe');
} finally { srv.kill(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }

console.log('== página: redesenha sem destruir o que está aberto');
const html = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const from = html.indexOf('// ---------- plugins que mudaram por fora'), to = html.indexOf('// ---------- fim dos plugins que mudaram por fora');
check(from > 0 && to > from, 'trecho encontrado em index.html');
const info = (rev: number, names: string[]) => ({ enabled: true, rev, plugins: names.map((n) => ({ uuid: 'com.t.' + n, name: n, supported: true, why: '', actions: [{ uuid: 'a', name: 'Ação' }] })) });
let server = info(1, ['um']), fetches = 0, libs: string[][] = [], panes = 0, dragging = false;
const els = new Map<string, any>();
const el = (id: string) => els.get(id) ?? (id === 'plugin_pi' ? els.set(id, { innerHTML: '<iframe></iframe>' }) : els.set(id, { innerHTML: '', value: '', hidden: false })).get(id);
const ctx: any = vm.createContext({
  $: el, esc: (s: string) => s, t: (s: string) => s, pluginActionFits: () => true,
  document: { body: { classList: { contains: () => dragging } } },
  api: async () => { fetches++; return structuredClone(server); },
  drawLib: () => libs.push(vm.runInContext('names()', ctx)), refreshPluginsPane: () => { panes++; },
});
vm.runInContext(`let pluginsInfo = ${JSON.stringify(server)}; const names = () => pluginsInfo.plugins.map((p) => p.name);\n${html.slice(from, to)}\nseenPluginsRev = pluginsInfo.rev;`, ctx);
const refresh = (rev: number | undefined) => vm.runInContext(`refreshPlugins(${rev})`, ctx) as Promise<void>;
el('plugin_sel').value = 'com.t.um|a'; el('plugin_pi'); el('set_plugins').hidden = false; el('settings').hidden = false;
await refresh(1);
check(fetches === 0, 'mesmo número: não relê nada');
server = info(2, ['um', 'dois']);
dragging = true; await refresh(2);
check(fetches === 0, 'durante um arrastar, espera');
dragging = false; await refresh(2);
check(libs.length === 1 && libs[0]!.join() === 'um,dois', 'a biblioteca é redesenhada com o plugin novo', JSON.stringify(libs));
check(el('plugin_sel').innerHTML.includes('com.t.dois|a') && el('plugin_sel').value === 'com.t.um|a', 'o seletor ganha as ações novas e mantém a escolha');
check(el('plugin_pi').innerHTML === '<iframe></iframe>', 'a tela do plugin (iframe) não é tocada');
check(panes === 1, 'com a tela de plugins aberta, a lista de instalados é redesenhada');
await refresh(2); await refresh(undefined);
check(fetches === 1, 'depois de atualizado não relê de novo');

console.log(`\n${checks} verificações, ${fails.length} falha(s)`);
if (fails.length) process.exit(1);
