// Checagem de porta TCP deste computador: só abre e fecha uma conexão. Não lê nada e não mexe em processo nenhum.
import net from 'node:net';

const connect = (port, host, timeout) => new Promise((resolve) => {
  const s = net.connect({ port, host });
  const done = (ok) => { s.destroy(); resolve(ok); };
  s.setTimeout(timeout, () => done(false)); s.once('connect', () => done(true)); s.once('error', () => done(false));
});
/** No ar se atender em IPv4 ou IPv6 local (há servidor de desenvolvimento que só escuta em ::1). */
export const portOpen = async (port, timeout = 800) => (await Promise.all([connect(port, '127.0.0.1', timeout), connect(port, '::1', timeout)])).some(Boolean);
export const validPort = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 65536 ? n : 0; };
