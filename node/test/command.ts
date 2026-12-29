// "Executar comando": segurança (desligado por padrão, só localhost, importação), execução real no shell deste sistema (comandos inofensivos em pasta temporária),
// apertar/soltar/segurar no N4 e no D200 virtuais e na placa ESP, texto na tecla. Argumentos do Windows são conferidos em qualquer sistema. Nada de USB nem rede externa. Porta 8857.
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-cmd-')), DATA = path.join(TMP, 'data'), HOME = path.join(TMP, 'home');
fs.mkdirSync(HOME, { recursive: true });
const base = { HOME, USERPROFILE: HOME, SHELL: '/bin/sh', DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_NORES: '1', DECK_NOHID: '1', DECK_NOUSB: '1', DECK_NOIPGEO: '1' };
Object.assign(process.env, base, { DECK_DATA: path.join(TMP, 'local') });
delete process.env.DECK_DRYRUN; delete process.env.DECK_PLATFORM;
const { ROOT } = await import('../src/env.ts');
const { platform } = await import('../src/platform/index.ts');
const { winShellArgs } = await import('../src/platform/win.ts');
const cmd = await import('../src/command.ts');
const { cleanAction } = await import('../src/actions.ts');
const { stripCommands } = await import('../src/backup.ts');
const { createCanvas } = await import('@napi-rs/canvas');

let checks = 0; const fails: string[] = [];
const log = console.log;
const check = (ok: boolean, what: string, detail: unknown = '') => { checks++; if (ok) log(`  ✓ ${what}`); else { fails.push(what); log(`  ✗ ${what} ${JSON.stringify(detail)}`); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (fn: () => unknown, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(50); } return false; };
const read = (f: string) => { try { return fs.readFileSync(f, 'utf8').replace(/\s+/g, ''); } catch { return ''; } };
const file = (name: string) => path.join(TMP, name);
const append = (name: string, mark: string) => `echo ${mark}>>"${file(name)}"`;
const node = (js: string) => `"${process.execPath}" -e "${js}"`;   // aspas e caminho com espaço: também exercita o cmd.exe no Windows
const O = { timeout: 30000, maxBytes: 1000 };

log('— argumentos do cmd.exe (Windows, conferidos aqui)');
const line = (c: string) => winShellArgs(c)[3]!;
check(winShellArgs('echo oi').slice(0, 3).join(' ') === '/d /s /c' && line('echo oi') === '"chcp 65001>nul & echo oi"', 'texto entre um par de aspas do /s', winShellArgs('echo oi'));
check(line('"C:\\Program Files\\x\\a.exe" "um dois" && echo %TEMP% | more') === '"chcp 65001>nul & "C:\\Program Files\\x\\a.exe" "um dois" && echo %TEMP% | more"', 'aspas, && e | passam como digitados');
check(line('C:\\s\\liga.ps1 -Nome a').includes('powershell -NoProfile -ExecutionPolicy Bypass -File "C:\\s\\liga.ps1" -Nome a'), '.ps1 sem aspas vai pelo PowerShell', line('C:\\s\\liga.ps1 -Nome a'));
check(line('& "C:\\meus scripts\\x.PS1"').includes('-File "C:\\meus scripts\\x.PS1""'), '.ps1 entre aspas e com &', line('& "C:\\meus scripts\\x.PS1"'));
check(!line('C:\\s\\tarefa.bat').includes('powershell') && !line('notepad C:\\s\\x.ps1').includes('powershell'), '.bat direto; .ps1 como argumento não muda');

log('— execução neste sistema');
let r = await platform.runShell('echo ola', O); check(r.code === 0 && r.out.trim() === 'ola', 'saída capturada', r);
r = await platform.runShell(node("process.stderr.write('ruim');process.exit(3)"), O); check(r.code === 3 && r.err.includes('ruim'), 'código e erro', r);
r = await platform.runShell(node("process.stdout.write('x'.repeat(100000))"), O); check(r.code === 0 && r.out.length === 1000, 'saída limitada', r.out.length);
let t0 = Date.now(); r = await platform.runShell(node('setTimeout(()=>{},60000)'), { ...O, timeout: 500 }); check(r.timedOut && Date.now() - t0 < 8000, 'passou do tempo: encerrado e informado', r);
const dry = spawnSync(process.execPath, ['--input-type=module', '-e', `const { platform } = await import('./src/platform/index.ts'); await platform.runShell(${JSON.stringify(append('seco', 'x'))}, { timeout: 5000, maxBytes: 10 });`], { cwd: ROOT, env: { ...process.env, DECK_DRYRUN: '1' }, encoding: 'utf8' });
check(dry.status === 0 && !fs.existsSync(file('seco')), 'DECK_DRYRUN não executa', dry.stderr);

log('— permissão, limites e arquivo de saída');
const ctx = { store: null as any };
check(!cmd.commandsAllowed(), 'desligado por padrão');
let res = await cmd.runCommandAction({ type: 'command', down: append('off', 'x') }, ctx); await sleep(300);
check(!res[0] && res[1] === cmd.DISABLED && !fs.existsSync(file('off')), 'desligado: erro claro e nada roda', res);
cmd.allowCommands(true);
res = await cmd.runCommandAction({ type: 'command', down: 'echo gravado', file: file('saida.txt') }, ctx); check(res[0] && read(file('saida.txt')) === 'gravado', 'saída gravada no arquivo', res);
res = await cmd.runCommandAction({ type: 'command', down: 'echo til', file: '~/til.txt' }, ctx); check(res[0] && read(path.join(HOME, 'til.txt')) === 'til', '~/ vira a pasta do usuário', res);
res = await cmd.runCommandAction({ type: 'command', down: 'echo x', file: 'relativo.txt' }, ctx); check(!res[0], 'arquivo de saída precisa de caminho completo', res);
const slow = { type: 'command', down: node('setTimeout(()=>{},3000)') };
t0 = Date.now(); const four = await Promise.all([1, 2, 3, 4].map(() => cmd.runCommandAction(slow, ctx)));
check(four.every((x) => x[0] && x[1] === 'executando…') && Date.now() - t0 < 2800, 'comando demorado não prende o toque', four);
res = await cmd.runCommandAction(slow, ctx); check(!res[0] && /demais/.test(res[1]), 'limite de execuções simultâneas', res);
check(await until(() => cmd.runningCommands() === 0), 'os demorados terminam sozinhos');

log('— validação');
const bad = (a: any, nested = false) => { try { cleanAction(a, nested); return false; } catch { return true; } };
check(bad({ type: 'command' }) && bad({ type: 'command', down: 'a\nb' }) && bad({ type: 'command', down: 'x'.repeat(2001) }), 'vazio, com quebra de linha ou longo demais: recusado');
check(JSON.stringify(cleanAction({ type: 'command', down: ' a ', up: 'b', show: true, extra: 1 }, false)) === '{"type":"command","down":"a","up":"b","show":true}', 'só os campos conhecidos');
check(JSON.stringify(cleanAction({ type: 'command', down: 'a', up: 'b', show: true }, true)) === '{"type":"command","down":"a"}', 'passo de sequência: sem "soltar" nem texto na tecla');
const c = (x: string) => ({ type: 'command', down: x }), url = { type: 'url', url: 'http://a' };
const fake: any = { pages: [{ buttons: [{ action: c('1'), alt: c('2') }, { action: { type: 'multi', mode: 'seq', steps: [c('3'), url] } }, { action: { type: 'multi', mode: 'cycle', steps: [c('4'), url] } }, { action: { type: 'rotate', left: c('5'), right: url } }, { action: { type: 'rotate', left: c('6') } }] }] };
const n = stripCommands(fake), bs = fake.pages[0].buttons;
check(n === 6 && !JSON.stringify(fake).includes('"command"'), 'tira comandos de botão, segurar, passos e giro', fake);
check(bs[0].action === null && !bs[0].alt && bs[1].action.steps.length === 1 && bs[2].action.mode === 'seq' && bs[3].action.right && bs[4].action === null, 'o resto continua', bs);

log('— servidor: HTTP, placa ESP e backup');
const PORT = 8857; let srv: ChildProcess | undefined, token = '';
const req = (method: string, p: string, body?: unknown, h: Record<string, string> = {}): Promise<{ status: number; json: any }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const q = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}), ...h } }, (s) => {
    const ch: Buffer[] = []; s.on('data', (d) => ch.push(d)); s.on('end', () => { let j: any; try { j = JSON.parse(Buffer.concat(ch).toString('utf8')); } catch { /* */ } resolve({ status: s.statusCode || 0, json: j }); });
  });
  q.on('error', reject); q.end(b);
});
try {
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_PORT: String(PORT) }, stdio: 'ignore' });
  if (!(await until(() => req('GET', '/api/config').then((x) => x.status === 200, () => false)))) throw new Error('servidor não subiu');
  token = fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim();
  const board = { 'X-Deck': token };
  const pid = (await req('GET', '/api/config')).json.current;
  const put = (slot: number, b: unknown) => req('PUT', `/api/button/${pid}/${slot}`, b);
  const press = (slot: number, q = '') => req('POST', `/api/press/${slot}${q}`, {}, board);
  const btn = async (slot: number) => (await req('GET', '/api/config')).json.pages.find((p: any) => p.id === pid).buttons[slot];

  check((await req('GET', '/api/commands')).json.allow === false, 'servidor novo: desligado');
  check((await req('POST', '/api/commands', { allow: true }, { Origin: 'http://exemplo.invalid' })).status === 403, 'outra origem não liga');
  check((await req('POST', '/api/commands', { allow: true }, { Host: 'exemplo.invalid' })).status === 403, 'outro Host não liga');
  check((await req('POST', '/api/commands', '{"allow":true}', { 'Content-Type': 'text/plain' })).status === 400, 'só aceita JSON');
  check((await req('POST', '/api/commands', { allow: 'sim' })).status === 400 && (await req('GET', '/api/commands')).json.allow === false, 'valor estranho não liga');
  check((await put(0, { action: { type: 'command', down: append('esp', 'd'), up: append('esp', 'u') } })).status === 200, 'salva o botão');
  check((await put(1, { action: { type: 'multi', mode: 'seq', steps: [{ type: 'command', down: node(`setTimeout(()=>require('fs').appendFileSync(process.argv[1],'p'),1800)`) + ` "${file('seq')}"` }, { type: 'command', down: append('seq', 'q') }] } })).status === 200, 'comando como passo');
  await put(2, { action: { type: 'command', down: append('curto', 'a') }, alt: { type: 'command', down: append('segurar', 'h'), up: append('segurar', 's') } });
  for (const [what, x] of [['toque', await press(0)], ['segurar', await press(2, '?long=1')], ['sequência', await press(1)], ['botão de testar', await req('POST', `/api/test/${pid}/0`, {})]] as const) check(x.json?.ok === false && /desligad/.test(x.json.msg), `desligado, ${what}: erro e nada roda`, x.json);
  await sleep(500); check(['esp', 'segurar', 'seq', 'curto'].every((f) => !fs.existsSync(file(f))), 'nenhum arquivo criado');
  check((await req('POST', '/api/commands', { allow: true })).json.allow === true, 'liga pela nossa página');
  const backup = (await req('GET', '/api/backup')).json;
  check(!JSON.stringify(backup.settings ?? {}).includes('allow') && !JSON.stringify(backup).includes('"allow"'), 'a permissão não vai no backup');
  check((await press(0)).json.ok === true && await until(() => read(file('esp')) === 'du'), 'ESP: "ao soltar" roda logo depois do "ao apertar"', read(file('esp')));
  check((await press(2)).json.ok === true && await until(() => read(file('curto')) === 'a') && !fs.existsSync(file('segurar')), 'toque curto: só a ação normal');
  check((await press(2, '?long=1')).json.ok === true && await until(() => read(file('segurar')) === 'hs') && read(file('curto')) === 'a', 'segurar: só a ação de segurar (apertar e soltar)', read(file('segurar')));
  await press(1); check(await until(() => read(file('seq')) === 'pq'), 'sequência espera cada comando', read(file('seq')));

  await put(3, { action: { type: 'command', down: 'echo 42 graus', show: true }, label: 'temp' });
  const before = (await btn(3)).imgrev;
  await press(3); check(await until(async () => (await btn(3)).imgrev === before + 1), 'mostrar na tecla: redesenha quando o texto chega');
  await press(3); await sleep(1500); check((await btn(3)).imgrev === before + 1, 'mesmo texto: nada é reenviado');
  check((await btn(3)).label === 'temp', 'o título salvo não muda');

  // fundo próprio + "mostrar na tecla": o nome vai gravado na imagem; a saída só muda a imagem quando muda, e o fundo continua aparecendo
  const bytes = (p: string, body?: Buffer): Promise<{ status: number; data: Buffer }> => new Promise((resolve, reject) => {
    const q = http.request({ host: '127.0.0.1', port: PORT, method: body ? 'POST' : 'GET', path: p, headers: body ? { 'Content-Length': String(body.length), 'Content-Type': 'application/octet-stream' } : board }, (s) => {
      const ch: Buffer[] = []; s.on('data', (d) => ch.push(d)); s.on('end', () => resolve({ status: s.statusCode || 0, data: Buffer.concat(ch) }));
    });
    q.on('error', reject); q.end(body);
  });
  const red = createCanvas(64, 64), rc = red.getContext('2d'); rc.fillStyle = '#ff0000'; rc.fillRect(0, 0, 64, 64);
  const deck = async () => (await req('GET', '/api/deck', undefined, board)).json.buttons[3];
  const raw = async () => (await bytes('/api/img/3.raw')).data, corner = (b: Buffer) => ((v) => v >> 11 > 25 && ((v >> 5) & 63) < 10 && (v & 31) < 5)(b.readUInt16LE(0));
  fs.writeFileSync(file('valor'), 'um\n');
  await put(3, { action: { type: 'command', down: node("process.stdout.write(require('fs').readFileSync(process.argv[1]))") + ` "${file('valor')}"`, show: true }, label: 'temp' });
  check((await bytes(`/api/button/${pid}/3/bg`, red.toBuffer('image/png'))).status === 200, 'comando + fundo: envia o fundo');
  const bg = (await btn(3)).bg, start = await raw(), r0 = (await btn(3)).imgrev;
  check(corner(start) && (await deck()).label === '', 'comando + fundo: fundo por baixo, nome gravado na imagem', await deck());
  await press(3); check(await until(async () => (await btn(3)).imgrev === r0 + 1), 'comando + fundo: saída redesenha');
  const one = await raw(), img1 = (await deck()).img;
  check(!one.equals(start) && corner(one) && (await btn(3)).bg === bg, 'comando + fundo: texto novo por cima, fundo intacto');
  await press(3); await sleep(1500);
  check((await btn(3)).imgrev === r0 + 1 && (await deck()).img === img1 && (await raw()).equals(one), 'comando + fundo: mesma saída não reenvia a imagem');
  fs.writeFileSync(file('valor'), 'dois\n');
  await press(3); check(await until(async () => (await deck()).img !== img1) && corner(await raw()), 'comando + fundo: saída diferente troca a imagem');

  await req('POST', '/api/commands', { allow: false });
  const found = (b: any) => JSON.stringify(b).split('"type":"command"').length - 1;
  const full = (await req('GET', '/api/backup')).json;
  let x = await req('POST', '/api/backup', full);
  check(x.status === 200 && x.json.removedCommands === found(full) && found((await req('GET', '/api/config')).json) === 0, 'importar sem confirmar: comandos removidos', x.json);
  const kept = await btn(3);
  check(kept.bg === bg && !kept.action && fs.existsSync(path.join(DATA, 'uploads', bg)) && corner(await raw()), 'importar sem confirmar: o fundo do botão fica', kept);
  x = await req('POST', '/api/backup?commands=keep', full);
  check(x.status === 200 && x.json.removedCommands === 0 && found((await req('GET', '/api/config')).json) === found(full), 'importar confirmando: comandos ficam', x.json);
  check((await btn(3)).bg === bg && (await btn(3)).action?.type === 'command', 'importar confirmando: comando e fundo juntos');
  check((await req('GET', '/api/commands')).json.allow === false, 'importar não liga a permissão');
  check((await put(3, { label: '', color: null, action: null, clearImage: true, clearBg: true })).status === 200 && !(await btn(3)).bg && !(await btn(3)).action, 'lixeira/Delete: tira o comando e o fundo');
} catch (e) { check(false, 'servidor', String(e)); }
finally { srv?.kill(); }

log('— saída com várias linhas e giro de knob');
{
  const { turnCommand, runKnobCommand } = cmd;
  check(turnCommand('v %d% %d "%date%"', -3) === 'v -3% -3 "%date%"', '%d vira o número com sinal; %date% fica', turnCommand('v %d% %d "%date%"', -3));
  const { labelFit, barFor, effectiveLabel } = await import('../src/fit.ts');
  const { setCommandText } = await import('../src/command-output.ts');
  const act: any = { type: 'command', down: 'x', show: true }, b: any = { action: act, label: 'titulo', alt: null };
  setCommandText(act, ['um', 'dois', 'três', 'quatro'].join('\n'), 1);
  const esp = { textW: 66, maxLines: 2, sizes: [12, 11, 10], h: 90, bar: 30 }, wide = { textW: 451, maxLines: 2, sizes: [24, 22, 20], h: 196, bar: 56 };
  const a = labelFit(b, () => undefined, esp), w = labelFit(b, () => undefined, wide);
  check(a.text.split('\n').length === 4 && a.bar! <= 82 && barFor(b, esp) === a.bar && w.text.split('\n').length === 4, 'várias linhas cabem na tecla e na janela larga', [a, w]);
  setCommandText(act, Array(8).fill('uma linha muito comprida que nao cabe na tecla').join('\n'), 2);
  const big = labelFit(b, () => undefined, esp);
  check(big.truncated && big.bar! <= 82 && big.text.split('\n').every((l) => l.endsWith('...')), 'o que não cabe é cortado', big);
  check(effectiveLabel(b, () => undefined) === 'titulo', 'o nome do botão (avisos) continua o título');

  let r = await platform.runShell(node("process.stdout.write('a\\nb')"), O); check(r.out === 'a\nb', 'saída de duas linhas', r);
  cmd.allowCommands(true);
  const knob = { type: 'rotate' }, script = node("setTimeout(()=>require('fs').appendFileSync(process.argv[1],process.argv[2]+';'),600)") + ` "${file('giro')}" %d`;
  const first = runKnobCommand(knob, script, 2);
  for (let k = 0; k < 30; k++) void runKnobCommand(knob, script, -1);
  check(cmd.runningCommands() === 1, 'giro rápido: um processo por knob', cmd.runningCommands());
  await first; check(await until(() => read(file('giro')) === '2;-30;') && await until(() => cmd.runningCommands() === 0), 'os passos se acumulam e vão no próximo', read(file('giro')));
  cmd.allowCommands(false);
  r = null as any; const no = await runKnobCommand(knob, script, 1); check(!no[0] && no[1] === cmd.DISABLED, 'giro desligado: erro', no);

  const dial = cleanAction({ type: 'rotate', mode: 'command', command: ' x %d ' }, false, { kind: 'dial' })!;
  check(dial.command === 'x %d' && bad({ type: 'rotate', mode: 'command', command: 'x' }) , 'comando no giro só vale num knob', dial);
  let empty = false; try { cleanAction({ type: 'rotate', mode: 'command' }, false, { kind: 'dial' }); } catch { empty = true; } check(empty, 'giro sem comando: recusado');
  const cfg: any = { pages: [{ buttons: [{ action: dial }] }] }; check(stripCommands(cfg) === 1 && cfg.pages[0].buttons[0].action === null, 'importação sem confirmar tira o comando do giro', cfg);

  // render: a saída muda a imagem da placa (desenhada pelo servidor) e a das teclas, sem erro mesmo cheia
  const { Store: S, emptyButton: eb } = await import('../src/config.ts');
  const R = await import('../src/render.ts');
  const st = new S(path.join(TMP, 'r', 'config.json'), path.join(TMP, 'r', 'settings.json')), pid = st.cfg.current;
  const ra: any = { type: 'command', down: 'x', show: true };
  st.getPage(pid)!.buttons[0] = { ...eb(), action: ra, labelPos: 'top' } as any;
  const before = await R.rawRev(st, pid, 0);
  setCommandText(ra, Array(8).fill('linha').join('\n'), 9); st.getButton(pid, 0)!.imgrev++;
  const after = await R.rawRev(st, pid, 0), g = st.boxOf(pid, 0);
  check(after !== before && R.boardLabel(st, pid, 0, g).label === '' && (await R.renderPreview(st, pid, 0)).length > 0, 'ESP: várias linhas vão desenhadas na imagem');
}

log('— N4 e D200 virtuais: apertar e soltar de verdade');
console.log = () => {};
const { Store, emptyButton } = await import('../src/config.ts');
const { Profiles } = await import('../src/profiles.ts');
const { Workspaces } = await import('../src/workspaces.ts');
const { displayLabel } = await import('../src/fit.ts');
const N4 = await import('../src/n4/runtime.ts'), { VirtualDevice } = await import('../src/n4/mock.ts');
const D2 = await import('../src/d200/runtime.ts'), { VirtualD200 } = await import('../src/d200/mock.ts');
const dir = path.join(TMP, 'local');
const esp = new Store(path.join(dir, 'config.json'), path.join(dir, 'settings.json'));
const workspaces = new Workspaces({ store: esp, profiles: new Profiles(esp, dir) }, { dir });
cmd.allowCommands(true);
const host: any = { async pluginPress() { return [true, 'ok']; }, pluginKey() {}, async pluginDial() { return [true, 'ok']; } };
for (const [name, ws, dev, Runtime] of [['n4', workspaces.ensureN4(), new VirtualDevice(), N4.Runtime], ['d200', workspaces.ensureD200(), new VirtualD200(), D2.Runtime]] as const) {
  const store = ws.store, rt = new (Runtime as any)(ws, dev, { host }), f = `${name}-teclas`, g = `${name}-segurar`;
  const set = (slot: number, b: object) => { store.getPage(store.cfg.current)!.buttons[slot] = { ...emptyButton(), ...b } as any; store.cfg.rev++; store.bumpSlot(store.cfg.current, slot); };
  const key = (i: number, down: boolean) => (dev as any).emit({ t: 'key', i, down });
  rt.start(); await sleep(500);
  set(0, { action: { type: 'command', down: append(f, 'd'), up: append(f, 'u') } });
  set(1, { action: { type: 'command', down: append(g, 'a'), up: append(g, 'b') }, alt: { type: 'command', down: append(g, 'h'), up: append(g, 's') } });
  set(2, { action: { type: 'command', down: 'echo na-tecla', show: true } });
  key(0, true); check(await until(() => read(file(f)) === 'd'), `${name}: "ao apertar" no aperto`, read(file(f)));
  await sleep(500); check(read(file(f)) === 'd', `${name}: segurando, o "ao soltar" espera`);
  key(0, false); check(await until(() => read(file(f)) === 'du'), `${name}: "ao soltar" no soltar`, read(file(f)));
  key(1, true); await sleep(100); key(1, false); check(await until(() => read(file(g)) === 'ab'), `${name}: com ação de segurar, toque curto roda apertar e soltar`, read(file(g)));
  key(1, true); check(await until(() => read(file(g)) === 'abh'), `${name}: 600 ms rodam a de segurar`, read(file(g)));
  await sleep(300); check(read(file(g)) === 'abh', `${name}: o "ao soltar" da de segurar espera`);
  key(1, false); check(await until(() => read(file(g)) === 'abhs'), `${name}: e roda ao soltar (sem a ação curta)`, read(file(g)));
  const rev = store.cfg.rev; key(2, true); key(2, false);
  check(await until(() => displayLabel(store.getButton(store.cfg.current, 2)!, () => undefined) === 'na-tecla') && store.cfg.rev > rev, `${name}: saída vira o texto da tecla`);
  await rt.stop?.();
}
console.log = log;

// %d não estraga %date:~0,4% do cmd; o estado do giro é do knob (os dois sentidos dividem um processo e se somam)
check(cmd.turnCommand('echo %date:~0,4% %date% %d', -3) === 'echo %date:~0,4% %date% -3', '%d não mexe nas variáveis do cmd', cmd.turnCommand('echo %date:~0,4% %date% %d', -3));
const knob = {}, seen: number[] = [], pick = (s: number) => { seen.push(s); return node('setTimeout(()=>{},300)'); };
await Promise.all([cmd.runKnobCommand(knob, pick, 60), cmd.runKnobCommand(knob, pick, -5), cmd.runKnobCommand(knob, pick, -15)]);
check(await until(() => cmd.runningCommands() === 0 && seen.length === 2) && seen.join() === '60,-20', 'um processo por knob; passos somados e sem corte de ±20', seen);

fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
log(`\n${checks - fails.length}/${checks} verificações ok`);
process.exit(fails.length ? 1 : 0);
