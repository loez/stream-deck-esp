// Plugin "Docker e portas": contêineres e projetos Compose ao vivo, lista pelo knob e aviso de porta TCP local. SDK do projeto, sem dependências.
import { Plugin } from './deck-plugin.mjs';
import { Docker, summary } from './docker.mjs';
import { portOpen, validPort } from './ports.mjs';
import { icon, COLORS } from './icons.mjs';

const plugin = new Plugin();
const EN = plugin.language.startsWith('en');
const T = (pt, en) => (EN ? en : pt);
const short = (b) => b.action.split('.').pop();
const CONFIRM_MS = 5000, BOUNCE_MS = 250, PORT_MS = Number(process.env.DECK_PORT_CHECK_MS) || 2000;
const viewers = new Set();   // botões com a tela de configuração aberta
const busy = new Map();      // "tipo:nome" -> 'start' | 'stop' em andamento

const docker = new Docker(() => redraw());
const PROBLEM = () => ({
  loading: [T('LENDO...', 'LOADING'), T('Lendo o Docker', 'Reading Docker'), T('Aguarde: lendo o Docker', 'Wait: reading Docker')],
  missing: [T('SEM DOCKER', 'NO DOCKER'), T('Docker não\ninstalado', 'Docker not\ninstalled'), T('Docker não encontrado neste computador', 'Docker was not found on this computer')],
  off: [T('PARADO', 'STOPPED'), T('Docker\nparado', 'Docker\nstopped'), T('O Docker está parado: abra o Docker e tente de novo', 'Docker is not running: start it and try again')],
  denied: [T('SEM ACESSO', 'DENIED'), T('Docker sem\npermissão', 'Docker: no\npermission'), T('Sem permissão para usar o Docker (no Linux, grupo "docker")', 'No permission to use Docker (on Linux, the "docker" group)')],
});
const LOOK = () => ({
  running: [T('RODANDO', 'RUNNING'), COLORS.on], starting: [T('INICIANDO', 'STARTING'), COLORS.warn], unhealthy: [T('COM FALHA', 'UNHEALTHY'), COLORS.bad],
  restarting: [T('REINICIA', 'RESTARTING'), COLORS.bad], partial: [T('PARTE', 'PARTIAL'), COLORS.warn], paused: [T('PAUSADO', 'PAUSED'), COLORS.warn],
  stopped: [T('PARADO', 'STOPPED'), COLORS.off], missing: [T('NÃO EXISTE', 'NOT FOUND'), COLORS.warn],
});

/** A configuração guarda "c:nome" (contêiner) ou "p:projeto". */
const targetOf = (s) => { const m = /^([cp]):(.+)$/.exec(String(s?.target || '')); return m ? { kind: m[1] === 'p' ? 'project' : 'container', name: m[2] } : null; };
const keyOf = (t) => `${t.kind}:${t.name}`;
const sum = (t) => summary(docker.containers(t));

function show(b, look, text) {
  const title = String(b.settings.title || '').trim();
  b.set({ image: icon(look), text: title ? `${title}\n${text}` : text });
}
/** Desenho de um alvo do Docker (tecla de contêiner e lista). */
function drawTarget(b, t, position = '') {
  const glyph = t.kind === 'project' ? 'project' : 'container', name = String(b.settings.title || '').trim() || t.name;
  const s = sum(t), [word, color] = LOOK()[s.state];
  const count = t.kind === 'project' && s.total ? ` ${s.up}/${s.total}` : '';
  const doing = busy.get(keyOf(t));
  if (doing) return show(b, { glyph, color: COLORS.warn, status: doing === 'stop' ? T('PARANDO', 'STOPPING') : T('INICIANDO', 'STARTING'), name }, `${t.name}\n${doing === 'stop' ? T('parando', 'stopping') : T('iniciando', 'starting')}`);
  if (b.state.confirm) return show(b, { glyph, color: COLORS.warn, fill: COLORS.warn, status: T('PARAR?', 'STOP?'), name: T('toque de novo', 'tap again') }, `${t.name}\n${T('parar? toque de novo', 'stop? tap again')}`);
  if (b.state.failed) return show(b, { glyph, color: COLORS.bad, status: T('FALHOU', 'FAILED'), name }, `${t.name}\n${T('falhou', 'failed')}`);
  const status = s.state === 'partial' ? `${s.up}/${s.total}` : word;
  show(b, { glyph, color, status, name, corner: position }, `${t.name}\n${word.toLowerCase()}${count}`);
}
function drawContainer(b) {
  const t = targetOf(b.settings), glyph = t?.kind === 'project' ? 'project' : 'container';
  const problem = PROBLEM()[docker.state];
  if (problem) return show(b, { glyph, color: docker.state === 'loading' ? COLORS.off : COLORS.warn, status: problem[0], name: 'DOCKER' }, problem[1]);
  if (!t) return show(b, { glyph, color: COLORS.warn, status: T('ESCOLHA', 'CHOOSE'), name: 'DOCKER' }, T('Escolha o\ncontêiner', 'Pick a\ncontainer'));
  drawTarget(b, t);
}

// ---------- lista (knob gira; na tecla, o toque passa para o próximo) ----------
function entries(b) {
  const what = b.settings.list || 'containers';
  const projects = what === 'containers' ? [] : docker.projects().map((name) => ({ kind: 'project', name }));
  const containers = what === 'projects' ? [] : docker.items.map((c) => ({ kind: 'container', name: c.name }));
  return [...projects, ...containers];
}
/** O item mostrado é guardado pelo nome: a lista pode mudar sem trocar o que está na tela. */
function selected(b, list) {
  let i = list.findIndex((t) => keyOf(t) === b.state.sel);
  if (i < 0) i = Math.min(b.state.index || 0, list.length - 1);
  b.state.index = i; b.state.sel = keyOf(list[i]);
  return i;
}
function drawList(b) {
  const problem = PROBLEM()[docker.state];
  if (problem) return show(b, { glyph: 'project', color: docker.state === 'loading' ? COLORS.off : COLORS.warn, status: problem[0], name: 'DOCKER' }, problem[1]);
  const list = entries(b);
  if (!list.length) return show(b, { glyph: 'project', color: COLORS.off, status: T('VAZIO', 'EMPTY'), name: 'DOCKER' }, T('Nada na\nlista', 'Nothing\nto list'));
  const i = selected(b, list);
  drawTarget({ set: (v) => b.set(v), settings: {}, state: {} }, list[i], `${i + 1}/${list.length}`);
}
function move(b, steps) {
  const list = entries(b);
  if (docker.state !== 'on' || !list.length) return drawList(b);
  const i = (((selected(b, list) + steps) % list.length) + list.length) % list.length;
  b.state.index = i; b.state.sel = keyOf(list[i]);
  drawList(b);
}
/** Aperto do knob: vai para o próximo item com problema; sem nenhum, para o próximo parado. */
function jump(b) {
  const list = entries(b);
  if (!list.length) return;
  const from = selected(b, list), order = list.map((_, k) => (from + 1 + k) % list.length);
  const found = order.find((i) => ['unhealthy', 'restarting', 'partial'].includes(sum(list[i]).state)) ?? order.find((i) => sum(list[i]).state === 'stopped');
  if (found === undefined) return b.toast(T('Tudo rodando', 'Everything is running'));
  move(b, found - from);
}

// ---------- iniciar e parar ----------
function disarm(b) { clearTimeout(b.state.confirm?.timer); b.state.confirm = null; }
async function pressContainer(b) {
  docker.watch();
  if (docker.state === 'loading') await docker.refresh();
  const problem = PROBLEM()[docker.state];
  if (problem) { disarm(b); b.alert(); void docker.refresh(); return b.toast(problem[2]); }
  const t = targetOf(b.settings);
  if (!t) return b.toast(T('Escolha o contêiner na tela do botão', 'Pick the container in the button settings'));
  const key = keyOf(t);
  if (busy.has(key)) return b.toast(T('Aguarde terminar', 'Wait until it finishes'));
  const active = (list) => list.some((c) => c.state === 'running' || c.state === 'restarting');
  const members = docker.containers(t), pending = b.state.confirm;
  if (!members.length) { disarm(b); b.alert(); return b.toast(T(`${t.name} não existe no Docker`, `${t.name} does not exist in Docker`)); }

  if (pending) {
    if (pending.key === key && Date.now() - pending.at < BOUNCE_MS) return;
    const valid = pending.key === key && Date.now() - pending.at <= CONFIRM_MS;
    disarm(b);
    if (valid) return active(members) ? run(b, t, 'stop') : (drawContainer(b), b.toast(T(`${t.name} já está parado`, `${t.name} is already stopped`)));
  }
  if (active(members)) {   // parar pede um segundo toque
    b.state.confirm = { key, at: Date.now(), timer: setTimeout(() => { b.state.confirm = null; drawContainer(b); }, CONFIRM_MS) };
    drawContainer(b);
    return b.toast(T(`Toque de novo para parar ${t.name}`, `Tap again to stop ${t.name}`));
  }
  return run(b, t, 'start');
}
/** Executa só nos contêineres do alvo escolhido, relendo a lista antes. */
async function run(b, t, what) {
  const key = keyOf(t);
  busy.set(key, what); clearTimeout(b.state.failedTimer); b.state.failed = false; redraw();
  b.toast(what === 'stop' ? T(`Parando ${t.name}`, `Stopping ${t.name}`) : T(`Iniciando ${t.name}`, `Starting ${t.name}`));
  let error = '';
  try {
    await docker.refresh();
    if (docker.state !== 'on') error = docker.state;
    else {
      const members = docker.containers(t);
      const ids = (fn) => members.filter(fn).map((c) => c.id);
      const jobs = what === 'stop' ? [['stop', ids((c) => ['running', 'restarting', 'paused'].includes(c.state))]]
        : members.some((c) => c.state === 'running' || c.state === 'restarting') ? []   // já subiu por outro caminho
        : [['unpause', ids((c) => c.state === 'paused')], ['start', ids((c) => c.state !== 'paused')]];
      for (const [verb, list] of jobs) if (list.length) { const r = await docker.act(verb, list); if (!r.ok) error = r.error || verb; }
      if (!members.length) error = 'not found';
    }
    await docker.refresh();
  } catch (e) { error = e.message; }
  busy.delete(key);
  if (error) {
    plugin.log(`${what} ${t.name}: ${error}`, 'error');
    b.state.failed = true; b.alert();
    b.state.failedTimer = setTimeout(() => { b.state.failed = false; drawContainer(b); }, 4000);
  }
  redraw();
}

// ---------- portas ----------
const ports = new Map();   // porta -> { up, fails, fell (quantas vezes caiu) }
let checking = false;
function drawPort(b) {
  const port = validPort(b.settings.port);
  if (!port) return show(b, { glyph: 'port', color: COLORS.warn, status: T('PORTA?', 'PORT?') }, T('Informe\na porta', 'Set the\nport'));
  const p = ports.get(port), name = String(b.settings.title || '').trim() || `:${port}`;
  const fallen = p && !p.up && p.fell > (b.state.seen || 0);
  if (!p) return show(b, { glyph: 'port', color: COLORS.off, status: '...', name }, `:${port}`);
  if (fallen) return show(b, { glyph: 'port', color: COLORS.bad, fill: b.state.blink % 2 ? '' : COLORS.bad, status: T('CAIU', 'WENT DOWN'), name }, `:${port}\n${T('caiu', 'went down')}`);
  show(b, { glyph: 'port', color: p.up ? COLORS.on : COLORS.bad, status: p.up ? T('NO AR', 'UP') : T('FORA', 'DOWN'), name }, `:${port}\n${p.up ? T('no ar', 'up') : T('fora do ar', 'down')}`);
}
function blink(b) {
  clearInterval(b.state.blinking); b.state.blink = 0;
  b.state.blinking = setInterval(() => { b.state.blink++; if (b.state.blink >= 6) { clearInterval(b.state.blinking); b.state.blink = 0; } drawPort(b); }, 500);
}
async function checkPort(port) {
  const up = await portOpen(port);
  const p = ports.get(port);
  if (!p) ports.set(port, { up, fails: up ? 0 : 1, fell: 0 });
  else if (up) Object.assign(p, { up: true, fails: 0 });
  else if (p.up && ++p.fails >= 2) {   // duas falhas seguidas: não alerta por um engasgo
    p.up = false; p.fell++;
    for (const b of plugin.list('port').filter((x) => validPort(x.settings.port) === port)) { b.alert(); b.toast(T(`A porta ${port} caiu`, `Port ${port} went down`)); blink(b); }
  }
  plugin.list('port').filter((x) => validPort(x.settings.port) === port).forEach(drawPort);
}
async function checkPorts() {
  if (checking) return;
  checking = true;
  const used = new Set(plugin.list('port').map((b) => validPort(b.settings.port)).filter(Boolean));
  for (const port of ports.keys()) if (!used.has(port)) ports.delete(port);
  try { await Promise.all([...used].map(checkPort)); }
  finally { checking = false; }
}
let portTimer = null;
function watchPorts(b) {
  portTimer ||= setInterval(() => void checkPorts(), PORT_MS);
  drawPort(b);
  const port = validPort(b.settings.port);
  if (port && !ports.has(port)) void checkPort(port);
}
async function pressPort(b) {
  const port = validPort(b.settings.port);
  if (!port) return b.toast(T('Informe a porta na tela do botão', 'Set the port in the button settings'));
  await checkPort(port);
  const p = ports.get(port);
  b.state.seen = p.fell; clearInterval(b.state.blinking); b.state.blink = 0; drawPort(b);   // o toque dá o aviso de queda como visto
  b.toast(p.up ? T(`Porta ${port} no ar`, `Port ${port} is up`) : T(`Porta ${port} fora do ar`, `Port ${port} is down`));
}

// ---------- comum ----------
function redraw() { plugin.list('container').forEach(drawContainer); plugin.list('list').forEach(drawList); viewers.forEach(send); }
function send(b) {
  b.sendToUI({ type: 'state', docker: docker.state, containers: docker.items.map((c) => c.name), projects: docker.projects() });
}
/** Sem botão do Docker, não há por que acompanhar o Docker. */
function release() { if (!plugin.list('container').length && !plugin.list('list').length && !viewers.size) docker.close(); }
function drop(b) { disarm(b); clearTimeout(b.state.failedTimer); clearInterval(b.state.blinking); viewers.delete(b); release(); }
async function message(b) { if (short(b) === 'port') return; viewers.add(b); docker.watch(); await docker.refresh(); send(b); }

plugin.action('container', {
  onAdd: (b) => { docker.watch(); drawContainer(b); },
  onPress: pressContainer, onMessage: message, onRemove: drop,
  onSettings: (b) => { disarm(b); b.state.failed = false; drawContainer(b); },
  onActive: (b, on) => { disarm(b); if (on) drawContainer(b); },   // trocou de página: a confirmação não vale mais
});
plugin.action('list', {
  onAdd: (b) => { docker.watch(); drawList(b); },
  onPress: (b) => (b.controller === 'Encoder' ? jump(b) : move(b, 1)),
  onRotate: (b, ticks) => move(b, Math.trunc(ticks)),
  onMessage: message, onRemove: drop, onSettings: drawList, onActive: (b, on) => { if (on) drawList(b); },
});
plugin.action('port', {
  onAdd: (b) => { b.state.seen = ports.get(validPort(b.settings.port))?.fell || 0; watchPorts(b); }, onPress: pressPort, onRemove: drop,
  onSettings: (b) => { b.state.seen = ports.get(validPort(b.settings.port))?.fell || 0; watchPorts(b); },
  onActive: (b, on) => { if (on) drawPort(b); },
});

// o `docker events` é um processo filho: sai junto com o plugin
const quit = () => { docker.close(); process.exit(0); };
plugin.onClose = quit;
process.on('SIGTERM', quit); process.on('SIGINT', quit);
