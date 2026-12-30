// Copiar/duplicar botão e página, pelo HTTP de uma instância temporária (ESP + N4 + D200 sem aparelho), sem plugins e sem executar nada.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-copy-'));
const PORT = 8865, ROOT = path.resolve(import.meta.dirname, '..');
const env = { ...process.env, HOME: TMP, USERPROFILE: TMP, DECK_DATA: path.join(TMP, 'data'), DECK_CACHE: path.join(TMP, 'cache'), DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_DRYRUN: '1', DECK_NOPLUGINS: '1', DECK_NORES: '1', DECK_NOFOCUS: '1', DECK_NOHID: '1', DECK_NOUSB: '1', DECK_NOIPGEO: '1' };
let srv: ChildProcess | undefined;
let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail: unknown = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${JSON.stringify(detail)}`); } };

async function main() {
  fs.mkdirSync(path.join(TMP, 'data', 'n4'), { recursive: true }); fs.mkdirSync(path.join(TMP, 'data', 'd200'), { recursive: true });
  fs.writeFileSync(path.join(TMP, 'data', 'n4', 'profiles.json'), '{}'); fs.writeFileSync(path.join(TMP, 'data', 'd200', 'profiles.json'), '{}');   // cria os dois aparelhos sem hardware
  const { createCanvas } = await import('@napi-rs/canvas');
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'inherit'] });
  const req = async (method: string, url: string, body?: unknown, type = 'application/json') => {
    const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, headers: body === undefined ? {} : { 'Content-Type': type }, body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : (body as any) });
    const t = await r.text(); let json: any; try { json = JSON.parse(t); } catch { json = null; }
    return { status: r.status, json };
  };
  for (let k = 0; ; k++) { if (await req('GET', '/api/config').then((x) => x.status === 200, () => false)) break; if (k > 150) throw new Error('servidor não subiu'); await new Promise((r) => setTimeout(r, 100)); }
  const cfg = async (dev = '') => (await req('GET', `/api/config${dev ? `?dev=${dev}` : ''}`)).json;
  const page = async (id: number, dev = '') => (await cfg(dev)).pages.find((p: any) => p.id === id);
  const uploads = path.join(TMP, 'data', 'uploads');

  console.log('== botão');
  const script = path.join(TMP, 'x.sh'); fs.writeFileSync(script, 'exit 0\n');
  const png = createCanvas(8, 8).toBuffer('image/png');
  await req('PUT', '/api/button/1/0', { label: 'Abre', action: { type: 'open', path: script }, alt: { type: 'url', url: 'https://example.com' }, color: '#102030', labelPos: 'top' });
  await req('POST', '/api/button/1/0/image', png, 'image/png');
  const src = (await page(1)).buttons[0];
  check(!!src.image, 'origem com imagem própria', src);
  check((await req('POST', '/api/paste', { pid: 1, slot: 1 })).status === 400, 'colar sem ter copiado é recusado');
  check((await req('POST', '/api/copy', { pid: 1, slot: 0 })).json.ok === true && (await req('GET', '/api/copy')).json.clip.what === 'button', 'copiado');
  check(!JSON.stringify((await req('GET', '/api/copy')).json).includes('x.sh'), 'o conteúdo copiado não é devolvido');
  check((await req('POST', '/api/paste', { pid: 1, slot: 1 })).json.ok === true, 'colado num vazio');
  let pg = await page(1); const b = pg.buttons[1];
  check(b.label === 'Abre' && b.action.path === script && b.alt.url === 'https://example.com' && b.color === '#102030' && b.labelPos === 'top', 'texto, ação, segurar, cor e posição do título', b);
  check(b.image && b.image !== src.image && fs.existsSync(path.join(uploads, b.image)) && fs.existsSync(path.join(uploads, src.image)), 'imagem em arquivo próprio');
  const blocked = (await req('POST', '/api/test/1/1', {})).json;
  check(blocked.ok === false && /permitir executar comandos/.test(blocked.msg), 'a cópia de um script continua com a trava', blocked);
  const busy = await req('POST', '/api/paste', { pid: 1, slot: 1 });
  check(busy.status === 409 && busy.json.cheio === true, 'destino ocupado pede confirmação', busy);
  await req('PUT', '/api/button/1/2', { label: 'Velho', action: { type: 'url', url: 'https://old.example' }, color: '#ff0000', alt: { type: 'url', url: 'https://old2.example' } });
  await req('PUT', '/api/button/1/3', { label: '', action: { type: 'text', text: 'oi' } });
  await req('POST', '/api/copy', { pid: 1, slot: 3 }); await req('POST', '/api/paste', { pid: 1, slot: 2, replace: true });
  const r = (await page(1)).buttons[2];
  check(r.label === '' && r.action.text === 'oi' && !r.alt && !r.color && !r.image, 'nada do botão antigo é herdado pela posição', r);
  await req('PUT', '/api/button/1/0', { label: 'Mudou', action: { type: 'text', text: 'outro' } });
  await req('POST', '/api/copy', { pid: 1, slot: 0 }); await req('PUT', '/api/button/1/0', { label: 'Depois', action: null, alt: null }); await req('POST', '/api/paste', { pid: 1, slot: 4 });
  check((await page(1)).buttons[4].label === 'Mudou', 'a cópia é uma fotografia: mudar o original não muda o colado');

  console.log('\n== carrossel, subpasta e botão juntado');
  await req('PUT', '/api/button/1/8', { label: 'A', action: { type: 'resources', res: 'cpu' }, car: { extra: [{ action: { type: 'widget', kind: 'clock' }, label: 'B' }], switch: 'tap' } });
  const src8 = (await page(1)).buttons[8];
  check(!!src8.car, 'carrossel criado', src8);
  await req('POST', '/api/copy', { pid: 1, slot: 8 }); await req('POST', '/api/paste', { pid: 1, slot: 9 });
  check(JSON.stringify((await page(1)).buttons[9].car) === JSON.stringify(src8.car), 'carrossel colado inteiro');
  await req('PUT', '/api/button/1/10', { label: 'Pasta', action: { type: 'folder' } });
  const fid = (await page(1)).buttons[10].action.page;
  await req('PUT', `/api/button/${fid}/1`, { label: 'Dentro', action: { type: 'page', op: 'goto', page: fid } });
  await req('POST', `/api/button/${fid}/1/image`, png, 'image/png');
  await req('POST', '/api/copy', { pid: 1, slot: 10 }); await req('POST', '/api/paste', { pid: 1, slot: 11 });
  const fid2 = (await page(1)).buttons[11].action.page, f1 = await page(fid), f2 = await page(fid2);
  check(fid2 !== fid && f2?.parent === 1 && f2.buttons[1].label === 'Dentro' && f2.buttons[1].action.page === fid2, 'a subpasta é copiada e o "ir para" acompanha', f2?.buttons[1]);
  check(f2.buttons[1].image !== f1.buttons[1].image && fs.existsSync(path.join(uploads, f2.buttons[1].image)), 'imagem da subpasta em arquivo próprio');
  await req('PUT', '/api/button/1/10', { label: '', action: null });
  check(!(await page(fid)) && !!(await page(fid2)) && fs.existsSync(path.join(uploads, f2.buttons[1].image)), 'apagar o original não apaga a cópia');
  const jp = (await req('POST', '/api/page', { name: 'Juntos' })).json.id;
  const m = await req('POST', `/api/merge/${jp}`, { slot: 0, c: 2, r: 1 });
  check(m.json?.ok === true, 'botão juntado', m);
  await req('PUT', `/api/button/${jp}/0`, { label: 'Grande', action: { type: 'url', url: 'https://g.example' } });
  await req('POST', '/api/copy', { pid: jp, slot: 0 });
  check((await req('POST', '/api/paste', { pid: jp, slot: 1 })).status === 400, 'não cola em célula coberta por um botão juntado');
  await req('POST', '/api/paste', { pid: jp, slot: 8 });
  check((await page(jp)).buttons[8].span?.c === 2, 'o tamanho juntado vai junto quando cabe', (await page(jp)).buttons[8]);
  const last = await req('POST', '/api/paste', { pid: jp, slot: 3 });
  check(last.json?.ok === true && !!last.json.aviso && !(await page(jp)).buttons[3].span && (await page(jp)).buttons[3].label === 'Grande', 'sem espaço: fica 1x1, com aviso', last);

  console.log('\n== página');
  await req('PUT', '/api/page/1', { apps: [{ name: 'Editor', bundle: 'com.example.editor' }] });
  const n0 = (await cfg()).pages.length, dup = await req('POST', '/api/page/duplicate', { pid: 1 });
  check(dup.json?.ok === true && /apps/.test(dup.json.aviso), 'página duplicada (avisa que os apps não vão junto)', dup);
  const d = await page(dup.json.id), c = await cfg();
  check(d && d.name !== (await page(1)).name && !d.apps && c.pages.indexOf(c.pages.find((p: any) => p.id === dup.json.id)) === 1 && c.pages.length > n0, 'nome novo, depois da original', d?.name);
  const d11 = d.buttons[11].action.page;
  check(d11 !== fid2 && (await page(d11))?.parent === dup.json.id, 'subpastas duplicadas, com a mãe certa');
  check((await req('POST', '/api/page/duplicate', { pid: d11 })).status === 400, 'subpasta não se duplica sozinha');

  console.log('\n== outros aparelhos');
  await req('PUT', '/api/button/1/5', { label: 'Vol', action: { type: 'slider', mode: 'volume' } });
  await req('POST', '/api/copy', { pid: 1, slot: 5 });
  const n4 = (await cfg('n4')).pages[0].id, d2 = (await cfg('d200')).pages[0].id;
  check((await req('POST', '/api/paste?dev=d200', { pid: d2, slot: 0 })).status === 400, 'D200 recusa controle deslizante');
  check((await req('POST', '/api/paste?dev=n4', { pid: n4, slot: 0 })).status === 400, 'tecla do N4 recusa controle deslizante');
  check((await req('POST', '/api/paste?dev=n4', { pid: n4, slot: 66 })).json?.ok === true, 'zona da faixa do N4 aceita');
  await req('POST', '/api/copy', { pid: 1, slot: 1 });
  check((await req('POST', '/api/paste?dev=n4', { pid: n4, slot: 48 })).status === 400, 'knob (giro) recusa uma ação de toque');
  const press = await req('POST', '/api/paste?dev=n4', { pid: n4, slot: 57 });
  check(press.json?.ok === true, 'aperto do knob aceita', press);
  const sw = await req('POST', '/api/paste?dev=n4', { pid: n4, slot: 72 });
  check(sw.json?.ok === true && !!sw.json.aviso && !(await page(n4, 'n4')).buttons[72].alt, 'deslize: entra sem o "ao segurar", com aviso', sw);
  await req('POST', '/api/copy', { pid: 1 });
  const toN4 = await req('POST', '/api/paste?dev=n4', {});
  check(toN4.json?.ok === true, 'página colada no N4', toN4);
  const pn = await page(toN4.json.id, 'n4');
  check(pn.buttons.length === 80 && !!pn.buttons[48].action && !pn.buttons[5].action && pn.buttons[1].label === 'Abre', 'N4: controles padrão, deslizante retirado, teclas mantidas');
  const toD = await req('POST', '/api/paste?dev=d200', {});
  check(toD.json?.ok === true && !!toD.json.aviso, 'página colada no D200, com aviso', toD);
  await req('PUT', '/api/button/1/6', { label: 'Ir', action: { type: 'page', op: 'goto', page: dup.json.id } });
  await req('POST', '/api/copy', { pid: 1, slot: 6 });
  const go = await req('POST', '/api/paste?dev=d200', { pid: d2, slot: 9 });
  check(go.json?.ok === true && !!go.json.aviso && (await page(d2, 'd200')).buttons[9].action.page === 0, '"ir para" de outro aparelho fica sem destino (não aponta para uma página qualquer)', go);

  console.log('\n== plugin (direto no módulo)');
  process.env.DECK_DATA = path.join(TMP, 'unit');
  const { Store } = await import('../src/config.ts'), { copyButton, pasteButton } = await import('../src/copy.ts');
  const st = new Store(path.join(TMP, 'unit', 'c.json'), path.join(TMP, 'unit', 's.json')), aid = '11111111-1111-4111-8111-111111111111';
  st.getButton(1, 0)!.action = { type: 'plugin', plugin: 'p', action: 'a', actionid: aid, settings: { token: 'abc' } };
  const clip = copyButton(st, 1, 0); if ('erro' in clip) throw new Error(clip.erro);
  pasteButton(st, clip, 1, 1, false); const got = st.getButton(1, 1)!.action!;
  check(got.actionid !== aid && /^[0-9a-f-]{36}$/.test(got.actionid) && got.settings.token === 'abc' && st.getButton(1, 0)!.action!.actionid === aid, 'ação de plugin: actionid novo, configurações copiadas, original intacto', got);

  console.log('\n== botões fora da grade (direto no módulo)');
  const { copyPage, pastePage } = await import('../src/copy.ts'), { MAX_SLOTS, STRIDE, emptyButton } = await import('../src/config.ts'), { N4 } = await import('../src/layout.ts');
  const small = new Store(path.join(TMP, 'unit', 'h.json'), path.join(TMP, 'unit', 'hs.json')), origin = small.getPage(1)!;
  while (origin.buttons.length < MAX_SLOTS) origin.buttons.push(emptyButton());
  const beyond = (small.geom.rows + 1) * STRIDE, right = small.geom.cols;   // linha e coluna que a grade não mostra
  origin.buttons[beyond] = { ...emptyButton(), label: 'Abaixo' };
  origin.buttons[right] = { ...emptyButton(), label: 'Direita', span: { c: 2, r: 1 } };
  const inner = small.cfg.next_id++; small.cfg.pages.push({ id: inner, name: 'Dentro', parent: 1, buttons: [{ ...emptyButton(), label: 'Fundo' }] });
  origin.buttons[beyond + 1] = { ...emptyButton(), label: 'Pasta', action: { type: 'folder', page: inner } };
  const whole = copyPage(small, 1); if ('erro' in whole) throw new Error(whole.erro);
  const here = pastePage(small, whole, 1); if ('erro' in here) throw new Error(here.erro);
  const got2 = small.getPage(here.id!)!, child = got2.buttons[beyond + 1]?.action?.page;
  check(got2.buttons[beyond]?.label === 'Abaixo' && got2.buttons[right]?.label === 'Direita' && got2.buttons[right]!.span?.c === 2, 'mesmo aparelho: os botões fora da grade vão junto', [got2.buttons.length, beyond, right]);
  check(child !== inner && small.getPage(Number(child))?.buttons[0]!.label === 'Fundo' && /ficam guardados/.test(here.aviso ?? '') && !/não foram colados/.test(here.aviso ?? ''), 'com a subpasta, e o aviso diz que ficam guardados', here.aviso);
  const big = new Store(path.join(TMP, 'unit', 'n4.json'), path.join(TMP, 'unit', 'n4s.json'), { layout: N4, idBase: 10_000 });
  const there = pastePage(big, whole); if ('erro' in there) throw new Error(there.erro);
  check(/não foram colados/.test(there.aviso ?? '') && !/ficam guardados/.test(there.aviso ?? ''), 'outro aparelho: avisa que não foram colados', there.aviso);
  check(!big.cfg.pages.some((p) => p.name === 'Dentro'), 'e a subpasta do botão que não foi não fica órfã', big.cfg.pages.map((p) => p.name));

  console.log('\n== "Duplicar" não escolhe posição coberta pela barra fixa');
  const src2 = fs.readFileSync(path.join(ROOT, 'web', 'copy.js'), 'utf8'), fn = /function freeSlot\(\) \{[\s\S]*?\n\}/.exec(src2)![0];
  const cell = (i: number, dock = false) => ({ dataset: { i: String(i) }, dock });
  const cells = [cell(0), cell(1, true), cell(2)], doc = { querySelectorAll: (q: string) => cells.filter((c) => !(q.includes(':not([data-dock])') && c.dock)) };
  const pick = new Function('document', 'page', 'isN4', 'sel', 'cpFilled', `${fn}; return freeSlot();`)(doc, () => ({ buttons: [{ label: 'x' }, {}, {}] }), () => false, 0, (b: any) => !!b.label);
  check(pick === 2, 'pula a célula da barra fixa', pick);

  srv?.kill(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log(`\n${checks - fails.length}/${checks} ok`); process.exit(fails.length ? 1 : 0);
}
void main().catch((e) => { console.error(e); srv?.kill(); process.exit(1); });
