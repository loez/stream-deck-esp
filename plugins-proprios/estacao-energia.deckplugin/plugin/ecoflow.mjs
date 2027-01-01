// Os dois acessos à nuvem da EcoFlow, só por HTTPS/TLS com verificação de certificado e só para os hosts oficiais.
//  PublicSession : API oficial de desenvolvedor (AccessKey/SecretKey, assinatura HMAC-SHA256).
//  PrivateSession: API do aplicativo (e-mail e senha), NÃO oficial, com telemetria e comandos por MQTT.
// Nenhum comando é repetido sozinho. Erros viram códigos: nunca carregam senha, token, chave nem resposta do servidor.
import crypto from 'node:crypto';
import { MqttClient } from './mqtt.mjs';

export const HOSTS = ['api-a.ecoflow.com', 'api.ecoflow.com', 'api-e.ecoflow.com'];
const LOCAL = (v, proto) => (new RegExp(`^${proto}://127\\.0\\.0\\.1:\\d{1,5}$`).test(v || '') ? v : '');
/** As variáveis abaixo só servem aos testes e só são aceitas para 127.0.0.1. */
export const testApi = (env = process.env) => LOCAL(env.DECK_ECOFLOW_API, 'http');
export const testMqtt = (env = process.env) => LOCAL(env.DECK_ECOFLOW_MQTT, 'mqtt');
const baseOf = (host, env) => testApi(env) || `https://${HOSTS.includes(host) ? host : HOSTS[0]}`;

export class EcoError extends Error {
  /** kind: auth | device | api | net | timeout | login | broker */
  constructor(kind, code = '') { super(`${kind}${code ? ` ${code}` : ''}`); this.kind = kind; this.code = String(code); }
}

async function call(url, init) {
  let res, body;
  try {
    res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(8000) });
    body = await res.json();
  } catch { throw new EcoError(res && !res.ok ? 'api' : 'net', res?.status); }
  const codeNo = String(body?.code ?? res.status).replace(/[^\w-]/g, '').slice(0, 12);
  if (codeNo !== '0') throw new EcoError(['8513', '8521', '401'].includes(codeNo) ? 'auth' : codeNo === '1006' ? 'device' : 'api', codeNo);
  return body.data;
}

// ---------------- assinatura da API oficial ----------------
/** Achata objetos e listas (a.b, a[0].c) e ordena pelas chaves (ASCII). */
export function flatten(value, prefix = '', out = []) {
  if (Array.isArray(value)) value.forEach((v, i) => flatten(v, `${prefix}[${i}]`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  else if (value !== undefined && value !== null) out.push([prefix, String(value)]);
  return out;
}
export function signString(params, accessKey, nonce, timestamp) {
  const q = flatten(params).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('&');
  return `${q}${q ? '&' : ''}accessKey=${accessKey}&nonce=${nonce}&timestamp=${timestamp}`;
}
export const sign = (params, accessKey, nonce, timestamp, secretKey) =>
  crypto.createHmac('sha256', secretKey).update(signString(params, accessKey, nonce, timestamp)).digest('hex');

export class PublicSession {
  constructor({ accessKey, secretKey, host }, env = process.env) { Object.assign(this, { accessKey, secretKey, host, env }); this.listCache = { at: 0, data: [] }; }
  async request(method, path, params = {}) {
    const nonce = String(crypto.randomInt(100000, 1000000)), timestamp = String(Date.now());
    const headers = { accessKey: this.accessKey, nonce, timestamp, sign: sign(params, this.accessKey, nonce, timestamp, this.secretKey) };
    const query = method === 'GET' && Object.keys(params).length ? `?${new URLSearchParams(flatten(params))}` : '';
    const body = method === 'GET' ? undefined : JSON.stringify(params);
    if (body) headers['Content-Type'] = 'application/json;charset=UTF-8';
    return call(`${baseOf(this.host, this.env)}/iot-open/sign/${path}${query}`, { method, headers, body });
  }
  /** Descobre a região: tenta os três hosts oficiais e fica com o que aceitar as chaves. */
  async connect() {
    let last;
    for (const host of HOSTS) {
      this.host = host;
      try { await this.list(0); return host; } catch (e) { last = e; if (e.kind !== 'auth' && e.kind !== 'net') throw e; }
    }
    throw last;
  }
  async list(maxAge = 20000) {
    if (Date.now() - this.listCache.at >= maxAge) {
      const data = await this.request('GET', 'device/list');
      this.listCache = { at: Date.now(), data: Array.isArray(data) ? data.filter((d) => typeof d?.sn === 'string') : [] };
    }
    return this.listCache.data;
  }
  /** A nuvem devolve o último valor mesmo com o aparelho desligado: por isso a lista (online) é consultada junto. */
  async read(sn, { fresh = false } = {}) {
    const dev = (await this.list(fresh ? 0 : 20000)).find((d) => d.sn === sn);
    if (!dev) throw new EcoError('device', 'nolist');
    if (Number(dev.online) !== 1) return { online: false, data: {} };
    const data = await this.request('GET', 'device/quota/all', { sn });
    return { online: true, data: data && typeof data === 'object' ? data : {} };
  }
  async send(sn, core) { await this.request('PUT', 'device/quota', { sn, ...core }); }
  close() {}
}

// ---------------- API do aplicativo (não oficial) ----------------
/** Login com e-mail e senha: devolve só o necessário para o MQTT. A senha não fica guardada aqui. */
export async function privateLogin(email, password, host, env = process.env) {
  const base = baseOf(host, env), headers = { lang: 'en_US', 'content-type': 'application/json' };
  let login;
  try {
    login = await call(`${base}/auth/login`, { method: 'POST', headers, body: JSON.stringify({ email, password: Buffer.from(password).toString('base64'), scene: 'IOT_APP', userType: 'ECOFLOW' }) });
  } catch (e) { throw e.kind === 'net' ? e : new EcoError('login', e.code); }
  const token = login?.token, userId = String(login?.user?.userId ?? '');
  if (!token || !/^\w{1,40}$/.test(userId)) throw new EcoError('login');
  const c = await call(`${base}/iot-auth/app/certification`, { headers: { ...headers, authorization: `Bearer ${token}` } });
  const url = String(c?.url ?? ''), port = Number(c?.port);
  // o broker vem da resposta: só vale um domínio oficial
  if (!testApi(env) && !(/^[a-z0-9.-]+\.ecoflow\.com$/i.test(url) && port > 0 && port < 65536)) throw new EcoError('broker');
  if (!c?.certificateAccount || !c?.certificatePassword) throw new EcoError('login');
  return { userId, url, port, username: String(c.certificateAccount), password: String(c.certificatePassword), clientId: `ANDROID_${crypto.randomUUID().replaceAll('-', '').toUpperCase()}_${userId}` };
}

const REPLY_MS = (env) => Number(env.DECK_ECOFLOW_TIMEOUT_MS) || 6000;

export class PrivateSession {
  /** session: resultado de privateLogin; relogin(): novo login quando o broker recusa as credenciais. */
  constructor(session, { relogin, env = process.env } = {}) {
    this.session = session; this.relogin = relogin; this.env = env;
    this.cache = new Map(); this.subs = new Set(); this.waiting = new Map();
    this.client = null; this.connecting = null; this.failures = 0; this.retryAt = 0; this.reloginAt = 0; this.timeouts = 0; this.closed = false;
  }
  topics(sn) {
    const base = `/app/${this.session.userId}/${sn}/thing/property`;
    return { data: `/app/device/property/${sn}`, get: `${base}/get`, getReply: `${base}/get_reply`, set: `${base}/set`, setReply: `${base}/set_reply` };
  }
  async ensure() {
    if (this.closed) throw new EcoError('net');
    if (this.client?.connected) return this.client;
    this.connecting ??= this.open().finally(() => { this.connecting = null; });
    return this.connecting;
  }
  async open(again = false) {
    if (Date.now() < this.retryAt && !again) throw new EcoError('net', 'backoff');
    const s = this.session, local = testMqtt(this.env);
    const target = local ? { host: '127.0.0.1', port: Number(local.split(':').pop()), tls: false } : { host: s.url, port: s.port, tls: true };
    const client = new MqttClient({ ...target, clientId: s.clientId, username: s.username, password: s.password });
    client.onMessage = (topic, payload) => this.receive(topic, payload);
    try { await client.connect(); }
    catch (e) {
      // recuo crescente: 1 s, 2 s, 4 s... até 5 min
      this.retryAt = Date.now() + Math.min(300000, 1000 * 2 ** this.failures++);
      if (e.auth) {
        // credenciais vencidas: um novo login, no máximo a cada 10 min
        if (!again && this.relogin && Date.now() - this.reloginAt > 600000) {
          this.reloginAt = Date.now(); this.session = await this.relogin(); this.subs.clear();
          return this.open(true);
        }
        throw new EcoError('auth', 'mqtt');
      }
      throw new EcoError('net', 'mqtt');
    }
    if (this.closed) { client.close(); throw new EcoError('net'); }
    this.failures = 0; this.retryAt = 0; this.subs.clear(); this.client = client;
    return client;
  }
  async subscribe(sn) {
    const client = await this.ensure();
    if (this.subs.has(sn)) return client;
    const t = this.topics(sn);
    await client.subscribe([t.data, t.getReply, t.setReply]);
    this.subs.add(sn);
    return client;
  }
  receive(topic, payload) {
    let m; try { m = JSON.parse(payload.toString('utf8')); } catch { return; }   // aparelhos protobuf: ignorados
    const sn = /\/app\/device\/property\/([^/]+)$/.exec(topic)?.[1] ?? /\/([^/]+)\/thing\/property\/get_reply$/.exec(topic)?.[1];
    if (!sn) return;
    const entry = this.cache.get(sn) ?? { data: {}, online: null, at: 0 };
    if (topic.endsWith('/get_reply')) {
      if (m.operateType !== 'latestQuotas' || !m.data) return;
      entry.online = Number(m.data.online) === 1;
      if (entry.online && m.data.quotaMap) Object.assign(entry.data, m.data.quotaMap);
      entry.at = Date.now(); this.cache.set(sn, entry);
      const w = this.waiting.get(sn); this.waiting.delete(sn); w?.forEach((resolve) => resolve());
    } else if (m.params && typeof m.params === 'object') { Object.assign(entry.data, m.params); this.cache.set(sn, entry); }
  }
  /** Sempre pede o estado completo (latestQuotas): sem resposta, o estado é desconhecido. */
  async read(sn) {
    const client = await this.subscribe(sn);
    let timer;
    const reply = new Promise((resolve, reject) => {
      const list = this.waiting.get(sn) ?? []; list.push(resolve); this.waiting.set(sn, list);
      timer = setTimeout(() => reject(new EcoError('timeout')), REPLY_MS(this.env));
    });
    client.publish(this.topics(sn).get, JSON.stringify({ from: 'StreamDeckESP', id: String(999900000 + crypto.randomInt(10000, 99999)), version: '1.1', moduleType: 0, operateType: 'latestQuotas', params: {} }));
    try { await reply; this.timeouts = 0; }
    catch (e) {
      // telemetria congelada: reconectar recupera
      if (++this.timeouts >= 2) { this.timeouts = 0; this.client?.close(); this.client = null; }
      throw e;
    } finally { clearTimeout(timer); }
    const c = this.cache.get(sn);
    return { online: c.online, data: c.online ? { ...c.data } : {} };
  }
  async send(sn, core) {
    const client = await this.subscribe(sn);   // sem conexão, falha na hora: comando nunca fica na fila
    client.publish(this.topics(sn).set, JSON.stringify({ from: 'StreamDeckESP', id: String(999900000 + crypto.randomInt(10000, 99999)), version: '1.0', ...core }));
  }
  disconnect() { this.client?.close(); this.client = null; this.subs.clear(); }
  close() { this.closed = true; this.disconnect(); this.cache.clear(); }
}
