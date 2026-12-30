// Fundo atrás dos botões: modelo, composição, backup, rotas HTTP e animação na faixa do N4. Pasta temporária, DECK_DRYRUN, sem USB.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createCanvas } from '@napi-rs/canvas';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-bg-'));
Object.assign(process.env, { DECK_DATA: dir, DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_NOMDNS: '1', DECK_NORES: '1', DECK_NOPLUGINS: '1' });
const { Store } = await import('../src/config.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { Profiles } = await import('../src/profiles.ts');
const { Runtime } = await import('../src/n4/runtime.ts');
const { VirtualDevice } = await import('../src/n4/mock.ts');
const { renderRaw } = await import('../src/render.ts');
const bg = await import('../src/background.ts');
const { exportBackup, parseBackup } = await import('../src/backup.ts');
const { CTL, keySlot, N4 } = await import('../src/layout.ts');

let fails = 0, n = 0;
const ok = (c: unknown, m: string) => { n++; if (!c) { fails++; console.log('FALHOU: ' + m); } };
const solid = (w: number, h: number, color: string) => { const cv = createCanvas(w, h), o = cv.getContext('2d'); o.fillStyle = color; o.fillRect(0, 0, w, h); return cv; };
const jpeg = (color: string) => solid(800, 150, color).toBuffer('image/jpeg', 90);
const video = (frames: Buffer[], delay = 100) => {
  const head = Buffer.alloc(12); head.write('DKBG'); head.writeUInt16BE(800, 4); head.writeUInt16BE(150, 6); head.writeUInt16BE(frames.length, 8); head.writeUInt16BE(delay, 10);
  return Buffer.concat([head, ...frames.flatMap((f) => { const l = Buffer.alloc(4); l.writeUInt32BE(f.length); return [l, f]; })]);
};
const px = (d: { w: number; data: Uint8ClampedArray }, x: number, y: number) => [...d.data.slice((y * d.w + x) * 4, (y * d.w + x) * 4 + 3)];
const isRed = (p: number[]) => p[0]! > 80 && p[0]! > p[2]! * 2, isBlue = (p: number[]) => p[2]! > 80 && p[2]! > p[0]! * 2;

// ---------- formato ----------
ok(bg.parseVideo(video([jpeg('#f00'), jpeg('#00f')])).frames.length === 2, 'vídeo válido');
for (const bad of [Buffer.from('DKBGxx'), video([jpeg('#f00')], 5), video([Buffer.from('nada')]), Buffer.concat([video([jpeg('#f00')]), Buffer.from([0])])]) {
  let threw = false; try { bg.parseVideo(bad); } catch { threw = true; } ok(threw, 'vídeo inválido recusado');
}
const red = await bg.saveBackground(solid(400, 240, '#ff0000').toBuffer('image/png'));
ok(bg.BG_FILE.test(red) && red.endsWith('.jpg'), 'imagem vira jpg');
let refused = false; try { await bg.saveBackground(Buffer.from('isto não é imagem')); } catch { refused = true; } ok(refused, 'arquivo qualquer é recusado');
ok(bg.n4Rect({ kind: 'key', i: 0 }, 'strip') === null && bg.n4Rect({ kind: 'zone', i: 3 }, 'strip')!.x + 176 <= 800 && bg.n4Rect({ kind: 'key', i: 9 }, 'full')!.y + 112 <= 480, 'janelas dentro da arte');

// GIF: decodificado fora da linha principal
{
  const { GifWriter } = (await import('omggif')).default as any;
  const out = Buffer.alloc(200_000), g = new GifWriter(out, 64, 64, { palette: [0xff0000, 0x0000ff], loop: 0 });
  for (let k = 0; k < 4; k++) g.addFrame(0, 0, 64, 64, new Array(64 * 64).fill(k % 2), { delay: 10 });
  const name = await bg.saveBackground(out.subarray(0, g.end())), src = await bg.bgSource(name);
  ok(name.endsWith('.gif') && src!.delays.length === 4, 'GIF de fundo decodificado');
  let threw = false; try { await bg.saveBackground(Buffer.from('GIF89a lixo')); } catch { threw = true; } ok(threw, 'GIF corrompido recusado');
}

// ---------- ESP ----------
const esp = new Store(path.join(dir, 'config.json'), path.join(dir, 'settings.json'));
const main = esp.cfg.current;
const plain = await renderRaw(esp, main, 0);
esp.cfg.bg = { file: red };
const withBg = await renderRaw(esp, main, 0);
ok(!plain.equals(withBg), 'ESP: o fundo entra na imagem do botão');
const p565 = withBg.readUInt16LE(0); ok((p565 >> 11) > 20 && (p565 & 31) < 8, 'ESP: botão vazio mostra o fundo');
esp.getPage(main)!.bg = { file: '' };
ok((await renderRaw(esp, main, 0)).equals(plain), 'página sem fundo volta ao desenho de sempre');
delete esp.getPage(main)!.bg;

// ---------- backup e limpeza ----------
const exp: any = exportBackup(esp, false);
ok(typeof exp.files[red] === 'string', 'backup leva o fundo');
ok(parseBackup(exp, esp.slots).cfg.bg?.file === red, 'backup traz o fundo');
ok(parseBackup({ ...exp, files: {} }, esp.slots).cfg.bg === undefined, 'sem o arquivo, sem fundo');
ok(new Profiles(esp, dir).ownImages().has(red), 'a limpeza de sobras conhece o fundo');

// ---------- N4 ----------
const workspaces = new Workspaces({ store: esp, profiles: new Profiles(esp, dir) }, { dir });
const ws = workspaces.ensureN4(), store = ws.store;
store.cfg.bg = { file: red, area: 'full' };
const dev = new VirtualDevice(), rt = new Runtime(ws, dev, { host: null });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
rt.start(); await rt.flush();
const alpha = (k: string) => dev.images.get(k)!.data[(4 * dev.images.get(k)!.w + 4) * 4 + 3]!;
ok(dev.background?.[0] === 0xff && dev.background[1] === 0xd8 && dev.background.length <= 60000, 'N4: o fundo vai para o aparelho');
ok(alpha('key4') < 255 && alpha('zone1') < 255, 'N4: teclas e faixa com transparência sobre o fundo');
ok(dev.backgrounds === 1, 'imagem parada é enviada uma vez');
store.cfg.bg = { file: red, area: 'strip' }; store.bumpAll(); await rt.flush();
ok(alpha('key4') === 255 && alpha('zone1') < 255, 'N4: só a faixa: teclas opacas');

const clip = await bg.saveBackground(video([jpeg('#ff0000'), jpeg('#0000ff')], 100));
store.cfg.bg = { file: clip, area: 'full' }; store.bumpAll(); await rt.flush();
const seen = new Set<string>(), sentBefore = dev.sent.length, framesBefore = dev.backgrounds;
for (let k = 0; k < 12; k++) { await sleep(60); seen.add(dev.background!.toString('base64')); }
ok(seen.size === 2 && dev.backgrounds > framesBefore + 2, `N4: o vídeo anima o fundo (${seen.size})`);
ok(dev.sent.length === sentBefore, 'os ícones não são reenviados a cada quadro');
await dev.emit({ t: 'dialTurn', i: 0, delta: 1 }); await sleep(150); ok(dev.images.has('zone0'), 'knob continua respondendo com o fundo animado');
// sem véu só com fundo: imagem, GIF e vídeo, e a troca entre página com e sem fundo
{
  const home = store.cfg.current, other = 4242;
  store.cfg.pages.push({ ...JSON.parse(JSON.stringify(store.getPage(home)!)), id: other, name: 'Sem fundo' });
  for (const pid of [home, other]) store.getPage(pid)!.buttons[keySlot(4)] = { ...store.getPage(pid)!.buttons[keySlot(4)]!, image: null, color: '#ff0000', label: '', action: { type: 'url', url: 'https://exemplo.test' } } as any;
  store.getPage(other)!.bg = { file: '' };
  const { GifWriter } = (await import('omggif')).default as any, out = Buffer.alloc(200_000), g = new GifWriter(out, 64, 64, { palette: [0xff0000, 0x0000ff], loop: 0 });
  for (let k = 0; k < 2; k++) g.addFrame(0, 0, 64, 64, new Array(64 * 64).fill(k), { delay: 10 });
  const gif = await bg.saveBackground(out.subarray(0, g.end()));
  const go = async (pid: number) => { store.cfg.current = pid; store.bumpAll(); await sleep(150); await rt.flush(); return alpha('key4'); };
  for (const [kind, file] of [['imagem', red], ['GIF', gif], ['vídeo', clip]] as const) {
    store.cfg.bg = { file, area: 'full' };
    ok(await go(home) === 0 && dev.background !== null, `${kind}: tecla sem véu`);
    ok(await go(other) === 255 && dev.background === null, `${kind}: página "sem fundo" com o visual de sempre`);
    ok(await go(home) === 0 && dev.background !== null, `${kind}: de volta à página com fundo`);
  }
  delete store.cfg.bg; ok(await go(home) === 255 && dev.background === null, 'sem fundo algum: visual de sempre');
  store.cfg.bg = { file: clip, area: 'full' };
}
delete store.cfg.bg; store.bumpAll(); await sleep(150); await rt.flush();
ok(dev.background === null && alpha('key4') === 255 && alpha('zone1') === 255, 'remover: tira o fundo e volta a imagens opacas');
store.cfg.bg = { file: clip }; store.bumpAll(); await sleep(150);
await rt.stop(); const stopped = dev.backgrounds; await sleep(250); ok(dev.backgrounds === stopped, 'parado (ou dormindo) não envia mais quadros');

// ---------- itens que eram opacos: sobre o fundo, nada de cartão ----------
{
  const { renderSurface } = await import('../src/n4/surface.ts'), { renderButton } = await import('../src/render.ts');
  const { imageOverBg } = await import('../src/card.ts');
  const page = store.cfg.current, under = () => createCanvas(112, 112), at = (cv: any, x: number, y: number) => cv.getContext('2d').getImageData(x, y, 1, 1).data[3] as number;
  const kinds = [{ type: 'widget', kind: 'clock' }, { type: 'widget', kind: 'weather' }, { type: 'widget', kind: 'nowplaying' }, { type: 'widget', kind: 'notifications' }, { type: 'resources', res: 'all' }, { type: 'slider', mode: 'volume' }];
  for (const action of kinds) {
    store.getPage(page)!.buttons[keySlot(3)] = { ...store.getPage(page)!.buttons[keySlot(3)]!, action: action as any };
    const open = await renderSurface(store, page, keySlot(3), {}, under()), shut = await renderSurface(store, page, keySlot(3), {});
    ok(at(open, 1, 1) < 200 && at(shut, 1, 1) === 255, `N4: ${action.type} ${(action as any).kind ?? ''} deixa o fundo aparecer só quando há fundo`);
  }
  const card = createCanvas(40, 40), c = card.getContext('2d'); c.fillStyle = '#2b2f3f'; c.fillRect(0, 0, 40, 40); c.fillStyle = '#000'; c.fillRect(10, 10, 20, 20); c.fillStyle = '#2b2f3f'; c.fillRect(18, 18, 4, 4);
  const keyed = imageOverBg(card, createCanvas(40, 40));
  ok(at(keyed, 1, 1) < 150 && at(keyed, 12, 12) === 255 && at(keyed, 19, 19) === 255, 'cartão do app some; o logo (e o miolo dele) fica');
  const photo = createCanvas(40, 40), ph = photo.getContext('2d'); ph.fillStyle = '#c81e1e'; ph.fillRect(0, 0, 40, 40);
  ok(at(imageOverBg(photo, createCanvas(40, 40)), 1, 1) === 255, 'foto opaca continua opaca');
  esp.getPage(main)!.buttons[0] = { ...esp.getPage(main)!.buttons[0]!, action: { type: 'widget', kind: 'clock' } as any };
  ok(at(await renderButton(esp, main, 0, true, false, createCanvas(esp.tileBox(1, 1).w, esp.tileBox(1, 1).h)), 1, 1) === 0, 'ESP: sobre o fundo o widget também fica transparente');
}

// ---------- rotas ----------
const PORT = 8877, data = path.join(dir, 'http');
const srv = spawn(process.execPath, ['src/main.ts'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, DECK_DATA: data, DECK_PORT: String(PORT), DECK_NOFOCUS: '1', DECK_N4: 'mock' }, stdio: 'ignore' });
const url = `http://127.0.0.1:${PORT}`;
try {
  for (let k = 0; k < 80 && !(await fetch(url + '/api/status').then(() => true, () => false)); k++) await sleep(100);
  const post = (q: string, body: Buffer | string, type = 'application/octet-stream') => fetch(`${url}/api/background${q}`, { method: 'POST', headers: { 'Content-Type': type }, body: body as BodyInit });
  const cfg = async () => (await fetch(url + '/api/config?dev=n4')).json() as Promise<any>;
  const png = solid(64, 64, '#0f0').toBuffer('image/png');
  ok((await post('?dev=n4', png, 'text/plain')).status === 400, 'sem o tipo certo é recusado (outra página não envia)');
  ok((await post('?dev=n4&area=strip', png)).status === 200, 'envia para todas');
  const all = (await cfg()).bg; ok(all?.area === 'strip' && fs.existsSync(path.join(data, 'uploads', all.file)), 'guardado');
  const pid = (await cfg()).pages[0].id;
  ok((await post(`?dev=n4&page=${pid}`, png)).status === 200 && (await cfg()).pages[0].bg.area === 'full', 'envia para a página');
  ok((await fetch(`${url}/api/preview/${pid}/0.png?dev=n4`)).headers.get('content-type') === 'image/png', 'prévia');
  const own = (await cfg()).pages[0].bg.file;
  ok((await post(`/clear?dev=n4&page=${pid}`, JSON.stringify({ none: true }), 'application/json')).status === 200 && (await cfg()).pages[0].bg.file === '', 'página sem fundo');
  ok(!fs.existsSync(path.join(data, 'uploads', own)), 'arquivo que ninguém usa é apagado');
  ok((await post('/clear?dev=n4', '{}', 'application/json')).status === 200 && (await cfg()).bg === undefined && !fs.existsSync(path.join(data, 'uploads', all.file)), 'remover');
  ok((await post('?page=999', png)).status === 404, 'página inexistente');
  ok((await (await fetch(url + '/bg.js')).text()).includes('bgBlock'), 'bg.js servido');
} finally { srv.kill(); }

console.log(`\n${n} verificações, ${fails} falha(s)`);
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
process.exit(fails ? 1 : 0);
