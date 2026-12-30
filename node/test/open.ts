// "Abrir arquivo ou pasta": o que pede a permissão de "Executar comando", validação do caminho, HTTP (só localhost), placa ESP, sequência e importação de backup.
// O servidor roda em DECK_DRYRUN: nada é aberto de verdade. Porta 8864.
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'deck-open-'))), DATA = path.join(TMP, 'data'), HOME = path.join(TMP, 'home');
fs.mkdirSync(HOME, { recursive: true });
Object.assign(process.env, { HOME, USERPROFILE: HOME, DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_NORES: '1', DECK_NOHID: '1', DECK_NOUSB: '1', DECK_NOIPGEO: '1', DECK_DRYRUN: '1', DECK_DATA: path.join(TMP, 'local') });
delete process.env.DECK_PLATFORM;
const { ROOT } = await import('../src/env.ts');
const { runsCode, resolveTarget } = await import('../src/openpath.ts');
const { cleanAction } = await import('../src/actions.ts');
const { stripCommands } = await import('../src/backup.ts');
const { effectiveLabel } = await import('../src/fit.ts');

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail: unknown = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${JSON.stringify(detail)}`); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const make = (name: string, text = 'x') => { const f = path.join(TMP, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const dir = (name: string) => { const f = path.join(TMP, name); fs.mkdirSync(f, { recursive: true }); return f; };

console.log('— o que pode executar (pede permissão)');
for (const n of ['a.pdf', 'a.TXT', 'a.png', 'a.mp4', 'a.docx', 'com espaço [1] & $x.md']) check(!runsCode(make(n), false, 'linux') && !runsCode(make(n), false, 'win32') && !runsCode(make(n), false, 'darwin'), `documento abre sem permissão: ${n}`);
for (const n of ['a.sh', 'a.command', 'a.exe', 'a.bat', 'a.cmd', 'a.ps1', 'a.vbs', 'a.js', 'a.lnk', 'a.url', 'a.desktop', 'a.jar', 'a.py', 'a.msi', 'a.reg', 'a.scr', 'a.html', 'a.svg', 'a.docm', 'a.doc', 'a.dmg', 'semextensao', 'a.pdf.exe', 'a.desconhecido'])
  check(runsCode(make(n), false, 'linux') && runsCode(make(n), false, 'win32') && runsCode(make(n), false, 'darwin'), `pede permissão: ${n}`);
check(!runsCode(dir('pasta'), true, 'darwin') && !runsCode(dir('pasta.2024'), true, 'darwin') && !runsCode(dir('pasta'), true, 'win32'), 'pasta comum abre');
check(runsCode(dir('X.app'), true, 'darwin') && runsCode(dir('X.workflow'), true, 'darwin') && runsCode(dir('X.prefPane'), true, 'darwin'), 'macOS: aplicativo e pacotes pedem permissão');
make('disfarce/Contents/Info.plist'); check(runsCode(path.join(TMP, 'disfarce'), true, 'darwin'), 'macOS: pasta que é um pacote por dentro pede permissão');
check(runsCode(dir('GodMode.{ED7BA470-8E54-465E-825C-99712043E01C}'), true, 'win32'), 'Windows: pasta especial (CLSID) pede permissão');
check(runsCode('\\\\servidor\\share\\a.pdf', false, 'win32') && runsCode('//servidor/share', true, 'win32'), 'Windows: caminho de rede pede permissão');
check(runsCode(make('alias.pdf', 'book\0\0\0\0mark\0\0\0\0'), false, 'darwin'), 'macOS: alias do Finder com nome de documento pede permissão');

console.log('— caminho conferido na hora');
const res = (p: string) => resolveTarget(p) as any;
check(res(path.join(TMP, 'a.pdf')).runs === false && res(path.join(TMP, 'a.sh')).runs === true && res(TMP).runs === false, 'arquivo, script e pasta');
check(/completo/.test(res('a.pdf').erro) && /completo/.test(res('-a Calculator').erro) && /completo/.test(res('https://exemplo.com/a.pdf').erro) && /não existe/.test(res(path.join(TMP, 'nada.pdf')).erro) && !!res('').erro, 'relativo, opção, URL, inexistente e vazio: recusados');
make('home/meu.txt'); check(res('~/meu.txt').real === path.join(HOME, 'meu.txt'), '~/ vira a pasta do usuário');
try {
  fs.symlinkSync(path.join(TMP, 'a.sh'), path.join(TMP, 'link.pdf'));
  check(res(path.join(TMP, 'link.pdf')).runs === true && res(path.join(TMP, 'link.pdf')).real === path.join(TMP, 'a.sh'), 'link simbólico: vale o alvo de verdade');
} catch { console.log('  (sem permissão para criar link simbólico neste sistema)'); }

console.log('— macOS: bit de execução e "Abrir com" próprio');
if (process.platform !== 'win32') {
  const x = make('exec.txt'); fs.chmodSync(x, 0o755); const pdf = make('exec.pdf'); fs.chmodSync(pdf, 0o755);
  check(runsCode(x, false, 'darwin') && !runsCode(x, false, 'win32'), 'texto com bit de execução pede permissão no macOS');
  check(!runsCode(pdf, false, 'darwin'), 'PDF com o bit (disco FAT/rede) abre');
}
if (process.platform === 'darwin') {
  const w = make('com.txt'); check(!runsCode(w, false, 'darwin'), 'sem atributo abre');
  execFileSync('/usr/bin/xattr', ['-w', 'com.apple.LaunchServices.OpenWith', 'Terminal', w]);
  check(runsCode(w, false, 'darwin'), '"Abrir com" próprio pede permissão');
}

console.log('— Windows: caminho de rede não é consultado sem permissão');
const real = fs.realpathSync, touched: string[] = [];
(fs as any).realpathSync = (p: string) => { touched.push(p); return real(p); };
try {
  const refused = (p: string) => (resolveTarget(p, 'win32') as any).erro?.includes('desligado');
  check(refused('//servidor/share/a.pdf') && !touched.length, 'direto: recusado antes de qualquer consulta', touched);
  let linked = false; try { fs.symlinkSync('//servidor/share', path.join(TMP, 'rede')); linked = true; } catch { console.log('  (sem permissão para criar link simbólico neste sistema)'); }
  if (linked && process.platform !== 'win32') check(refused(path.join(TMP, 'rede', 'a.pdf')) && !touched.length, 'por um link no meio do caminho: idem', touched);
} finally { (fs as any).realpathSync = real; }

console.log('— validação ao salvar');
const bad = (a: any, nested = false) => { try { cleanAction(a, nested); return false; } catch { return true; } };
check(bad({ type: 'open' }) && bad({ type: 'open', path: 'a.txt' }) && bad({ type: 'open', path: '/a\nb' }) && bad({ type: 'open', path: '/' + 'x'.repeat(400) }) && bad({ type: 'open', path: 'file:///etc/hosts' }), 'vazio, relativo, com quebra de linha, longo demais ou URL: recusado');
for (const p of ['/tmp/a.txt', '~/a.txt', 'C:\\x\\a.txt', '\\\\srv\\a', 'D:/a']) check(!bad({ type: 'open', path: p }), `aceita o formato dos três sistemas: ${p}`);
check(JSON.stringify(cleanAction({ type: 'open', path: ' "C:\\a b\\x.pdf" ', extra: 1 })) === '{"type":"open","path":"C:\\\\a b\\\\x.pdf"}', 'tira as aspas do "Copiar como caminho" e os campos desconhecidos');
check(effectiveLabel({ action: { type: 'open', path: '/x/Relatórios/' } } as any, () => '') === 'Relatórios' && effectiveLabel({ action: { type: 'open', path: 'C:\\x\\a.pdf' } } as any, () => '') === 'a.pdf', 'nome padrão = nome do arquivo ou da pasta');

console.log('— backup: sai junto com os comandos quando não confirmado');
const o = (p: string) => ({ type: 'open', path: p }), url = { type: 'url', url: 'http://a' };
const fake: any = { pages: [{ buttons: [{ action: o('/1'), alt: o('/2') }, { action: { type: 'multi', mode: 'seq', steps: [o('/3'), url] } }, { action: { type: 'rotate', left: o('/4'), right: url } }] }] };
check(stripCommands(fake) === 4 && !JSON.stringify(fake).includes('"open"') && fake.pages[0].buttons[1].action.steps.length === 1, 'botão, segurar, passo e giro', fake);

console.log('— servidor: HTTP, placa ESP, sequência e backup');
const PORT = 8864; let srv: ChildProcess | undefined, log = '';
const req = (method: string, p: string, body?: unknown, h: Record<string, string> = {}): Promise<{ status: number; json: any }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const q = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}), ...h } }, (s) => {
    const ch: Buffer[] = []; s.on('data', (d) => ch.push(d)); s.on('end', () => { let j: any; try { j = JSON.parse(Buffer.concat(ch).toString('utf8')); } catch { /* */ } resolve({ status: s.statusCode || 0, json: j }); });
  });
  q.on('error', reject); q.end(b);
});
try {
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'ignore'] });
  srv.stdout!.on('data', (d) => { log += String(d); });
  for (let k = 0; ; k++) { if (await req('GET', '/api/config').then((x) => x.status === 200, () => false)) break; if (k > 150) throw new Error('servidor não subiu'); await sleep(100); }
  const token = fs.readFileSync(path.join(DATA, 'token'), 'utf8').trim(), board = { 'X-Deck': token };
  const pid = (await req('GET', '/api/config')).json.current;
  const put = (slot: number, b: unknown) => req('PUT', `/api/button/${pid}/${slot}`, b);
  const press = async (slot: number, q = '') => (await req('POST', `/api/press/${slot}${q}`, {}, board)).json;
  const doc = make('s/doc.pdf'), script = make('s/faz.sh'), off = (r: any) => r.ok === false && /desligado/.test(r.msg);

  check(!!(await req('GET', '/api/settings')).json.os, '/api/settings diz o sistema (a página grava a tecla Windows)');
  check((await put(0, { action: o(doc) })).status === 200 && (await put(1, { action: o(script) })).status === 200 && (await put(2, { action: o(doc), alt: o(script) })).status === 200, 'salva os botões');
  check((await put(3, { action: { type: 'multi', mode: 'seq', steps: [o(doc), o(script)] } })).status === 200 && (await put(4, { action: o('relativo') })).status === 400, 'passo de sequência; caminho relativo recusado');
  check((await press(0)).ok === true && (await press(2)).ok === true, 'sem permissão: documento abre');
  check(off(await press(1)) && off(await press(2, '?long=1')) && off((await req('POST', `/api/test/${pid}/1`, {})).json), 'sem permissão: script não abre (toque, segurar e botão de testar)');
  const before = log.length; check(off(await press(3)), 'sequência com script: recusada inteira'); await sleep(200); check(!log.slice(before).includes('doc.pdf'), 'e nada dela roda', log.slice(before));
  check((await req('POST', '/api/commands', { allow: true })).json.allow === true && (await press(1)).ok === true && (await press(3)).ok === true, 'com permissão: script e sequência');
  fs.rmSync(doc); const gone = await press(0); check(gone.ok === false && /não existe/.test(gone.msg), 'arquivo apagado: aviso claro', gone);

  check((await req('POST', '/api/pick', { kind: 'file' })).json.path === '' && (await req('POST', '/api/pick', { kind: 'outro' })).status === 400, 'seletor: só arquivo ou pasta');
  check((await req('POST', '/api/pick', { kind: 'file' }, { Origin: 'http://exemplo.invalid' })).status === 403 && (await req('POST', '/api/pick', { kind: 'file' }, { Host: 'exemplo.invalid' })).status === 403, 'seletor: outra origem ou Host não abrem');

  await req('POST', '/api/commands', { allow: false });
  const found = (b: any) => JSON.stringify(b).split('"type":"open"').length - 1;
  const full = (await req('GET', '/api/backup')).json;
  let x = await req('POST', '/api/backup', full);
  check(x.status === 200 && x.json.removedCommands === found(full) && found((await req('GET', '/api/config')).json) === 0, 'importar sem confirmar: removidos', x.json);
  x = await req('POST', '/api/backup?commands=keep', full);
  check(x.status === 200 && x.json.removedCommands === 0 && found((await req('GET', '/api/config')).json) === found(full), 'importar confirmando: ficam', x.json);
  check((await req('GET', '/api/commands')).json.allow === false, 'importar não liga a permissão');
} catch (e) { check(false, 'servidor', String(e)); }
finally { srv?.kill(); }

await sleep(200);
fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5 });
console.log(`\n${checks} verificações, ${fails.length} falha(s)`);
process.exit(fails.length ? 1 : 0);
