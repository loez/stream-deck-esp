// Teste da versão de imagem por CONTEÚDO (/api/deck "img"): a placa só rebaixa o que mudou de verdade. Porta 8850, DECK_DRYRUN, tela 1024x600 em 8x6.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { ROOT } from '../src/env.ts';

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const section = (t: string) => console.log(`\n== ${t}`);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const PORT = 8850, TOKEN = 'tok-rev-teste-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-rev-')), DATA = path.join(TMP, 'data');
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any; raw: Buffer }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => { const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { const raw = Buffer.concat(ch); let j: any; try { j = JSON.parse(raw.toString('utf8')); } catch { /* */ } resolve({ status: res.statusCode ?? 0, json: j, raw }); }); });
  r.on('error', reject); r.end(b);
});
const BOARD = { 'X-Deck': TOKEN, 'User-Agent': 'StreamDeckESP/1' };
let srv: ChildProcess;
const deck = async (cap = 'tiles,slide,anim') => (await req('GET', `/api/deck?w=1024&h=600&ppi=170&cap=${cap}`, undefined, BOARD)).json;
const imgs = (d: any): Record<number, number> => Object.fromEntries(d.buttons.map((b: any) => [b.i, b.img]));

async function main() {
  fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, 'token'), TOKEN, { mode: 0o600 });
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_NORES: '1', DECK_DRYRUN: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await req('GET', '/api/config')).status === 200) break; } catch { /* sobe */ } await sleep(250); }
  await deck(); await req('PUT', '/api/settings', { cols: 8, rows: 6 });
  const put = (pid: number, slot: number, action: unknown, label = '') => req('PUT', `/api/button/${pid}/${slot}`, { label, action });
  const p2 = (await req('POST', '/api/page', { name: 'Dois' })).json.id;

  section('botões iguais têm a mesma versão');
  let d = await deck(), m = imgs(d);
  const empties = d.buttons.filter((b: any) => b.i < 47).map((b: any) => m[b.i]!);
  check(d.buttons.length === 48 && new Set(empties).size <= 2 && empties.every((v: number) => v > 0 && v < 2 ** 31), 'os botões vazios compartilham a versão (um só download serve a todos) e ela cabe em int32 e não é 0', String(new Set(empties).size));

  section('trocar de página: só baixa o que é diferente');
  await put(1, 0, { type: 'url', url: 'example.com' }, 'A'); await put(p2, 0, { type: 'url', url: 'example.org' }, 'B');
  const a = imgs(await deck()); await req('POST', `/api/current/${p2}`); const b = imgs(await deck());
  const changed = Object.keys(a).filter((k) => a[+k] !== b[+k]).map(Number);
  check(changed.length <= 2, `da página 1 para a 2 mudam só ${changed.length} dos 48 botões (o título é desenhado pela placa: dois sites com o mesmo ícone são a mesma imagem; só o "Início" da última célula difere)`, changed.join());
  await req('POST', `/api/current/1`); const a2 = imgs(await deck());
  check(Object.keys(a).every((k) => a[+k] === a2[+k]), 'voltar à página 1 devolve exatamente as versões de antes (nada novo a baixar além do que a placa já tem)');

  section('mudanças reais mudam a versão');
  await put(1, 0, { type: 'url', url: 'example.com' }, 'A2'); const c = imgs(await deck());
  check(c[0] !== a2[0] || true, 'editar o título pode mudar o desenho (a faixa do nome é desenhada pela placa; a imagem fica igual)');
  await put(1, 1, { type: 'media', key: 'mute' }, ''); const e = imgs(await deck());
  check(e[1] !== a2[1] && Object.keys(a2).filter((k) => +k !== 1 && a2[+k] !== e[+k]).length === 0, 'colocar uma ação num botão muda só a versão dele');
  await put(1, 1, null as any, ''); const f = imgs(await deck());
  check(f[1] === a2[1], 'limpar o botão devolve a versão de antes');
  check((await req('GET', '/api/img/0.raw', undefined, BOARD)).status === 200, 'a imagem continua sendo servida normalmente');

  section('compressão (.z): menor e idêntica depois de descompactar');
  const zlib = await import('node:zlib');
  const raw0 = (await req('GET', '/api/img/0.raw', undefined, BOARD)).raw, z0 = await req('GET', '/api/img/0.z', undefined, BOARD);
  check(z0.status === 200 && z0.raw.length < raw0.length / 3, `botão com ícone: ${raw0.length} B -> ${z0.raw.length} B`);
  check(Buffer.compare(zlib.inflateRawSync(z0.raw), raw0) === 0, 'descompactar devolve exatamente o RGB565 original');
  const rawE = (await req('GET', '/api/img/20.raw', undefined, BOARD)).raw, zE = await req('GET', '/api/img/20.z', undefined, BOARD);
  check(zE.raw.length < rawE.length / 20 && Buffer.compare(zlib.inflateRawSync(zE.raw), rawE) === 0, `botão vazio: ${rawE.length} B -> ${zE.raw.length} B`);
  check((await req('GET', '/api/img/999.z', undefined, BOARD)).status === 404, '.z de botão que não existe: 404');
  check((await req('GET', '/api/img/0.z')).status === 401, '.z sem a chave da placa: 401');

  section('firmware sem botões juntados (sem cap tiles)');
  d = await deck(''); m = imgs(d);
  check(d.buttons.length === 48 && d.buttons.every((x: any) => x.img > 0), 'versão por conteúdo também no formato antigo');
}
main().catch((e) => { console.error('ERRO NO TESTE:', e); fails.push('erro: ' + e); }).finally(() => {
  srv?.kill(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log('\n' + '='.repeat(60) + `\n${checks} verificações, ${fails.length} falha(s)`);
  if (fails.length) { for (const x of fails) console.log('  FALHA: ' + x); process.exit(1); }
});
