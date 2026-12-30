// Carrossel no N4 Pro e no D200 (aparelhos virtuais, relógio falso): desenho, toque, segurar, troca automática, tecla apertada; host de plugins de verdade (I7) e backup de outro aparelho (ids novos).
// Pasta temporária, sem servidor HTTP e sem hardware; porta 3963 (plugins).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-card-')), PLUGINS = path.join(TMP, 'plugins'), LOG = path.join(TMP, 'plugin.log');
Object.assign(process.env, { DECK_DATA: path.join(TMP, 'data'), DECK_CACHE: path.join(TMP, 'cache'), DECK_PLUGINS_DIR: PLUGINS, DECK_PLUGIN_PORT: '3963', DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_NOMDNS: '1', DECK_NORES: '1' });
delete process.env.DECK_DEFAULT_NAMES;
const { Store, emptyButton, rebaseIds } = await import('../src/config.ts');
const { Profiles } = await import('../src/profiles.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { PluginHost } = await import('../src/plugins.ts');
const N4 = await import('../src/n4/runtime.ts');
const D2 = await import('../src/d200/runtime.ts');
const { VirtualDevice } = await import('../src/n4/mock.ts');
const { VirtualD200 } = await import('../src/d200/mock.ts');
const { renderSurfacePreview } = await import('../src/n4/surface.ts');
const { renderSurfacePreview: d200Preview } = await import('../src/d200/surface.ts');
const { renderRaw } = await import('../src/render.ts');
const { autoRotate, itemStore, rotate, visibleIndex, CAR_MAX } = await import('../src/items.ts');
const { parseBackup, exportBackup } = await import('../src/backup.ts');
const { CTL, keySlot } = await import('../src/layout.ts');
import type { Button, Action } from '../src/config.ts';
import type { PluginApi, Timers } from '../src/n4/types.ts';

let checks = 0; const fails: string[] = [];
const log = console.log;
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); log(`  ✗ ${what} ${detail}`); } };
const section = (t: string) => log(`\n== ${t}`);
console.log = () => {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Clock {
  t = 1_000_000;
  private seq = 0;
  private list = new Map<number, { at: number; fn: () => void; every?: number }>();
  now = () => this.t;
  private add(fn: () => void, ms: number, every?: number) { const id = ++this.seq; this.list.set(id, { at: this.t + ms, fn, ...(every ? { every } : {}) }); return id as any; }
  timers: Timers = {
    setTimeout: ((fn: () => void, ms = 0) => this.add(fn, ms)) as any, clearTimeout: ((id: number) => { this.list.delete(id); }) as any,
    setInterval: ((fn: () => void, ms = 0) => this.add(fn, ms, ms)) as any, clearInterval: ((id: number) => { this.list.delete(id); }) as any,
  };
  async advance(ms: number, idle: () => Promise<void>) {
    const end = this.t + ms;
    for (;;) {
      const next = [...this.list].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      const [id, v] = next; this.t = v.at;
      if (v.every) v.at += v.every; else this.list.delete(id);
      v.fn(); await idle();
    }
    this.t = end;
  }
}
const idleOf = (rt: unknown) => async () => { for (let k = 0; k < 200; k++) { const r = rt as any; if (!r.pending.size && !r.job) return; await Promise.allSettled([...r.pending, r.job]); } };

const data = process.env.DECK_DATA!; fs.mkdirSync(data, { recursive: true });
const esp = new Store(path.join(data, 'config.json'), path.join(data, 'settings.json')); esp.save();
const workspaces = new Workspaces({ store: esp, profiles: new Profiles(esp) });
const calls: string[] = [];
const fake: PluginApi = {
  async pluginPress(_p, slot) { calls.push(`press ${slot}`); return [true, 'ok']; },
  pluginKey(_p, slot, down) { calls.push(`key ${slot} ${down ? 'down' : 'up'}`); },
  async pluginDial() { return [true, 'ok']; },
};
const { hooks } = await import('../src/hooks.ts');
hooks.pluginPress = fake.pluginPress;   // press() chama o plugin por aqui

const item = (action: object, label = '') => ({ action: action as Action, label });
const clockW = { type: 'widget', kind: 'clock' }, res = { type: 'resources', res: 'cpu' }, plug = { type: 'plugin', plugin: 'com.x', action: 'com.x.a', actionid: '11111111-1111-1111-1111-111111111111', settings: {} };
const carousel = (sw: 'tap' | 'hold' | 'none', every?: number): Partial<Button> => ({ label: 'um', action: clockW as Action, car: { extra: [item(res, 'dois'), item(plug, 'tres')], switch: sw, ...(every ? { every } : {}) } });
type Kind = { name: string; store: InstanceType<typeof Store>; rt: any; key: (i: number, down: boolean) => Promise<void>; go: (ms: number) => Promise<void> };

async function keys(d: Kind, i: number, slot: number) {
  const { store } = d, pid = store.cfg.current;
  const put = (b: Partial<Button>) => { store.getPage(pid)!.buttons[slot] = { ...emptyButton(), ...b }; store.cfg.rev++; store.bumpSlot(pid, slot); };
  const b = () => store.getButton(pid, slot)!, at = () => visibleIndex(b());
  const tap = async (ms = 80) => { await d.key(i, true); await d.go(ms); await d.key(i, false); await d.go(400); };

  put(carousel('tap')); await d.go(500);
  const faces: string[] = [];
  for (let k = 0; k < 3; k++) faces.push((await renderRaw(itemStore(store, pid, slot, k), pid, slot, true)).toString('base64'));
  check(new Set(faces).size === 3, `${d.name}: cada item desenha a sua tela`);
  const live = (await renderRaw(store, pid, slot, true)).toString('base64');
  await d.key(i, true); await d.go(100); check(at() === 0, `${d.name}: no aperto ainda não troca (espera para saber se é segurar)`); await d.key(i, false); await d.go(400);
  check(at() === 1 && (await renderRaw(store, pid, slot, true)).toString('base64') !== live, `${d.name}: toque curto troca de item e a imagem muda`);
  calls.length = 0; await tap(); check(at() === 2 && !calls.length, `${d.name}: ao tocar, o plugin não é executado`);
  await tap(700); check(at() === 2 && calls.join() === `press ${slot}`, `${d.name}: segurar executa o item visível, sem trocar`, calls.join());

  put(carousel('hold')); await d.go(300);
  await tap(700); check(at() === 1, `${d.name}: ao segurar, segurar troca`);
  await tap(700); calls.length = 0; await tap(); check(at() === 2 && calls.join() === `press ${slot}`, `${d.name}: ao segurar, tocar executa o item visível`, calls.join());

  put(carousel('none', 5)); await d.go(300);
  await tap(); await tap(700); check(at() === 0, `${d.name}: só sozinho, nenhum gesto troca`);
  let t = Date.now(); autoRotate(store, t); autoRotate(store, t + 4000); check(at() === 0, `${d.name}: antes de 5 s não troca`);
  autoRotate(store, t + 5100); check(at() === 1, `${d.name}: troca sozinho a cada 5 s`);
  await d.key(i, true); t += 5100; autoRotate(store, t + 6000); autoRotate(store, t + 12000); check(at() === 1, `${d.name}: com a tecla apertada não troca`);
  await d.key(i, false); await d.go(400); autoRotate(store, t + 17100); check(at() === 2, `${d.name}: soltou, a contagem segue`);
  const other = store.cfg.next_id++; store.cfg.pages.push({ id: other, name: 'Outra', buttons: Array.from({ length: store.pageLen }, emptyButton) }); store.switchTo(other);
  autoRotate(store, t + 40000); autoRotate(store, t + 80000); check(at() === 2, `${d.name}: página escondida não troca`);
  store.switchTo(pid); await d.go(400);
  put({});
}

async function main() {
  const n4 = workspaces.ensureN4(), d2 = workspaces.ensureD200();
  const cn = new Clock(), nd = new VirtualDevice(), nrt = new N4.Runtime(n4, nd, { host: fake, now: cn.now, timers: cn.timers });
  const cd = new Clock(), dd = new VirtualD200(), drt = new D2.Runtime(d2, dd, { host: fake, now: cd.now, timers: cd.timers });
  nrt.start(); drt.start();
  const N: Kind = { name: 'N4 tecla', store: n4.store, rt: nrt, key: async (i, down) => { nd.emit({ t: 'key', i, down }); await idleOf(nrt)(); }, go: (ms) => cn.advance(ms, idleOf(nrt)) };
  const D: Kind = { name: 'D200 janela larga', store: d2.store, rt: drt, key: async (i, down) => { dd.emit({ t: 'key', i, down }); await idleOf(drt)(); }, go: (ms) => cd.advance(ms, idleOf(drt)) };
  await N.go(500); await D.go(500);

  section('N4 Pro'); await keys(N, 0, keySlot(0));
  section('D200'); await keys(D, 13, 19);

  section('faixa do N4');
  { const store = n4.store, pid = store.cfg.current, slot = CTL.zone + 1, put = (b: Partial<Button>) => { store.getPage(pid)!.buttons[slot] = { ...emptyButton(), ...b }; store.cfg.rev++; store.bumpSlot(pid, slot); };
    put(carousel('tap')); await N.go(400); calls.length = 0;
    nd.emit({ t: 'zoneTap', i: 1 }); await idleOf(nrt)(); await N.go(400);
    check(visibleIndex(store.getButton(pid, slot)!) === 1 && !calls.length, 'tocar no trecho troca de item');
    const one = (await renderSurfacePreview(itemStore(store, pid, slot, 0), pid, slot)).toString('base64'), two = (await renderSurfacePreview(store, pid, slot)).toString('base64');
    check(one !== two, 'a faixa mostra o item visível');
    put(carousel('none', 5)); await N.go(400); calls.length = 0; rotate(store, pid, slot); rotate(store, pid, slot); nd.emit({ t: 'zoneTap', i: 1 }); await idleOf(nrt)(); await N.go(400);
    check(visibleIndex(store.getButton(pid, slot)!) === 2 && calls.join() === `press ${slot}`, 'só sozinho: tocar no trecho executa o item visível', calls.join());
    check((await d200Preview(d2.store, d2.store.cfg.current, 19)).length > 0, 'prévia do D200');
  }

  section('I7 com o host de plugins de verdade: apertar, executar e soltar vão para o mesmo item');
  { const uuid = 'com.test.ulanzistudio.card', dir = path.join(PLUGINS, 'c.ulanziPlugin');
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ Name: 'C', UUID: uuid, Type: 'JavaScript', CodePath: 'app.js', Actions: [{ Name: 'A', UUID: uuid + '.a' }] }));
    fs.writeFileSync(path.join(dir, 'app.js'), `
import fs from 'node:fs';
const ws = new WebSocket('ws://' + process.argv[2] + ':' + process.argv[3]);
ws.onopen = () => ws.send(JSON.stringify({ code: 0, cmd: 'connected', uuid: '${uuid}' }));
ws.onclose = () => process.exit(0);
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); fs.appendFileSync(${JSON.stringify(LOG)}, m.cmd + ' ' + m.actionid + '\\n'); };
`);
    const lines = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean) : []);
    const host = new PluginHost(esp, workspaces); await host.start();
    const pid = esp.cfg.pages[0]!.id, a = host.assign(pid, 0, uuid, uuid + '.a').actionid, b = host.assign(pid, 0, uuid, uuid + '.a', { append: true }).actionid;
    for (let k = 0; k < 80 && !lines().some((l) => l === `add ${b}`); k++) await sleep(100);
    rotate(esp, pid, 0); await sleep(200);   // o item acrescentado fica visível: gira de volta ao 1º
    const from = lines().length; host.pluginKey(pid, 0, true); rotate(esp, pid, 0); host.pluginKey(pid, 0, false); await sleep(500);
    const got = lines().slice(from).filter((l) => /^(keydown|run|keyup)/.test(l));
    check(JSON.stringify(got) === JSON.stringify([`keydown ${a}`, `run ${a}`, `keyup ${a}`]), 'o item girou com a tecla apertada: down/run/up seguem no mesmo', got.join(' | '));
    let n = 2, erro = ''; try { while (n < CAR_MAX + 1) { host.assign(pid, 0, uuid, uuid + '.a', { append: true }); n++; } } catch (e) { erro = String((e as Error).message); }
    check(n === CAR_MAX && /8 itens/.test(erro), 'no máximo 8 itens', `${n} ${erro}`);
    host.stop(); await sleep(300);
  }

  section('I10: backup de outro aparelho ganha ids novos (também nos itens extras)');
  { const full = exportBackup(esp, true) as any, ids = (c: any) => c.pages.flatMap((p: any) => p.buttons.flatMap((x: any) => [x.action, ...(x.car?.extra ?? []).map((y: any) => y.action)])).filter((y: any) => y?.type === 'plugin').map((y: any) => y.actionid);
    const parsed = parseBackup(full, n4.store.slots, n4.store.layout), before = ids(parsed.cfg);
    rebaseIds(parsed.cfg, parsed.files, n4.store.idBase);
    check(before.length === CAR_MAX && ids(parsed.cfg).every((x: string) => !before.includes(x)) && new Set(ids(parsed.cfg)).size === CAR_MAX, 'todos os ids dos itens mudam e continuam únicos');
    const twin = structuredClone(full); const car = twin.config.pages[0].buttons[0].car; car.extra[0].action.actionid = twin.config.pages[0].buttons[0].action.actionid;
    const clean = ids(parseBackup(twin, esp.slots, null).cfg);
    check(new Set(clean).size === clean.length, 'actionid repetido dentro do arquivo: ganha id novo');
  }
  await nrt.stop(); await drt.stop();
}
try { await main(); } catch (e) { check(false, 'exceção', String((e as Error).stack)); }
fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5 });
log(`\n${checks} verificações, ${fails.length} falha(s)`);
process.exit(fails.length ? 1 : 0);
