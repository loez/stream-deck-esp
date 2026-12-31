// Aviso de porta ocupada (app/port-check.cjs): só conta quem responde em ::1, onde o nosso servidor não escuta.
import net from 'node:net';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { answers, foreignOnPort } = createRequire(import.meta.url)('../../app/port-check.cjs');

const listen = (host: string, port = 0) => new Promise<net.Server>((ok, no) => { const s = net.createServer((c) => c.on('error', () => {})).once('error', no); s.listen({ host, port, ipv6Only: host === '::1' }, () => ok(s)); });
const port = (s: net.Server) => (s.address() as net.AddressInfo).port;
const close = (s: net.Server) => new Promise((r) => s.close(r));

const ours = await listen('127.0.0.1');
assert.equal(await answers('127.0.0.1', port(ours)), true);
assert.equal(await foreignOnPort(port(ours)), false, 'só o nosso servidor (IPv4): sem aviso');
const other = await listen('::1', port(ours)).catch(() => null);
if (other) {
  assert.equal(await foreignOnPort(port(ours)), true, 'outro programa em ::1: avisa');
  await close(other);
  assert.equal(await foreignOnPort(port(ours)), false, 'fechou: o aviso sai');
} else console.log('  (sem IPv6 nesta máquina: caso do ::1 não testado)');
await close(ours);
console.log('port-check: ok');
