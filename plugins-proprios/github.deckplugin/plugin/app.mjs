// Plugin "GitHub": contadores ao vivo (PRs para revisar, meus PRs, notificações) e o último workflow de um repositório. Só leitura.
// Toque abre a página no navegador (só https://github.com/); knob (ou a tecla "Próximo item") percorre a lista. Projeto não oficial.
// Login: token salvo na tela do botão (config.json desta pasta) ou, sem ele, o do GitHub CLI já logado. O token nunca vai para o log nem volta para a tela.
import fs from 'node:fs';
import { Plugin } from './deck-plugin.mjs';
import { Api } from './api.mjs';
import { ghToken } from './gh.mjs';
import { LISTS, listPage, parse, request, safeUrl, sourceOf } from './lists.mjs';
import { COLORS, detail, summary } from './icons.mjs';

const plugin = new Plugin();
const EN = plugin.language.startsWith('en');
const T = (pt, en) => (EN ? en : pt);
const short = (b) => b.action.split('.').pop();
// prazos (os DECK_GITHUB_*_MS existem só para os testes)
const POLL = Number(process.env.DECK_GITHUB_POLL_MS) || 60_000;
const IDLE = Number(process.env.DECK_GITHUB_IDLE_MS) || 15_000;
const MAX_BACKOFF = 15 * 60_000;

// ---------------- login ----------------
const CONFIG = 'config.json';   // na pasta do plugin: o app nunca a serve pela web e a preserva nas atualizações
const readToken = () => { try { return String(JSON.parse(fs.readFileSync(CONFIG, 'utf8')).token || ''); } catch { return ''; } };
function writeToken(token) {
  if (!token) { fs.rmSync(CONFIG, { force: true }); return; }
  fs.writeFileSync(CONFIG + '.tmp', JSON.stringify({ token }), { mode: 0o600 });
  fs.renameSync(CONFIG + '.tmp', CONFIG);
}
let saved = readToken(), fromGh = null;
const api = new Api(async () => saved || (fromGh ??= await ghToken()));
let account = 'unknown';   // 'token' | 'gh' | 'none' | 'unknown' (para a tela)

// ---------------- listas ----------------
const sources = new Map();   // id -> { src, data, error, nextAt, fails, sel, idle, busy, at }
const kindOf = (b) => { const a = short(b); return a === 'next' ? (LISTS.includes(b.settings.list) ? b.settings.list : 'reviews') : a; };
function stateOf(b) {
  const src = sourceOf(kindOf(b), b.settings);
  if (!src) return null;
  let s = sources.get(src.id);
  if (!s) sources.set(src.id, (s = { src, data: null, error: null, nextAt: 0, fails: 0, sel: -1, idle: null, busy: false, at: 0 }));
  return s;
}

async function load(s) {
  s.busy = true; s.at = Date.now();
  const { url, resource } = request(s.src);
  try {
    const res = await api.get(url, resource);
    const data = parse(s.src, res);
    if (s.sel >= data.items.length) s.sel = -1;
    else if (s.sel >= 0 && s.data) s.sel = data.items.findIndex((i) => i.url === s.data.items[s.sel]?.url);   // a lista mudou: continua no mesmo item
    s.data = data; s.error = null; s.fails = 0;
    const running = data.items[0]?.state === 'run' || data.items[0]?.state === 'wait';
    s.nextAt = Date.now() + Math.max(running && s.src.kind === 'workflow' ? POLL / 2 : POLL, (res.poll || 0) * 1000);
    account = saved ? 'token' : 'gh';
  } catch (e) {
    const kind = e?.kind || 'http';
    if (s.error !== kind) plugin.log(`${s.src.kind}: ${e?.kind ? e.message : 'resposta inesperada'}`, 'warn');
    s.error = kind; s.fails++;
    if (kind === 'auth') { fromGh = null; }
    if (kind === 'noauth' || kind === 'auth') account = 'none';
    // erro passageiro mantém o último número; o resto apaga para não mostrar dado velho como certo
    if (!['offline', 'rate', 'http'].includes(kind)) { s.data = null; s.sel = -1; }
    s.nextAt = Math.max(e?.until || 0, Date.now() + Math.min(POLL * 2 ** Math.min(s.fails - 1, 6), MAX_BACKOFF));
  }
  s.busy = false;
  redraw();
}

/** Busca o que está na hora, só das listas com botão numa página visível. */
function tick() {
  const wanted = new Set();
  for (const b of plugin.list()) if (b.active) { const s = stateOf(b); if (s) wanted.add(s); }
  for (const s of wanted) if (!s.busy && Date.now() >= s.nextAt) void load(s);
}
setInterval(tick, Math.min(1000, POLL / 4));

// ---------------- desenho ----------------
const NAMES = { reviews: T('revisar', 'to review'), mine: T('meus PRs', 'my PRs'), notifications: T('avisos', 'inbox'), workflow: 'workflow' };
const LONG = { reviews: T('PRs para revisar', 'PRs to review'), mine: T('Meus PRs', 'My PRs'), notifications: T('Notificações', 'Notifications'), workflow: 'Workflow' };
const RUN = { ok: [T('PASSOU', 'PASSED'), COLORS.ok], fail: [T('FALHOU', 'FAILED'), COLORS.fail], run: [T('RODANDO', 'RUNNING'), COLORS.warn], wait: [T('NA FILA', 'QUEUED'), COLORS.warn], off: [T('PARADO', 'STOPPED'), COLORS.off] };
const ERRORS = {
  noauth: [T('SEM LOGIN', 'NO LOGIN'), T('Faça login no gh ou salve um token', 'Log in with gh or save a token')],
  auth: [T('TOKEN?', 'TOKEN?'), T('O GitHub recusou o token', 'GitHub refused the token')],
  forbidden: [T('SEM ACESSO', 'NO ACCESS'), T('O token não tem acesso (veja o README)', 'The token has no access (see the README)')],
  notfound: [T('REPO?', 'REPO?'), T('Repositório ou workflow não encontrado', 'Repository or workflow not found')],
  rate: [T('LIMITE', 'LIMIT'), T('Limite da API: esperando', 'API limit: waiting')],
  offline: ['OFFLINE', T('Sem conexão com o GitHub', 'No connection to GitHub')],
  http: [T('ERRO', 'ERROR'), T('O GitHub respondeu com erro', 'GitHub answered with an error')],
};

/** [imagem, texto para "mostrar texto"] */
function face(b) {
  const next = short(b) === 'next', kind = kindOf(b), s = stateOf(b), title = b.settings.title;
  const glyph = next ? 'next' : kind === 'workflow' ? 'off' : kind;
  if (!s) return [summary(glyph, COLORS.warn, T('REPO?', 'REPO?'), 'workflow'), T('Escolha o repositório', 'Pick a repository')];
  if (!s.data) {
    const [big, long] = s.error ? ERRORS[s.error] : ['...', NAMES[kind]];
    return [summary(glyph, s.error ? COLORS.warn : COLORS.off, big, title || NAMES[kind]), long];
  }
  const items = s.data.items, stale = !!s.error;
  if (s.sel >= 0 && items[s.sel]) {
    const i = items[s.sel];
    return [detail({ head: i.head, sub: i.sub, title: i.title, color: i.state ? RUN[i.state][1] : COLORS.info, position: `${s.sel + 1}/${items.length}` }), `${i.head} ${i.sub}\n${i.title}`];
  }
  if (next) return [summary('next', items.length ? COLORS.fg : COLORS.off, T('PRÓXIMO', 'NEXT'), title || NAMES[kind]), `${T('Próximo', 'Next')}\n${LONG[kind]}`];
  if (kind === 'workflow') {
    const last = items[0], name = title || s.src.repo.split('/')[1];
    if (!last) return [summary('off', COLORS.off, T('VAZIO', 'EMPTY'), name), `${name}\n${T('sem execuções', 'no runs')}`];
    return [summary(last.state, stale ? COLORS.off : RUN[last.state][1], RUN[last.state][0], name), `${name}\n${RUN[last.state][0]}`];
  }
  const count = s.data.count, color = stale || count === '0' ? COLORS.off : kind === 'mine' ? COLORS.ok : kind === 'reviews' ? COLORS.warn : COLORS.info;
  return [summary(kind, color, count, title || NAMES[kind]), `${title || LONG[kind]}\n${count}`];
}
function draw(b) { const [image, text] = face(b); b.set({ image, text }); }
function redraw() { plugin.list().forEach(draw); viewers.forEach(send); }

// ---------------- toque e knob ----------------
function select(s, index) {
  clearTimeout(s.idle);
  s.sel = index;
  if (index >= 0) s.idle = setTimeout(() => { s.sel = -1; redraw(); }, IDLE);
  redraw();
}
/** Anda `ticks` itens, dando a volta. */
function move(b, ticks) {
  const s = stateOf(b);
  if (!s?.data?.items.length || !ticks) return;
  const n = s.data.items.length, from = s.sel >= 0 ? s.sel : ticks > 0 ? -1 : n;
  select(s, (((from + ticks) % n) + n) % n);
}
function open(url) { const ok = safeUrl(url); if (ok) plugin.openUrl(ok); return !!ok; }
function press(b) {
  const s = stateOf(b);
  if (!s) return b.toast(T('Escolha o repositório na tela do botão', 'Pick the repository in the button settings'));
  if (short(b) === 'next') {
    if (!s.data) { s.nextAt = Math.min(s.nextAt, s.at + 10_000); tick(); return b.toast(s.error ? ERRORS[s.error][1] : T('Carregando...', 'Loading...')); }
    if (!s.data.items.length) return b.toast(T('Lista vazia', 'Empty list'));
    return move(b, 1);
  }
  if (s.error === 'noauth' || s.error === 'auth') { fromGh = null; s.nextAt = 0; tick(); b.alert(); return b.toast(ERRORS[s.error][1]); }
  if (s.error) b.toast(ERRORS[s.error][1]);
  // item escolhido; sem escolha, a última execução do workflow ou a página da lista
  const item = s.data?.items[s.sel >= 0 ? s.sel : s.src.kind === 'workflow' ? 0 : -1];
  if (!open(item?.url)) open(listPage(s.src));
  if (s.sel >= 0) select(s, -1);
}

// ---------------- tela de configuração ----------------
const viewers = new Set();
function send(b) {
  const s = stateOf(b);
  b.sendToUI({ type: 'state', state: { account, hasToken: !!saved, repoOk: !!s, error: s?.error ? ERRORS[s.error][1] : '', loaded: !!s?.data, count: s?.data?.count ?? '' } });   // o token não volta para a tela
}
function restart() { fromGh = null; api.reset(); for (const s of sources.values()) clearTimeout(s.idle); sources.clear(); account = 'unknown'; redraw(); tick(); }
function message(b, m) {
  viewers.add(b);
  if (m?.type === 'token') {
    const token = String(m.token ?? '').trim();
    if (token && !/^[\x21-\x7e]{8,255}$/.test(token)) return b.toast(T('Token inválido', 'Invalid token'));
    try { writeToken(token); saved = token; } catch { return b.toast(T('Não consegui salvar o token', 'Could not save the token')); }
    restart();
  } else if (m?.type === 'refresh') {
    const s = stateOf(b);
    if (s) { fromGh = null; s.nextAt = Math.min(s.nextAt, s.at + 10_000); tick(); }
  }
  send(b);
}

const appear = (b) => { draw(b); tick(); };
const handlers = { onAdd: appear, onSettings: appear, onActive: (b, on) => { if (on) appear(b); }, onRemove: (b) => viewers.delete(b), onPress: press, onRotate: (b, ticks) => move(b, ticks), onMessage: message };
for (const a of [...LISTS, 'next']) plugin.action(a, handlers);
