// Tipos de aparelho Tuya suportados e tradução entre o estado interno e os códigos de cada categoria.

export const AC_CATEGORIES = new Set(['kt', 'infrared_ac']);            // ar-condicionado Wi-Fi e ar "virtual" de um controle IR universal
export const PLUG_CATEGORIES = new Set(['cz', 'pc', 'kg', 'tdq']);      // tomadas, réguas e interruptores
export const IR_CATEGORIES = new Set(['infrared_tv', 'infrared_stb']);  // TV e decodificador por IR (sem retorno de estado)

export const AC_ACTIONS = new Set(['power', 'tempup', 'tempdown', 'tempdial', 'preset', 'currenttemp', 'mode', 'fanspeed', 'swing']);
export const PLUG_ACTIONS = new Set(['plugpower', 'plugtimer']);
export const IR_ACTIONS = new Set(['irpower', 'irvolume', 'irchannel', 'irkey']);

export const MODES = ['cold', 'hot', 'wind', 'wet', 'auto'];
export const SPEEDS = ['auto', 'low', 'middle', 'high'];
export const normalMode = (m) => ({ fan: 'wind', dehumidify: 'wet', dry: 'wet', heat: 'hot' }[String(m).toLowerCase()] || String(m || 'cold').toLowerCase());
export const normalSpeed = (s) => ({ mid: 'middle', strong: 'high', mute: 'low' }[String(s).toLowerCase()] || String(s || 'auto').toLowerCase());

// Ar IR: os comandos aceitam nomes; o estado volta como índice numérico.
const IR_MODE_CMD = { cold: 'cold', hot: 'heat', auto: 'auto', wind: 'wind_dry', fan: 'wind_dry', wet: 'dehumidification', dehumidify: 'dehumidification' };
const IR_MODE_STATUS = ['cold', 'hot', 'auto', 'wind', 'wet'];
const IR_FAN_CMD = { auto: 'auto', low: 'low', mute: 'low', middle: 'mid', mid: 'mid', high: 'high', strong: 'high' };
const IR_FAN_STATUS = ['auto', 'low', 'middle', 'high'];

/** Converte os comandos do ar `kt` para o ar IR. Oscilação e display não existem no controle IR: saem. */
export function translateIrAcCommands(commands) {
  const out = new Map();
  for (const { code, value } of commands) {
    if (code === 'switch') out.set('switch', Boolean(value));
    else if (code === 'temp_set') out.set('temp', Math.min(30, Math.max(16, Number(value))));
    else if (code === 'mode') out.set('mode', IR_MODE_CMD[value] || value);
    else if (code === 'fan_speed_enum' || code === 'fan') out.set('fan', IR_FAN_CMD[value] || value);
  }
  return [...out].map(([code, value]) => ({ code, value }));
}

export const newState = () => ({ known: false, category: '', power: false, temperature: 22, minTemp: 16, maxTemp: 32, mode: 'cold', fanSpeed: 'auto', swing: false, switchCode: 'switch_1', watts: null, countdownEndsAt: 0, syncedAt: 0, error: '' });

export function applyStatus(category, statuses, st, now = Date.now()) {
  const list = Array.isArray(statuses) ? statuses : [];
  if (category === 'infrared_ac') {
    st.minTemp = 16; st.maxTemp = 30;
    for (const { code, value } of list) {
      if (code === 'power') st.power = String(value) === '1' || value === true;
      if (code === 'temp') st.temperature = Number(value);
      if (code === 'mode') st.mode = IR_MODE_STATUS[Number(value)] || st.mode;
      if (code === 'wind') st.fanSpeed = IR_FAN_STATUS[Number(value)] || st.fanSpeed;
    }
  } else if (PLUG_CATEGORIES.has(category)) {
    const by = new Map(list.map((s) => [s.code, s.value]));
    st.switchCode = by.has('switch_1') ? 'switch_1' : by.has('switch') ? 'switch' : 'switch_1';
    st.power = Boolean(by.get(st.switchCode));
    st.watts = by.has('cur_power') ? Number(by.get('cur_power')) / 10 : null;   // a especificação usa décimos de watt
    const left = Number(by.get('countdown_1') || 0);
    st.countdownEndsAt = left > 0 ? now + left * 1000 : 0;
  } else {
    for (const { code, value } of list) {
      if (code === 'switch' || code === 'switch_1' || code === 'power') st.power = Boolean(value);
      if (code === 'temp_set' || code === 'target_temperature' || code === 'temperature' || code === 'set_temp') st.temperature = Number(value);
      if (code === 'mode') st.mode = value;
      if (code === 'fan_speed_enum' || code === 'fan' || code === 'windspeed') st.fanSpeed = value;
      if (code === 'gear_vertical') st.swing = value !== 'off';
      if (code === 'switch_horizontal' || code === 'swing') st.swing = Boolean(value);
    }
  }
}

export const formatWatts = (w) => (w === null || w === undefined ? '' : w >= 1000 ? `${(w / 1000).toFixed(1)}kW` : `${Math.round(w)}W`);

/** Valor salvo na tela (irKey) -> comando Tuya, ou null se não dá para enviar. */
export function irKeyToCommand(irKey, channel) {
  const [kind, arg] = String(irKey || '').split(':');
  switch (kind) {
    case 'switch': return { code: 'switch', value: true };
    case 'volume': return { code: 'volume_control', value: Number(arg) || 1 };
    case 'channel': return { code: 'channel_control', value: Number(arg) || 1 };
    case 'direction': return { code: 'direction', value: arg };
    case 'option': return { code: 'option', value: arg };
    case 'number': { const n = parseInt(channel, 10); return n >= 1 && n <= 999 ? { code: 'channel', value: n } : null; }
    default: return null;
  }
}

export function irOptionKeys(functions) {
  try { return JSON.parse(functions.find((f) => f.code === 'option')?.values || '{}').range || []; } catch { return []; }
}

export const timerMinutes = (s) => { const m = parseInt(s?.plugTimerMinutes, 10); return m >= 1 && m <= 1440 ? m : 30; };

// ---------- configuração ----------
/** Campos de um botão que o plugin guarda (o resto, inclusive credenciais de versões antigas, é descartado). */
export const BUTTON_FIELDS = ['deviceId', 'deviceName', 'powerDisplay', 'targetTemp', 'targetMode', 'targetFanSpeed', 'targetSwing', 'targetDisplay', 'plugTimerMinutes', 'irKey', 'irChannelNumber'];
const DROP = ['clientId', 'clientSecret', 'endpoint', 'refreshInterval', 'jmgoHost', 'jmgoTitle', 'jmgoMac', 'jmgoMdnsHostname', 'actionType'];
/** Configuração sem os campos que não pertencem ao botão, ou null se já está limpa. */
export function cleanSettings(s) {
  if (!DROP.some((k) => k in (s || {}))) return null;
  return Object.fromEntries(Object.entries(s).filter(([k]) => !DROP.includes(k)));
}

/**
 * Configuração de um botão salva pela versão antiga do plugin em buttons.json (chave "açãoCompleta___posição___idDoBotão").
 * Só vale a do MESMO botão (mesma ação e mesmo id). NUNCA herda pela posição.
 */
export function legacyButton(buttons, action, id) {
  for (const [ctx, cfg] of Object.entries(buttons || {})) {
    if (ctx.startsWith(`${action}___`) && ctx.endsWith(`___${id}`) && cfg && typeof cfg === 'object') {
      return Object.fromEntries(BUTTON_FIELDS.filter((k) => cfg[k] !== undefined && cfg[k] !== '').map((k) => [k, cfg[k]]));
    }
  }
  return null;
}
