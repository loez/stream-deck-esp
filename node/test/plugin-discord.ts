// Plugin "Controle de Voz": host de plugins falso + Discord falso (socket num diretório temporário) + API de token falsa em 127.0.0.1.
// Nada fala com o Discord real: com DECK_DISCORD_IPC definida o plugin não procura nenhum outro caminho.
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { fakeHost, checkPackage, check, finish, until, sleep } from './plugin-fake-host.ts';
// @ts-expect-error módulo JS do plugin, sem tipos
import { ipcPaths, encode } from '../../plugins-proprios/controle-de-voz.deckplugin/plugin/ipc.mjs';
// @ts-expect-error módulo JS do plugin, sem tipos
import { apiBase } from '../../plugins-proprios/controle-de-voz.deckplugin/plugin/auth.mjs';

const CLIENT = '123456789012345678', RETRY = 400;

console.log('== pacote e caminhos');
checkPackage('controle-de-voz.deckplugin');
check(JSON.stringify(ipcPaths({ DECK_DISCORD_IPC: '/x/s', TMPDIR: '/tmp' }, 'linux')) === '["/x/s"]' && ipcPaths({ DECK_DISCORD_IPC: '' }, 'darwin').length === 0, 'com DECK_DISCORD_IPC não procura nenhum outro caminho');
check(ipcPaths({}, 'win32').length === 10 && ipcPaths({}, 'win32')[9] === '\\\\?\\pipe\\discord-ipc-9', 'pipes do Windows');
const linux = ipcPaths({ XDG_RUNTIME_DIR: '/run/user/1' }, 'linux');
check(['/run/user/1/discord-ipc-0', '/run/user/1/snap.discord/discord-ipc-1', '/run/user/1/app/com.discordapp.Discord/discord-ipc-2', '/tmp/app/dev.vencord.Vesktop/discord-ipc-0'].every((p) => linux.includes(p)), 'caminhos do Linux (snap, flatpak, Vesktop)');
check(ipcPaths({ TMPDIR: '/var/t/' }, 'darwin')[0] === '/var/t/discord-ipc-0' && !ipcPaths({}, 'darwin').some((p: string) => p.includes('snap')), 'caminhos do macOS');
check(apiBase({}) === 'https://discord.com' && apiBase({ DECK_DISCORD_API: 'https://evil.test' }) === null && apiBase({ DECK_DISCORD_API: 'http://127.0.0.1.evil.test:1' }) === null && apiBase({ DECK_DISCORD_IPC: '/x' }) === null && apiBase({ DECK_DISCORD_API: 'http://127.0.0.1:99' }) === 'http://127.0.0.1:99', 'o token só vai para discord.com (ou 127.0.0.1 nos testes)');

// ---------------- API de token falsa ----------------
const secrets: string[] = [], forms: Record<string, string>[] = [];
let challenge = '', serial = 0, grantError = false, expiresIn = 3600, valid = '';
const secret = (kind: string) => { const s = `${kind}-${++serial}-${randomBytes(8).toString('hex')}`; secrets.push(s); return s; };
let currentRefresh = '';
const api = http.createServer((req, res) => {
  let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => {
    const f = Object.fromEntries(new URLSearchParams(body)); forms.push(f);
    const answer = (status: number, o: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url !== '/api/oauth2/token') return answer(404, {});
    const pkceOk = f.grant_type === 'authorization_code' && createHash('sha256').update(f.code_verifier || '').digest('base64url') === challenge && f.redirect_uri === 'http://localhost';
    if (grantError || !(pkceOk || (f.grant_type === 'refresh_token' && f.refresh_token === currentRefresh))) return answer(400, { error: 'invalid_grant' });
    valid = secret('access'); currentRefresh = secret('refresh');
    answer(200, { access_token: valid, refresh_token: currentRefresh, expires_in: expiresIn, token_type: 'Bearer' });
  });
});
await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));

// ---------------- Discord falso ----------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dv-'));
const sock = process.platform === 'win32' ? `\\\\?\\pipe\\deck-dv-${process.pid}` : path.join(tmp, 's');
const calls: { cmd: string; args: any; evt?: string }[] = [], handshakes: number[] = [], ops: number[] = [];
const voice = { mute: false, deaf: false, mode: { type: 'PUSH_TO_TALK' }, input: { volume: 50 }, output: { volume: 100 } };
const me = { id: '900', username: 'eu', global_name: 'Eu Mesmo' };
const member = (id: string, name: string) => ({ nick: name, mute: false, volume: 100, user: { id, username: name.toLowerCase() } });
const channels: Record<string, any> = { '11': { id: '11', name: 'Geral', type: 2, voice_states: [member('900', 'Eu'), member('901', 'Ana')] }, '12': { id: '12', name: 'Jogos', type: 2, voice_states: [] } };
let selected: string | null = null, scopeError = false, chop = false, client: net.Socket | null = null;
const write = (buf: Buffer) => {   // quadros partidos em pedaços
  if (!chop) return void client?.write(buf);
  const c = client!; for (let i = 0, n = 0; i < buf.length; i += 5, n++) setTimeout(() => c.write(buf.subarray(i, i + 5)), n);
};
const dispatch = (evt: string, data: unknown) => write(encode(1, { cmd: 'DISPATCH', evt, data, nonce: null }));
const server = net.createServer((s) => {
  client = s; let buf = Buffer.alloc(0), authorized = false, authenticated = 0;
  s.on('error', () => {});
  s.on('data', (d: Buffer) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
      const op = buf.readInt32LE(0), len = buf.readInt32LE(4), m = JSON.parse(buf.subarray(8, 8 + len).toString()); buf = buf.subarray(8 + len); ops.push(op);
      if (op === 0) { handshakes.push(Date.now()); if (m.v === 1 && m.client_id === CLIENT) dispatch('READY', { v: 1 }); else write(encode(2, { code: 4000, message: 'Invalid Client ID' })); continue; }
      if (op !== 1) continue;
      calls.push({ cmd: m.cmd, args: m.args, evt: m.evt });
      const ok = (data: unknown) => write(encode(1, { cmd: m.cmd, nonce: m.nonce, data, evt: null }));
      const error = (code: number, message: string) => write(encode(1, { cmd: m.cmd, nonce: m.nonce, evt: 'ERROR', data: { code, message } }));
      if (m.cmd === 'AUTHORIZE') {
        challenge = m.args.code_challenge;
        if (m.args.code_challenge_method !== 'S256' || m.args.response_type !== 'code') error(4000, 'payload');
        else if (scopeError && m.args.scopes.includes('rpc.video.write')) error(5000, 'OAuth2 Error: invalid_scope');
        else { authorized = true; ok({ code: 'codigo' }); }
        continue;
      }
      if (m.cmd === 'AUTHENTICATE') { if (++authenticated > 1) error(4000, 'duas vezes'); else if (m.args.access_token !== valid) error(4009, 'Invalid token'); else { authorized = true; ok({ user: me, scopes: [] }); } continue; }
      if (!authorized) { error(4006, 'Not authenticated'); continue; }
      switch (m.cmd) {
        case 'GET_VOICE_SETTINGS': ok(voice); break;
        case 'SET_VOICE_SETTINGS': for (const [k, v] of Object.entries(m.args as any)) (voice as any)[k] = typeof v === 'object' ? { ...(voice as any)[k], ...(v as object) } : v; ok(voice); break;
        case 'SUBSCRIBE': case 'UNSUBSCRIBE': ok({ evt: m.evt }); break;
        case 'GET_SELECTED_VOICE_CHANNEL': ok(selected ? channels[selected] : null); break;
        case 'SELECT_VOICE_CHANNEL':
          if (m.args.channel_id && selected && selected !== m.args.channel_id && !m.args.force) { error(5003, 'force required'); break; }
          selected = m.args.channel_id; ok(selected ? channels[selected] : null); dispatch('VOICE_CHANNEL_SELECT', { channel_id: selected }); break;
        case 'GET_GUILDS': ok({ guilds: [{ id: '5', name: 'Servidor <b>' }] }); break;
        case 'GET_CHANNELS': ok({ channels: [...Object.values(channels).map(({ id, name, type }) => ({ id, name, type })), { id: '13', name: 'texto', type: 0 }] }); break;
        default: ok(null);
      }
    }
  });
});
const listen = () => new Promise<void>((r) => server.listen(sock, r));
const of = (cmd: string) => calls.filter((c) => c.cmd === cmd);
const ptts = () => of('PUSH_TO_TALK').map((c) => c.args.active);

const env = { DECK_DISCORD_IPC: sock, DECK_DISCORD_API: `http://127.0.0.1:${(api.address() as { port: number }).port}`, DECK_DISCORD_RETRY_MS: String(RETRY) };
const host = await fakeHost('controle-de-voz.deckplugin', { env });
const file = path.join(host.dir, 'config.json');
const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const lastState = () => host.got.filter((m) => m.type === 'ui.send').at(-1)?.payload;
const state = async (ok: (s: any) => boolean, ms = 5000) => until(() => { const s = lastState(); return s && ok(s) ? s : undefined; }, ms);
const shows = async (id: string, re: RegExp, what: string, ms = 5000) => check(!!(await until(() => re.test(host.face(id)), ms)), what, host.face(id).slice(-220));
const down = (id: string) => host.send({ type: 'button.down', ...host.buttons.get(id) });
const up = (id: string) => host.send({ type: 'button.up', ...host.buttons.get(id) });
const toasts = () => host.got.filter((m) => m.type === 'toast').map((m) => m.message as string);
const pressed = async (id: string, cmd: string) => { const n = of(cmd).length; host.press(id); await until(() => of(cmd).length > n); await sleep(30); return of(cmd).at(-1)?.args; };

console.log('== sem configurar e com o Discord fechado');
host.add('mute', 'mu');
await shows('mu', /CONECTAR/, 'pede para conectar');
host.ui('mu', { type: 'login', clientId: 'abc' });
check(!!(await state((s) => s.problem === 'clientid')) && !handshakes.length, 'Client ID que não é número não sai do plugin');
host.ui('mu', { type: 'login', clientId: CLIENT });
check(!!(await state((s) => s.problem === 'offline' && !s.connected)), 'Discord fechado: avisa');

console.log('== autorização (PKCE), quadros partidos');
await listen(); chop = true;
host.ui('mu', { type: 'login', clientId: CLIENT });
check(!!(await state((s) => s.status === 'on' && s.connected, 10000)), 'conecta');
chop = false;
const az = of('AUTHORIZE')[0]!.args;
check(az.client_id === CLIENT && az.scopes.includes('rpc.voice.write') && az.scopes.includes('rpc.video.write') && !az.scopes.includes('messages.read') && !('client_secret' in az), 'escopos pedidos');
check(forms.length === 1 && forms[0]!.grant_type === 'authorization_code' && !('client_secret' in forms[0]!), 'troca o código com o verifier, sem secret');
check(process.platform === 'win32' || (fs.statSync(file).mode & 0o777) === 0o600, 'config.json com permissão 0600');
check(saved().refresh_token === currentRefresh && !fs.readdirSync(host.dir).some((f) => f.includes('.tmp')), 'tokens gravados, sem temporário sobrando');
await shows('mu', /ABERTO/, 'microfone aberto');

console.log('== mudo, ensurdecer e eventos');
check((await pressed('mu', 'SET_VOICE_SETTINGS')).mute === true, 'toque silencia'); await shows('mu', /MUDO/, 'ícone mudo');
check((await pressed('mu', 'SET_VOICE_SETTINGS')).mute === false, 'toque reativa');
host.add('deafen', 'de', { mode: 'on' });
check((await pressed('de', 'SET_VOICE_SETTINGS')).deaf === true, 'ensurdece (modo ligar)'); await shows('de', /SURDO/, 'ícone surdo');
const both = await pressed('mu', 'SET_VOICE_SETTINGS');
check(both.mute === false && both.deaf === false, 'reativar o microfone surdo desfaz o ensurdecer');
// dois eventos num só pacote
client!.write(Buffer.concat([encode(1, { cmd: 'DISPATCH', evt: 'VOICE_SETTINGS_UPDATE', data: { ...voice, mute: true } }), encode(1, { cmd: 'DISPATCH', evt: 'VOICE_SETTINGS_UPDATE', data: { ...voice, deaf: true } })]));
await shows('de', /SURDO/, 'quadros colados: os dois eventos'); await shows('mu', /MUDO/, 'estado vindo do Discord');
dispatch('VOICE_SETTINGS_UPDATE', voice); await shows('mu', /ABERTO/, 'e volta');
client!.write(encode(3, { x: 1 })); check(!!(await until(() => ops.includes(4))), 'responde PING com PONG');

console.log('== apertar para falar');
host.add('ptt', 'pt');
down('pt'); await sleep(120); await shows('pt', /FALANDO/, 'segurando fala'); up('pt');
await until(() => ptts().length === 2); check(JSON.stringify(ptts()) === '[true,false]', 'segurado: liga e solta');
down('pt'); up('pt'); await sleep(100);
check(JSON.stringify(ptts()) === '[true,false,true]', 'toque curto (placa ESP) deixa ligado', JSON.stringify(ptts()));
down('pt'); up('pt'); await until(() => ptts().length === 4);
check(ptts().at(-1) === false, 'o toque seguinte desliga'); await shows('pt', />FALAR</, 'ícone volta');
down('pt'); await until(() => ptts().length === 5);
host.send({ type: 'button.active', ...host.buttons.get('pt'), active: false }); await until(() => ptts().length === 6);
check(ptts().at(-1) === false, 'página saiu: solta'); up('pt');
host.add('ptt', 'p2'); down('p2'); await until(() => ptts().length === 7);
host.send({ type: 'button.remove', ...host.buttons.get('p2') }); await until(() => ptts().length === 8);
check(ptts().at(-1) === false, 'botão removido: solta');

console.log('== modo, canal e participantes');
host.add('mode', 'md'); await shows('md', /PTT/, 'mostra o modo');
check((await pressed('md', 'SET_VOICE_SETTINGS')).mode.type === 'VOICE_ACTIVITY', 'alterna o modo'); await shows('md', /VOZ/, 'ícone do modo');
host.add('join', 'jg', { guild: '5', channel: '11', channelName: 'Geral' });
host.add('join', 'jj', { guild: '5', channel: '12', channelName: 'Jogos' });
host.add('uservolume', 'uv', { user: '901', userName: 'Ana' });
const joined = await pressed('jg', 'SELECT_VOICE_CHANNEL');
check(joined.channel_id === '11' && !('force' in joined) && joined.navigate === false, 'entra sem force');
await shows('uv', /100%/, 'participante do canal');
check(!!(await until(() => calls.some((c) => c.evt === 'VOICE_STATE_UPDATE' && c.args.channel_id === '11'))), 'assina o canal');
host.press('jj'); check(!!(await until(() => toasts().some((t) => /Forçar/.test(t)))), '5003: pede para marcar "Forçar"');
host.buttons.get('jj').settings = { channel: '12', channelName: 'Jogos', force: true }; host.send({ type: 'button.settings', ...host.buttons.get('jj') });
check((await pressed('jj', 'SELECT_VOICE_CHANNEL')).force === true, 'com a opção marcada, força');
check(!!(await until(() => calls.some((c) => c.cmd === 'UNSUBSCRIBE' && c.args.channel_id === '11'))), 'cancela a assinatura do canal antigo');
await shows('uv', /Ana/, 'pessoa fora do canal continua com o nome');
check((await pressed('jj', 'SELECT_VOICE_CHANNEL')).channel_id === null, 'tocar de novo sai');
await pressed('jg', 'SELECT_VOICE_CHANNEL'); await shows('uv', /100%/, 'voltou');
dispatch('VOICE_STATE_UPDATE', { ...member('901', 'Ana'), volume: 60 }); await shows('uv', /60%/, 'volume vindo do evento');
host.rotate('uv', 2); await until(() => of('SET_USER_VOICE_SETTINGS').at(-1)?.args.volume === 80);
check(of('SET_USER_VOICE_SETTINGS').at(-1)?.args.user_id === '901', 'knob muda o volume da pessoa');
check((await pressed('uv', 'SET_USER_VOICE_SETTINGS')).mute === true, 'silencia a pessoa'); await shows('uv', /MUDO/, 'ícone mudo da pessoa');
dispatch('VOICE_STATE_DELETE', member('901', 'Ana')); await sleep(100); host.press('uv');
check(!!(await until(() => toasts().some((t) => /não está no canal/.test(t)))), 'quem saiu não recebe comando');
host.add('leave', 'lv'); check((await pressed('lv', 'SELECT_VOICE_CHANNEL')).channel_id === null, 'sair da chamada');

console.log('== volume (tecla e knob)');
host.add('volume', 'vo', { target: 'output', mode: 'set', value: 150 });
check((await pressed('vo', 'SET_VOICE_SETTINGS')).output.volume === 150, 'valor fixo de saída');
host.add('volume', 'kn', { target: 'input', step: 20 }); const knob = host.buttons.get('kn'); knob.controller = 'Encoder';
host.send({ type: 'button.remove', ...knob }); host.send({ type: 'button.add', ...knob });
await shows('kn', /50%/, 'volume de entrada');
host.rotate('kn', 1); host.rotate('kn', 1); host.rotate('kn', 1); host.rotate('kn', 1);
await until(() => voice.input.volume === 100);
check(voice.input.volume === 100, 'giros somam e param em 100 na entrada', String(voice.input.volume));
await shows('kn', /100%/, 'ícone do knob');
check((await pressed('kn', 'SET_VOICE_SETTINGS')).mute === true, 'apertar o knob de entrada silencia');

console.log('== câmera, tela e a tela de configuração');
host.add('video', 'vd'); host.add('screen', 'sc');
await pressed('vd', 'TOGGLE_VIDEO'); await pressed('sc', 'TOGGLE_SCREENSHARE');
dispatch('VIDEO_STATE_UPDATE', { active: true }); await shows('vd', /ON/, 'câmera ligada');
dispatch('SCREENSHARE_STATE_UPDATE', { active: true }); await shows('sc', /NA TELA/, 'compartilhando');
host.ui('jg', { type: 'guilds' }); check(!!(await state((s) => s.guilds?.[0]?.id === '5')), 'lista servidores');
host.ui('jg', { type: 'channels', guild: '5' }); check(!!(await state((s) => s.channels?.['5']?.length === 2)), 'lista só canais de voz');

console.log('== Discord fecha e volta (intervalo entre conexões)');
const before = handshakes.length;
await new Promise<void>((r) => { client!.destroy(); server.close(() => r()); });
await shows('mu', /OFFLINE/, 'mostra desconectado');
host.press('mu'); check(!!(await until(() => toasts().some((t) => /não conectado/.test(t)))), 'toque avisa');
await listen();
check(!!(await until(() => handshakes.length > before, 5000)), 'reconecta sozinho');
await shows('mu', /MUDO|ABERTO/, 'estado de volta');
check(handshakes.slice(1).every((t, i) => t - handshakes[i]! >= 0) && handshakes.at(-1)! - handshakes.at(-2)! >= RETRY - 20, 'respeita o intervalo entre handshakes');
check(forms.length === 1, 'token válido não é renovado');

console.log('== renovação e token inválido');
const dropClient = async () => { await sleep(RETRY * 2); client!.destroy(); };
const old = currentRefresh;
host.stop();   // encerramento: recomeça com o token vencido
const expired = { clientId: CLIENT, access_token: valid, refresh_token: old, expires_at: 0, user: { id: '900', name: 'Eu' } };
const h2 = await fakeHost('controle-de-voz.deckplugin', { env, files: { 'config.json': expired } });
const file2 = path.join(h2.dir, 'config.json'), read2 = () => JSON.parse(fs.readFileSync(file2, 'utf8'));
h2.add('ptt', 'pt'); h2.add('mute', 'mu');
check(!!(await until(() => /MUDO|ABERTO/.test(h2.face('mu')), 8000)), 'renova e conecta');
check(forms.at(-1)?.grant_type === 'refresh_token' && read2().refresh_token === currentRefresh && read2().refresh_token !== old, 'grava o refresh token novo');
await dropClient(); valid = 'revogado';
check(!!(await until(() => /CONECTAR/.test(h2.face('mu')), 8000)), '4009: volta a pedir conexão');
check(!read2().access_token && !read2().refresh_token && read2().clientId === CLIENT, '4009 limpa os tokens');
h2.stop();
grantError = true;
const h3 = await fakeHost('controle-de-voz.deckplugin', { env, files: { 'config.json': expired } });
h3.add('mute', 'mu');
check(!!(await until(() => /CONECTAR/.test(h3.face('mu')) && !JSON.parse(fs.readFileSync(path.join(h3.dir, 'config.json'), 'utf8')).refresh_token, 8000)), 'invalid_grant limpa os tokens');
h3.stop(); grantError = false;

console.log('== invalid_scope, desconectar e encerramento');
scopeError = true; calls.length = 0;
const h4 = await fakeHost('controle-de-voz.deckplugin', { env });
const toasts4 = () => h4.got.filter((m) => m.type === 'toast').map((m) => m.message as string);
h4.add('video', 'vd'); h4.add('ptt', 'pt');
h4.ui('vd', { type: 'login', clientId: CLIENT });
check(!!(await until(() => /INDISP/.test(h4.face('vd')), 8000)), 'invalid_scope: marca câmera e tela como indisponíveis');
check(of('AUTHORIZE').length === 2 && JSON.stringify(of('AUTHORIZE')[1]!.args.scopes) === '["rpc","rpc.voice.read","rpc.voice.write"]', 'reautoriza sem os escopos de vídeo');
h4.press('vd'); check(!!(await until(() => toasts4().some((t) => /não liberou/.test(t)))) && !of('TOGGLE_VIDEO').length, 'toque explica e não envia');
h4.send({ type: 'button.down', ...h4.buttons.get('pt') }); await until(() => ptts().length === 1);
// o app fecha o plugin com o "falar" apertado
const out = [h4.output, JSON.stringify(h4.got)];
h4.stop(); await until(() => ptts().length === 2, 2000);
check(process.platform === 'win32' || JSON.stringify(ptts()) === '[true,false]', 'encerrar o plugin solta o "falar"', JSON.stringify(ptts()));
scopeError = false;
await sleep(100);
const h5 = await fakeHost('controle-de-voz.deckplugin', { env });
h5.add('mute', 'mu'); h5.ui('mu', { type: 'login', clientId: CLIENT });
const file5 = path.join(h5.dir, 'config.json');
check(!!(await until(() => /MUDO|ABERTO/.test(h5.face('mu')), 8000)), 'conecta de novo');
h5.ui('mu', { type: 'logout' });
check(!!(await until(() => !fs.existsSync(file5) && /CONECTAR/.test(h5.face('mu')))), 'Desconectar apaga o arquivo');

const everything = [...out, host.output, h2.output, h3.output, h5.output, ...[host, h2, h3, h5].map((h) => JSON.stringify(h.got))].join('\n');
check(secrets.length >= 6 && !secrets.some((s) => everything.includes(s)), 'nenhum token aparece em log, tela, ícone ou configuração global');
h5.stop(); server.close(); api.close(); client!.destroy(); fs.rmSync(tmp, { recursive: true, force: true });
finish();
