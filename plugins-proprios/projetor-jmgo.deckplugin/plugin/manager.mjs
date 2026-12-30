// Mantém a ligação com o projetor: conectar, reconectar com espera crescente, reencontrar (mDNS), ligar (Wake-on-LAN) e parear.
import { connectRemote, startPairing, KEY, REMOTE_PORT, PAIRING_PORT } from './androidtv.mjs';
import { mdnsSearch, scanPort, lookupMac, wakeOnLan, normalizeMac } from './network.mjs';

/** Nome ou IP aceito como endereço (nada de caminho, porta ou espaço). */
export const cleanHost = (h) => { const x = String(h || '').trim(); return /^[A-Za-z0-9._-]{1,253}$/.test(x) ? x : ''; };

export class Manager {
  /** config: { host, mdnsName, mac, cert, key }. opts: onChange(), save(config), log(texto), deps (troca nos testes). */
  constructor(config, { onChange, save, log, deps } = {}) {
    this.config = config;
    this.onChange = onChange || (() => {});
    this.save = save || (() => {});
    this.log = log || (() => {});
    this.deps = { connectRemote, startPairing, mdnsSearch, scanPort, lookupMac, wakeOnLan, remotePort: REMOTE_PORT, pairingPort: PAIRING_PORT, powerFallbackMs: 1500, ...deps };
    this.state = { connected: false, power: false, volume: null, muted: false, blocked: false, pairing: 'idle', pairingError: '' };
    this.wanted = false;   // há botão usando o projetor
    this.remote = null;
    this.pairing = null;
    this.timer = null;
    this.attempts = 0;
  }

  get paired() { return Boolean(this.config.cert && this.config.key); }
  set(patch) { Object.assign(this.state, patch); this.onChange(); }
  snapshot() { return { ...this.state, paired: this.paired, host: this.config.host || '', mac: this.config.mac || '' }; }

  start() { if (!this.wanted) { this.wanted = true; this.connect(); } }
  stop() { this.wanted = false; this.drop(); this.set({ connected: false, power: false }); }
  drop() {
    clearTimeout(this.timer); this.timer = null;
    this.remote?.close(); this.remote = null;
  }

  connect() {
    this.drop();
    if (!this.wanted || this.pairing || !this.paired || !this.config.host) return this.set({ connected: false, power: false });
    const remote = this.deps.connectRemote({
      host: this.config.host, port: this.deps.remotePort, cert: this.config.cert, key: this.config.key,
      onReady: () => {
        if (this.remote !== remote) return;
        this.attempts = 0;
        this.log('conectado ao projetor');
        this.set({ connected: true, blocked: false });
        this.learn();
      },
      onState: (s) => { if (this.remote === remote) this.set(s); },
      onClose: (code) => { if (this.remote === remote) this.lost(code); },
    });
    this.remote = remote;
  }

  lost(code) {
    this.remote = null;
    if (this.state.connected) this.log(`ligação com o projetor perdida${code ? ` (${code})` : ''}`);
    this.attempts++;
    // Desligado, o projetor sai da rede: sem ligação, considera desligado.
    this.set({ connected: false, power: false, blocked: code === 'EHOSTUNREACH' && process.platform === 'darwin' });
    if (this.attempts % 3 === 0) this.rediscover();
    this.schedule(Math.min(2000 * 2 ** (this.attempts - 1), 30_000));
  }
  schedule(ms) { if (this.wanted && !this.timer) this.timer = setTimeout(() => { this.timer = null; this.connect(); }, ms); }

  /** O IP pode mudar no roteador: procura o mesmo aparelho pelo nome anunciado. */
  async rediscover() {
    if (!this.config.mdnsName || this.searching) return;
    this.searching = true;
    try {
      const match = (await this.deps.mdnsSearch()).find((d) => d.hostname === this.config.mdnsName);
      if (match && match.host !== this.config.host) {
        this.config.host = match.host; this.save();
        this.log('o projetor mudou de endereço');
        this.attempts = 0; this.connect();
      }
    } finally { this.searching = false; }
  }

  /** Conectado: aprende o nome anunciado (para reencontrar) e o MAC (para ligar). */
  async learn() {
    try {
      const host = this.config.host;
      const mac = await this.deps.lookupMac(host);
      const name = (await this.deps.mdnsSearch()).find((d) => d.host === host)?.hostname;
      if (host !== this.config.host) return;
      if ((mac && mac !== this.config.mac) || (name && name !== this.config.mdnsName)) {
        if (mac) this.config.mac = mac;
        if (name) this.config.mdnsName = name;
        this.save(); this.onChange();
      }
    } catch { /* fica para a próxima ligação */ }
  }

  setTarget({ host, mac }) {
    if (mac !== undefined) this.config.mac = normalizeMac(mac);
    const next = host === undefined ? this.config.host : cleanHost(host);
    if (next !== this.config.host) { this.config.host = next; this.config.mdnsName = ''; this.attempts = 0; this.connect(); }
    this.save(); this.onChange();
  }

  async search() {
    const found = await this.deps.mdnsSearch();
    return found.length ? found : this.deps.scanPort({ port: this.deps.remotePort });
  }

  key(code) {
    if (this.remote?.sendKey(code)) return true;
    this.attempts = 0;
    if (this.timer) this.connect();   // aperto com o aparelho fora: tenta já
    return false;
  }
  volumeUp() { return this.key(KEY.VOLUME_UP); }
  volumeDown() { return this.key(KEY.VOLUME_DOWN); }
  mute() { return this.key(KEY.VOLUME_MUTE); }

  /** Devolve 'off', 'on', 'wol' (mandou o Wake-on-LAN), 'nomac' ou 'offline'. */
  async togglePower() {
    if (this.state.connected) {
      if (this.state.power) return this.key(KEY.POWER) ? 'off' : 'offline';
      if (!this.key(KEY.WAKEUP)) return 'offline';
      // WAKEUP não alterna; o POWER (que alterna) só vai se ele não acordar.
      setTimeout(() => { if (this.state.connected && !this.state.power) this.key(KEY.POWER); }, this.deps.powerFallbackMs);
      return 'on';
    }
    if (!this.config.mac) { this.key(KEY.WAKEUP); return 'nomac'; }
    await this.deps.wakeOnLan(this.config.mac);
    this.attempts = 0;
    clearTimeout(this.timer); this.timer = null;
    this.schedule(3000);
    return 'wol';
  }

  pair() {
    if (!this.config.host) return this.set({ pairing: 'failed', pairingError: 'sem-endereco' });
    this.pairing?.cancel();
    this.drop();
    const pairing = this.deps.startPairing({ host: this.config.host, port: this.deps.pairingPort, onWaitingCode: () => { if (this.pairing === pairing) this.set({ pairing: 'code', pairingError: '' }); } });
    this.pairing = pairing;
    this.set({ connected: false, pairing: 'starting', pairingError: '' });
    pairing.done.then((identity) => {
      if (this.pairing !== pairing) return;
      this.pairing = null;
      Object.assign(this.config, identity); this.save();
      this.log('pareamento concluído');
      this.set({ pairing: 'success' });
      this.attempts = 0; this.connect();
    }, (e) => {
      if (this.pairing !== pairing) return;
      this.pairing = null;
      this.log(`pareamento falhou: ${e.message}`);
      this.set({ pairing: 'failed', pairingError: e.message });
      this.connect();
    });
  }
  code(value) {
    if (!this.pairing) return false;
    const ok = this.pairing.submit(value);
    if (!ok && !/^[0-9a-f]{6}$/i.test(String(value || '').trim())) this.set({ pairingError: 'formato' });
    return ok;
  }
  cancelPairing() {
    if (!this.pairing) return;
    const p = this.pairing; this.pairing = null; p.cancel();
    this.set({ pairing: 'idle', pairingError: '' });
    this.connect();
  }
  forget() {
    delete this.config.cert; delete this.config.key;
    this.save(); this.drop();
    this.set({ connected: false, power: false, pairing: 'idle' });
  }
}
