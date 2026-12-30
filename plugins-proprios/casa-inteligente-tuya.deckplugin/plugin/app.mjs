// Plugin "Casa Inteligente (Tuya / Smart Life)": ar-condicionado, tomadas e TV/decodificador por IR pela Tuya Cloud do PRÓPRIO usuário.
// Projeto não oficial: não é feito, revisado nem endossado pela Tuya. SDK do projeto (deck-plugin.mjs, protocolo v2). Sem dependências.
// Segredos: ficam na configuração global do plugin (arquivo do app, só o dono lê, fora do backup), nunca no botão nem no log.
import fs from 'node:fs';
import { Plugin } from './deck-plugin.mjs';
import { TuyaClient, TuyaError, safeEndpoint, scrub } from './tuya.mjs';
import * as D from './devices.mjs';
import { icon, COLORS } from './icons.mjs';

const plugin = new Plugin();
const EN = plugin.language.startsWith('en');
const T = (pt, en) => (EN ? en : pt);
const short = (b) => b.action.split('.').pop();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tuya = new TuyaClient();
let config = {};                 // configuração global: { clientId, clientSecret, endpoint, refreshSeconds, devices, defaultDeviceId }
const states = new Map();        // deviceId -> estado
const syncing = new Map();       // deviceId -> consulta em andamento
const functionsCache = new Map();
const categories = new Map();

const state = (id) => { if (!states.has(id)) states.set(id, D.newState()); return states.get(id); };
// Intervalo de leitura em segundo plano. O plano de avaliação tem cota mensal de chamadas: o padrão é 10 minutos.
const refreshSeconds = () => { const n = Number(config.refreshSeconds ?? 600); return n === 0 ? 0 : Math.max(60, n || 600); };
const save = () => plugin.setGlobal(config);

// ---------- migração da versão antiga (só quando a pasta do plugin antigo foi atualizada no lugar) ----------
const readLegacy = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const legacyButtons = readLegacy('buttons.json');

function adopt(source, what) {
  if (config.clientId && config.clientSecret) return;
  if (!source?.clientId || !source?.clientSecret) return;
  config = { ...config, clientId: String(source.clientId), clientSecret: String(source.clientSecret), endpoint: safeEndpoint(source.endpoint) };
  if (source.deviceId && !config.defaultDeviceId) config.defaultDeviceId = String(source.deviceId);
  tuya.configure(config);
  save();
  plugin.log(T(`credenciais trazidas ${what} da versão anterior`, `credentials migrated ${what} from the previous version`));
}

const ready = plugin.ready.then(() => plugin.getGlobal()).then((g) => {
  config = g || {};
  tuya.configure(config);
  adopt(readLegacy('config.json'), '(config.json)');
});

/** Ajusta a configuração do botão vinda da versão antiga (mesmo botão, nunca pela posição). */
function migrateButton(b) {
  let s = b.settings || {};
  adopt(s, T('(botão)', '(button)'));
  let changed = false;
  const clean = D.cleanSettings(s);
  if (clean) { s = clean; changed = true; }
  if (!s.deviceId) {
    const old = D.legacyButton(legacyButtons, b.action, b.id);
    if (old?.deviceId) { s = { ...old, ...s, deviceId: old.deviceId }; changed = true; }
  }
  if (changed) b.save(s);
}

const deviceOf = (b) => b.settings.deviceId || (D.AC_ACTIONS.has(short(b)) ? config.defaultDeviceId : '') || '';
const buttonsOf = (deviceId) => plugin.list().filter((b) => deviceOf(b) === deviceId);

// ---------- desenho ----------
const MODE_LABEL = { cold: T('FRIO', 'COOL'), hot: T('QUENTE', 'HEAT'), wind: T('VENTO', 'FAN'), wet: T('SECO', 'DRY'), auto: 'AUTO' };
const SPEED_LABEL = { auto: 'AUTO', low: T('BAIXA', 'LOW'), middle: T('MÉDIA', 'MID'), high: T('ALTA', 'HIGH') };
const MODE_COLOR = { cold: COLORS.cold, hot: COLORS.hot, wind: COLORS.wind, wet: COLORS.wet, auto: COLORS.auto };

function keyLabel(irKey, channel) {
  const fixed = { switch: 'POWER', 'volume:1': 'VOL +', 'volume:-1': 'VOL -', 'channel:1': T('CANAL +', 'CH +'), 'channel:-1': T('CANAL -', 'CH -'), 'direction:up': T('CIMA', 'UP'), 'direction:down': T('BAIXO', 'DOWN'), 'direction:left': T('ESQ', 'LEFT'), 'direction:right': T('DIR', 'RIGHT') };
  if (!irKey) return T('TECLA', 'KEY');
  if (irKey === 'number') return `${T('CANAL', 'CH')} ${channel || '?'}`;
  return fixed[irKey] || String(irKey).replace(/^option:/, '').toUpperCase();
}

/** O que o botão mostra: [desenho, cor, valor grande, linha de texto opcional]. */
function face(b) {
  const a = short(b), id = deviceOf(b), s = b.settings;
  if (!tuya.configured) return ['setup', COLORS.warn, 'TUYA', T('Configurar\nTuya', 'Set up\nTuya')];
  if (!id) return ['setup', COLORS.warn, T('ESCOLHA', 'PICK'), T('Selecionar\naparelho', 'Select\ndevice')];
  const st = state(id);
  if (st.error) return ['setup', COLORS.error, st.error, T('Erro', 'Error')];
  if (D.IR_ACTIONS.has(a)) {
    if (a === 'irpower') return ['power', COLORS.fg, 'TV'];
    if (a === 'irvolume') return ['volume', COLORS.fg, 'VOL'];
    if (a === 'irchannel') return ['channel', COLORS.fg, s.irChannelNumber ? String(s.irChannelNumber) : T('CANAL', 'CH')];
    const dir = /^direction:(up|down|left|right)$/.exec(s.irKey || '')?.[1];
    return [dir || (s.irKey === 'switch' ? 'power' : 'key'), COLORS.fg, keyLabel(s.irKey, s.irChannelNumber)];
  }
  const temp = st.known ? `${st.temperature}°` : '--';
  const onColor = st.power ? COLORS.on : COLORS.off;
  switch (a) {
    case 'power': return ['power', onColor, !st.known ? '--' : st.power ? temp : 'OFF'];
    case 'tempup': return ['tempup', COLORS.hot, temp];
    case 'tempdown': return ['tempdown', COLORS.cold, temp];
    case 'tempdial': return ['dial', onColor, !st.known ? '--' : st.power ? temp : 'OFF'];
    case 'preset': return ['preset', COLORS.warn, `${Number(s.targetTemp) || 22}°`];
    case 'currenttemp': return ['temp', onColor, !st.known ? '--' : st.power ? temp : 'OFF'];
    case 'mode': { const m = D.normalMode(st.mode); return [D.MODES.includes(m) ? m : 'auto', MODE_COLOR[m] || COLORS.fg, st.known ? (MODE_LABEL[m] || m.toUpperCase()) : '--']; }
    case 'fanspeed': { const v = D.normalSpeed(st.fanSpeed); return ['fan', COLORS.wind, st.known ? (SPEED_LABEL[v] || v.toUpperCase()) : '--']; }
    case 'swing': return ['swing', st.swing ? COLORS.on : COLORS.off, st.known ? (st.swing ? 'ON' : 'OFF') : '--'];
    case 'plugpower': return ['plug', onColor, !st.known ? '--' : st.power ? (D.formatWatts(st.watts) || 'ON') : 'OFF'];
    case 'plugtimer': {
      const left = st.countdownEndsAt - Date.now();
      return ['timer', left > 0 ? COLORS.on : COLORS.fg, left > 0 ? `${Math.ceil(left / 60000)}min` : `${D.timerMinutes(s)}m`];
    }
    default: return ['setup', COLORS.fg, ''];
  }
}

function draw(b) {
  const [glyph, color, value, text] = face(b);
  const name = b.settings.deviceName ? `${b.settings.deviceName}\n` : '';
  b.set({ image: icon(glyph, color, value), text: text ?? `${name}${value}` });
}
const drawDevice = (id) => buttonsOf(id).forEach(draw);
const drawAll = () => plugin.list().forEach(draw);

// ---------- Tuya ----------
async function categoryOf(id) {
  const known = config.devices?.find((d) => d.id === id)?.category || categories.get(id);
  if (known) return known;
  try { const c = (await tuya.info(id))?.category || ''; categories.set(id, c); return c; } catch { return ''; }
}

const errorTag = (e) => (e instanceof TuyaError && e.code ? (e.code === 28841002 ? T('PLANO', 'PLAN') : `E${e.code}`.slice(0, 8)) : T('REDE', 'NET'));

function explain(e) {
  const hints = {
    1004: T('assinatura recusada: confira o Access Secret', 'signature rejected: check the Access Secret'),
    1013: T('relógio do computador errado', 'computer clock is wrong'),
    1106: T('sem permissão: vincule o app ao projeto e confira o data center', 'permission denied: link the app account and check the data center'),
    1114: T('seu IP não está na lista liberada do projeto', 'your IP is not on the project allowlist'),
    2007: T('data center errado para este IP', 'wrong data center for this IP'),
    28841002: T('o plano IoT Core venceu: renove no painel da Tuya', 'the IoT Core plan expired: renew it in the Tuya console'),
    28841101: T('API não assinada no projeto', 'API not subscribed in the project'),
    28841105: T('projeto sem autorização para esta API', 'project not authorized for this API'),
  };
  return e instanceof TuyaError ? (hints[e.code] || `Tuya ${e.code}`) : T('sem conexão com a Tuya', 'cannot reach Tuya');
}

/** Lê o estado do aparelho. Chamadas simultâneas viram uma só; `maxAge` evita reler o que acabou de ser lido. */
function sync(id, maxAge = 10_000) {
  if (!tuya.configured || !id) return Promise.resolve();
  if (syncing.has(id)) return syncing.get(id);
  if (Date.now() - state(id).syncedAt < maxAge) { drawDevice(id); return Promise.resolve(); }
  const job = (async () => {
    const st = state(id);
    try {
      const category = await categoryOf(id);
      st.category = category;
      st.syncedAt = Date.now();
      if (D.IR_CATEGORIES.has(category)) { st.error = ''; return; }   // IR de TV/decodificador não informa estado
      D.applyStatus(category, await tuya.status(id), st);
      st.known = true; st.error = '';
    } catch (e) {
      st.syncedAt = Date.now();
      st.error = errorTag(e);
      plugin.log(`${T('leitura', 'read')}: ${scrub(e.message)}`, 'warn');
    } finally { drawDevice(id); }
  })().finally(() => syncing.delete(id));
  syncing.set(id, job);
  return job;
}

/** Envia comandos. Se falhar, desfaz a mudança otimista (`before`) e avisa. */
async function send(b, id, commands, before) {
  try {
    if (await categoryOf(id) === 'infrared_ac') commands = D.translateIrAcCommands(commands);
    if (!commands.length) return false;
    await tuya.command(id, commands);
    state(id).error = '';
    return true;
  } catch (e) {
    if (before) Object.assign(state(id), before);
    plugin.log(`${T('comando', 'command')}: ${scrub(e.message)}`, 'error');
    b.alert();
    b.toast(explain(e));
    return false;
  } finally { drawDevice(id); }
}

/** Muda o estado na tela antes da resposta e envia. */
function change(b, id, patch, commands) {
  const st = state(id), before = Object.fromEntries(Object.keys(patch).map((k) => [k, st[k]]));
  Object.assign(st, patch);
  drawDevice(id);
  return send(b, id, commands, before);
}

const fanCommands = (v) => [{ code: 'fan_speed_enum', value: v }, { code: 'fan', value: v }];
const swingCommands = (on) => [{ code: 'gear_vertical', value: on ? 'same' : 'off' }, { code: 'switch_horizontal', value: on }, { code: 'swing', value: on }];
const displayLater = (b, id) => sleep(800).then(() => send(b, id, [{ code: 'display', value: false }]));

async function powerAc(b, id) {
  const on = !state(id).power, display = b.settings.powerDisplay || 'keep';
  const commands = [{ code: 'switch', value: on }];
  if (on && display !== 'keep') commands.push({ code: 'display', value: display === 'on' });
  if (await change(b, id, { power: on }, commands)) {
    b.toast(on ? T('Ar ligado', 'AC on') : T('Ar desligado', 'AC off'));
    if (on && display === 'off') await displayLater(b, id);
  }
}

async function preset(b, id) {
  const s = b.settings, temp = Number(s.targetTemp) || 22;
  const patch = { power: true, temperature: temp };
  const commands = [{ code: 'switch', value: true }, { code: 'temp_set', value: temp }];
  if (s.targetMode) { patch.mode = s.targetMode; commands.push({ code: 'mode', value: s.targetMode }); }
  if (s.targetFanSpeed) { patch.fanSpeed = s.targetFanSpeed; commands.push(...fanCommands(s.targetFanSpeed)); }
  if (s.targetSwing) { patch.swing = s.targetSwing === 'on'; commands.push(...swingCommands(patch.swing)); }
  if (s.targetDisplay) commands.push({ code: 'display', value: s.targetDisplay === 'on' });
  if (await change(b, id, patch, commands)) {
    b.toast(`Preset ${temp}°C`);
    if (s.targetDisplay === 'off') await displayLater(b, id);
  }
}

async function irOptions(id) {
  if (!functionsCache.has(id)) functionsCache.set(id, await tuya.functions(id));
  return D.irOptionKeys(functionsCache.get(id));
}

const PRESS = {
  power: powerAc,
  tempdial: powerAc,
  preset,
  async tempup(b, id) {
    const st = state(id);
    if (st.temperature >= st.maxTemp) return b.toast(T(`Máxima: ${st.maxTemp}°C`, `Maximum: ${st.maxTemp}°C`));
    const v = st.temperature + 1;
    if (await change(b, id, { temperature: v }, [{ code: 'temp_set', value: v }])) b.toast(`${v}°C`);
  },
  async tempdown(b, id) {
    const st = state(id);
    if (st.temperature <= st.minTemp) return b.toast(T(`Mínima: ${st.minTemp}°C`, `Minimum: ${st.minTemp}°C`));
    const v = st.temperature - 1;
    if (await change(b, id, { temperature: v }, [{ code: 'temp_set', value: v }])) b.toast(`${v}°C`);
  },
  async currenttemp(b, id) {
    await sync(id, 3000);
    const st = state(id);
    if (st.error) return b.toast(T('Não consegui ler o aparelho', 'Could not read the device'));
    b.toast(st.power ? `${st.temperature}°C | ${MODE_LABEL[D.normalMode(st.mode)] || st.mode} | ${SPEED_LABEL[D.normalSpeed(st.fanSpeed)] || st.fanSpeed}` : T('Ar desligado', 'AC off'));
  },
  async mode(b, id) {
    const next = D.MODES[(Math.max(0, D.MODES.indexOf(D.normalMode(state(id).mode))) + 1) % D.MODES.length];
    if (await change(b, id, { mode: next }, [{ code: 'mode', value: next }])) b.toast(MODE_LABEL[next]);
  },
  async fanspeed(b, id) {
    const next = D.SPEEDS[(Math.max(0, D.SPEEDS.indexOf(D.normalSpeed(state(id).fanSpeed))) + 1) % D.SPEEDS.length];
    if (await change(b, id, { fanSpeed: next }, fanCommands(next))) b.toast(SPEED_LABEL[next]);
  },
  async swing(b, id) {
    if (await categoryOf(id) === 'infrared_ac') return b.toast(T('Oscilação não existe no controle IR', 'The IR remote has no swing'));
    const on = !state(id).swing;
    if (await change(b, id, { swing: on }, swingCommands(on))) b.toast(on ? T('Oscilação ligada', 'Swing on') : T('Oscilação desligada', 'Swing off'));
  },
  async plugpower(b, id) {
    await sync(id);
    const st = state(id), on = !st.power;
    if (await change(b, id, { power: on, ...(on ? {} : { countdownEndsAt: 0 }) }, [{ code: st.switchCode, value: on }])) {
      b.toast(on ? T('Ligado', 'On') : T('Desligado', 'Off'));
      setTimeout(() => sync(id, 0), 3000);   // o consumo leva alguns segundos para aparecer
    }
  },
  async plugtimer(b, id) {
    await sync(id, 3000);   // o countdown da Tuya INVERTE o relé ao terminar: é preciso o estado real antes de agendar
    const st = state(id);
    if (st.error) return b.toast(T('Não consegui ler a tomada', 'Could not read the plug'));
    if (st.countdownEndsAt > Date.now()) {
      if (await change(b, id, { countdownEndsAt: 0 }, [{ code: 'countdown_1', value: 0 }])) b.toast(T('Timer cancelado', 'Timer cancelled'));
      return;
    }
    const minutes = D.timerMinutes(b.settings);
    if (!st.power) {
      if (!await change(b, id, { power: true }, [{ code: st.switchCode, value: true }])) return;
      await sleep(1000);   // em várias tomadas, mudar o relé zera o countdown: agenda só depois
    }
    if (await change(b, id, { countdownEndsAt: Date.now() + minutes * 60000 }, [{ code: 'countdown_1', value: minutes * 60 }])) b.toast(T(`Desliga em ${minutes} min`, `Off in ${minutes} min`));
  },
  async irpower(b, id) {
    const on = !state(id).power;   // IR não informa estado: alterna o que foi enviado por último
    if (await change(b, id, { power: on }, [{ code: 'switch', value: on }])) b.toast('Power');
  },
  async irvolume(b, id) {
    const options = await irOptions(id).catch(() => []);
    if (!options.includes('mute')) return b.toast(T('Este controle não tem Mudo; gire o knob', 'This remote has no Mute; turn the knob'));
    if (await send(b, id, [{ code: 'option', value: 'mute' }])) b.toast(T('Mudo', 'Mute'));
  },
  async irchannel(b, id) {
    const cmd = D.irKeyToCommand('number', b.settings.irChannelNumber);
    if (!cmd) return b.toast(T('Defina o canal favorito na tela do botão', 'Set a favourite channel in the button settings'));
    if (await send(b, id, [cmd])) b.toast(`${T('Canal', 'Channel')} ${cmd.value}`);
  },
  async irkey(b, id) {
    const key = b.settings.irKey;
    if (key === 'switch') return PRESS.irpower(b, id);
    const cmd = D.irKeyToCommand(key, b.settings.irChannelNumber);
    if (!cmd) return b.toast(T('Escolha a tecla na tela do botão', 'Choose the key in the button settings'));
    if (await send(b, id, [cmd])) b.toast(keyLabel(key, b.settings.irChannelNumber));
  },
};

async function press(b) {
  await ready;
  const run = PRESS[short(b)];
  if (!run) return b.toast(T('Ação não existe neste plugin: apague o botão e adicione de novo', 'This action is not part of this plugin: delete the button and add it again'));
  if (!tuya.configured) return b.toast(T('Configure a Tuya na tela do botão', 'Set up Tuya in the button settings'));
  const id = deviceOf(b);
  if (!id) return b.toast(T('Escolha o aparelho na tela do botão', 'Choose the device in the button settings'));
  if (D.AC_ACTIONS.has(short(b)) && !state(id).known) await sync(id, 0);   // não alterna às cegas
  if (D.AC_ACTIONS.has(short(b)) && !state(id).known) return b.toast(T('Não consegui ler o aparelho', 'Could not read the device'));
  await run(b, id);
}

// ---------- knob: vários passos viram um comando só ----------
const turns = new Map();   // "deviceId|tipo" -> { ticks, timer }
function accumulate(key, ticks, apply) {
  const t = turns.get(key) || { ticks: 0, timer: null };
  t.ticks += ticks;
  clearTimeout(t.timer);
  t.timer = setTimeout(() => { turns.delete(key); if (t.ticks) apply(t.ticks); }, 350);
  turns.set(key, t);
}

async function rotate(b, ticks) {
  await ready;
  const a = short(b), id = deviceOf(b);
  if (!tuya.configured || !id || !ticks) return;
  if (a === 'irvolume' || a === 'irchannel') {
    const code = a === 'irvolume' ? 'volume_control' : 'channel_control';
    return accumulate(`${id}|${code}`, ticks, (n) => send(b, id, [{ code, value: Math.max(-5, Math.min(5, n)) }]));
  }
  if (a !== 'tempdial' && a !== 'fanspeed') return;
  if (!state(id).known) await sync(id, 0);
  if (!state(id).known) return;
  accumulate(`${id}|${a}`, ticks, (n) => {
    const st = state(id);
    if (a === 'fanspeed') {
      const v = D.SPEEDS[Math.max(0, Math.min(D.SPEEDS.length - 1, Math.max(0, D.SPEEDS.indexOf(D.normalSpeed(st.fanSpeed))) + n))];
      if (v !== D.normalSpeed(st.fanSpeed)) change(b, id, { fanSpeed: v }, fanCommands(v));
      return;
    }
    const v = Math.max(st.minTemp, Math.min(st.maxTemp, st.temperature + n));
    if (v !== st.temperature) change(b, id, { temperature: v }, [{ code: 'temp_set', value: v }]);
  });
}

// ---------- tela de configuração ----------
async function loadDevices() {
  const list = await tuya.devices();
  if (list.length) { config.devices = list; save(); }
  return list;
}
const info = (extra = {}) => ({
  type: 'info', configured: tuya.configured, endpoint: tuya.endpoint,
  clientIdHint: config.clientId ? `…${config.clientId.slice(-4)}` : '',   // o segredo nunca volta para a tela
  refreshSeconds: refreshSeconds(), devices: config.devices || [], defaultDeviceId: config.defaultDeviceId || '', ...extra,
});

async function message(b, m) {
  await ready;
  if (m?.type === 'hello') return b.sendToUI(info());
  if (m?.type === 'refreshInterval') { config.refreshSeconds = Number(m.value) || 0; save(); return b.sendToUI(info()); }
  if (m?.type === 'credentials' || m?.type === 'devices') {
    if (m.type === 'credentials') {
      const clientId = String(m.clientId || '').trim(), clientSecret = String(m.clientSecret || '').trim() || (clientId === config.clientId ? config.clientSecret : '');
      if (!clientId || !clientSecret) return b.sendToUI(info({ error: T('Preencha o Access ID e o Access Secret.', 'Fill in the Access ID and Access Secret.') }));
      config = { ...config, clientId, clientSecret, endpoint: safeEndpoint(m.endpoint) };
      tuya.configure(config); states.clear(); categories.clear(); functionsCache.clear(); save();
    }
    try {
      const list = await loadDevices();
      b.sendToUI(info(list.length ? { ok: T(`${list.length} aparelho(s) encontrado(s).`, `${list.length} device(s) found.`) } : { error: T('A Tuya não devolveu aparelhos. Vincule a conta do app ao projeto e confira o data center.', 'Tuya returned no devices. Link the app account to the project and check the data center.') }));
    } catch (e) {
      plugin.log(`${T('lista de aparelhos', 'device list')}: ${scrub(e.message)}`, 'warn');
      b.sendToUI(info({ error: explain(e) }));
    }
    drawAll();
    for (const id of new Set(plugin.list().map(deviceOf).filter(Boolean))) sync(id, 0);
    return;
  }
  if (m?.type === 'functions' && m.deviceId) {
    try { b.sendToUI({ type: 'functions', deviceId: m.deviceId, options: await irOptions(String(m.deviceId)) }); }
    catch (e) { b.sendToUI({ type: 'functions', deviceId: m.deviceId, options: [], error: explain(e) }); }
  }
}

const handlers = {
  onAdd: async (b) => { await ready; migrateButton(b); draw(b); const id = deviceOf(b); if (id) await sync(id); },
  onSettings: async (b) => { await ready; draw(b); const id = deviceOf(b); if (id) await sync(id); },
  onActive: async (b, active) => { await ready; if (!active) return; draw(b); const id = deviceOf(b); if (id && refreshSeconds()) await sync(id, refreshSeconds() * 1000); },
  onPress: press,
  onRotate: (b, ticks) => rotate(b, ticks),
  onMessage: message,
};
for (const name of [...D.AC_ACTIONS, ...D.PLUG_ACTIONS, ...D.IR_ACTIONS]) plugin.action(name, handlers);

// Só lê os aparelhos que têm botão na página em exibição.
setInterval(() => {
  const every = refreshSeconds();
  if (!every || !tuya.configured) return;
  for (const id of new Set(plugin.list().filter((b) => b.active).map(deviceOf).filter(Boolean))) sync(id, every * 1000 - 500);
}, 15_000);

// Contagem do timer das tomadas (sem chamar a API).
setInterval(() => {
  for (const b of plugin.list('plugtimer')) {
    const id = deviceOf(b); if (!id) continue;
    const st = state(id); if (!st.countdownEndsAt) continue;
    if (st.countdownEndsAt <= Date.now()) { st.countdownEndsAt = 0; sync(id, 0); }
    if (b.active) draw(b);
  }
}, 15_000);
