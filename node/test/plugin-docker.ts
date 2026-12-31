// Plugin "Docker e portas": host de plugins falso + um docker FALSO (script Node) + portas temporárias. Nada fala com o Docker real.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fakeHost, checkPackage, check, finish, until, sleep, pluginDir } from './plugin-fake-host.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-docker-test-'));
const fake = path.join(tmp, 'docker.mjs'), data = path.join(tmp, 'state.json'), log = path.join(tmp, 'calls.log');
// ps lê o estado do arquivo; start/stop/unpause o alteram; events repassa o que o teste acrescenta em events.log
fs.writeFileSync(fake, `import fs from 'node:fs'; import path from 'node:path';
const dir = ${JSON.stringify(tmp)}, args = process.argv.slice(2), file = path.join(dir, 'state.json'), ev = path.join(dir, 'events.log');
const st = JSON.parse(fs.readFileSync(file, 'utf8'));
if (args[0] !== 'events') fs.appendFileSync(path.join(dir, 'calls.log'), JSON.stringify(args) + '\\n');
if (st.daemon === 'off') { console.error('Cannot connect to the Docker daemon at unix:///var/run/docker.sock'); process.exit(1); }
if (st.daemon === 'denied') { console.error('permission denied while trying to connect to the Docker daemon socket'); process.exit(1); }
if (args[0] === 'ps') for (const c of st.containers) console.log([c.id, c.name, c.state, c.status, c.project || '', c.oneoff ? 'True' : ''].join('\\t'));
else if (args[0] === 'events') {
  let seen = fs.existsSync(ev) ? fs.statSync(ev).size : 0;
  setInterval(() => {
    if (JSON.parse(fs.readFileSync(file, 'utf8')).daemon === 'off' || !fs.existsSync(dir)) process.exit(1);
    const all = fs.existsSync(ev) ? fs.readFileSync(ev, 'utf8') : '';
    if (all.length > seen) { process.stdout.write(all.slice(seen)); seen = all.length; }
  }, 30);
} else {
  if (st.fail) { console.error('Error response from daemon: falha de teste'); process.exit(1); }
  setTimeout(() => {
    for (const c of st.containers) if (args.slice(1).includes(c.id)) { c.state = args[0] === 'stop' ? 'exited' : 'running'; c.status = args[0] === 'stop' ? 'Exited (0) 1 second ago' : 'Up 1 second'; }
    fs.writeFileSync(file, JSON.stringify(st)); fs.appendFileSync(ev, args[0] + '\\n');
  }, st.slow || 0);
}
`);
type C = { id: string; name: string; state: string; status: string; project?: string; oneoff?: boolean };
const up = 'Up 2 hours', down = 'Exited (0) 3 days ago';
const box = (n: number, name: string, state: string, status: string, project?: string): C => ({ id: String(n).repeat(64), name, state, status, project });
let world: { daemon?: string; fail?: boolean; slow?: number; containers: C[] } = { containers: [
  box(1, 'web', 'exited', down), box(2, 'db', 'running', 'Up 2 hours (healthy)'), box(3, 'loja-api-1', 'running', up, 'loja'), box(4, 'loja-db-1', 'exited', down, 'loja'), box(5, 'outro', 'running', up),
] };
const write = () => fs.writeFileSync(data, JSON.stringify(world));
/** Muda o mundo "por fora" (como alguém no terminal) e, se pedido, avisa pelo docker events. */
const change = (fn: (w: typeof world) => void, event = '') => { world = JSON.parse(fs.readFileSync(data, 'utf8')); fn(world); write(); if (event) fs.appendFileSync(path.join(tmp, 'events.log'), event + '\n'); };
const get = (name: string) => world.containers.find((c) => c.name === name)!;
write();
const calls = (): string[][] => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const acted = () => calls().filter((a) => a[0] !== 'ps');

console.log('== pacote');
checkPackage('docker.deckplugin');

console.log('== onde o docker é procurado');
const { dockerCandidates, parsePs, summary } = await import(pathToFileURL(path.join(pluginDir('docker.deckplugin'), 'plugin', 'docker.mjs')).href);
const mac = dockerCandidates('darwin', { PATH: '/usr/bin:relativo' }, '/Users/x');
check(mac.includes('/usr/local/bin/docker') && mac.includes('/opt/homebrew/bin/docker') && mac.every((f: string) => f.startsWith('/')), 'macOS: caminhos completos, mesmo com PATH mínimo');
check(dockerCandidates('linux', {}, '/home/x').includes('/usr/bin/docker'), 'Linux: /usr/bin/docker');
check(dockerCandidates('win32', { ProgramFiles: 'C:\\Program Files', Path: 'C:\\bin' }, 'C:\\Users\\x').includes('C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe'), 'Windows: Docker Desktop');
const parsed = parsePs('abcdef123456\tapi\trunning\tUp 1 hour (unhealthy)\tloja\t\r\nabcdef123457\tjob\texited\tExited (0)\tloja\tTrue\nlixo\n');
check(parsed.length === 2 && parsed[0].health === 'unhealthy' && parsed[1].project === '', 'lê a saída do ps (CRLF, healthcheck, contêiner avulso fora do projeto)');
check(summary([]).state === 'missing' && summary([{ state: 'running', health: '' }, { state: 'exited' }]).state === 'partial' && summary([{ state: 'paused' }]).state === 'paused', 'estado de um grupo');

const env = { DECK_DOCKER: fake, DECK_PORT_CHECK_MS: '150' };
const host = await fakeHost('docker.deckplugin', { env });
const toast = (re: RegExp) => until(() => host.got.find((m) => m.type === 'toast' && re.test(m.message)));
const sees = (id: string, re: RegExp, ms = 6000) => until(() => re.test(host.face(id)), ms);

console.log('== estado ao vivo');
host.add('container', 'web', { target: 'c:web' }, '0_0');
host.add('container', 'db', { target: 'c:db' }, '1_0');
host.add('container', 'loja', { target: 'p:loja' }, '2_0');
host.add('container', 'nada', {}, '3_0');
check(!!(await sees('web', />PARADO</)) && !!(await sees('db', />RODANDO</)) && !!(await sees('loja', />1\/2</)), 'parado, rodando e parte do projeto', host.face('loja'));
check(/ESCOLHA/.test(host.face('nada')), 'sem escolha: pede para escolher');
await sleep(200);
change((w) => { w.containers.find((c) => c.name === 'db')!.status = 'Up 2 hours (unhealthy)'; }, 'health_status: unhealthy');
check(!!(await sees('db', /COM FALHA/)), 'healthcheck falhando chega pelo docker events', host.face('db'));
const before = calls().length;
fs.appendFileSync(path.join(tmp, 'events.log'), 'exec_start: sh -c check\nexec_die\n'); await sleep(600);
check(calls().length === before, 'eventos exec_* do healthcheck não releem a lista');

console.log('== iniciar e parar');
host.clear(); host.press('web');
check(!!(await toast(/Iniciando web/)) && !!(await sees('web', />RODANDO</)), 'um toque inicia o parado');
check(JSON.stringify(acted()) === JSON.stringify([['start', '1'.repeat(64)]]), 'start só no ID escolhido', JSON.stringify(acted()));
fs.rmSync(log, { force: true }); host.clear(); host.press('web');
check(!!(await toast(/Toque de novo/)) && !!(await sees('web', /PARAR\?/)), 'rodando: o primeiro toque só pede confirmação');
await sleep(5400);
check(acted().length === 0 && />RODANDO</.test(host.face('web')), 'sem o segundo toque, nada acontece e o pedido expira');
host.press('web'); await sleep(50); host.press('web'); await sleep(400);
check(acted().length === 0, 'toque repetido em menos de 250 ms é ignorado (repique)');
host.press('web');
check(!!(await sees('web', />PARADO</)), 'o segundo toque para');
check(JSON.stringify(acted()) === JSON.stringify([['stop', '1'.repeat(64)]]), 'stop só no ID escolhido', JSON.stringify(acted()));

fs.rmSync(log, { force: true });
host.press('db'); await sleep(400); host.send({ type: 'button.active', ...host.buttons.get('db'), active: false }); host.send({ type: 'button.active', ...host.buttons.get('db'), active: true }); host.press('db'); await sleep(500);
check(acted().length === 0, 'trocar de página cancela a confirmação');
await sleep(5200);
host.press('db'); await sleep(400); change((w) => { const c = w.containers.find((x) => x.name === 'db')!; c.state = 'exited'; c.status = down; }, 'die'); await sleep(700); host.clear(); host.press('db');
check(!!(await toast(/já está parado/)) && acted().length === 0, 'parou por fora durante a confirmação: o segundo toque não inicia');

console.log('== projeto Compose');
fs.rmSync(log, { force: true });
host.press('loja'); await sleep(400); host.press('loja');
check(!!(await sees('loja', />PARADO</)), 'projeto com parte rodando: dois toques param', host.face('loja'));
check(JSON.stringify(acted()) === JSON.stringify([['stop', '3'.repeat(64)]]), 'stop só nos contêineres do projeto que rodavam', JSON.stringify(acted()));
fs.rmSync(log, { force: true }); host.press('loja');
check(!!(await sees('loja', />RODANDO</)), 'tudo parado: um toque inicia o projeto');
check(JSON.stringify(acted()) === JSON.stringify([['start', '3'.repeat(64), '4'.repeat(64)]]), 'start nos dois do projeto e só neles', JSON.stringify(acted()));
world = JSON.parse(fs.readFileSync(data, 'utf8'));
check(get('outro').state === 'running' && get('web').state === 'exited', 'os outros contêineres ficaram como estavam');

console.log('== ocupado e falha');
change((w) => { w.slow = 900; }); fs.rmSync(log, { force: true }); host.clear(); host.press('web');
check(!!(await sees('web', /INICIANDO/)), 'mostra que está iniciando');
host.press('web'); check(!!(await toast(/Aguarde/)), 'toque durante a operação não repete o comando');
await sees('web', />RODANDO</);
check(acted().length === 1, 'um único start');
change((w) => { w.slow = 0; w.fail = true; }); host.clear(); host.press('web'); await sleep(400); host.press('web');
check(!!(await sees('web', /FALHOU/)) && !!host.got.find((m) => m.type === 'button.alert' && m.id === 'web'), 'erro do Docker aparece na tecla');
change((w) => { w.fail = false; });

console.log('== lista (knob e tecla)');
change((w) => { const c = w.containers.find((x) => x.name === 'loja-db-1')!; c.state = 'exited'; c.status = down; }, 'die');
host.add('list', 'knob', {}, 'i_3'); host.buttons.get('knob').controller = 'Encoder';
host.send({ type: 'button.add', ...host.buttons.get('knob'), id: 'knob', settings: {} });
check(!!(await sees('knob', />1\/5</)) && />db</.test(host.face('knob')), 'começa no primeiro, em ordem alfabética', host.face('knob'));
fs.rmSync(log, { force: true });
host.rotate('knob', 1); check(!!(await sees('knob', />2\/5</)), 'girar avança');
host.rotate('knob', -2); check(!!(await sees('knob', />5\/5</)), 'girar para trás dá a volta');
host.press('knob'); check(!!(await sees('knob', />1\/5</)) && />PARADO</.test(host.face('knob')), 'apertar pula para o próximo com problema ou parado', host.face('knob'));
host.add('list', 'tecla', { list: 'projects' }, '0_1');
check(!!(await sees('tecla', />loja</)) && />1\/1</.test(host.face('tecla')), 'lista de projetos na tecla');
host.add('list', 'tecla2', {}, '1_1'); await sees('tecla2', />1\/5</); host.press('tecla2');
check(!!(await sees('tecla2', />2\/5</)), 'sem knob: o toque passa para o próximo');
check(acted().length === 0, 'a lista nunca inicia nem para');

console.log('== tela de configuração');
host.clear(); host.ui('web', { type: 'hello' });
const ui: any = await until(() => host.got.find((m) => m.type === 'ui.send'));
check(ui?.payload.docker === 'on' && ui.payload.containers.includes('web') && ui.payload.projects.join() === 'loja', 'a tela recebe contêineres e projetos');

console.log('== Docker parado, sem permissão e de volta');
change((w) => { w.daemon = 'off'; });
check(!!(await sees('db', /Docker|DOCKER/)) && !!(await sees('db', />PARADO</, 8000)) && />DOCKER</.test(host.face('db')), 'Docker parado: a tecla avisa', host.face('db'));
host.clear(); fs.rmSync(log, { force: true }); host.press('web');
check(!!(await toast(/Docker está parado/)) && acted().length === 0, 'o toque explica e não tenta nada');
change((w) => { w.daemon = 'denied'; });
check(!!(await sees('db', /SEM ACESSO/, 9000)), 'sem permissão: mensagem própria');
change((w) => { w.daemon = ''; });
check(!!(await sees('web', />RODANDO</, 9000)), 'Docker de volta: o estado reaparece sozinho');

console.log('== portas');
const server = net.createServer((s) => s.end());
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as net.AddressInfo).port;
host.add('port', 'p', { port }, '2_1');
check(!!(await sees('p', />NO AR</)), 'porta atendendo: no ar', host.face('p'));
host.clear(); await new Promise((r) => server.close(r));
check(!!(await sees('p', />CAIU</)) && !!(await toast(/caiu/)) && !!host.got.find((m) => m.type === 'button.alert' && m.id === 'p'), 'porta caiu: alerta');
await sleep(3300);
check(/>CAIU</.test(host.face('p')) && /fill="#f87171"/.test(host.face('p')), 'continua marcado depois de piscar');
host.press('p'); check(!!(await sees('p', />FORA</)) && !!(await toast(/fora do ar/)), 'o toque dá o aviso como visto');
await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
check(!!(await sees('p', />NO AR</)), 'porta de volta: no ar');
host.add('port', 'sem', {}, '3_1');
check(!!(await sees('sem', /PORTA\?/)), 'sem número: pede a porta');
server.close();
host.stop();

console.log('== sem Docker instalado');
const none = await fakeHost('docker.deckplugin', { env: { DECK_DOCKER: path.join(tmp, 'nao-existe') } });
none.add('container', 'x', { target: 'c:web' });
check(!!(await until(() => /SEM DOCKER/.test(none.face('x')))), 'mensagem clara: sem Docker', none.face('x'));
none.press('x');
check(!!(await until(() => none.got.find((m) => m.type === 'toast' && /não encontrado/.test(m.message)))), 'o toque explica');
none.stop();

await sleep(300);
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
finish();
