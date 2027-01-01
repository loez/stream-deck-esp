// Tela do computador bloqueada. Quem avisa o bloqueio, o desbloqueio, o sono e o despertar é o app (main.ts); sem ele (só o servidor), nada muda.
// Na placa ESP, por padrão os toques são ignorados (como no N4 e no D200) e a tela continua como estava; dá para desligar essa proteção (opção deste
// computador, fora dos perfis e do backup). O que cada aparelho MOSTRA enquanto bloqueado (apagar ou screensaver), e o que mostra no repouso, fica em screensaver.ts.
import path from 'node:path';
import { DATA } from './env.ts';
import { readJson, writeAtomic } from './safe-file.ts';

const file = () => path.join(DATA, 'lock.json');
let locked = false, since = 0, sleeping = false, unlocked = 0, lockedAtSleep = false;
export const setLocked = (on: boolean): void => { if (on && !locked) since = Date.now(); if (!on && locked) unlocked = Date.now(); locked = on; };
/** Quando (ms) a tela foi desbloqueada pela última vez: o apagar por inatividade da ESP recomeça daqui. */
export const unlockedSince = (): number => unlocked;
export const setSleeping = (on: boolean): void => { if (on && !sleeping) lockedAtSleep = locked; sleeping = on; };
/** A tela já estava bloqueada quando o computador dormiu? (o macOS avisa o bloqueio do próprio repouso só depois do `suspend`) */
export const lockedBeforeSleep = (): boolean => lockedAtSleep;
export const isLocked = (): boolean => locked;
export const isSleeping = (): boolean => sleeping;
/** Desde quando (ms) a tela está bloqueada: o screensaver conta o rodízio e o "apagar depois de" daqui. */
export const lockedSince = (): number => since;
export function ignoreWhenLocked(): boolean { const r = readJson(file()); return !(r.state === 'ok' && r.value?.ignore === false); }
export function setIgnoreWhenLocked(ignore: boolean): void { writeAtomic(file(), JSON.stringify({ ignore })); }
/** O toque da placa deve ser recusado agora? */
export const boardBlocked = (): boolean => locked && ignoreWhenLocked();
/** Há quem avise o bloqueio (o app; no Linux via D-Bus, ver app/linux-lock.cjs)? Sem isso as opções não aparecem na página. */
export const lockEvents = (): boolean => Boolean(process.send);
