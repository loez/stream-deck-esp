// Modelo de dados do D200 (layout.ts, settings.ts, config.ts, profiles.ts, blocks.ts, backup.ts, workspaces.ts). Pasta temporária, sem servidor e sem hardware.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-d2m-'));
Object.assign(process.env, { DECK_DATA: TMP, DECK_CACHE: path.join(TMP, 'cache'), DECK_DRYRUN: '1', DECK_NOHID: '1' });
delete process.env.DECK_DEFAULT_NAMES;
const { Store, emptyButton, rebaseIds, loadCfg } = await import('../src/config.ts');
const { Profiles, adaptConfig } = await import('../src/profiles.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { D200, slotsOf, hasKnobs, d200Slot } = await import('../src/layout.ts');
const { D200_SETTINGS } = await import('../src/settings.ts');
const { insertBlock, buildPage, pack, packKeys, templatesFor, blocksFor } = await import('../src/blocks.ts');
const { exportBackup, parseBackup } = await import('../src/backup.ts');

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const used = (b: any) => !!(b.action || b.label || b.image || b.color);

console.log('== slots e workspace');
const all = slotsOf(D200);
check(all.length === 14 && all.includes(19) && !all.includes(20) && d200Slot(13) === 19 && !hasKnobs(D200), '14 slots; 13 = janela larga (slot 19); sem knobs');
const esp = new Store(path.join(TMP, 'config.json'), path.join(TMP, 'settings.json')); esp.save();
const espBefore = fs.readFileSync(path.join(TMP, 'config.json'), 'utf8');
const wsp = new Workspaces({ store: esp, profiles: new Profiles(esp) });
check(!wsp.has('d200') && !fs.existsSync(path.join(TMP, 'd200')), 'sem D200: nada é criado');
const ws = wsp.ensureD200(), s = ws.store, first = s.cfg.pages[0]!;
check(s.cfg.current === 20001 && s.cfg.next_id === 20002 && first.buttons.length === 24 && first.buttons.every((b) => !used(b)), 'ids a partir de 20001; página vazia de 24 slots');
check(s.geom.count === 14 && s.geom.w === 196 && s.boxOf(20001, 0).w === 196 && s.boxOf(20001, 19).w === 458 && s.boxOf(20001, 19).h === 196, 'teclas 196x196, janela larga 458x196');
check(all.every((i) => s.validSlot(i)) && !s.validSlot(20) && !s.validSlot(5) && !s.validSlot(24) && !s.validSlot(48), 'só os 14 slots são válidos');
check(s.tiles(20001).map((t) => t.slot).join() === all.join() && s.boardSource(13)?.slot === 19 && s.boardSource(14) === null, 'tiles na ordem das teclas');
check(s.merge(20001, 0, 2, 1) !== null && 'erro' in s.swapControls(20001, 0, 1), 'não junta nem troca controles');
// barra fixa no D200: embaixo (16, 17, 18 e 19 = janela larga), em cima (0..4) e à esquerda (0, 8, 16); à direita não existe
s.setDock('bottom');
const dp = s.dockPage()!;
check(!!dp && s.dockCells().map((c) => `${c.k}:${c.slot}`).join() === '10:16,11:17,12:18,13:19' && s.boardTiles(20001).length === 14, 'barra fixa embaixo: 3 teclas + janela larga (slots 16..19)');
check(s.boardSource(13)?.pid === dp.id && s.boardSource(13)?.slot === 19 && s.boxOf(dp.id, 19).w === 458 && s.boxOf(dp.id, 16).w === 196, 'janela larga na barra fixa mantém 458x196');
s.setDock('bottom', false);
check(s.cfg.dock?.wide === false && s.dockCells().map((c) => `${c.k}:${c.slot}`).join() === '10:16,11:17,12:18' && s.boardTiles(20001).length === 14 && s.boardSource(13)?.pid === 20001 && s.boardSource(13)?.slot === 19, 'barra fixa embaixo (só as 3 teclas): janela larga fica livre na página');
s.setDock('top');
check(s.dockCells().map((c) => `${c.k}:${c.slot}`).join() === '0:0,1:1,2:2,3:3,4:4' && s.boardTiles(20001).length === 14, 'barra fixa em cima: 5 teclas (slots 0..4)');
s.setDock('left');
check(s.dockCells().map((c) => `${c.k}:${c.slot}`).join() === '0:0,5:8,10:16' && s.boardTiles(20001).length === 14, 'barra fixa à esquerda: 3 teclas (slots 0, 8, 16)');
s.setDock('right');
check(s.cfg.dock?.pos === 'left', 'barra fixa à direita é recusada no D200');
// loadCfg descarta barra fixa à direita se vier de um config corrompido
const badCfg = path.join(TMP, 'd200-right.json');
fs.writeFileSync(badCfg, JSON.stringify({ ...s.cfg, dock: { id: dp.id, pos: 'right' } }));
check(!loadCfg(badCfg, s.slots, { layout: D200, idBase: s.idBase }).dock, 'loadCfg ignora barra à direita no D200');
s.setDock(null); s.cfg.pages.splice(1); s.save();
check(new Workspaces({ store: esp, profiles: new Profiles(esp) }).has('d200'), 'D200 já configurado é carregado ao iniciar');

console.log('== nada vai para o slot 20');
check('erro' in insertBlock(s, 20001, 20, 'clock'), 'bloco pronto no slot 20: recusado');
check('slots' in insertBlock(s, 20001, 19, 'clock') && first.buttons[19]!.action?.kind === 'clock', 'bloco pronto na janela larga');
first.buttons[19] = emptyButton();
check(templatesFor(D200).length === 1 && templatesFor(D200)[0]!.id === 'd200-dashboard' && blocksFor(D200).every((b) => b.sizes.every(([c, r]) => c === 1 && r === 1)), 'modelo próprio e blocos de 1x1');
const made = buildPage(s, 'Painel', (pg) => pack(s, pg, [{ id: 'd200-panel' }])).page;
check(made.buttons[19]!.action?.kind === 'clock' && made.buttons[18]!.action?.op === 'home' && !used(made.buttons[20]), 'painel: relógio na janela larga, Início na última tecla');
const many = buildPage(s, 'Atalhos', (pg) => packKeys(s, pg, Array.from({ length: 16 }, (_, i) => ({ label: 'k' + i, keys: 'cmd+a' })))).page;
check(many.buttons[18]!.action?.op === 'home' && used(many.buttons[19]) && !used(many.buttons[20]), 'página cheia continua com saída e sem o slot 20');
const big = structuredClone(s.cfg);
for (const i of [20, 22]) big.pages[0]!.buttons[i] = { ...emptyButton(), label: 'fora' + i, span: { c: 2, r: 2 } };
big.pages[0]!.bg = { file: 'x.jpg' }; big.dock = { id: 9, pos: 'right' };
const ad = adaptConfig(big, D200_SETTINGS);
check('cfg' in ad && !used(ad.cfg.pages[0]!.buttons[20]) && ad.cfg.pages[0]!.buttons.slice(0, 20).filter((b) => b.label.startsWith('fora')).length === 2 && !ad.cfg.dock && !ad.cfg.pages[0]!.bg && ad.cfg.pages[0]!.buttons.every((b) => !b.span), 'encaixe: reposiciona, tira barra à direita, fundo e botão juntado');
// painel com barra fixa embaixo (linha toda) não escreve sob a barra; só as 3 teclas libera a janela larga para o relógio
s.setDock('bottom');
const panelDock = buildPage(s, 'Painel', (pg) => pack(s, pg, [{ id: 'd200-panel' }])).page;
check(!used(panelDock.buttons[18]) && !used(panelDock.buttons[19]) && used(panelDock.buttons[0]), 'painel com barra embaixo respeita a linha da barra');
s.setDock('bottom', false);
const panelDock3 = buildPage(s, 'Painel3', (pg) => pack(s, pg, [{ id: 'd200-panel' }])).page;
check(!used(panelDock3.buttons[18]) && panelDock3.buttons[19]!.action?.kind === 'clock', 'painel com barra embaixo (só 3 teclas) coloca relógio na janela larga');
s.setDock('bottom');
// encaixe preserva a barra fixa válida do D200 e remapeia barra embaixo vinda do ESP (slots 0..3 -> 16..19)
const d2dock = structuredClone(s.cfg);
d2dock.pages.find((p) => p.dock)!.buttons[19] = { ...emptyButton(), label: 'relogio' };
const adKeep = adaptConfig(d2dock, D200_SETTINGS);
check('cfg' in adKeep && adKeep.cfg.dock?.pos === 'bottom' && adKeep.cfg.pages.find((p) => p.dock)!.buttons[19]!.label === 'relogio' && adKeep.moved === 0, 'encaixe: preserva barra fixa do D200 sem mover');
const espDock = structuredClone(s.cfg);
const espDp = espDock.pages.find((p) => p.dock)!;
espDp.buttons = espDp.buttons.map(() => emptyButton());   // barra de ESP: só a linha 0
espDp.buttons[0] = { ...emptyButton(), label: 'd0' }; espDp.buttons[1] = { ...emptyButton(), label: 'd1' }; espDp.buttons[2] = { ...emptyButton(), label: 'd2' }; espDp.buttons[3] = { ...emptyButton(), label: 'd3' };
const adMap = adaptConfig(espDock, D200_SETTINGS);
check('cfg' in adMap && adMap.cfg.dock?.pos === 'bottom' && [16, 17, 18, 19].map((i) => adMap.cfg.pages.find((p) => p.dock)!.buttons[i]!.label).join() === 'd0,d1,d2,d3', 'encaixe: barra embaixo do ESP (0..3) vai para 16..19 no D200');
s.setDock(null); s.cfg.pages.splice(1); s.save();

console.log('== barra fixa: saída, conteúdo acompanha, backup idêntico');
{
  s.setDock('bottom');
  const home = () => s.dockCells().filter((c) => s.getButton(s.dockPage()!.id, c.slot)?.action?.op === 'home').length;
  const contents = () => s.dockCells().map((c) => { const b = s.getButton(s.dockPage()!.id, c.slot)!; return b.label || (b.action ? 'home' : '-'); }).join();
  check(home() === 1 && s.dockPage()!.buttons[16]!.action?.op === 'home', 'ligar a barra já dá uma saída (Início)');
  s.dockPage()!.buttons[17] = { ...emptyButton(), label: 'a' }; s.dockPage()!.buttons[19] = { ...emptyButton(), label: 'w' };
  s.setDock('top'); check(contents() === 'home,a,-,-,-', 'o conteúdo das teclas acompanha para cima', contents());
  s.setDock('left'); check(contents() === 'home,a,-', 'e para a esquerda', contents());
  s.setDock('bottom'); check(contents() === 'home,a,-,w', 'e de volta, com o da janela larga no lugar', contents());
  s.setDock('bottom', false);
  check(contents() === 'home,a,-' && s.boardSource(13)?.pid === s.cfg.current, 'só as 3 teclas: conteúdo fica nas teclas e a janela larga é da página', contents());
  const keys = adaptConfig(s.cfg, D200_SETTINGS, D200_SETTINGS);
  check('cfg' in keys && keys.moved === 0 && keys.cfg.dock?.wide === false && keys.cfg.pages.find((p) => p.dock)!.buttons[19]!.label === 'w', 'backup com só as 3 teclas volta idêntico (o da janela larga continua guardado)');
  s.setDock('bottom'); check(contents() === 'home,a,-,w', 'de volta à linha toda, o da janela larga reaparece', contents());
  const pg = s.cfg.pages[0]!; for (let k = 0; k < 14; k++) pg.buttons[d200Slot(k)] = { ...emptyButton(), label: 'k' + k };
  const same = adaptConfig(s.cfg, D200_SETTINGS, D200_SETTINGS);
  check('cfg' in same && same.moved === 0 && JSON.stringify(same.cfg.pages) === JSON.stringify(s.cfg.pages), 'backup do próprio D200 (página cheia sob a barra) volta idêntico');
  s.setDock(null); s.cfg.pages.splice(1); s.cfg.current = s.cfg.pages[0]!.id; pg.buttons = pg.buttons.map(() => emptyButton()); s.save();
}

console.log('== perfis e backup');
const id = ws.profiles.createEmpty('vazio', s.settings.screen), e = ws.profiles.read(id);
check(e.cfg.current === 20001 && e.settings.model === 'd200' && e.settings.rows === 3 && e.cfg.pages[0]!.buttons.length === 24, 'perfil novo do D200');
esp.cfg.pages[0]!.buttons[0] = { ...emptyButton(), label: 'slide', action: { type: 'slider', mode: 'volume' } };
const bk = JSON.parse(JSON.stringify(exportBackup(esp, false)));
const p = parseBackup(bk, s.slots, D200); rebaseIds(p.cfg, p.files, s.idBase);
check(p.cfg.current === 20001 && p.cfg.pages[0]!.buttons.length === 24 && p.cfg.pages[0]!.buttons[0]!.action === null, 'backup do ESP no D200: renumera e tira o deslizante');
esp.cfg.pages[0]!.buttons[0] = emptyButton(); esp.save();
check(fs.readFileSync(path.join(TMP, 'config.json'), 'utf8') === espBefore, 'config do ESP intacta');

fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
console.log('\n' + '='.repeat(60) + `\n${checks} verificações, ${fails.length} falha(s)`); process.exit(fails.length ? 1 : 0);
