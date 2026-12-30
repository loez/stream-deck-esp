// Carrossel: invariantes de proteção das configurações de plugin (I1 a I13) num servidor de verdade, com um plugin FALSO que guarda estado por contexto e o apaga no "clear".
// Instância temporária (porta 8861, plugins 3961), sem mDNS e sem mexer no sistema (DRYRUN). O I12 (voltar para a versão 1.6.2) só roda quando o commit está no repositório.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { WebSocket } from 'ws';
import { ROOT } from '../src/env.ts';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-car-')), DATA = path.join(TMP, 'data'), PLUGINS = path.join(TMP, 'plugins'), LOG = path.join(TMP, 'plugin.log');
const HTTP_PORT = 8861, WS_PORT = 3961, TOKEN = 'carousel-test-token-0123456789abcdef', OLD = '28c766f';
const BOARD = { 'User-Agent': 'StreamDeckESP/1', 'X-Deck': TOKEN };
const A = 'com.test.ulanzistudio.car', B = 'com.test.ulanzistudio.outro';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const section = (t: string) => console.log(`\n== ${t}`);

// ---------- plugin falso: estado por contexto (uuid___key___actionid); "run" grava settings.runs como o serviço de um plugin faria ----------
function writePlugin(uuid: string): string {
  const dir = path.join(PLUGINS, uuid + '.ulanziPlugin');
  fs.mkdirSync(path.join(dir, 'pi'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ Name: uuid, UUID: uuid, Version: '1.0.0', Type: 'JavaScript', CodePath: 'app.js', Actions: [{ Name: 'Um', UUID: uuid + '.um', PropertyInspectorPath: 'pi/index.html' }, { Name: 'Dois', UUID: uuid + '.dois' }] }));
  fs.writeFileSync(path.join(dir, 'pi', 'index.html'), '<!doctype html><p>pi</p>');
  fs.writeFileSync(path.join(dir, 'app.js'), `
import fs from 'node:fs';
const ws = new WebSocket('ws://' + process.argv[2] + ':' + process.argv[3]), state = new Map();
const out = (o) => fs.appendFileSync(${JSON.stringify(LOG)}, JSON.stringify({ plugin: '${uuid}', ...o }) + '\\n');
const send = (o) => ws.send(JSON.stringify(o));
ws.onopen = () => send({ code: 0, cmd: 'connected', uuid: '${uuid}' });
ws.onclose = () => process.exit(0);
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data), ctx = m.uuid + '___' + m.key + '___' + m.actionid;
  if (m.cmd === 'add') { state.set(ctx, m.param || {}); out({ cmd: 'add', id: m.actionid, s: m.param }); }
  else if (m.cmd === 'clear') for (const it of m.param || []) { state.delete(it.uuid + '___' + it.key + '___' + it.actionid); out({ cmd: 'clear', id: it.actionid }); }
  else if (m.cmd === 'setactive') out({ cmd: 'active', id: m.actionid, on: m.active });
  else if (m.cmd === 'paramfromapp' || m.cmd === 'didReceiveSettings') { state.set(ctx, m.param || m.settings || {}); out({ cmd: 'settings', id: m.actionid, s: m.param || m.settings }); }
  else if (m.cmd === 'run') { const s = state.get(ctx) || {}, n = { ...s, runs: (s.runs || 0) + 1 }; state.set(ctx, n); out({ cmd: 'run', id: m.actionid, s: n }); send({ cmd: 'setSettings', uuid: m.uuid, key: m.key, actionid: m.actionid, settings: n }); }
  else if (m.cmd === 'sendToPlugin' && m.payload?.type === 'save') { state.set(ctx, m.payload.config); send({ cmd: 'setSettings', uuid: m.uuid, key: m.key, actionid: m.actionid, settings: m.payload.config }); }
};
`);
  return dir;
}
const events = (): any[] => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

type Resp = { status: number; body: Buffer; json: any };
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Resp> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: HTTP_PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
    const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { const buf = Buffer.concat(ch); let j: any; try { j = JSON.parse(buf.toString('utf8')); } catch { /* binário */ } resolve({ status: res.statusCode || 0, body: buf, json: j }); });
  });
  r.on('error', reject); r.end(b);
});
const until = async (what: string, fn: () => Promise<boolean> | boolean, ms = 12000): Promise<boolean> => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch { /* de novo */ } await sleep(100); } check(false, `tempo esgotado: ${what}`); return false; };

let srv: ChildProcess | undefined; let srvOut = '';
async function start(cwd = ROOT): Promise<void> {
  const env = { ...process.env, DECK_DATA: DATA, DECK_PORT: String(HTTP_PORT), DECK_PLUGIN_PORT: String(WS_PORT), DECK_PLUGINS_DIR: PLUGINS, DECK_ULANZI_DIR: path.join(TMP, 'ulanzi'), DECK_NOMDNS: '1', DECK_DRYRUN: '1', DECK_NOFOCUS: '1', DECK_NOHID: '1' };
  srv = spawn(process.execPath, ['src/main.ts'], { cwd, env }); srvOut = '';
  for (const s of [srv.stdout!, srv.stderr!]) s.on('data', (d) => { srvOut += String(d); });
  await until('servidor subir', async () => (await req('GET', '/api/config')).status === 200, 20000);
}
async function stop(): Promise<void> { const s = srv; if (!s) return; srv = undefined; await new Promise<void>((r) => { s.once('exit', () => r()); s.kill('SIGTERM'); setTimeout(() => s.kill('SIGKILL'), 4000).unref(); }); await sleep(200); }

const cfgFile = () => JSON.parse(fs.readFileSync(path.join(DATA, 'config.json'), 'utf8'));
const cfg = async () => (await req('GET', '/api/config')).json;
const button = async (slot: number, pid = 1) => (await cfg()).pages.find((p: any) => p.id === pid).buttons[slot];
const items = (b: any): any[] => [{ action: b.action, label: b.label }, ...(b.car?.extra ?? [])];
/** actionid -> settings de tudo o que está no config. */
const settingsOf = (c: any): Record<string, string> => Object.fromEntries(c.pages.flatMap((p: any) => p.buttons.flatMap(items)).filter((x: any) => x.action?.type === 'plugin').map((x: any) => [x.action.actionid, JSON.stringify(x.action.settings)]));
const trash = (): any[] => { const f = path.join(DATA, 'lixeira-plugins.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; };
const put = (slot: number, body: unknown, pid = 1) => req('PUT', `/api/button/${pid}/${slot}`, body);
const addPlugin = (slot: number, action: string, extra: object = {}, pid = 1, plugin = A) => req('POST', `/api/button/${pid}/${slot}/plugin`, { plugin, action, ...extra });
const press = (i: number, long = false) => req('POST', `/api/press/${i}${long ? '?long=1' : ''}`, undefined, BOARD);
const status = async () => (await req('GET', '/api/status')).json;
const shown = async (slot: number, pid = 1): Promise<number> => (await status()).car?.[`${pid}:${slot}`] ?? 0;
const img = async (i = 0) => (await req('GET', `/api/img/${i}.raw`, undefined, BOARD)).body;
const ready = () => until('plugins conectarem', async () => (await req('GET', '/api/plugins')).json.plugins.filter((p: any) => (p.uuid === A || p.uuid === B) && p.uses > 0).every((p: any) => p.ready));
/** PUT do carrossel como a página faz: os itens na ordem pedida, sem as configurações. */
const carBody = (list: any[], more: object = {}, car: object = {}) => ({ label: list[0].label, action: { ...list[0].action, ...(list[0].action.type === 'plugin' ? { settings: {} } : {}) }, car: { switch: 'tap', ...car, extra: list.slice(1).map((x) => ({ label: x.label, action: { ...x.action, ...(x.action.type === 'plugin' ? { settings: { velho: 1 } } : {}) } })) }, ...more });
/** Quantos itens estão ativos por vez: repassa os "setactive" na ordem e devolve o maior número simultâneo entre `ids`. */
function maxActive(ids: string[], from = 0): number {
  const on = new Set<string>(); let max = 0;
  events().forEach((e, k) => {
    if (e.cmd === 'add' || e.cmd === 'clear') on.delete(e.id);
    if (e.cmd !== 'active' || !ids.includes(e.id)) return;
    if (e.on) on.add(e.id); else on.delete(e.id);
    if (k >= from) max = Math.max(max, on.size);
  });
  return max;
}
const piSave = async (action: string, actionid: string, config: object) => {
  const ws = new WebSocket(`ws://127.0.0.1:${WS_PORT}`, { origin: `http://localhost:${HTTP_PORT}` }), got: any[] = [];
  ws.on('message', (d) => got.push(JSON.parse(d.toString())));
  await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  ws.send(JSON.stringify({ code: 0, cmd: 'connected', uuid: action, key: '0_0', actionid })); await sleep(200);
  ws.send(JSON.stringify({ cmd: 'setSettings', uuid: action, key: '0_0', actionid, settings: config })); await sleep(300);
  return { ws, got };
};

async function main() {
  fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, 'token'), TOKEN, { mode: 0o600 }); writePlugin(A);
  // um config "de antes": sem carrossel
  const blank = () => ({ label: '', action: null, color: null, image: null, imgrev: 1 });
  const original = JSON.stringify({ rev: 1, next_id: 2, current: 1, pages: [{ id: 1, name: 'Principal', buttons: Array.from({ length: 24 }, blank) }], stride: 8 });
  fs.writeFileSync(path.join(DATA, 'config.json'), original);
  await start(); await ready();

  section('I11: cópia única antes da primeira escrita');
  const copy = path.join(DATA, 'config.json.antes-carrossel');
  check(fs.existsSync(copy) && fs.readFileSync(copy, 'utf8') === original, 'config.json.antes-carrossel é igual ao original');

  section('montar o carrossel');
  const one = (await addPlugin(0, A + '.um')).json.actionid as string;
  const two = (await addPlugin(0, A + '.um', { append: true })).json.actionid as string;   // mesma ação duas vezes
  const three = (await addPlugin(0, A + '.dois', { append: true })).json.actionid as string;
  const ids = [one, two, three];
  let b = await button(0);
  check(b.car?.extra.length === 2 && JSON.stringify(items(b).map((x) => x.action.actionid)) === JSON.stringify(ids), 'atribuir num carrossel acrescenta, nunca substitui', JSON.stringify(b.car));
  check((await addPlugin(0, A + '.um')).status === 200 && items(await button(0)).length === 4, 'POST sem alvo num botão com carrossel também acrescenta');
  const four = items(await button(0))[3].action.actionid as string;
  const withWidget = [...items(await button(0)), { label: 'hora', action: { type: 'widget', kind: 'clock' } }];
  check((await put(0, carBody(withWidget))).status === 200 && items(await button(0)).length === 5, 'widget entra pelo PUT');
  check((await put(0, carBody(items(await button(0)).filter((x) => x.action.actionid !== four), { drop: [four] }))).status === 200 && items(await button(0)).length === 4 && trash().some((t) => t.action.actionid === four), 'item tirado com drop: sai do botão e vai para a lixeira');
  await until('plugin receber os 3 itens', () => ids.every((id) => events().some((e) => e.cmd === 'add' && e.id === id)));

  section('I1: cada item é identificado só pelo actionid');
  for (let k = 0; k < 3; k++) await req('POST', `/api/test/1/0?item=${k}`);
  await until('serviço salvar os três', async () => { const s = settingsOf(await cfg()); return ids.every((id) => s[id] === '{"runs":1}'); });
  await req('POST', '/api/test/1/0?item=1'); await until('segundo run', async () => settingsOf(await cfg())[two] === '{"runs":2}');
  let s = settingsOf(await cfg());
  check(s[one] === '{"runs":1}' && s[two] === '{"runs":2}' && s[three] === '{"runs":1}', 'o serviço grava só no próprio item', JSON.stringify(s));
  const pi = await piSave(A + '.um', two, { cor: 'azul' }); s = settingsOf(await cfg());
  check(s[two] === '{"cor":"azul"}' && s[one] === '{"runs":1}' && s[three] === '{"runs":1}', 'a tela de configuração grava só no próprio item', JSON.stringify(s));
  check(events().some((e) => e.cmd === 'settings' && e.id === two && e.s?.cor === 'azul') && !events().some((e) => e.cmd === 'settings' && e.id === one && e.s?.cor), 'o plugin recebe as configurações só no contexto do item');
  const u = (await req('GET', `/api/button/1/0/plugin?item=${two}`)).json.pi;
  check(u?.actionid === two, 'a URL da tela pode ser pedida por item', JSON.stringify(u));
  let before = JSON.stringify(cfgFile().pages);
  const dup = items(await button(0)); dup[1] = dup[0];
  check((await put(0, carBody(dup, { drop: [two] }))).status === 400, 'actionid repetido no PUT: 400');
  const foreign = items(await button(0)); foreign[1] = { label: '', action: { ...foreign[1].action, actionid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' } };
  check((await put(0, carBody(foreign, { drop: [two] }))).status === 400 && JSON.stringify(cfgFile().pages) === before, 'actionid de fora: 400 e nada muda');

  section('I2 e I5: a página não é dona das configurações; reordenar e promover não recria contextos');
  s = settingsOf(await cfg()); const mark = events().length;
  const list = items(await button(0));
  check((await put(0, carBody([list[2], list[0], list[1], list[3]]))).status === 200, 'reordenar e promover o 3º a item 1');
  b = await button(0);
  check(b.action.actionid === three && JSON.stringify(Object.entries(settingsOf(await cfg())).sort()) === JSON.stringify(Object.entries(s).sort()), 'as configurações ficam byte a byte iguais', JSON.stringify(settingsOf(await cfg())));
  for (let k = 0; k < 5; k++) await press(0);
  await sleep(400);
  check(!events().slice(mark).some((e) => e.cmd === 'add' || e.cmd === 'clear'), 'girar, reordenar e promover: nenhum add/clear no plugin');

  section('troca por toque, por segurar e sozinho; I6: no máximo um ativo');
  await put(0, carBody(items(await button(0))));
  const at0 = await shown(0), img0 = await img(), rev0 = (await req('GET', '/api/deck', undefined, BOARD)).json.buttons[0].img;
  const tap = await press(0);
  check(tap.json.ok === true && tap.json.quiet === true && (await shown(0)) === (at0 + 1) % 4, 'ao tocar: troca de item', JSON.stringify(tap.json));
  check(!(await img()).equals(img0) && (await req('GET', '/api/deck', undefined, BOARD)).json.buttons[0].img !== rev0, 'a placa recebe versão e imagem novas');
  const runsBefore = events().filter((e) => e.cmd === 'run').length, cur = items(await button(0))[await shown(0)].action;
  if (cur.type === 'plugin') { await press(0, true); await until('segurar executar o item visível', () => events().filter((e) => e.cmd === 'run').length === runsBefore + 1); check(events().filter((e) => e.cmd === 'run').at(-1).id === cur.actionid, 'segurar executa o item visível'); }
  await put(0, carBody(items(await button(0)), {}, { switch: 'hold' }));
  const h0 = await shown(0); await press(0); check((await shown(0)) === h0, 'ao segurar: tocar não troca'); await press(0, true); check((await shown(0)) === (h0 + 1) % 4, 'ao segurar: segurar troca');
  await put(0, carBody(items(await button(0)), {}, { switch: 'none', every: 5 }));
  const n0 = await shown(0); await press(0); await press(0, true); check((await shown(0)) === n0, 'só sozinho: nenhum gesto troca');
  await until('troca automática', async () => (await shown(0)) !== n0, 9000);
  check((await shown(0)) === (n0 + 1) % 4, 'troca automática a cada 5 s');
  await put(0, carBody(items(await button(0))));
  for (let k = 0; k < 8; k++) { await press(0); await sleep(60); }
  await sleep(400);
  check(maxActive(ids) === 1, 'no máximo um item ativo por botão (toque, segurar, tempo)', String(maxActive(ids)));
  await req('POST', '/api/page', { name: 'Dois' }); const second = (await cfg()).pages.at(-1).id;
  await req('POST', `/api/current/${second}`); await sleep(500);
  const onNow = () => { const on = new Set<string>(); for (const e of events()) { if (e.cmd === 'active') e.on ? on.add(e.id) : on.delete(e.id); } return ids.filter((id) => on.has(id)); };
  check(onNow().length === 0, 'página escondida: nenhum item ativo', JSON.stringify(onNow()));
  await req('POST', '/api/current/1'); await sleep(500);

  section('I3: nada some sem "drop"');
  before = JSON.stringify(cfgFile().pages);
  b = await button(0);
  const old = await put(0, { label: b.label, action: b.action });   // corpo de uma página antiga (sem "car")
  check(old.status === 200 && items(await button(0)).length === 4 && JSON.stringify(settingsOf(await cfg())) === JSON.stringify(settingsOf(JSON.parse(`{"pages":${before}}`))), 'PUT sem "car": o carrossel fica', JSON.stringify(old.json));
  before = JSON.stringify(cfgFile().pages);
  check((await put(0, { label: '', action: null })).status === 409, 'action:null sem drop: 409');
  check((await put(0, carBody(items(await button(0)).filter((x) => x.action.actionid !== two)))).status === 409, 'lista com um item a menos sem drop: 409');
  check((await put(0, { label: '', action: null, car: null })).status === 409 && JSON.stringify(cfgFile().pages) === before, 'config intacta');
  check((await put(0, { car: { switch: 'tap', extra: [{ action: { type: 'text', text: 'x' } }] } })).status === 409, 'tipo que não entra no carrossel: não passa');
  check((await put(0, { alt: { type: 'media', key: 'mute' } })).status === 400, 'carrossel não tem ação de segurar');

  await put(6, { label: '', action: { type: 'text', text: 'x' } });
  const no = await put(6, { car: { switch: 'tap', extra: [{ label: '', action: { type: 'widget', kind: 'clock' } }] } });
  check(no.status === 400 && !(await button(6)).car, 'botão de outro tipo não vira carrossel', JSON.stringify(no.json));
  await put(6, { label: '', action: null });

  section('I8 e I9: posição e layout levam o carrossel junto');
  const snap = () => cfg().then((c) => JSON.stringify(Object.entries(settingsOf(c)).sort()));
  const ref = await snap();
  await req('POST', '/api/swap/1/0/3'); check(items(await button(3)).length === 4 && !(await button(0)).action && (await snap()) === ref, 'mover');
  await put(0, { label: 'x', action: { type: 'media', key: 'mute' } });
  await req('POST', '/api/swap/1/3/0'); check(items(await button(0)).length === 4 && (await button(3)).action?.type === 'media' && (await snap()) === ref, 'trocar de lugar');
  await put(3, { label: '', action: null });
  const mg = await req('POST', '/api/merge/1', { slot: 8, c: 2, r: 1 });   // só se juntam botões vazios: junta antes e monta o carrossel no botão grande
  await addPlugin(8, A + '.um'); await addPlugin(8, A + '.um', { append: true }); const big = JSON.stringify(items(await button(8)));
  await req('POST', '/api/swap/1/8/10'); check(mg.status === 200 && (await button(10)).span?.c === 2 && JSON.stringify(items(await button(10))) === big, 'botão juntado leva o carrossel ao mudar de lugar');
  await req('POST', '/api/unmerge/1/10'); check(JSON.stringify(items(await button(10))) === big, 'separar mantém');
  await put(10, { label: '', action: null, car: null, drop: items(await button(10)).map((x) => x.action.actionid) });
  check((await snap()) === ref, 'nada mais mudou');
  await stop(); await start(); await ready();
  check(items(await button(0)).length === 4 && (await snap()) === ref && (await shown(0)) === 0, 'reiniciar: tudo igual, começa no item 1');
  await stop();
  const orphan = cfgFile(); const ob = orphan.pages[0].buttons[0], first = ob.action.actionid; ob.action = null; ob.label = '';   // app antigo limpou a ação e deixou o carrossel
  fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify(orphan));
  await start(); await ready(); b = await button(0);
  check(b.action?.actionid === orphan.pages[0].buttons[0].car.extra[0].action.actionid && items(b).length === 3 && JSON.stringify(settingsOf(await cfg())[b.action.actionid]) === JSON.stringify(JSON.parse(ref).find((x: any) => x[0] === b.action.actionid)[1]), 'carrossel sem ação: o próximo item assume, sem perder configurações', JSON.stringify(b));
  check(first !== b.action.actionid && fs.readFileSync(copy, 'utf8') === original, 'I11: a cópia única nunca é reescrita');

  section('I10: backup');
  await put(0, carBody(items(await button(0))));
  await piSave(A + '.um', two, { cor: 'azul', apiKey: 'segredo-123' });
  const full = (await req('GET', '/api/backup?secrets=1')).json, clean = (await req('GET', '/api/backup')).json;
  check(full.version === 2 && clean.version === 2, 'backup com carrossel é versão 2 (o app antigo recusa em vez de perder itens)');
  check(JSON.stringify(full).includes('segredo-123') && !JSON.stringify(clean).includes('segredo-123'), 'sem segredos: nada secreto nos itens extras');
  const allIds = Object.keys(settingsOf(await cfg()));
  const rep = await req('POST', '/api/backup', full);
  check(rep.status === 200 && items(await button(0)).length === 3 && JSON.stringify(Object.entries(settingsOf(await cfg())).sort()) === JSON.stringify(Object.entries(settingsOf(full.config)).sort()), 'ida e volta mantém o carrossel', JSON.stringify(rep.json));
  const bad = structuredClone(full); bad.config.pages[0].buttons[0].car.extra.push({ label: '', action: { type: 'command', down: 'rm -rf /' } });
  await req('POST', '/api/backup?commands=keep', bad);
  check(!JSON.stringify(cfgFile()).includes('rm -rf'), 'comando escondido num item extra não entra');
  const neu = await req('POST', '/api/backup?mode=new', full);
  check(neu.status === 200 && JSON.stringify(Object.keys(settingsOf(await cfg())).sort()) === JSON.stringify([...allIds].sort()) && items(await button(0)).length === 3, 'importar como perfil novo mantém o carrossel (ids novos só vindo de outro aparelho: ver carousel-devices.ts)', JSON.stringify(neu.json));

  const lame = structuredClone(full); lame.config.pages[0].buttons[0].action = { type: 'widget', kind: 'nao-existe' };
  const rest = items(lame.config.pages[0].buttons[0]).slice(1).map((x) => x.action.actionid);
  const lr = await req('POST', '/api/backup', lame), now = await button(0);
  check(lr.status === 200 && rest.every((id) => items(now).some((x) => x.action?.actionid === id)), 'item 1 que o destino não aceita: os outros ficam e o próximo assume', JSON.stringify([lr.json, now]));
  await req('POST', '/api/backup', full);

  section('troca de perfil com o mesmo actionid repetido');
  await ready();
  const made = await req('POST', '/api/profiles/create', { name: 'Cópia', copyFrom: (await req('GET', '/api/profiles')).json.active });
  check(made.status === 200, 'perfil copiado', JSON.stringify(made.json));
  const copyProf = (await req('GET', '/api/profiles')).json.active, others = (await req('GET', '/api/profiles')).json.profiles.filter((p: any) => p.id !== copyProf);
  const shared = (await button(0)).action.actionid as string;
  await sleep(500); await piSave((await button(0)).action.action, shared, { perfil: 'copia' });
  const originProf = others.at(-1).id; const lastFor = () => events().filter((e) => e.id === shared && (e.cmd === 'add' || e.cmd === 'settings')).at(-1)?.s;
  await req('POST', '/api/profiles/use', { id: originProf }); await sleep(700);
  check(JSON.stringify(lastFor()) === JSON.stringify((await button(0)).action.settings) && lastFor()?.perfil !== 'copia', 'ao trocar de perfil o plugin recebe as configurações do perfil em uso', JSON.stringify([lastFor(), (await button(0)).action.settings]));

  section('I4: o que sai vai para a lixeira');
  const seen = new Set<string>();
  const everywhere = () => { const have = new Set<string>(trash().map((t) => t.action.actionid)); const walk = (d: string) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name === 'config.json') for (const id of Object.keys(settingsOf(JSON.parse(fs.readFileSync(p, 'utf8'))))) have.add(id); } }; walk(DATA); return have; };
  const note = async () => { for (const id of Object.keys(settingsOf(await cfg()))) seen.add(id); };
  const gone = async (what: string, fn: () => Promise<Resp>, id: string) => { await note(); const r = await fn(); check(r.status === 200 && !(id in settingsOf(await cfg())) && trash().some((t) => t.action.actionid === id), what, JSON.stringify(r.json)); };
  const cid = async (slot: number, pid = 1) => (await button(slot, pid)).action.actionid as string;
  b = await button(0);
  await gone('botão lixeira (PUT com todos os drop)', () => put(0, { label: '', action: null, car: null, drop: items(b).filter((x) => x.action.type === 'plugin').map((x) => x.action.actionid) }), b.action.actionid);
  await addPlugin(1, A + '.um'); await gone('botão comum limpo', () => put(1, { label: '', action: null }), await cid(1));
  await addPlugin(1, A + '.um'); const replaced = await cid(1); await gone('plugin substituído por outro', () => addPlugin(1, A + '.dois'), replaced);
  await req('POST', '/api/page', { name: 'Três' }); const pid = (await cfg()).pages.at(-1).id;
  await addPlugin(0, A + '.um', {}, pid); await addPlugin(0, A + '.um', { append: true }, pid);
  const inPage = items(await button(0, pid))[1].action.actionid; await gone('página apagada (item extra)', () => req('DELETE', `/api/page/${pid}`), inPage);
  await put(2, { label: 'Pasta', action: { type: 'folder' } }); const folder = (await button(2)).action.page;
  await addPlugin(1, A + '.um', {}, folder); const inFolder = await cid(1, folder); await gone('pasta apagada', () => put(2, { label: '', action: null }), inFolder);
  await addPlugin(1, A + '.um'); const imported = await cid(1); const empty = structuredClone(clean); empty.config.pages[0].buttons = [];
  await gone('importação que substitui o perfil', () => req('POST', '/api/backup', empty), imported);
  await ready(); await addPlugin(1, A + '.um'); const inProfile = await cid(1);
  const mine = (await req('GET', '/api/profiles')).json.active;
  await note(); await req('POST', '/api/profiles/use', { id: copyProf }); await note();
  const del = await req('DELETE', `/api/profiles/${mine}`);
  check(del.status === 200 && trash().some((t) => t.action.actionid === inProfile), 'perfil apagado', JSON.stringify(del.json));
  writePlugin(B); await stop(); await start(); await ready();
  await addPlugin(2, B + '.um', {}, 1, B); await addPlugin(2, A + '.um', { append: true }); await addPlugin(3, B + '.um', {}, 1, B);
  const keepId = items(await button(2))[1].action.actionid, bId = await cid(2), b3 = await cid(3); await note();
  const rm = await req('DELETE', `/api/plugins/${B}`); b = await button(2);
  check(rm.status === 200 && b.action.actionid === keepId && !b.car && !(await button(3)).action && trash().some((t) => t.action.actionid === bId) && trash().some((t) => t.action.actionid === b3), 'remover um plugin tira só os itens dele', JSON.stringify([rm.json, b]));
  const have = everywhere();
  check([...seen].every((id) => have.has(id)), 'todo id que já existiu está no config de algum perfil ou na lixeira', JSON.stringify([...seen].filter((id) => !have.has(id))));
  check(process.platform === 'win32' || (fs.statSync(path.join(DATA, 'lixeira-plugins.jsonl')).mode & 0o777) === 0o600, 'lixeira só para o dono (600)');

  section('índice de item quebrado e lixeira que não grava');
  await put(0, carBody([...items(await button(0)).slice(0, 1), { action: { type: 'widget', kind: 'clock' }, label: '' }], { drop: items(await button(0)).slice(1).filter((x) => x.action.type === 'plugin').map((x) => x.action.actionid) }));
  await req('POST', '/api/test/1/0?item=0.5'); await req('GET', '/api/preview/1/0.png?item=0.5');
  check((await req('GET', '/api/status')).status === 200, 'item=0.5 não derruba o servidor');
  { const file = path.join(DATA, 'lixeira-plugins.jsonl'), old = fs.readFileSync(file);
    await addPlugin(3, A + '.um');   // um plugin que só existe neste botão
    const before = (await button(3)).action.actionid;
    fs.rmSync(file, { force: true }); fs.mkdirSync(file);
    await put(3, { label: 'depois', action: null, car: null, drop: [before] });
    const all = fs.readdirSync(DATA, { recursive: true }).map(String), disk = all.filter((f) => f.endsWith('config.json')).map((f) => fs.readFileSync(path.join(DATA, f), 'utf8')).find((t) => t.includes('depois')) ?? '';   // o perfil em uso
    const copies = all.filter((f) => f.includes('config.json.sem-lixeira-'));
    check(disk.includes('depois') && !disk.includes(before) && copies.some((f) => fs.readFileSync(path.join(DATA, f), 'utf8').includes(before)), 'lixeira quebrada: grava mesmo assim e o item fica numa cópia do config anterior');
    fs.rmdirSync(file); fs.writeFileSync(file, old, { mode: 0o600 }); }

  section('I13: plugin ausente não apaga item');
  await addPlugin(8, A + '.um'); await addPlugin(8, A + '.um', { append: true });
  await put(8, carBody([...items(await button(8)), { label: '', action: { type: 'widget', kind: 'clock' } }]));
  const kept = JSON.stringify(items(await button(8)));
  await stop(); fs.renameSync(path.join(PLUGINS, A + '.ulanziPlugin'), path.join(TMP, 'fora')); await start();
  await put(8, carBody(items(await button(8)))); await put(5, { label: 'z', action: { type: 'media', key: 'mute' } });
  check(JSON.stringify(items(await button(8))) === kept, 'sem o plugin, salvar várias vezes não apaga nada');
  await press(4); const atW = await shown(8); await press(4);   // índice 4 da placa = posição 8
  check(atW === 2 && (await shown(8)) === 2, 'item sem plugin é pulado na troca', JSON.stringify([atW, await shown(8)]));
  await stop(); fs.renameSync(path.join(TMP, 'fora'), path.join(PLUGINS, A + '.ulanziPlugin')); await start(); await ready();
  check(JSON.stringify(items(await button(8))) === kept, 'reinstalado: os itens voltam como estavam');

  section('I12: voltar para a 1.6.2 não perde o carrossel');
  let hasOld = false; try { execFileSync('git', ['cat-file', '-e', `${OLD}^{commit}`], { cwd: ROOT, stdio: 'ignore' }); hasOld = true; } catch { /* clone raso (CI): pula */ }
  if (!hasOld) console.log('  (pulado: commit da 1.6.2 não está neste clone)');
  else {
    const old16 = path.join(TMP, 'old'); fs.mkdirSync(old16);
    execFileSync('sh', ['-c', `git archive ${OLD} node | tar -x -C "$1"`, 'sh', old16], { cwd: path.join(ROOT, '..') });
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(old16, 'node', 'node_modules'));
    const want = JSON.stringify(items(await button(8))), v2 = (await req('GET', '/api/backup')).json;
    await stop(); await start(path.join(old16, 'node')); await ready();
    await put(5, { label: 'w', action: { type: 'media', key: 'play' } }); await req('POST', '/api/swap/1/8/9');
    check((await req('POST', '/api/backup', v2)).status === 400, 'a 1.6.2 recusa o backup versão 2');
    await stop(); await start(); await ready();
    check(JSON.stringify(items(await button(9))) === want, 'depois de usar a 1.6.2 (salvar, mover, reiniciar) os itens continuam lá', JSON.stringify(await button(9)));
  }
}
try { await main(); } catch (e) { check(false, 'exceção', String((e as Error).stack)); }
if (fails.length && process.env.T_DEBUG) console.log(srvOut.slice(-3000));
await stop(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5 });
console.log(`\n${checks} verificações, ${fails.length} falha(s)`);
process.exit(fails.length ? 1 : 0);
