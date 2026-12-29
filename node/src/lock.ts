// Tela do computador bloqueada: os toques da placa ESP são ignorados, como já acontece no N4 e no D200 (a tela da placa continua acesa). Dá para
// desligar (opção deste computador, fora dos perfis e do backup). Quem avisa o bloqueio e o desbloqueio é o app (main.ts); sem ele, ou no Linux, nada muda.
import path from 'node:path';
import { DATA, OS } from './env.ts';
import { readJson, writeAtomic } from './safe-file.ts';

const file = () => path.join(DATA, 'lock.json');
let locked = false;
export const setLocked = (on: boolean): void => { locked = on; };
export function ignoreWhenLocked(): boolean { const r = readJson(file()); return !(r.state === 'ok' && r.value?.ignore === false); }
export function setIgnoreWhenLocked(ignore: boolean): void { writeAtomic(file(), JSON.stringify({ ignore })); }
/** O toque da placa deve ser recusado agora? */
export const boardBlocked = (): boolean => locked && ignoreWhenLocked();
/** Há quem avise o bloqueio (o app, fora do Linux)? Sem isso a opção não aparece na página. */
export const lockEvents = (): boolean => Boolean(process.send) && OS !== 'linux';
