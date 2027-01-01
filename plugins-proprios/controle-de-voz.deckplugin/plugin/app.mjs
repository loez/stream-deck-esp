// Plugin "Controle de Voz": controla a voz do app Discord pelo IPC local dele (RPC). Projeto não oficial, sem vínculo com a Discord Inc.
// SDK do projeto (deck-plugin.mjs, protocolo v2). Sem dependências.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Plugin } from './deck-plugin.mjs';
import { Ipc } from './ipc.mjs';
import * as auth from './auth.mjs';
import { icon, COLORS } from './icons.mjs';

const plugin = new Plugin();
const EN = plugin.language.startsWith('en');
const T = (pt, en) => (EN ? en : pt);
const short = (b) => b.action.split('.').pop();
const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'config.json');
const test = (name) => (process.env.DECK_DISCORD_IPC !== undefined ? Number(process.env[name]) || 0 : 0);   // atalhos de tempo só com o simulador
const RETRY = test('DECK_DISCORD_RETRY_MS') || 30_000;   // o Discord aceita cerca de 2 conexões por minuto
const AUTHORIZE_TIMEOUT = 150_000;
const SHORT_TAP = 30;   // a placa ESP manda "down" e "up" juntos no toque

let config = auth.load(FILE);
let ipc = null, authed = false, connecting = null, loggingIn = false, retryTimer = null, generation = 0;
let status = 'setup', problem = '';
const handshakes = [];
const viewers = new Set();   // botões com a tela de configuração aberta
const empty = () => ({ voice: null, channel: null, video: false, screen: false, guilds: [], channels: {} });
let st = empty();
const hasTokens = () => !!(config.access_token || config.refresh_token);
const videoAllowed = () => !config.noVideo;

// ---------- conexão ----------
const waitFor = () => Math.max(0, handshakes.length ? handshakes.at(-1) + RETRY - Date.now() : 0);
function allowed() { while (handshakes.length && Date.now() - handshakes[0] > RETRY * 2) handshakes.shift(); return handshakes.length < 2; }

async function open(clientId) {
  if (!allowed()) throw Object.assign(new Error('limite'), { code: 'ratelimit' });
  return Ipc.connect(clientId, { onSocket: () => handshakes.push(Date.now()), onEvent, onClose: lost });
}
function drop() { const c = ipc; ipc = null; authed = false; resetState(); c?.close(); }
function resetState() { st = empty(); chain = Promise.resolve(); ptt.held.clear(); ptt.latched.clear(); ptt.releasing.clear(); ptt.sent = false; }
function lost(c) {
  if (c !== ipc) return;
  ipc = null; authed = false; resetState();
  if (status === 'on') status = 'offline';
  redraw(); schedule();
}
function schedule(ms = Math.max(RETRY, waitFor())) {
  if (retryTimer || authed || loggingIn || !hasTokens()) return;
  retryTimer = setTimeout(() => { retryTimer = null; void connect(); }, ms);
}
function stopTimer() { clearTimeout(retryTimer); retryTimer = null; }
function forgetTokens() {
  config = config.clientId ? { clientId: config.clientId } : {};
  auth.save(FILE, config);
}

async function freshToken() {
  if (config.access_token && (config.expires_at ?? 0) - Date.now() > 60_000) return;
  const gen = generation;
  const t = await auth.refresh(config.clientId, config.refresh_token);
  if (gen !== generation) return;
  config = { ...config, ...t, refresh_token: t.refresh_token || config.refresh_token };
  auth.save(FILE, config);
}

/** Conexão automática, com o token salvo. Respeita o intervalo entre handshakes. */
function connect() {
  if (connecting || authed || loggingIn) return connecting;
  if (!hasTokens()) { status = 'setup'; redraw(); return null; }
  if (waitFor() > 0 || !allowed()) { schedule(); return null; }
  stopTimer();
  const gen = generation;
  connecting = (async () => {
    status = status === 'offline' ? 'offline' : 'connecting'; redraw();
    await freshToken();
    if (gen !== generation) return;
    const c = await open(config.clientId);
    if (gen !== generation) return c.close();
    ipc = c;
    await authenticate(c);
  })().catch((e) => { if (gen === generation) failed(e); }).finally(() => { connecting = null; if (gen === generation) { redraw(); schedule(); } });
  return connecting;
}

function failed(e) {
  plugin.log(`conexão: ${e.code ?? e.name}`, 'warn');
  if (e.code === 4009 || e.code === 'invalid_grant') { forgetTokens(); drop(); status = 'setup'; problem = 'expired'; stopTimer(); return; }
  drop();
  if (e.code === 'offline' || e.code === 'closed') { status = 'offline'; problem = ''; } else { status = 'error'; problem = String(e.code ?? 'erro'); }
}

async function authenticate(c) {
  const data = await c.request('AUTHENTICATE', { access_token: config.access_token });
  if (c !== ipc) return;
  authed = true; status = 'on'; problem = '';
  const user = data?.user ? { id: String(data.user.id), name: String(data.user.global_name || data.user.username || '') } : config.user;
  config = { ...config, user }; auth.save(FILE, config);
  await sync(c);
}

const subscribe = (c, evt, args = {}, cmd = 'SUBSCRIBE') => c.request(cmd, args, { evt }).catch((e) => plugin.log(`${cmd} ${evt}: ${e.code}`, 'warn'));
async function sync(c) {
  st.voice = await c.request('GET_VOICE_SETTINGS').catch((e) => (plugin.log(`GET_VOICE_SETTINGS: ${e.code}`, 'warn'), null));
  await subscribe(c, 'VOICE_SETTINGS_UPDATE');
  await subscribe(c, 'VOICE_CHANNEL_SELECT');
  if (videoAllowed()) { await subscribe(c, 'VIDEO_STATE_UPDATE'); await subscribe(c, 'SCREENSHARE_STATE_UPDATE'); }
  await readChannel();
  redraw();
}

// ---------- canal atual ----------
const person = (v) => ({ id: String(v.user?.id ?? ''), name: String(v.nick || v.user?.global_name || v.user?.username || ''), volume: Number(v.volume ?? 100), mute: !!v.mute });
const STATE_EVENTS = ['VOICE_STATE_CREATE', 'VOICE_STATE_UPDATE', 'VOICE_STATE_DELETE'];
let chain = Promise.resolve();
function readChannel() {   // em fila: duas trocas de canal seguidas não podem cruzar as inscrições
  chain = chain.then(async () => {
    const c = ipc; if (!c || !authed) return;
    const ch = await c.request('GET_SELECTED_VOICE_CHANNEL').catch(() => null);
    const before = st.channel?.id, id = ch?.id ? String(ch.id) : null;
    if (before && before !== id) for (const e of STATE_EVENTS) await subscribe(c, e, { channel_id: before }, 'UNSUBSCRIBE');
    if (id && before !== id) for (const e of STATE_EVENTS) await subscribe(c, e, { channel_id: id });
    if (c !== ipc) return;
    st.channel = id ? { id, name: String(ch.name ?? ''), users: new Map((ch.voice_states || []).map(person).filter((u) => u.id && u.id !== config.user?.id).map((u) => [u.id, u])) } : null;
    redraw();
  });
  return chain;
}

function onEvent(evt, d) {
  if (evt === 'VOICE_SETTINGS_UPDATE') st.voice = { ...st.voice, ...d };
  else if (evt === 'VOICE_CHANNEL_SELECT') return void readChannel();
  else if (evt === 'VIDEO_STATE_UPDATE') st.video = !!d.active;
  else if (evt === 'SCREENSHARE_STATE_UPDATE') st.screen = !!d.active;
  else if (STATE_EVENTS.includes(evt) && st.channel) {
    const u = person(d); if (!u.id || u.id === config.user?.id) return;
    if (evt === 'VOICE_STATE_DELETE') st.channel.users.delete(u.id); else st.channel.users.set(u.id, u);
  } else return;
  redraw();
}

// ---------- conectar (botão da tela) ----------
async function login(clientId) {
  if (loggingIn) return;
  if (!/^\d{15,20}$/.test(clientId)) { problem = 'clientid'; return redraw(); }
  loggingIn = true; stopTimer(); problem = '';
  if (connecting) await connecting;
  const gen = generation;
  try {
    status = 'authorizing'; redraw();
    if (ipc && (authed || ipc.clientId !== clientId)) drop();
    if (!ipc) { const c = await open(clientId); if (gen !== generation) return c.close(); ipc = c; }
    const c = ipc, { verifier, challenge } = auth.pkce();
    const authorize = (scopes) => c.request('AUTHORIZE', { client_id: clientId, response_type: 'code', scopes, code_challenge: challenge, code_challenge_method: 'S256' }, { timeout: AUTHORIZE_TIMEOUT });
    let scopes = [...auth.BASE_SCOPES, ...auth.VIDEO_SCOPES], noVideo = false, res;
    try { res = await authorize(scopes); }
    catch (e) {
      if (e.code !== 5000 || /access_denied|denied/i.test(e.message)) throw e;
      scopes = auth.BASE_SCOPES; noVideo = true; res = await authorize(scopes);
    }
    const tokens = await auth.exchange(clientId, String(res?.code ?? ''), verifier);
    if (gen !== generation) return;
    config = { clientId, ...tokens, scopes, noVideo };
    auth.save(FILE, config);
    await authenticate(c);
  } catch (e) {
    if (gen !== generation) return;
    plugin.log(`autorização: ${e.code ?? e.name}`, 'warn');
    drop(); status = hasTokens() ? 'offline' : 'setup';
    problem = e.code === 5000 ? (/denied/i.test(e.message) ? 'denied' : 'scope') : e.code === 4000 || e.code === 4007 || e.code === 'invalid_client' ? 'clientid' : String(e.code ?? 'erro');
  } finally { loggingIn = false; redraw(); schedule(); }
}

function logout() {
  generation++; stopTimer(); pttRelease(); auth.erase(FILE); config = {}; drop(); status = 'setup'; problem = ''; redraw();
}

// ---------- comandos ----------
const offlineText = () => (!hasTokens() ? T('Conecte na tela do botão', 'Connect in the button settings') : T('Discord não conectado', 'Discord is not connected'));
const warn = (b, text) => { b?.alert(); b?.toast(text); };
const errorText = (e) => ({ 4006: T('Sem permissão no Discord; conecte de novo', 'Discord denied permission; connect again'), 5003: T('Você já está em um canal; marque "Forçar"', 'Already in a channel; tick "Force"') }[e.code] ?? `Discord: ${T('erro', 'error')} ${e.code}`);

async function run(b, cmd, args, timeout) {
  if (!authed) { warn(b, offlineText()); return null; }
  try { const data = await ipc.request(cmd, args, { timeout }); return { data }; }
  catch (e) { plugin.log(`${cmd}: ${e.code}`, 'warn'); warn(b, errorText(e)); return { error: e }; }
}
async function setVoice(b, args) {
  const r = await run(b, 'SET_VOICE_SETTINGS', args);
  if (r && !r.error) { st.voice = r.data?.mode ? r.data : { ...st.voice, ...args }; redraw(); }
}

// Giros rápidos: só um envio por vez, sempre com o último valor.
const queue = new Map();
async function coalesce(key, value, send) {
  const q = queue.get(key);
  if (q) { q.next = value; return; }
  const item = { next: value }; queue.set(key, item);
  try { while (item.next !== undefined) { const v = item.next; item.next = undefined; await send(v); } }
  finally { queue.delete(key); }
}

// ---------- apertar para falar ----------
const ptt = { held: new Map(), latched: new Set(), releasing: new Set(), sent: false };
function pttSync() {
  const want = ptt.held.size > 0 || ptt.latched.size > 0;
  if (want === ptt.sent) return;
  ptt.sent = want;
  if (ipc && authed) ipc.request('PUSH_TO_TALK', { active: want }).catch((e) => plugin.log(`PUSH_TO_TALK: ${e.code}`, 'warn'));
}
function pttRelease(b) {
  if (b) { ptt.held.delete(b.id); ptt.latched.delete(b.id); ptt.releasing.delete(b.id); }
  else { ptt.held.clear(); ptt.latched.clear(); ptt.releasing.clear(); }
  pttSync();
}
function pttDown(b) {
  if (!authed) { void connect(); return warn(b, offlineText()); }
  if (ptt.latched.has(b.id)) { ptt.releasing.add(b.id); return; }
  ptt.held.set(b.id, Date.now()); pttSync(); draw(b);
  if (st.voice?.mode?.type === 'VOICE_ACTIVITY') b.toast(T('O Discord está em detecção de voz', 'Discord is set to voice activity'));
}
function pttUp(b) {
  if (ptt.releasing.delete(b.id)) ptt.latched.delete(b.id);
  else if (ptt.held.has(b.id)) { if (Date.now() - ptt.held.get(b.id) < SHORT_TAP) ptt.latched.add(b.id); }
  else return;
  ptt.held.delete(b.id); pttSync(); draw(b);
}

// ---------- desenho ----------
const clampTo = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
const step = (b) => clampTo(b.settings.step || 10, 100) || 10;
const target = (b) => (b.settings.target === 'input' ? 'input' : 'output');
const limit = (t) => (t === 'input' ? 100 : 200);
const userOf = (b) => st.channel?.users.get(b.settings.user);

/** [desenho, cor, nome no ícone, texto para "mostrar texto", destacado] */
function face(b) {
  const a = short(b);
  const glyph = { mute: 'mic', deafen: 'head', ptt: 'ptt', mode: 'mode', join: 'join', leave: 'leave', volume: 'speaker', uservolume: 'user', video: 'camera', screen: 'screen' }[a];
  if (!authed) {
    if (!hasTokens()) return [glyph, COLORS.warn, T('CONECTAR', 'CONNECT'), T('Conectar na\ntela do botão', 'Connect in\nsettings'), false];
    return [glyph, COLORS.off, status === 'connecting' ? '...' : 'OFFLINE', T('Discord\ndesconectado', 'Discord\ndisconnected'), false];
  }
  const v = st.voice;
  if (a === 'mute') { const off = !!(v?.mute || v?.deaf); return [off ? 'micoff' : 'mic', off ? COLORS.live : COLORS.on, off ? T('MUDO', 'MUTED') : T('ABERTO', 'ON AIR'), off ? T('Microfone mudo', 'Mic muted') : T('Microfone aberto', 'Mic open'), off]; }
  if (a === 'deafen') { const off = !!v?.deaf; return [off ? 'headoff' : 'head', off ? COLORS.live : COLORS.on, off ? T('SURDO', 'DEAF') : T('OUVINDO', 'HEARING'), off ? T('Ensurdecido', 'Deafened') : T('Ouvindo', 'Hearing'), off]; }
  if (a === 'ptt') { const on = ptt.held.has(b.id) || ptt.latched.has(b.id); return [on ? 'ptton' : 'ptt', on ? COLORS.on : COLORS.fg, on ? T('FALANDO', 'TALKING') : T('FALAR', 'TALK'), on ? T('Falando', 'Talking') : T('Aperte para falar', 'Push to talk'), on]; }
  if (a === 'mode') { const p = v?.mode?.type === 'PUSH_TO_TALK'; return ['mode', p ? COLORS.warn : COLORS.on, p ? 'PTT' : T('VOZ', 'VOICE'), p ? T('Apertar para falar', 'Push to talk') : T('Detecção de voz', 'Voice activity'), false]; }
  if (a === 'join') {
    const id = b.settings.channel, name = b.settings.channelName || T('canal', 'channel'), here = !!id && st.channel?.id === id;
    return ['join', !id ? COLORS.warn : here ? COLORS.on : COLORS.fg, id ? name : T('CANAL?', 'CHANNEL?'), id ? name : T('Escolha o canal', 'Pick a channel'), here];
  }
  if (a === 'leave') return ['leave', st.channel ? COLORS.live : COLORS.off, T('SAIR', 'LEAVE'), st.channel?.name || T('Fora de canal', 'Not in a channel'), false];
  if (a === 'volume') {
    const t = target(b), n = v?.[t]?.volume, shown = n == null ? '--' : `${Math.round(n)}%`, label = t === 'input' ? T('Entrada', 'Input') : T('Saída', 'Output');
    const muted = t === 'input' ? !!(v?.mute || v?.deaf) : !!v?.deaf;
    return [t === 'input' ? (muted ? 'micoff' : 'mic') : 'speaker', muted ? COLORS.live : COLORS.fg, shown, `${label}\n${shown}`, false];
  }
  if (a === 'uservolume') {
    const id = b.settings.user, u = userOf(b), name = u?.name || b.settings.userName || '';
    if (!id) return ['user', COLORS.warn, T('PESSOA?', 'PERSON?'), T('Escolha a pessoa', 'Pick a person'), false];
    if (!u) return ['user', COLORS.off, name, `${name}\n${T('fora do canal', 'not in channel')}`, false];
    const shown = u.mute ? T('MUDO', 'MUTED') : `${Math.round(u.volume)}%`;
    return [u.mute ? 'useroff' : 'user', u.mute ? COLORS.live : COLORS.fg, `${[...u.name].slice(0, 5).join('')} ${shown}`, `${u.name}\n${shown}`, u.mute];
  }
  const camera = a === 'video', on = camera ? st.video : st.screen;
  if (!videoAllowed()) return [glyph, COLORS.off, T('INDISP.', 'N/A'), T('Indisponível', 'Unavailable'), false];
  return [glyph, on ? COLORS.on : COLORS.fg, camera ? (on ? T('CÂM. ON', 'CAM ON') : T('CÂMERA', 'CAMERA')) : (on ? T('NA TELA', 'SHARING') : T('TELA', 'SCREEN')), camera ? T('Câmera', 'Camera') : T('Compartilhar tela', 'Share screen'), on];
}
function draw(b) {
  const [glyph, color, label, text, active] = face(b);
  b.set({ image: icon(glyph, color, label, active), text });
}
function redraw() { plugin.list().forEach(draw); viewers.forEach(send); }

/** Estado para a tela. Nunca leva token. */
function send(b) {
  b.sendToUI({ type: 'state', status, problem, connected: hasTokens(), clientEnd: String(config.clientId || '').slice(-4), account: config.user?.name || '', video: videoAllowed(),
    channel: st.channel ? { id: st.channel.id, name: st.channel.name } : null, users: [...(st.channel?.users.values() ?? [])].map((u) => ({ id: u.id, name: u.name })), guilds: st.guilds, channels: st.channels });
}

// ---------- ações ----------
const wanted = (mode, current) => (mode === 'on' ? true : mode === 'off' ? false : !current);
async function toggleMute(b, mode) {
  const on = wanted(mode, !!(st.voice?.mute || st.voice?.deaf));
  await setVoice(b, !on && st.voice?.deaf ? { mute: false, deaf: false } : { mute: on });
}
const toggleDeaf = (b, mode) => setVoice(b, { deaf: wanted(mode, !!st.voice?.deaf) });

function volume(b, value) {
  const t = target(b), v = clampTo(value, limit(t));
  if (!authed || !st.voice) return warn(b, offlineText());
  st.voice = { ...st.voice, [t]: { ...st.voice[t], volume: v } }; redraw();
  return coalesce(t, v, (n) => run(b, 'SET_VOICE_SETTINGS', { [t]: { volume: n } }));
}
function userVolume(b, value) {
  const u = userOf(b), v = clampTo(value, 200);
  u.volume = v; redraw();
  return coalesce(u.id, v, (n) => run(b, 'SET_USER_VOICE_SETTINGS', { user_id: u.id, volume: n }));
}
function needUser(b) {
  if (!authed) return warn(b, offlineText()), null;
  if (!b.settings.user) return b.toast(T('Escolha a pessoa na tela do botão', 'Pick the person in the button settings')), null;
  return userOf(b) ?? (warn(b, T('A pessoa não está no canal', 'That person is not in the channel')), null);
}
async function userMute(b) {
  const u = needUser(b); if (!u) return;
  const r = await run(b, 'SET_USER_VOICE_SETTINGS', { user_id: u.id, mute: !u.mute });
  if (r && !r.error) { u.mute = !u.mute; redraw(); }
}
async function toggleMedia(b, cmd) {
  if (!authed) return warn(b, offlineText());
  if (!videoAllowed()) return warn(b, T('O Discord não liberou câmera e tela para este aplicativo', 'Discord did not grant camera and screen to this app'));
  await run(b, cmd, {});
}

const PRESS = {
  mute: (b) => toggleMute(b, b.settings.mode),
  deafen: (b) => toggleDeaf(b, b.settings.mode),
  ptt: () => {},
  mode: (b) => {
    const now = st.voice?.mode?.type;
    const type = ['PUSH_TO_TALK', 'VOICE_ACTIVITY'].includes(b.settings.mode) ? b.settings.mode : now === 'PUSH_TO_TALK' ? 'VOICE_ACTIVITY' : 'PUSH_TO_TALK';
    return setVoice(b, { mode: { type } });
  },
  join: async (b) => {
    const id = b.settings.channel;
    if (!id) return b.toast(T('Escolha o canal na tela do botão', 'Pick the channel in the button settings'));
    const leave = st.channel?.id === id;
    const r = await run(b, 'SELECT_VOICE_CHANNEL', leave ? { channel_id: null, timeout: 15 } : { channel_id: id, timeout: 15, navigate: false, ...(b.settings.force === true ? { force: true } : {}) }, 20_000);
    if (r && !r.error) await readChannel();
  },
  leave: async (b) => { const r = await run(b, 'SELECT_VOICE_CHANNEL', { channel_id: null, timeout: 15 }, 20_000); if (r && !r.error) await readChannel(); },
  volume: (b) => {
    const t = target(b);
    if (b.controller === 'Encoder') return t === 'input' ? toggleMute(b) : toggleDeaf(b);
    const now = st.voice?.[t]?.volume ?? 0, how = b.settings.mode || 'up';
    return volume(b, how === 'set' ? b.settings.value ?? 100 : now + (how === 'down' ? -step(b) : step(b)));
  },
  uservolume: (b) => {
    const how = b.settings.mode || 'mute';
    if (b.controller === 'Encoder' || how === 'mute') return userMute(b);
    const u = needUser(b); if (!u) return;
    return userVolume(b, how === 'set' ? b.settings.value ?? 100 : u.volume + (how === 'down' ? -step(b) : step(b)));
  },
  video: (b) => toggleMedia(b, 'TOGGLE_VIDEO'),
  screen: (b) => toggleMedia(b, 'TOGGLE_SCREENSHARE'),
};
const ROTATE = {
  volume: (b, ticks) => volume(b, (st.voice?.[target(b)]?.volume ?? 0) + ticks * step(b)),
  uservolume: (b, ticks) => { const u = needUser(b); if (u) return userVolume(b, u.volume + ticks * step(b)); },
};

async function listChannels(guild) {
  if (!authed || !/^\d{1,25}$/.test(guild)) return;
  const r = await ipc.request('GET_CHANNELS', { guild_id: guild }).catch((e) => plugin.log(`GET_CHANNELS: ${e.code}`, 'warn'));
  st.channels = { ...st.channels, [guild]: (r?.channels || []).filter((c) => c.type === 2 || c.type === 13).map((c) => ({ id: String(c.id), name: String(c.name) })) };
  viewers.forEach(send);
}
async function message(b, m) {
  viewers.add(b);
  if (m?.type === 'login') return login(String(m.clientId ?? '').trim());
  if (m?.type === 'logout') return logout();
  if (m?.type === 'channels') return listChannels(String(m.guild ?? ''));
  if (m?.type === 'guilds' && authed) {
    const r = await ipc.request('GET_GUILDS').catch((e) => plugin.log(`GET_GUILDS: ${e.code}`, 'warn'));
    if (r) st.guilds = (r.guilds || []).map((g) => ({ id: String(g.id), name: String(g.name) }));
  }
  send(b);
}

for (const name of Object.keys(PRESS)) {
  plugin.action(name, {
    onAdd: (b) => { draw(b); if (!authed && status !== 'offline') void connect(); },
    onPress: (b) => { if (name !== 'ptt' && !authed) void connect(); return PRESS[name](b); },
    ...(name === 'ptt' ? { onDown: pttDown, onUp: pttUp } : {}),
    ...(ROTATE[name] ? { onRotate: ROTATE[name] } : {}),
    onSettings: draw,
    onMessage: message,
    onActive: (b, active) => { if (!active && name === 'ptt') pttRelease(b); draw(b); },
    onRemove: (b) => { viewers.delete(b); if (name === 'ptt') pttRelease(b); },
  });
}

// ---------- encerramento: solta o "falar" antes de sair ----------
let closing = false;
function shutdown() {
  if (closing) return; closing = true;
  stopTimer(); pttRelease();
  if (!ipc) process.exit(0);
  setTimeout(() => process.exit(0), 500);
  ipc.end(() => process.exit(0));
}
plugin.onClose = shutdown;
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
