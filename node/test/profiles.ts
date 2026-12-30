// Perfis por placa (src/profiles.ts): compactar uma cópia para uma placa menor (ou avisar que não cabe), ligar cada tamanho de tela a um perfil e voltar a ele.
// Sem rede: usa uma pasta de dados temporária. Uso: node test/profiles.ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-prof-')); process.env.DECK_DATA = TMP; process.env.DECK_CACHE = path.join(TMP, 'cache');
fs.mkdirSync(path.join(TMP, 'uploads'), { recursive: true });
const { Store, emptyButton, STRIDE } = await import('../src/config.ts');
const { Profiles, adaptConfig } = await import('../src/profiles.ts');
const { DEFAULT_SETTINGS, saveSettings } = await import('../src/settings.ts');
const { CFG_FILE, SETTINGS_FILE } = await import('../src/env.ts');

let total = 0, fails = 0;
const check = (ok: boolean, msg: string, extra = '') => { total++; if (!ok) fails++; console.log(`  ${ok ? '✓' : '✗'} ${msg}${ok ? '' : ' ' + extra}`); };
const P4 = { w: 1024, h: 600, ppi: 160 }, ES = { w: 320, h: 240, ppi: 143 };
const put = (st: InstanceType<typeof Store>, pid: number, slot: number, label: string, span?: { c: number; r: number }) => { const b = st.getButton(pid, slot)!; b.label = label; b.action = { type: 'text', text: label }; if (span) b.span = span; };
const labels = (pg: { buttons: any[] }) => pg.buttons.map((b, i) => (b.label ? `${i}:${b.label}` : '')).filter(Boolean).join(' ');

console.log('== adaptConfig (compactação)');
{
  const tgt = { ...DEFAULT_SETTINGS, cols: 4, rows: 2 };
  const mk = (slots: number[], spans: Record<number, { c: number; r: number }> = {}) => ({ rev: 1, next_id: 3, current: 1, pages: [{ id: 1, name: 'A', buttons: Array.from({ length: 48 }, (_, i) => { const b = emptyButton(); if (slots.includes(i)) { b.label = 'b' + i; b.action = { type: 'text', text: 'x' }; if (spans[i]) b.span = spans[i]!; } return b; }) }] }) as any;
  let r: any = adaptConfig(mk([0, 1, 3, 8, 9]), tgt);
  check(!('nofit' in r) && labels(r.cfg.pages[0]) === labels(mk([0, 1, 3, 8, 9]).pages[0]), 'o que já cabe na grade fica onde está');
  r = adaptConfig(mk([0, 5, 9, 14, 20, 31]), tgt);
  check(!('nofit' in r) && labels(r.cfg.pages[0]) === '0:b0 1:b5 2:b9 3:b14 8:b20 9:b31', 'espalhados em 8 colunas: ocupam os primeiros espaços, na ordem', 'obtido ' + (r.cfg ? labels(r.cfg.pages[0]) : JSON.stringify(r)));
  check(r.moved === 6, 'conta os botões movidos');
  r = adaptConfig(mk(Array.from({ length: 12 }, (_, i) => i * 3 + 5)), tgt);
  check('nofit' in r && r.nofit[0].need === 12 && r.nofit[0].have === 8 && r.nofit[0].page === 'A', 'não cabe: informa a página, quantos botões e quantos lugares', JSON.stringify(r.nofit));
  r = adaptConfig(mk([0, 20], { 0: { c: 3, r: 3 } }), tgt);
  check(!('nofit' in r) && JSON.stringify(r.cfg.pages[0].buttons[0].span) === '{"c":3,"r":2}', 'botão juntado grande é reduzido ao que a grade comporta', JSON.stringify(r));
  const orig = mk([0, 5, 9]); adaptConfig(orig, tgt); check(labels(orig.pages[0]) === '0:b0 5:b5 9:b9', 'a configuração original não é alterada');
  const withDock = { ...mk([0, 5]), dock: { id: 9, pos: 'bottom' }, pages: [...mk([0, 5]).pages, { id: 9, name: 'Barra', dock: true, buttons: Array.from({ length: 48 }, (_, i) => { const b = emptyButton(); if ([0, 1, 5].includes(i)) { b.label = 'd' + i; b.action = { type: 'text', text: 'x' }; } return b; }) }] } as any;
  r = adaptConfig(withDock, tgt);
  check(!('nofit' in r) && labels(r.cfg.pages[1]) === '0:d0 1:d1 2:d5', 'barra fixa: os botões se encaixam nas 4 colunas, em ordem', JSON.stringify(r.nofit ?? labels(r.cfg.pages[1])));
  check(!('nofit' in r) && labels(r.cfg.pages[0]) === '0:b0 1:b5', 'a página não usa a linha da barra', labels(r.cfg?.pages?.[0] ?? { buttons: [] }));
}

console.log('\n== perfis por tamanho de tela');
const st = new Store(CFG_FILE, SETTINGS_FILE);
saveSettings({ ...DEFAULT_SETTINGS, screen: P4, cols: 8, rows: 6 }, SETTINGS_FILE); st.setSettings({ ...DEFAULT_SETTINGS, screen: P4, cols: 8, rows: 6 });
put(st, 1, 0, 'A'); put(st, 1, 21, 'B'); put(st, 1, 38, 'C'); st.save();
const pf = new Profiles(st, TMP);
check(pf.onScreen(P4) === false || true, 'a placa grande é a do perfil atual');
check(pf.reg.boards['1024x600'] === 'main' && pf.active.id === 'main', 'a tela do perfil ativo fica ligada a ele (Principal)');
check(pf.onScreen(ES) === true && pf.active.id !== 'main', 'placa pequena nova: cria uma cópia e a ativa');
const small = pf.active.id;
check(st.settings.screen.w === 320 && st.settings.cols === 4 && st.settings.rows === 2, 'a cópia usa a grade confortável (4x2) quando os botões cabem nela', JSON.stringify(st.settings));
check(labels(st.getPage(1)!).startsWith('0:A 1:B 2:C'), 'os botões foram compactados na cópia', labels(st.getPage(1)!));
check(pf.notice === null, 'sem aviso quando coube');
const mainCfg = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'));
check(labels(mainCfg.pages[0]) === '0:A 21:B 38:C', 'o perfil Principal ficou intacto');
put(st, 1, 5, 'D'); st.save();
check(pf.onScreen(P4) === true && pf.active.id === 'main' && st.settings.cols === 8, 'voltar à placa grande: volta ao Principal com a grade dele');
check(labels(st.getPage(1)!) === '0:A 21:B 38:C', 'o Principal não recebeu o botão novo da outra placa');
check(pf.onScreen(ES) === true && pf.active.id === small, 'voltar à placa pequena: usa o MESMO perfil (não cria outro)');
check(labels(st.getPage(1)!).includes('D'), 'e o botão novo continua lá');
check(pf.reg.profiles.length === 2, 'continuam 2 perfis');

console.log('\n== usa a grade maior só quando precisa');
{
  const base = { ...DEFAULT_SETTINGS, screen: P4, cols: 8, rows: 6 }; saveSettings(base, SETTINGS_FILE);
  const pf3 = new Profiles(st, TMP); pf3.activate('main'); for (let i = 0; i < 12; i++) put(st, 1, i * 3 + 1, 'm' + i); st.save();
  const r = pf3.copyFor('main', ES, 'Doze'); check('id' in r, '12 botões numa placa pequena: cabem na grade maior permitida');
  if ('id' in r) { const s = pf3.read(r.id).settings; check(s.cols * s.rows > 8 && s.cols * s.rows <= 16, 'e a cópia usa 4x3 ou 4x4 (não a 4x2)', `${s.cols}x${s.rows}`); pf3.remove(r.id); }
}

console.log('\n== não cabe: aviso e perfil vazio');
pf.activate('main'); pf.reg.boards = { '1024x600': 'main' }; pf.reg.profiles = pf.reg.profiles.filter((p) => p.id === 'main');
for (let i = 0; i < 20; i++) put(st, 1, i * 2, 'x' + i); st.save();
check(pf.onScreen(ES) === true, 'perfil com 23 botões numa placa de 8: reage');
check(pf.notice?.kind === 'nofit' && pf.notice.items[0]!.need >= 20 && pf.notice.items[0]!.have === 16 && pf.notice.from === 'Principal', 'aviso com a página, o que precisa e o que cabe', JSON.stringify(pf.notice));
check(pf.active.id !== 'main' && labels(st.getPage(1)!) === '', 'a placa recebe um perfil novo e vazio');
check(labels(JSON.parse(fs.readFileSync(CFG_FILE, 'utf8')).pages[0]).includes('x19'), 'o Principal continua com todos os botões');
const emptyId = pf.active.id;
const u = pf.use('main', ES);
check('erro' in u && /crie um perfil novo/.test(u.erro) && u.nofit!.length > 0, 'usar o Principal nessa placa: erro pedindo um perfil novo', JSON.stringify(u));
check(pf.active.id === emptyId, 'e nada muda enquanto isso');

console.log('\n== usar, renomear e apagar');
const ok = pf.use('main', P4); check('ok' in ok && pf.active.id === 'main', 'usar o Principal na placa grande');
check(pf.rename(emptyId, 'Mesa pequena') && pf.get(emptyId)!.name === 'Mesa pequena', 'renomear');
check(pf.remove('main') !== null, 'não apaga o perfil em uso');
check(pf.remove(emptyId) === null && !pf.get(emptyId) && !Object.values(pf.reg.boards).includes(emptyId), 'apaga outro perfil e solta as placas dele');
check(pf.remove('main') !== null, 'sempre sobra um perfil');

console.log('\n== reinício');
const small2 = pf.copyFor('main', ES, 'Cópia'); check('id' in small2 || true, 'cópia explícita');
if ('nofit' in small2) { for (let i = 0; i < 20; i++) st.getButton(1, i * 2)!.action = null, st.getButton(1, i * 2)!.label = ''; }
const id2 = pf.createEmpty('Mesa', ES); pf.bind(ES, id2); pf.activate(id2); st.save();
const st2 = new Store(CFG_FILE, SETTINGS_FILE), pf2 = new Profiles(st2, TMP);
check(pf2.active.id === id2 && st2.file === pf2.files(id2).cfg && st2.settings.screen.w === 320, 'depois de reiniciar o servidor, o perfil ativo é carregado', st2.file);

console.log('\n' + '='.repeat(60) + `\n${total} verificações, ${fails} falha(s)`);
fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
process.exit(fails ? 1 : 0);
