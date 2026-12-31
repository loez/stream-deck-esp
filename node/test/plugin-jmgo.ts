// Teste do plugin Projetor JMGO (Android TV): protocolo, certificado, pareamento e controle contra um aparelho FALSO em 127.0.0.1, rede simulada e o serviço real com um host falso.
// Os bytes de referência foram gerados com o protobufjs e os .proto do projeto androidtv-remote (implementação independente). Sem rede externa nem aparelhos. Uso: npm run test:plugin-jmgo
import tls from 'node:tls';
import dgram from 'node:dgram';
import net from 'node:net';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { check, finish, until, sleep, fakeHost, pluginDir, checkPackage } from './plugin-fake-host.ts';

const NAME = 'projetor-jmgo.deckplugin';
const load = (f: string) => import(pathToFileURL(path.join(pluginDir(NAME), 'plugin', f)).href);
const P = await load('proto.mjs'), C = await load('cert.mjs'), N = await load('network.mjs'), { Manager, cleanHost } = await load('manager.mjs');

console.log('\n== pacote');
checkPackage(NAME);

console.log('\n== protocolo');
const enc = [[1, 3], [2, 6]];
const hex = (f: unknown) => P.frame(f).toString('hex');
check(hex([[1, 2], [2, 200], [10, [[1, 'Stream Deck ESP'], [2, 'Stream Deck ESP']]]]) === '29080210c80152220a0f53747265616d204465636b20455350120f53747265616d204465636b20455350', 'pedido de pareamento igual ao de referência');
check(hex([[1, 2], [2, 200], [20, [[1, enc], [3, 1]]]]) === '10080210c801a201080a04080310061801' && hex([[1, 2], [2, 200], [30, [[1, enc], [2, 1]]]]) === '10080210c801f201080a04080310061001', 'opções e configuração iguais às de referência');
check(hex([[10, [[1, 24], [2, 3]]]]) === '06520408181003' && hex([[10, [[1, 224], [2, 3]]]]) === '07520508e0011003' && hex([[2, [[1, 622]]]]) === '05120308ee04' && hex([[9, [[1, 7]]]]) === '044a020807', 'teclas, set_active e pong iguais aos de referência');
{
  const seen: Map<number, any>[] = [];
  const feed = P.reader((m: Map<number, any>) => seen.push(m));
  const bytes = Buffer.from('0c9203091a017830643813400105c202020801', 'hex');
  for (const b of bytes) feed(Buffer.from([b]));
  const v = P.decode(seen[0]!.get(50));
  check(seen.length === 2 && v.get(6) === 100 && v.get(7) === 19 && v.get(8) === 1 && P.decode(seen[1]!.get(40)).get(1) === 1, 'lê volume e energia mesmo chegando byte a byte');
  let errors = 0; P.reader(() => {}, () => errors++)(Buffer.from('ffffffff0f', 'hex'));
  check(errors === 1, 'recusa mensagem absurda');
}

console.log('\n== certificado');
const tv = C.createCertificate('aparelho falso'), pc = C.createCertificate();
const x = new crypto.X509Certificate(pc.cert);
check(x.verify(x.publicKey) && x.subject.includes('Stream Deck ESP') && x.publicKey.asymmetricKeyDetails?.modulusLength === 2048, 'certificado autoassinado válido (RSA 2048)');
check(x.checkPrivateKey(crypto.createPrivateKey(pc.key)), 'chave corresponde ao certificado');

console.log('\n== rede');
check(N.normalizeMac('a:bb:c:1:2:3') === '0a:bb:0c:01:02:03' && N.normalizeMac('AA-BB-CC-DD-EE-0F') === 'aa:bb:cc:dd:ee:0f' && N.normalizeMac('lixo') === '', 'normaliza MAC');
check(N.macFromTable('? (10.0.0.7) at a:bb:c:1:2:3 on en0 ifscope [ethernet]', '10.0.0.7') === '0a:bb:0c:01:02:03', 'ARP do macOS');
check(N.macFromTable('  Internet Address      Physical Address      Type\r\n  10.0.0.70             11-22-33-44-55-66     dynamic\r\n  10.0.0.7              aa-bb-cc-dd-ee-ff     dynamic\r\n', '10.0.0.7') === 'aa:bb:cc:dd:ee:ff', 'ARP do Windows (sem confundir .7 com .70)');
const proc = 'IP address       HW type     Flags       HW address            Mask     Device\n10.0.0.7         0x1         0x2         aa:bb:cc:dd:ee:ff     *        eth0\n';
check(await N.lookupMac('10.0.0.7', { platform: 'linux', read: () => proc }) === 'aa:bb:cc:dd:ee:ff', 'Linux: lê /proc/net/arp');
check(await N.lookupMac('10.0.0.7', { platform: 'linux', read: () => { throw new Error(); }, exec: async () => '10.0.0.7 dev eth0 lladdr aa:bb:cc:dd:ee:ff REACHABLE' }) === 'aa:bb:cc:dd:ee:ff', 'Linux sem /proc: usa ip neigh');
let ran = false;
check(await N.lookupMac('a; rm -rf x', { platform: 'darwin', exec: async () => { ran = true; return ''; } }) === '' && !ran, 'só um IPv4 vai para o comando');
check(cleanHost('http://x/y') === '' && cleanHost(' Android_1.local ') === 'Android_1.local', 'endereço: só nome ou IP');
{
  const udp = dgram.createSocket('udp4'); const got: Buffer[] = [];
  udp.on('message', (m) => got.push(m)); await new Promise<void>((r) => udp.bind(0, '127.0.0.1', r));
  await N.wakeOnLan('aa:bb:cc:dd:ee:ff', { addresses: ['127.0.0.1'], ports: [udp.address().port], rounds: 1 });
  await until(() => got.length);
  check(got[0]?.length === 102 && got[0].subarray(0, 6).every((b) => b === 0xff) && got[0].subarray(96).toString('hex') === 'aabbccddeeff', 'Wake-on-LAN: pacote mágico');
  udp.close();
}
{
  // Resposta mDNS falsa: PTR, depois SRV e A.
  const name = (n: string) => Buffer.concat([...n.split('.').map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])), Buffer.from([0])]);
  const rr = (n: string, type: number, data: Buffer) => { const h = Buffer.alloc(10); h.writeUInt16BE(type, 0); h.writeUInt16BE(1, 2); h.writeUInt32BE(120, 4); h.writeUInt16BE(data.length, 8); return Buffer.concat([name(n), h, data]); };
  const inst = `Projetor.${N.SERVICE}`, srv = Buffer.concat([Buffer.from([0, 0, 0, 0, 0x19, 0x42]), name('Android_x.local')]);
  const head = Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 3, 0, 0, 0, 0]);
  const reply = Buffer.concat([head, rr(N.SERVICE, 12, name(inst)), rr(inst, 33, srv), rr('Android_x.local', 1, Buffer.from([10, 0, 0, 7]))]);
  const udp = dgram.createSocket('udp4');
  udp.on('message', (_m, from) => udp.send(reply, from.port, from.address));
  await new Promise<void>((r) => udp.bind(0, '127.0.0.1', r));
  const found = await N.mdnsSearch({ timeoutMs: 400, target: { address: '127.0.0.1', port: udp.address().port } });
  check(JSON.stringify(found) === '[{"name":"Projetor","hostname":"Android_x.local","host":"10.0.0.7"}]', 'mDNS: acha nome, host e IP', JSON.stringify(found));
  check(N.dnsRecords(Buffer.from('0000840000000001000000', 'hex')).length === 0, 'mDNS: resposta truncada não derruba');
  udp.close();
  const srvTcp = net.createServer((s) => s.destroy()); await new Promise<void>((r) => srvTcp.listen(0, '127.0.0.1', r));
  const hit = await N.scanPort({ port: (srvTcp.address() as net.AddressInfo).port, addresses: ['127.0.0.1'] });
  check(hit.length === 1 && hit[0].host === '127.0.0.1', 'varredura acha a porta aberta');
  srvTcp.close();
}

// ---------- aparelho falso ----------
const CODE_NONCE = '1A2B';
let shownCode = '', pairedClient = '';
const keys: number[] = [], sockets: tls.TLSSocket[] = [];
const serverOpts = { cert: tv.cert, key: tv.key, requestCert: true, rejectUnauthorized: false };
// Como o JMGO real, não fecha a conexão depois de aceitar o código (allowHalfOpen: ignora o fim vindo do plugin)
const pairingServer = tls.createServer({ ...serverOpts, allowHalfOpen: true }, (s) => {
  const client = s.getPeerCertificate().raw;
  const reply = (no: number, f: unknown[] = []) => s.write(P.frame([[1, 2], [2, 200], [no, f]]));
  s.on('error', () => {});
  s.on('data', P.reader((m: Map<number, any>) => {
    if (m.has(10)) reply(11, [[1, 'falso']]);
    else if (m.has(20)) reply(20, [[2, enc], [3, 1]]);
    else if (m.has(30)) {
      reply(31);
      const probe = C.pairingSecret(client, tv.cert, '00' + CODE_NONCE).hash;
      shownCode = probe.subarray(0, 1).toString('hex').toUpperCase() + CODE_NONCE;
    } else if (m.has(40)) {
      const secret = P.decode(m.get(40)).get(1) as Buffer;
      if (secret.equals(C.pairingSecret(client, tv.cert, shownCode).hash)) { pairedClient = new crypto.X509Certificate(client).fingerprint256; reply(41, [[1, secret]]); }
      else s.write(P.frame([[1, 2], [2, 402]]));
    }
  }));
});
const remoteServer = tls.createServer(serverOpts, (s) => {
  s.on('error', () => {});
  if (new crypto.X509Certificate(s.getPeerCertificate().raw).fingerprint256 !== pairedClient) return void s.destroy();
  sockets.push(s);
  s.write(P.frame([[1, [[1, 622]]]]));
  s.on('data', P.reader((m: Map<number, any>) => {
    if (m.has(1)) s.write(P.frame([[2, [[1, 622]]]]));
    else if (m.has(2)) { s.write(P.frame([[40, []]])); s.write(P.frame([[50, [[6, 100], [7, 19]]]])); s.write(P.frame([[8, [[1, 5]]]])); }
    else if (m.has(10)) {
      const code = P.decode(m.get(10)).get(1) as number; keys.push(code);
      if (code === 224) s.write(P.frame([[40, [[1, 1]]]]));
      if (code === 24) s.write(P.frame([[50, [[6, 100], [7, 20]]]]));
    }
  }));
});
for (const s of [pairingServer, remoteServer]) await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
const port = (s: tls.Server) => (s.address() as net.AddressInfo).port;

console.log('\n== pareamento e controle (aparelho falso)');
{
  const config: Record<string, any> = { host: '127.0.0.1' }; const logs: string[] = []; const woken: string[] = [];
  const m = new Manager(config, { log: (t: string) => logs.push(t), deps: { remotePort: port(remoteServer), pairingPort: port(pairingServer), mdnsSearch: async () => [], lookupMac: async () => 'aa:bb:cc:dd:ee:ff', wakeOnLan: async (mac: string) => { woken.push(mac); }, powerFallbackMs: 100 } });
  m.start();
  check(!m.paired && !m.state.connected, 'sem certificado não tenta conectar');
  m.pair(); await until(() => m.state.pairing === 'code' && shownCode);
  check(m.state.pairing === 'code', 'o aparelho mostra o código');
  check(m.code('XYZ') === false && m.state.pairingError === 'formato', 'código mal formado é recusado sem derrubar o pareamento');
  check(m.code(shownCode.toLowerCase()) === true, 'código certo é aceito');
  await until(() => m.state.connected && m.state.volume === 19);
  check(m.paired && m.state.connected && m.state.volume === 19 && m.state.power === false, 'pareado, conectado, volume e energia lidos', JSON.stringify(m.state));
  await until(() => config.mac);
  check(config.mac === 'aa:bb:cc:dd:ee:ff', 'aprende o MAC ao conectar');
  check(await m.togglePower() === 'on' && !!await until(() => m.state.power), 'liga (WAKEUP)');
  await sleep(200);
  check(JSON.stringify(keys) === '[224]', 'não manda POWER se já acordou');
  m.volumeUp(); await until(() => m.state.volume === 20);
  m.volumeDown(); m.mute(); check(await m.togglePower() === 'off', 'desliga');
  await until(() => keys.length === 5);
  check(JSON.stringify(keys) === '[224,24,25,164,26]', 'volume, mudo e desligar enviam as teclas certas', JSON.stringify(keys));
  sockets.at(-1)!.destroy(); await until(() => !m.state.connected);
  check(!m.state.connected && !m.state.power, 'aparelho sumiu: offline e desligado');
  check(await m.togglePower() === 'wol' && woken[0] === config.mac, 'fora da rede: liga por Wake-on-LAN');
  await until(() => m.state.connected, 8000);
  check(m.state.connected, 'reconecta sozinho');
  check(logs.every((l) => !/127\.0\.0\.1|aa:bb/.test(l)), 'log sem IP nem MAC', logs.join(' | '));
  m.stop();
  shownCode = '';
  const bad = new Manager({ host: '127.0.0.1' }, { deps: { remotePort: port(remoteServer), pairingPort: port(pairingServer) } });
  bad.start(); bad.pair(); await until(() => shownCode);
  await until(() => bad.state.pairing === 'code');
  const wrong = (((parseInt(shownCode.slice(0, 2), 16) + 1) % 256).toString(16).padStart(2, '0') + CODE_NONCE);
  check(bad.code(wrong) === false && !!await until(() => bad.state.pairingError === 'codigo') && !bad.paired, 'código errado falha e não guarda certificado');
  bad.stop();
}

console.log('\n== serviço (host falso)');
{
  const h = await fakeHost(NAME);
  h.add('jmgopower', 'j1');
  await until(() => h.shown('j1').includes('Parear\nprojetor'));
  check(h.shown('j1').includes('Parear\nprojetor'), 'sem pareamento, o botão pede para parear');
  h.press('j1');
  check(!!await until(() => h.got.find((m) => m.type === 'toast' && /pareie/.test(m.message))), 'tocar avisa o que falta');
  h.stop();
}
{
  shownCode = '';
  const h = await fakeHost(NAME, { env: { DECK_JMGO_PORTS: `${port(remoteServer)},${port(pairingServer)}` }, global: { host: '127.0.0.1' } });
  h.add('jmgomute', 'mu'); h.add('jmgovolup', 'up', { jmgoTitle: 'Sala' }, '1_0');
  await sleep(200);
  h.ui('mu', { type: 'pair' });
  await until(() => h.got.find((m) => m.type === 'ui.send' && m.payload.state?.pairing === 'code') && shownCode);
  h.ui('mu', { type: 'code', code: shownCode });
  await until(() => h.shown('mu').includes('keys/volume.png|19'));
  check(h.shown('mu').includes('keys/volume.png|19'), 'pareia pela tela e mostra o volume');
  check(!!h.global.cert && !!h.global.key && !JSON.stringify(h.got.filter((m) => m.type === 'ui.send')).includes('PRIVATE KEY'), 'certificado na configuração global; a tela nunca o recebe');
  keys.length = 0; h.press('up'); await until(() => h.shown('mu').includes('>20<'));
  h.rotate('mu', -2); await until(() => keys.length === 3);
  check(JSON.stringify(keys) === '[24,25,25]', 'tecla e knob mudam o volume');
  check(h.got.some((m) => m.type === 'button.set' && m.id === 'up' && m.text === 'Sala\nVOL +'), 'título do botão vai no texto');
  check(!/127\.0\.0\.1|PRIVATE/.test(h.got.filter((m) => m.type === 'log').map((m) => m.message).join()), 'log sem endereço nem chave');
  h.stop();
}

pairingServer.close(); remoteServer.close(); sockets.forEach((s) => s.destroy());
finish();
