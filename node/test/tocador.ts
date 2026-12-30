// Plugin "Tocador Remoto" no host real, contra um servidor FALSO no lugar da Spotify (nada de rede externa nem conta real): login PKCE, renovação do token, comandos, 429, desconectar.
// Pastas temporárias, portas 8893 (HTTP) e 3993 (plugins), sem mDNS, dry-run. Uso: npm run test:tocador
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createCanvas } from '@napi-rs/canvas';
import { WebSocket } from 'ws';
import { ROOT } from '../src/env.ts';
import { exportBackup } from '../src/backup.ts';

const SRC = path.join(ROOT, '..', 'plugins-proprios', 'tocador-remoto.deckplugin'), ID = 'com.loez.deck.tocador';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-tocador-'));
const DATA = path.join(TMP, 'data'), PLUGINS = path.join(TMP, 'plugins'), DIR = path.join(PLUGINS, 'tocador-remoto.deckplugin');
const HTTP_PORT = 8893, WS_PORT = 3993, CLIENT = 'a'.repeat(32), TRACK = 'spotify:track:' + 'T'.repeat(22), LIST = 'spotify:playlist:' + 'P'.repeat(22);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };
const until = async (what: string, fn: () => unknown, ms = 9000): Promise<boolean> => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch { /* de novo */ } await sleep(100); } check(false, `tempo esgotado: ${what}`); return false; };

// ---------- Spotify falsa ----------
const png = createCanvas(300, 300); png.getContext('2d').fillStyle = '#c33'; png.getContext('2d').fillRect(0, 0, 300, 300);
const calls: string[] = [];
const S = { playing: true, volume: 40, shuffle: false, repeat: 'off', saved: false, limit: 0, challenge: '', refresh: 'r1', access: 'x1', n: 1, expiresIn: 3600, noDevice: false };
let base = '';
const json = (res: http.ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(body === undefined ? undefined : JSON.stringify(body)); };
const fake = http.createServer((req, res) => {
  let data = ''; req.on('data', (c) => (data += c));
  req.on('end', () => {
    const u = new URL(req.url!, base), p = u.pathname, q = u.searchParams;
    if (p === '/img.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(png.toBuffer('image/png')); }
    if (p === '/api/token') {
      const f = new URLSearchParams(data); calls.push('token ' + f.get('grant_type'));
      if (f.get('client_id') !== CLIENT || f.has('client_secret') || req.headers.authorization) return json(res, 400, { error: 'invalid_client' });
      if (f.get('grant_type') === 'authorization_code' && (f.get('code') !== 'CODE' || crypto.createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') !== S.challenge)) return json(res, 400, { error: 'invalid_grant' });
      if (f.get('grant_type') === 'refresh_token' && f.get('refresh_token') !== S.refresh) return json(res, 400, { error: 'invalid_grant' });
      S.n++; S.refresh = 'r' + S.n; S.access = 'x' + S.n;
      return json(res, 200, { access_token: S.access, refresh_token: S.refresh, expires_in: S.expiresIn });
    }
    if (req.headers.authorization !== `Bearer ${S.access}`) return json(res, 401, { error: { status: 401 } });
    calls.push(`${req.method} ${p}${u.search}${data ? ' ' + data : ''}`);
    if (S.limit) return json(res, 429, { error: { status: 429 } }, { 'Retry-After': String(S.limit) });
    if (p === '/v1/me/player' && req.method === 'GET') {
      if (S.noDevice) { res.writeHead(204); return res.end(); }
      return json(res, 200, { is_playing: S.playing, progress_ms: 1000, shuffle_state: S.shuffle, repeat_state: S.repeat, device: { volume_percent: S.volume, supports_volume: true }, actions: { disallows: {} },
        item: { uri: TRACK, name: 'Faixa <de> teste & "aspas"', duration_ms: 200000, explicit: true, artists: [{ name: 'Artista' }], external_urls: { spotify: 'https://open.spotify.com/track/x' }, album: { images: [{ url: base + '/img.png', width: 300 }] } } });
    }
    if (p === '/v1/me/library/contains') return json(res, 200, [S.saved]);
    if (p === '/v1/me/library') { S.saved = req.method === 'PUT'; return json(res, 200); }
    if (p === '/v1/me/playlists') return json(res, 200, { items: [{ uri: LIST, name: 'Minha lista', external_urls: { spotify: 'https://open.spotify.com/playlist/x' } }, null], next: null });
    if (p === '/v1/playlists/' + 'P'.repeat(22)) return json(res, 200, { name: 'Minha lista', images: [{ url: base + '/img.png' }] });
    if (p === '/v1/me/player/play') S.playing = true; else if (p === '/v1/me/player/pause') S.playing = false;
    else if (p === '/v1/me/player/volume') S.volume = Number(q.get('volume_percent'));
    else if (p === '/v1/me/player/shuffle') S.shuffle = q.get('state') === 'true';
    else if (p === '/v1/me/player/repeat') S.repeat = q.get('state')!;
    else if (!/\/v1\/me\/player\/(next|previous)$/.test(p)) return json(res, 404, { error: { status: 404 } });
    res.writeHead(204); res.end();
  });
});

// ---------- host ----------
const req = (method: string, p: string, body?: unknown): Promise<{ status: number; json: any; body: Buffer }> => new Promise((resolve, reject) => {
  const b = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const r = http.request({ host: '127.0.0.1', port: HTTP_PORT, method, path: p, headers: b ? { 'Content-Length': String(b.length), 'Content-Type': 'application/json' } : {} }, (res) => {
    const ch: Buffer[] = []; res.on('data', (c) => ch.push(c)); res.on('end', () => { const all = Buffer.concat(ch); let j: any; try { j = JSON.parse(all.toString()); } catch { /* binário */ } resolve({ status: res.statusCode || 0, json: j, body: all }); });
  });
  r.on('error', reject); r.end(b);
});
const info = async () => (await req('GET', '/api/plugins')).json.plugins.find((p: any) => p.uuid === ID);

let srv: ChildProcess | undefined;
async function main() {
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
  fs.mkdirSync(DATA, { recursive: true }); fs.cpSync(SRC, DIR, { recursive: true });
  const env = { ...process.env, DECK_DATA: DATA, DECK_PORT: String(HTTP_PORT), DECK_PLUGIN_PORT: String(WS_PORT), DECK_PLUGINS_DIR: PLUGINS, DECK_ULANZI_DIR: path.join(TMP, 'nada'), DECK_NOMDNS: '1', DECK_DRYRUN: '1',
    DECK_REMOTE_API: base, DECK_REMOTE_AUTH: base, DECK_REMOTE_PORT: '0', DECK_REMOTE_POLL_MS: '300' };
  srv = spawn(process.execPath, ['src/main.ts'], { cwd: ROOT, env, stdio: 'ignore' });
  await until('servidor no ar', () => req('GET', '/api/config'));

  console.log('\n== manifesto e ícones');
  const me = await info();
  check(me?.supported && me.actions.length === 12, 'plugin listado e suportado, com 12 ações', JSON.stringify(me));
  check((await req('GET', '/plugins/tocador-remoto.deckplugin/pi/index.html')).status === 200, 'tela de configuração servida');
  const sdk = fs.readFileSync(path.join(ROOT, '..', 'sdk', 'deck-plugin.mjs'), 'utf8');
  check(fs.readFileSync(path.join(SRC, 'plugin', 'deck-plugin.mjs'), 'utf8') === sdk, 'a cópia do SDK é igual a sdk/deck-plugin.mjs');

  const names = ['tocar', 'proxima', 'volmais', 'mudo', 'curtir', 'repetir', 'aleatorio', 'playlist'];
  const slot: Record<string, number> = {}, ids: Record<string, string> = {};
  for (const [i, n] of names.entries()) {
    slot[n] = i;
    const r = await req('POST', `/api/button/1/${i}/plugin`, { plugin: ID, action: `${ID}.${n}` });
    ids[n] = r.json?.actionid;
  }
  await until('plugin conectado', async () => (await info())?.ready);
  const press = async (n: string) => (await req('POST', `/api/test/1/${slot[n]}`)).json;
  check(/login|log in|Entre na conta/i.test((await press('tocar')).msg), 'sem login, o toque avisa e nada é chamado');
  check(calls.length === 0, 'nenhum pedido antes do login', calls.join());

  console.log('\n== login PKCE pela tela');
  const ws = new WebSocket(`ws://127.0.0.1:${WS_PORT}`, { origin: `http://localhost:${HTTP_PORT}` }), got: any[] = [];
  ws.on('message', (d) => got.push(JSON.parse(d.toString())));
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ type: 'hello', protocol: 2, role: 'ui', id: ids.playlist }));
  const ask = async (payload: unknown, f: (m: any) => boolean) => { got.length = 0; ws.send(JSON.stringify({ type: 'plugin.send', payload })); let m: any; await until('resposta da tela', () => (m = got.map((x) => x.payload).find((x) => x && f(x)))); return m; };
  const no = await ask({ type: 'login', clientId: CLIENT }, (m) => m.type === 'status');
  check(!no.authUrl, 'sem aceitar os termos não abre o login');
  check(!(await ask({ type: 'login', clientId: 'curto', accept: true }, (m) => m.type === 'status')).authUrl, 'Client ID inválido é recusado');
  const st = await ask({ type: 'login', clientId: CLIENT, accept: true }, (m) => !!m.authUrl);
  const au = new URL(st.authUrl), redirect = au.searchParams.get('redirect_uri')!, state = au.searchParams.get('state')!;
  S.challenge = au.searchParams.get('code_challenge')!;
  check(au.searchParams.get('code_challenge_method') === 'S256' && au.searchParams.get('client_id') === CLIENT && !au.searchParams.has('client_secret'), 'pedido de autorização: PKCE S256, sem client secret');
  check(/^http:\/\/127\.0\.0\.1:\d+\/callback$/.test(redirect), 'retorno em 127.0.0.1', redirect);
  check((await fetch(`${redirect}?code=CODE&state=errado`)).status === 400 && !fs.existsSync(path.join(DIR, 'config.json')), 'retorno com state errado é recusado');
  S.expiresIn = 1;   // o 1º token já nasce vencido: força a renovação
  check((await fetch(`${redirect}?code=CODE&state=${state}`)).status === 200, 'retorno correto conclui o login');
  S.expiresIn = 3600;
  await until('token salvo', () => fs.existsSync(path.join(DIR, 'config.json')));
  check((fs.statSync(path.join(DIR, 'config.json')).mode & 0o777) === 0o600 || process.platform === 'win32', 'config.json com permissão 0600');
  check((await req('GET', '/plugins/tocador-remoto.deckplugin/config.json')).status === 404, 'config.json nunca é servido');
  await until('leitura do player', () => calls.some((c) => c.startsWith('GET /v1/me/player?')) && calls.some((c) => c.includes('/library/contains')));
  check(calls.includes('token refresh_token') && JSON.parse(fs.readFileSync(path.join(DIR, 'config.json'), 'utf8')).refreshToken === S.refresh, 'token vencido é renovado e o novo token de renovação é guardado');

  console.log('\n== teclas');
  const img = async (n: string) => (await req('GET', `/api/preview/1/${slot[n]}.png`)).body;
  await sleep(1200);
  fs.mkdirSync(path.join(TMP, 'png'));
  for (const n of names) fs.writeFileSync(path.join(TMP, 'png', n + '.png'), await img(n));
  const act = async (n: string, f: () => boolean, what: string) => { const r = await press(n); await until(what, f); check(f(), what, JSON.stringify(r)); };
  await act('tocar', () => !S.playing, 'tocar/pausar: pausa');
  await act('tocar', () => S.playing, 'tocar/pausar: volta a tocar');
  await act('proxima', () => calls.includes('POST /v1/me/player/next'), 'próxima faixa');
  await act('volmais', () => S.volume === 50, 'volume +10');
  await act('mudo', () => S.volume === 0, 'mudo');
  await act('mudo', () => S.volume === 50, 'sair do mudo volta ao volume anterior');
  await act('curtir', () => S.saved, 'curtir usa PUT /me/library');
  check(calls.includes(`PUT /v1/me/library?uris=${encodeURIComponent(TRACK)}`), 'uris vai na query');
  await act('curtir', () => !S.saved, 'descurtir usa DELETE /me/library');
  await act('repetir', () => S.repeat === 'context', 'repetir: desligado -> tudo');
  await act('aleatorio', () => S.shuffle, 'aleatório liga');
  const lists = await ask({ type: 'playlists' }, (m) => m.type === 'playlists');
  check(lists.items.length === 1 && lists.items[0].uri === LIST, 'tela lista as playlists');
  ws.send(JSON.stringify({ type: 'button.settings.save', settings: { playlist: 'https://open.spotify.com/playlist/' + 'P'.repeat(22) + '?si=1' } }));
  await sleep(1000);
  await act('playlist', () => calls.some((c) => c === `PUT /v1/me/player/play {"context_uri":"${LIST}"}`), 'tocar playlist (link colado vira URI)');
  fs.writeFileSync(path.join(TMP, 'png', 'playlist-escolhida.png'), await img('playlist'));

  console.log('\n== sem aparelho e 429');
  S.noDevice = true; await sleep(800);
  check(/aparelho|device/i.test((await press('mudo')).msg), 'sem aparelho ativo: aviso');
  S.noDevice = false; await sleep(800);
  S.limit = 4; const n0 = calls.length;
  await sleep(1500);
  const during = calls.length - n0;
  check(during <= 1, 'depois do 429 não há novos pedidos até o Retry-After', String(during));
  check(/aguarde|wait/i.test((await press('proxima')).msg), 'o toque avisa quanto esperar');
  check(calls.length - n0 === during, 'e não chama a API');
  S.limit = 0; await sleep(3200);
  await act('proxima', () => calls.length > n0 + during + 0, 'passado o prazo, volta a funcionar');

  console.log('\n== segredos, backup e desconectar');
  const log = ((await info()).log as string[]).join('\n');
  check(![CLIENT, S.refresh, S.access, 'CODE', state].some((x) => log.includes(x)), 'log do plugin sem Client ID, tokens, código ou state', log);
  const store = { cfg: (await req('GET', '/api/config')).json, settings: {} } as never;
  const backup = JSON.stringify(exportBackup(store, true));
  check(![CLIENT, S.refresh, S.access].some((x) => backup.includes(x)), 'o backup (mesmo com segredos) não leva tokens nem Client ID');
  await ask({ type: 'logout' }, (m) => m.type === 'status' && m.connected === false);
  check(!fs.existsSync(path.join(DIR, 'config.json')), 'desconectar apaga o config.json');
  ws.close();
}

try { await main(); }
catch (e) { fails.push(String((e as Error)?.stack || e)); console.log(e); }
finally { srv?.kill(); fake.close(); fake.closeAllConnections(); }
console.log(`\n${checks} verificações, ${fails.length} falhas. Imagens das teclas: ${path.join(TMP, 'png')}`);
if (fails.length) { for (const f of fails) console.log(' - ' + f); process.exit(1); }
process.exit(0);
