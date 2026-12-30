// Plugin "Tocador Remoto": controla o player da conta do usuário (para Spotify Premium) com o Client ID que o próprio usuário cria.
// SEM dependências. Usa o SDK do projeto (deck-plugin.mjs). Capas e metadados ficam só na memória; nada é gravado em disco.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Plugin } from './deck-plugin.mjs';
import { Api, ApiError, REDIRECT_PADRAO } from './api.mjs';
import { icon, media } from './art.mjs';

const plugin = new Plugin();
const EN = plugin.language.startsWith('en');
const T = (pt, en) => (EN ? en : pt);
const api = new Api(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const short = (b) => b.action.split('.').pop();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// intervalos (ms) entre leituras do player; a variável só serve aos testes
const FAST = Number(process.env.DECK_REMOTE_POLL_MS) || 5000, SLOW = FAST * 3;

let player = null;          // resposta de GET /me/player (null = nada tocando em nenhum aparelho)
let playerAt = 0, nextPoll = 0, polling = null, lastError = null;
let liked = { uri: '', value: false };
let muted = 0;              // volume de antes do mudo

const errorText = (e) => ({
  login: T('Entre na conta (configuração do botão)', 'Log in first (button settings)'),
  expired: T('O login venceu: entre de novo', 'Login expired: log in again'),
  rate: T(`Muitos pedidos: aguarde ${e.wait} s`, `Too many requests: wait ${e.wait} s`),
  quota: T(`Cota da conta de desenvolvedor esgotada: aguarde ${e.wait} s`, `Developer quota exhausted: wait ${e.wait} s`),
  device: T('Abra o player em algum aparelho', 'Open the player on a device'),
  premium: T('Exige conta Premium', 'Requires a Premium account'),
  denied: T('Recusado agora (Premium, restrição do aparelho ou usuário não liberado no seu app)', 'Refused (Premium, device restriction, or user not added to your app)'),
  net: T('Sem conexão', 'No connection'),
  clientid: T('Client ID inválido (32 letras e números)', 'Invalid Client ID (32 letters and digits)'),
  timeout: T('O login demorou demais', 'Login timed out'),
}[e?.code] || T('Falhou', 'Failed') + (e?.status ? ` (HTTP ${e.status})` : ''));

// ---------- capas (memória apenas, no máximo 8) ----------
const covers = new Map();
/** Menor imagem que ainda fica nítida na tecla. */
const pick = (images) => { const l = [...(images || [])].filter((i) => i?.url); return (l.filter((i) => (i.width || 640) >= 150).sort((a, b) => (a.width || 640) - (b.width || 640))[0] || l[0])?.url || ''; };
function cover(url) {
  if (!url || !(url.startsWith('https://') || url.startsWith(process.env.DECK_REMOTE_API || 'https://'))) return null;
  if (covers.has(url)) return covers.get(url);
  covers.set(url, null);
  if (covers.size > 8) covers.delete(covers.keys().next().value);
  (async () => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const type = (r.headers.get('content-type') || '').split(';')[0];
      if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(type)) throw new Error('capa');
      const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 2_000_000) throw new Error('capa grande');
      covers.set(url, `data:${type};base64,${buf.toString('base64')}`); drawAll();
    } catch { covers.delete(url); }
  })();
  return null;
}

// ---------- o que está tocando ----------
function track() {
  const i = player?.item; if (!i) return null;
  return {
    uri: i.uri || '', title: i.name || '', explicit: i.explicit === true,
    artist: i.artists?.map((a) => a.name).join(', ') || i.show?.name || '',
    url: i.external_urls?.spotify || '', image: pick(i.album?.images || i.images || i.show?.images),
  };
}
const disallowed = (k) => player?.actions?.disallows?.[k] === true;
const volume = () => { const d = player?.device; return d && d.supports_volume !== false && Number.isFinite(d.volume_percent) ? d.volume_percent : null; };

// ---------- playlists (nome e capa só na memória) ----------
const lists = new Map();   // uri -> { name, image, url } | null (carregando)
const playlistUri = (v) => { const m = /(?:^spotify:playlist:|open\.spotify\.com\/(?:intl-[\w-]+\/)?playlist\/)([0-9A-Za-z]{22})(?:$|[?/#])/.exec(String(v || '').trim()); return m ? 'spotify:playlist:' + m[1] : ''; };
function playlist(uri) {
  if (lists.has(uri)) return lists.get(uri);
  if (!api.connected) return null;
  lists.set(uri, null);
  api.call('GET', `/v1/playlists/${uri.split(':')[2]}`, { query: { fields: 'name,images,external_urls' } })
    .then((p) => { lists.set(uri, { name: p?.name || '', image: pick(p?.images), url: p?.external_urls?.spotify || '' }); drawAll(); })
    .catch(() => setTimeout(() => lists.delete(uri), 30_000));
  return null;
}

// ---------- desenho ----------
function draw(b) {
  const name = short(b), t = track(), s = player;
  const set = (image, text = null) => b.set({ image, text });
  switch (name) {
    case 'tocar': {
      const playing = s?.is_playing === true;
      if ((b.settings.face || 'capa') === 'capa' && t) return set(media({ cover: cover(t.image), title: t.title, sub: t.artist, explicit: t.explicit, state: playing ? 'pause' : 'play' }), `${t.title}\n${t.artist}`);
      return set(icon(playing ? 'pause' : 'play'));
    }
    case 'tocando':
      if (t) return set(media({ cover: cover(t.image), title: t.title, sub: t.artist, explicit: t.explicit }), `${t.title}\n${t.artist}`);
      return set(icon('note', { off: true, text: api.connected ? T('parado', 'idle') : T('entrar', 'log in') }));
    case 'proxima': return set(icon('next', { off: disallowed('skipping_next') }));
    case 'anterior': return set(icon('previous', { off: disallowed('skipping_prev') }));
    case 'volmais': return set(icon('volup', { off: !!s && volume() === null }));
    case 'volmenos': return set(icon('voldown', { off: !!s && volume() === null }));
    case 'volume': return set(icon('volume', { off: !!s && volume() === null, text: `${b.settings.value ?? 50}%` }));
    case 'mudo': { const v = volume(); return set(icon(v === 0 ? 'mute' : 'volume', { on: v === 0, off: !!s && v === null, text: v === null ? '' : `${v}%` })); }
    case 'aleatorio': return set(icon('shuffle', { on: s?.shuffle_state === true, off: disallowed('toggling_shuffle') }));
    case 'repetir': { const r = s?.repeat_state; return set(icon('repeat', { on: r === 'context' || r === 'track', off: disallowed('toggling_repeat_context') && disallowed('toggling_repeat_track'), text: r === 'track' ? T('faixa', 'track') : r === 'context' ? T('tudo', 'all') : '' })); }
    case 'curtir': return set(icon(t && liked.uri === t.uri && liked.value ? 'liked' : 'like', { on: !!t && liked.uri === t.uri && liked.value, off: !t }));
    case 'playlist': {
      const uri = playlistUri(b.settings.playlist), p = uri ? playlist(uri) : null;
      if (p) return set(media({ cover: cover(p.image), title: p.name, sub: 'playlist' }), p.name);
      return set(icon('list', { off: !uri, text: uri ? '' : T('escolher', 'choose') }));
    }
  }
}
const drawAll = () => plugin.list().forEach(draw);

// ---------- leitura do player: só com botão visível; 5 s tocando, 15 s parado ----------
function refresh() {
  return (polling ??= (async () => {
    try {
      player = await api.call('GET', '/v1/me/player', { query: { additional_types: 'track,episode' } });
      playerAt = Date.now(); lastError = null;
      const uri = track()?.uri || '';
      if (uri && uri !== liked.uri && /^spotify:(track|episode):/.test(uri) && plugin.list('curtir').some((b) => b.active)) {
        const r = await api.call('GET', '/v1/me/library/contains', { query: { uris: uri } });
        liked = { uri, value: r?.[0] === true };
      }
    } catch (e) {
      if (e?.code !== lastError?.code) plugin.log(`leitura do player: ${e?.code || e?.message}`, 'warn');
      lastError = e;
      if (e?.code === 'login' || e?.code === 'expired') player = null;
    } finally {
      let wait = player?.is_playing ? FAST : SLOW;
      const left = (player?.item?.duration_ms ?? 0) - (player?.progress_ms ?? 0);
      if (player?.is_playing && left > 0 && left + 700 < wait) wait = left + 700;   // fim da faixa: olha logo
      nextPoll = Date.now() + wait; polling = null; drawAll();
    }
  })());
}
setInterval(() => { if (api.connected && Date.now() >= nextPoll && plugin.list().some((b) => b.active)) refresh(); }, Math.min(1000, FAST / 2));

/** Antes de alternar algo, o estado precisa ser recente (a pessoa pode ter mexido em outro aparelho). */
async function fresh() {
  if (!api.connected) throw new ApiError(api.expired ? 'expired' : 'login');
  if (Date.now() - playerAt > 2000) await refresh();
  if (lastError) throw lastError;
}
const need = () => { if (!player?.device) throw new ApiError('device'); };
/** Depois de um comando: mostra já o resultado esperado e confere lendo de volta. */
function done() { playerAt = 0; drawAll(); nextPoll = Date.now() + Math.min(900, FAST); }

async function setVolume(v) {
  need(); if (volume() === null) throw new ApiError('denied');
  const value = Math.max(0, Math.min(100, Math.round(v)));
  await api.call('PUT', '/v1/me/player/volume', { query: { volume_percent: value } });
  player.device.volume_percent = value; playerAt = Date.now(); drawAll(); nextPoll = Date.now() + FAST;
}
const step = (b) => Math.max(1, Math.min(50, Number(b.settings.step) || 10));

const commands = {
  async tocar() {
    await fresh();
    const playing = player?.is_playing === true;
    await api.call('PUT', `/v1/me/player/${playing ? 'pause' : 'play'}`);
    if (player) player.is_playing = !playing;
    done();
  },
  async proxima() { await api.call('POST', '/v1/me/player/next'); done(); },
  async anterior() { await api.call('POST', '/v1/me/player/previous'); done(); },
  async volmais(b) { await fresh(); need(); await setVolume((volume() ?? 0) + step(b)); },
  async volmenos(b) { await fresh(); need(); await setVolume((volume() ?? 0) - step(b)); },
  async volume(b) { await fresh(); await setVolume(Number(b.settings.value ?? 50)); },
  async mudo() {
    await fresh(); need();
    const v = volume();
    if (v === 0) await setVolume(muted || 50);
    else { muted = v; await setVolume(0); }
  },
  async aleatorio() {
    await fresh(); need();
    const state = !player.shuffle_state;
    await api.call('PUT', '/v1/me/player/shuffle', { query: { state } });
    player.shuffle_state = state; done();
  },
  async repetir() {
    await fresh(); need();
    const state = { off: 'context', context: 'track', track: 'off' }[player.repeat_state] || 'context';
    await api.call('PUT', '/v1/me/player/repeat', { query: { state } });
    player.repeat_state = state; done();
  },
  async curtir(b) {
    await fresh();
    const uri = track()?.uri || '';
    if (!/^spotify:(track|episode):/.test(uri)) throw new ApiError('device');
    if (liked.uri !== uri) liked = { uri, value: (await api.call('GET', '/v1/me/library/contains', { query: { uris: uri } }))?.[0] === true };
    await api.call(liked.value ? 'DELETE' : 'PUT', '/v1/me/library', { query: { uris: uri } });
    liked = { uri, value: !liked.value };
    drawAll();
    b.toast(liked.value ? T('Adicionada às Músicas Curtidas', 'Added to Liked Songs') : T('Removida das Músicas Curtidas', 'Removed from Liked Songs'));
  },
  async tocando(b) {   // o link de volta exigido: abre a faixa na Spotify
    await fresh();
    const url = track()?.url;
    if (!url) throw new ApiError('device');
    plugin.openUrl(url);
    b.toast(T('Aberta na Spotify', 'Opened in Spotify'));
  },
  async playlist(b) {
    const uri = playlistUri(b.settings.playlist);
    if (!uri) { b.toast(T('Escolha a playlist na configuração do botão', 'Choose the playlist in the button settings')); return b.alert(); }
    await api.call('PUT', '/v1/me/player/play', { body: { context_uri: uri } });
    done();
  },
};

async function run(b, fn) {
  try { await fn(); }
  catch (e) { plugin.log(`${short(b)}: ${e?.code || e?.message}`, 'warn'); b.toast(errorText(e)); b.alert(); }
}

// knob: junta os passos de um giro num pedido só
let ticks = 0, turning = null;
function rotate(b, t) {
  ticks += t * Math.max(1, Math.min(25, Number(b.settings.step) || 5));
  turning ??= (async () => {
    await sleep(200);
    await run(b, async () => { await fresh(); need(); const d = ticks; ticks = 0; await setVolume((volume() ?? 0) + d); });
    ticks = 0; turning = null;
  })();
}

// ---------- tela de configuração ----------
const status = (extra = {}) => ({
  type: 'status', connected: api.connected, expired: api.expired, clientEnd: api.clientId.slice(-4), redirect: REDIRECT_PADRAO,
  track: api.connected ? track() : null, error: lastError ? errorText(lastError) : '', ...extra,
});
const callbackPage = (ok) => `<!doctype html><meta charset="utf-8"><title>Tocador Remoto</title><body style="font:16px system-ui;background:#171a26;color:#f4f5fb;padding:40px">${ok
  ? T('Conectado. Pode fechar esta aba.', 'Connected. You can close this tab.')
  : T('Não foi possível entrar. Volte ao app e tente de novo.', 'Could not log in. Go back to the app and try again.')}</body>`;

async function message(b, p) {
  const send = (extra) => b.sendToUI(status(extra));
  try {
    switch (p?.type) {
      case 'status': if (api.connected) await refresh(); return send();
      case 'login': {
        if (p.accept !== true) return send({ message: T('Aceite os termos para entrar', 'Accept the terms to log in') });
        const url = await api.login(String(p.clientId || '').trim(), (err) => {
          send({ message: err ? errorText(err) : T('Conectado', 'Connected') });
          player = null; playerAt = 0; nextPoll = 0; lastError = null; lists.clear(); drawAll();
        }, callbackPage);
        plugin.openUrl(url);
        return send({ authUrl: url, message: T('Autorize no navegador', 'Authorize in the browser') });
      }
      case 'logout':
        api.logout(); player = null; liked = { uri: '', value: false }; lists.clear(); covers.clear(); lastError = null; drawAll();
        return send({ message: T('Desconectado; o que o plugin guardava foi apagado', 'Disconnected; stored data was deleted') });
      case 'playlists': {
        const items = [];
        for (let offset = 0; offset < 200; offset += 50) {
          const r = await api.call('GET', '/v1/me/playlists', { query: { limit: 50, offset } });
          for (const x of r?.items || []) if (x && playlistUri(x.uri)) items.push({ uri: x.uri, name: x.name || '', url: x.external_urls?.spotify || '' });
          if (!r?.next) break;
        }
        return b.sendToUI({ type: 'playlists', items });
      }
    }
  } catch (e) { send({ message: errorText(e) }); }
}

for (const name of ['tocar', 'tocando', 'proxima', 'anterior', 'volmais', 'volmenos', 'volume', 'mudo', 'curtir', 'repetir', 'aleatorio', 'playlist']) {
  plugin.action(name, {
    onAdd: (b) => { draw(b); nextPoll = Math.min(nextPoll, Date.now() + 300); },
    onActive: (b, active) => { if (active) { draw(b); nextPoll = Math.min(nextPoll, Date.now() + 300); } },
    onSettings: (b) => draw(b),
    onPress: (b) => run(b, () => commands[name](b)),
    onMessage: message,
    ...(name === 'mudo' ? { onRotate: rotate } : {}),
  });
}
