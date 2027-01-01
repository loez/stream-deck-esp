// Tela do computador bloqueada: ajustes e imagens do screensaver, N4 e D200 (aparelhos virtuais) e a placa ESP (HTTP, com o app simulado por IPC).
// Instância temporária na porta 8867, sem mDNS e sem plugins, em modo de teste. Nada toca no USB nem no sistema.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createCanvas } from '@napi-rs/canvas';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-saver-')), dir = path.join(TMP, 'unit'), DATA = path.join(TMP, 'srv');
fs.mkdirSync(dir);
Object.assign(process.env, { DECK_DATA: dir, DECK_DRYRUN: '1', DECK_NOHID: '1', DECK_NOMDNS: '1', DECK_NORES: '1', DECK_NOPLUGINS: '1' });
const saver = await import('../src/screensaver.ts');
const lock = await import('../src/lock.ts');
const { Store, emptyButton } = await import('../src/config.ts');
const { Profiles } = await import('../src/profiles.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { createN4Manager } = await import('../src/n4/manager.ts');
const { createD200Manager } = await import('../src/d200/manager.ts');
const { VirtualDevice } = await import('../src/n4/mock.ts');
const { VirtualD200 } = await import('../src/d200/mock.ts');
const { lastPressOf } = await import('../src/press.ts');

let checks = 0; const fails: string[] = [];
const log = console.log;
const check = (ok: unknown, what: string, detail = '') => { checks++; if (ok) log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); log(`  ✗ ${what} ${detail}`); } };
const section = (t: string) => log(`\n== ${t}`);
console.log = () => {};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const until = async (f: () => boolean) => { for (let k = 0; k < 400 && !f(); k++) await sleep(10); return f(); };
const picture = (color: string, w = 900, h = 600) => { const cv = createCanvas(w, h), o = cv.getContext('2d'); o.fillStyle = color; o.fillRect(0, 0, w, h); o.fillStyle = '#fff'; o.fillRect(w / 3, h / 3, w / 3, h / 3); return cv.toBuffer('image/png'); };
const bytes = (m: Map<unknown, { data: Uint8ClampedArray }>) => [...m.entries()].map(([k, v]) => `${k}:${Buffer.from(v.data).toString('base64').length}:${Buffer.from(v.data).reduce((a, b, i) => (a + b * (i % 97 + 1)) % 1_000_000_007, 0)}`).sort().join(' ');

section('ajustes e imagens');
check(saver.getSaver('n4').mode === 'off' && saver.getSaver('d200').mode === 'off' && saver.getSaver('esp:320x240').mode === 'keep', 'padrão = o comportamento de antes (USB apaga, placa mantém)');
check(saver.setSaver('n4', { mode: 'keep' }) === null && saver.setSaver('n4', { brightness: 5 }) === null && saver.setSaver('n4', { nada: 1 }) === null && saver.setSaver('../x', { mode: 'off' }) === null, 'valores inválidos são recusados');
check(['n4', 'd200', 'esp:320x240'].every((k) => saver.getSaver(k).sleep === 'off'), 'repouso: o padrão é apagar, nos três aparelhos');
check(saver.setSaver('esp:800x480', { sleep: 'screensaver', sleepBrightness: 70 })?.sleep === 'screensaver' && saver.getSaver('esp:800x480').mode === 'keep' && saver.getSaver('esp:800x480').brightness === 40, 'repouso na placa: ajustes próprios, sem mexer nos do bloqueio');
check(saver.setSaver('esp:800x480', { sleep: 'x' }) === null && saver.setSaver('esp:800x480', { sleepBrightness: 5 }) === null && saver.setSaver('esp:800x480', { sleepImage: 'ss_1_1.jpg' }) === null, 'valores de repouso inválidos são recusados');
for (const id of ['n4', 'd200']) check(saver.setSaver(id, { sleep: 'keep' }) === null && saver.setSaver(id, { sleep: 'screensaver' }) === null && saver.setSaver(id, { sleep: 'off' })?.sleep === 'off', `repouso no ${id}: só apagar`);
await saver.addSaverImage('n4', picture('#222'), true).then(() => check(false, 'N4 recusa imagem de repouso'), () => check(true, 'N4 recusa imagem de repouso'));
{
  const a = await saver.addSaverImage('esp:800x480', picture('#a2a'), true), b = await saver.addSaverImage('esp:800x480', picture('#2aa'), true);
  check(!saver.saverImagePath(a) && saver.getSaver('esp:800x480').sleepImage === b && saver.getSaver('esp:800x480').images.length === 0, 'imagem do repouso: uma só, separada das do bloqueio');
  check(saver.setSaver('esp:800x480', { sleepImage: '' })?.sleepImage === '' && !saver.saverImagePath(b), 'e pode ser tirada');
}
check(await saver.importSaver('esp:800x480', { prefs: { mode: 'off' }, files: {} }) && saver.getSaver('esp:800x480').sleep === 'off', 'backup sem o ajuste de repouso: apagar');
check(saver.setSaver('n4', { images: ['ss_1_1.jpg'] }) === null, 'não aceita imagem que não foi enviada');
await saver.addSaverImage('n4', Buffer.from('não é imagem')).then(() => check(false, 'lixo recusado'), () => check(true, 'arquivo que não é imagem é recusado'));
const red = await saver.addSaverImage('n4', picture('#c22')), blue = await saver.addSaverImage('n4', picture('#22c'));
check(saver.getSaver('n4').images.join() === `${red},${blue}` && saver.saverImagePath(red) && !saver.saverImagePath('../prefs.json'), 'imagens guardadas, só pelo nome gerado');
check(saver.getSaver('d200').images.length === 0, 'cada aparelho tem as suas');
const p = { ...saver.getSaver('n4'), interval: 60, offMin: 5 };
check([0, 59_000, 60_000, 120_000].map((t) => saver.saverFrame(p, 0, t).image).join() === '0,0,1,0', 'rodízio pelo intervalo escolhido');
check(!saver.saverFrame(p, 0, 299_000).expired && saver.saverFrame(p, 0, 300_000).expired, '"apagar depois de"');
saver.setSaver('n4', { images: [blue] });
check(!saver.saverImagePath(red) && saver.saverImagePath(blue), 'imagem tirada sai do disco');
for (const [kind, w, h] of [['esp', 320, 240], ['esp', 1024, 600], ['n4', 800, 480], ['d200', 1244, 720]] as const) {
  const cv = await saver.composeSaver(kind, w, h, saver.getSaver('n4'), saver.saverFrame(p, Date.now(), Date.now()));
  check(cv.width === w && cv.height === h, `cena ${kind} ${w}x${h}`);
}
{
  const f = saver.saverFrame(p, Date.now(), Date.now()), noImg = { ...p, images: [] };
  const a = (await saver.composeSaver('esp', 320, 240, noImg, { ...f, image: -1 })).toBuffer('image/png'), b = (await saver.composeSaver('esp', 320, 240, noImg, { ...f, image: -1 }, { noClock: true })).toBuffer('image/png');
  check(!a.equals(b), 'computador indo dormir: sai o relógio (não fica hora parada)');
}

const esp = new Store(path.join(dir, 'config.json'), path.join(dir, 'settings.json'));
const workspaces = new Workspaces({ store: esp, profiles: new Profiles(esp, dir) }, { dir });
const info = { path: 'c', vendorId: 0x2207, productId: 0x0019, usagePage: 0x0c, usage: 1, interface: 0, serial: 'S1' };
const n4info = { path: 'p', vendorId: 0x5548, productId: 0x1021, usagePage: 0xffa0, usage: 1, serial: 'S1' };
const backend = (i: any) => async () => ({ list: async () => [i], open: async () => ({ close: async () => {} }) as any });

for (const id of ['n4', 'd200'] as const) {
  section(id);
  const ws = id === 'n4' ? workspaces.ensureN4() : workspaces.ensureD200(), store = ws.store;
  const pg = store.getPage(store.cfg.current)!; pg.buttons[0] = { ...emptyButton(), label: 'SEGREDO', action: { type: 'text', text: 'x' } }; store.cfg.rev++; store.bumpSlot(pg.id, 0);
  const devices: any[] = [];
  const open = async () => { const d = id === 'n4' ? new VirtualDevice() : new VirtualD200(); devices.push(d); return d as any; };
  const opts = { workspaces, host: null, dir: path.join(dir, 'm-' + id), allowHid: true, mock: false, scanMs: 10, open };
  const m = id === 'n4' ? createN4Manager({ ...opts, backend: backend(n4info) }) : createD200Manager({ ...opts, backend: backend(info) });
  const count = id === 'n4' ? 14 : 14;
  m.setEnabled(true);
  check(await until(() => devices.length === 1 && devices[0].images.size === count), 'conectado e pintado', `${devices.length} ${devices[0]?.images.size} ${m.status().state}`);
  await sleep(300);
  const dev = devices[0], normal = bytes(dev.images), normalLight = dev.brightness;
  saver.setSaver(id, { mode: 'screensaver', brightness: 30 });
  if (new Date().getSeconds() >= 50) await sleep((61 - new Date().getSeconds()) * 1000);   // a cena tem relógio: esperar antes de bloquear, para desenhar e comparar no mesmo minuto
  lock.setLocked(true); m.setSuspended('lock', true);
  check(await until(() => dev.brightness === 30 && bytes(dev.images) !== normal), 'bloqueado: screensaver com o brilho escolhido');
  check(!dev.closed && !dev.asleep && dev.images.size === count, 'o aparelho continua aberto e aceso');
  const scene = bytes(dev.images), before = lastPressOf(store);
  dev.emit({ t: 'key', i: 0, down: true }); dev.emit({ t: 'key', i: 0, down: false });
  if (id === 'n4') { dev.emit({ t: 'dialTurn', i: 0, delta: 1 }); dev.emit({ t: 'dialPress', i: 0, down: true }); dev.emit({ t: 'dialPress', i: 0, down: false }); dev.emit({ t: 'swipe', dir: 'left' }); dev.emit({ t: 'zoneTap', i: 1 }); }
  const cur = store.cfg.current; await sleep(250);
  check(lastPressOf(store) === before && store.cfg.current === cur && bytes(dev.images) === scene, 'nenhuma tecla, toque ou knob faz nada', `${lastPressOf(store) === before} ${store.cfg.current === cur} ${bytes(dev.images) === scene} ${JSON.stringify(lastPressOf(store))}`);
  pg.buttons[0] = { ...pg.buttons[0]!, label: 'OUTRO' }; store.cfg.rev++; store.bumpSlot(pg.id, 0); await sleep(250);
  check(bytes(dev.images) === scene, 'mudança nos botões não aparece enquanto bloqueado');
  pg.buttons[0] = { ...pg.buttons[0]!, label: 'SEGREDO' }; store.cfg.rev++; store.bumpSlot(pg.id, 0);
  lock.setLocked(false); m.setSuspended('lock', false);
  check(await until(() => bytes(dev.images) === normal && dev.brightness === normalLight), 'desbloqueado: todas as teclas voltam, com o brilho normal');

  lock.setLocked(true); m.setSuspended('lock', true);
  await until(() => dev.brightness === 30);
  m.setSuspended('sleep', true);
  check(await until(() => dev.closed), 'computador dorme: apaga e solta, como antes');
  m.setSuspended('sleep', false);
  check(await until(() => devices.length === 2 && devices[1].images.size === count && devices[1].brightness === 30), 'acorda ainda bloqueado: volta direto ao screensaver');
  check(bytes(devices[1].images) !== normal, 'sem passar pelo conteúdo dos botões');
  lock.setLocked(false); m.setSuspended('lock', false);
  check(await until(() => bytes(devices[1].images) === normal), 'e desbloqueia normal');

  for (const mode of ['off', 'screensaver'] as const) {
    saver.setSaver(id, { mode, brightness: 30 });
    const last = () => devices[devices.length - 1];
    lock.setSleeping(true); m.setSuspended('sleep', true);
    check(await until(() => last().closed), `bloqueio ${mode}: repouso sem bloqueio apaga`);
    const n = devices.length;
    lock.setLocked(true); m.setSuspended('lock', true); await sleep(100);   // como no macOS: o bloqueio chega depois do suspend
    check(devices.length === n && last().closed, `bloqueio ${mode}: o bloqueio durante o repouso não reacende`);
    lock.setSleeping(false); m.setSuspended('sleep', false);
    if (mode === 'screensaver') check(await until(() => devices.length === n + 1 && last().brightness === 30 && !last().closed && !last().asleep), `bloqueio ${mode}: acorda bloqueado, volta ao screensaver`);
    else { await sleep(200); check(last().closed || last().asleep, `bloqueio ${mode}: acorda bloqueado, continua apagado`); }
    lock.setLocked(false); m.setSuspended('lock', false);
    check(await until(() => !last().closed && !last().asleep && bytes(last().images) === normal), `bloqueio ${mode}: desbloqueia normal`);
  }
  devices.splice(1, devices.length - 2);   // o que vem a seguir olha o aparelho atual em devices[1]

  saver.setSaver(id, { mode: 'off' });
  lock.setLocked(true); m.setSuspended('lock', true);
  check(await until(() => (id === 'n4' ? devices[1].closed : devices[1].asleep)), 'modo apagar: como antes');
  lock.setLocked(false); m.setSuspended('lock', false);
  check(await until(() => { const d = devices[devices.length - 1]; return !d.closed && !d.asleep && d.images.size === count; }), 'e volta');
  await m.stop();
}

// ---------- placa ESP, pelo servidor ----------
section('placa ESP');
const PORT = 8867;
let srv: ChildProcess | null = null;
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any; raw: Buffer }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => {
    const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { const raw = Buffer.concat(ch); let j: any; try { j = JSON.parse(raw.toString()); } catch { /* */ } resolve({ status: res.statusCode || 0, json: j, raw }); });
  });
  r.on('error', reject); r.end(b);
});
const power = async (v: string) => { srv!.send({ power: v }); await sleep(200); };
try {
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, DECK_DATA: DATA, DECK_PORT: String(PORT), DECK_NOFOCUS: '1' }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  for (let i = 0; ; i++) { try { await req('GET', '/api/config'); break; } catch (e) { if (i > 100) throw e; await sleep(150); } }
  const token = fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim(), board = { 'X-Deck': token };
  const poll = (cap = 'tiles,anim,slide,saimg', extra = '') => req('GET', `/api/deck?w=320&h=240&ppi=143&cap=${cap}${extra}`, undefined, board).then((r) => r.json);
  await req('PUT', '/api/button/1/0', { label: 'SEGREDO', action: { type: 'text', text: 'x' } });
  const normal = await poll();
  let st = (await req('GET', '/api/screensaver')).json;
  check(st.available === true && st.mode === 'keep' && st.modes.join() === 'keep,off,screensaver', 'a página recebe os modos da placa', JSON.stringify(st));
  await power('lock-screen');
  let d = await poll();
  check(JSON.stringify(d.buttons) === JSON.stringify(normal.buttons) && d.ss === undefined && d.off === false, 'padrão: a placa continua como sempre');
  check((await req('POST', '/api/press/0', undefined, board)).status === 423, 'e o toque é recusado');
  await power('unlock-screen');

  check((await req('POST', '/api/screensaver', { mode: 'screensaver', brightness: 20 })).json?.ok === true, 'escolhe o screensaver');
  check((await req('POST', '/api/screensaver', { mode: 'x' })).status === 400 && (await req('POST', '/api/screensaver', '{"mode":"off"}', { 'Content-Type': 'text/plain' })).status === 400, 'pedido inválido recusado');
  const up = await req('POST', '/api/screensaver/image', picture('#2a6'), { 'Content-Type': 'application/octet-stream' });
  check(up.json?.ok === true && (await req('GET', `/api/screensaver/image/${up.json.name}`)).status === 200, 'envia a imagem', up.raw.toString());
  check((await req('POST', '/api/screensaver/image', Buffer.from('oi'), { 'Content-Type': 'application/octet-stream' })).status === 400, 'envio que não é imagem: recusado');
  check((await req('GET', '/api/screensaver/preview.png')).raw.subarray(1, 4).toString() === 'PNG', 'prévia');
  check((await req('GET', '/api/screensaver', undefined, { Origin: 'http://exemplo.com' })).status === 403, 'site de fora não acessa');
  check(JSON.stringify((await poll()).buttons) === JSON.stringify(normal.buttons), 'desbloqueado nada muda');
  await power('lock-screen');
  d = await poll();
  check(d.ss === true && d.off === false && d.bl === 51 && d.blu === 255 && d.buttons.length === 1 && d.buttons[0].w === 320 && d.buttons[0].h === 240 && d.top === 0 && d.page === '', 'bloqueado: um botão do tamanho da tela, com o brilho escolhido', JSON.stringify(d));
  check(!JSON.stringify(d).includes('SEGREDO'), 'sem nome nenhum');
  const img = await req('GET', '/api/img/0.raw', undefined, board);
  check(img.raw.length === 320 * 240 * 2, 'imagem da tela inteira', String(img.raw.length));
  check((await req('GET', '/api/img/0.z', undefined, board)).raw.length <= img.raw.length && (await req('GET', '/api/img/1.raw', undefined, board)).status === 404 && (await req('GET', '/api/anim/0.bin', undefined, board)).status === 404, 'nenhuma outra imagem nem animação');
  for (const route of ['/api/press/0', '/api/swipe/next', '/api/slide/0?v=10&p=2']) { const r = await req('POST', route, undefined, board); check(r.status === 200 && r.json.quiet === true, `toque ignorado em silêncio: ${route}`, r.raw.toString()); }
  await req('POST', '/api/lock-policy', { ignore: false });
  check((await req('POST', '/api/press/0', undefined, board)).json?.quiet === true, 'mesmo com "ignorar a placa" desligado, o screensaver não executa nada');
  await req('POST', '/api/lock-policy', { ignore: true });
  await power('unlock-screen');
  await req('POST', '/api/screensaver', { sleep: 'keep' });
  await power('lock-screen');
  d = await poll();
  await power('suspend');
  const asleep = await poll();
  check(asleep.buttons[0].img !== d.buttons[0].img, 'manter no repouso, já bloqueado: fica a tela do bloqueio, sem o relógio');
  await power('resume');
  await req('POST', '/api/screensaver', { sleep: 'off' });

  // placa com modo autônomo e repouso nunca escolhido: como antes (a placa recebe a página e passa para o modo autônomo, com o relógio)
  await req('POST', '/api/standalone', { enabled: true, page: (await req('GET', '/api/config')).json.current });
  await req('POST', '/api/screensaver', { sleepChosen: false });
  await power('suspend');
  const alone = await poll();
  check(alone.sa !== '0' && alone.off === false, 'modo autônomo sem escolha de repouso: não apaga ao dormir');
  await power('resume');
  await req('POST', '/api/screensaver', { sleep: 'off' });
  await power('suspend');
  check((await poll()).off === true, 'modo autônomo com "apagar" escolhido: apaga');
  await power('resume');
  await req('POST', '/api/standalone', { enabled: false });

  const old = await poll('');
  check(old.buttons.length === old.cols * old.rows && old.ss === true && !old.tiles, 'firmware antigo: a imagem repartida pela grade');
  check((await req('GET', `/api/img/${old.buttons.length - 1}.raw`, undefined, board)).raw.length === old.w * old.h * 2, 'cada pedaço no tamanho do botão');

  await req('POST', '/api/screensaver', { mode: 'off' });
  d = await poll();
  check(d.off === true && d.ss === true && !JSON.stringify(d).includes('SEGREDO'), 'modo apagar: tela apagada, sem conteúdo dos botões');
  check((await poll(undefined, '&woke=1')).off === true, 'acordar por toque mostra só o aviso');
  await req('POST', '/api/screensaver', { mode: 'screensaver' });
  await power('unlock-screen');
  check((await req('POST', '/api/press/0', undefined, board)).json?.quiet === true, 'recém-desbloqueado, placa ainda na tela de bloqueio: o toque não age');
  d = await poll();
  check(JSON.stringify(d.buttons) === JSON.stringify(normal.buttons) && d.off === false && d.bl === normal.bl && d.ss === undefined, 'desbloqueado: a página volta inteira');
  await poll();
  const pressed = (await req('POST', '/api/press/0', undefined, board)).json;
  check(pressed?.ok === true && !pressed.quiet, 'e os toques voltam a agir');

  section('repouso separado do bloqueio');
  st = (await req('GET', '/api/screensaver')).json;
  check(st.sleep === 'off' && st.sleeps?.join() === 'off,keep,screensaver', 'a página recebe o ajuste e as opções de repouso', JSON.stringify(st));
  const raw = async () => (await req('GET', '/api/img/0.raw', undefined, board)).raw;
  const isPage = (x: any) => JSON.stringify(x.buttons) === JSON.stringify(normal.buttons) && x.ss === undefined && x.off === false;
  const isLockScreen = (x: any, mode: string) => x.ss === true && x.page === '' && x.off === (mode === 'off');
  const quiet = async () => (await req('POST', '/api/press/0', undefined, board)).json?.quiet === true;
  const up2 = await req('POST', '/api/screensaver/image?for=sleep', picture('#a62'), { 'Content-Type': 'application/octet-stream' });
  st = (await req('GET', '/api/screensaver')).json;
  check(up2.json?.ok === true && st.sleepImage === up2.json.name && st.images.length === 1, 'envia a imagem do repouso, separada');
  check((await req('GET', '/api/screensaver/preview.png?for=sleep')).raw.subarray(1, 4).toString() === 'PNG', 'prévia do repouso');
  for (const mode of ['keep', 'off', 'screensaver'] as const) {
    for (const sleepMode of ['off', 'keep', 'screensaver'] as const) for (const lockedFirst of [false, true]) {
      const name = `bloqueio ${mode}, repouso ${sleepMode}${lockedFirst ? ', já bloqueado' : ''}`;
      await req('POST', '/api/screensaver', { mode, sleep: sleepMode, sleepBrightness: 70 });
      if (lockedFirst) await power('lock-screen');
      await power('suspend');
      if (!lockedFirst) {   // antes de o aviso de bloqueio chegar
        d = await poll();
        check(sleepMode === 'keep' ? isPage(d) : d.off === (sleepMode === 'off') && d.page === '' && !JSON.stringify(d).includes('SEGREDO'), `${name}: suspend`, JSON.stringify(d));
        await power('lock-screen');
      }
      d = await poll();
      if (sleepMode === 'off') check(d.off === true && d.ss === true && (await raw()).every((b) => b === 0) && (await poll(undefined, '&woke=1')).off === true, `${name}: tela apagada`, JSON.stringify(d));
      else if (sleepMode === 'screensaver') {
        const first = await raw();
        check(d.off === false && d.ss === false && d.bl === 179 && d.buttons.length === 1 && first.some((b) => b !== 0) && (await poll()).buttons[0].img === d.buttons[0].img, `${name}: imagem parada com o brilho do repouso, sem "ss" (o firmware não apaga)`, JSON.stringify(d));
      } else check(lockedFirst && mode !== 'keep' ? isLockScreen(d, mode) : isPage(d), `${name}: fica o que estava`, JSON.stringify(d));
      if (mode !== 'keep' || sleepMode !== 'keep') check(await quiet(), `${name}: toque não age`);
      await power('resume');
      d = await poll();
      check(mode === 'keep' ? isPage(d) : isLockScreen(d, mode), `${name}: acorda bloqueado, vale o bloqueio`, JSON.stringify(d));
      await power('unlock-screen');
      check(isPage(await poll()), `${name}: desbloqueado, a página volta`);
      await poll();
    }
  }
  await req('POST', '/api/screensaver', { mode: 'keep', sleep: 'screensaver' });
  await power('suspend');
  check((await poll(undefined, '&sa=12345')).ss === true, 'placa com perfil autônomo: vai com "ss" (assume o modo autônomo no brilho normal)');
  check((await poll(undefined, '&sa=')).ss === false && (await poll(undefined, '&sa=0')).ss === false, 'sem perfil autônomo (o firmware manda "sa" vazio): sem "ss"');
  await power('resume'); await poll(); await poll();
  await req('POST', '/api/screensaver', { mode: 'screensaver', sleep: 'screensaver' });

  section('backup');
  const bk = (await req('GET', '/api/backup')).json;
  check(bk.screensaver?.prefs.mode === 'screensaver' && Object.keys(bk.screensaver.files).length === 2, 'o backup leva os ajustes e a imagem');
  await req('POST', '/api/screensaver', { mode: 'keep', sleep: 'off', sleepImage: '', images: [] });
  check((await req('POST', '/api/backup', bk)).json?.ok === true, 'restaurar');
  st = (await req('GET', '/api/screensaver')).json;
  check(st.mode === 'screensaver' && st.sleep === 'screensaver' && st.sleepBrightness === 70 && (await req('GET', `/api/screensaver/image/${st.sleepImage}`)).status === 200 && st.brightness === 20 && st.images.length === 1 && (await req('GET', `/api/screensaver/image/${st.images[0]}`)).status === 200, 'voltaram', JSON.stringify(st));
  const plain = { ...bk }; delete plain.screensaver;
  await req('POST', '/api/backup', plain);
  check((await req('GET', '/api/screensaver')).json.images.length === 1, 'backup antigo (sem screensaver) não mexe nos ajustes');
} catch (e) { fails.push('erro: ' + (e instanceof Error ? e.stack : e)); log(e); }
finally { srv?.kill(); }

fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
log(`\n${'='.repeat(60)}\n${checks} verificações, ${fails.length} falha(s)`); for (const f of fails) log(' - ' + f);
process.exit(fails.length ? 1 : 0);
