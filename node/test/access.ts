// Acesso local por conta (src/access.ts): leitura de /proc/net/tcp e do lsof, a identificação REAL deste sistema (Linux, macOS, Windows),
// e as rotas do servidor e o WebSocket dos plugins com a identificação simulada (só por parâmetro: não existe no servidor de verdade).
//   node test/access.ts
import assert from 'node:assert';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'acesso-'));
const PORT = 8873, WS_PORT = 3973;
Object.assign(process.env, { DECK_DATA: DIR, DECK_CACHE: path.join(DIR, 'cache'), DECK_PLUGINS_DIR: path.join(DIR, 'plugins'), DECK_PORT: String(PORT), DECK_PLUGIN_PORT: String(WS_PORT),
  DECK_NOMDNS: '1', DECK_DRYRUN: '1', DECK_NORES: '1' });
const { createAccess, linuxVerdicts, lsofVerdicts, ownerUids, isThisMachine, parseProcNet, selfTest, systemLookup, peerOf } = await import('../src/access.ts');
const { createServer } = await import('../src/server.ts');
const { Store } = await import('../src/config.ts');
const { PluginHost } = await import('../src/plugins.ts');
const { commandsAllowed } = await import('../src/command.ts');
const { WebSocket } = await import('ws');
type Verdict = 'same' | 'other' | 'unknown';

let ok = 0;
const test = async (name: string, f: () => void | Promise<void>) => { try { await f(); ok++; } catch (e) { console.error(`FALHOU: ${name}`); throw e; } };

// ---------- leitura das saídas do sistema ----------
const me = new Set([1000]);
const peer = { address: '127.0.0.1', port: 0xC350, localAddress: '127.0.0.1', localPort: 0x223D };
const le = os.endianness() === 'LE';
const v4 = le ? '0100007F' : '7F000001';
const mapped = le ? `0000000000000000FFFF0000${v4}` : `00000000000000000000FFFF${v4}`;
const v6one = le ? '00000000000000000000000001000000' : '00000000000000000000000000000001';
const row = (local: string, remote: string, st: string, uid: number, inode = 99) => `   1: ${local} ${remote} ${st} 00000000:00000000 00:00000000 00000000  ${uid}        0 ${inode} 1 0 20 4 30 10 -1`;

await test('/proc: dono do socket do CLIENTE (e não o do servidor)', () => {
  const t = ['  sl  local_address rem_address   st', row(`${v4}:223D`, `${v4}:C350`, '01', 1000), row(`${v4}:C350`, `${v4}:223D`, '01', 1001)].join('\n');
  assert.deepStrictEqual(linuxVerdicts(t, [peer], me), ['other']);
  assert.deepStrictEqual(linuxVerdicts(t, [peer], new Set([1001])), ['same']);
});
await test('/proc: IPv4 mapeado em tcp6 e IPv6', () => {
  assert.deepStrictEqual(linuxVerdicts(row(`${mapped}:C350`, `${mapped}:223D`, '01', 1000), [peer], me), ['same']);
  assert.deepStrictEqual(linuxVerdicts(row(`${mapped}:C350`, `${mapped}:223D`, '01', 1000), [{ ...peer, address: '::ffff:127.0.0.1', localAddress: '::ffff:127.0.0.1' }], me), ['same']);
  assert.deepStrictEqual(linuxVerdicts(row(`${v6one}:C350`, `${v6one}:223D`, '01', 1000), [{ ...peer, address: '::1', localAddress: '::1' }], me), ['same']);
});
await test('/proc: socket fechado (TIME_WAIT, sem inode) ou de outra porta não vale', () => {
  assert.deepStrictEqual(linuxVerdicts(row(`${v4}:C350`, `${v4}:223D`, '06', 0, 0), [peer], new Set([0])), ['unknown']);
  assert.deepStrictEqual(linuxVerdicts(row(`${v4}:C350`, `${v4}:223D`, '01', 0, 0), [peer], new Set([0])), ['unknown']);
  assert.deepStrictEqual(linuxVerdicts(row(`${v4}:C351`, `${v4}:223D`, '01', 1000), [peer], me), ['unknown']);
  assert.strictEqual(parseProcNet('lixo\n\n').length, 0);
});
const C = '127.0.0.1:50000', S = '127.0.0.1:8765';
await test('lsof: o cliente aparece (mesma conta), só o nosso lado aparece (outra), nada (desconhecido)', () => {
  const p = [{ ...peer, port: 50000, localPort: 8765 }], owners = new Set([501]);
  assert.deepStrictEqual(lsofVerdicts(`p1\nu501\nf3\nn${S}->${C}\np2\nu501\nf9\nn${C}->${S}\n`, p, owners), ['same']);
  assert.deepStrictEqual(lsofVerdicts(`p1\nu501\nf3\nn${S}->${C}\n`, p, owners), ['other']);
  assert.deepStrictEqual(lsofVerdicts(`p1\nu0\nf3\nn${S}->${C}\np2\nu502\nf9\nn${C}->${S}\n`, p, new Set([0, 501])), ['other']);   // rodando como root o lsof vê todos
  assert.deepStrictEqual(lsofVerdicts('', p, owners), ['unknown']);
  assert.deepStrictEqual(lsofVerdicts(`p1\nu501\nf3\nn[::1]:50000->[::1]:8765\n`, [{ address: '::1', port: 50000, localAddress: '::1', localPort: 8765 }], owners), ['same']);
});
await test('contas donas: a própria; como root, quem chamou o sudo; root sem sudo não identifica', () => {
  assert.deepStrictEqual(ownerUids(501, {}), new Set([501]));
  assert.deepStrictEqual(ownerUids(0, { SUDO_UID: '1000' }), new Set([0, 1000]));
  assert.strictEqual(ownerUids(0, {}), null);
});

// ---------- a identificação real deste sistema ----------
const canIdentify = process.platform === 'win32' || ownerUids() !== null;
await test('real: outro processo desta conta é reconhecido', async () => {
  assert.strictEqual(await selfTest(), canIdentify);
});
await test('real: conexão IPv4 e IPv6 deste processo', async () => {
  for (const host of ['127.0.0.1', '::1']) {
    const srv = net.createServer(); const got = new Promise<net.Socket>((r) => srv.once('connection', r));
    const up = await new Promise<boolean>((r) => { srv.once('error', () => r(false)); srv.listen(0, host, () => r(true)); });
    if (!up) continue;   // máquina sem IPv6
    const c = net.connect((srv.address() as net.AddressInfo).port, host); const s = await got;
    assert.deepStrictEqual(await systemLookup([peerOf(s)!]), [canIdentify ? 'same' : 'unknown'], host);
    c.destroy(); s.destroy(); srv.close();
  }
});

// ---------- servidor com a identificação simulada ----------
let verdict: Verdict = 'same', works = true, lookups = 0, slow = 0;
const access = createAccess({ lookup: async (p) => { lookups++; if (slow) await new Promise((r) => setTimeout(r, slow)); return p.map(() => verdict); }, test: async () => works, retryMs: 0 });
const KEY = fs.readFileSync(path.join(DIR, 'owner-key'), 'utf8');
await test('chave criada só para a conta', () => {
  assert.ok(KEY.length >= 20);
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(path.join(DIR, 'owner-key')).mode & 0o777, 0o600);
});
fs.mkdirSync(path.join(DIR, 'uploads'), { recursive: true });
const store = new Store();
const host = new PluginHost(store, null, access);
assert.ok(await host.start(), 'porta de plugins ocupada');
const server = createServer(store, host, null, undefined, { access });
await new Promise<void>((r) => server.listen(PORT, '0.0.0.0', r));
const token = fs.readFileSync(path.join(DIR, 'token'), 'utf8'), apiKey = fs.readFileSync(path.join(DIR, 'api-key'), 'utf8'), notifyKey = fs.readFileSync(path.join(DIR, 'notify-key'), 'utf8');

type Res = { status: number; headers: http.IncomingHttpHeaders; text: string };
function req(method: string, p: string, o: { headers?: Record<string, string>; body?: string; agent?: http.Agent; ip?: string; from?: string } = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: o.ip ?? '127.0.0.1', ...(o.from ? { localAddress: o.from } : {}), port: PORT, method, path: p, agent: o.agent ?? false, headers: { ...(o.body ? { 'Content-Type': 'application/json' } : {}), ...o.headers, ...(o.body !== undefined ? { 'Content-Length': String(Buffer.byteLength(o.body)) } : {}) } }, (res) => {
      let text = ''; res.on('data', (c) => (text += c)); res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, text }));
    });
    r.on('error', reject); r.end(o.body);
  });
}
const ORIGIN = `http://localhost:${PORT}`;
const pid = store.cfg.pages[0]!.id;
const LOCAL: [string, string, string?][] = [
  ['GET', '/api/config'], ['GET', '/api/status'], ['GET', '/api/settings'], ['GET', '/api/backup?secrets=1'], ['GET', '/api/notify/token'], ['GET', '/api/plugins'], ['GET', '/api/devices'],
  ['GET', '/api/profiles'], ['GET', '/api/commands'], ['GET', `/api/preview/${pid}/0.png`], ['GET', '/api/copy'], ['GET', '/api/notifications'], ['GET', '/n4.js'], ['GET', '/api/config?dev=n4'],
  ['POST', '/api/commands', '{"allow":true}'], ['POST', '/api/plugins/import', '{"path":"/nao/existe"}'], ['POST', '/api/plugins/install-url', '{"url":"a/b"}'], ['POST', '/api/plugins/dev', '{"watch":true}'],
  ['POST', '/api/pairing/start'], ['POST', '/api/token/reset'], ['POST', `/api/test/${pid}/0`], ['POST', '/api/backup', '{}'], ['POST', '/api/display', '{"op":"off"}'],
  ['PUT', `/api/button/${pid}/0`, '{"label":"x"}'], ['PUT', '/api/settings', '{"cols":3}'], ['DELETE', `/api/page/${pid}`], ['DELETE', '/api/plugins/x'],
];
const snapshot = () => JSON.stringify([store.cfg, store.settings, commandsAllowed()]) + fs.readFileSync(path.join(DIR, 'token'), 'utf8');

await test('conta dona: tudo como antes, com a conexão reaproveitada (uma consulta só)', async () => {
  verdict = 'same'; lookups = 0;
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  for (const p of ['/', '/api/config', '/api/status', '/api/config', '/api/settings']) { const r = await req('GET', p, { agent }); assert.strictEqual(r.status, 200, p); assert.strictEqual(r.headers.connection, 'keep-alive'); }
  assert.strictEqual(lookups, 1);
  assert.strictEqual(JSON.parse((await req('GET', '/api/status', { agent })).text).openToLocalUsers, undefined);
  agent.destroy();
});
await test('pedidos simultâneos são consultados em lote', async () => {
  lookups = 0; slow = 50;
  const all = await Promise.all(Array.from({ length: 20 }, () => req('GET', '/api/status')));
  assert.ok(all.every((r) => r.status === 200)); assert.ok(lookups < 20, `${lookups} consultas`);
  slow = 0;
});
await test('site de outra origem é recusado antes de qualquer consulta', async () => {
  lookups = 0;
  assert.strictEqual((await req('GET', '/api/config', { headers: { Origin: 'http://exemplo.test' } })).status, 403);
  assert.strictEqual((await req('GET', '/api/config', { headers: { Host: 'exemplo.test' } })).status, 403);
  assert.strictEqual(lookups, 0);
});
await test('outra conta: nenhuma rota local responde nem muda nada', async () => {
  verdict = 'other'; const before = snapshot();
  for (const [m, p, body] of LOCAL) {
    const r = await req(m, p, { ...(body !== undefined ? { body } : {}), headers: { Origin: ORIGIN } });
    assert.strictEqual(r.status, 403, `${m} ${p} -> ${r.status}`);
    for (const secret of [token, notifyKey, apiKey, KEY]) assert.ok(!r.text.includes(secret), p);
  }
  const home = await req('GET', '/');
  assert.strictEqual(home.status, 403); assert.match(home.text, /action="\/api\/owner-key"/); assert.ok(!home.text.includes(KEY));
  assert.strictEqual(snapshot(), before);
});
await test('outra conta com a chave no cabeçalho: entra; chave errada não', async () => {
  assert.strictEqual((await req('GET', '/api/config', { headers: { 'X-Deck-Owner': KEY } })).status, 200);
  assert.strictEqual((await req('GET', '/api/config', { headers: { 'X-Deck-Owner': KEY.slice(1) + 'x' } })).status, 403);
  assert.strictEqual((await req('GET', '/api/config', { headers: { 'X-Deck-Owner': apiKey } })).status, 403);   // a chave da API /api/v1 não vale aqui
  assert.strictEqual((await req('GET', '/api/config', { headers: { 'X-Deck': 'x'.repeat(32) } })).status, 403);
});
await test('chave digitada no navegador vira cookie', async () => {
  const form = { 'Content-Type': 'application/x-www-form-urlencoded', Origin: ORIGIN };
  const bad = await req('POST', '/api/owner-key', { body: 'key=errada', headers: form });
  assert.strictEqual(bad.status, 401); assert.strictEqual(bad.headers['set-cookie'], undefined);
  assert.strictEqual((await req('POST', '/api/owner-key', { body: `key=${KEY}`, headers: { ...form, Origin: 'http://exemplo.test' } })).status, 403);
  const r = await req('POST', '/api/owner-key', { body: `key=${KEY}`, headers: form });
  assert.strictEqual(r.status, 303); assert.strictEqual(r.headers.location, '/');
  const set = r.headers['set-cookie']![0]!; assert.match(set, /HttpOnly; SameSite=Strict/); assert.ok(!set.includes(KEY));
  assert.strictEqual((await req('GET', '/api/config', { headers: { Cookie: `a=1; ${set.split(';')[0]}` } })).status, 200);
  assert.strictEqual((await req('GET', '/api/config', { headers: { Cookie: `deck_owner_${PORT}=nada` } })).status, 403);
});
await test('placa (token), extensão (token próprio) e /api/v1 não mudam, sem consulta', async () => {
  lookups = 0;
  const deck = await req('GET', '/api/deck', { headers: { 'X-Deck': token, 'User-Agent': 'StreamDeckESP' } });
  assert.strictEqual(deck.status, 200); assert.strictEqual(deck.headers.connection, 'close');
  assert.strictEqual((await req('POST', '/api/notify', { body: '{"title":"oi"}', headers: { 'X-Deck-Notify': notifyKey } })).status, 200);
  assert.strictEqual((await req('GET', '/api/v1/status', { headers: { Authorization: `Bearer ${apiKey}` } })).status, 200);
  assert.strictEqual(lookups, 0);
});
await test('pareamento pedido deste computador por outra conta: recusado, e a janela segue aberta', async () => {
  const board = { 'User-Agent': 'StreamDeckESP' };
  assert.strictEqual((await req('POST', '/api/pairing/start', { headers: { 'X-Deck-Owner': KEY } })).status, 200);
  const no = await req('POST', '/api/pair', { headers: board, body: '' });
  assert.strictEqual(no.status, 403); assert.ok(!no.text.includes(token));
  verdict = 'same';
  const yes = await req('POST', '/api/pair', { headers: board, body: '' });
  assert.strictEqual(yes.status, 200); assert.strictEqual(JSON.parse(yes.text).token, token);
});
const wsTry = (headers: Record<string, string> = {}, origin?: string) => new Promise<boolean>((resolve) => {
  const ws = new WebSocket(`ws://127.0.0.1:${WS_PORT}`, { headers, ...(origin ? { origin } : {}) });
  ws.on('open', () => { ws.close(); resolve(true); }); ws.on('error', () => resolve(false));
});
await test('o que conta como "este computador": toda a faixa de loopback e todo endereço das interfaces; a placa na rede, não', () => {
  const nic = (address: string, internal = false) => ({ address, internal }) as os.NetworkInterfaceInfo;
  const ifaces = { lo0: [nic('127.0.0.1', true), nic('::1', true), nic('fe80::1%lo0', true)], en0: [nic('192.168.1.20'), nic('169.254.7.9'), nic('fe80::abcd')], vm: [nic('172.17.0.1')] };
  for (const a of ['127.0.0.1', '127.0.0.2', '127.255.255.254', '::ffff:127.1.2.3', '::1', '192.168.1.20', '::ffff:192.168.1.20', '169.254.7.9', 'fe80::1', 'FE80::ABCD%en0', '172.17.0.1']) assert.ok(isThisMachine(a, ifaces), a);
  for (const a of ['192.168.1.50', '::ffff:192.168.1.50', '169.254.7.10', '172.17.0.2', '10.0.0.1', '']) assert.ok(!isThisMachine(a, ifaces), a);
});
// no macOS só o 127.0.0.1 existe na interface de loopback; o Linux (também no contêiner, com outro usuário de verdade) e o Windows aceitam a faixa toda
if (process.platform !== 'darwin') await test('pareamento saindo por outro endereço de loopback: também só a conta dona', async () => {
  const board = { 'User-Agent': 'StreamDeckESP' };
  verdict = 'same'; assert.strictEqual((await req('POST', '/api/pairing/start', { headers: { 'X-Deck-Owner': KEY } })).status, 200);
  verdict = 'other';
  const no = await req('POST', '/api/pair', { headers: board, body: '', from: '127.0.0.2' });
  assert.strictEqual(no.status, 403); assert.ok(!no.text.includes(token));
  verdict = 'same';
  assert.strictEqual((await req('POST', '/api/pair', { headers: board, body: '', from: '127.0.0.2' })).status, 200);
});
await test('WebSocket dos plugins: conta dona e chave entram; outra conta e outra origem não', async () => {
  verdict = 'same'; assert.strictEqual(await wsTry(), true); assert.strictEqual(await wsTry({}, ORIGIN), true);
  assert.strictEqual(await wsTry({}, 'http://exemplo.test'), false);
  verdict = 'other'; assert.strictEqual(await wsTry(), false); assert.strictEqual(await wsTry({ 'X-Deck-Owner': KEY }), true);
});
await test('não identificado, com a identificação funcionando: recusa', async () => {
  verdict = 'unknown'; works = false;
  const a = createAccess({ lookup: async (p) => p.map(() => 'unknown' as const), test: async () => true });
  const sock = { remoteAddress: '127.0.0.1', remotePort: 1, localAddress: '127.0.0.1', localPort: 2 } as net.Socket;
  assert.strictEqual(await a.allowed(sock, {}), false); assert.strictEqual(a.open(), false);
});
await test('identificação que não funciona aqui: não tranca o dono (e avisa); voltando a funcionar, fecha', async () => {
  verdict = 'unknown'; works = false;
  assert.strictEqual((await req('GET', '/api/config')).status, 200);
  assert.strictEqual(access.open(), true);
  assert.strictEqual(JSON.parse((await req('GET', '/api/status')).text).openToLocalUsers, true);
  lookups = 0; slow = 60_000;   // consulta travada: no modo aberto ninguém espera por ela
  assert.strictEqual((await req('GET', '/api/config')).status, 200); assert.strictEqual(lookups, 0);
  slow = 0; works = true;
  await req('GET', '/api/config');   // este ainda passa e dispara a prova por trás
  assert.strictEqual(await access.warm(), true);
  assert.strictEqual((await req('GET', '/api/config')).status, 403); assert.strictEqual(access.open(), false);
  works = false; assert.strictEqual((await req('GET', '/api/config')).status, 403);   // depois de funcionar uma vez, não reabre
});
await test('a consulta que falha conta como não identificado', async () => {
  const a = createAccess({ lookup: async () => { throw new Error('x'); }, test: async () => true });
  assert.strictEqual(await a.allowed({ remoteAddress: '127.0.0.1', remotePort: 1, localAddress: '127.0.0.1', localPort: 2 } as net.Socket, {}), false);
});

// ---------- servidor com a identificação real ----------
await test('real: o servidor atende a própria conta e não fica aberto', async () => {
  const real = createAccess();
  const s = createServer(store, null, null, undefined, { access: real });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const port = (s.address() as net.AddressInfo).port;
  const r = await fetch(`http://127.0.0.1:${port}/api/config`, { headers: { Host: 'localhost' } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(await real.warm(), canIdentify); assert.strictEqual(real.open(), !canIdentify);
  s.close(); s.closeAllConnections();
});

host.stop(); server.close(); server.closeAllConnections();
fs.rmSync(DIR, { recursive: true, force: true });
console.log(`access: ${ok} testes ok${canIdentify ? '' : ' (rodando como root sem sudo: sem identificação real)'}`);
process.exit(0);
