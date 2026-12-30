// Monitor de Recursos: uso de CPU, RAM, GPU, disco, rede (down/up) e bateria do computador (GET /api/resources).
// CPU, RAM e disco vêm do Node (igual em todos os sistemas); GPU, RAM "de verdade", rede e bateria vêm de platform.resources().
import fs from 'node:fs';
import os from 'node:os';
import { platform } from './platform/index.ts';
import type { BatteryInfo, NetCounters, ResourceWant } from './platform/types.ts';

export type DiskInfo = { percent: number; usedGB: number; totalGB: number };
export type NetRate = { downBps: number; upBps: number };
export type Resources = {
  cpu: number | null;
  ram: { percent: number; usedGB: number; totalGB: number };
  gpu: number | null;
  disk: DiskInfo | null;
  net: NetRate | null;
  battery: BatteryInfo | null;
};

const times = () => os.cpus().reduce((a, c) => { const t = c.times; a.idle += t.idle; a.total += t.user + t.nice + t.sys + t.idle + t.irq; return a; }, { idle: 0, total: 0 });
let prev = times(), cpu: number | null = null, at = 0, inflight: Promise<Resources> | null = null, last: Resources | null = null;
let diskCache: { at: number; value: DiskInfo | null } = { at: 0, value: null };
let batCache: { at: number; value: BatteryInfo | null } = { at: 0, value: null };
let prevNet: (NetCounters & { at: number }) | null = null, lastNet: NetRate | null = null, netAt = 0;
const GB = 1024 ** 3, round1 = (n: number) => Math.round(n * 10) / 10;
/** Base das unidades do DISCO, a mesma que o sistema mostra: decimal no macOS/Linux (GB = 10^9), binária no Windows (GB = 1024^3). RAM é sempre binária. */
export const DISK_UNIT = process.platform === 'win32' ? 1024 : 1000;
/** Acima disso, a amostra anterior de rede é velha demais: a taxa seria a média da pausa, então só se guarda a nova base. */
export const NET_GAP_MS = 30_000;
const DISK_WAIT_MS = 500;

type StatFs = { blocks: number; bfree: number; bavail: number; bsize: number };
/** Como o `df`: usado = total - livre; a reserva do root (bfree - bavail) não conta como usada, e o percentual é usado / (usado + disponível). */
export function diskFromStat(st: StatFs, unit = DISK_UNIT): DiskInfo | null {
  const total = st.blocks * st.bsize, used = Math.max(0, (st.blocks - st.bfree) * st.bsize), avail = Math.max(0, st.bavail * st.bsize);
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(used + avail) || used + avail <= 0) return null;
  return { percent: Math.min(100, Math.max(0, Math.round((100 * used) / (used + avail)))), usedGB: round1(used / unit ** 3), totalGB: round1(total / unit ** 3) };
}

/** Lê uso do disco da pasta do usuário (no macOS o volume de dados, no Linux o `/home` separado, no Windows a unidade do perfil). Assíncrono: pasta em disco de rede pode travar. */
export async function readDisk(target = os.homedir() || '/', statfs: (p: string) => Promise<StatFs> = fs.promises.statfs): Promise<DiskInfo | null> {
  try { return diskFromStat(await statfs(target)); } catch { return null; }
}

/** Atualiza o cache do disco (15 s). Espera no máximo meio segundo e nunca abre uma segunda leitura enquanto a primeira está presa. */
let diskJob: Promise<void> | null = null;
async function refreshDisk(): Promise<void> {
  if (!diskJob && (diskCache.at === 0 || Date.now() - diskCache.at >= 15_000)) diskJob = readDisk().then((value) => { diskCache = { at: Date.now(), value }; }).finally(() => { diskJob = null; });
  if (!diskJob) return;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([diskJob, new Promise<void>((r) => { timer = setTimeout(r, DISK_WAIT_MS); })]);
  clearTimeout(timer);
}

/** Taxa entre duas amostras. Com contadores por interface, só conta as presentes nas duas (uma que aparece ou reaparece não vira pico). */
export function netRate(prev: NetCounters, cur: NetCounters, sec: number): NetRate | null {
  let rx = 0, tx = 0, n = 0;
  if (prev.ifaces && cur.ifaces) {
    for (const [name, [r, t]] of Object.entries(cur.ifaces)) {
      const p = prev.ifaces[name]; if (!p || r < p[0] || t < p[1]) continue;
      rx += r - p[0]; tx += t - p[1]; n++;
    }
  } else if (cur.rx >= prev.rx && cur.tx >= prev.tx) { rx = cur.rx - prev.rx; tx = cur.tx - prev.tx; n = 1; }
  return n && sec > 0 ? { downBps: Math.round(rx / sec), upBps: Math.round(tx / sec) } : null;
}

/** Formata taxa de rede em KB/s ou MB/s (< 512 B/s vira "0 KB/s" para não redesenhar a tela com ruído ocioso). */
export function formatRate(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps) || bps < 0) return '--';
  if (bps < 512) return '0 KB/s';
  const kb = bps / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB/s`;
  const mb = kb / 1024;
  return mb < 100 ? `${mb.toFixed(1)} MB/s` : `${Math.round(mb)} MB/s`;
}

/** Formata tamanho em GB ou TB de forma compacta para caber nos botões. */
export function formatDiskSize(usedGB: number, totalGB: number, unit = DISK_UNIT): string {
  if (totalGB >= unit) return `${(usedGB / unit).toFixed(1)}/${(totalGB / unit).toFixed(1)} TB`;
  return `${Math.round(usedGB)}/${Math.round(totalGB)} GB`;
}

let flight = { net: false, battery: false };   // o que a leitura em andamento está consultando
/** Leitura atual (cache de 1,5 s; disco e bateria em cache de 15 s). `want` evita consultar rede/bateria quando nenhum botão os usa. */
export function readResources(want: ResourceWant = { net: true, battery: true }): Promise<Resources> {
  const now = Date.now();
  const needNet = want.net !== false, needBat = want.battery !== false;
  const freshNet = !needNet || (netAt > 0 && now - netAt < 1500);
  const freshBat = !needBat || (batCache.at > 0 && now - batCache.at < 15_000);
  if (last && now - at < 1500 && freshNet && freshBat) return Promise.resolve(last);
  if (inflight) {   // a leitura em andamento não cobre o pedido: espera e lê de novo
    if ((!needNet || flight.net) && (!needBat || flight.battery)) return inflight;
    return inflight.then(() => readResources(want), () => readResources(want));
  }
  flight = { net: needNet, battery: needBat };
  inflight = (async () => {
    try {
      const t = times(), dt = t.total - prev.total;
      if (dt > 0 && now - at > 200) { cpu = Math.min(100, Math.max(0, Math.round(100 * (1 - (t.idle - prev.idle) / dt)))); prev = t; }
      const queryBat = needBat && (batCache.at === 0 || now - batCache.at >= 15_000);
      const [extra] = await Promise.all([
        platform.resources({ net: needNet, battery: queryBat }).catch(() => ({ gpu: null, ramUsed: null, net: null, battery: null })),
        refreshDisk(),
      ]);
      const total = os.totalmem(), used = extra.ramUsed ?? total - os.freemem();
      if (queryBat && extra.battery !== undefined) batCache = { at: now, value: extra.battery };
      if (needNet) {
        netAt = now;
        if (extra.net) {
          const age = prevNet ? now - prevNet.at : 0;
          if (!prevNet || age > NET_GAP_MS) { lastNet = null; prevNet = { ...extra.net, at: now }; }
          else if (age > 200) { lastNet = netRate(prevNet, extra.net, age / 1000); prevNet = { ...extra.net, at: now }; }
        } else if (extra.net === null) { lastNet = null; prevNet = null; }
      }
      last = {
        cpu,
        ram: { percent: Math.round(100 * used / total), usedGB: round1(used / GB), totalGB: round1(total / GB) },
        gpu: extra.gpu === null ? null : Math.round(extra.gpu),
        disk: diskCache.value,
        net: lastNet,
        battery: batCache.value,
      };
      at = Date.now(); return last;
    } finally { inflight = null; }
  })();
  return inflight;
}

/** Leitura mais recente (sem consultar o sistema); null antes da primeira. */
export const lastResources = (): Resources | null => last;
/** Permite injetar uma leitura nos testes de renderização (sem tocar no sistema). */
export const _setLastResourcesForTest = (r: Resources | null): void => { last = r; };
export const RES_KINDS = ['cpu', 'gpu', 'ram', 'disk', 'net', 'battery', 'all'] as const;
export type ResKind = typeof RES_KINDS[number];
/** O que o botão mostra agora, em texto (muda só quando a imagem muda): serve de chave de cache. */
export function resKey(kind: string, r: Resources | null = last): string {
  if (!r) return '-';
  if (kind === 'cpu') return String(r.cpu);
  if (kind === 'gpu') return String(r.gpu);
  if (kind === 'ram') return String(r.ram.percent);
  if (kind === 'disk') return r.disk ? `${r.disk.percent}|${formatDiskSize(r.disk.usedGB, r.disk.totalGB)}` : 'null';
  if (kind === 'net') return r.net ? `${formatRate(r.net.downBps)}|${formatRate(r.net.upBps)}` : 'null';
  if (kind === 'battery') return r.battery ? `${r.battery.percent}|${r.battery.charging ? 1 : 0}` : 'null';
  return `${r.cpu}|${r.gpu}|${r.ram.percent}`;
}
/** Versão do ícone de cada botão de recursos ("pagina:slot" -> n): o servidor soma 1 quando o valor mostrado muda (invalida o cache de imagens e recarrega a prévia). */
export const resVer = new Map<string, number>();
