// Cliente da Tuya OpenAPI (token + assinatura HMAC-SHA256), só com fetch e crypto do Node.
// Assinatura: https://developer.tuya.com/en/docs/iot/new-singnature?id=Kbw0q34cs2e5g
import crypto from 'node:crypto';

/** Endereços oficiais por data center (https://developer.tuya.com/en/docs/iot/api-request?id=Ka4a8uuo1j4t4). A chave só é enviada para um destes. */
export const ENDPOINTS = [
  'https://openapi.tuyaus.com', 'https://openapi-ueaz.tuyaus.com', 'https://openapi.tuyaeu.com', 'https://openapi-weaz.tuyaeu.com',
  'https://openapi.tuyain.com', 'https://openapi-sg.iotbing.com', 'https://openapi.tuyacn.com',
];
/** Só para os testes: um servidor falso NESTE computador. Qualquer outro endereço é ignorado. */
const testBase = () => (/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.DECK_TUYA_BASE || '') ? process.env.DECK_TUYA_BASE : '');
export const safeEndpoint = (e) => { const x = String(e || '').replace(/\/+$/, ''); return ENDPOINTS.includes(x) ? x : ENDPOINTS[0]; };

export class TuyaError extends Error {
  constructor(code, msg) { super(`Tuya ${code}: ${msg}`); this.code = Number(code) || 0; }
}

/** Texto seguro para o log: tira identificadores longos (ids de aparelho, tokens, chaves), IPs e MACs. */
export const scrub = (s) => String(s ?? '')
  .replace(/(?:\d{1,3}\.){3}\d{1,3}/g, '<ip>')
  .replace(/(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}/gi, '<mac>')
  .replace(/[A-Za-z0-9_-]{14,}/g, '<id>');

export class TuyaClient {
  constructor({ endpoint, clientId = '', clientSecret = '', timeoutMs = 10_000 } = {}) {
    this.timeoutMs = timeoutMs;
    this.configure({ endpoint, clientId, clientSecret });
  }

  configure({ endpoint, clientId, clientSecret }) {
    this.endpoint = safeEndpoint(endpoint);
    this.clientId = clientId || '';
    this.clientSecret = clientSecret || '';
    this.token = '';
    this.tokenUntil = 0;
    this.tokenWait = null;
  }

  get configured() { return Boolean(this.clientId && this.clientSecret); }

  sign(method, pathWithQuery, body, token, t) {
    const hash = crypto.createHash('sha256').update(body).digest('hex');
    const stringToSign = [method, hash, '', pathWithQuery].join('\n');
    return crypto.createHmac('sha256', this.clientSecret).update(this.clientId + token + t + stringToSign).digest('hex').toUpperCase();
  }

  async fetchJson(method, pathWithQuery, body, token) {
    const t = String(Date.now());
    const headers = { client_id: this.clientId, sign: this.sign(method, pathWithQuery, body, token, t), t, sign_method: 'HMAC-SHA256', 'Content-Type': 'application/json' };
    if (token) headers.access_token = token;
    const res = await fetch((testBase() || this.endpoint) + pathWithQuery, { method, headers, body: body || undefined, redirect: 'error', signal: AbortSignal.timeout(this.timeoutMs) });
    return res.json();
  }

  async accessToken() {
    if (this.token && this.tokenUntil > Date.now() + 60_000) return this.token;
    this.tokenWait ??= (async () => {
      const j = await this.fetchJson('GET', '/v1.0/token?grant_type=1', '', '');
      if (!j.success) throw new TuyaError(j.code, j.msg);
      this.token = j.result.access_token;
      this.tokenUntil = Date.now() + j.result.expire_time * 1000;
      return this.token;
    })().finally(() => { this.tokenWait = null; });
    return this.tokenWait;
  }

  /** `pathWithQuery` com os parâmetros em ordem alfabética (exigência da assinatura). Devolve `result` ou lança TuyaError. */
  async request(method, pathWithQuery, body) {
    if (!this.configured) throw new TuyaError(0, 'sem credenciais');
    const text = body ? JSON.stringify(body) : '';
    let j = await this.fetchJson(method, pathWithQuery, text, await this.accessToken());
    if (!j.success && Number(j.code) === 1010) { this.token = ''; j = await this.fetchJson(method, pathWithQuery, text, await this.accessToken()); }   // token vencido
    if (!j.success) throw new TuyaError(j.code, j.msg);
    return j.result;
  }

  /** Aparelhos das contas do app vinculadas ao projeto. Três rotas, porque o que cada projeto libera varia. */
  async devices() { return (await this.devicesWithKeys()).devices; }

  /** Como `devices()`, e à parte as chaves locais ({ id: local_key }), que nunca podem ir para a tela nem para o log. */
  async devicesWithKeys() {
    const listOf = (r) => (Array.isArray(r) ? r : r?.list || r?.devices || []);
    const raw = [];
    let lastError = null;
    try {
      for (const u of listOf(await this.request('GET', '/v1.0/users?page_no=1&page_size=20'))) {
        if (u.uid) raw.push(...listOf(await this.request('GET', `/v1.0/users/${encodeURIComponent(u.uid)}/devices`)));
      }
    } catch (e) { lastError = e; }
    if (!raw.length) {
      try { raw.push(...listOf(await this.request('GET', '/v1.0/devices?page_no=1&page_size=50'))); } catch (e) { lastError = e; }
    }
    if (!raw.length) {
      try {
        let last = '';
        for (let page = 0; page < 5; page++) {
          const r = await this.request('GET', `/v1.0/iot-01/associated-users/devices?${last ? `last_row_key=${encodeURIComponent(last)}&` : ''}size=50`);
          raw.push(...listOf(r));
          if (!r?.has_more || !r.last_row_key) break;
          last = r.last_row_key;
        }
        lastError = null;
      } catch (e) { lastError ??= e; }
    }
    if (!raw.length && lastError) throw lastError;
    const seen = new Set();
    const keys = {};
    for (const d of raw) if (d?.id && typeof d.local_key === 'string' && Buffer.byteLength(d.local_key) === 16) keys[String(d.id)] = d.local_key;
    const devices = raw.filter((d) => d?.id && !seen.has(d.id) && seen.add(d.id))
      .map((d) => ({ id: String(d.id), name: String(d.name || ''), category: String(d.category || ''), online: Boolean(d.online) }));
    return { devices, keys };
  }

  /** Códigos, tipos, limites e (quase sempre) o número de DP de cada função: usado só pelo controle local. */
  specification(id) { return this.request('GET', `/v1.1/devices/${encodeURIComponent(id)}/specifications`); }
  async properties(id) { return (await this.request('GET', `/v2.0/cloud/thing/${encodeURIComponent(id)}/shadow/properties`))?.properties || []; }

  status(id) { return this.request('GET', `/v1.0/devices/${encodeURIComponent(id)}/status`); }
  command(id, commands) { return this.request('POST', `/v1.0/devices/${encodeURIComponent(id)}/commands`, { commands }); }
  async functions(id) { return (await this.request('GET', `/v1.0/devices/${encodeURIComponent(id)}/functions`))?.functions || []; }
  info(id) { return this.request('GET', `/v1.0/devices/${encodeURIComponent(id)}`); }
}
