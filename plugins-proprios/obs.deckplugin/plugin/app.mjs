// Plugin "OBS Studio": cenas, gravação, transmissão, áudio, câmera virtual e replay pelo WebSocket que vem no OBS (Ferramentas > Configurações do
// servidor WebSocket). Projeto não oficial. SDK do projeto (deck-plugin.mjs, protocolo v2). Sem dependências.
import { Plugin } from './deck-plugin.mjs';
import { Obs } from './obs.mjs';
import { icon, COLORS } from './icons.mjs';

const plugin = new Plugin();
const EN = plugin.language.startsWith('en');
const T = (pt, en) => (EN ? en : pt);
const short = (b) => b.action.split('.').pop();
const viewers = new Set();   // botões com a tela de configuração aberta
const st = { scenes: [], scene: '', inputs: [], muted: new Map(), record: false, paused: false, stream: false, cam: false, replay: false };

let config = { host: '127.0.0.1', port: 4455, password: '' };   // configuração global: arquivo do app que só o dono lê, fora do backup
const obs = new Obs({
  state: (s) => { if (s !== 'on') Object.assign(st, { record: false, paused: false, stream: false, cam: false, replay: false, scene: '', muted: new Map() }); redraw(); },
  ready: () => void refresh(),
  event: (type, d) => {
    if (type === 'CurrentProgramSceneChanged') st.scene = d.sceneName;
    else if (type === 'RecordStateChanged') { st.record = d.outputActive || /PAUSED|RESUMED/.test(d.outputState || ''); st.paused = /PAUSED/.test(d.outputState || ''); }
    else if (type === 'StreamStateChanged') st.stream = d.outputActive;
    else if (type === 'VirtualcamStateChanged') st.cam = d.outputActive;
    else if (type === 'ReplayBufferStateChanged') st.replay = d.outputActive;
    else if (type === 'InputMuteStateChanged') st.muted.set(d.inputName, d.inputMuted);
    else if (/^(SceneListChanged|SceneNameChanged|InputCreated|InputRemoved|InputNameChanged|CurrentSceneCollectionChanged)$/.test(type)) return void refresh();
    else return;
    redraw();
  },
});

/** Pede um estado ao OBS; o que ele não tiver (ex.: replay desligado) fica como está. */
const ask = async (type, data) => { try { return await obs.request(type, data); } catch { return null; } };
async function refresh() {
  const [scenes, rec, str, cam, rep, inputs] = await Promise.all([ask('GetSceneList'), ask('GetRecordStatus'), ask('GetStreamStatus'), ask('GetVirtualCamStatus'), ask('GetReplayBufferStatus'), ask('GetInputList')]);
  if (scenes) { st.scenes = (scenes.scenes || []).map((s) => s.sceneName).reverse(); st.scene = scenes.currentProgramSceneName || ''; }   // o OBS devolve de baixo para cima
  if (rec) { st.record = rec.outputActive; st.paused = rec.outputPaused; }
  if (str) st.stream = str.outputActive;
  if (cam) st.cam = cam.outputActive;
  if (rep) st.replay = rep.outputActive;
  if (inputs) st.inputs = (inputs.inputs || []).map((i) => i.inputName);
  await Promise.all(plugin.list('mute').map((b) => readMute(b.settings.input)));
  redraw();
}
async function readMute(name) { if (!name) return; const r = await ask('GetInputMute', { inputName: name }); if (r) st.muted.set(name, r.inputMuted); }

/** [desenho, cor, nome no ícone, texto para "mostrar texto", destacado] */
function face(b) {
  const a = short(b), on = obs.state === 'on';
  const glyph = { scene: 'scene', record: 'record', pause: 'pause', stream: 'stream', mute: 'mic', virtualcam: 'camera', replay: 'replay' }[a];
  if (!on) return [glyph, obs.state === 'auth' ? COLORS.warn : COLORS.off, obs.state === 'auth' ? T('SENHA', 'PASSWORD') : 'OBS OFF', obs.state === 'auth' ? T('Senha do\nOBS', 'OBS\npassword') : T('OBS\ndesconectado', 'OBS\ndisconnected'), false];
  if (a === 'scene') { const name = b.settings.scene || ''; return ['scene', !name ? COLORS.warn : name === st.scene ? COLORS.on : COLORS.fg, name || T('CENA?', 'SCENE?'), name || T('Escolha a cena', 'Pick a scene'), !!name && name === st.scene]; }
  if (a === 'record') return ['record', st.record ? (st.paused ? COLORS.warn : COLORS.live) : COLORS.fg, st.record ? (st.paused ? T('PAUSA', 'PAUSED') : 'REC') : T('GRAVAR', 'RECORD'), st.record ? (st.paused ? T('Pausado', 'Paused') : T('Gravando', 'Recording')) : T('Gravar', 'Record'), st.record];
  if (a === 'pause') return ['pause', st.paused ? COLORS.warn : st.record ? COLORS.fg : COLORS.off, st.paused ? T('PAUSADO', 'PAUSED') : T('PAUSAR', 'PAUSE'), st.paused ? T('Retomar', 'Resume') : T('Pausar', 'Pause'), st.paused];
  if (a === 'stream') return ['stream', st.stream ? COLORS.live : COLORS.fg, st.stream ? T('AO VIVO', 'LIVE') : T('TRANSMITIR', 'STREAM'), st.stream ? T('Ao vivo', 'Live') : T('Transmitir', 'Stream'), st.stream];
  if (a === 'virtualcam') return ['camera', st.cam ? COLORS.on : COLORS.fg, st.cam ? T('CÂM. ON', 'CAM ON') : T('CÂMERA', 'CAMERA'), T('Câmera virtual', 'Virtual camera'), st.cam];
  if (a === 'replay') return ['replay', st.replay ? COLORS.fg : COLORS.off, 'REPLAY', T('Salvar replay', 'Save replay'), false];
  const name = b.settings.input || '';
  if (!name) return ['mic', COLORS.warn, T('ÁUDIO?', 'AUDIO?'), T('Escolha a fonte', 'Pick a source'), false];
  const muted = st.muted.get(name);
  return muted ? ['micoff', COLORS.live, name, `${name}\n${T('mudo', 'muted')}`, true] : ['mic', muted === false ? COLORS.on : COLORS.off, name, name, false];
}
function draw(b) {
  const [glyph, color, label, text, active] = face(b);
  b.set({ image: icon(glyph, color, label, active), text: b.settings.title ? `${b.settings.title}\n${text}` : text });
}
function redraw() { plugin.list().forEach(draw); viewers.forEach(send); }
function send(b) { b.sendToUI({ type: 'state', state: { obs: obs.state, host: config.host, port: config.port, hasPassword: !!config.password, scenes: st.scenes, inputs: st.inputs } }); }   // a senha não volta para a tela

const ready = plugin.ready.then(() => plugin.getGlobal()).then((g) => { config = { ...config, ...g }; obs.configure(config); });

const REQUEST = { record: 'ToggleRecord', pause: 'ToggleRecordPause', stream: 'ToggleStream', virtualcam: 'ToggleVirtualCam', replay: 'SaveReplayBuffer' };
async function press(b) {
  await ready;
  const a = short(b);
  if (obs.state !== 'on') { b.alert(); return b.toast(obs.state === 'auth' ? T('OBS: confira a senha', 'OBS: check the password') : T('OBS não conectado', 'OBS not connected')); }
  if (a === 'scene' && !b.settings.scene) return b.toast(T('Escolha a cena na tela do botão', 'Pick the scene in the button settings'));
  if (a === 'mute' && !b.settings.input) return b.toast(T('Escolha a fonte na tela do botão', 'Pick the source in the button settings'));
  try {
    if (a === 'scene') await obs.request('SetCurrentProgramScene', { sceneName: b.settings.scene });
    else if (a === 'mute') { const r = await obs.request('ToggleInputMute', { inputName: b.settings.input }); st.muted.set(b.settings.input, r.inputMuted); redraw(); }
    else await obs.request(REQUEST[a]);
    if (a === 'replay') b.toast(T('Replay salvo', 'Replay saved'));
  } catch (e) { b.alert(); b.toast(a === 'replay' ? T('Ligue o buffer de replay no OBS', 'Start the replay buffer in OBS') : `OBS: ${e.message}`); }
}

async function message(b, m) {
  await ready;
  viewers.add(b);
  if (m?.type === 'connect') {
    const host = String(m.host ?? '').trim() || '127.0.0.1', port = Number(m.port);
    config = { host, port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 4455, password: m.forget ? '' : typeof m.password === 'string' && m.password ? m.password : config.password };
    plugin.setGlobal(config); obs.configure(config);
  }
  send(b);
}

const handlers = { onAdd: (b) => { draw(b); if (short(b) === 'mute') void readMute(b.settings.input).then(() => draw(b)); }, onPress: press, onMessage: message, onRemove: (b) => viewers.delete(b),
  onSettings: (b) => { draw(b); if (short(b) === 'mute') void readMute(b.settings.input).then(() => draw(b)); }, onActive: (b, on) => { if (on) draw(b); } };
for (const a of ['scene', 'record', 'pause', 'stream', 'mute', 'virtualcam', 'replay']) plugin.action(a, handlers);
