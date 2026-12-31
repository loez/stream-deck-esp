// Plugin "Casa Inteligente (Tuya / Smart Life)": ar-condicionado, tomadas e TV/decodificador por IR pela Tuya Cloud do PRÓPRIO usuário
// e, se ele ligar, pela rede local (ar Wi-Fi e tomadas; IR continua só pela nuvem).
// Projeto não oficial: não é feito, revisado nem endossado pela Tuya. SDK do projeto (deck-plugin.mjs, protocolo v2). Sem dependências.
// Segredos: ficam na configuração global do plugin (arquivo do app, só o dono lê, fora do backup), nunca no botão nem no log.
import fs from 'node:fs';
import { Plugin } from './deck-plugin.mjs';
import { TuyaClient, TuyaError, safeEndpoint, scrub } from './tuya.mjs';
import * as D from './devices.mjs';
import { Backend } from './backend.mjs';
import { allowedHost } from './local-device.mjs';
import { VERSIONS } from './local-protocol.mjs';

const plugin = new Plugin();
const EN = plugin.language.startsWith('en');
const T = (pt, en) => (EN ? en : pt);
const short = (b) => b.action.split('.').pop();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tuya = new TuyaClient();
let config = {};                 // configuração global: { clientId, clientSecret, endpoint, refreshSeconds, devices, defaultDeviceId,
                                 //   connection ('cloud'|'auto'), localKeys (segredo), localSpecs, localHosts }
const states = new Map();        // deviceId -> estado
const syncing = new Map();       // deviceId -> consulta em andamento
const functionsCache = new Map();
const categories = new Map();

const state = (id) => { if (!states.has(id)) states.set(id, D.newState()); return states.get(id); };
// Intervalo de leitura em segundo plano. O plano de avaliação tem cota mensal de chamadas: o padrão é 10 minutos.
const refreshSeconds = () => { const n = Number(config.refreshSeconds ?? 600); return n === 0 ? 0 : Math.max(60, n || 600); };
const save = () => plugin.setGlobal(config);
const backend = new Backend({
  tuya,
  config: () => config,
  save,
  targets: () => [...new Set(plugin.list().map(deviceOf).filter(Boolean))],
  onFound: (id) => sync(id, 0),
  // só chega a telas abertas; `quiet` não mexe na linha de avisos
  onState: () => { for (const b of plugin.list()) b.sendToUI(info({ quiet: true })); },
  onUpdate(id, list, changed) {
    const st = state(id), countdown = st.countdownEndsAt;
    if (!st.category) return;
    D.applyStatus(st.category, list, st);
    Object.assign(st, backend.limits(id));
    if (!changed.includes('countdown_1')) st.countdownEndsAt = countdown;   // o valor guardado já envelheceu
    st.known = true; st.error = '';
    drawDevice(id);
  },
  log: (message, level) => plugin.log(message, level),
});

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
  backend.apply();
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

function keyLabel(irKey, channel) {
  const fixed = { switch: 'POWER', 'volume:1': 'VOL +', 'volume:-1': 'VOL -', 'channel:1': T('CANAL +', 'CH +'), 'channel:-1': T('CANAL -', 'CH -'), 'direction:up': T('CIMA', 'UP'), 'direction:down': T('BAIXO', 'DOWN'), 'direction:left': T('ESQ', 'LEFT'), 'direction:right': T('DIR', 'RIGHT') };
  if (!irKey) return T('TECLA', 'KEY');
  if (irKey === 'number') return `${T('CANAL', 'CH')} ${channel || '?'}`;
  return fixed[irKey] || String(irKey).replace(/^option:/, '').toUpperCase();
}

/** O que o botão mostra: [imagem em resources/keys, valor, linha de texto opcional]. */
function face(b) {
  const a = short(b), id = deviceOf(b), s = b.settings;
  // sem configurar, sem aparelho ou com erro: o ícone da própria ação
  if (!tuya.configured) return [null, 'TUYA', T('Configurar\nTuya', 'Set up\nTuya')];
  if (!id) return [null, T('ESCOLHA', 'PICK'), T('Selecionar\naparelho', 'Select\ndevice')];
  const st = state(id);
  if (st.error) return [null, st.error, `${T('Erro', 'Error')}\n${st.error}`];
  if (D.IR_ACTIONS.has(a)) {
    if (a === 'irpower') return [a, 'TV'];
    if (a === 'irvolume') return [a, 'VOL'];
    if (a === 'irchannel') return [a, s.irChannelNumber ? String(s.irChannelNumber) : T('CANAL', 'CH')];
    return [a, keyLabel(s.irKey, s.irChannelNumber)];
  }
  const temp = st.known ? `${st.temperature}°` : '--';
  const onOff = st.power ? 'on' : 'off';
  const acText = !st.known ? '--' : st.power ? temp : 'OFF';
  switch (a) {
    case 'power': return [`power-${onOff}`, acText];
    case 'tempup': case 'tempdown': return [a, temp];
    case 'tempdial': return [a, acText];
    case 'preset': return [a, `${Number(s.targetTemp) || 22}°`];
    case 'currenttemp': {
      if (!st.known) return ['currenttemp-off', '--'];
      // a temperatura já vem desenhada na imagem (16 a 30 °C): o texto leva só o nome do aparelho
      const t = Math.round(st.temperature);
      if (!st.power) return ['temp-off', ''];
      return t >= 16 && t <= 30 ? [`temp-${t}`, ''] : ['currenttemp-on', temp];
    }
    case 'mode': { const m = D.normalMode(st.mode); return [`mode-${D.MODES.includes(m) ? m : 'auto'}`, st.known ? (MODE_LABEL[m] || m.toUpperCase()) : '--']; }
    case 'fanspeed': { const v = D.normalSpeed(st.fanSpeed); return [`fan-${['low', 'mid', 'high'].includes(v) ? v : 'auto'}`, st.known ? (SPEED_LABEL[v] || v.toUpperCase()) : '--']; }
    case 'swing': return [`swing-${st.swing ? 'on' : 'off'}`, st.known ? (st.swing ? 'ON' : 'OFF') : '--'];
    case 'plugpower': return [`plugpower-${onOff}`, !st.known ? '--' : st.power ? (D.formatWatts(st.watts) || 'ON') : 'OFF'];
    case 'plugtimer': {
      const left = st.countdownEndsAt - Date.now();
      return [`plugtimer-${left > 0 ? 'on' : 'off'}`, left > 0 ? `${Math.ceil(left / 60000)}min` : `${D.timerMinutes(s)}m`];
    }
    default: return [null, ''];
  }
}

function draw(b) {
  const [file, value, text] = face(b);
  const name = b.settings.deviceName ? `${b.settings.deviceName}\n` : '';
  // sem imagem própria, a chave fica de fora para o ícone do plugin.json valer
  b.set({ ...(file ? { imageFile: `resources/keys/${file}.png` } : { imageFile: null }), text: text ?? `${name}${value}`.trim() });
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
      D.applyStatus(category, await backend.status(id, category), st);
      Object.assign(st, backend.limits(id));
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
    const category = await categoryOf(id);
    if (category === 'infrared_ac') commands = D.translateIrAcCommands(commands);
    if (!commands.length) return false;
    await backend.command(id, category, commands);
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
    await sync(id, state(id).error ? 0 : 10_000);
    const st = state(id), on = !st.power;
    if (st.error || !st.known) return b.toast(T('Não consegui ler a tomada', 'Could not read the plug'));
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
  // Não alterna às cegas: sem estado, ou se a última leitura falhou, lê de novo e desiste se não der.
  if (D.AC_ACTIONS.has(short(b)) && (!state(id).known || state(id).error)) await sync(id, 0);
  if (D.AC_ACTIONS.has(short(b)) && (!state(id).known || state(id).error)) return b.toast(T('Não consegui ler o aparelho', 'Could not read the device'));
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
  if (!state(id).known || state(id).error) await sync(id, 0);
  if (!state(id).known || state(id).error) return;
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
  const { devices: list, keys } = await tuya.devicesWithKeys();
  if (list.length) {
    config.devices = list;
    // as chaves locais só são guardadas com o controle local ligado
    if (config.connection === 'auto') config.localKeys = { ...config.localKeys, ...keys };
    save();
  }
  return list;
}

const localReason = (r) => ({
  ir: T('infravermelho é sempre pela nuvem', 'infrared always goes through the cloud'),
  category: T('tipo sem controle local', 'device type without local control'),
  key: T('sem chave local', 'no local key'),
  ip: T('não encontrado na rede', 'not found on the network'),
  spec: T('sem mapa de comandos', 'no command map'),
  auth: T('chave recusada', 'key rejected'),
  failed: T('não respondeu há pouco', 'did not answer recently'),
  pending: T('aguardando a primeira conexão', 'waiting for the first connection'),
}[r] || '');

/** Estado do controle local para a tela. Nunca leva chave: só se existe. */
function localInfo() {
  const enabled = config.connection === 'auto';
  const devices = {};
  for (const d of enabled ? config.devices || [] : []) {
    const reason = backend.reason(d.id, d.category) || (backend.connected(d.id) ? '' : 'pending');
    devices[d.id] = { via: reason ? 'cloud' : 'local', reason: localReason(reason), hasKey: Boolean(config.localKeys?.[d.id]), ip: config.localHosts?.[d.id]?.ip || '', version: config.localHosts?.[d.id]?.version || '' };
  }
  return { connection: enabled ? 'auto' : 'cloud', devices, busy: enabled && backend.busyPorts.has(7000) };
}

const info = (extra = {}) => ({
  type: 'info', configured: tuya.configured, endpoint: tuya.endpoint,
  clientIdHint: config.clientId ? `…${config.clientId.slice(-4)}` : '',   // o segredo nunca volta para a tela
  refreshSeconds: refreshSeconds(), devices: config.devices || [], defaultDeviceId: config.defaultDeviceId || '', local: localInfo(), ...extra,
});

async function refreshList(b) {
  try {
    const list = await loadDevices();
    b.sendToUI(info(list.length ? { ok: T(`${list.length} aparelho(s) encontrado(s).`, `${list.length} device(s) found.`) } : { error: T('A Tuya não devolveu aparelhos. Vincule a conta do app ao projeto e confira o data center.', 'Tuya returned no devices. Link the app account to the project and check the data center.') }));
  } catch (e) {
    plugin.log(`${T('lista de aparelhos', 'device list')}: ${scrub(e.message)}`, 'warn');
    b.sendToUI(info({ error: explain(e) }));
  }
  drawAll();
  for (const id of new Set(plugin.list().map(deviceOf).filter(Boolean))) sync(id, 0);
}

/** IP, versão e chave digitados para um aparelho. A chave nunca volta para a tela. */
function saveLocalDevice(b, m) {
  const id = String(m.deviceId || '');
  if (config.connection !== 'auto' || (!config.devices?.some((d) => d.id === id) && !plugin.list().some((x) => deviceOf(x) === id))) return;
  const ip = String(m.ip || '').trim(), version = String(m.version || ''), key = String(m.key || '').trim();
  if (ip && !allowedHost(ip)) return b.sendToUI(info({ error: T('Use um endereço IP da sua rede local (ex.: 192.168.0.20).', 'Use an IP address on your local network (e.g. 192.168.0.20).') }));
  if (key && Buffer.byteLength(key) !== 16) return b.sendToUI(info({ error: T('A chave local tem 16 caracteres.', 'The local key has 16 characters.') }));
  const entry = { ...(ip ? { ip } : {}), ...(VERSIONS.includes(version) ? { version } : {}) };
  config.localHosts = { ...config.localHosts };
  if (Object.keys(entry).length) config.localHosts[id] = entry; else delete config.localHosts[id];
  if (key) config.localKeys = { ...config.localKeys, [id]: key };
  if (m.clearKey && config.localKeys) delete config.localKeys[id];
  save();
  backend.forget(id);
  b.sendToUI(info({ ok: T('Ajuste local salvo.', 'Local settings saved.') }));
  sync(id, 0);
}

async function message(b, m) {
  await ready;
  if (m?.type === 'hello') return b.sendToUI(info());
  if (m?.type === 'refreshInterval') { config.refreshSeconds = Number(m.value) || 0; save(); return b.sendToUI(info()); }
  if (m?.type === 'connection') {
    config.connection = m.value === 'auto' ? 'auto' : 'cloud';
    if (config.connection === 'cloud') delete config.localKeys;
    delete config.localSpecs;   // lê o mapa de novo ao trocar de modo
    save();
    backend.reset();
    if (config.connection === 'auto' && tuya.configured) return refreshList(b);
    return b.sendToUI(info());
  }
  if (m?.type === 'rediscover') {
    delete config.localSpecs; save();
    backend.reset();
    return refreshList(b);
  }
  if (m?.type === 'localDevice') return saveLocalDevice(b, m);
  if (m?.type === 'credentials' || m?.type === 'devices') {
    if (m.type === 'credentials') {
      const clientId = String(m.clientId || '').trim(), clientSecret = String(m.clientSecret || '').trim() || (clientId === config.clientId ? config.clientSecret : '');
      if (!clientId || !clientSecret) return b.sendToUI(info({ error: T('Preencha o Access ID e o Access Secret.', 'Fill in the Access ID and Access Secret.') }));
      config = { ...config, clientId, clientSecret, endpoint: safeEndpoint(m.endpoint) };
      delete config.localKeys; delete config.localSpecs;   // outra conta, outras chaves
      tuya.configure(config); states.clear(); categories.clear(); functionsCache.clear(); save();
      backend.reset();
    }
    return refreshList(b);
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
