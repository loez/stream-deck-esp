// Cliente do obs-websocket 5.x (o servidor WebSocket que vem no OBS Studio 28+), escrito a partir da especificação oficial:
// https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md
// Mensagens {op, d}: 0 Hello, 1 Identify, 2 Identified, 5 Event, 6 Request, 7 RequestResponse. A senha nunca é registrada.
import { createHash } from 'node:crypto';

const b64sha = (s) => createHash('sha256').update(s).digest('base64');
/** authentication = base64(sha256(base64(sha256(senha + salt)) + challenge)) */
export const authString = (password, salt, challenge) => b64sha(b64sha(password + salt) + challenge);
const EVENTS = 1 | 2 | 4 | 8 | 64;   // General, Config (troca de coleção de cenas), Scenes, Inputs, Outputs
const AUTH_FAILED = 4009;

export class Obs {
  /** on: { state(estado), ready(), event(tipo, dados) }. estado: 'off' | 'connecting' | 'on' | 'auth' */
  constructor(on, { retryMs = 4000, timeoutMs = 5000 } = {}) {
    this.on = on; this.retryMs = retryMs; this.timeoutMs = timeoutMs;
    this.ws = null; this.state = 'off'; this.cfg = null; this.timer = null; this.pending = new Map(); this.n = 0;
  }
  _set(state) { if (state !== this.state) { this.state = state; this.on.state?.(state); } }
  /** cfg = { host, port, password } (null = desligar). */
  configure(cfg) { this.close(); this.cfg = cfg; if (cfg) this._open(); }
  close() {
    clearTimeout(this.timer); this.cfg = null;
    const ws = this.ws; this.ws = null; try { ws?.close(); } catch { /* já fechado */ }
    this._drop(); this._set('off');
  }
  _drop() { for (const p of this.pending.values()) { clearTimeout(p.t); p.reject(new Error('desconectado')); } this.pending.clear(); }
  _open() {
    const cfg = this.cfg; if (!cfg) return;
    this._set('connecting');
    let ws;
    try { ws = new WebSocket(`ws://${cfg.host.includes(':') && !cfg.host.startsWith('[') ? `[${cfg.host}]` : cfg.host}:${cfg.port}`, ['obswebsocket.json']); }
    catch { this._set('off'); return this._retry(); }
    this.ws = ws;
    ws.onmessage = (ev) => { if (ws !== this.ws) return; let m; try { m = JSON.parse(String(ev.data)); } catch { return; } this._message(m); };
    ws.onerror = () => { /* o motivo vem no close */ };
    ws.onclose = (ev) => {
      if (ws !== this.ws) return;
      this.ws = null; this._drop();
      if (ev.code === AUTH_FAILED) return this._set('auth');   // senha errada: não insiste até a configuração mudar
      this._set('off'); this._retry();
    };
  }
  _retry() { clearTimeout(this.timer); this.timer = setTimeout(() => this._open(), this.retryMs); }
  _send(op, d) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ op, d })); }
  _message({ op, d }) {
    if (op === 0) {
      const a = d?.authentication;
      if (a && !this.cfg.password) { const ws = this.ws; this.ws = null; try { ws.close(); } catch { /* */ } return this._set('auth'); }
      this._send(1, { rpcVersion: 1, eventSubscriptions: EVENTS, ...(a ? { authentication: authString(this.cfg.password, a.salt, a.challenge) } : {}) });
    } else if (op === 2) { this._set('on'); this.on.ready?.(); }
    else if (op === 5) this.on.event?.(d.eventType, d.eventData || {});
    else if (op === 7) {
      const p = this.pending.get(d.requestId); if (!p) return;
      this.pending.delete(d.requestId); clearTimeout(p.t);
      if (d.requestStatus?.result) p.resolve(d.responseData || {}); else p.reject(new Error(d.requestStatus?.comment || `código ${d.requestStatus?.code}`));
    }
  }
  request(requestType, requestData) {
    if (this.state !== 'on') return Promise.reject(new Error('desconectado'));
    const requestId = String(++this.n);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(requestId); reject(new Error('o OBS não respondeu')); }, this.timeoutMs);
      this.pending.set(requestId, { resolve, reject, t });
      this._send(6, { requestType, requestId, ...(requestData ? { requestData } : {}) });
    });
  }
}
