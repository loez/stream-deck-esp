// Eventos do computador para plugins: tela bloqueada/desbloqueada, suspensão/despertar, app em foco e apps abertos/fechados.
// Tudo é opcional: o plugin declara em "events" no plugin.json o que quer. Sem ninguém interessado, nada é consultado (nenhum relógio roda aqui).
// Do app só vai o identificador e o nome, nunca o título de janela.
import fs from 'node:fs';
import { RUNNING_FILE } from './env.ts';
import { readFront, watchFront, frontAge } from './focus.ts';
import { isLocked } from './lock.ts';
import { platform } from './platform/index.ts';
import type { Front, RunningApp } from './platform/types.ts';

export const EVENT_NAMES = ['lock', 'unlock', 'suspend', 'resume', 'frontApp', 'appLaunch', 'appExit'] as const;
export type EventName = (typeof EVENT_NAMES)[number];
export type PowerEvent = 'lock' | 'unlock' | 'suspend' | 'resume';
export type AppRef = { id: string; name: string };
export type EventSend = (event: EventName, app?: AppRef) => void;
export const WATCH_MAX = 32;

export const eventList = (v: unknown): EventName[] => (Array.isArray(v) ? EVENT_NAMES.filter((e) => v.includes(e)) : []);
export const appList = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((a): a is string => typeof a === 'string' && !!a.trim() && a.length <= 200).map((a) => a.trim()))].slice(0, WATCH_MAX) : []);

type Listener = { events: ReadonlySet<EventName>; apps: string[]; front: string; open: Map<string, string>; send: EventSend };
const FRONT_MS = 1000, APPS_MS = 3000;

async function readRunning(): Promise<RunningApp[] | null> {
  if (RUNNING_FILE) {
    try { return fs.readFileSync(RUNNING_FILE, 'utf8').split('\n').filter((l) => l.trim()).map((l) => { const [id, name] = l.trim().split('|'); return { ids: [id!, name || id!], name: name || id! }; }); } catch { return null; }
  }
  return (await platform.runningApps?.()) ?? null;
}

export class PluginEvents {
  private listeners = new Map<object, Listener>();
  private front: Front | null = null;
  private running: RunningApp[] | null = null;
  private frontTimer?: NodeJS.Timeout; private appsTimer?: NodeJS.Timeout; private unwatchFront?: () => void;
  private busy = false;

  /** (Re)registra um plugin que acabou de se conectar; `events` vazio = não recebe nada. */
  add(key: object, events: readonly EventName[], apps: string[], send: EventSend): void {
    this.listeners.delete(key);
    if (!events.length) { this.update(); return; }
    const l: Listener = { events: new Set(events), apps: [...apps], front: '', open: new Map(), send };
    this.listeners.set(key, l);
    if (isLocked() && l.events.has('lock')) send('lock');
    this.update();
    this.tellFront(l);
    this.tellApps(l);
  }
  remove(key: object): void { if (this.listeners.delete(key)) this.update(); }
  /** O plugin trocou a lista de apps que quer acompanhar (só vale se ele declarou appLaunch/appExit). */
  setApps(key: object, apps: string[]): void {
    const l = this.listeners.get(key); if (!l || !wantsApps(l.events)) return;
    l.apps = apps;
    for (const id of [...l.open.keys()]) if (!apps.includes(id)) l.open.delete(id);
    this.update();
    this.tellApps(l);
  }
  power(event: PowerEvent): void { for (const l of this.listeners.values()) if (l.events.has(event)) l.send(event); }
  stop(): void { this.listeners.clear(); this.update(); }
  /** O que está sendo consultado agora (testes). */
  polling(): { front: boolean; apps: boolean } { return { front: !!this.frontTimer, apps: !!this.appsTimer }; }

  private update(): void {
    const all = [...this.listeners.values()];
    const front = all.some((l) => l.events.has('frontApp')), apps = all.some((l) => wantsApps(l.events) && l.apps.length);
    if (front && !this.frontTimer) {
      this.unwatchFront = watchFront((f) => this.onFront(f));
      const poll = () => { if (frontAge() >= FRONT_MS - 100) void readFront(); };   // com a troca automática ligada ela já lê a cada 0,6 s: aqui não se consulta nada a mais
      this.frontTimer = setInterval(poll, FRONT_MS); this.frontTimer.unref(); poll();
    } else if (!front && this.frontTimer) { clearInterval(this.frontTimer); this.frontTimer = undefined; this.unwatchFront?.(); this.front = null; }
    if (apps && !this.appsTimer) {
      this.appsTimer = setInterval(() => void this.pollApps(), APPS_MS); this.appsTimer.unref(); void this.pollApps();
    } else if (!apps && this.appsTimer) { clearInterval(this.appsTimer); this.appsTimer = undefined; this.running = null; platform.stopRunningApps?.(); }
  }
  private onFront(f: Front | null): void {
    if (!f || platform.transient.has(f.bundle.toLowerCase())) return;
    this.front = f;
    for (const l of this.listeners.values()) this.tellFront(l);
  }
  private tellFront(l: Listener): void {
    const f = this.front; if (!f || !l.events.has('frontApp') || l.front === f.bundle) return;
    l.front = f.bundle; l.send('frontApp', { id: f.bundle, name: f.name });
  }
  private async pollApps(): Promise<void> {
    if (this.busy) return; this.busy = true;
    try {
      const r = await readRunning();
      if (!r || !this.appsTimer) return;   // sem leitura: não se inventa que os apps fecharam
      this.running = r;
      for (const l of this.listeners.values()) this.tellApps(l);
    } finally { this.busy = false; }
  }
  private tellApps(l: Listener): void {
    if (!this.running || !wantsApps(l.events)) return;
    for (const id of l.apps) {
      const want = id.toLowerCase(), hit = this.running.find((a) => a.ids.some((x) => x.toLowerCase() === want));
      if (hit && !l.open.has(id)) { l.open.set(id, hit.name); if (l.events.has('appLaunch')) l.send('appLaunch', { id, name: hit.name }); }
      else if (!hit && l.open.has(id)) { const name = l.open.get(id)!; l.open.delete(id); if (l.events.has('appExit')) l.send('appExit', { id, name }); }
    }
  }
}
const wantsApps = (e: ReadonlySet<EventName>): boolean => e.has('appLaunch') || e.has('appExit');
