// Plugins no N4 (WP4): host com os dois aparelhos, knobs (Encoder) e a camada de compatibilidade com o Ulanzi. Três plugins FALSOS escritos aqui
// (um nosso, um do Ulanzi sem adaptar e um adaptado com sdk/adaptar-plugin.mjs). Pasta temporária, sem servidor HTTP e sem hardware; porta 3919 (plugins).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-n4p-')), PLUGINS = path.join(TMP, 'plugins');
Object.assign(process.env, { DECK_DATA: path.join(TMP, 'data'), DECK_CACHE: path.join(TMP, 'cache'), DECK_PLUGINS_DIR: PLUGINS, DECK_PLUGIN_PORT: '3919', DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_NOMDNS: '1' });
delete process.env.DECK_DEFAULT_NAMES;
const { Store } = await import('../src/config.ts');
const { Profiles } = await import('../src/profiles.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { PluginHost } = await import('../src/plugins.ts');
const { CTL } = await import('../src/layout.ts');
const { hooks } = await import('../src/hooks.ts');
const { ROOT } = await import('../src/env.ts');
const SDK = path.join(ROOT, '..', 'sdk');

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, fn: () => boolean, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(50); } check(false, `tempo esgotado: ${what}`); return false; };
const write = (f: string, s: string) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };

// ---------- plugins falsos ----------
const DECK = 'com.test.n4deck', RAW = 'com.test.ulanzistudio.raw', AD = 'com.test.ulanzistudio.adapted';
const deckDir = path.join(PLUGINS, 'n4.deckplugin'), rawDir = path.join(PLUGINS, 'raw.ulanziPlugin'), adDir = path.join(PLUGINS, 'adapted.ulanziPlugin');
write(path.join(deckDir, 'plugin.json'), JSON.stringify({ id: DECK, name: 'N4 Deck', main: 'app.mjs', actions: [{ id: DECK + '.knob', name: 'Knob', controllers: ['Encoder'] }, { id: DECK + '.tecla', name: 'Tecla' }] }));
fs.copyFileSync(path.join(SDK, 'deck-plugin.mjs'), path.join(deckDir, 'deck-plugin.mjs'));
write(path.join(deckDir, 'app.mjs'), `
import { Plugin } from './deck-plugin.mjs';
const log = (e) => (b, ...a) => console.log([e, b.key, b.controller, ...a].join(' '));
const h = { onAdd: log('ADD'), onDown: log('DOWN'), onUp: log('UP'), onPress: log('PRESS'), onRotate: log('ROT') };
new Plugin().action('knob', h).action('tecla', h);
`);
const manifest = (uuid: string, name: string) => JSON.stringify({ Name: name, UUID: uuid, Type: 'JavaScript', CodePath: 'plugin/app.js', Actions: [{ Name: 'Ambos', UUID: uuid + '.both', Controllers: ['Keypad', 'Encoder'] }, { Name: 'Só knob', UUID: uuid + '.dial', Controllers: ['Encoder'] }, { Name: 'Só tecla', UUID: uuid + '.key' }] });
for (const [dir, uuid] of [[rawDir, RAW], [adDir, AD]] as const) { write(path.join(dir, 'manifest.json'), manifest(uuid, uuid)); write(path.join(dir, 'package.json'), '{"type":"module"}'); }
// sem adaptar: fala o protocolo do Ulanzi direto (WebSocket nativo)
write(path.join(rawDir, 'plugin', 'app.js'), `
const ws = new WebSocket('ws://' + process.argv[2] + ':' + process.argv[3]);
ws.onopen = () => ws.send(JSON.stringify({ code: 0, cmd: 'connected', uuid: '${RAW}' }));
ws.onclose = () => process.exit(0);
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); console.log([m.cmd.toUpperCase(), m.key, m.controller, m.rotateEvent].filter((x) => x !== undefined).join(' ')); };
`);
// adaptado: usa a API do plugin-common-node, trocada pelo adaptador (mesmo caso do Smart Life)
write(path.join(adDir, 'plugin-common-node', 'index.js'), 'export default class {}\n');
write(path.join(adDir, 'plugin', 'app.js'), `
import UlanziApi from '../plugin-common-node/index.js';
const $UD = new UlanziApi(); $UD.connect('${AD}');
const log = (e) => (m) => console.log(e + ' ' + m.key + (m.rotateEvent ? ' ' + m.rotateEvent : ''));
$UD.onAdd(log('ADD')).onRun((m) => { log('RUN')(m); $UD.toast('rodou'); }).onKeyDown(log('KEYDOWN')).onKeyUp(log('KEYUP')).onDialDown(log('DIALDOWN')).onDialUp(log('DIALUP'))
  .onDialRotateLeft(log('LEFT')).onDialRotateRight(log('RIGHT')).onDialRotateHoldLeft(log('HOLDLEFT')).onDialRotateHoldRight(log('HOLDRIGHT')).onDialRotate(log('ROTATE'));
`);
execFileSync(process.execPath, [path.join(SDK, 'adaptar-plugin.mjs'), adDir], { stdio: 'ignore' });

const esp = new Store(path.join(process.env.DECK_DATA!, 'config.json'), path.join(process.env.DECK_DATA!, 'settings.json'));
fs.mkdirSync(process.env.DECK_DATA!, { recursive: true }); esp.save();
const workspaces = new Workspaces({ store: esp, profiles: new Profiles(esp) });
const host = new PluginHost(esp, workspaces);
const logOf = (id: string): string[] => host.list().find((p) => p.uuid === id)!.log;
/** Linhas novas do log do plugin depois de `fn` (ignora add/active). */
async function events(id: string, fn: () => unknown): Promise<string[]> {
  const from = logOf(id).length; await fn(); await sleep(250);
  return logOf(id).slice(from).filter((l) => !/^(ADD|ACTIVE|SETACTIVE|PARAMFROMAPP|DIDRECEIVE)/i.test(l));
}
const eq = (got: string[], want: string[], what: string) => check(JSON.stringify(got) === JSON.stringify(want), what, JSON.stringify(got));

async function main() {
  check(await host.start(), 'host sobe');
  const n4 = workspaces.ensureN4().store, pid = n4.cfg.pages[0]!.id;   // o N4 nasce DEPOIS do host
  const info = host.list().find((p) => p.uuid === AD)!;
  eq(info.actions.map((a) => a.controllers.join('+')), ['Keypad+Encoder', 'Encoder', 'Keypad'], 'list() informa os controllers de cada ação');

  console.log('== atribuição por tipo de controle');
  const refused = (slot: number, plugin: string, action: string) => { try { host.assign(pid, slot, plugin, action); return false; } catch { return true; } };
  check(refused(0, AD, AD + '.dial') && refused(CTL.zone, AD, AD + '.dial'), 'ação só de knob é recusada em tecla e na faixa');
  check(refused(CTL.dial, AD, AD + '.key'), 'ação só de tecla é recusada no knob');
  n4.getButton(pid, CTL.dialPress)!.action = { type: 'media', key: 'mute' };
  host.assign(pid, 0, AD, AD + '.both'); host.assign(pid, CTL.zone + 1, AD, AD + '.key'); host.assign(pid, CTL.dial + 2, AD, AD + '.both'); host.assign(pid, CTL.dial + 3, AD, AD + '.dial');
  host.assign(pid, 1, RAW, RAW + '.key'); host.assign(pid, CTL.dial, RAW, RAW + '.both');
  host.assign(pid, CTL.dial + 1, DECK, DECK + '.knob'); host.assign(pid, 2, DECK, DECK + '.tecla');
  check(!n4.getButton(pid, CTL.dialPress)!.action, 'atribuir um plugin ao knob libera o aperto (ex.: o Mudo padrão)');
  const count = (id: string) => logOf(id).filter((l) => l.startsWith('ADD')).length;
  await until('plugins receberem os botões do N4', () => count(AD) === 4 && count(RAW) === 2 && count(DECK) === 2);
  check(logOf(AD).includes('ADD 2_3') && logOf(AD).includes('ADD 1_2'), 'posições: knob 3 = "2_3", trecho 2 = "1_2"', logOf(AD).join('|'));
  check(logOf(RAW).includes('ADD 0_3 Encoder') && logOf(DECK).includes('ADD 1_3 Encoder'), 'add leva o controller nas duas línguas', logOf(RAW).join('|') + ' / ' + logOf(DECK).join('|'));
  check(host.piUrl(pid, 0) === null, 'ação sem tela: sem URL');
  const k1 = n4.getButton(pid, CTL.dial + 1)!;
  check(hooks.pluginName?.(k1) === 'Knob', 'o título da faixa é o nome da ação, não o texto que o plugin manda', String(hooks.pluginName?.(k1)));

  console.log('== teclas e faixa (apertar/soltar de verdade)');
  eq(await events(AD, () => host.pluginKey(pid, 0, true)), ['KEYDOWN 0_0'], 'apertar: só keydown');
  eq(await events(AD, () => host.pluginKey(pid, 0, false)), ['RUN 0_0', 'KEYUP 0_0'], 'soltar: run + keyup');
  eq(await events(AD, async () => { const r = await host.pluginPress(pid, 0); check(r[1] === 'rodou', 'pluginPress logo após soltar devolve o aviso', String(r)); }), [], '...e não repete o run');
  eq(await events(AD, async () => { host.pluginKey(pid, 0, true); await host.pluginPress(pid, 0); host.pluginKey(pid, 0, false); }), ['KEYDOWN 0_0', 'RUN 0_0', 'KEYUP 0_0'], 'pluginPress com a tecla apertada: um run só');
  eq(await events(AD, () => host.pluginPress(pid, CTL.zone + 1)), ['KEYDOWN 1_2', 'RUN 1_2', 'KEYUP 1_2'], 'toque na faixa');

  console.log('== knobs (plugin adaptado)');
  const dial = CTL.dial + 2;
  eq(await events(AD, () => host.pluginDial(pid, dial, { t: 'rotate', ticks: 2, held: false })), ['RIGHT 2_3 right', 'ROTATE 2_3 right', 'RIGHT 2_3 right', 'ROTATE 2_3 right'], 'girar à direita: onDialRotateRight dispara (um por passo)');
  eq(await events(AD, () => host.pluginDial(pid, dial, { t: 'rotate', ticks: -1, held: false })), ['LEFT 2_3 left', 'ROTATE 2_3 left'], 'girar à esquerda: onDialRotateLeft dispara');
  eq(await events(AD, async () => { await host.pluginDial(pid, dial, { t: 'down' }); await host.pluginDial(pid, dial, { t: 'up' }); }), ['DIALDOWN 2_3', 'RUN 2_3', 'DIALUP 2_3'], 'apertar e soltar o knob (ação também de tecla: run)');
  eq(await events(AD, async () => { await host.pluginDial(pid, dial, { t: 'down' }); await host.pluginDial(pid, dial, { t: 'rotate', ticks: 1, held: true }); await host.pluginDial(pid, dial, { t: 'rotate', ticks: -1, held: true }); await host.pluginDial(pid, dial, { t: 'up' }); }),
    ['DIALDOWN 2_3', 'HOLDRIGHT 2_3 hold-right', 'ROTATE 2_3 hold-right', 'HOLDLEFT 2_3 hold-left', 'ROTATE 2_3 hold-left', 'DIALUP 2_3'], 'girar apertado: hold-*, e soltar não executa');
  eq(await events(AD, async () => { await host.pluginDial(pid, CTL.zone + 3, { t: 'down' }); await host.pluginDial(pid, CTL.dialPress + 3, { t: 'up' }); }), ['DIALDOWN 3_3', 'DIALUP 3_3'], 'ação só de knob: sem run; trecho/aperto vazios valem como o knob');

  console.log('== knobs (legado sem adaptar e SDK do projeto)');
  eq(await events(RAW, () => host.pluginDial(pid, CTL.dial, { t: 'rotate', ticks: -2, held: false })), ['DIALROTATE 0_3 Encoder left', 'DIALROTATE 0_3 Encoder left'], 'legado: dialrotate + rotateEvent');
  eq(await events(RAW, () => host.pluginPress(pid, CTL.dial)), ['DIALDOWN 0_3 Encoder', 'RUN 0_3 Encoder', 'DIALUP 0_3 Encoder'], 'legado: toque completo no knob (botão "testar")');
  eq(await events(DECK, async () => { await host.pluginDial(pid, CTL.dial + 1, { t: 'rotate', ticks: 3, held: false }); await host.pluginDial(pid, CTL.dial + 1, { t: 'down' }); await host.pluginDial(pid, CTL.dial + 1, { t: 'up' }); }), ['ROT 1_3 Encoder 3 false', 'DOWN 1_3 Encoder', 'UP 1_3 Encoder'], 'v2: onRotate/onDown/onUp');
  eq(await events(DECK, () => host.pluginPress(pid, 2)), ['DOWN 2_0 Keypad', 'PRESS 2_0 Keypad', 'UP 2_0 Keypad'], 'v2: tecla');
  check((await host.pluginDial(pid, 0, { t: 'rotate', ticks: 1, held: false }))[0] === false, 'pluginDial numa tecla: recusado');

  console.log('== dois aparelhos');
  const espPid = esp.cfg.pages[0]!.id;
  host.assign(espPid, 0, AD, AD + '.dial');   // no ESP qualquer ação continua valendo numa tecla (como antes)
  await until('botão do ESP', () => count(AD) === 5);
  eq(await events(AD, () => host.pluginPress(espPid, 0)), ['KEYDOWN 0_0', 'RUN 0_0', 'KEYUP 0_0'], 'ESP: toque como sempre');
  const espId = esp.cfg.pages[0]!.buttons[0]!.action!.actionid as string;
  n4.getButton(pid, 3)!.action = structuredClone({ ...esp.cfg.pages[0]!.buttons[0]!.action!, action: AD + '.key' }); n4.save();   // como um backup do ESP importado no N4
  await sleep(300);
  check(n4.getButton(pid, 3)!.action!.actionid !== espId && esp.cfg.pages[0]!.buttons[0]!.action!.actionid === espId, 'actionid repetido entre aparelhos: o do N4 é renovado, o do ESP fica');
  eq(await events(AD, () => { host.pluginKey(pid, 0, true); host.pluginKey(pid, 0, false, true); }), ['KEYDOWN 0_0', 'KEYUP 0_0'], 'soltar cancelado (app saindo): sem run');
  eq(await events(AD, async () => { await host.pluginDial(pid, CTL.dial + 2, { t: 'down' }); await host.pluginDial(pid, CTL.dial + 2, { t: 'up', cancel: true }); }), ['DIALDOWN 2_3', 'DIALUP 2_3'], 'knob cancelado: sem run');
  { const hung = setTimeout(() => {}, 3000); const a = host.pluginPress(pid, CTL.zone + 1), b = host.pluginPress(pid, 0);
    check(await Promise.race([Promise.all([a, b]).then(() => true), sleep(2000).then(() => false)]), 'dois toques seguidos: nenhum fica sem resposta'); clearTimeout(hung); await sleep(300); }
  const used = host.list().find((p) => p.uuid === AD)!.uses;
  const r = await host.removePlugin(AD);
  check(used === 6 && r.cleared === 6 && !n4.getButton(pid, dial)!.action && !esp.cfg.pages[0]!.buttons[0]!.action, 'apagar o plugin limpa os botões dos dois aparelhos', JSON.stringify([used, r]));
}
try { await main(); } catch (e) { check(false, 'exceção', String((e as Error).stack)); }
host.stop(); await sleep(300); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5 });
console.log(`${checks} verificações, ${fails.length} falha(s)`);
process.exit(fails.length ? 1 : 0);
