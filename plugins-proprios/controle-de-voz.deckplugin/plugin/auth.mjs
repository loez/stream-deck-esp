// Autorização (OAuth2 com PKCE, cliente público: sem client secret) e o arquivo dos tokens.
// Os tokens ficam SÓ em config.json na pasta do plugin (0600); nunca em setGlobal, log ou mensagem à tela.
import fs from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';

export const BASE_SCOPES = ['rpc', 'rpc.voice.read', 'rpc.voice.write'];
export const VIDEO_SCOPES = ['rpc.video.write', 'rpc.screenshare.write', 'rpc.screenshare.read'];
const REDIRECT = 'http://localhost';

/** Endereço da API. DECK_DISCORD_API serve aos testes e só aceita 127.0.0.1; qualquer outro valor bloqueia a rede. */
export function apiBase(env = process.env) {
  const v = env.DECK_DISCORD_API;
  if (v === undefined) return env.DECK_DISCORD_IPC === undefined ? 'https://discord.com' : null;
  return /^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(v) ? v : null;
}

export function pkce() {
  const verifier = randomBytes(48).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

async function token(form) {
  const base = apiBase();
  const fail = (code) => Object.assign(new Error(code), { code });
  if (!base) throw fail('api');
  let res, body;
  try {
    res = await fetch(`${base}/api/oauth2/token`, { method: 'POST', body: new URLSearchParams(form), redirect: 'error', signal: AbortSignal.timeout(15_000) });
    body = await res.json();
  } catch { throw fail('network'); }
  if (!res.ok || typeof body?.access_token !== 'string') throw fail(body?.error === 'invalid_grant' ? 'invalid_grant' : body?.error === 'invalid_client' ? 'invalid_client' : 'token');
  return { access_token: body.access_token, refresh_token: String(body.refresh_token || ''), expires_at: Date.now() + (Number(body.expires_in) || 604800) * 1000 };
}
export const exchange = (clientId, code, verifier) => token({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: REDIRECT });
export const refresh = (clientId, refreshToken) => token({ grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken });

export function load(file) { try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); return c && typeof c === 'object' ? c : {}; } catch { return {}; } }
// O temporário termina em .pem de propósito: o app nunca serve esse nome por HTTP.
const temp = (file) => `${file}.tmp.pem`;
export function save(file, config) {
  const tmp = temp(file);
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, JSON.stringify(config), { mode: 0o600, flag: 'wx' });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}
export function erase(file) { fs.rmSync(file, { force: true }); fs.rmSync(temp(file), { force: true }); }
