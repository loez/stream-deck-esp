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

/** Lê uso do disco da pasta do usuário (no macOS lê o volume de dados, no Linux respeita `/home` separado e no Windows lê a unidade do perfil) via fs.statfsSync. */
export function readDisk(target = os.homedir() || '/'): DiskInfo | null {
  try {
    const st = fs.statfsSync(target), total = st.blocks * st.bsize, free = st.bavail * st.bsize;
    if (!Number.isFinite(total) || total <= 0) return null;
    const used = Math.max(0, total - Math.max(0, free));
    return { percent: Math.min(100, Math.max(0, Math.round(100 * used / total))), usedGB: round1(used / GB), totalGB: round1(total / GB) };
  } catch { return null; }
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
export function formatDiskSize(usedGB: number, totalGB: number): string {
  if (totalGB >= 1000) return `${(usedGB / 1000).toFixed(1)}/${(totalGB / 1000).toFixed(1)} TB`;
  return `${Math.round(usedGB)}/${Math.round(totalGB)} GB`;
}

/** Leitura atual (cache de 1,5 s; disco e bateria em cache de 15 s). `want` evita consultar rede/bateria quando nenhum botão os usa. */
export function readResources(want: ResourceWant = { net: true, battery: true }): Promise<Resources> {
  const now = Date.now();
  const needNet = want.net !== false, needBat = want.battery !== false;
  const freshNet = !needNet || (netAt > 0 && now - netAt < 1500);
  const freshBat = !needBat || (batCache.at > 0 && now - batCache.at < 15_000);
  if (last && now - at < 1500 && freshNet && freshBat) return Promise.resolve(last);
  inflight ??= (async () => {
    try {
      const t = times(), dt = t.total - prev.total;
      if (dt > 0 && now - at > 200) { cpu = Math.min(100, Math.max(0, Math.round(100 * (1 - (t.idle - prev.idle) / dt)))); prev = t; }
      const queryBat = needBat && (batCache.at === 0 || now - batCache.at >= 15_000);
      const extra = await platform.resources({ net: needNet, battery: queryBat }).catch(() => ({ gpu: null, ramUsed: null, net: null, battery: null }));
      const total = os.totalmem(), used = extra.ramUsed ?? total - os.freemem();
      if (diskCache.at === 0 || now - diskCache.at >= 15_000) diskCache = { at: now, value: readDisk() };
      if (queryBat && extra.battery !== undefined) batCache = { at: now, value: extra.battery };
      if (needNet) {
        netAt = now;
        if (extra.net) {
          if (prevNet && now - prevNet.at > 200 && extra.net.rx >= prevNet.rx && extra.net.tx >= prevNet.tx) {
            const sec = (now - prevNet.at) / 1000;
            lastNet = { downBps: Math.max(0, Math.round((extra.net.rx - prevNet.rx) / sec)), upBps: Math.max(0, Math.round((extra.net.tx - prevNet.tx) / sec)) };
          }
          prevNet = { rx: extra.net.rx, tx: extra.net.tx, at: now };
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
