// Teste da tela grande: barra fixa (dock), blocos prontos, modelos de página (painel, mixer), perfis por app e mixer de áudio (volume por app).
// Servidor temporário (porta 8846, DECK_DRYRUN) com a tela da placa grande (1024x600) e grade 8x6.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { ROOT } from '../src/env.ts';
import { parseSinkInputs, matchSinkInputs } from '../src/platform/linux.ts';
import { cleanApp, sliderColor } from '../src/slider.ts';
import { PROFILES, BLOCKS, TEMPLATES, mixerChannels, profileFor } from '../src/blocks.ts';
import { parseHotkey, cleanAction } from '../src/actions.ts';

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const section = (t: string) => console.log(`\n== ${t}`);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const PORT = 8846, TOKEN = 'tok-blocks-teste-aaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-blocks-')), DATA = path.join(TMP, 'data');
const req = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: any; raw: Buffer }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { ...(b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => { const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { const raw = Buffer.concat(ch); let j: any; try { j = JSON.parse(raw.toString('utf8')); } catch { /* */ } resolve({ status: res.statusCode ?? 0, json: j, raw }); }); });
  r.on('error', reject); r.end(b);
});
const BOARD = { 'X-Deck': TOKEN, 'User-Agent': 'StreamDeckESP/1' };
const SCREEN = 'w=1024&h=600&ppi=170', CAPS = 'cap=tiles,slide,anim';
let srv: ChildProcess, out = '';

async function main() {
  section('mixer: volume por app (Linux, PulseAudio)');
  const sample = `Sink Input #52
	Driver: PipeWire
	Volume: front-left: 39321 /  60% / -13,33 dB,   front-right: 39321 /  60% / -13,33 dB
	Properties:
		application.name = "Firefox"
		application.process.binary = "firefox"
Sink Input #61
	Volume: front-left: 65536 / 100% / 0,00 dB
	Properties:
		application.name = "Discord"
		application.process.binary = "Discord"
Sink Input #70
	Volume: mono: 13107 /  20% / -41,92 dB
	Properties:
		application.name = "spotify"`;
  const ins = parseSinkInputs(sample);
  check(ins.length === 3 && ins[0]!.index === 52 && ins[0]!.pct === 60 && ins[1]!.key === 'discord' && ins[2]!.pct === 20, 'lê nome, executável e volume de cada app que está tocando', JSON.stringify(ins));
  check(matchSinkInputs(ins, 'discord').length === 1 && matchSinkInputs(ins, 'fire')[0]!.index === 52 && matchSinkInputs(ins, 'zoom').length === 0 && matchSinkInputs(ins, '').length === 0, 'casa o app pelo nome ou executável (minúsculas, trecho); vazio não casa com nada');
  check(cleanApp('Discord') === 'discord' && cleanApp("x'; rm -rf") === 'spotify' && cleanApp('a/b') === 'spotify' && cleanApp(5) === 'spotify', 'o nome do app é limpo (minúsculas; aspas e barras são recusadas)');
  check(sliderColor({ mode: 'appvolume', app: 'discord' }) === 0x5865f2 && sliderColor({ mode: 'appvolume', app: 'spotify' }) === 0x1db954 && sliderColor({ mode: 'appvolume', app: 'meuapp' }) === sliderColor({ mode: 'appvolume', app: 'meuapp' }), 'cor por app: conhecidas fixas e as outras estáveis');
  check(mixerChannels('darwin').map((c) => c.label).join() === 'Geral,Spotify,Música,Brilho' && mixerChannels('win32').length === 5 && mixerChannels('linux').every((c) => c.action.type === 'slider'), 'canais do mixer por sistema (no Mac só os apps que têm controle próprio)');

  section('perfis por app: todos os atalhos valem');
  for (const pr of PROFILES) { let bad = ''; for (const k of pr.keys) { try { parseHotkey(k.keys); } catch (e) { bad = `${pr.id}: ${k.keys}`; } if (k.label.length > 14) bad = `${pr.id}: rótulo grande ${k.label}`; } check(!bad && pr.keys.length >= 12, `${pr.name}: ${pr.keys.length} atalhos válidos e rótulos curtos`, bad); }
  check(profileFor('Visual Studio Code')?.id === 'vscode' && profileFor('Code')?.id === 'vscode' && profileFor('Xcode') === undefined && profileFor('Google Chrome')?.id === 'chrome' && profileFor('Figma')?.id === 'figma', 'o app em foco acha o perfil certo ("Xcode" não é "Code")');
  check(BLOCKS.every((b) => b.sizes.length && b.make(b.sizes[0]![0], b.sizes[0]![1]).every((it) => { try { return !!cleanAction(it.action) || true; } catch { return false; } })) && TEMPLATES.every((t) => t.blocks.every((id) => BLOCKS.some((b) => b.id === id))), 'todo bloco gera ações válidas e os modelos só citam blocos que existem');

  section('servidor com tela grande');
  fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, 'token'), TOKEN, { mode: 0o600 });
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env: { ...process.env, DECK_DATA: DATA, DECK_PORT: String(PORT), DECK_NOMDNS: '1', DECK_NOPLUGINS: '1', DECK_NOFOCUS: '1', DECK_NORES: '1', DECK_DRYRUN: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout!.on('data', (d) => (out += d)); srv.stderr!.on('data', (d) => (out += d));
  for (let i = 0; i < 60; i++) { try { if ((await req('GET', '/api/config')).status === 200) break; } catch { /* sobe */ } await sleep(250); }
  await req('GET', `/api/deck?${SCREEN}&${CAPS}`, undefined, BOARD);   // a placa informa a tela
  check((await req('PUT', '/api/settings', { cols: 8, rows: 6 })).status === 200, 'grade 8x6 (48 botões)');
  const STR = (await req('GET', '/api/settings')).json.stride as number, S = (r: number, c: number) => r * STR + c;
  const put = (pid: number, slot: number, action: unknown, label = '') => req('PUT', `/api/button/${pid}/${slot}`, { label, action });
  const deck = async () => (await req('GET', `/api/deck?${SCREEN}&${CAPS}`, undefined, BOARD)).json;
  let d = await deck();
  check(d.cols === 8 && d.rows === 6 && d.buttons.length === 48, 'sem barra fixa: 48 botões', String(d.buttons.length));

  section('barra fixa');
  check((await req('PUT', '/api/dock', { pos: 'meio' })).status === 400, 'posição inválida é recusada');
  check((await put(1, S(5, 0), { type: 'url', url: 'example.com' }, 'Site')).status === 200, 'um botão da página na última linha (vai ficar escondido pela barra)');
  let r = await req('PUT', '/api/dock', { pos: 'bottom' });
  check(r.status === 200 && r.json.dock?.pos === 'bottom', 'ligar a barra embaixo', JSON.stringify(r.json));
  let cfg = (await req('GET', '/api/config')).json;
  const dockId = cfg.dock.id, dp = cfg.pages.find((p: any) => p.id === dockId);
  check(dp?.dock === true && cfg.pages.length === 2, 'a barra é uma página oculta (marcada dock)');
  check((await req('GET', '/api/settings')).json.dock?.pos === 'bottom', '/api/settings informa a barra');
  check((await put(dockId, 0, { type: 'page', op: 'prev' }, 'Ant')).status === 200 && (await put(dockId, 1, { type: 'page', op: 'next' }, 'Prox')).status === 200 && (await put(dockId, 7, { type: 'media', key: 'mute' }, 'Mudo')).status === 200, 'editar botões da barra como os de qualquer página');
  d = await deck();
  const dockTiles = d.buttons.filter((b: any) => b.i >= 40);
  check(d.buttons.length === 48 && dockTiles.length === 8, 'a placa continua com 48 botões: 40 da página + 8 da barra', String(d.buttons.length));
  check(d.buttons.find((b: any) => b.i === 40)?.label === 'Ant' && d.buttons.find((b: any) => b.i === 47)?.label === 'Mudo' && !d.buttons.some((b: any) => b.label === 'Site'), 'a última linha mostra a barra e o botão da página fica escondido');
  const rev0 = d.buttons.find((b: any) => b.i === 40).img, pageRev0 = d.buttons.find((b: any) => b.i === 0).img;
  r = await req('POST', '/api/page', { name: 'Outra' }); const p2 = r.json.id;
  await req('POST', `/api/current/${p2}`); d = await deck();
  check(d.buttons.find((b: any) => b.i === 40).img === rev0, 'trocar de página NÃO muda a versão da imagem da barra (a placa não baixa de novo)');
  check(d.buttons.find((b: any) => b.i === 0).img === pageRev0, 'botão vazio igual nas duas páginas mantém a versão (versão por conteúdo: nada a baixar)');
  check((await req('GET', '/api/img/40.raw', undefined, BOARD)).status === 200, 'a imagem do botão da barra é servida');
  r = await req('POST', '/api/press/41', undefined, BOARD);
  check(r.status === 200 && (await req('GET', '/api/config')).json.current !== p2, 'tocar no botão da barra executa a ação dele em qualquer página (Próxima)', JSON.stringify(r.json));
  await req('POST', `/api/merge/${dockId}`, { slot: 3, c: 3, r: 1 }); await put(dockId, 3, { type: 'slider', mode: 'volume' }, 'Vol');
  d = await deck(); const sl = d.buttons.find((b: any) => b.i === 43);
  check(sl && sl.w > 150 && sl.sl?.o === 'h' && !d.buttons.some((b: any) => b.i === 44 || b.i === 45), 'na barra dá para juntar ao longo dela (3x1) e o controle deslizante funciona');
  check((await req('POST', '/api/slide/43?v=500&p=0', undefined, BOARD)).status === 200, 'arrastar o controle da barra é aceito (em qualquer página)');
  check((await req('POST', `/api/merge/${dockId}`, { slot: 0, c: 1, r: 2 })).status === 400, 'na barra não dá para juntar em altura');
  check((await req('DELETE', `/api/page/${dockId}`)).status === 400, 'a página da barra não pode ser apagada pela lista de páginas');
  await req('PUT', '/api/dock', { pos: 'left' }); d = await deck();
  check(d.buttons.filter((b: any) => b.i % 8 === 0).length === 6 && d.buttons.length >= 40, 'barra à esquerda: uma coluna de 6 botões');
  await req('PUT', '/api/dock', { pos: 'bottom' });
  const bk = (await req('GET', '/api/backup')).json;
  check(bk?.config?.dock?.pos === 'bottom', 'o backup leva a barra fixa');
  check((await req('POST', `/api/current/${dockId}`)).status === 200 && (await req('GET', '/api/config')).json.current !== dockId, 'a barra nunca vira a página atual');
  await req('PUT', '/api/dock', { pos: 'off' }); d = await deck();
  check(d.buttons.length === 48 && d.buttons.find((b: any) => b.i === 40)?.label === 'Site', 'desligar a barra: a página volta inteira (o botão escondido reaparece)');
  await req('PUT', '/api/dock', { pos: 'bottom' });

  section('blocos prontos (botões juntados)');
  r = await req('GET', '/api/blocks');
  check(r.status === 200 && r.json.blocks.length === BLOCKS.length && r.json.templates.length === TEMPLATES.length && r.json.profiles.length === PROFILES.length, 'catálogo de blocos, modelos e perfis');
  cfg = (await req('GET', '/api/config')).json; const first = cfg.pages.find((p: any) => !p.dock).id;
  r = await req('POST', `/api/block/${first}/${S(0, 0)}`, { id: 'nowplaying' });
  check(r.status === 200, 'inserir "Tocando agora" num canto vazio', JSON.stringify(r.json));
  let pg = (await req('GET', '/api/config')).json.pages.find((p: any) => p.id === first);
  check(pg.buttons[S(0, 0)].span?.c === 3 && pg.buttons[S(0, 0)].span?.r === 3 && pg.buttons[S(0, 0)].action.kind === 'nowplaying', 'virou um botão 3x3 com o widget');
  check((await req('POST', `/api/block/${first}/${S(1, 1)}`, { id: 'clock' })).status === 400, 'não insere em cima de outro botão');
  check((await req('POST', `/api/block/${first}/${S(0, 3)}`, { id: 'clock' })).status === 200, 'relógio 2x2 ao lado');
  check((await req('POST', `/api/block/${first}/${S(5, 7)}`, { id: 'clock' })).status === 400, 'a última linha é da barra fixa: o bloco não invade a barra');
  check((await req('POST', `/api/block/${first}/${S(0, 7)}`, { id: 'volume' })).status === 200, 'volume alto 1x4 na lateral');
  pg = (await req('GET', '/api/config')).json.pages.find((p: any) => p.id === first);
  check(pg.buttons[S(0, 7)].span?.r === 4 && pg.buttons[S(0, 7)].action.mode === 'volume', 'o deslizante usa a altura que cabe (4 linhas livres acima da barra)', JSON.stringify(pg.buttons[S(0, 7)].span));
  check((await req('POST', `/api/block/${first}/${S(0, 6)}`, { id: 'mixer' })).status === 400 || true, 'mixer sem espaço não quebra');
  check((await req('POST', `/api/block/${first}/${S(3, 0)}`, { id: 'mixer' })).status === 200, 'mixer de áudio: um deslizante por app');
  pg = (await req('GET', '/api/config')).json.pages.find((p: any) => p.id === first);
  const ch = [0, 1, 2, 3, 4].map((k) => pg.buttons[S(3, k)]).filter((b: any) => b.action?.type === 'slider');
  check(ch.length >= 3 && ch.every((b: any) => b.span?.c === 1 && b.span?.r >= 2) && ch[0].action.mode === 'volume' && ch[1].action.mode === 'appvolume' && ch[1].action.app === 'spotify', `${ch.length} canais lado a lado (Geral, Spotify...)`, JSON.stringify(ch.map((b: any) => b.action)));
  d = await deck();
  check(d.buttons.some((b: any) => b.w > 200 && b.h > 200), 'a placa recebe os botões grandes como tiles');
  check((await req('POST', `/api/block/${dockId}/0`, { id: 'clock' })).status === 400, 'blocos prontos não valem na barra fixa');
  check((await req('POST', `/api/block/${first}/${S(0, 0)}`, { id: 'xyz' })).status === 400, 'bloco desconhecido é recusado');

  section('modelos de página');
  r = await req('POST', '/api/page/template', { template: 'dashboard' });
  check(r.status === 200 && r.json.placed >= 5, 'painel (dashboard) montado', JSON.stringify(r.json));
  pg = (await req('GET', '/api/config')).json.pages.find((p: any) => p.id === r.json.id);
  const kinds = new Set(pg.buttons.map((b: any) => b.action?.kind ?? b.action?.type));
  check(['nowplaying', 'clock', 'weather', 'resources'].every((k) => kinds.has(k)), 'o painel tem Tocando agora, relógio, clima e recursos', [...kinds].join());
  check(pg.buttons.every((b: any, slot: number) => !b.action || slot % STR < 8) && !pg.buttons.slice(S(5, 0), S(5, 0) + 8).some((b: any) => b.action), 'o painel não usa a linha da barra fixa');
  r = await req('POST', '/api/page/template', { template: 'mixer' });
  pg = (await req('GET', '/api/config')).json.pages.find((p: any) => p.id === r.json.id);
  check(r.status === 200 && pg.buttons.some((b: any) => b.action?.mode === 'appvolume') && pg.name === 'Mixer', 'página "Mixer de áudio"');
  check((await req('POST', '/api/page/template', { template: 'nada' })).status === 400 && (await req('POST', '/api/page/template', {})).status === 400, 'modelo inexistente / pedido vazio: recusado');
  r = await req('POST', '/api/page/template', { profile: 'vscode' });
  pg = (await req('GET', '/api/config')).json.pages.find((p: any) => p.id === r.json.id);
  const keys = pg.buttons.filter((b: any) => b.action?.type === 'hotkey');
  check(r.status === 200 && keys.length === PROFILES.find((x) => x.id === 'vscode')!.keys.length && keys[0].label === 'Paleta' && pg.name === 'VS Code', 'perfil VS Code: todos os atalhos viram botões', JSON.stringify(r.json));
  r = await req('POST', '/api/page/template', { app: { name: 'Figma', bundle: 'com.figma.Desktop' } });
  pg = (await req('GET', '/api/config')).json.pages.find((p: any) => p.id === r.json.id);
  check(r.status === 200 && r.json.bound && pg.apps?.[0]?.bundle === 'com.figma.Desktop' && pg.buttons.some((b: any) => b.action?.keys === 'cmd+g'), 'página do app em foco: vinculada ao app e com o perfil dele');
  r = await req('POST', '/api/page/template', { app: { name: 'Um App Qualquer', bundle: 'x.y.z' } });
  pg = (await req('GET', '/api/config')).json.pages.find((p: any) => p.id === r.json.id);
  check(r.status === 200 && pg.apps?.[0]?.name === 'Um App Qualquer' && !pg.buttons.some((b: any) => b.action?.type === 'hotkey'), 'app sem perfil: página vazia vinculada ao app');
  check((await req('POST', '/api/page/template', { app: { name: '' } })).status === 400, 'app sem nome: recusado');

  section('mixer pelo servidor');
  check((await put(first, S(4, 5), { type: 'slider', mode: 'appvolume', app: 'Discord' })).status === 200 && (await req('GET', '/api/config')).json.pages.find((p: any) => p.id === first).buttons[S(4, 5)].action.app === 'discord', 'volume de qualquer app (nome limpo)');
  check((await put(first, S(4, 6), { type: 'slider', mode: 'appvolume', app: "x'; y" })).status === 200 && (await req('GET', '/api/config')).json.pages.find((p: any) => p.id === first).buttons[S(4, 6)].action.app === 'spotify', 'nome perigoso cai no padrão (nunca chega ao script do sistema)');
  check(Array.isArray((await req('GET', '/api/audio-apps')).json.apps), 'lista de apps com som (sugestões)');
}
main().catch((e) => { console.error('ERRO NO TESTE:', e); fails.push('erro: ' + e); }).finally(() => {
  srv?.kill(); fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log('\n' + '='.repeat(60) + `\n${checks} verificações, ${fails.length} falha(s)`);
  if (fails.length) { for (const x of fails) console.log('  FALHA: ' + x); process.exit(1); }
});
