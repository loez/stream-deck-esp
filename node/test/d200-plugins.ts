// Plugins no D200: posições "coluna_linha" (janela larga = "3_2"), sempre Keypad. Plugin FALSO escrito aqui. Sem servidor HTTP e sem hardware; porta 3929.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-d2p-')), PLUGINS = path.join(TMP, 'plugins');
Object.assign(process.env, { DECK_DATA: path.join(TMP, 'data'), DECK_CACHE: path.join(TMP, 'cache'), DECK_PLUGINS_DIR: PLUGINS, DECK_PLUGIN_PORT: '3929', DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_NOMDNS: '1' });
delete process.env.DECK_DEFAULT_NAMES;
const { Store } = await import('../src/config.ts');
const { Profiles } = await import('../src/profiles.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { PluginHost } = await import('../src/plugins.ts');
const { ROOT } = await import('../src/env.ts');
const { renderSurface } = await import('../src/d200/surface.ts');
const { createCanvas } = await import('@napi-rs/canvas');

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ID = 'com.test.d200', pdir = path.join(PLUGINS, 'd200.deckplugin');
fs.mkdirSync(pdir, { recursive: true });
fs.writeFileSync(path.join(pdir, 'plugin.json'), JSON.stringify({ id: ID, name: 'D200', main: 'app.mjs', actions: [{ id: ID + '.tecla', name: 'Tecla', ui: 'ui.html' }, { id: ID + '.larga', name: 'Larga' }, { id: ID + '.knob', name: 'Knob', controllers: ['Encoder'] }] }));
fs.copyFileSync(path.join(ROOT, '..', 'sdk', 'deck-plugin.mjs'), path.join(pdir, 'deck-plugin.mjs'));
const square = createCanvas(72, 72), sq = square.getContext('2d'); sq.fillStyle = '#ff0000'; sq.fillRect(0, 0, 72, 72);
const RED = square.toBuffer('image/png').toString('base64');
const banner = createCanvas(458, 196), bn = banner.getContext('2d'); bn.fillStyle = '#0000ff'; bn.fillRect(0, 0, 458, 196);
const BLUE = banner.toBuffer('image/png').toString('base64');
fs.writeFileSync(path.join(pdir, 'app.mjs'), `
import { Plugin } from './deck-plugin.mjs';
const log = (e) => (b) => console.log([e, b.key, b.controller].filter((x) => x !== undefined).join(' '));
new Plugin()
  .action('tecla', { onAdd: (b) => { log('ADD')(b); b.set({ image: 'data:image/png;base64,${RED}' }); }, onDown: log('DOWN'), onUp: log('UP'), onPress: log('PRESS') })
  .action('larga', { onAdd: (b) => { b.set({ image: 'data:image/png;base64,${BLUE}' }); } });
`);

const esp = new Store(path.join(process.env.DECK_DATA!, 'config.json'), path.join(process.env.DECK_DATA!, 'settings.json'));
fs.mkdirSync(process.env.DECK_DATA!, { recursive: true }); esp.save();
const workspaces = new Workspaces({ store: esp, profiles: new Profiles(esp) });
const host = new PluginHost(esp, workspaces);
const logOf = (): string[] => host.list().find((p) => p.uuid === ID)!.log;

async function main() {
  check(await host.start(), 'host sobe');
  const store = workspaces.ensureD200().store, pid = store.cfg.current;
  let refused = false; try { host.assign(pid, 1, ID, ID + '.knob'); } catch { refused = true; }
  check(refused && !store.cfg.pages[0]!.buttons[1]!.action, 'ação só de knob é recusada no D200');
  host.assign(pid, 0, ID, ID + '.tecla'); host.assign(pid, 19, ID, ID + '.tecla');
  for (let t = 0; t < 160 && logOf().filter((l) => l.startsWith('ADD')).length < 2; t++) await sleep(50);
  check(logOf().includes('ADD 0_0 Keypad') && logOf().includes('ADD 3_2 Keypad'), 'posições "coluna_linha", sempre como tecla (Keypad)', logOf().join('|'));
  // ícone quadrado pequeno (72 px): ocupa a altura toda da tecla e fica centrado, sem esticar, na janela larga
  const px = async (slot: number, x: number, y: number) => { const cv = await renderSurface(store, pid, slot); return { size: `${cv.width}x${cv.height}`, rgb: Array.from(cv.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3)).join() }; };
  for (let t = 0; t < 100 && (await px(19, 229, 10)).rgb !== '255,0,0'; t++) await sleep(50);
  const key = await px(0, 3, 3), wide = await px(19, 229, 10), side = await px(19, 100, 10);
  check(key.size === '196x196' && key.rgb === '255,0,0', 'ícone do plugin preenche a tecla de 196x196', JSON.stringify(key));
  check(wide.size === '458x196' && wide.rgb === '255,0,0' && side.rgb === '22,22,26', 'janela larga: ícone centrado sobre o fundo, sem esticar', JSON.stringify([wide, side]));
  // imagem larga (458x196): preenche a janela larga de ponta a ponta e mantém a proporção numa tecla quadrada
  host.assign(pid, 2, ID, ID + '.larga');
  const pWide = store.cfg.next_id++;
  store.cfg.pages.push({ id: pWide, name: 'Larga', buttons: Array.from({ length: 24 }, () => ({ label: '', action: null, color: null, image: null, imgrev: 1 })) });
  host.assign(pWide, 19, ID, ID + '.larga');
  const pxOn = async (page: number, slot: number, x: number, y: number) => { const cv = await renderSurface(store, page, slot); return { size: `${cv.width}x${cv.height}`, rgb: Array.from(cv.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3)).join() }; };
  for (let t = 0; t < 100 && (await pxOn(pWide, 19, 20, 10)).rgb !== '0,0,255'; t++) await sleep(50);
  const wFull = await pxOn(pWide, 19, 20, 10), wMid = await pxOn(pWide, 19, 229, 10), sqMid = await pxOn(pid, 2, 10, 98), sqTop = await pxOn(pid, 2, 10, 10);
  check(wFull.size === '458x196' && wFull.rgb === '0,0,255' && wMid.rgb === '0,0,255', 'janela larga: imagem larga (458x196) preenche toda a largura sem comprimir', JSON.stringify([wFull, wMid]));
  check(sqMid.size === '196x196' && sqMid.rgb === '0,0,255' && sqTop.rgb === '22,22,26', 'tecla quadrada: imagem larga mantém proporção (centrada na vertical)', JSON.stringify([sqMid, sqTop]));
  const pi = new URL(host.piUrl(pid, 19)!.url, 'http://x');
  check(pi.searchParams.get('key') === '3_2', 'tela de configuração da janela larga abre com a posição dela', pi.search);
  const from = logOf().length;
  host.pluginKey(pid, 19, true); host.pluginKey(pid, 19, false); await host.pluginPress(pid, 19); await sleep(300);
  const got = logOf().slice(from).filter((l) => !/^(ADD|ACTIVE)/.test(l));
  check(JSON.stringify(got) === JSON.stringify(['DOWN 3_2 Keypad', 'PRESS 3_2 Keypad', 'UP 3_2 Keypad']), 'keydown, um run só, keyup', JSON.stringify(got));

  // plugin na barra fixa (embaixo, slot 16): aparece com "0_2 Keypad" e continua ativo ao trocar de página
  store.setDock('bottom');
  const dpid = store.dockPage()!.id, p2 = store.cfg.next_id++;
  store.cfg.pages.push({ id: p2, name: 'Dois', buttons: Array.from({ length: 24 }, () => ({ label: '', action: null, color: null, image: null, imgrev: 1 })) });
  host.assign(dpid, 16, ID, ID + '.tecla');
  for (let t = 0; t < 100 && !logOf().includes('ADD 0_2 Keypad'); t++) await sleep(50);
  store.switchTo(p2); await sleep(150);
  const fromDock = logOf().length;
  host.pluginKey(dpid, 16, true); host.pluginKey(dpid, 16, false); await host.pluginPress(dpid, 16); await sleep(300);
  const gotDock = logOf().slice(fromDock).filter((l) => !/^(ADD|ACTIVE)/.test(l));
  check(JSON.stringify(gotDock) === JSON.stringify(['DOWN 0_2 Keypad', 'PRESS 0_2 Keypad', 'UP 0_2 Keypad']), 'plugin na barra fixa funciona em outra página', JSON.stringify(gotDock));
  store.setDock(null); store.switchTo(pid);

  // recarregar relê os manifestos com o processo no ar: o serviço tem de voltar, mais de uma vez
  const count = () => logOf().filter((l) => l === 'ADD 0_0 Keypad').length;
  const info = () => host.list().find((p) => p.uuid === ID)!;
  for (const vez of ['primeira', 'segunda']) {
    const before = count();
    host.reloadPlugin(ID);
    for (let t = 0; t < 120 && !(count() > before && info().ready); t++) await sleep(50);
    check(count() > before && info().running && info().ready, `recarga (${vez}): o serviço volta`, JSON.stringify({ running: info().running, ready: info().ready }));
  }
  host.stop(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });   // no Windows o plugin encerrando ainda segura a pasta por um instante
  console.log(`\n${'='.repeat(60)}\n${checks} verificações, ${fails.length} falha(s)`); process.exit(fails.length ? 1 : 0);
}
main().catch((e) => { console.error(e); host.stop(); process.exit(1); });
