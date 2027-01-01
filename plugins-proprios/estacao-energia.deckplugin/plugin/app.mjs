// Plugin "Estação de Energia" (compatível com EcoFlow, não oficial). SEM dependências.
// Travas: desligar pede segundo toque em até 3 s; sem estado atual ou offline nada é alternado; nenhum comando é repetido sozinho;
// o efeito é conferido relendo o estado; leituras só com botão visível. Segredos nunca vão para setGlobal, log ou tela.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Plugin } from './deck-plugin.mjs';
import { PublicSession, PrivateSession, privateLogin, testApi, HOSTS } from './ecoflow.mjs';
import { FAMILIES, detect, profile, readings, num } from './models.mjs';
import { Vault } from './vault.mjs';
import { face } from './art.mjs';

const plugin = new Plugin();
const EN = plugin.language.startsWith('en');
const T = (pt, en) => (EN ? en : pt);
const DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url))), CFG = path.join(DIR, 'config.json');
const TEST = testApi();
const testMs = (name, normal) => (TEST && Number(process.env[name])) || normal;
const CONFIRM_MS = testMs('DECK_ECOFLOW_CONFIRM_MS', 1500), WINDOW = 3000, PICK_MS = 10000;
const short = (b) => b.action.split('.').pop();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const keyOf = (sn) => crypto.createHash('sha256').update(sn).digest('hex').slice(0, 10);
const mask = (sn) => `${sn.slice(0, 4)}…${sn.slice(-4)}`;

const SWITCH_ACTIONS = { ac: (s) => (s.port === 'ac2' ? 'ac2' : 'ac'), usb: () => 'usb', dc12: () => 'dc12', xboost: () => 'xboost', ligar: () => 'power' };
const NUMBER_ACTIONS = { 'carga-max': 'maxsoc', 'descarga-min': 'minsoc', 'carga-ac': 'chargew' };
const PRESETS = { maxsoc: [50, 60, 70, 80, 85, 90, 95, 100], minsoc: [0, 1, 5, 10, 15, 20, 25, 30], chargew: [200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 1800, 2000, 2400, 2900, 3000, 5000, 7200] };
const presetsFor = (id, spec) => PRESETS[id].filter((v) => v >= spec.min && v <= spec.max);
const TITLE = { bateria: T('Bateria', 'Battery'), entrada: T('Entrada', 'Input'), saida: T('Saída', 'Output'), tempo: T('Tempo', 'Time'), ac: 'AC', usb: 'USB', dc12: '12 V', xboost: 'X-Boost', ligar: T('Ligar', 'Power'), 'carga-max': T('Carga máx', 'Max charge'), 'descarga-min': T('Desc. mín', 'Min level'), 'carga-ac': T('Carga AC', 'AC charge') };

// ---------------- configuração ----------------
const readCfg = () => { try { return JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch { return {}; } };
let cfg = readCfg();
function writeCfg() {
  const tmp = `${CFG}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 1), { mode: 0o600 });
  fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, CFG);
}
const newVault = () => new Vault(DIR, { ref: cfg.vault });
const configured = () => (cfg.mode === 'public' && !!cfg.public?.secretKey) || (cfg.mode === 'private' && !!cfg.private?.session);
const interval = () => testMs('DECK_ECOFLOW_POLL_MS', Math.max(10, Number(cfg.interval) || 15) * 1000);

// ---------------- sessão ----------------
let session = null, opening = null, generation = 0;
const states = new Map();      // sn -> { data, online, at, error, next, fails, loading }
let found = [];                // aparelhos do modo oficial: { sn, name, productName, online }
const busy = new Set();        // sn com comando em andamento

async function relogin() {
  const vault = newVault(), password = await vault.open(cfg.private?.password);   // a senha só é decifrada aqui
  if (!password) throw Object.assign(new Error('login'), { kind: 'login' });
  const next = await privateLogin(cfg.private.email, password, cfg.private.host);
  cfg.private.session = await vault.seal(JSON.stringify(next)); cfg.vault = vault.ref; writeCfg();
  return next;
}
async function getSession() {
  if (session) return session;
  if (!configured()) throw Object.assign(new Error('config'), { kind: 'config' });
  opening ??= (async () => {
    const gen = generation;
    let s;
    if (cfg.mode === 'public') s = new PublicSession(cfg.public);
    else {
      const saved = await newVault().open(cfg.private.session);
      s = new PrivateSession(saved ? JSON.parse(saved) : await relogin(), { relogin });
    }
    if (gen !== generation) { s.close(); throw Object.assign(new Error('config'), { kind: 'config' }); }
    return (session = s);
  })().finally(() => { opening = null; });
  return opening;
}
function closeSession() { generation++; session?.close(); session = null; states.clear(); found = []; busy.clear(); }

// ---------------- aparelhos ----------------
function devices() {
  const list = cfg.mode === 'private' ? cfg.devices ?? [] : found;
  return list.map((d) => {
    const key = keyOf(d.sn), model = cfg.mode === 'private' ? d.model : cfg.models?.[key];
    const family = detect({ model, productName: d.productName, sn: d.sn });
    return { ...d, key, model: model || 'auto', prof: profile(family, cfg.mode) };
  });
}
function deviceOf(b) {
  const all = devices();
  return b.settings.device ? all.find((d) => d.key === b.settings.device) : all.length === 1 ? all[0] : undefined;
}
async function refreshList() {
  if (cfg.mode !== 'public') return;
  const s = await getSession();
  found = (await s.list()).map((d) => ({ sn: d.sn, name: String(d.deviceName || d.productName || mask(d.sn)).slice(0, 40), productName: d.productName, online: Number(d.online) === 1 }));
}
const stateFor = (sn) => { let s = states.get(sn); if (!s) states.set(sn, (s = { data: {}, online: null, at: 0, error: null, next: 0, fails: 0, loading: null })); return s; };

const errorText = (e) => ({
  config: T('Configure o acesso na tela do botão', 'Set up access in the button settings'),
  auth: cfg.mode === 'private' ? T('Acesso recusado: entre de novo', 'Access refused: log in again') : T('Chaves recusadas (ou de outra região)', 'Keys refused (or from another region)'),
  login: T('Login recusado: confira e-mail e senha e entre de novo', 'Login refused: check e-mail and password and log in again'),
  device: T('Aparelho não atendido pela API', 'Device not served by the API'),
  api: T(`A API respondeu erro ${e.code}`, `The API returned error ${e.code}`),
  net: T('Sem conexão com a EcoFlow', 'No connection to EcoFlow'),
  broker: T('Servidor de mensagens inesperado: recusado', 'Unexpected message server: refused'),
  timeout: T('O aparelho não respondeu (offline?)', 'The device did not answer (offline?)'),
}[e?.kind] || (e?.message === 'vault' ? T('Não consegui guardar a chave de criptografia', 'Could not store the encryption key') : T('Falha inesperada', 'Unexpected failure')));

/** Uma leitura por aparelho de cada vez; `fresh` exige uma leitura começada agora. */
async function read(sn, fresh = false) {
  const st = stateFor(sn);
  while (st.loading) { await st.loading.catch(() => {}); if (!fresh) return st; }
  const run = (async () => {
    const gen = generation;
    try {
      const r = await (await getSession()).read(sn, { fresh });
      if (gen !== generation) return;
      Object.assign(st, { data: r.data, online: r.online, at: Date.now(), error: null, fails: 0 });
    } catch (e) {
      st.error = e; st.fails++;
      plugin.log(`leitura ${mask(sn)}: ${e?.kind ?? 'erro'} ${e?.code ?? ''}`, 'warn');
      throw e;
    } finally {
      st.next = Date.now() + Math.min(300000, interval() * 2 ** Math.min(st.fails, 6));
    }
  })();
  st.loading = run;
  try { await run; } finally { st.loading = null; }
  return st;
}

// ---------------- desenho ----------------
const watts = (w) => (w === null || w === undefined ? '-- W' : `${Math.round(w)} W`);
const duration = (min) => (min === null || min <= 0 ? '--' : min >= 5940 ? '>99h' : min >= 60 ? `${Math.floor(min / 60)}h${String(Math.round(min % 60)).padStart(2, '0')}` : `${Math.round(min)} min`);
const stateOf = (sw, data) => (num(data, sw.state) === null ? null : sw.decode(num(data, sw.state)));
const draw = (b, o) => b.set({ image: face({ title: TITLE[short(b)], ...o }) });

function paint(b) {
  const act = short(b);
  if (b.state.armed) return;
  if (!configured()) return draw(b, { big: '?', sub: T('configurar', 'set up'), tone: 'dim' });
  const dev = deviceOf(b);
  if (!dev) return draw(b, { big: '?', sub: T('escolha aparelho', 'pick device'), tone: 'dim' });
  const st = stateFor(dev.sn), name = dev.name;
  if (silent(dev)) return draw(b, { big: 'N/D', sub: T('modo e-mail', 'e-mail mode'), tone: 'dim' });
  const swId = SWITCH_ACTIONS[act]?.(b.settings), numId = NUMBER_ACTIONS[act];
  const sw = swId && dev.prof.switches[swId], spec = numId && dev.prof.numbers[numId];
  const title = sw && ['ac', 'power'].includes(swId) ? sw.label : TITLE[act];
  if ((swId && !sw) || (numId && !spec)) return draw(b, { title, big: 'N/D', sub: T('não disponível', 'not available'), tone: 'dim' });
  if (st.error) return draw(b, { title, big: '!', sub: st.error.kind === 'auth' || st.error.kind === 'login' ? T('acesso', 'access') : T('sem dados', 'no data'), tone: 'warn' });
  if (st.online === false) return draw(b, { title, big: 'OFF', sub: 'offline', tone: 'dim' });
  if (!st.at || Date.now() - st.at > Math.max(60000, interval() * 3)) return draw(b, { title, big: '...', sub: name, tone: 'dim' });
  const r = readings(dev.prof, st.data);
  if (act === 'bateria') return draw(b, { big: r.soc === null ? '--' : `${Math.round(r.soc)}%`, sub: name, tone: r.soc !== null && r.soc <= 20 ? 'warn' : 'on', bar: r.soc });
  if (act === 'entrada') return draw(b, { big: watts(r.in), sub: name, tone: r.in > 0 ? 'on' : 'plain' });
  if (act === 'saida') return draw(b, { big: watts(r.out), sub: name, tone: r.out > 0 ? 'on' : 'plain' });
  if (act === 'tempo') {
    const charging = r.in !== null && r.out !== null ? r.in > r.out : false;
    return draw(b, { big: duration(charging ? r.chg : r.dsg), sub: charging ? T('para carregar', 'to full') : T('restante', 'left'), tone: 'plain' });
  }
  if (sw) {
    const on = stateOf(sw, st.data), w = sw.watts(st.data);
    return draw(b, { title, big: on === null ? '--' : on ? 'ON' : 'OFF', sub: on && w !== null ? watts(w) : name, tone: on ? 'on' : 'plain' });
  }
  const unit = numId === 'chargew' ? ' W' : '%';
  const picked = b.state.pick !== undefined && Date.now() - b.state.pickAt <= PICK_MS ? b.state.pick : null;
  if (picked !== null) return draw(b, { title, big: `${picked}${unit}`, sub: T('aperte p/ aplicar', 'press to apply'), tone: 'warn' });
  const now = num(st.data, spec.state), target = Number.isFinite(b.settings.value) ? `${b.settings.value}${unit}` : '';
  return draw(b, { title, big: now === null ? '--' : `${now}${unit}`, sub: target ? `${T('toque', 'tap')}: ${target}` : name, tone: 'plain' });
}
const silent = (dev) => cfg.mode === 'private' && dev.prof.known && !dev.prof.supported;   // aparelhos protobuf: nem consulta
const paintAll = (sn) => { for (const b of plugin.list()) if (!sn || deviceOf(b)?.sn === sn) paint(b); };

// ---------------- consulta periódica (só com botão visível) ----------------
let idleSince = 0, listNext = 0, listFails = 0;
async function tick() {
  const visible = plugin.list().filter((b) => b.active);
  if (!visible.length || !configured()) {
    idleSince ||= Date.now();
    if (session instanceof PrivateSession && Date.now() - idleSince > 60000) session.disconnect();
    return;
  }
  idleSince = 0;
  if (cfg.mode === 'public' && !found.length && Date.now() >= listNext) {
    listNext = Date.now() + Math.min(300000, interval() * 2 ** Math.min(listFails, 6));
    try { await refreshList(); listFails = 0; paintAll(); }
    catch (e) { listFails++; plugin.log(`lista: ${e?.kind ?? 'erro'} ${e?.code ?? ''}`, 'warn'); for (const b of visible) draw(b, { big: '!', sub: e?.kind === 'auth' ? T('acesso', 'access') : T('sem dados', 'no data'), tone: 'warn' }); }
  }
  const sns = new Set(visible.map((b) => deviceOf(b)).filter((d) => d && !silent(d)).map((d) => d.sn));
  for (const sn of sns) {
    const st = stateFor(sn);
    if (!st.loading && !busy.has(sn) && Date.now() >= st.next) read(sn).catch(() => {}).then(() => paintAll(sn));
  }
  for (const b of visible) if (b.state.pick !== undefined && Date.now() - b.state.pickAt > PICK_MS) { delete b.state.pick; paint(b); }
}
setInterval(() => { tick().catch((e) => plugin.log(`consulta: ${e?.kind ?? e?.name}`, 'error')); }, Math.max(50, Math.min(1000, interval() / 4)));

// ---------------- comandos ----------------
const fail = (b, message) => { b.alert(); b.toast(message); };
function disarm(b) { const a = b.state.armed; if (a) { clearTimeout(a.timer); delete b.state.armed; } return a; }
function arm(b, what, title, big) {
  b.state.armed = { ...what, at: Date.now(), timer: setTimeout(() => { delete b.state.armed; paint(b); }, WINDOW) };
  draw(b, { title, big, sub: T('toque de novo', 'tap again'), tone: 'danger' });
}
const armedFor = (a, what, pressedAt) => !!a && a.sn === what.sn && a.id === what.id && a.value === what.value && pressedAt - a.at <= WINDOW;

/** Relê algumas vezes até o estado confirmar. Nunca reenvia. */
async function confirmed(sn, ok) {
  for (const factor of [1, 2, 3]) {
    await sleep(CONFIRM_MS * factor);
    try { const st = await read(sn, true); if (st.online && ok(st.data)) return true; } catch { /* tenta ler de novo */ }
  }
  return false;
}
/** Envia uma vez e confere o efeito. */
async function apply(b, dev, core, ok, done) {
  let sendError = null;
  try { await (await getSession()).send(dev.sn, core); } catch (e) { sendError = e; }
  if (sendError && !['net', 'timeout'].includes(sendError.kind) && sendError.kind !== undefined) return fail(b, errorText(sendError));
  if (await confirmed(dev.sn, ok)) return b.toast(done);
  fail(b, T('Sem confirmação do aparelho: confira o estado antes de tentar de novo', 'Not confirmed by the device: check the state before trying again'));
}
/** Leitura nova e online, ou nada é feito. */
async function freshState(b, dev) {
  const st = await read(dev.sn, true);
  if (!st.online) { fail(b, T('Aparelho offline: nada enviado', 'Device offline: nothing sent')); return null; }
  return st;
}
async function withDevice(b, fn) {
  const pressedAt = Date.now(), armed = disarm(b);
  if (!configured()) return fail(b, errorText({ kind: 'config' }));
  let dev;
  try {
    if (cfg.mode === 'public' && !found.length) await refreshList();
    dev = deviceOf(b);
    if (!dev) return fail(b, T('Escolha o aparelho na tela do botão', 'Pick the device in the button settings'));
    if (busy.has(dev.sn)) return b.toast(T('Aguarde o comando anterior', 'Wait for the previous command'));
    busy.add(dev.sn);
    try { await fn(dev, armed, pressedAt); } finally { busy.delete(dev.sn); }
    paintAll(dev.sn);
  } catch (e) { fail(b, errorText(e)); if (dev) paintAll(dev.sn); }
}
const why = (dev) => (!dev.prof.known ? T('Modelo desconhecido: só leitura. Escolha o modelo na tela do botão', 'Unknown model: read only. Pick the model in the button settings')
  : !dev.prof.supported ? (cfg.mode === 'private' ? T(`${dev.prof.label}: sem suporte no modo e-mail. Use as chaves oficiais`, `${dev.prof.label}: not supported in e-mail mode. Use the official keys`) : T(`${dev.prof.label}: sem suporte na API oficial. Use o modo e-mail`, `${dev.prof.label}: not supported by the official API. Use e-mail mode`))
    : T(`${dev.prof.label}: função sem comando confirmado neste modo`, `${dev.prof.label}: no confirmed command for this in this mode`));

const pressSwitch = (b, id) => withDevice(b, async (dev, armed, pressedAt) => {
  const sw = dev.prof.switches[id];
  if (!sw) return fail(b, why(dev));
  const st = await freshState(b, dev);
  if (!st) return;
  const on = stateOf(sw, st.data);
  if (on === null) return fail(b, T('Sem leitura do estado: nada enviado', 'State not available: nothing sent'));
  const what = { sn: dev.sn, id }, second = armedFor(armed, what, pressedAt);
  if (second && !on) return b.toast(T('Já está desligado', 'Already off'));
  if (on && sw.confirm && !second) {
    const w = sw.watts(st.data) ?? readings(dev.prof, st.data).out;
    arm(b, what, T('Desligar?', 'Turn off?'), watts(w));
    return b.toast(T(`${sw.label}: ${watts(w)} agora. Toque de novo em 3 s para desligar`, `${sw.label}: ${watts(w)} now. Tap again within 3 s to turn off`));
  }
  const core = sw.cmd(!on, st.data, dev.sn);
  if (!core) return fail(b, T('Leitura incompleta do aparelho: nada enviado', 'Incomplete reading from the device: nothing sent'));
  plugin.log(`comando ${id}=${!on ? 'on' : 'off'} ${mask(dev.sn)}`);
  await apply(b, dev, core, (d) => stateOf(sw, d) === !on, `${sw.label}: ${!on ? T('ligado', 'on') : T('desligado', 'off')}`);
});

const pressNumber = (b, id) => {
  const picked = b.state.pick !== undefined && Date.now() - b.state.pickAt <= PICK_MS ? b.state.pick : null;
  delete b.state.pick;
  return withDevice(b, async (dev, armed, pressedAt) => {
    const spec = dev.prof.numbers[id];
    if (!spec) return fail(b, why(dev));
    // no segundo toque vale o valor que foi mostrado na confirmação
    const v = armed?.id === id && pressedAt - armed.at <= WINDOW ? armed.value : picked ?? b.settings.value;
    if (!Number.isInteger(v) || v < spec.min || v > spec.max) return fail(b, T(`Escolha um valor entre ${spec.min} e ${spec.max} na tela do botão`, `Pick a value between ${spec.min} and ${spec.max} in the button settings`));
    const st = await freshState(b, dev);
    if (!st) return;
    const now = num(st.data, spec.state);
    if (now === null) return fail(b, T('Sem leitura do valor atual: nada enviado', 'Current value not available: nothing sent'));
    const unit = id === 'chargew' ? ' W' : '%';
    if (now === v) return b.toast(T(`Já está em ${v}${unit}`, `Already at ${v}${unit}`));
    // um limite de descarga acima da carga atual corta as saídas
    const soc = readings(dev.prof, st.data).soc, what = { sn: dev.sn, id, value: v };
    if (id === 'minsoc' && v > now && (soc === null || v >= soc) && !armedFor(armed, what, pressedAt)) {
      arm(b, what, T('Cortar saídas?', 'Cut outputs?'), `${v}%`);
      return b.toast(T('Esse limite pode desligar as saídas. Toque de novo em 3 s', 'This limit may turn the outputs off. Tap again within 3 s'));
    }
    const core = spec.cmd(v, st.data, dev.sn);
    if (!core) return fail(b, T('Leitura incompleta do aparelho: nada enviado', 'Incomplete reading from the device: nothing sent'));
    plugin.log(`comando ${id}=${v} ${mask(dev.sn)}`);
    await apply(b, dev, core, (d) => num(d, spec.state) === v, `${TITLE[short(b)]}: ${v}${unit}`);
  });
};

function rotate(b, ticks) {
  const id = NUMBER_ACTIONS[short(b)], dev = id && deviceOf(b), spec = dev?.prof.numbers[id];
  if (!spec) return;
  disarm(b);
  const list = presetsFor(id, spec);
  const from = (Date.now() - b.state.pickAt <= PICK_MS ? b.state.pick : undefined) ?? b.settings.value ?? num(stateFor(dev.sn).data, spec.state) ?? list[0];
  b.state.pick = ticks > 0 ? list.find((v) => v > from) ?? list.at(-1) : [...list].reverse().find((v) => v < from) ?? list[0];
  b.state.pickAt = Date.now();
  paint(b);
}

// ---------------- tela de configuração ----------------
const ACCEPT = T('Marque que leu os avisos', 'Tick that you have read the warnings');
function status(b, extra = {}) {
  const mode = cfg.mode || '';
  b.sendToUI({
    type: 'status', mode, connected: configured(), interval: Math.max(10, Number(cfg.interval) || 15), vault: mode === 'private' ? cfg.vault?.store ?? '' : '',
    hosts: HOSTS, families: Object.entries(FAMILIES).filter(([, f]) => f[mode === 'private' ? 'priv' : 'pub']).map(([id, f]) => [id, f.label]),
    devices: devices().map((d) => ({
      key: d.key, name: d.name, sn: mask(d.sn), model: d.model, label: d.prof.label, known: d.prof.known, supported: d.prof.supported,
      note: d.prof.supported && (Object.keys(d.prof.switches).length || Object.keys(d.prof.numbers).length) ? '' : d.prof.known && d.prof.supported ? T('Só leitura neste modelo', 'Read only for this model') : why(d),
      switches: Object.entries(d.prof.switches).map(([id, s]) => [id, s.label]),
      numbers: Object.fromEntries(Object.entries(d.prof.numbers).map(([id, s]) => [id, presetsFor(id, s)])),
    })),
    ...extra,
  });
}
async function connect(b, m) {
  if (m.mode === 'private' && m.accept !== true) return status(b, { error: ACCEPT });
  const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : ''), seconds = cfg.interval;
  try {
    let next;
    if (m.mode === 'private') {
      const email = str(m.email).trim(), password = str(m.password), host = HOSTS.includes(m.host) ? m.host : 'api.ecoflow.com';
      if (!email || !password) return status(b, { error: T('Preencha e-mail e senha', 'Fill in e-mail and password') });
      const logged = await privateLogin(email, password, host);
      const keep = cfg.mode === 'private' && cfg.private?.email === email ? cfg.devices : [];
      closeSession(); await newVault().wipe(); cfg = {};
      const vault = newVault();
      next = { mode: 'private', devices: keep, private: { email, host, password: await vault.seal(password), session: await vault.seal(JSON.stringify(logged)) }, vault: vault.ref };
    } else {
      const accessKey = str(m.accessKey).trim(), secretKey = str(m.secretKey).trim();
      if (!accessKey || !secretKey) return status(b, { error: T('Preencha as duas chaves', 'Fill in both keys') });
      const s = new PublicSession({ accessKey, secretKey });
      const host = await s.connect();
      closeSession(); await newVault().wipe();
      next = { mode: 'public', public: { accessKey, secretKey, host }, models: cfg.models };
      cfg = {};
    }
    cfg = { interval: seconds, ...next }; writeCfg();
    await refreshList();
    paintAll();
    status(b, { message: T('Conectado', 'Connected') });
  } catch (e) { plugin.log(`conectar: ${e?.kind ?? 'erro'} ${e?.code ?? ''}`, 'warn'); status(b, { error: errorText(e) }); }
}
async function onMessage(b, m) {
  try {
    if (m?.type === 'connect') return await connect(b, m);
    if (m?.type === 'logout') {
      closeSession(); await newVault().wipe(); cfg = {}; fs.rmSync(CFG, { force: true });
      paintAll();
      return status(b, { message: T('Desconectado: dados e chave apagados', 'Disconnected: data and key deleted') });
    }
    if (!configured()) return status(b);
    const known = (v) => v === 'auto' || Object.hasOwn(FAMILIES, v);
    if (m?.type === 'add_device' && cfg.mode === 'private') {
      const sn = String(m.sn ?? '').trim().toUpperCase();
      if (!/^[A-Z0-9]{8,24}$/.test(sn)) return status(b, { error: T('Número de série inválido', 'Invalid serial number') });
      cfg.devices = [...(cfg.devices ?? []).filter((d) => d.sn !== sn), { sn, name: String(m.name || '').trim().slice(0, 40) || mask(sn), model: known(m.model) ? m.model : 'auto' }];
      writeCfg();
    } else if (m?.type === 'remove_device' && cfg.mode === 'private') {
      cfg.devices = (cfg.devices ?? []).filter((d) => keyOf(d.sn) !== m.device); writeCfg();
    } else if (m?.type === 'set_model' && known(m.model)) {
      if (cfg.mode === 'private') cfg.devices = (cfg.devices ?? []).map((d) => (keyOf(d.sn) === m.device ? { ...d, model: m.model } : d));
      else cfg.models = { ...cfg.models, [String(m.device)]: m.model };
      writeCfg();
    } else if (m?.type === 'interval') { cfg.interval = Math.max(10, Math.min(3600, Math.round(Number(m.seconds)) || 15)); writeCfg(); }
    if (cfg.mode === 'public') await refreshList();
    paintAll();
    status(b);
  } catch (e) { plugin.log(`tela: ${e?.kind ?? 'erro'} ${e?.code ?? ''}`, 'warn'); status(b, { error: errorText(e) }); }
}

// ---------------- ações ----------------
const common = {
  onAdd: (b) => { paint(b); const st = deviceOf(b) && stateFor(deviceOf(b).sn); if (st && !st.at) st.next = 0; },
  onRemove: (b) => disarm(b),
  onActive: (b, active) => { if (active) paint(b); else { disarm(b); delete b.state.pick; } },
  onSettings: (b) => { disarm(b); delete b.state.pick; paint(b); },
  onMessage,
};
for (const name of ['bateria', 'entrada', 'saida', 'tempo']) {
  plugin.action(name, { ...common, onPress: (b) => withDevice(b, async (dev) => { if (silent(dev)) return fail(b, why(dev)); await read(dev.sn, true); const r = readings(dev.prof, stateFor(dev.sn).data); b.toast(stateFor(dev.sn).online ? `${dev.name}: ${r.soc === null ? '--' : Math.round(r.soc)}%, ${T('entrada', 'in')} ${watts(r.in)}, ${T('saída', 'out')} ${watts(r.out)}` : T('Aparelho offline', 'Device offline')); }) });
}
for (const [name, id] of Object.entries(SWITCH_ACTIONS)) plugin.action(name, { ...common, onPress: (b) => pressSwitch(b, id(b.settings)) });
for (const [name, id] of Object.entries(NUMBER_ACTIONS)) plugin.action(name, { ...common, onPress: (b) => pressNumber(b, id), onRotate: rotate });
