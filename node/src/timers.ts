// Cronômetro e contagem regressiva (ação `widget`, kind "stopwatch" | "countdown"). O tempo é calculado a partir do relógio (não por somas de 1 s), então continua
// certo com a página fora da tela. O estado vive na memória, pela identificação `tid` da ação (não pela posição): sobrevive a trocar de página e de perfil, e é
// perdido quando o app é reiniciado. Toque = começar/pausar; segurar = zerar.
import { randomUUID } from 'node:crypto';
import { createCanvas } from '@napi-rs/canvas';
import type { Canvas } from '@napi-rs/canvas';
import { fillCard } from './card.ts';
import { tr } from './i18n.ts';
import type { Action } from './config.ts';

export const TIMER_KINDS = ['stopwatch', 'countdown'] as const;
export const COUNT_MAX = 24 * 3600, COUNT_DEF = 300;
export const BLINK_MS = 60_000, AGAIN_MS = 2000;
export const isTimer = (a: Action | Record<string, unknown> | null | undefined): boolean => !!a && a.type === 'widget' && (TIMER_KINDS as readonly unknown[]).includes(a.kind);
export const newTid = (): string => randomUUID();

/** Normaliza os campos próprios da ação (chamado por cleanAction). */
export function cleanTimer(A: Record<string, any>): Record<string, unknown> {
  const tid = typeof A.tid === 'string' && /^[0-9a-f-]{8,36}$/i.test(A.tid) ? A.tid : newTid();
  if (A.kind !== 'countdown') return { tid };
  const n = Number(A.seconds ?? COUNT_DEF);
  if (!Number.isInteger(n) || n < 1 || n > COUNT_MAX) throw new Error('tempo da contagem: de 1 segundo a 24 horas');
  return { tid, seconds: n, ...(A.sound === false ? { sound: false } : {}) };
}

type State = { kind: string; seconds: number; elapsed: number; since: number | null; doneAt: number | null; touched: number; sound: boolean };
const states = new Map<string, State>();
export type Phase = 'idle' | 'running' | 'paused' | 'done';
export type View = { kind: string; phase: Phase; secs: number; frac: number; blink: boolean };

const stateFor = (a: Action): State | undefined => { const s = states.get(String(a.tid)); return s && s.kind === a.kind && (a.kind !== 'countdown' || s.seconds === Number(a.seconds)) ? s : undefined; };   // mudou o tempo: recomeça
const spent = (s: State, now: number): number => s.elapsed + (s.since === null ? 0 : Math.max(0, now - s.since));

export function view(a: Action, now = Date.now()): View {
  const s = stateFor(a), total = a.kind === 'countdown' ? Number(a.seconds ?? COUNT_DEF) : 0, ms = s ? spent(s, now) : 0;
  const done = total > 0 && ms >= total * 1000, phase: Phase = done ? 'done' : !s ? 'idle' : s.since !== null ? 'running' : 'paused';
  const secs = total ? Math.max(0, Math.ceil(total - ms / 1000)) : Math.floor(ms / 1000);
  const age = done && s ? now - (s.doneAt ?? now) : 0;
  return { kind: String(a.kind), phase, secs, frac: total ? Math.max(0, Math.min(1, 1 - ms / 1000 / total)) : 0, blink: done && age < BLINK_MS && Math.floor(age / 1000) % 2 === 1 };
}
/** Muda só quando a imagem muda: é o que decide redesenhar (no máximo uma vez por segundo). */
export const timerKey = (a: Action, now = Date.now()): string => { const v = view(a, now); return `${a.tid}|${v.phase}|${v.secs}|${v.blink ? 1 : 0}`; };
export const timerText = (secs: number): string => { const h = Math.floor(secs / 3600), m = Math.floor(secs / 60) % 60, s = secs % 60, p = (n: number) => String(n).padStart(2, '0'); return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`; };

export function reset(a: Action): void { states.delete(String(a.tid)); }
/** Toque: parado/pausado começa; rodando pausa; terminado zera. */
export function tap(a: Action, now = Date.now()): 'iniciado' | 'pausado' | 'zerado' {
  const v = view(a, now), s = stateFor(a);
  if (v.phase === 'done') { reset(a); return 'zerado'; }
  if (s && s.since !== null) { s.elapsed = spent(s, now); s.since = null; s.touched = now; return 'pausado'; }
  if (s) { s.since = now; s.touched = now; }
  else states.set(String(a.tid), { kind: String(a.kind), seconds: Number(a.seconds ?? 0), elapsed: 0, since: now, doneAt: null, touched: now, sound: a.sound !== false });
  return 'iniciado';
}
/** Onde não existe "segurar" (carrossel, faixa do N4): tocar de novo até 2 s depois de pausar zera. */
export function tapNoHold(a: Action, now = Date.now()): 'iniciado' | 'pausado' | 'zerado' {
  const s = stateFor(a);
  if (s && s.since === null && now - s.touched < AGAIN_MS && view(a, now).phase === 'paused') { reset(a); return 'zerado'; }
  return tap(a, now);
}
export type TimerRef = { tid: string; kind: string; seconds: number };
/** Contagens que acabaram desde a última chamada (para o aviso, mesmo com o botão fora da tela). `exists` diz se algum botão ainda tem aquela contagem (mesma identificação e tempo):
 *  apagada, trocada, com outro tempo ou substituída (colar, apagar página ou perfil, importar backup...), ela é esquecida sem avisar. */
export function finished(now = Date.now(), exists: (t: TimerRef) => boolean = () => true): { sound: boolean }[] {
  const out: { sound: boolean }[] = [];
  for (const [tid, s] of states) if (s.kind === 'countdown' && s.doneAt === null && spent(s, now) >= s.seconds * 1000) {
    if (!exists({ tid, kind: s.kind, seconds: s.seconds })) { states.delete(tid); continue; }
    s.doneAt = now - (spent(s, now) - s.seconds * 1000); out.push({ sound: s.sound });
  }
  return out;
}
/** Há algo mudando sozinho? (contando ou piscando) */
export const active = (now = Date.now()): boolean => [...states.values()].some((s) => (s.since !== null && (s.doneAt === null || now - s.doneAt < BLINK_MS + 2000)));
export const clearAll = (): void => states.clear();

/** Desenho próprio: símbolo (cronômetro ou ampulheta), tempo grande, barra do que falta; terminado = vermelho (piscando no primeiro minuto). */
export function timerCanvas(a: Action, W: number, H: number, under: Canvas | null = null, now = Date.now()): Canvas {
  const cv = createCanvas(W, H), o = cv.getContext('2d'), v = view(a, now), text = timerText(v.secs);
  if (v.phase === 'done' && !v.blink) { o.fillStyle = '#b0343e'; o.fillRect(0, 0, W, H); } else fillCard(o, W, H, under);
  const color = v.phase === 'done' ? (v.blink ? '#ff5c5c' : '#ffffff') : v.phase === 'running' ? '#19d9c8' : v.phase === 'paused' ? '#f5b942' : '#9ca3af';
  const wide = W >= H * 1.4, is = Math.min(H * (wide ? 0.5 : 0.24), W * 0.24), ix = wide ? W * 0.14 : W / 2, iy = wide ? H * 0.5 : H * 0.2;
  o.strokeStyle = color; o.fillStyle = color; o.lineWidth = Math.max(1.5, is * 0.11); o.lineCap = 'round'; o.lineJoin = 'round'; o.beginPath();
  if (v.kind === 'stopwatch') {   // mostrador com coroa e ponteiro
    o.arc(ix, iy + is * 0.06, is * 0.42, 0, Math.PI * 2); o.stroke(); o.beginPath(); o.moveTo(ix, iy - is * 0.5); o.lineTo(ix, iy - is * 0.36); o.moveTo(ix - is * 0.12, iy - is * 0.52); o.lineTo(ix + is * 0.12, iy - is * 0.52); o.moveTo(ix, iy + is * 0.06); o.lineTo(ix + is * 0.18, iy - is * 0.12); o.stroke();
  } else {   // ampulheta
    const x = is * 0.32, y = is * 0.48; o.moveTo(ix - x, iy - y); o.lineTo(ix + x, iy - y); o.lineTo(ix - x, iy + y); o.lineTo(ix + x, iy + y); o.closePath(); o.stroke();
  }
  const room = wide ? W * 0.66 : W * 0.92, big = Math.min(room / (text.length * 0.6), H * (wide ? 0.5 : 0.3)), tx = wide ? W * 0.62 : W / 2, ty = wide ? H * 0.48 : H * 0.55;
  o.textAlign = 'center'; o.textBaseline = 'middle'; o.font = `bold ${Math.max(7, Math.round(big))}px MontserratDeck`; o.fillStyle = v.phase === 'done' ? color : '#f4f4f6'; o.fillText(text, tx, ty, room);
  const small = Math.max(7, Math.min(H * 0.11, W * 0.12));
  const word = v.phase === 'paused' ? tr('pausado') : v.phase === 'done' ? tr('terminou') : '';
  if (word) { o.font = `bold ${Math.round(small)}px MontserratDeck`; o.fillStyle = v.phase === 'done' ? color : '#f5b942'; o.fillText(word, tx, ty + big * 0.5 + small * 0.8, room); }
  if (v.kind === 'countdown' && (v.phase === 'running' || v.phase === 'paused')) { const h = Math.max(3, H * 0.045), x = W * 0.08, y = H - h * 2; o.fillStyle = '#33343c'; o.fillRect(x, y, W - 2 * x, h); o.fillStyle = color; o.fillRect(x, y, (W - 2 * x) * v.frac, h); }
  return cv;
}
