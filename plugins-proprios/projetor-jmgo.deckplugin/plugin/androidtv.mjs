// Cliente do "Android TV Remote" v2 (o protocolo do app de controle remoto do Google TV): pareamento (porta 6467) e controle (porta 6466), por TLS.
import tls from 'node:tls';
import { frame, decode, reader } from './proto.mjs';
import { createCertificate, pairingSecret } from './cert.mjs';

export const KEY = { POWER: 26, VOLUME_UP: 24, VOLUME_DOWN: 25, VOLUME_MUTE: 164, WAKEUP: 224 };
export const REMOTE_PORT = 6466, PAIRING_PORT = 6467;
const SERVICE_NAME = 'Stream Deck ESP';
const OK = 200;
const HEX = [[1, 3], [2, 6]];   // codificação: hexadecimal, 6 caracteres
const pairingMessage = (no, fields) => frame([[1, 2], [2, OK], [no, fields]]);

// ---------- controle ----------
/** Uma conexão de controle. Eventos: onReady(), onState({power|volume|maxVolume|muted}), onClose(código). Não reconecta sozinha. */
export function connectRemote({ host, port = REMOTE_PORT, cert, key, onReady, onState, onClose, idleMs = 16_000 }) {
  const socket = tls.connect({ host, port, cert, key, rejectUnauthorized: false });
  let ready = false, error = '';
  const write = (fields) => { if (!socket.destroyed) socket.write(frame(fields)); };
  const handle = (m) => {
    if (m.has(1)) {   // remote_configure: respondemos quem somos
      write([[1, [[1, 622], [2, [[1, SERVICE_NAME], [2, SERVICE_NAME], [3, 1], [4, '1'], [5, 'streamdeck-esp'], [6, '1.0.0']]]]]]);
      if (!ready) { ready = true; onReady?.(); }
    } else if (m.has(2)) write([[2, [[1, 622]]]]);                                   // set_active
    else if (m.has(8)) write([[9, [[1, decode(m.get(8)).get(1) || 0]]]]);             // ping -> pong
    else if (m.has(40)) onState?.({ power: Boolean(decode(m.get(40)).get(1)) });      // start: ligado/desligado
    else if (m.has(50)) {                                                             // volume
      const v = decode(m.get(50));
      onState?.({ volume: v.get(7) || 0, ...(v.get(6) ? { maxVolume: v.get(6) } : {}), muted: Boolean(v.get(8)) });
    }
  };
  socket.setTimeout(idleMs, () => { error ||= 'TIMEOUT'; socket.destroy(); });        // o aparelho manda ping a cada ~5 s
  socket.on('data', reader(handle, () => socket.destroy()));
  socket.on('error', (e) => { error = e.code || 'ERRO'; });
  socket.on('close', () => onClose?.(error));
  return {
    sendKey(code) { if (!ready || socket.destroyed) return false; write([[10, [[1, code], [2, 3]]]]); return true; },   // 3 = toque curto
    close() { onClose = null; socket.destroy(); },
  };
}

// ---------- pareamento ----------
/**
 * Pareia com o aparelho: ele mostra um código de 6 caracteres na tela, informado com `submit(código)`.
 * `done` resolve { cert, key } ou rejeita com Error('recusado' | 'codigo' | 'rede').
 */
export function startPairing({ host, port = PAIRING_PORT, onWaitingCode, timeoutMs = 120_000 }) {
  const identity = createCertificate(SERVICE_NAME);
  const socket = tls.connect({ host, port, cert: identity.cert, key: identity.key, rejectUnauthorized: false });
  let waiting = false, failure = 'recusado', paired = false, serverCert = null;
  const write = (no, fields) => socket.write(pairingMessage(no, fields));
  const done = new Promise((resolve, reject) => {
    socket.once('secureConnect', () => {
      serverCert = socket.getPeerCertificate().raw;
      write(10, [[1, SERVICE_NAME], [2, SERVICE_NAME]]);                               // PairingRequest
    });
    socket.on('data', reader((m) => {
      if (m.get(2) !== OK) return socket.destroy();
      if (m.has(11)) write(20, [[1, HEX], [3, 1]]);                                    // Option: entramos com o código
      else if (m.has(20)) write(30, [[1, HEX], [2, 1]]);                               // Configuration
      else if (m.has(31)) { waiting = true; onWaitingCode?.(); }
      else if (m.has(41)) { paired = true; socket.destroy(); }                         // SecretAck: o JMGO não fecha do lado dele, então fechamos na hora
    }, () => socket.destroy()));
    socket.setTimeout(timeoutMs, () => { failure = 'rede'; socket.destroy(); });
    socket.on('error', (e) => { if (e.code && !waiting) failure = 'rede'; });
    socket.on('close', () => (paired ? resolve({ cert: identity.cert, key: identity.key }) : reject(new Error(failure))));
  });
  return {
    done,
    /** false = código malformado ou errado (errado encerra o pareamento). */
    submit(code) {
      const clean = String(code || '').trim().toUpperCase();
      if (!waiting || !/^[0-9A-F]{6}$/.test(clean)) return false;
      const { hash, ok } = pairingSecret(identity.cert, serverCert, clean);
      if (!ok) { failure = 'codigo'; socket.destroy(); return false; }
      write(40, [[1, hash]]);
      return true;
    },
    cancel() { failure = 'cancelado'; socket.destroy(); },
  };
}
