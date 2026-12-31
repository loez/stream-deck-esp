// Cliente mínimo da API REST do GitHub (só GET), com pedidos em fila (um por vez), ETag/Last-Modified e respeito aos limites.
// Documentação: https://docs.github.com/en/rest (search/search, activity/notifications, actions/workflow-runs, best practices).
// Nada daqui registra o token nem o corpo das respostas.

export class GhError extends Error {
  /** kind: 'noauth' | 'auth' | 'forbidden' | 'notfound' | 'rate' | 'offline' | 'http' */
  constructor(kind, status = 0, until = 0) { super(status ? `${kind} (HTTP ${status})` : kind); this.kind = kind; this.status = status; this.until = until; }
}

/** DECK_GITHUB_API só vale para um servidor falso nesta máquina (testes): o token nunca vai para outro endereço. */
export const apiBase = (env = process.env) => (/^http:\/\/127\.0\.0\.1:\d+$/.test(env.DECK_GITHUB_API || '') ? env.DECK_GITHUB_API : 'https://api.github.com');

export class Api {
  /** getToken: () => Promise<string|null>. */
  constructor(getToken, { base = apiBase(), timeoutMs = 15_000 } = {}) {
    this.getToken = getToken; this.base = base; this.timeoutMs = timeoutMs;
    this.cache = new Map(); this.blocked = new Map(); this.tail = Promise.resolve();
  }
  reset() { this.cache.clear(); this.blocked.clear(); }
  /** Devolve { data, next (há mais páginas), poll (segundos pedidos pelo GitHub) }. `resource`: 'core' | 'search' (cotas separadas). */
  get(url, resource = 'core') {
    const run = this.tail.then(() => this._get(url, resource));
    this.tail = run.catch(() => {});
    return run;
  }
  async _get(url, resource) {
    const until = Math.max(this.blocked.get(resource) || 0, this.blocked.get('all') || 0);
    if (until > Date.now()) throw new GhError('rate', 0, until);
    const token = await this.getToken();
    if (!token) throw new GhError('noauth');
    const old = this.cache.get(url);
    const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'stream-deck-esp-github-plugin', Authorization: `Bearer ${token}` };
    if (old?.etag) headers['If-None-Match'] = old.etag;
    else if (old?.modified) headers['If-Modified-Since'] = old.modified;
    let res;
    try { res = await fetch(this.base + url, { headers, redirect: 'follow', signal: AbortSignal.timeout(this.timeoutMs) }); }
    catch { throw new GhError('offline'); }
    const h = res.headers, num = (k) => Number(h.get(k)) || 0;
    const reset = h.get('x-ratelimit-remaining') === '0' ? num('x-ratelimit-reset') * 1000 : 0;
    const poll = num('x-poll-interval');
    if (reset > Date.now()) this.blocked.set(resource, reset);
    if (res.status === 304 && old) return { ...old.value, poll: poll || old.value.poll };
    if (res.status === 200) {
      let data; try { data = await res.json(); } catch { throw new GhError('http', 200); }
      const value = { data, next: /rel="next"/.test(h.get('link') || ''), poll };
      this.cache.set(url, { etag: h.get('etag'), modified: h.get('last-modified'), value });
      return value;
    }
    const body = await res.text().catch(() => '');
    const retry = num('retry-after');
    if (res.status === 429 || (res.status === 403 && (retry || reset || /rate limit/i.test(body)))) {
      // limite principal: esperar o reset da cota; secundário: o que o GitHub pedir (retry-after) ou ao menos 1 minuto, para tudo
      const wait = retry ? Date.now() + retry * 1000 : reset || Date.now() + 60_000;
      this.blocked.set(reset && !retry ? resource : 'all', wait);
      throw new GhError('rate', res.status, wait);
    }
    throw new GhError({ 401: 'auth', 403: 'forbidden', 404: 'notfound' }[res.status] || 'http', res.status);
  }
}
