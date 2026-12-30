// Modelo de dados do N4 (layout.ts, config.ts, settings.ts, profiles.ts, workspaces.ts). Pasta temporária, sem servidor e sem hardware.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-n4m-'));
Object.assign(process.env, { DECK_DATA: TMP, DECK_CACHE: path.join(TMP, 'cache'), DECK_DRYRUN: '1', DECK_NOHID: '1' });
delete process.env.DECK_DEFAULT_NAMES;
const { Store, loadCfg, rebaseIds, emptyButton } = await import('../src/config.ts');
const { Profiles, adaptConfig } = await import('../src/profiles.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { CTL, TOTAL_SLOTS, N4, controlOf, slotsOf, keySlot, staleDefaultName } = await import('../src/layout.ts');
const { N4_SETTINGS, parseSettings } = await import('../src/settings.ts');
const { exportBackup, parseBackup } = await import('../src/backup.ts');
const { getLang } = await import('../src/i18n.ts');
const { UPLOADS } = await import('../src/env.ts');

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const png = (name: string) => { fs.mkdirSync(UPLOADS, { recursive: true }); fs.writeFileSync(path.join(UPLOADS, name), 'x'); return name; };

console.log('== slots');
const all = slotsOf(N4);
check(all.length === 10 + 4 * 3 + 2 && new Set(all).size === all.length && all.every((s) => s < TOTAL_SLOTS), '24 slots válidos e distintos');
check(keySlot(7) === 10 && controlOf(10).kind === 'key' && controlOf(10).i === 7, 'tecla 7 = slot 10');
check(controlOf(CTL.zone + 3).kind === 'zone' && controlOf(CTL.swipe + 1).i === 1 && controlOf(CTL.dialPress).kind === 'dialPress', 'controlOf dos controles');

{ const mudo = { ...emptyButton(), label: 'Mute', action: { type: 'media', key: 'mute' } };   // nome padrão criado em inglês
  check(staleDefaultName(CTL.dialPress, mudo, { type: 'media', key: 'next' }) && staleDefaultName(CTL.dialPress, mudo, null) && !staleDefaultName(CTL.dialPress, mudo, { type: 'media', key: 'mute' }) && !staleDefaultName(0, mudo, null), 'nome de fábrica só sai quando a ação muda'); }

console.log('== ESP sem mudanças');
const esp = new Store(path.join(TMP, 'config.json'), path.join(TMP, 'settings.json'));
esp.save();
check(esp.cfg.current === 1 && esp.cfg.next_id === 2 && esp.cfg.pages[0]!.buttons.length === 16 && esp.pageLen === 16, 'config nova do ESP: página 1, 16 slots');
check(esp.cfg.pages[0]!.buttons.every((b) => !b.action && !b.label), 'sem controles padrão no ESP');
check(!esp.validSlot(CTL.dial) && !esp.validSlot(16) && esp.validSlot(15) && esp.viewRev.length === 48, 'ESP não aceita slots de controle');

console.log('== workspaces');
const profiles = new Profiles(esp);
const wsp = new Workspaces({ store: esp, profiles });
check(!wsp.has('n4') && wsp.get('n4').id === 'esp' && !fs.existsSync(path.join(TMP, 'n4')), 'sem N4: nada é criado');
esp.setSettings({ ...esp.settings, lang: 'en' });
const n4 = wsp.ensureN4(), s = n4.store;
check(getLang() === 'en', 'criar o Store do N4 não troca o idioma do app');
esp.setSettings({ ...esp.settings, lang: 'pt' });
check(s.cfg.current === 10001 && s.cfg.pages[0]!.id === 10001 && s.cfg.next_id === 10002, 'ids de página a partir de 10001');
const pg = s.cfg.pages[0]!;
check(pg.buttons.length === TOTAL_SLOTS && pg.buttons[CTL.dial]!.action?.mode === 'volume' && pg.buttons[CTL.dial + 3]!.action?.mode === 'pages' && pg.buttons[CTL.dialPress + 3]!.action?.op === 'home', 'controles padrão na primeira página');
check(s.geom.cols === 5 && s.geom.rows === 2 && s.geom.count === 10 && s.geom.w === 112 && s.geom.h === 112 && s.geom.top === 0 && s.slots === 16, 'geometria fixa 5x2 de 112x112');
check(s.boxOf(10001, 0).w === 112 && s.boxOf(10001, CTL.zone).w === 176 && s.boxOf(10001, CTL.dial).h === 112, 'boxOf por tipo de controle');
check(typeof parseSettings({ cols: 4 }, s.settings) === 'string' && typeof parseSettings({ font: 12, cols: 5 }, s.settings) === 'object', 'grade fixa; fonte muda');
check(s.tiles(10001).map((t) => t.slot).join() === '0,1,2,3,4,8,9,10,11,12', 'as 10 teclas na ordem');
check(s.merge(10001, 0, 2, 1) !== null, 'não junta botões');
s.settings.font = 12; s.save();

console.log('== salvar e carregar');
pg.buttons[CTL.zone + 2] = { ...emptyButton(), label: 'faixa', action: { type: 'text', text: 'z' } };
pg.buttons[CTL.swipe] = { ...emptyButton(), label: 'deslizar' };
pg.buttons[0]!.image = png('p10001_b0_1.png'); s.save();
const again = loadCfg(path.join(TMP, 'n4', 'config.json'), s.slots, { layout: N4, idBase: 10000 });
check(again.pages[0]!.buttons.length === TOTAL_SLOTS && again.pages[0]!.buttons[CTL.zone + 2]!.label === 'faixa' && again.pages[0]!.buttons[CTL.swipe]!.label === 'deslizar', 'controles sobrevivem ao recarregar');
s.cfg.pages.push({ id: s.cfg.next_id++, name: 'curta', buttons: [emptyButton()] }); s.save();
check(s.cfg.pages[1]!.buttons.length === TOTAL_SLOTS, 'página criada curta é completada ao salvar');
s.setDock('bottom');
check(s.dockPage()!.buttons.length === TOTAL_SLOTS && s.dockCells().length === 5, 'barra fixa = linha de baixo (5 teclas)');
s.setDock(null); s.cfg.pages.splice(1); s.save();
check(new Workspaces({ store: esp, profiles }).has('n4'), 'N4 já configurado é carregado ao iniciar');

console.log('== trocar controles');
let r = s.swapControls(10001, CTL.dial, CTL.dial + 3);
check('slots' in r && r.slots.length === 6 && pg.buttons[CTL.dial]!.action?.mode === 'pages' && pg.buttons[CTL.dialPress]!.action?.op === 'home' && pg.buttons[CTL.zone]!.label === '', 'knob leva junto aperto e faixa');
s.swapControls(10001, CTL.dial, CTL.dial + 3);
check('erro' in s.swapControls(10001, 0, CTL.dial) && 'erro' in s.swapControls(10001, CTL.dialPress, CTL.zone) && 'erro' in s.swapControls(10001, 0, 5), 'não mistura tipos');
check('slots' in s.swapControls(10001, CTL.zone + 2, 1) && pg.buttons[1]!.label === 'faixa', 'tecla <-> trecho da faixa');
s.swapControls(10001, CTL.zone + 2, 1);

console.log('== perfis e encaixe');
const id = n4.profiles.createEmpty('vazio', s.settings.screen), made = n4.profiles.read(id);
check(made.cfg.current === 10001 && made.cfg.pages[0]!.buttons[CTL.dial]!.action?.mode === 'volume' && made.settings.model === 'n4pro' && made.settings.cols === 5, 'perfil novo do N4 com ids e controles');
const copy = n4.profiles.copyFor('main', s.settings.screen, 'cópia');
check('id' in copy && n4.profiles.read(copy.id).cfg.pages[0]!.buttons[CTL.zone + 2]!.label === 'faixa', 'cópia de perfil mantém os controles');
n4.profiles.activate(id); check(s.cfg.pages[0]!.buttons.length === TOTAL_SLOTS && s.geom.count === 10 && s.settings.model === 'n4pro', 'trocar de perfil mantém o layout');
n4.profiles.activate('main');
const moved = structuredClone(s.cfg); moved.pages[0]!.buttons[20] = { ...emptyButton(), label: 'fora' };
const ad = adaptConfig(moved, N4_SETTINGS);
check('cfg' in ad && ad.cfg.pages[0]!.buttons.length === TOTAL_SLOTS && ad.cfg.pages[0]!.buttons[CTL.zone + 2]!.label === 'faixa' && ad.cfg.pages[0]!.buttons.slice(0, 48).some((b) => b.label === 'fora'), 'encaixe na grade não mexe nos controles');

console.log('== imagens compartilhadas');
const b = esp.cfg.pages[0]!.buttons[0]!; b.image = png('p1_b0_1.png'); esp.save();
check(profiles.usedImages().has('p10001_b0_1.png') && n4.profiles.usedImages().has('p1_b0_1.png') && !profiles.ownImages().has('p10001_b0_1.png'), 'a limpeza enxerga as imagens do outro aparelho');

console.log('== backup e ids');
const bk = JSON.parse(JSON.stringify(exportBackup(s, false)));
const parsed = parseBackup(bk, s.slots, N4);
check(parsed.cfg.pages[0]!.buttons.length === TOTAL_SLOTS && parsed.cfg.pages[0]!.buttons[CTL.zone + 2]!.label === 'faixa', 'backup do N4 guarda os controles');
check(!rebaseIds(parsed.cfg, parsed.files, 10000) && parsed.cfg.current === 10001, 'ids já na faixa: nada muda');
const toEsp = parseBackup(bk, esp.slots);
check(rebaseIds(toEsp.cfg, toEsp.files, 0) && toEsp.cfg.current === 1 && toEsp.cfg.next_id === 2 && toEsp.cfg.pages[0]!.buttons.length === 48 && Object.keys(toEsp.files)[0]!.startsWith('p1_b0_'), 'backup do N4 no ESP: renumera e descarta controles');
const toN4 = parseBackup(JSON.parse(JSON.stringify(exportBackup(esp, false))), s.slots, N4);
toN4.cfg.pages[0]!.buttons[2]!.action = { type: 'page', op: 'goto', page: 1 };
check(rebaseIds(toN4.cfg, toN4.files, 10000) && toN4.cfg.pages[0]!.id === 10001 && toN4.cfg.pages[0]!.buttons[2]!.action?.page === 10001 && toN4.cfg.pages[0]!.buttons[0]!.image!.startsWith('p10001_b0_'), 'backup do ESP no N4: ids, destinos e imagens');

console.log('== ajustes do aparelho');
check(n4.display!.set({ led: 30 }) && n4.display!.get().led === 30 && !n4.display!.set({ brightness: 500 }) && !n4.display!.set({}), 'valida e guarda brilho/LED/repouso');
check(JSON.parse(fs.readFileSync(path.join(TMP, 'n4', 'display.json'), 'utf8')).led === 30, 'persiste em n4/display.json');
check(!esp.cfg.pages.some((p) => p.buttons.length > 48), 'ESP continua sem slots de controle');

fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
console.log('\n' + '='.repeat(60) + `\n${checks} verificações, ${fails.length} falha(s)`); process.exit(fails.length ? 1 : 0);
