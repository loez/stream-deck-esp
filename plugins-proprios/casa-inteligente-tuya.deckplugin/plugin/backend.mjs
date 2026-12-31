// Escolhe por onde falar com o aparelho: rede local (quando dá) ou nuvem. Traduz os códigos da Tuya para os números de DP
// pela especificação de CADA aparelho. Valores são sempre absolutos, então repetir um comando pela nuvem é seguro.
import { PLUG_CATEGORIES, IR_CATEGORIES } from './devices.mjs';
import { LocalDevice, lanMode, allowedHost } from './local-device.mjs';
import { Discovery } from './local-discovery.mjs';
import { VERSIONS } from './local-protocol.mjs';

export const isLocalCategory = (c) => c === 'kt' || PLUG_CATEGORIES.has(c);
/** Códigos alternativos para a mesma coisa: localmente vão só os que o aparelho tem. */
const ALTERNATIVES = [['fan_speed_enum', 'fan'], ['gear_vertical', 'switch_horizontal', 'swing']];
const RETRY_AFTER_MS = 60_000;          // depois de falhar, usa a nuvem por um tempo em vez de fazer cada toque esperar
const KEY_REFRESH_EVERY_MS = 10 * 60_000;

/** Junta `functions` e `status` da especificação (e o dp_id das propriedades, se preciso) em { código: {dp,type,scale,...} }. */
export function parseSpec(specification, properties = []) {
  const ids = new Map(properties.filter((p) => p?.code && p.dp_id).map((p) => [p.code, p.dp_id]));
  const out = {};
  for (const item of [...(specification?.functions || []), ...(specification?.status || [])]) {
    const dp = Number(item?.dp_id || ids.get(item?.code));
    if (!item?.code || !Number.isInteger(dp) || dp <= 0 || out[item.code]) continue;
    let values = {};
    try { values = (typeof item.values === 'string' ? JSON.parse(item.values) : item.values) || {}; } catch { /* sem limites */ }
    const t = String(item.type || '').toLowerCase();
    const type = t.startsWith('bool') ? 'boolean' : t === 'integer' || t === 'value' ? 'integer' : t === 'enum' ? 'enum' : t;
    out[item.code] = {
      dp, type,
      ...(Number.isInteger(values.scale) ? { scale: values.scale } : {}),
      ...(typeof values.min === 'number' ? { min: values.min } : {}),
      ...(typeof values.max === 'number' ? { max: values.max } : {}),
      ...(Array.isArray(values.range) ? { range: values.range.map(String) } : {}),
    };
  }
  return out;
}

function encodeValue(f, value) {
  if (f.type === 'boolean') return typeof value === 'boolean' ? value : undefined;
  if (f.type === 'enum') return f.range?.find((x) => x.toLowerCase() === String(value).toLowerCase());
  if (f.type !== 'integer' || !Number.isFinite(Number(value))) return undefined;
  const raw = Math.round(Number(value) * 10 ** (f.scale || 0));
  return (f.min !== undefined && raw < f.min) || (f.max !== undefined && raw > f.max) ? undefined : raw;
}

/** [{code,value}] -> { dp: valor }, ou null se algo não tem como ir pela rede local. */
export function encodeCommands(spec, commands) {
  const dps = {};
  for (const { code, value } of commands) {
    const f = spec?.[code];
    if (!f) {
      const group = ALTERNATIVES.find((g) => g.includes(code));
      if (group && commands.some((c) => group.includes(c.code) && spec?.[c.code])) continue;
      return null;
    }
    const v = encodeValue(f, value);
    if (v === undefined) return null;
    dps[f.dp] = v;
  }
  return Object.keys(dps).length ? dps : null;
}

/** { dp: valor } -> [{code,value}] nas mesmas unidades que o applyStatus espera. */
export function decodeDps(spec, dps) {
  const out = [];
  for (const [code, f] of Object.entries(spec || {})) {
    let value = dps[f.dp];
    if (value === undefined || value === null) continue;
    if (f.type === 'integer') {
      // o applyStatus espera cur_power em décimos de watt
      value = code === 'cur_power' ? (Number(value) / 10 ** (f.scale ?? 1)) * 10 : Number(value) / 10 ** (f.scale || 0);
    } else if (f.type === 'enum') value = String(value).toLowerCase();
    out.push({ code, value });
  }
  return out;
}

export class Backend {
  /**
   * `config()` devolve a configuração global; `save()` grava; `targets()` = ids com botão; `onFound(id)` = achado na rede;
   * `onUpdate(id, lista, codigosQueMudaram)` = o aparelho mandou novidade; `log(texto, nível)` nunca recebe chave nem conteúdo.
   */
  constructor({ tuya, config, save, targets = () => [], onUpdate = () => {}, onFound = () => {}, log = () => {} }) {
    Object.assign(this, { tuya, config, save, targets, onUpdate, onFound, log });
    this.found = new Map();      // id -> { ip, version } (só na memória)
    this.links = new Map();      // id -> { signature, device, dps }
    this.failed = new Map();     // id -> { until, reason }
    this.specWait = new Map();
    this.specFailed = new Map();
    this.keysAt = 0;
    this.busyPorts = new Set();
    this.discovery = new Discovery({
      known: (id) => Boolean(this.config().localKeys?.[id]),
      missing: () => this.targets().some((id) => this.config().localKeys?.[id] && !this.address(id)),
      onFound: (d) => {
        const old = this.found.get(d.id);
        if (old && old.ip === d.ip && old.version === d.version) return;
        this.found.set(d.id, { ip: d.ip, version: d.version });
        this.failed.delete(d.id);
        this.onFound(d.id);
      },
      onBusy: (port) => { this.busyPorts.add(port); this.log(`local: UDP ${port} busy`, 'warn'); },
    });
  }

  get enabled() { return this.config().connection === 'auto' && !lanMode().disabled; }
  apply() { if (this.enabled) this.discovery.start(); else this.stop(); }
  stop() {
    this.discovery.stop();
    for (const l of this.links.values()) l.device.close();
    this.links.clear();
  }
  /** Esquece o que aprendeu (botão "Procurar de novo", troca de conta). */
  reset() {
    this.stop();
    this.found.clear(); this.failed.clear(); this.specFailed.clear(); this.busyPorts.clear();
    this.keysAt = 0;
    this.apply();
  }
  /** Ajuste de IP, versão ou chave de um aparelho: vale já. */
  forget(id) {
    this.links.get(id)?.device.close();
    this.links.delete(id);
    this.failed.delete(id);
  }

  address(id) {
    const manual = this.config().localHosts?.[id] || {}, seen = this.found.get(id) || {};
    const ip = manual.ip || seen.ip;
    if (!ip || !allowedHost(ip)) return null;
    const version = manual.version || seen.version || '';
    return { ip, version: VERSIONS.includes(version) ? version : '' };
  }

  /** Por que este aparelho iria pela nuvem ('' = vai pela rede local). */
  reason(id, category) {
    if (!this.enabled) return 'off';
    if (category.startsWith('infrared_') || IR_CATEGORIES.has(category)) return 'ir';
    if (!isLocalCategory(category)) return 'category';
    if (!this.config().localKeys?.[id]) return 'key';
    if (!this.address(id)) return 'ip';
    const f = this.failed.get(id);
    if (f && f.until > Date.now()) return f.reason;
    const spec = this.config().localSpecs?.[id];
    if (spec && !Object.keys(spec).length) return 'spec';
    return '';
  }

  async spec(id) {
    const saved = this.config().localSpecs?.[id];
    if (saved) return saved;
    if ((this.specFailed.get(id) || 0) > Date.now()) return null;
    if (!this.specWait.has(id)) {
      this.specWait.set(id, (async () => {
        const specification = await this.tuya.specification(id);
        const all = [...(specification?.functions || []), ...(specification?.status || [])];
        const properties = all.some((f) => !f.dp_id) ? await this.tuya.properties(id).catch(() => []) : [];
        const spec = parseSpec(specification, properties);
        const c = this.config();
        (c.localSpecs ??= {})[id] = spec;
        this.save();
        return spec;
      })().catch(() => { this.specFailed.set(id, Date.now() + RETRY_AFTER_MS); return null; })
        .finally(() => this.specWait.delete(id)));
    }
    return this.specWait.get(id);
  }

  link(id) {
    const key = this.config().localKeys[id], { ip, version } = this.address(id), signature = `${ip}|${version}|${key}`;
    let l = this.links.get(id);
    if (l?.signature === signature) return l;
    l?.device.close();
    l = { signature, dps: {} };
    l.device = new LocalDevice({ id, key, host: ip, version, onDps: (dps) => this.push(id, l, dps) });
    this.links.set(id, l);
    return l;
  }

  push(id, l, dps) {
    Object.assign(l.dps, dps);   // o aparelho manda atualizações parciais
    const spec = this.config().localSpecs?.[id];
    const changed = Object.keys(spec || {}).filter((c) => dps[spec[c].dp] !== undefined);
    if (!changed.length) return;
    const list = decodeDps(spec, l.dps);
    // sem saber se está ligado (só chegaram outros DPs), não dá para montar o estado: a próxima leitura resolve
    if (list.some((x) => x.code === 'switch' || x.code === 'switch_1' || x.code === 'power')) this.onUpdate(id, list, changed);
  }

  /** Falha local: registra, e diz se vale tentar de novo (a chave foi trocada). */
  async failure(id, error) {
    this.log(`local: ${error?.code || 'error'}`, 'warn');
    // Chave trocada (aparelho pareado de novo): a 3.4/3.5 acusa o HMAC; a 3.3 costuma só desligar ou calar.
    if (['auth', 'closed', 'timeout', 'frame'].includes(error?.code) && Date.now() - this.keysAt > KEY_REFRESH_EVERY_MS) {
      this.keysAt = Date.now();
      try {
        const { keys } = await this.tuya.devicesWithKeys();
        const c = this.config();
        if (keys[id] && c.localKeys && keys[id] !== c.localKeys[id]) {
          c.localKeys[id] = keys[id];
          this.save();
          return true;
        }
      } catch { /* segue pela nuvem */ }
    }
    this.failed.set(id, { until: Date.now() + RETRY_AFTER_MS, reason: error?.code === 'auth' ? 'auth' : 'failed' });
    return false;
  }

  /** Executa `op(link, spec)` pela rede local. Devolve undefined se for para usar a nuvem. */
  async local(id, category, op) {
    if (this.reason(id, category)) return undefined;
    const spec = await this.spec(id);
    if (!spec || !Object.keys(spec).length) return undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (this.reason(id, category)) break;   // a configuração pode ter mudado enquanto esperava
      try { return await op(this.link(id), spec); }
      catch (e) { if (!await this.failure(id, e)) break; }
    }
    return undefined;
  }

  async status(id, category) {
    const list = await this.local(id, category, async (l, spec) => {
      const power = ['switch_1', 'switch', 'power'].map((c) => spec[c]?.dp).filter(Boolean);
      if (!power.length) return null;
      const dps = await l.device.query([...new Set(Object.values(spec).map((f) => f.dp))]);
      Object.assign(l.dps, dps);
      if (!power.some((dp) => l.dps[dp] !== undefined)) return null;
      const meters = ['cur_current', 'cur_power', 'cur_voltage'].map((c) => spec[c]?.dp).filter(Boolean);
      if (meters.length) l.device.refresh(meters).catch(() => {});
      return decodeDps(spec, l.dps);
    });
    return list || this.tuya.status(id);
  }

  async command(id, category, commands) {
    const done = await this.local(id, category, async (l, spec) => {
      const dps = encodeCommands(spec, commands);
      if (!dps) return false;
      await l.device.set(dps);
      Object.assign(l.dps, dps);
      return true;
    });
    if (!done) await this.tuya.command(id, commands);
    return done ? 'local' : 'cloud';
  }
}
