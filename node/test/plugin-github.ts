// Plugin do GitHub: host de plugins falso + API do GitHub falsa (só em 127.0.0.1) + gh falso. Nada fala com o GitHub nem usa o gh real.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fakeHost, checkPackage, pluginDir, check, finish, until, sleep } from './plugin-fake-host.ts';
// @ts-expect-error módulo JS do plugin, sem tipos
import { candidates, findGh, ghToken } from '../../plugins-proprios/github.deckplugin/plugin/gh.mjs';
// @ts-expect-error módulo JS do plugin, sem tipos
import { safeUrl, parseRepo, parseWorkflow, notificationUrl } from '../../plugins-proprios/github.deckplugin/plugin/lists.mjs';
// @ts-expect-error módulo JS do plugin, sem tipos
import { apiBase } from '../../plugins-proprios/github.deckplugin/plugin/api.mjs';

console.log('== pacote');
checkPackage('github.deckplugin');

console.log('== achar o gh sem depender do PATH');
const only = (want: string) => (f: string) => f === want;
for (const [platform, env, want] of [
  ['darwin', { PATH: '/usr/bin:/bin' }, '/opt/homebrew/bin/gh'],
  ['darwin', { PATH: '' }, '/usr/local/bin/gh'],
  ['linux', { PATH: '/bin' }, '/home/linuxbrew/.linuxbrew/bin/gh'],
  ['linux', {}, '/usr/bin/gh'],
  ['win32', { ProgramFiles: 'C:\\Program Files' }, 'C:\\Program Files\\GitHub CLI\\gh.exe'],
  ['win32', { LOCALAPPDATA: 'C:\\U\\AppData\\Local' }, 'C:\\U\\AppData\\Local\\Microsoft\\WinGet\\Links\\gh.exe'],
] as const) check(findGh({ platform, env, home: platform === 'win32' ? 'C:\\U' : '/home/u', exists: only(want) }) === want, `${platform}: ${want}`);
check(findGh({ platform: 'linux', env: {}, home: '/home/u', exists: () => false }) === null, 'sem gh: null');
check(candidates('linux', { PATH: '.:relativo:/x' }, '/home/u').every((f: string) => f.startsWith('/')), 'ignora pastas relativas do PATH (não executa um gh da pasta atual)');

console.log('== endereços');
check(safeUrl('https://github.com/a/b/pull/1') === 'https://github.com/a/b/pull/1', 'aceita https://github.com/');
check(['http://github.com/a', 'https://github.com.evil.test/a', 'https://evil.test/https://github.com/', 'https://github.com@evil.test/', 'file:///etc/passwd', 'javascript:alert(1)', 'https://github.com:8443/a', '', undefined].every((u) => safeUrl(u) === null), 'recusa o resto');
check(parseRepo(' https://github.com/dono/repo.git ') === 'dono/repo' && parseRepo('dono/..') === '' && parseRepo('a/b/c') === '' && parseRepo('a?x/b') === '', 'valida dono/repo');
check(parseWorkflow('.github/workflows/ci.yml') === 'ci.yml' && parseWorkflow('../x') === '' && parseWorkflow('123') === '123', 'valida o workflow');
const nrepo = { html_url: 'https://github.com/o/r' };
check(notificationUrl({ repository: nrepo, subject: { url: 'https://api.github.com/repos/o/r/pulls/7', type: 'PullRequest' } }) === 'https://github.com/o/r/pull/7'
  && notificationUrl({ repository: nrepo, subject: { url: null, type: 'Discussion' } }) === 'https://github.com/o/r/discussions'
  && notificationUrl({ repository: { html_url: 'https://evil.test/o/r' }, subject: {} }) === 'https://github.com/notifications', 'notificação vira endereço de página');
check(apiBase({ DECK_GITHUB_API: 'https://evil.test' }) === 'https://api.github.com' && apiBase({ DECK_GITHUB_API: 'http://127.0.0.1.evil.test:1' }) === 'https://api.github.com', 'o token só vai para api.github.com (ou servidor falso local)');

// ---------------- API falsa ----------------
const SECRET = 'ghp_tokenSecretoDoTeste123456', GH = 'gho_tokenDoGhFalso1234567890';
const state = { reviews: 2, run: { status: 'completed', conclusion: 'success' }, mode: 'ok' as 'ok' | 'limit' | 'denyNotif', pollHeader: '0', version: 1 };
const calls: { path: string; q: URLSearchParams; auth: string; inm: string; status: number; at: number }[] = [];
const pr = (n: number, url = `https://github.com/o/app/pull/${n}`) => ({ number: n, title: `Ajuste número ${n}`, html_url: url, repository_url: 'https://api.github.com/repos/o/app' });
const server = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x'), auth = String(req.headers.authorization || '').replace('Bearer ', '');
  const answer = (status: number, body: unknown, headers: Record<string, string> = {}) => {
    calls.push({ path: u.pathname, q: u.searchParams, auth, inm: String(req.headers['if-none-match'] || ''), status, at: Date.now() });
    res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(status === 304 ? undefined : JSON.stringify(body));
  };
  if (auth !== SECRET && auth !== GH) return answer(401, { message: 'Bad credentials' });
  if (state.mode === 'limit') return answer(403, { message: 'You have exceeded a secondary rate limit' }, { 'retry-after': '2' });
  const etag = `"${u.pathname}${u.searchParams.get('q') ?? ''}-${state.version}"`;
  const ok = (body: unknown, extra: Record<string, string> = {}) => (req.headers['if-none-match'] === etag ? answer(304, null, { etag }) : answer(200, body, { etag, ...extra }));
  if (u.pathname === '/search/issues') {
    const mine = u.searchParams.get('q')!.includes('author:@me');
    return ok(mine ? { total_count: 1, items: [pr(40, 'https://evil.test/roubo')] } : { total_count: state.reviews, items: Array.from({ length: state.reviews }, (_, i) => pr(i + 1)) });
  }
  if (u.pathname === '/notifications') {
    if (state.mode === 'denyNotif') return answer(403, { message: 'Resource not accessible by personal access token' });
    return ok([{ repository: { name: 'app', html_url: 'https://github.com/o/app' }, subject: { title: 'Erro no login', type: 'Issue', url: 'https://api.github.com/repos/o/app/issues/9' } }], { 'x-poll-interval': state.pollHeader, link: '<x>; rel="next"' });
  }
  if (u.pathname.startsWith('/repos/o/app/actions/')) return ok({ total_count: 2, workflow_runs: [
    { name: 'CI', run_number: 12, display_title: 'corrige a busca', head_branch: 'main', html_url: 'https://github.com/o/app/actions/runs/12', ...state.run },
    { name: 'CI', run_number: 11, display_title: 'versão anterior', head_branch: 'main', html_url: 'https://github.com/o/app/actions/runs/11', status: 'completed', conclusion: 'failure' },
  ] });
  answer(404, { message: 'Not Found' });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-gh-test-'));
const fakeGh = path.join(tmp, 'gh.mjs'), ghLog = path.join(tmp, 'gh.log');
fs.writeFileSync(fakeGh, `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(ghLog)}, process.argv.slice(2).join(' ') + '\\n');\nconsole.log(${JSON.stringify(GH)});\n`);
check((await ghToken({ DECK_GH: fakeGh })) === GH && (await ghToken({ DECK_GH: 'none' })) === null, 'lê o token do gh; sem gh, null');
fs.rmSync(ghLog);

const env = { DECK_GITHUB_API: `http://127.0.0.1:${(server.address() as { port: number }).port}`, DECK_GH: fakeGh, DECK_GITHUB_POLL_MS: '300', DECK_GITHUB_IDLE_MS: '900' };
const host = await fakeHost('github.deckplugin', { env });
const opened = () => host.got.filter((m) => m.type === 'open').map((m) => m.url as string);
const press = async (id: string) => { const n = opened().length; host.press(id); await until(() => opened().length > n, 1500); return opened().length > n ? opened().at(-1) : undefined; };
const shows = async (id: string, re: RegExp, what: string, ms = 5000) => check(!!(await until(() => re.test(host.face(id)), ms)), what, host.face(id).slice(-260));

console.log('== contadores (login do gh)');
host.add('reviews', 'rv', {}, '0_0'); host.add('mine', 'mn', {}, '1_0'); host.add('notifications', 'nt', {}, '2_0'); host.add('workflow', 'wf', { repo: 'o/app', workflow: 'ci.yml', branch: 'main' }, '3_0');
await shows('rv', />2</, 'PRs para revisar'); await shows('mn', />1</, 'meus PRs'); await shows('nt', />1\+</, 'notificações (com mais páginas)'); await shows('wf', /PASSOU/, 'workflow passou');
check(calls.every((c) => c.auth === GH), 'usa o token do gh');
check(fs.readFileSync(ghLog, 'utf8') === 'auth token --hostname github.com\n', 'chama o gh uma vez, só para github.com');
check(calls.some((c) => c.q.get('q') === 'is:open is:pr review-requested:@me archived:false') && calls.some((c) => c.q.get('q') === 'is:open is:pr author:@me archived:false'), 'buscas certas');
check(calls.some((c) => c.path === '/repos/o/app/actions/workflows/ci.yml/runs' && c.q.get('branch') === 'main'), 'endpoint do workflow escolhido, no ramo');

console.log('== ETag');
await until(() => calls.filter((c) => c.status === 304).length >= 4, 4000);
check(calls.filter((c) => c.status === 304).length >= 4, 'repete com If-None-Match e recebe 304');
check(/>2</.test(host.face('rv')), 'no 304 o número continua');
state.reviews = 3; state.version++; state.run = { status: 'in_progress', conclusion: null as any };
await shows('rv', />3</, 'mudou no GitHub, mudou na tecla'); await shows('wf', /RODANDO/, 'workflow rodando');
state.run = { status: 'completed', conclusion: 'failure' }; state.version++;
await shows('wf', /FALHOU/, 'workflow falhou');

console.log('== tocar e girar');
check((await press('rv')) === 'https://github.com/pulls/review-requested', 'sem item escolhido abre a lista');
check((await press('wf')) === 'https://github.com/o/app/actions/runs/12', 'workflow abre a última execução');
host.rotate('rv', 1); await shows('rv', /#1 {2}1\/3/, 'girar mostra o 1º item');
host.rotate('rv', 1); await shows('rv', /#2 {2}2\/3/, 'gira para o 2º');
check((await press('rv')) === 'https://github.com/o/app/pull/2', 'tocar abre o item escolhido');
await shows('rv', />3</, 'depois de abrir volta ao número');
host.rotate('rv', -1); await shows('rv', /3\/3/, 'girar para trás começa do fim');
await shows('rv', />3</, 'parado, volta ao número sozinho', 4000);
host.rotate('mn', 1); await shows('mn', /#40/, 'item de outra lista');
check((await press('mn')) === 'https://github.com/pulls' && !opened().some((u) => !u.startsWith('https://github.com/')), 'endereço de fora do github.com nunca é aberto');
host.rotate('nt', 1); await shows('nt', /Erro no/, 'notificação');
check((await press('nt')) === 'https://github.com/o/app/issues/9', 'abre a issue da notificação');

console.log('== sem knob: tecla "próximo item"');
host.add('next', 'nx', { list: 'reviews' }, '0_1'); await shows('nx', /PRÓXIMO/, 'mostra a tecla');
host.press('nx'); await shows('nx', /1\/3/, 'avança');
host.press('nx'); await shows('nx', /2\/3/, 'avança de novo');
check((await press('rv')) === 'https://github.com/o/app/pull/2', 'a tecla da lista abre o item escolhido na "próximo"');
host.add('next', 'nw', { list: 'workflow', repo: 'o/app', workflow: 'ci.yml', branch: 'main' }, '1_1');
await shows('nw', /PRÓXIMO/, 'próximo do workflow'); host.press('nw'); host.press('nw'); await shows('nw', /#11/, 'percorre as execuções');
check((await press('wf')) === 'https://github.com/o/app/actions/runs/11', 'e a tecla do workflow abre a escolhida');

console.log('== erros');
host.add('workflow', 'no', {}, '2_1'); await shows('no', /REPO\?/, 'sem repositório');
host.add('workflow', 'nf', { repo: 'o/outro' }, '3_1'); await shows('nf', /REPO\?/, 'repositório inexistente');
state.mode = 'denyNotif'; await shows('nt', /SEM ACESSO/, 'token sem permissão para notificações'); state.mode = 'ok';
state.mode = 'limit';
await until(() => calls.some((c) => c.status === 403 && c.path !== '/notifications'), 3000);
await sleep(100);
const n = calls.length; await sleep(1500);
check(calls.length === n, 'no limite (retry-after) não faz mais nenhum pedido', `${calls.length - n}`);
check(/>3</.test(host.face('rv')), 'mantém o último número');
state.mode = 'ok';
check(!!(await until(() => calls.length > n, 6000)), 'volta depois do prazo');

console.log('== X-Poll-Interval e página fora da tela');
state.pollHeader = '60'; state.version++;
const notif = () => calls.filter((c) => c.path === '/notifications');
await sleep(2500);
const nn = notif().length; await sleep(1200);
check(notif().length === nn, 'respeita o intervalo pedido pelo GitHub', `${notif().length - nn}`);
for (const id of host.buttons.keys()) host.send({ type: 'button.active', ...host.buttons.get(id), active: false });
await sleep(400); const idle = calls.length; await sleep(1200);
check(calls.length === idle, 'sem botão visível não consulta');
for (const id of host.buttons.keys()) host.send({ type: 'button.active', ...host.buttons.get(id), active: true });
check(!!(await until(() => calls.length > idle)), 'ao voltar, consulta');

console.log('== token salvo pela tela');
host.clear(); host.ui('rv', { type: 'token', token: 'curto' });
check(!!(await until(() => host.got.find((m) => m.type === 'toast' && /inválido/.test(m.message)))), 'recusa token malformado');
const before = calls.length;
host.ui('rv', { type: 'token', token: SECRET });
check(!!(await until(() => calls.slice(before).some((c) => c.auth === SECRET))), 'passa a usar o token salvo');
const cfg = path.join(host.dir, 'config.json');
check(JSON.parse(fs.readFileSync(cfg, 'utf8')).token === SECRET, 'vai para o config.json do plugin');
if (process.platform !== 'win32') check((fs.statSync(cfg).mode & 0o777) === 0o600, 'só o dono lê');
await shows('rv', />3</, 'continua funcionando');
host.ui('rv', { type: 'hello' });
const ui = await until(() => host.got.find((m) => m.type === 'ui.send' && m.payload.state.account === 'token'));
check(!!ui && ui.payload.state.hasToken === true, 'a tela sabe que há token');
const all = () => JSON.stringify(host.got) + host.output;
check(!all().includes(SECRET) && !all().includes(GH), 'nenhum token em mensagem, tela ou log');
state.mode = 'ok';
host.ui('rv', { type: 'token', token: 'ghp_tokenErradoDoTeste0000000' });
await shows('rv', /TOKEN\?/, 'token recusado');
check(!all().includes('tokenErrado'), 'o token recusado também não aparece');
host.ui('rv', { type: 'token', token: '' });
check(!!(await until(() => !fs.existsSync(cfg))), 'esquecer apaga o arquivo');
await shows('rv', />3</, 'volta ao login do gh');
host.stop();

console.log('== sem gh e sem token; inglês é pelo idioma do app');
const none = await fakeHost('github.deckplugin', { env: { ...env, DECK_GH: 'none' } });
const c0 = calls.length;
none.add('reviews', 'rv', {}, '0_0');
check(!!(await until(() => /SEM LOGIN/.test(none.face('rv')))), 'avisa que falta login', none.face('rv').slice(-200));
check(calls.length === c0, 'sem token não chama a API');
none.stop();
check(fs.existsSync(path.join(pluginDir('github.deckplugin'), 'config.json')) === false, 'o teste não grava na pasta do repositório');

server.close(); server.closeAllConnections(); fs.rmSync(tmp, { recursive: true, force: true });
finish();
