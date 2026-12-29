// Ações e desenho do N4: giro dos knobs (dial.ts), validação por tipo de controle, backup com `rotate`, histórico de notificações, blocos/modelos e medidas 176x112.
// Pasta temporária e DECK_DRYRUN; o volume é um falso em memória (nada do computador muda). Servidor temporário na porta 8873.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-n4a-'));
Object.assign(process.env, { DECK_DATA: TMP, DECK_CACHE: path.join(TMP, 'cache'), DECK_DRYRUN: '1', DECK_NOHID: '1' });
delete process.env.DECK_DEFAULT_NAMES;
const { Store } = await import('../src/config.ts');
const { N4, CTL } = await import('../src/layout.ts');
const { turn, bindDisplay } = await import('../src/dial.ts');
const { nudge, levelOf } = await import('../src/slider.ts');
const { cleanAction, runAction } = await import('../src/actions.ts');
const { exportBackup, parseBackup } = await import('../src/backup.ts');
const { historyPageId, openHistory, pushNotice, historyOffset, NOTIF_PAGE_ID } = await import('../src/notify.ts');
const { blocksFor, templatesFor, insertBlock, pack, packKeys, buildPage, PROFILES } = await import('../src/blocks.ts');
const { renderButton, renderPreview } = await import('../src/render.ts');
const { DisplayPrefs } = await import('../src/n4/prefs.ts');
const { platform } = await import('../src/platform/index.ts');
const { ROOT } = await import('../src/env.ts');

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const section = (t: string) => console.log(`\n== ${t}`);
const refused = (act: unknown, kind?: any) => { try { cleanAction(act, false, kind ? { kind } : undefined); return false; } catch { return true; } };

// volume falso
const vol = { v: 40, muted: false, sets: 0 };
const fake = { volumeGet: async () => vol.v, volumeSet: async (p: number) => { vol.v = p; vol.sets++; return true; }, muted: async () => vol.muted,
  media: async (k: string): Promise<[boolean, string]> => { if (k === 'mute') vol.muted = !vol.muted; return [true, 'ok']; } };
Object.assign(platform, fake);

const s = new Store(path.join(TMP, 'config.json'), path.join(TMP, 'settings.json'), { layout: N4, idBase: 10000 });
s.save();
const pid = s.cfg.current, pg = () => s.getPage(pid)!;

section('giro do knob');
let r = await turn(s, pid, CTL.dial, 2, false);
check(!r.err && vol.v === 50 && r.level === 500 && levelOf(`${pid}:${CTL.dial}`) === 500, 'volume: +2 passos = +10%, lido de volta', JSON.stringify(r));
const before = vol.sets; const many = await Promise.all(Array.from({ length: 6 }, () => turn(s, pid, CTL.dial, -1, false)));
check(vol.v === 20 && vol.sets - before < 6 && many.every((x) => !x.err), 'giros seguidos se somam sem empilhar chamadas', `${vol.v} ${vol.sets - before}`);
vol.muted = true; await turn(s, pid, CTL.dial, 1, false);
check(!vol.muted && vol.v === 25, 'aumentar tira do mudo');
vol.muted = true; await turn(s, pid, CTL.dial, -1, false); check(vol.muted, 'baixar não mexe no mudo'); vol.muted = false;
vol.v = 98; await turn(s, pid, CTL.dial, 5, false); check(vol.v === 100, 'não passa de 100');
const stuck = await nudge('x', { mode: 'volume' }, 1, { ...fake, volumeGet: async () => 30, volumeSet: async () => true } as any);
check(stuck.err === 'o volume não mudou', 'volume que não muda é erro (lê de volta)', stuck.err);
const none = await nudge('y', { mode: 'volume' }, 1, { ...fake, volumeGet: async () => null } as any);
check(none.err === 'sem controle de volume', 'sem leitura de volume é erro');

check((await turn(s, pid, CTL.dial + 1, 1, false)).err === 'aparelho indisponível', 'brilho sem aparelho ligado');
const disp = new DisplayPrefs(TMP); let seen = 0; disp.onChange((d) => { seen = d.brightness; }); bindDisplay(s, disp);
r = await turn(s, pid, CTL.dial + 1, -3, false);
check(!r.err && disp.get().brightness === 65 && seen === 65 && r.level === 650, 'brilho do aparelho: -15%', JSON.stringify(r));
await turn(s, pid, CTL.dial + 1, -20, false); check(disp.get().brightness === 10, 'brilho mínimo 10');

s.cfg.pages.push({ id: 10002, name: 'Dois', buttons: structuredClone(pg().buttons) }, { id: 10003, name: 'Três', buttons: structuredClone(pg().buttons) });
r = await turn(s, pid, CTL.dial + 3, 1, false); check(s.cfg.current === 10002 && r.text === 'Dois', 'páginas: próxima');
await turn(s, 10002, CTL.dial + 3, -2, false); check(s.cfg.current === 10003, 'páginas: -2 em ciclo');
s.switchTo(pid); s.cfg.next_id = 10004;
check((await turn(s, pid, CTL.dial + 2, 1, false)).err === 'botão sem ação', 'knob vazio');
check((await turn(s, pid, 0, 1, false)).err !== '', 'tecla não gira');
pg().buttons[CTL.dial + 2]!.action = cleanAction({ type: 'rotate', left: { type: 'media', key: 'prev' }, right: { type: 'media', key: 'next' }, holdRight: { type: 'page', op: 'next' } }, false, { kind: 'dial' });
const sent: string[] = []; platform.media = async (k) => { sent.push(k); return [true, 'ok']; };
await turn(s, pid, CTL.dial + 2, 3, false); await turn(s, pid, CTL.dial + 2, -1, false);
check(sent.join() === 'next,next,next,prev', 'ação por sentido, uma vez por passo', sent.join());
sent.length = 0; await turn(s, pid, CTL.dial + 2, -1, true); check(sent.join() === 'prev', 'segurando sem ação própria: usa a normal');
await turn(s, pid, CTL.dial + 2, 1, true); check(s.cfg.current === 10002 && sent.length === 1, 'segurar e girar tem ação própria'); s.switchTo(pid);
pg().buttons[CTL.dial + 2]!.action = { type: 'slider', mode: 'brightness' }; sent.length = 0;
await turn(s, pid, CTL.dial + 2, 2, false); await turn(s, pid, CTL.dial + 2, -1, false);
check(sent.join() === 'brightup,brightup,brightdown', 'slider de brilho: um passo por clique', sent.join());
check((await runAction(s, pid, CTL.dial))[1] === 'gire o knob', 'tocar no giro só avisa');

section('validação por controle');
const rot = { type: 'rotate', left: null, right: null, mode: 'pages' };
check(!!cleanAction(rot, false, { kind: 'dial' }) && refused(rot) && refused(rot, 'key') && refused(rot, 'zone'), 'rotate só no giro');
check(refused({ type: 'hotkey', keys: 'cmd+a' }, 'dial') && refused({ type: 'rotate' }, 'dial') && refused({ ...rot, mode: 'x' }, 'dial'), 'giro recusa outros tipos e rotate vazio/inválido');
check(refused({ type: 'rotate', left: rot }, 'dial') && refused({ type: 'rotate', left: { type: 'slider', mode: 'volume' } }, 'dial'), 'sentido não aceita rotate nem slider');
const sl = { type: 'slider', mode: 'volume' };
check(refused(sl, 'key') && refused(sl, 'dialPress') && !refused(sl, 'zone') && !refused(sl, 'dial') && !refused(sl), 'slider: knob, faixa (só mostra) e ESP');
check((cleanAction({ ...sl, step: 99 }, false, { kind: 'dial' }) as any).step === 20, 'passo do knob limitado');

section('backup com rotate (ida e volta)');
pg().buttons[CTL.dial + 2]!.action = cleanAction({ type: 'rotate', left: { type: 'media', key: 'prev' }, right: { type: 'media', key: 'next' }, holdLeft: { type: 'hotkey', keys: 'cmd+z' } }, false, { kind: 'dial' });
const back = parseBackup(JSON.parse(JSON.stringify(exportBackup(s, false))), s.slots, N4);
const ctl = (b: any[]) => b.slice(48).map((x) => [x.label, x.action, x.alt ?? null]);
check(isDeepStrictEqual(ctl(back.cfg.pages[0]!.buttons), ctl(pg().buttons)), 'controles idênticos depois de exportar e importar', JSON.stringify(ctl(back.cfg.pages[0]!.buttons)).slice(0, 200));
check(parseBackup(JSON.parse(JSON.stringify(exportBackup(s, false))), 16).cfg.pages[0]!.buttons.length <= 48, 'num ESP os controles são descartados');

section('histórico de notificações');
for (let k = 0; k < 9; k++) pushNotice({ source: 's', title: 'aviso ' + k });
openHistory(s);
const hid = historyPageId(s), h = s.getPage(hid)!;
check(hid === 10000 + NOTIF_PAGE_ID && s.cfg.current === hid && h.buttons.length === pg().buttons.length, 'id próprio do aparelho e página completa');
check(h.buttons[CTL.dial]!.action?.mode === 'volume' && h.buttons[CTL.dial + 3]!.action?.type === 'rotate', 'knobs mantidos; o 4º rola');
await turn(s, hid, CTL.dial + 3, 1, false); check(historyOffset() === 6, 'girar rola para os mais antigos', String(historyOffset()));
await turn(s, hid, CTL.dial + 3, -1, false); check(historyOffset() === 0, 'e volta');
await runAction(s, hid, CTL.dialPress + 3); check(s.cfg.current === pid, 'apertar volta');

section('blocos e modelos');
check(blocksFor(N4).every((b) => b.sizes.length === 1 && b.sizes[0]!.join() === '1,1') && blocksFor(null).length > blocksFor(N4).length, 'no N4 só peças 1x1');
check(templatesFor(N4).map((t) => t.id).join() === 'n4-dashboard,n4-mixer' && templatesFor(null).every((t) => !t.id.startsWith('n4')), 'modelos por aparelho');
const empty = buildPage(s, 'Z', () => 0).page;
check(empty.buttons[CTL.dial]!.action?.type === 'slider' && empty.buttons[CTL.dial + 3]!.action?.mode === 'pages' && !!empty.buttons[CTL.dialPress + 3]!.action, 'página nova sem modelo já vem com os knobs padrão');
check(empty.buttons.length === pg().buttons.length, 'página nova do tamanho do aparelho');
s.cfg.pages.push(empty);
check('slots' in insertBlock(s, empty.id, CTL.zone, 'clock') && empty.buttons[CTL.zone]!.action?.kind === 'clock', 'bloco num trecho da faixa');
check('erro' in insertBlock(s, empty.id, 1, 'volume') && 'slots' in insertBlock(s, empty.id, 1, 'weather'), 'sem deslizante em tecla');
const valid = (p: typeof empty) => p.buttons.every((b, i) => { if (!b.action) return true; try { cleanAction(b.action, false, { kind: i >= 72 ? 'swipe' : i >= 64 ? 'zone' : i >= 56 ? 'dialPress' : i >= 48 ? 'dial' : 'key' }); return true; } catch { return false; } });
for (const t of templatesFor(N4)) { const { page } = buildPage(s, t.name, (p) => pack(s, p, t.blocks.map((id) => ({ id })))); check(valid(page) && !!page.buttons[CTL.dial]!.action && !!page.buttons[CTL.dial + 3]!.action, `${t.id}: ações válidas e knobs`); }
for (const p of PROFILES) { const { page } = buildPage(s, p.name, (x) => packKeys(s, x, p.keys)); check(valid(page) && page.buttons[CTL.dial + 2]!.action?.type === 'rotate', `perfil ${p.id}: knobs`); }

section('medidas');
const z = await renderButton(s, pid, CTL.dial + 2), k = await renderButton(s, pid, 0), pv = await renderPreview(s, empty.id, CTL.zone);
check(z.width === 176 && z.height === 112 && k.width === 112 && k.height === 112, 'trecho 176x112, tecla 112x112');
check(pv.readUInt32BE(16) === 352 && pv.readUInt32BE(20) === 224, 'prévia do trecho em 2x');

section('servidor (porta 8873)');
const PORT = 8873, DATA = path.join(TMP, 'srv');
const req = (method: string, p: string, body?: unknown): Promise<{ status: number; json: any }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const q = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {} }, (res) => { const c: Buffer[] = []; res.on('data', (x) => c.push(x)); res.on('end', () => { let json: any = null; try { json = JSON.parse(Buffer.concat(c).toString('utf8')); } catch { /* binário */ } resolve({ status: res.statusCode ?? 0, json }); }); });
  q.on('error', reject); q.end(b);
});
const srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_NORES: '1', DECK_N4: 'mock' }, stdio: 'ignore' });
try {
  for (let i = 0; i < 60; i++) { try { if ((await req('GET', '/api/config?dev=n4')).status === 200) break; } catch { /* sobe */ } await new Promise((ok) => setTimeout(ok, 250)); }
  const put = await req('PUT', `/api/button/10001/${CTL.dial + 2}?dev=n4`, { label: 'Faixa', action: { type: 'rotate', left: { type: 'media', key: 'prev' }, right: { type: 'media', key: 'next' } } });
  check(put.status === 200, 'PUT de rotate aceito', JSON.stringify(put.json));
  check((await req('PUT', '/api/button/10001/0?dev=n4', { action: { type: 'rotate', mode: 'pages' } })).status === 400, 'rotate numa tecla: 400');
  const t = await req('POST', `/api/test/10001/${CTL.dial + 2}?dev=n4&turn=1`, {});
  check(t.status === 200 && t.json.ok === true, 'testar o giro pela API', JSON.stringify(t.json));
} finally { srv.kill(); }

console.log(`\n${checks} verificações, ${fails.length} falha(s)`);
if (fails.length) console.log(fails.join('\n'));
process.exit(fails.length ? 1 : 0);
