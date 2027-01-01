// Controle LOCAL do plugin Casa Inteligente (Tuya): protocolo (vetores fixos), conexão com um aparelho FALSO e o plugin inteiro.
// Tudo em 127.0.0.1: nada de broadcast nem das portas 6666/6667/7000, nada de rede externa, aparelho ou conta. Uso: npm run test:plugin-tuya
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { check, finish, until, sleep, fakeHost, pluginDir } from './plugin-fake-host.ts';
import * as V from './tuya-local-vectors.ts';
import { startSim, broadcast, sendUdp, discoveryResponder, freeUdpPort, freeTcpPort } from './tuya-local-sim.ts';

// Trava de segurança: a partir daqui o plugin só enxerga 127.0.0.1.
process.env.DECK_TUYA_LAN = '127.0.0.1:1,0,0';

const load = (f: string) => import(pathToFileURL(path.join(pluginDir('casa-inteligente-tuya.deckplugin'), 'plugin', f)).href);
const P = await load('local-protocol.mjs'), { LocalDevice, lanMode, allowedHost, isPrivateIp } = await load('local-device.mjs');
const B = await load('backend.mjs'), D = await load('devices.mjs');
const { CMD } = P;
const hex = (a: Buffer, b: Buffer) => a.equals(b);

console.log('\n== vetores fixos (tinytuya/tuyapi, via open-tuya)');
{
  const key = V.LOCAL_KEY, ctl = JSON.parse(V.CONTROL_PLAINTEXT);
  check(hex(P.encode55({ seq: 2, cmd: CMD.CONTROL, payload: P.encodePayload('3.3', CMD.CONTROL, ctl, key) }), V.V33_CONTROL), '3.3: CONTROL igual byte a byte');
  const st33 = P.decodeFrame(V.V33_STATUS, {});
  check(JSON.stringify(P.decodePayload('3.3', st33.payload, key).json) === V.STATUS_PLAINTEXT, '3.3: lê STATUS');
  check(hex(P.encode55({ seq: 1, cmd: CMD.NEG_START, payload: P.ecbEncrypt(key, V.LOCAL_NONCE), hmacKey: key }), V.V34_SESSION_KEY_START), '3.4: início da negociação');
  check(hex(P.encode55({ seq: 3, cmd: CMD.CONTROL_NEW, payload: P.encodePayload('3.4', CMD.CONTROL_NEW, JSON.parse(V.V34_CONTROL_NEW_PLAINTEXT), key), hmacKey: key }), V.V34_CONTROL_NEW), '3.4: CONTROL_NEW');
  const st34 = P.decodeFrame(V.V34_STATUS, { key, hmacKey: key });
  check(st34.cmd === CMD.STATUS && st34.retcode === 0 && JSON.stringify(P.decodePayload('3.4', st34.payload, key).json) === V.STATUS_PLAINTEXT, '3.4: lê STATUS');
  check(hex(P.ecbDecrypt(key, P.decodeFrame(V.V34_SESSION_KEY_RESPONSE, { key, hmacKey: key }).payload), V.SESSION_KEY_RESPONSE), '3.4: resposta da negociação');
  check(hex(P.sessionKey('3.4', key, V.LOCAL_NONCE, V.REMOTE_NONCE), V.V34_SESSION_KEY) && hex(P.sessionKey('3.5', key, V.LOCAL_NONCE, V.REMOTE_NONCE), V.V35_SESSION_KEY), 'chaves de sessão 3.4 e 3.5');
  check(hex(P.hmac(key, V.REMOTE_NONCE), V.SESSION_KEY_FINISH), 'fim da negociação');
  check(hex(P.encode66({ seq: 1, cmd: CMD.NEG_START, payload: V.LOCAL_NONCE, key, iv: V.V35_IV }), V.V35_SESSION_KEY_START), '3.5: início da negociação');
  check(hex(P.decodeFrame(V.V35_SESSION_KEY_RESPONSE, { key }).payload, V.SESSION_KEY_RESPONSE), '3.5: resposta da negociação');
  const st35 = P.decodeFrame(V.V35_STATUS, { key: V.V35_SESSION_KEY });
  check(st35.retcode === 0 && JSON.stringify(P.decodePayload('3.5', st35.payload, V.V35_SESSION_KEY).json) === V.STATUS_PLAINTEXT, '3.5: lê STATUS');
  check(hex(P.encode66({ seq: 3, cmd: CMD.HEART_BEAT, payload: Buffer.alloc(0), key: V.V35_SESSION_KEY, iv: V.V35_IV }), V.V35_HEART_BEAT), '3.5: heartbeat');
  check(hex(P.discoveryRequest(V.DISCOVERY_REQUEST_IP, V.DISCOVERY_REQUEST_IV), V.DISCOVERY_REQUEST), 'pedido de descoberta da 3.5');
}

console.log('\n== quadros, erros e endereços');
{
  const fails = (fn: () => unknown) => { try { fn(); return ''; } catch (e: any) { return e.code as string; } };
  const two = Buffer.concat([Buffer.from('lixo'), V.V33_STATUS, V.V34_STATUS]);
  const r = new P.FrameReader(), got: Buffer[] = [];
  for (let i = 0; i < two.length; i += 3) got.push(...r.push(two.subarray(i, i + 3)));
  check(got.length === 2 && hex(got[0]!, V.V33_STATUS) && hex(got[1]!, V.V34_STATUS), 'remonta quadros partidos, colados e com lixo antes');
  const huge = Buffer.from('000055aa000000000000000a00ffffff', 'hex');
  check(fails(() => new P.FrameReader().push(huge)) === 'frame', 'recusa um quadro que se diz enorme');
  const bad = Buffer.from(V.V34_STATUS); bad[30]! ^= 1;
  check(fails(() => P.decodeFrame(bad, { key: V.LOCAL_KEY, hmacKey: V.LOCAL_KEY })) === 'auth', 'HMAC errado não passa');
  check(fails(() => P.decodeFrame(V.V35_STATUS, { key: V.LOCAL_KEY })) === 'auth', 'chave errada na 3.5 não passa');
  check(fails(() => P.decodePayload('3.3', P.decodeFrame(V.V33_STATUS).payload, Buffer.from('outra-chave-0000'))) === 'auth', 'o que não decifra não é aproveitado');
  check(isPrivateIp('192.168.1.2') && isPrivateIp('10.0.0.1') && isPrivateIp('172.20.0.1') && !isPrivateIp('8.8.8.8') && !isPrivateIp('172.32.0.1') && !isPrivateIp('127.0.0.1') && !isPrivateIp('casa.local'), 'só endereços privados');
  check(allowedHost('127.0.0.1') && !allowedHost('192.168.0.10'), 'no modo de teste só 127.0.0.1');
  const saved = process.env.DECK_TUYA_LAN;
  process.env.DECK_TUYA_LAN = '10.0.0.1:1,2,3';
  check(lanMode().disabled === true && !allowedHost('192.168.0.10'), 'variável de teste fora do formato desliga o controle local');
  delete process.env.DECK_TUYA_LAN;
  check(lanMode().tcp === 6668 && allowedHost('192.168.0.10') && !allowedHost('127.0.0.1'), 'sem a variável: porta 6668 e só rede privada');
  process.env.DECK_TUYA_LAN = saved;
}

console.log('\n== tradução código <-> DP');
const spec = {
  functions: [
    { code: 'switch', dp_id: 1, type: 'Boolean', values: '{}' },
    { code: 'temp_set', dp_id: 2, type: 'Integer', values: '{"min":160,"max":310,"scale":1,"step":10}' },
    { code: 'mode', dp_id: 4, type: 'Enum', values: '{"range":["COLD","hot","wind","wet","auto"]}' },
    { code: 'fan_speed_enum', dp_id: 5, type: 'Enum', values: '{"range":["auto","low","middle","high"]}' },
    { code: 'switch_horizontal', dp_id: 15, type: 'Boolean', values: '{}' },
  ],
  status: [{ code: 'switch', dp_id: 1, type: 'Boolean', values: '{}' }],
};
{
  const s = B.parseSpec(spec);
  check(JSON.stringify(B.encodeCommands(s, [{ code: 'switch', value: true }, { code: 'temp_set', value: 23 }, { code: 'mode', value: 'cold' }])) === '{"1":true,"2":230,"4":"COLD"}', 'aplica a escala e o nome do enum');
  check(JSON.stringify(B.encodeCommands(s, [{ code: 'fan_speed_enum', value: 'low' }, { code: 'fan', value: 'low' }])) === '{"5":"low"}', 'códigos alternativos: só os que o aparelho tem');
  check(B.encodeCommands(s, [{ code: 'switch', value: true }, { code: 'display', value: false }]) === null, 'código sem mapa: vai pela nuvem');
  check(B.encodeCommands(s, [{ code: 'mode', value: 'eco' }]) === null && B.encodeCommands(s, [{ code: 'temp_set', value: 40 }]) === null, 'enum ou valor fora do permitido: vai pela nuvem');
  const plug = B.parseSpec({ status: [{ code: 'switch_1', type: 'Boolean' }, { code: 'cur_power', type: 'Integer', values: '{"scale":1}' }] }, [{ code: 'switch_1', dp_id: 1 }, { code: 'cur_power', dp_id: 19 }]);
  const st = D.newState(); D.applyStatus('cz', B.decodeDps(plug, { 1: true, 19: 1234 }), st);
  check(st.power && st.watts === 123.4, 'dp_id das propriedades e consumo em 0,1 W', String(st.watts));
}

console.log('\n== conexão com o aparelho falso');
const KEY = 'ChaveFalsa;{}#01';
const fast = { replyMs: 600, connectMs: 500 };
for (const version of ['3.3', '3.4', '3.5'] as const) {
  const sim = await startSim({ version, key: KEY, dps: { 1: false, 2: 230 } });
  process.env.DECK_TUYA_LAN = `127.0.0.1:${sim.port},0,0`;
  const pushed: any[] = [];
  const d = new LocalDevice({ id: 'dev-falso', key: KEY, host: '127.0.0.1', version, onDps: (x: any) => pushed.push(x), heartbeatMs: 100, idleMs: 500, ...fast });
  const q = await d.query([1, 2]);
  check(q?.['2'] === 230, `${version}: lê os DPs`, JSON.stringify(q));
  await Promise.all([d.set({ 1: true }), d.set({ 2: 250 })]);
  check(sim.sets.length === 2 && sim.dps['1'] === true && sim.dps['2'] === 250, `${version}: muda os DPs`);
  check(sim.connections === 1 && sim.maxOpen === 1, `${version}: uma conexão só para a fila inteira`, String(sim.connections));
  pushed.length = 0; sim.push({ 2: 260 });
  check(!!await until(() => pushed.some((x) => x['2'] === 260)), `${version}: recebe atualização espontânea`);
  check(!!await until(() => sim.heartbeats > 0, 1000), `${version}: manda heartbeat`);
  check(!!await until(() => sim.open() === 0, 2000), `${version}: fecha quando ocioso`);
  sim.split = true;
  check((await d.query([1, 2]))?.['2'] === 260, `${version}: resposta em pedaços`);
  sim.split = false;
  sim.drop(); await sleep(30);
  await d.set({ 1: false });
  check(sim.dps['1'] === false, `${version}: reconecta depois de uma queda`);
  sim.dropNext = true;
  await d.set({ 1: true });
  check(sim.dps['1'] === true, `${version}: queda no meio do pedido é repetida`);
  sim.refuse = true;
  check((await d.set({ 1: false }).then(() => '', (e: any) => e.code)) === 'refused', `${version}: código de erro do aparelho`);
  sim.refuse = false;
  d.close();
  const wrong = new LocalDevice({ id: 'dev-falso', key: 'OutraChave000000', host: '127.0.0.1', version, ...fast });
  const before = sim.sets.length;
  const err = await wrong.set({ 1: false }).then(() => null, (e: any) => e);
  check(!!err && sim.sets.length === before && !String(err.stack).includes('OutraChave') && !String(err.message).includes(KEY), `${version}: chave errada falha sem mudar nada e sem vazar a chave`, err?.code);
  wrong.close();
  // versão anunciada errada: tenta as outras
  const guess = new LocalDevice({ id: 'dev-falso', key: KEY, host: '127.0.0.1', version: version === '3.3' ? '3.5' : '3.3', ...fast });
  check((await guess.query([1, 2]))?.['2'] === 260 && guess.good === version, `${version}: acha a versão certa`);
  guess.close();
  await sim.close();
}
for (const version of ['3.3', '3.4'] as const) {
  const sim = await startSim({ version, key: KEY, dps: { 1: true }, device22: true });
  process.env.DECK_TUYA_LAN = `127.0.0.1:${sim.port},0,0`;
  const d = new LocalDevice({ id: 'dev-falso', key: KEY, host: '127.0.0.1', version, ...fast });
  // na 3.4 o falso recusa só com código de erro, sem o texto "unvalid": então o caso é da 3.3
  if (version === '3.3') check((await d.query([1]))?.['1'] === true && d.device22, '3.3 "device22": consulta pelo comando de controle');
  else check((await d.query([1]).then(() => '', (e: any) => e.code)) === 'refused', '3.4: consulta recusada não vira estado');
  d.close();
  await sim.close();
}

console.log('\n== ordem, cancelamento, escala e confirmação');
const port = await freeTcpPort();
process.env.DECK_TUYA_LAN = `127.0.0.1:${port},0,0`;
const unitSpec = { switch_1: { dp: 1, type: 'boolean' }, switch: { dp: 1, type: 'boolean' }, temp_set: { dp: 2, type: 'integer', scale: 1, min: 160, max: 300 } };
function unit(o: { connection?: string; version?: string; spec?: any; cloudMs?: number; status?: any[] } = {}) {
  const log: any[] = [], device = { switch_1: false as unknown };
  const cfg: any = { connection: o.connection ?? 'auto', localKeys: { a: KEY }, localHosts: { a: { ip: '127.0.0.1', ...(o.version === '' ? {} : { version: o.version ?? '3.3' }) } }, localSpecs: { a: o.spec ?? unitSpec } };
  const tuya = {
    command: async (_: string, c: any[]) => { await sleep(o.cloudMs ?? 50); log.push(c); device.switch_1 = c[0].value; },
    status: async () => o.status ?? [{ code: 'switch', value: true }, { code: 'temp_set', value: 220 }],
    devicesWithKeys: async () => ({ keys: { a: KEY } }),
  };
  return { b: new B.Backend({ tuya, config: () => cfg, save() {} }), log, cfg, device };
}
const on = (value: boolean) => [{ code: 'switch_1', value }];
const sent = (log: any[]) => JSON.stringify(log.map((c) => c.map((x: any) => x.value)));
{ // 1) o primeiro comando se perde; o segundo, pedido depois, não pode chegar antes
  const sim = await startSim({ version: '3.3', key: KEY, dps: { 1: false }, port });
  const { b, log, device } = unit({ cloudMs: 500 });
  sim.mute = true;
  const first = b.command('a', 'cz', on(true));
  await sleep(200);
  const second = b.command('a', 'cz', on(false)).then((via: string) => { if (via === 'local') device.switch_1 = false; });
  setTimeout(() => { sim.mute = false; }, 1000);
  await Promise.all([first, second]);
  check(device.switch_1 === false && sent(log) === '[[true],[false]]' && sim.sets.length === 0, 'comandos saem na ordem pedida; depois da falha a fila vai pela nuvem', `${sent(log)} ${JSON.stringify(sim.sets)}`);
  b.stop(); await sim.close();
}
for (const [version, unknown] of [['3.3', false], ['3.4', true]] as const) { // 4) desligar no meio cancela
  const sim = await startSim({ version, key: KEY, dps: { 1: true }, port });
  const { b, log, cfg } = unit({ version: unknown ? '' : version });
  sim.mute = !unknown;
  const running = b.command('a', 'cz', on(false));
  // na 3.4 desliga assim que a conexão abre (negociação em curso); esperar um tempo fixo às vezes deixava o comando terminar antes
  if (unknown) while (!sim.open()) await new Promise((r) => setImmediate(r));
  else await sleep(300);
  cfg.connection = 'cloud'; b.reset(); sim.mute = false;
  const via = await running;
  await sleep(200);
  check(via === 'cloud' && log.length === 1 && sim.sets.length === 0 && sim.open() === 0, `${version}: desligar no meio cancela o local, sem conexão órfã`, `${via} ${JSON.stringify(sim.sets)} ${sim.open()}`);
  b.stop(); await sim.close();
}
for (const connection of ['auto', 'cloud']) { // 2) a mesma escala pela nuvem
  const { b, log } = unit({ connection });
  b.failed.set('a', { until: Date.now() + 60_000, reason: 'failed' });
  const st = await b.status('a', 'kt');
  await b.command('a', 'kt', [{ code: 'temp_set', value: 23 }]);
  check(st.find((x: any) => x.code === 'temp_set').value === 22 && sent(log) === '[[230]]', `modo ${connection}: a nuvem lê e envia com a escala do aparelho`, `${JSON.stringify(st)} ${sent(log)}`);
  check(JSON.stringify(b.limits?.('a')) === '{"minTemp":16,"maxTemp":30}', `modo ${connection}: limites de temperatura vêm da especificação`);
}
{
  const { b, log } = unit({ connection: 'cloud', spec: { temp_set: { type: 'integer' } }, status: [{ code: 'temp_set', value: 22 }] });
  const st = await b.status('a', 'kt');
  await b.command('a', 'kt', [{ code: 'temp_set', value: 23 }]);
  check(st[0].value === 22 && sent(log) === '[[23]]', 'aparelho sem escala continua igual');
}
{ // 3) resposta vazia não confirma na 3.3
  const u32 = (n: number) => { const x = Buffer.alloc(4); x.writeUInt32BE(n >>> 0); return x; };
  const fake = net.createServer((s) => s.on('data', (d: Buffer) => {
    const data = Buffer.concat([u32(0x55aa), u32(1), u32(d.readUInt32BE(8)), u32(12), u32(0)]);
    s.write(Buffer.concat([data, u32(zlib.crc32(data)), u32(0xaa55)]));
  }));
  await new Promise<void>((r) => fake.listen(port, '127.0.0.1', r));
  const { b, log } = unit();
  check(await b.command('a', 'cz', on(true)) === 'cloud' && log.length === 1, 'impostor sem a chave não "confirma" o comando');
  b.stop(); fake.close();
}
{
  const sim = await startSim({ version: '3.3', key: KEY, dps: { 1: false }, port });
  const { b, log } = unit();
  check(b.connected?.('a') === false, 'antes da primeira conexão não conta como local');
  sim.silentAck = true;
  check(await b.command('a', 'cz', on(true)) === 'local' && sim.queries.length === 1 && log.length === 0, 'confirmação vazia: confere com uma consulta');
  check(b.connected?.('a') === true, 'depois de falar com o aparelho conta como local');
  sim.silentAck = false; sim.ignore = true;
  check(await b.command('a', 'cz', on(false)) === 'cloud' && sent(log) === '[[false]]', 'o aparelho confirmou e não mudou: vai pela nuvem');
  check(b.connected?.('a') === false, 'depois da falha deixa de contar como local');
  b.stop(); await sim.close();
}

// ---------- plugin inteiro ----------
const ID = 'chaveDeTeste0000', SECRET = 'segredo-de-teste-000000000000000';
const AC = 'aparelho-ar-000000001', PLUG = 'aparelho-tomada-0001', IRAC = 'aparelho-arir-0000001';
const devices = [{ id: AC, name: 'Ar Teste', category: 'kt', online: true }, { id: PLUG, name: 'Tomada Teste', category: 'cz', online: true }, { id: IRAC, name: 'Ar IR Teste', category: 'infrared_ac', online: true }];
let cloudKey = KEY, failStatus = false;
const calls: { method: string; url: string; body: any }[] = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const url = req.url!;
    const ok = (result: unknown) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ success: true, result })); };
    calls.push({ method: req.method!, url, body: body ? JSON.parse(body) : null });
    if (url.startsWith('/v1.0/token')) return ok({ access_token: 'token-de-teste', expire_time: 7200 });
    if (url.startsWith('/v1.0/users?')) return ok({ list: [{ uid: 'usuario-teste' }] });
    if (url === '/v1.0/users/usuario-teste/devices') return ok(devices.map((d) => ({ ...d, local_key: cloudKey, ip: '203.0.113.9' })));
    if (url === `/v1.1/devices/${AC}/specifications`) return ok(spec);
    if (url === `/v1.1/devices/${PLUG}/specifications`) return ok({ status: [{ code: 'switch_1', type: 'Boolean' }, { code: 'cur_power', type: 'Integer', values: '{"scale":1}' }, { code: 'countdown_1', type: 'Integer', values: '{"min":0,"max":86400}' }] });
    if (url === `/v2.0/cloud/thing/${PLUG}/shadow/properties`) return ok({ properties: [{ code: 'switch_1', dp_id: 1 }, { code: 'countdown_1', dp_id: 9 }, { code: 'cur_power', dp_id: 19 }] });
    if (url.endsWith('/status') && failStatus) { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ success: false, code: 2009, msg: 'falhou' })); }
    if (url.endsWith('/status')) return ok(url.includes(IRAC) ? [{ code: 'power', value: '0' }] : [{ code: 'switch', value: false }, { code: 'switch_1', value: false }, { code: 'temp_set', value: 190 }]);
    ok(true);
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const cloudCommands = () => calls.filter((c) => c.url.endsWith('/commands'));
const cloudStatus = (id: string) => calls.filter((c) => c.url === `/v1.0/devices/${id}/status`).length;
const account = { clientId: ID, clientSecret: SECRET, devices };
const toScreen = (h: any) => JSON.stringify(h.got.filter((m: any) => m.type !== 'global.set'));
const logs = (h: any) => h.output + JSON.stringify(h.got.filter((m: any) => m.type === 'log'));
const lastInfo = (h: any) => h.got.filter((m: any) => m.type === 'ui.send' && m.payload.type === 'info').at(-1)?.payload;

console.log('\n== atualização: quem já usava continua igual');
{
  const h = await fakeHost('casa-inteligente-tuya.deckplugin', { env: { DECK_TUYA_BASE: base, DECK_TUYA_LAN: `127.0.0.1:${await freeTcpPort()},${await freeUdpPort()},0` }, global: { ...account } });
  h.add('power', 'p', { deviceId: AC });
  await until(() => h.shown('p').includes('OFF'));
  h.press('p'); await until(() => cloudCommands().length === 1);
  const kept = Object.entries(account).every(([k, v]) => JSON.stringify(h.global[k]) === JSON.stringify(v)) && h.global.connection === undefined;
  check(cloudCommands().length === 1 && kept && !h.got.some((m) => m.type === 'button.settings.save'), 'configuração antiga: segue pela nuvem e os ajustes salvos ficam como estavam');
  check(calls.filter((c) => c.url.includes('specifications')).length === 1, 'pede a especificação uma vez, para a escala');
  h.add('tempup', 'u', { deviceId: AC }, '1_0'); await until(() => h.shown('u').includes('19°'));
  h.press('u'); await until(() => cloudCommands().length === 2);
  check(JSON.stringify(cloudCommands()[1]!.body.commands) === '[{"code":"temp_set","value":200}]', 'modo nuvem: mostra 19° e envia 20° na escala do aparelho', JSON.stringify(cloudCommands()[1]?.body));
  h.add('tempdial', 'd', { deviceId: AC }, '2_0'); await sleep(200);
  h.rotate('d', 40); await until(() => cloudCommands().length === 3);
  check(cloudCommands()[2]!.body.commands[0].value === 310, 'o knob para no máximo do aparelho', JSON.stringify(cloudCommands()[2]?.body));
  h.ui('p', { type: 'devices' }); await until(() => lastInfo(h)?.ok);
  check(h.global.localKeys === undefined && lastInfo(h).local.connection === 'cloud' && !toScreen(h).includes(KEY), 'desligado, a chave local nem é guardada');
  h.stop();
}

console.log('\n== leitura falhou: não alterna às cegas');
{
  calls.length = 0;
  const h = await fakeHost('casa-inteligente-tuya.deckplugin', { env: { DECK_TUYA_BASE: base, DECK_TUYA_LAN: `127.0.0.1:${await freeTcpPort()},${await freeUdpPort()},0` }, global: { ...account } });
  h.add('power', 'p', { deviceId: AC });
  await until(() => h.shown('p').includes('OFF'));
  failStatus = true;
  h.add('plugpower', 'pl', { deviceId: PLUG }, '1_0');
  await until(() => h.shown('pl').includes('Erro'));
  h.press('pl'); await sleep(600);
  check(cloudCommands().length === 0, 'tomada: sem estado, não envia', JSON.stringify(cloudCommands()));
  await sleep(2800);
  h.add('currenttemp', 'c', { deviceId: AC }, '2_0'); h.press('c');
  await until(() => h.shown('p').includes('Erro'));
  h.press('p'); await sleep(600);
  check(cloudCommands().length === 0, 'ar: estado antigo depois de leitura falha, não alterna', JSON.stringify(cloudCommands()));
  failStatus = false;
  h.press('p'); await until(() => cloudCommands().length === 1);
  check(cloudCommands().length === 1, 'quando volta a ler, alterna');
  h.stop();
}

console.log('\n== ligado: local, com volta para a nuvem');
{
  calls.length = 0;
  const sim = await startSim({ version: '3.4', key: KEY, dps: { 1: true, 2: 230, 4: 'COLD', 5: 'auto' } });
  const udp = await freeUdpPort();
  const h = await fakeHost('casa-inteligente-tuya.deckplugin', { env: { DECK_TUYA_BASE: base, DECK_TUYA_LAN: `127.0.0.1:${sim.port},${udp},0` }, global: { ...account } });
  h.add('power', 'p', { deviceId: AC }); h.add('tempup', 'u', { deviceId: AC }, '1_0');
  await until(() => h.shown('p').includes('OFF'));
  h.ui('p', { type: 'connection', value: 'auto' });
  await until(() => h.global.localKeys?.[AC]);
  check(h.global.connection === 'auto' && h.global.localKeys[AC] === KEY, 'ligar guarda as chaves na configuração global');
  check(h.global.devices.every((d: any) => !('local_key' in d) && !('ip' in d)), 'a lista de aparelhos não leva a chave nem o IP público');
  await until(() => lastInfo(h)?.ok);
  check(/não encontrado/.test(lastInfo(h).local.devices[AC].reason), 'antes de achar na rede: nuvem, com o motivo');
  await sendUdp(broadcast('3.4', { gwId: 'desconhecido-000', ip: '127.0.0.1' }), udp);
  await sendUdp(broadcast('3.4', { gwId: AC, ip: '127.0.0.1' }), udp);
  await until(() => h.shown('p').includes('23°'));
  check(h.shown('p').includes('23°'), 'achou pelo anúncio UDP e leu o estado localmente');
  await until(() => lastInfo(h)?.local.devices[AC].via === 'local');
  check(lastInfo(h).local.devices[AC].via === 'local', 'a tela mostra "local"');
  const statusBefore = cloudStatus(AC), commandsBefore = cloudCommands().length;
  h.press('u'); await until(() => sim.sets.length === 1);
  check(JSON.stringify(sim.sets[0]) === '{"2":240}' && cloudCommands().length === commandsBefore, 'comando local, sem /commands na nuvem', JSON.stringify(sim.sets));
  sim.push({ 2: 270 }); await until(() => h.shown('p').includes('27°'));
  check(h.shown('p').includes('27°') && cloudStatus(AC) === statusBefore, 'atualização do aparelho redesenha, sem consultar a nuvem');
  h.ui('p', { type: 'localDevice', deviceId: AC, ip: '8.8.8.8' });
  await until(() => lastInfo(h)?.error);
  check(/rede local/.test(lastInfo(h).error) && !h.global.localHosts, 'IP de fora da rede é recusado');
  await sim.close();
  await until(() => lastInfo(h)?.local.devices[AC].via === 'local');
  h.press('u');
  await until(() => cloudCommands().length === commandsBefore + 1, 15000);
  check(JSON.stringify(cloudCommands().at(-1)?.body.commands) === '[{"code":"temp_set","value":280}]', 'aparelho fora do ar: o mesmo valor vai pela nuvem', JSON.stringify(cloudCommands().at(-1)?.body));
  check(!toScreen(h).includes(KEY) && !logs(h).includes(KEY) && !logs(h).includes('ChaveFalsa') && !logs(h).includes(AC), 'chave e id nunca na tela nem no log');
  h.ui('p', { type: 'connection', value: 'cloud' });
  await until(() => h.global.connection === 'cloud' && !h.global.localKeys);
  check(!h.global.localKeys && !h.global.localSpecs && h.global.clientSecret === SECRET, 'desligar apaga as chaves locais e mantém a conta');
  h.stop();
}

console.log('\n== tomada: IP manual, chave trocada, timer e IR');
{
  calls.length = 0;
  const sim = await startSim({ version: '3.3', key: KEY, dps: { 1: false, 9: 0, 19: 1234 } });
  const h = await fakeHost('casa-inteligente-tuya.deckplugin', {
    env: { DECK_TUYA_BASE: base, DECK_TUYA_LAN: `127.0.0.1:${sim.port},${await freeUdpPort()},0` },
    global: { ...account, connection: 'auto', localKeys: { [PLUG]: 'ChaveVelha000000', [IRAC]: KEY }, localHosts: { [PLUG]: { ip: '127.0.0.1', version: '3.3' }, [IRAC]: { ip: '127.0.0.1' } } },
  });
  h.add('plugpower', 'pl', { deviceId: PLUG });
  await until(() => h.global.localKeys?.[PLUG] === KEY && sim.queries.length > 0, 15000);
  check(h.global.localKeys[PLUG] === KEY, 'chave recusada: busca a nova na nuvem e segue local');
  h.press('pl'); await until(() => sim.sets.length === 1);
  await until(() => h.shown('pl').includes('123W'));
  check(JSON.stringify(sim.sets[0]) === '{"1":true}' && h.shown('pl').includes('123W') && sim.refreshes[0]?.join() === '19', 'liga localmente e mostra o consumo', `${h.shown('pl')} ${JSON.stringify(sim.refreshes)}`);
  h.add('plugtimer', 'ti', { deviceId: PLUG, plugTimerMinutes: '5' }, '1_0');
  await until(() => h.shown('ti').includes('5m'));
  h.press('ti'); await until(() => sim.sets.length === 2);
  check(JSON.stringify(sim.sets[1]) === '{"9":300}' && cloudCommands().length === 0, 'timer local');
  sim.push({ 19: 500 }); await until(() => h.shown('pl').includes('50W'));
  await sleep(200);
  check(h.shown('ti').includes('5min'), 'atualização parcial não apaga o timer', h.shown('ti'));
  const sets = sim.sets.length;
  h.add('power', 'ir', { deviceId: IRAC }, '2_0'); await until(() => h.shown('ir').includes('OFF'));
  h.press('ir'); await until(() => cloudCommands().length === 1);
  check(cloudCommands().length === 1 && sim.sets.length === sets && !calls.some((c) => c.url === `/v1.1/devices/${IRAC}/specifications`), 'infravermelho sempre pela nuvem');
  h.ui('pl', { type: 'hello' }); await until(() => lastInfo(h));
  check(lastInfo(h).local.devices[PLUG].hasKey === true && !toScreen(h).includes(KEY) && !logs(h).includes(KEY), 'a tela sabe que há chave, sem recebê-la');
  h.stop(); await sim.close();
}

console.log('\n== descoberta ativa (3.5)');
{
  calls.length = 0;
  const sim = await startSim({ version: '3.5', key: KEY, dps: { 1: true, 2: 220 } });
  const responder = await discoveryResponder(() => broadcast('3.5', { gwId: AC, ip: '127.0.0.1' }));
  const h = await fakeHost('casa-inteligente-tuya.deckplugin', { env: { DECK_TUYA_BASE: base, DECK_TUYA_LAN: `127.0.0.1:${sim.port},${await freeUdpPort()},${responder.port}` }, global: { ...account, connection: 'auto', localKeys: { [AC]: KEY } } });
  h.add('power', 'p', { deviceId: AC });
  await until(() => h.shown('p').includes('22°'), 15000);
  check(h.shown('p').includes('22°') && responder.asked[0]?.cmd === 37 && responder.asked[0]?.from === 'app', 'pergunta na rede e controla o aparelho 3.5', h.shown('p'));
  h.stop(); responder.close(); await sim.close();
}

server.close();
finish();
