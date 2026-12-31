// Plugin "Painel do Claude Code": uma tecla por sessão mostrando o estado ao vivo, a partir dos hooks do Claude Code. SÓ MOSTRA: nenhum botão
// aprova, nega ou envia nada ao Claude Code. Projeto não oficial. SDK do projeto (deck-plugin.mjs, protocolo v2). Sem dependências.
import { Plugin } from './deck-plugin.mjs';
import { prepare, readSessions, forget, forgetAll } from './store.mjs';
import { status, install, uninstall, hookBlocks, settingsFile } from './install.mjs';
import { face, glyph, summary } from './icons.mjs';

const plugin = new Plugin();
const EN = plugin.language.startsWith('en');
const T = (pt, en) => (EN ? en : pt);
const short = (b) => b.action.split('.').pop();
const HOLD_MS = 800, BLINK_MS = 700, TICK_MS = 350;

let options = { names: true, blink: true, hours: 12 };
let sessions = [], selected = '';
const seen = new Map();   // id -> "since" do fim que o usuário já viu (vira "ociosa" no painel)
let ready = false, timer = null, problem = '';

try { prepare(); } catch (e) { problem = String(e.message || e); plugin.log(`não foi possível preparar a pasta do painel: ${problem}`, 'error'); }

const stateOf = (s) => ((s.state === 'done' || s.state === 'error') && seen.get(s.id) === s.since ? 'idle' : s.state);
function label(s) {
  const st = stateOf(s);
  if (st === 'waiting') return s.reason === 'permission' ? T('PERMISSÃO', 'PERMISSION') : s.reason === 'plan' ? T('VER PLANO', 'SEE PLAN') : T('PERGUNTA', 'QUESTION');
  return { working: T('TRABALHANDO', 'WORKING'), done: T('TERMINOU', 'DONE'), idle: T('OCIOSA', 'IDLE'), error: T('ERRO', 'ERROR') }[st];
}
function age(since) {
  const m = Math.floor((Date.now() - since) / 60_000);
  return m < 1 ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`;
}
/** Nome na tecla: a pasta do projeto (com número se repetir) ou "Sessão N" quando o usuário esconde os nomes. */
function nameOf(s) {
  const n = sessions.indexOf(s) + 1;
  if (!options.names || !s.project) return `${T('Sessão', 'Session')} ${n}`;
  const same = sessions.filter((x) => x.project === s.project);
  return same.length > 1 ? `${same.indexOf(s) + 1}·${s.project}` : s.project;
}
const describe = (s) => `${nameOf(s)}: ${label(s).toLowerCase()}${stateOf(s) === 'waiting' && s.tool && s.reason === 'permission' ? ` (${s.tool})` : ''}`;

// ---------- quais sessões cada botão mostra ----------
const order = (key) => { const [a, b] = String(key).split('_'); return a === 'i' ? 1e6 + Number(b) : Number(b) * 1000 + Number(a); };   // "coluna_linha": da esquerda para a direita, de cima para baixo
/** Posições das teclas "automáticas" à vista. Mesma posição (ex.: ESP e N4 ligados juntos) mostra a mesma sessão. */
const autoKeys = () => [...new Set(plugin.list('session').filter((b) => b.active && !Number(b.settings.slot)).map((b) => b.key))].sort((a, b) => order(a) - order(b));
function sessionFor(b) {
  const slot = Number(b.settings.slot);
  if (slot > 0) return { s: sessions[slot - 1], n: slot, more: 0 };
  const keys = autoKeys(), i = keys.indexOf(b.key);
  return { s: sessions[i], n: i + 1, more: i === keys.length - 1 ? Math.max(0, sessions.length - keys.length) : 0 };
}
const current = () => sessions.find((s) => s.id === selected);
/** Se a escolhida sumiu, escolhe a que pede atenção; senão a mais recente. */
function keepSelection() {
  if (!current()) selected = (sessions.find((s) => s.state === 'waiting') || [...sessions].sort((a, b) => b.at - a.at)[0])?.id || '';
}
function step(ticks) {
  if (!sessions.length) return;
  const i = Math.max(0, sessions.findIndex((s) => s.id === selected));
  selected = sessions[(((i + ticks) % sessions.length) + sessions.length) % sessions.length].id;
}
/** Escolhe a próxima (depois da atual) que espera por você; sem nenhuma, a próxima que terminou. */
function nextAttention() {
  const from = sessions.findIndex((s) => s.id === selected) + 1;
  const ring = [...sessions.slice(from), ...sessions.slice(0, from)];
  const s = ring.find((x) => stateOf(x) === 'waiting') || ring.find((x) => stateOf(x) === 'done' || stateOf(x) === 'error');
  if (s) selected = s.id;
  return s;
}

// ---------- desenho ----------
const phase = () => options.blink && Math.floor(Date.now() / BLINK_MS) % 2 === 1;
/** [imagem, texto] do botão neste instante. */
function view(b) {
  const a = short(b), knob = b.controller === 'Encoder';
  if (problem) return [knob ? glyph('error') : face({ state: 'error', bottom: T('VER LOG', 'SEE LOG') }), T('Painel do Claude Code\nfalhou', 'Claude Code panel\nfailed')];
  if (a === 'summary') {
    const n = (st) => sessions.filter((s) => stateOf(s) === st).length;
    const c = { waiting: n('waiting'), working: n('working'), done: n('done') + n('error') };
    return [summary({ ...c, lit: c.waiting > 0 && !phase(), labels: [T('você', 'you'), T('ativas', 'busy'), T('prontas', 'done')] }), `${T('Esperando', 'Waiting')} ${c.waiting}\n${T('Ativas', 'Busy')} ${c.working}`];
  }
  const { s, n, more } = a === 'session' ? sessionFor(b) : { s: current(), n: 0, more: 0 };
  if (!s) {
    const none = T('SEM SESSÃO', 'NO SESSION');
    return [knob ? glyph('none') : face({ state: 'none', top: n ? String(n) : '', bottom: none }), a === 'session' ? '' : T('Claude Code\nsem sessão', 'Claude Code\nno session')];
  }
  const st = stateOf(s), lit = st === 'waiting' && !phase(), time = st === 'working' ? age(s.since) : '';
  if (knob) return [glyph(st, lit), `${nameOf(s)}\n${label(s).toLowerCase()} ${sessions.indexOf(s) + 1}/${sessions.length}`];
  const badge = more ? `+${more}` : a === 'current' ? `${sessions.indexOf(s) + 1}/${sessions.length}` : '';
  return [face({ state: st, top: nameOf(s), bottom: st === 'working' && time ? time : label(s), lit, selected: a === 'session' && s.id === selected, badge }), `${nameOf(s)}\n${label(s).toLowerCase()}`];
}
function draw(b, force = false) {
  const [image, text] = view(b), sig = `${image}|${text}`;
  if (!force && b.state.sig === sig) return;
  b.state.sig = sig;
  b.set({ image, text: text || null });
}
const redraw = () => plugin.list().forEach((b) => { if (b.active) draw(b); });

function refresh() {
  try { sessions = readSessions(options.hours); } catch (e) { plugin.log(`leitura das sessões: ${e.message}`, 'error'); }
  for (const id of seen.keys()) if (!sessions.some((s) => s.id === id)) seen.delete(id);
  keepSelection();
  if (ready) redraw();
}
/** Só consulta enquanto houver botão à vista. */
function schedule() {
  const any = plugin.list().some((b) => b.active);
  if (any && !timer) timer = setInterval(refresh, TICK_MS);
  else if (!any && timer) { clearInterval(timer); timer = null; }
}

// ---------- ações ----------
function choose(b, s) {
  selected = s.id;
  b.toast(describe(s));
  if (s.state === 'done' || s.state === 'error') seen.set(s.id, s.since);   // visto
}
function press(b) {
  refresh();
  const a = short(b);
  if (!sessions.length) return b.toast(T('Nenhuma sessão. Instale os hooks na tela do botão.', 'No sessions. Install the hooks in the button settings.'));
  if (a === 'session') { const { s } = sessionFor(b); if (s) choose(b, s); }
  else if (a === 'summary' || b.controller === 'Encoder') { const s = nextAttention(); b.toast(s ? describe(s) : T('Nada esperando por você', 'Nothing waiting for you')); }
  else { step(1); if (current()) choose(b, current()); }
  redraw();
}
function release(b) {
  const held = b.state.down ? Date.now() - b.state.down : 0;
  b.state.down = 0;
  if (held < HOLD_MS || short(b) !== 'session') return;
  const s = b.state.held;   // a sessão que estava na tecla quando foi apertada
  if (s) { forget(s); b.toast(T('Sessão tirada do painel', 'Session removed from the panel')); refresh(); }
}

// ---------- tela de configuração ----------
const REFUSED = {
  invalid: T('O settings.json não é um JSON válido. Nada foi alterado.', 'settings.json is not valid JSON. Nothing was changed.'),
  unreadable: T('Não foi possível ler o settings.json. Nada foi alterado.', 'Could not read settings.json. Nothing was changed.'),
  changed: T('O settings.json mudou durante a gravação. Tente de novo.', 'settings.json changed while writing. Try again.'),
  selftest: T('O programa que rodaria os hooks não funcionou no teste. Nada foi alterado.', 'The program that would run the hooks failed the test. Nothing was changed.'),
};
function send(b, result) {
  let snippet = '';
  try { snippet = JSON.stringify({ hooks: hookBlocks() }, null, 2); } catch {}
  b.sendToUI({ type: 'state', state: { hooks: status(), file: settingsFile(), snippet, options, sessions: sessions.map((s) => describe(s)), ...(result ? { result } : {}) } });
}
function message(b, m) {
  if (m?.type === 'hooks' && (m.do === 'install' || m.do === 'uninstall')) {
    let result;
    try {
      const { backup } = (m.do === 'install' ? install : uninstall)();
      result = { ok: true, text: (m.do === 'install' ? T('Hooks instalados. Cada sessão aparece no primeiro evento dela (abra uma nova ou envie uma mensagem).', 'Hooks installed. Each session shows up on its first event (start a new one or send a message).') : T('Hooks removidos.', 'Hooks removed.')) + (backup ? ` ${T('Cópia anterior:', 'Previous copy:')} ${backup}` : '') };
    } catch (e) { result = { ok: false, text: REFUSED[e.code] || T('Não foi possível gravar o settings.json.', 'Could not write settings.json.') }; plugin.log(`hooks ${m.do}: ${e.code || e.name}`, 'error'); }
    return send(b, result);
  }
  if (m?.type === 'options') {
    const hours = Number(m.hours);
    options = { names: m.names !== false, blink: m.blink !== false, hours: hours >= 1 && hours <= 168 ? hours : 12 };
    plugin.setGlobal(options);
  }
  if (m?.type === 'clear') forgetAll();
  refresh();
  send(b);
}

const handlers = {
  onAdd: (b) => { schedule(); refresh(); if (ready) redraw(); },
  onRemove: () => { schedule(); redraw(); },
  onActive: (b, on) => { schedule(); if (on) { refresh(); draw(b, true); } redraw(); },
  onSettings: () => redraw(),
  onPress: press,
  onDown: (b) => { b.state.down = Date.now(); b.state.held = short(b) === 'session' ? sessionFor(b).s?.id : ''; },
  onUp: release,
  onRotate: (b, ticks) => { if (short(b) === 'summary') return; refresh(); step(ticks); redraw(); },
  onMessage: message,
};
for (const a of ['session', 'current', 'summary']) plugin.action(a, handlers);
plugin.ready.then(() => plugin.getGlobal()).then((g) => { options = { ...options, ...g }; ready = true; schedule(); refresh(); });
