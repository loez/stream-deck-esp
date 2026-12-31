// Troca automática de página pelo app em foco (como o "perfil por aplicativo" do Ulanzi Studio): páginas podem ser vinculadas a apps;
// quando um deles vem para a frente, a placa mostra a página dele; quando ele perde o foco para um app sem vínculo, vai para a página principal (Store.homeId).
// O app da frente vem de platform.front() a cada 0,6 s (macOS: lsappinfo, sem permissão de Acessibilidade; Windows: GetForegroundWindow; Linux: xdotool, só X11).
import fs from 'node:fs';
import { FRONT_FILE } from './env.ts';
import { platform } from './platform/index.ts';
import type { Front } from './platform/index.ts';
import type { Store, Page } from './config.ts';

export type { Front } from './platform/index.ts';
/** App que está na frente agora (ou null se não deu para saber). */
export async function readFront(): Promise<Front | null> {
  const f = await readFrontNow();
  frontReadAt = Date.now();
  for (const w of frontWatchers) w(f);
  return f;
}
// Quem mais quer saber do app em foco (os eventos de plugin) aproveita as leituras que a troca automática já faz.
const frontWatchers = new Set<(f: Front | null) => void>();
let frontReadAt = 0;
export function watchFront(cb: (f: Front | null) => void): () => void { frontWatchers.add(cb); return () => { frontWatchers.delete(cb); }; }
/** Há quanto tempo (ms) o app em foco foi lido pela última vez. */
export const frontAge = (): number => Date.now() - frontReadAt;
async function readFrontNow(): Promise<Front | null> {
  if (FRONT_FILE) {
    try { const [bundle, name] = fs.readFileSync(FRONT_FILE, 'utf8').trim().split('|'); return bundle ? { bundle, name: name || bundle } : null; } catch { return null; }
  }
  return platform.front();
}

/** O app em foco é o próprio Stream Deck ESP (janela de configuração)? O app Electron informa seus nomes em DECK_SELF_APP; sem isso (servidor avulso, testes) nunca é. */
export async function frontIsSelf(): Promise<boolean> {
  const ids = (process.env.DECK_SELF_APP ?? '').toLowerCase().split('|').filter(Boolean); if (!ids.length) return false;
  const f = await readFront(); return !!f && (ids.includes(f.bundle.toLowerCase()) || ids.includes(f.name.toLowerCase()));
}

export class AutoSwitch {
  readonly store: Store;
  front: Front | null = null;
  private auto = false;   // a página atual foi escolhida pelo vínculo (ao sair do app, vai para a principal)
  private timer?: NodeJS.Timeout;
  private busy = false;
  constructor(store: Store) { this.store = store; }

  start(): void { this.timer = setInterval(() => void this.tick(), 600); void this.tick(); }
  stop(): void { clearInterval(this.timer); }
  private async tick(): Promise<void> {
    if (this.busy) return; this.busy = true;
    try { const f = await readFront(); if (f) this.onFront(f); } finally { this.busy = false; }
  }
  enabled(): boolean { return this.store.cfg.autoswitch !== false; }

  /** Página vinculada ao app (por bundle id; sem bundle, pelo nome). A primeira na ordem das páginas vence. */
  pageFor(f: Front): Page | undefined {
    return this.store.cfg.pages.find((pg) => pg.apps?.some((a) => (a.bundle ? a.bundle.toLowerCase() === f.bundle.toLowerCase() : a.name.toLowerCase() === f.name.toLowerCase())));
  }

  onFront(f: Front): void {
    if (platform.transient.has(f.bundle.toLowerCase())) return;
    const changed = this.front?.bundle !== f.bundle; this.front = f;
    if (changed && this.enabled()) this.apply(f);   // só age quando o app em foco MUDA: uma escolha manual de página vale até a próxima troca de app
  }
  private apply(f: Front): void {
    const target = this.pageFor(f);
    if (target) { this.auto = true; this.store.switchTo(target.id, false); }
    else if (this.auto) this.goHome();
  }
  private goHome(): void {
    this.auto = false;
    this.store.switchTo(this.store.homeId(), false);
  }
  /** Chamado ao ligar/desligar a troca automática ou editar os vínculos. */
  refresh(): void {
    if (!this.enabled()) { if (this.auto) this.goHome(); return; }
    if (this.front) this.apply(this.front);
  }
  status(): { front: Front | null; enabled: boolean; on: boolean } { return { front: this.front, enabled: this.enabled(), on: this.auto }; }
}
