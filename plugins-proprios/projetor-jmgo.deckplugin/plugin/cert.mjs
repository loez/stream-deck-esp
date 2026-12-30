// Certificado autoassinado (RSA 2048, SHA-256) que identifica este computador para o projetor. Montado à mão (DER) com node:crypto.
import crypto from 'node:crypto';

const len = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]));
const tlv = (tag, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), len(body.length), body]); };
const seq = (...p) => tlv(0x30, ...p);
const oid = (...bytes) => tlv(0x06, Buffer.from(bytes));
const NULL = Buffer.from([0x05, 0x00]);
const SHA256_RSA = seq(oid(0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b), NULL);
const commonName = (name) => seq(tlv(0x31, seq(oid(0x55, 0x04, 0x03), tlv(0x0c, Buffer.from(name, 'utf8')))));

export function createCertificate(name = 'Stream Deck ESP') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x01;   // positivo e sem zero à esquerda
  const tbs = seq(
    tlv(0xa0, tlv(0x02, Buffer.from([2]))),                                                   // v3
    tlv(0x02, serial),
    SHA256_RSA,
    commonName(name),
    seq(tlv(0x17, Buffer.from('200101000000Z')), tlv(0x18, Buffer.from('20990101000000Z'))),  // validade longa: o par vale enquanto o pareamento valer
    commonName(name),
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const signature = crypto.sign('sha256', tbs, privateKey);
  const der = seq(tbs, SHA256_RSA, tlv(0x03, Buffer.from([0]), signature));
  const pem = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  return { cert: pem, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

const unsigned = (b64url) => { let b = Buffer.from(b64url, 'base64url'); while (b.length > 1 && b[0] === 0) b = b.subarray(1); return b; };
/** Módulo e expoente da chave pública de um certificado (PEM ou DER). */
export function publicNumbers(cert) {
  const jwk = new crypto.X509Certificate(cert).publicKey.export({ format: 'jwk' });
  return { n: unsigned(jwk.n), e: unsigned(jwk.e) };
}
/**
 * Segredo do pareamento: SHA-256 das duas chaves públicas e dos 4 últimos dígitos do código.
 * Os 2 primeiros dígitos do código têm de ser o 1º byte do resultado (confere a digitação).
 */
export function pairingSecret(clientCert, serverCert, code) {
  const c = publicNumbers(clientCert), s = publicNumbers(serverCert);
  const hash = crypto.createHash('sha256').update(c.n).update(c.e).update(s.n).update(s.e).update(Buffer.from(code.slice(2), 'hex')).digest();
  return { hash, ok: hash[0] === parseInt(code.slice(0, 2), 16) };
}
