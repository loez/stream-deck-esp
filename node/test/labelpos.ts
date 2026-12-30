// Posição do título (button.labelPos): padrão embaixo (sem a opção = idêntico), em cima em todos os aparelhos. Pasta temporária, porta 8824, sem mDNS/plugins/USB.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createCanvas } from '@napi-rs/canvas';
import { GifWriter } from 'omggif';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-pos-')), DATA = path.join(TMP, 'data'), PORT = 8824, TOKEN = 'labelpos-test-token-0123456789abcd';
Object.assign(process.env, { DECK_DATA: DATA, DECK_CACHE: path.join(TMP, 'cache'), DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NORES: '1' });
delete process.env.DECK_DEFAULT_NAMES;
fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });
const { ROOT, UPLOADS } = await import('../src/env.ts');
const { Store, emptyButton } = await import('../src/config.ts');
const { Profiles } = await import('../src/profiles.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { renderButton, renderRaw, renderPreview, boardLabel } = await import('../src/render.ts');
const { renderSurface: n4Surface } = await import('../src/n4/surface.ts');
const { renderSurface: d200Surface } = await import('../src/d200/surface.ts');
const { exportBackup, parseBackup } = await import('../src/backup.ts');
const { animTiles, tileAnim, DEFAULT_LIMITS } = await import('../src/anim.ts');
const { buildProfile } = await import('../src/sa-profile.ts');
const { setStandalone } = await import('../src/standalone.ts');

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const pixels = (cv: any, y0: number, h: number) => Buffer.from(cv.getContext('2d').getImageData(0, y0, cv.width, h).data);
const all = (cv: any) => pixels(cv, 0, cv.height);

const store = new Store(path.join(DATA, 'config.json'), path.join(DATA, 'settings.json'));
const pg = store.cfg.pages[0]!, pid = pg.id;
const put = (slot: number, extra: object, s = store, p = s.cfg.pages[0]!) => { p.buttons[slot] = { ...emptyButton(), label: 'Nome', action: { type: 'text', text: 'a' }, ...extra }; p.buttons[slot]!.imgrev = ++rev; return p.buttons[slot]!; };
let rev = 100;

console.log('== ESP: a imagem leva a faixa só quando o título vai em cima');
const bar = store.boxOf(pid, 0).bar, H = store.boxOf(pid, 0).h;
put(0, {}); const bottom = await renderRaw(store, pid, 0), bottomPv = await renderPreview(store, pid, 0);
check(boardLabel(store, pid, 0, store.tileBox(1, 1)).label === 'Nome', 'embaixo: a placa recebe o nome');
pg.buttons[0]!.labelPos = 'top';
const top = await renderRaw(store, pid, 0), topPv = await renderPreview(store, pid, 0);
check(boardLabel(store, pid, 0, store.tileBox(1, 1)).label === '' && !top.equals(bottom) && !topPv.equals(bottomPv), 'em cima: nome vazio e outra imagem/prévia');
pg.buttons[0]!.label = 'Outro'; check(!(await renderRaw(store, pid, 0)).equals(top), 'mudar o texto muda a imagem (sem mudar imgrev)');
delete pg.buttons[0]!.labelPos; pg.buttons[0]!.label = 'Nome';
check((await renderRaw(store, pid, 0)).equals(bottom) && (await renderPreview(store, pid, 0)).equals(bottomPv), 'voltar para embaixo: idêntico');
put(1, { label: '', labelPos: 'top' }); put(2, { label: '' });
check((await renderRaw(store, pid, 1)).equals(await renderRaw(store, pid, 2)), 'sem título a opção não muda nada');

console.log('== conteúdo não fica por baixo da faixa');
for (const action of [{ type: 'widget', kind: 'clock' }, { type: 'resources', res: 'cpu' }, { type: 'widget', kind: 'notifications' }]) {
  put(3, { action, labelPos: 'top' });
  const strip = pixels(await renderButton(store, pid, 3), 0, bar);
  check(strip.every((v, k) => v === strip[k % 4]), `${action.type}/${(action as any).kind ?? 'cpu'}: faixa do topo livre`);
}
// imagem com rodapé liso (ícone escolhido / favicon): desce a altura da faixa
const art = createCanvas(146, 192), a = art.getContext('2d'); a.fillStyle = '#204060'; a.fillRect(0, 0, 146, 192); a.fillStyle = '#f00'; a.fillRect(53, 10, 40, 40);
fs.writeFileSync(path.join(UPLOADS, 'p1_b4_1.png'), art.toBuffer('image/png'));
put(4, { image: 'p1_b4_1.png', labelPos: 'top' });
const moved = pixels(await renderButton(store, pid, 4), 0, H), W = store.boxOf(pid, 4).w, at = (y: number) => moved[(y * W + Math.floor(W / 2)) * 4]!;
check(at(6) === 0x20 && at(bar + 10) > 200, 'ícone desce para baixo da faixa');
a.fillStyle = '#0f0'; a.fillRect(0, 180, 146, 12); fs.writeFileSync(path.join(UPLOADS, 'p1_b5_1.png'), art.toBuffer('image/png'));
put(5, { image: 'p1_b5_1.png', labelPos: 'top' }); const photo = all(await renderButton(store, pid, 5)); delete pg.buttons[5]!.labelPos;
check(photo.equals(all(await renderButton(store, pid, 5))), 'foto (rodapé com conteúdo) não é deslocada');

console.log('== bolinha de estado fica abaixo da faixa');
const ha = http.createServer((_q, r) => r.end(JSON.stringify({ state: 'on' }))); await new Promise<void>((r) => ha.listen(0, '127.0.0.1', r));
put(6, { action: { type: 'homeassistant', url: `http://127.0.0.1:${(ha.address() as { port: number }).port}`, token: 't', entity: 'light.a', domain: 'light', service: 'toggle' }, labelPos: 'top' });
const { stateRefresh } = await import('../src/state.ts'); await stateRefresh([pg.buttons[6]!.action!]); ha.close();
const dot = async (y: number) => [...(await renderButton(store, pid, 6)).getContext('2d').getImageData(store.boxOf(pid, 6).w - 8, y, 1, 1).data.slice(0, 3)].join();
const r = Math.max(4, Math.round(Math.min(store.boxOf(pid, 6).w, H) * 0.075)), green = '53,208,127';
check(await dot(bar + r + 3) === green && await dot(r + 3) !== green, 'título em cima: a bolinha desce');
delete pg.buttons[6]!.labelPos; check(await dot(r + 3) === green, 'título embaixo: bolinha no canto de sempre');

console.log('== N4 e D200');
const ws = new Workspaces({ store, profiles: new Profiles(store) });
for (const [name, w, draw] of [['N4', ws.ensureN4(), n4Surface], ['D200', ws.ensureD200(), d200Surface]] as const) {
  const s = w.store, id = s.cfg.current, slots = name === 'D200' ? [0, 19] : [0];
  for (const slot of slots) {
    const b = put(slot, {}, s, s.getPage(id)!), box = s.boxOf(id, slot);
    const shot = async (label: string) => { b.label = label; return draw(s, id, slot); };
    const differs = async () => { const a = await shot('MMMM'), c = await shot('iiii'); return [!pixels(a, 0, box.bar).equals(pixels(c, 0, box.bar)), !pixels(a, box.h - box.bar, box.bar).equals(pixels(c, box.h - box.bar, box.bar))].join(); };
    const low = await differs(); b.labelPos = 'top'; const high = await differs();
    check(low === 'false,true' && high === 'true,false', `${name} ${box.w}x${box.h}: texto no rodapé por padrão e no topo quando pedido`, `${low} ${high}`);
  }
}
console.log('== GIF animado na placa ESP');
const gbuf = Buffer.alloc(4096), gw = new GifWriter(gbuf, 20, 20, { palette: [0x000000, 0xff0000, 0x00ff00, 0x0000ff] });
for (const color of [1, 2]) gw.addFrame(0, 0, 20, 20, new Uint8Array(400).fill(color), { delay: 10 });
const gif = gbuf.subarray(0, gw.end());
fs.writeFileSync(path.join(UPLOADS, 'p1_b8_1.gif'), gif);
put(8, { image: 'p1_b8_1.gif' });
const tiles = store.tiles(pid), frame = () => { const t = animTiles(store, pid, tiles).find((x) => x.slot === 8)!; return tileAnim(t, DEFAULT_LIMITS).frames[0]!; };
const g0 = frame(); pg.buttons[8]!.labelPos = 'top'; const g1 = frame(), line = W * 2;
check(!g0.subarray(0, bar * line).equals(g1.subarray(0, bar * line)) && g0.subarray(bar * line).equals(g1.subarray(bar * line)), 'faixa desenhada em cada quadro, só no topo');

console.log('== GIF de plugin na ESP: proporção e posição do título, como na imagem parada');
const { hooks } = await import('../src/hooks.ts');
const wbuf = Buffer.alloc(8192), ww = new GifWriter(wbuf, 40, 10, { palette: [0x000000, 0x0000ff, 0x00ff00, 0xff0000] });
for (const color of [1, 1]) ww.addFrame(0, 0, 40, 10, new Uint8Array(400).fill(color), { delay: 10 });
const wide = wbuf.subarray(0, ww.end()), still = createCanvas(40, 10), sc = still.getContext('2d'); sc.fillStyle = '#00f'; sc.fillRect(0, 0, 40, 10);
const { decodeGif } = await import('../src/anim.ts');
hooks.pluginAnim = () => ({ gif: decodeGif(wide), ver: 1 });
hooks.pluginIcon = () => ({ w: 40, h: 10, data: sc.getImageData(0, 0, 40, 10).data });
const BW = store.boxOf(pid, 0).w, blueRows = (blue: (k: number) => boolean) => { const rows: number[] = []; for (let y = 0; y < H; y++) if (blue(y * BW + Math.floor(BW / 2))) rows.push(y); return rows.join(); };
for (const [label, labelPos] of [['', undefined], ['Nome', undefined], ['Nome', 'top']] as const) {
  put(9, { label, action: { type: 'plugin', plugin: 'com.x', action: 'com.x.a', actionid: '22222222-2222-2222-2222-222222222222', settings: {} }, ...(labelPos ? { labelPos } : {}) });
  const t = animTiles(store, pid, store.tiles(pid)).find((x) => x.slot === 9)!, f = tileAnim(t, DEFAULT_LIMITS).frames[0]!;
  const px = (await renderButton(store, pid, 9)).getContext('2d').getImageData(0, 0, BW, H).data;
  const anim = blueRows((k) => f.readUInt16LE(k * 2) === 0x001f), stat = blueRows((k) => px[k * 4]! < 8 && px[k * 4 + 1]! < 8 && px[k * 4 + 2]! > 247);
  check(anim !== '' && anim === stat && anim.split(',').length < H / 2, `${label || 'sem título'}${labelPos ? ' em cima' : ''}: GIF largo não distorce e fica onde fica a imagem parada`, `${anim} | ${stat}`);
}
hooks.pluginAnim = undefined; hooks.pluginIcon = undefined;

console.log('== modo autônomo');
setStandalone({ enabled: true, page: pid }, true);
const i0 = store.tiles(pid).findIndex((t) => t.slot === 0);
pg.buttons[0]!.labelPos = 'top'; put(1, { action: { type: 'widget', kind: 'clock' }, labelPos: 'top' });
const prof = buildProfile(store)!; const before = prof.tiles[i0]!.img; pg.buttons[0]!.label = 'Novo';
check(prof.tiles[i0]!.label === '' && buildProfile(store)!.tiles[i0]!.img !== before, 'nome vai na imagem e o texto novo muda a versão dela');
check(prof.tiles.find((t) => t.wd === 'clock')!.label === 'Nome', 'botão desenhado pela placa continua com o nome embaixo');
setStandalone({ enabled: false }, true);

console.log('== backup');
const parsed = parseBackup(JSON.parse(JSON.stringify(exportBackup(store, true))), store.slots);
check(parsed.cfg.pages[0]!.buttons[0]!.labelPos === 'top' && !('labelPos' in parsed.cfg.pages[0]!.buttons[2]!), 'o backup leva a posição; botões sem ela ficam sem o campo');

console.log('== servidor');
const D2 = path.join(TMP, 'srv'); fs.mkdirSync(D2, { recursive: true }); fs.writeFileSync(path.join(D2, 'token'), TOKEN, { mode: 0o600 });
const srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: D2, DECK_PORT: String(PORT), DECK_NOFOCUS: '1' } });
const req = (method: string, p: string, body?: unknown): Promise<any> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : JSON.stringify(body);
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { 'User-Agent': 'StreamDeckESP/1', 'X-Deck': TOKEN, ...(b ? { 'Content-Length': String(Buffer.byteLength(b)) } : {}) } }, (res) => {
    const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { try { resolve(JSON.parse(Buffer.concat(ch).toString())); } catch { resolve(null); } });
  });
  r.on('error', reject); r.end(b);
});
try {
  for (let t = 0; t < 75; t++) { try { await req('GET', '/api/config'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  const conf = async () => (await req('GET', '/api/config')).pages[0].buttons;
  const deck = async () => (await req('GET', '/api/deck?cap=tiles')).buttons[0];
  await req('PUT', '/api/button/1/0', { label: 'Topo', action: { type: 'text', text: 'a' } });
  const d0 = await deck();
  await req('PUT', '/api/button/1/0', { labelPos: 'top' });
  const d1 = await deck();
  check((await conf())[0].labelPos === 'top' && d0.label === 'Topo' && d1.label === '' && d1.img !== d0.img, 'PUT labelPos: /api/deck manda nome vazio e imagem nova');
  await req('PUT', '/api/button/1/0', { label: 'Topo 2' }); check((await conf())[0].labelPos === 'top', 'PUT sem o campo mantém a posição');
  await req('POST', '/api/swap/1/0/1'); check((await conf())[1].labelPos === 'top' && !('labelPos' in (await conf())[0]), 'mover o botão leva a posição junto');
  await req('PUT', '/api/button/1/1', { label: 'Topo', labelPos: 'bottom' }); check(!('labelPos' in (await conf())[1]), '"bottom" não é gravado');
} finally { srv.kill(); if (srv.exitCode === null && srv.signalCode === null) await new Promise((r) => srv.once('exit', r)); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
console.log(`\n${checks} verificações, ${fails.length} falhas`);
process.exit(fails.length ? 1 : 0);
