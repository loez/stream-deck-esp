// Fundo próprio de um botão (ESP e D200) e transparência sobre o fundo: composição, precedência, limpeza, backup, rotas. Pasta temporária, porta 8826, sem mDNS/plugins/USB.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { GifWriter } from 'omggif';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-bbg-')), DATA = path.join(TMP, 'data'), PORT = 8826;
Object.assign(process.env, { DECK_DATA: DATA, DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_NOMDNS: '1', DECK_NORES: '1', DECK_NOPLUGINS: '1' });
delete process.env.DECK_DEFAULT_NAMES;
fs.mkdirSync(DATA, { recursive: true });
const { Store, emptyButton } = await import('../src/config.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { Profiles } = await import('../src/profiles.ts');
const { renderButton, renderRaw, renderPreview, boardLabel } = await import('../src/render.ts');
const { renderSurface: n4Surface } = await import('../src/n4/surface.ts');
const { renderSurface: d200Surface } = await import('../src/d200/surface.ts');
const { animTiles, tileAnim, DEFAULT_LIMITS } = await import('../src/anim.ts');
const { saveBackground, animUnders, bgFiles } = await import('../src/background.ts');
const { exportBackup, parseBackup } = await import('../src/backup.ts');

let n = 0, fails = 0;
const ok = (c: unknown, m: string) => { n++; if (!c) { fails++; console.log('FALHOU: ' + m); } };
const solid = (w: number, h: number, color: string) => { const cv = createCanvas(w, h), o = cv.getContext('2d'); o.fillStyle = color; o.fillRect(0, 0, w, h); return cv; };
const at = (cv: any, x: number, y: number): number[] => [...cv.getContext('2d').getImageData(x, y, 1, 1).data];
const red = (p: number[]) => p[0]! > 200 && p[1]! < 40 && p[2]! < 40, blue = (p: number[]) => p[2]! > 200 && p[0]! < 40;
const px565 = (buf: Buffer, w: number, x: number, y: number) => { const v = buf.readUInt16LE((y * w + x) * 2); return [(v >> 11) << 3, ((v >> 5) & 63) << 2, (v & 31) << 3, 255]; };

const RED = await saveBackground(solid(200, 200, '#ff0000').toBuffer('image/png'));
const BLUE = await saveBackground(solid(200, 200, '#0000ff').toBuffer('image/png'));
const store = new Store(path.join(DATA, 'config.json'), path.join(DATA, 'settings.json')), pid = store.cfg.current, page = store.getPage(pid)!;
const put = (slot: number, extra: object) => (page.buttons[slot] = { ...emptyButton(), imgrev: ++rev, ...extra } as any);
let rev = 100;
const W = store.tileBox(1, 1).w;

// ---------- ESP ----------
const KINDS: any[] = [null, { type: 'widget', kind: 'clock' }, { type: 'widget', kind: 'weather' }, { type: 'widget', kind: 'nowplaying' }, { type: 'widget', kind: 'notifications' }, { type: 'notif', op: 'up' },
  { type: 'resources', res: 'all' }, { type: 'slider', mode: 'volume' }, { type: 'slider', mode: 'brightness' }, { type: 'text', text: 'a' }, { type: 'url', url: 'https://exemplo.test' }, { type: 'hotkey', keys: 'cmd+c' }, { type: 'media', key: 'mute' },
  { type: 'multi', steps: [] }, { type: 'page', op: 'next' }, { type: 'folder' }, { type: 'quitapp', app: 'x' }, { type: 'app', app: 'x' }, { type: 'webhook', url: 'http://x' }, { type: 'homeassistant' }, { type: 'mqtt' }, { type: 'plugin', plugin: 'p', action: 'a', actionid: 'i' },
  { type: 'acao-futura' }];   // qualquer ação nova (ex.: executar comando) passa pela mesma composição
for (const action of KINDS) {
  const name = action ? `${action.type} ${action.kind ?? action.mode ?? ''}` : 'vazio';
  put(0, { action, label: action ? 'Nome' : '' });
  const before = await renderRaw(store, pid, 0);
  store.cfg.plate = 50; ok((await renderRaw(store, pid, 0)).equals(before), `${name}: sem fundo, a opção de placa não muda nada`); delete store.cfg.plate;
  page.buttons[0]!.bg = RED;
  const cv = await renderButton(store, pid, 0);
  ok(red(at(cv, 1, 1)) && red(at(cv, W - 2, 1)), `${name}: o fundo aparece sem cartão`);
  const raw = await renderRaw(store, pid, 0);
  ok(raw.equals(await renderRaw(store, pid, 0)), `${name}: desenho estável (não reenvia à toa)`);
  delete page.buttons[0]!.bg;
  ok((await renderRaw(store, pid, 0)).equals(before), `${name}: tirando o fundo volta idêntico`);
}
// título: gravado na imagem, sem tarja
put(0, { action: { type: 'text', text: 'a' }, label: 'Nome' });
ok(boardLabel(store, pid, 0, store.tileBox(1, 1)).label === 'Nome', 'sem fundo a placa desenha o nome');
page.buttons[0]!.bg = RED;
const H = store.tileBox(1, 1).h, raw = await renderRaw(store, pid, 0);
ok(boardLabel(store, pid, 0, store.tileBox(1, 1)).label === '' && red(px565(raw, W, 1, H - 2)), 'com fundo o nome vai na imagem, sem tarja');
page.buttons[0]!.labelPos = 'top'; ok(red(px565(await renderRaw(store, pid, 0), W, 1, 1)), 'título em cima, sem tarja'); delete page.buttons[0]!.labelPos;
ok((await renderPreview(store, pid, 0)).length > 100, 'prévia');
// fundo do botão vence o da página; vizinhos ficam com o da página
store.cfg.bg = { file: BLUE };
ok(red(at(await renderButton(store, pid, 0), 1, 1)) && red(px565(await renderRaw(store, pid, 0), W, 1, 1)), 'o fundo do botão vence o da página');
put(1, { action: { type: 'widget', kind: 'clock' } });
ok(blue(px565(await renderRaw(store, pid, 1), W, 1, 1)) && boardLabel(store, pid, 1, store.tileBox(1, 1)).label === '', 'fundo da página: widget transparente');
store.cfg.plate = 50; const plated = px565(await renderRaw(store, pid, 1), W, 1, 1); ok(plated[2]! < 180 && plated[2]! > 80, 'placa de 50% atrás do widget');
ok(red(px565(await renderRaw(store, pid, 0), W, 1, 1)), 'a placa não escurece ícone'); delete store.cfg.plate; delete store.cfg.bg;
// botão juntado
put(2, { action: { type: 'resources', res: 'all' }, bg: RED, span: { c: 2, r: 1 } }); page.buttons[3] = emptyButton();
const big = await renderButton(store, pid, 2); ok(big.width === store.tileBox(2, 1).w && red(at(big, big.width - 2, 1)), 'botão juntado: fundo cobre o tamanho todo');
// GIF animado sobre o fundo
const out = Buffer.alloc(200_000), g = new GifWriter(out, 64, 64, { palette: [0x00ff00, 0x000000], loop: 0 });
for (let k = 0; k < 2; k++) g.addFrame(0, 0, 64, 64, new Array(64 * 64).fill(k), { delay: 10 });
fs.writeFileSync(path.join(DATA, 'uploads', 'p1_b4_1.gif'), out.subarray(0, g.end()));
put(8, { image: 'p1_b4_1.gif', bg: RED });
const tiles = store.boardTiles(pid), anim = animTiles(store, pid, tiles, await animUnders(store, tiles)).find((x) => x.slot === 8)!;
const frame = tileAnim(anim, DEFAULT_LIMITS).frames[0]!, edge = anim.w > anim.h ? px565(frame, anim.w, 0, anim.h / 2 | 0) : px565(frame, anim.w, anim.w / 2 | 0, 0);
ok(red(edge), 'GIF animado: o fundo aparece em volta dos quadros');

// ---------- D200 e N4 ----------
const ws = new Workspaces({ store, profiles: new Profiles(store) });
{
  const s = ws.ensureD200().store, id = s.cfg.current;
  for (const action of [{ type: 'resources', res: 'all' }, { type: 'widget', kind: 'clock' }, { type: 'widget', kind: 'notifications' }, { type: 'notif', op: 'up' }]) {
    s.getPage(id)!.buttons[19] = { ...emptyButton(), action } as any;
    const plain = (await d200Surface(s, id, 19)).toBuffer('image/png');
    s.getPage(id)!.buttons[19]!.bg = RED;
    const cv = await d200Surface(s, id, 19);
    ok(cv.width === 458 && cv.height === 196 && red(at(cv, 2, 2)) && red(at(cv, 455, 2)), `D200 janela larga: ${action.type}`);
    delete s.getPage(id)!.buttons[19]!.bg; ok((await d200Surface(s, id, 19)).toBuffer('image/png').equals(plain), `D200 sem fundo idêntico: ${action.type}`);
  }
  s.getPage(id)!.buttons[0] = { ...emptyButton(), label: 'Nome', action: { type: 'text', text: 'a' }, bg: RED } as any;
  ok(red(at(await d200Surface(s, id, 0), 1, 194)), 'D200: nome sem tarja');
  const n4 = ws.ensureN4().store, nid = n4.cfg.current;
  n4.getPage(nid)!.buttons[0] = { ...emptyButton(), label: 'Nome', action: { type: 'widget', kind: 'clock' } } as any;
  const layer = await n4Surface(n4, nid, 0, {}, createCanvas(112, 112));
  ok(at(layer, 1, 1)[3] === 0 && at(layer, 1, 110)[3] === 0, 'N4 com fundo do aparelho: widget e nome sem placa');
  n4.cfg.plate = 50; ok(at(await n4Surface(n4, nid, 0, {}, createCanvas(112, 112)), 1, 1)[3]! > 100, 'N4: a placa volta se pedida');
}

// ---------- backup ----------
ok(bgFiles(store.cfg).includes(RED), 'arquivos citados');
store.cfg.plate = 25;
const exp: any = exportBackup(store, false), back = parseBackup(exp, store.slots).cfg;
ok(typeof exp.files[RED] === 'string' && back.pages[0]!.buttons[0]!.bg === RED && back.plate === 25, 'backup leva e traz o fundo do botão e a placa');
ok(!parseBackup({ ...exp, files: {} }, store.slots).cfg.pages[0]!.buttons[0]!.bg, 'sem o arquivo, sem fundo');
ok(new Profiles(store).ownImages().has(RED), 'a limpeza conhece o fundo do botão');

// ---------- rotas ----------
const data = path.join(TMP, 'http');
const srv = spawn(process.execPath, ['src/main.ts'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, DECK_DATA: data, DECK_PORT: String(PORT), DECK_NOFOCUS: '1', DECK_N4: 'mock', DECK_D200: 'mock' }, stdio: 'ignore' });
const url = `http://127.0.0.1:${PORT}`, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
try {
  for (let k = 0; k < 80 && !(await fetch(url + '/api/status').then(() => true, () => false)); k++) await sleep(100);
  const send = (method: string, p: string, body: any, type = 'application/json') => fetch(url + p, { method, headers: { 'Content-Type': type }, body: type === 'application/json' ? JSON.stringify(body) : body });
  const upload = (p: string, body: Buffer, type = 'application/octet-stream') => send('POST', p, body, type);
  const cfg = async (dev = '') => (await fetch(url + '/api/config' + dev)).json() as Promise<any>;
  const file = (f: string) => fs.existsSync(path.join(data, 'uploads', f));
  const png = solid(64, 64, '#0f0').toBuffer('image/png'), c = await cfg(), id = c.pages[0].id;
  ok((await upload(`/api/button/${id}/0/bg`, png, 'text/plain')).status === 400, 'tipo errado recusado');
  ok((await upload(`/api/button/${id}/0/bg`, out.subarray(0, g.end()))).status === 400, 'GIF recusado');
  ok((await upload(`/api/button/${id}/0/bg`, Buffer.from('lixo'))).status === 400, 'lixo recusado');
  const n4 = await cfg('?dev=n4'); ok((await upload(`/api/button/${n4.pages[0].id}/0/bg?dev=n4`, png)).status === 400, 'N4: fundo fica nas configurações');
  const d2 = await cfg('?dev=d200'); ok((await upload(`/api/button/${d2.pages[0].id}/19/bg?dev=d200`, png)).status === 200, 'D200: aceita na janela larga');
  ok((await upload(`/api/button/${id}/0/bg`, png)).status === 200, 'envia');
  const first = (await cfg()).pages[0].buttons[0].bg; ok(first && file(first), 'guardado');
  ok((await upload(`/api/button/${id}/1/bg`, png)).status === 200, 'outro botão, outra imagem');
  const second = (await cfg()).pages[0].buttons[1].bg; ok(second !== first && file(first), 'independentes');
  ok((await send('POST', `/api/swap/${id}/0/2`, {})).status === 200 && (await cfg()).pages[0].buttons[2].bg === first && file(first), 'mover leva o fundo');
  ok((await upload(`/api/button/${id}/2/bg`, png)).status === 200 && !file(first), 'trocar apaga o anterior');
  const third = (await cfg()).pages[0].buttons[2].bg;
  ok((await send('POST', '/api/profiles/create', { name: 'copia', copyFrom: 'main' })).status === 200 && (await cfg()).pages[0].buttons[2].bg === third, 'perfil copiado divide o arquivo');
  ok((await send('PUT', `/api/button/${id}/2`, { label: '', action: null, clearImage: true, clearBg: true })).status === 200 && file(third), 'limpar não apaga o que o outro perfil usa');
  ok((await send('PUT', `/api/button/${id}/1`, { clearBg: true })).status === 200 && file(second), 'idem');
  const prof = (await (await fetch(url + '/api/profiles')).json() as any);
  const copy = prof.active;
  ok((await send('POST', '/api/profiles/use', { id: 'main' })).status === 200 && (await fetch(`${url}/api/profiles/${copy}`, { method: 'DELETE' })).status === 200 && file(third) && file(second), 'main ainda usa: ficam');
  ok((await send('PUT', `/api/button/${id}/2`, { clearBg: true })).status === 200 && !file(third), 'sem mais uso: apaga');
  const np = await (await send('POST', '/api/page', { name: 'x' })).json() as any;
  ok((await upload(`/api/button/${np.id}/0/bg`, png)).status === 200, 'página nova');
  const gone = (await cfg()).pages.find((p: any) => p.id === np.id).buttons[0].bg;
  ok((await fetch(`${url}/api/page/${np.id}`, { method: 'DELETE' })).status === 200 && !file(gone), 'apagar a página apaga o fundo');
  // ícone e fundo são camadas independentes: o fundo embaixo, o ícone por cima, em qualquer ordem
  const dot = createCanvas(100, 100), dc = dot.getContext('2d'); dc.fillStyle = '#fff'; dc.fillRect(40, 30, 20, 20);   // PNG transparente com um quadrado branco no meio
  const icon = dot.toBuffer('image/png'), blueBg = solid(64, 64, '#0000ff').toBuffer('image/png');
  const btn = async (s: number) => (await cfg()).pages[0].buttons[s];
  const look = async (s: number) => { const img = await loadImage(Buffer.from(await (await fetch(`${url}/api/preview/${id}/${s}.png`)).arrayBuffer())), cv = createCanvas(img.width, img.height); cv.getContext('2d').drawImage(img, 0, 0); return cv; };
  const layered = async (s: number) => { const cv = await look(s); return blue(at(cv, 3, 3)) && Array.from({ length: cv.height }, (_, y) => at(cv, cv.width >> 1, y)).some((p) => p[0]! > 230 && p[1]! > 230 && p[2]! > 230); };
  const post = (s: number, kind: string) => (kind === 'bg' ? upload(`/api/button/${id}/${s}/bg`, blueBg) : kind === 'image' ? upload(`/api/button/${id}/${s}/image`, icon) : send('POST', `/api/button/${id}/${s}/icon`, { id: 'l:house', color: '#ffffff' }));
  for (const [s, order] of [[8, ['image', 'bg']], [9, ['bg', 'image']], [10, ['bg', 'icon']], [11, ['icon', 'bg']]] as const) {
    for (const kind of order) ok((await post(s, kind)).status === 200, `${order.join('+')}: envia ${kind}`);
    const b = await btn(s); ok(b.bg && b.image && file(b.bg) && file(b.image), `${order.join('+')}: tem os dois`);
    ok(await layered(s), `${order.join('+')}: fundo embaixo, ícone por cima`);
  }
  const both = await btn(8);
  ok((await send('PUT', `/api/button/${id}/8`, { clearImage: true })).status === 200 && (await btn(8)).bg === both.bg && file(both.bg) && !file(both.image), 'tirar o ícone não tira o fundo');
  const other = await btn(9);
  ok((await send('PUT', `/api/button/${id}/9`, { clearBg: true })).status === 200 && (await btn(9)).image === other.image && file(other.image) && !file(other.bg), 'tirar o fundo não tira o ícone');
  ok((await post(10, 'bg')).status === 200 && (await btn(10)).image, 'trocar o fundo mantém o ícone');
  ok((await send('POST', '/api/background/plate', { value: 30 })).status === 400, 'placa: só os valores da lista');
  ok((await send('POST', '/api/background/plate?dev=d200', { value: 50 })).status === 200 && (await cfg('?dev=d200')).plate === 50, 'placa no D200');
} finally { srv.kill(); }

console.log(`\n${n} verificações, ${fails} falha(s)`);
fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
process.exit(fails ? 1 : 0);
