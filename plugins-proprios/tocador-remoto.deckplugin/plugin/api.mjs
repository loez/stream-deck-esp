// Login PKCE (sem client secret) e chamadas à Web API (nível "Personal"). Nada aqui grava conteúdo da Spotify em disco nem escreve tokens, códigos ou o Client ID no log.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

// Os endereços só podem ser trocados por um servidor LOCAL (testes): uma variável de ambiente nunca desvia os tokens para outro computador.
const local = (v, padrao) => (/^http:\/\/127\.0\.0\.1:\d+$/.test(v || '') ? v : padrao);
const AUTH = local(process.env.DECK_REMOTE_AUTH, 'https://accounts.spotify.com');
const API = local(process.env.DECK_REMOTE_API, 'https://api.spotify.com');
export const SCOPES = 'user-read-playback-state user-modify-playback-state user-library-read user-library-modify playlist-read-private playlist-read-collaborative';
export const CALLBACK_PORT = process.env.DECK_REMOTE_PORT !== undefined ? Number(process.env.DECK_REMOTE_PORT) : 8898;
export const REDIRECT_PADRAO = 'http://127.0.0.1:8898/callback';

/** `code`: 'login' (precisa entrar), 'expired', 'rate', 'quota', 'device' (nenhum player ativo), 'premium', 'denied', 'net', 'http'. `wait` = segundos. */
export class ApiError extends Error {
  constructor(code, status = 0, wait = 0) { super(code + (status ? ` (HTTP ${status})` : '')); this.code = code; this.status = status; this.wait = wait; }
}

export class Api {
  constructor(dir) { this.file = path.join(dir, 'config.json'); this.cfg = this._load(); this.blockedUntil = 0; this.blockCode = 'rate'; this._refreshing = null; this._server = null; this._gen = 0; }
  _load() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return {}; } }
  _save() {   // troca atômica e 0600: o app não serve config.json, não o põe no backup e o preserva ao atualizar o plugin
    const tmp = this.file + '.tmp';
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(tmp, JSON.stringify(this.cfg), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, this.file);
  }
  get connected() { return !!this.cfg.refreshToken; }
  get expired() { return this.cfg.expired === true; }
  get clientId() { return this.cfg.clientId || ''; }

  /** Desconectar: apaga tudo o que o plugin guardou (Client ID e tokens). */
  logout() { this._gen++; this.cancelLogin(); this.cfg = {}; this.blockedUntil = 0; fs.rmSync(this.file, { force: true }); }

  cancelLogin() { clearTimeout(this._timer); this._server?.close(); this._server?.closeAllConnections?.(); this._server = null; }

  /** Abre o servidor de retorno só em 127.0.0.1 e devolve o endereço de autorização. `done(erro|null)` é chamado uma vez. */
  async login(clientId, done, page) {
    if (!/^[0-9a-zA-Z]{32}$/.test(clientId)) throw new ApiError('clientid');
    this.cancelLogin();
    const verifier = crypto.randomBytes(64).toString('base64url'), state = crypto.randomBytes(24).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    let redirect = '', used = false;
    const srv = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1'), port = srv.address()?.port;
      const reply = (status, ok) => { res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' }); res.end(page(ok)); };
      if (req.headers.host !== `127.0.0.1:${port}` || u.pathname !== '/callback' || u.searchParams.get('state') !== state || used) return reply(400, false);
      used = true;
      res.on('close', () => { if (this._server === srv) this.cancelLogin(); });   // só fecha depois que a página de retorno saiu
      try {
        const code = u.searchParams.get('code');
        if (!code) throw new ApiError('denied');
        const t = await this._token({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: clientId, code_verifier: verifier });
        if (!t.refresh_token) throw new ApiError('http');
        this.cfg = { clientId, refreshToken: t.refresh_token, accessToken: t.access_token, expiresAt: Date.now() + (Number(t.expires_in) || 3600) * 1000, acceptedTerms: new Date().toISOString() };
        this.blockedUntil = 0; this._save(); reply(200, true); done(null);
      } catch (e) { reply(400, false); done(e); }
    });
    const listen = (p) => new Promise((ok, fail) => { srv.once('error', fail); srv.listen(p, '127.0.0.1', () => { srv.off('error', fail); ok(); }); });
    try { await listen(CALLBACK_PORT); } catch { await listen(0); }   // porta ocupada: no PKCE a Spotify aceita qualquer porta em 127.0.0.1
    redirect = `http://127.0.0.1:${srv.address().port}/callback`;
    this._server = srv;
    this._timer = setTimeout(() => { this.cancelLogin(); done(new ApiError('timeout')); }, 10 * 60_000); this._timer.unref?.();
    return `${AUTH}/authorize?` + new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirect, state, scope: SCOPES, code_challenge_method: 'S256', code_challenge: challenge });
  }

  async _fetch(url, init) {
    try { return await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(8000) }); }
    catch { throw new ApiError('net'); }
  }
  _blocked() { if (Date.now() < this.blockedUntil) throw new ApiError(this.blockCode, 429, Math.ceil((this.blockedUntil - Date.now()) / 1000)); }
  async _limit(r) {
    const after = Number(r.headers.get('retry-after')), wait = Number.isFinite(after) && after > 0 ? after : 30;
    let reason = ''; try { reason = (await r.json())?.error?.reason || ''; } catch { /* sem corpo */ }
    this.blockedUntil = Date.now() + wait * 1000; this.blockCode = reason === 'QUOTA_EXCEEDED' ? 'quota' : 'rate';
    return new ApiError(this.blockCode, 429, Math.ceil(wait));
  }
  async _token(body) {
    this._blocked();
    const r = await this._fetch(`${AUTH}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
    if (r.status === 429) throw await this._limit(r);
    let j = {}; try { j = await r.json(); } catch { /* sem corpo */ }
    if (!r.ok) throw new ApiError(j.error === 'invalid_grant' ? 'expired' : 'http', r.status);
    return j;
  }
  /** Um só pedido de renovação por vez: o token de renovação é trocado e o antigo deixa de valer. */
  _refresh() {
    return (this._refreshing ??= (async () => {
      const gen = this._gen;
      try {
        const t = await this._token({ grant_type: 'refresh_token', refresh_token: this.cfg.refreshToken, client_id: this.cfg.clientId });
        if (gen !== this._gen) throw new ApiError('login');   // desconectaram no meio: não regravar nada
        this.cfg.accessToken = t.access_token; this.cfg.expiresAt = Date.now() + (Number(t.expires_in) || 3600) * 1000;
        if (t.refresh_token) this.cfg.refreshToken = t.refresh_token;
        this._save();
      } catch (e) {
        if (e.code === 'expired' && gen === this._gen) { this.cfg = { clientId: this.cfg.clientId, expired: true }; this._save(); }   // o login vale 180 dias
        throw e;
      } finally { this._refreshing = null; }
    })());
  }

  /** `p` começa em /v1. Devolve o JSON, ou null (204 ou corpo vazio). Nunca repete sozinho depois de 429. */
  async call(method, p, { query, body } = {}, retried = false) {
    if (!this.connected) throw new ApiError(this.expired ? 'expired' : 'login');
    this._blocked();
    if (!this.cfg.accessToken || Date.now() > this.cfg.expiresAt - 60_000) await this._refresh();
    const url = API + p + (query ? '?' + new URLSearchParams(query) : '');
    const r = await this._fetch(url, { method, headers: { Authorization: `Bearer ${this.cfg.accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (r.status === 429) throw await this._limit(r);
    if (r.status === 401 && !retried) { this.cfg.expiresAt = 0; return this.call(method, p, { query, body }, true); }
    if (!r.ok) {
      let reason = ''; try { reason = (await r.json())?.error?.reason || ''; } catch { /* sem corpo */ }
      if (r.status === 404 && p.startsWith('/v1/me/player')) throw new ApiError('device', 404);
      if (r.status === 403) throw new ApiError(reason === 'PREMIUM_REQUIRED' ? 'premium' : 'denied', 403);
      throw new ApiError('http', r.status);
    }
    const text = r.status === 204 ? '' : await r.text();
    try { return text ? JSON.parse(text) : null; } catch { return null; }
  }
}
