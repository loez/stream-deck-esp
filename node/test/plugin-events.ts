// Eventos do computador para plugins (src/plugin-events.ts): o módulo sozinho (app em foco e apps abertos simulados por arquivo), a leitura de cada sistema
// e o servidor real com um plugin que declara eventos e outro que não declara. Portas 8871 (HTTP) e 3971 (plugins), sem mDNS, dry-run. Uso: npm run test:plugin-events
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-events-'));
const FRONT = path.join(TMP, 'front'), RUNNING = path.join(TMP, 'running'), DATA = path.join(TMP, 'data'), PLUGINS = path.join(TMP, 'plugins');
const front = (v: string) => fs.writeFileSync(FRONT, v), running = (...v: string[]) => fs.writeFileSync(RUNNING, v.join('\n'));
front('com.a.um|Um'); running('com.a.um|Um');
Object.assign(process.env, { DECK_FRONT_FILE: FRONT, DECK_RUNNING_FILE: RUNNING, DECK_DATA: DATA });
const { PluginEvents, eventList, appList } = await import('../src/plugin-events.ts');
const { setLocked } = await import('../src/lock.ts');
const { encodeDeck, encodeUlanzi, decodeDeck } = await import('../src/plugin-protocol.ts');
const { parseMacRunning } = await import('../src/platform/mac.ts');
const { parseWinRunning } = await import('../src/platform/win.ts');
const { readProc } = await import('../src/platform/linux.ts');
const { ROOT } = await import('../src/env.ts');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => unknown, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(50); } return false; };
let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${detail}`); } };

console.log('\n== manifesto e protocolo');
check(eventList(['lock', 'x', 'appExit', 3]).join() === 'lock,appExit' && eventList('lock').length === 0 && eventList(undefined).length === 0, 'só os eventos conhecidos entram');
check(appList(['a', 'a', '', 7, ' b ']).join() === 'a,b' && appList(Array.from({ length: 50 }, (_, i) => 'x' + i)).length === 32, 'lista de apps: sem repetidos, vazios nem mais de 32');
check(JSON.stringify(encodeDeck({ k: 'event', event: 'frontApp', app: { id: 'i', name: 'n' } })) === '[{"type":"event","event":"frontApp","app":{"id":"i","name":"n"}}]' && encodeUlanzi({ k: 'event', event: 'lock' }).length === 0, 'v2 recebe o evento; o legado do Ulanzi não recebe nada');
check(decodeDeck({ type: 'apps.watch', apps: ['a'] })?.k === 'apps.watch', 'apps.watch é entendido');

console.log('\n== leitura dos sistemas');
check(JSON.stringify(parseMacRunning('[["com.x.app","X"],["","Y"]]')) === '[{"ids":["com.x.app","X"],"name":"X"},{"ids":["Y"],"name":"Y"}]', 'macOS: bundle id e nome');
check(JSON.stringify(parseWinRunning('obs64|Spotify')) === '[{"ids":["obs64.exe","obs64"],"name":"obs64"},{"ids":["Spotify.exe","Spotify"],"name":"Spotify"}]', 'Windows: nome do processo, com e sem .exe');
{ const proc = path.join(TMP, 'proc');
  const mk = (pid: string, comm: string, cmd: string) => { fs.mkdirSync(path.join(proc, pid), { recursive: true }); fs.writeFileSync(path.join(proc, pid, 'comm'), comm + '\n'); fs.writeFileSync(path.join(proc, pid, 'cmdline'), cmd); };
  mk('10', 'spotify', '/usr/share/spotify/spotify\0--x\0'); mk('11', 'kworker', ''); fs.mkdirSync(path.join(proc, 'self'));
  const uid = fs.statSync(proc).uid;
  check(JSON.stringify(await readProc(proc, uid)) === '[{"ids":["spotify","spotify"],"name":"spotify"}]', 'Linux: lê /proc (ignora thread do kernel e entradas que não são processos)');
  check((await readProc(proc, uid + 1))!.length === 0, 'Linux: só os processos do usuário');
  check((await readProc(path.join(TMP, 'nao-existe'))) === null, 'Linux sem /proc: não sabe (null), em vez de "nada aberto"');
  if (process.platform === 'linux') check((await readProc())!.some((a) => a.ids.includes(path.basename(process.execPath))), 'Linux real: este processo aparece'); }

console.log('\n== módulo');
const hub = new PluginEvents(), got: string[] = [], P = {}, NADA = {};   // as chaves são os objetos dos plugins
const send = (event: string, app?: { id: string; name: string }) => got.push(app ? `${event} ${app.id} ${app.name}` : event);
const has = (s: string) => got.includes(s), count = (s: string) => got.filter((x) => x === s).length;
const idle = () => !hub.polling().front && !hub.polling().apps;
hub.add(NADA, [], ['com.a.um'], send); hub.power('lock');
check(idle() && got.length === 0, 'sem eventos declarados: nada é consultado nem enviado');
hub.add(P, ['lock'], [], send);
check(idle(), 'só bloqueio: nenhum relógio roda');
hub.power('unlock'); hub.power('suspend'); hub.power('lock');
check(got.join() === 'lock', 'só o que foi declarado chega');
hub.remove(P); got.length = 0;
setLocked(true); hub.add(P, ['lock'], [], send); setLocked(false);
check(got.join() === 'lock', 'quem conecta com a tela bloqueada é avisado');
got.length = 0;
hub.add(P, ['frontApp'], [], send);
check(hub.polling().front && !hub.polling().apps, 'app em foco: só a leitura do foco');
check(await until(() => has('frontApp com.a.um Um')), 'recebe o app em foco atual');
front('com.b.dois|Dois'); check(await until(() => has('frontApp com.b.dois Dois')), 'recebe a troca');
await sleep(1500); check(count('frontApp com.b.dois Dois') === 1, 'sem troca, não repete');
got.length = 0;
hub.add(P, ['appLaunch', 'appExit'], ['COM.A.UM', 'Tres'], send);
check(!hub.polling().front && hub.polling().apps, 'trocou o interesse: o foco para de ser lido');
check(await until(() => has('appLaunch COM.A.UM Um')), 'app pedido já aberto: avisa ao conectar (sem diferenciar maiúsculas)');
running('com.a.um|Um', 'com.c.tres|Tres', 'com.d|Outro'); check(await until(() => has('appLaunch Tres Tres')), 'app abriu (pedido pelo nome)');
check(!got.some((x) => x.includes('Outro')), 'app que ninguém pediu não aparece');
running('com.a.um|Um'); check(await until(() => has('appExit Tres Tres')), 'app fechou');
got.length = 0; fs.rmSync(RUNNING); await sleep(3500);
check(got.length === 0, 'leitura falhou: não inventa que fechou');
running('com.a.um|Um'); hub.setApps(P, []);
check(!hub.polling().apps, 'lista vazia: para de consultar');
hub.setApps(P, ['com.a.um']); check(await until(() => has('appLaunch com.a.um Um')), 'apps.watch troca a lista');
hub.remove(P); check(idle(), 'último interessado saiu: nenhum relógio');

console.log('\n== servidor com plugins reais');
const HTTP = 8871;
function writePlugin(dir: string, id: string, extra: object, body: string) {
  fs.mkdirSync(path.join(dir, 'plugin'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, '..', 'sdk', 'deck-plugin.mjs'), path.join(dir, 'plugin', 'deck-plugin.mjs'));
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id, name: id, main: 'plugin/app.mjs', actions: [{ id: id + '.a', name: 'a' }], ...extra }));
  fs.writeFileSync(path.join(dir, 'plugin', 'app.mjs'), `import { Plugin } from './deck-plugin.mjs';\nconst plugin = new Plugin();\nplugin.onRaw = (m) => { if (m.type === 'event') plugin.log('RAW ' + m.event); };\n${body}`);
}
const names = ['lock', 'unlock', 'suspend', 'resume', 'frontApp', 'appLaunch', 'appExit'];
const listen = `for (const e of ${JSON.stringify(names)}) plugin.on(e, (a) => plugin.log('EV ' + e + (a ? ' ' + a.id : '')));\n`;
writePlugin(path.join(PLUGINS, 'sim.deckplugin'), 'com.test.sim', { events: names, apps: ['com.a.um'] }, listen + `plugin.action('a', { onPress: () => plugin.watchApps(['com.c.tres']) });`);
writePlugin(path.join(PLUGINS, 'nao.deckplugin'), 'com.test.nao', {}, listen + `plugin.watchApps(['com.a.um']); plugin.action('a', {});`);
front('com.a.um|Um'); running('com.a.um|Um');
const srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], env: { ...process.env, DECK_PORT: String(HTTP), DECK_PLUGIN_PORT: '3971', DECK_PLUGINS_DIR: PLUGINS, DECK_ULANZI_DIR: path.join(TMP, 'u'), DECK_NOMDNS: '1', DECK_DRYRUN: '1' } });
let out = ''; srv.stdout!.on('data', (d) => (out += d)); srv.stderr!.on('data', (d) => (out += d));
const api = async (p: string, body?: object) => (await fetch(`http://127.0.0.1:${HTTP}${p}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})).json() as Promise<any>;
try {
  check(await until(async () => { try { return !!(await api('/api/plugins')); } catch { return false; } }), 'servidor no ar', out);
  await api('/api/button/1/0/plugin', { plugin: 'com.test.sim', action: 'com.test.sim.a' });
  await api('/api/button/1/1/plugin', { plugin: 'com.test.nao', action: 'com.test.nao.a' });
  const info = async (id: string) => (await api('/api/plugins')).plugins.find((p: any) => p.uuid === id);
  const log = async (id: string) => ((await info(id))?.log ?? []).join('\n') as string;
  const sim = (re: RegExp) => until(async () => re.test(await log('com.test.sim')));
  check(await sim(/EV frontApp com\.a\.um/), 'app em foco chega pelo SDK');
  check(await sim(/EV appLaunch com\.a\.um/), 'app aberto da lista do manifesto chega');
  for (const power of ['lock-screen', 'lock-screen', 'unlock-screen', 'suspend', 'resume']) srv.send({ power });
  check(await sim(/EV resume/) && /EV lock\n[\s\S]*EV unlock\n[\s\S]*EV suspend\n/.test(await log('com.test.sim')), 'bloqueio, desbloqueio, suspensão e despertar chegam em ordem');
  check((await log('com.test.sim')).split('EV lock').length === 2, 'bloqueio repetido não reenvia');
  await api('/api/test/1/0', {});
  running('com.a.um|Um', 'com.c.tres|Tres'); check(await sim(/EV appLaunch com\.c\.tres/), 'watchApps (em execução) vale');
  running('com.a.um|Um'); check(await sim(/EV appExit com\.c\.tres/), 'appExit chega');
  check(!/RAW|EV/.test(await log('com.test.nao')) && (await info('com.test.nao'))?.ready, 'plugin que não declarou não recebe nada, mesmo pedindo apps', await log('com.test.nao'));
  const a = await info('com.test.sim'), b = await info('com.test.nao');
  check(a.events.length === 7 && a.watchApps.join() === 'com.c.tres' && !('events' in b) && !('watchApps' in b), 'a lista de plugins mostra o que é observado, só para quem declarou');
} finally { srv.kill('SIGTERM'); await sleep(600); hub.stop(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
console.log(`\n${checks - fails.length}/${checks} verificações passaram`);
process.exit(fails.length ? 1 : 0);
