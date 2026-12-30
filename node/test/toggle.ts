// "Alternar" com título, ícone e cor por estado: estado pela ação (não pela posição), falha não avança, imagem da placa, cópia. Nada é executado no sistema.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { platform } from '../src/platform/index.ts';
import { Store } from '../src/config.ts';
import { cleanAction, runAction } from '../src/actions.ts';
import { renderRaw, rawRev } from '../src/render.ts';
import { cycleIndex, faceOf } from '../src/cycle.ts';
import { displayLabel, effectiveLabel } from '../src/fit.ts';
import { copyButton, pasteButton } from '../src/copy.ts';
import { parseBackup, exportBackup } from '../src/backup.ts';

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail: unknown = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${JSON.stringify(detail)}`); } };
const none = () => undefined;

async function main() {
  let fail = false; const ran: string[] = [];
  Object.assign(platform, { openUrl: async (u: string) => { ran.push(u); return fail ? [false, 'falhou'] : [true, 'ok']; } });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-tg-')), store = new Store(path.join(tmp, 'c.json'), path.join(tmp, 's.json'));
  const raw = { type: 'multi', mode: 'cycle', steps: [
    { type: 'url', url: 'https://liga.example', face: { title: 'Ligar', icon: 'l:house', color: '#204020' } },
    { type: 'url', url: 'https://desliga.example', face: { title: 'Desligar', color: '#602020', icon: '../x', fg: 'red' } }] };
  const act = cleanAction(raw)!;
  check((act.steps as any)[0].face.icon === 'l:house' && !('icon' in (act.steps as any)[1].face) && !('fg' in (act.steps as any)[1].face), 'aparência guardada; ícone ou cor inválidos são descartados', act);
  check(!(cleanAction({ ...raw, mode: 'seq' })!.steps as any)[0].face, 'fora do "Alternar" não há aparência por estado');
  store.getButton(1, 0)!.action = act; store.getButton(1, 0)!.label = 'Luz';
  const b = () => store.view(1, 0)!;
  check(displayLabel(b(), none) === 'Ligar' && faceOf(b())!.color === '#204020', 'começa no 1º estado');
  const img1 = await renderRaw(store, 1, 0, true), rev1 = await rawRev(store, 1, 0, true);
  await runAction(store, 1, 0);
  check(ran.at(-1) === 'https://liga.example' && displayLabel(b(), none) === 'Desligar' && effectiveLabel(b(), none) === 'Desligar', 'toque executa o 1º passo e mostra o 2º estado');
  check(!(await renderRaw(store, 1, 0, true)).equals(img1) && (await rawRev(store, 1, 0, true)) !== rev1, 'a imagem da placa e a versão dela mudam');
  await runAction(store, 1, 0); check(displayLabel(b(), none) === 'Ligar' && (await renderRaw(store, 1, 0, true)).equals(img1), 'volta ao 1º');
  fail = true; const r = await runAction(store, 1, 0); check(!r[0] && displayLabel(b(), none) === 'Ligar' && cycleIndex(act) === 0, 'passo que falha não muda o estado', r); fail = false;

  await runAction(store, 1, 0);
  const pg = store.getPage(1)!; [pg.buttons[0], pg.buttons[1]] = [pg.buttons[1]!, pg.buttons[0]!];
  check(displayLabel(store.view(1, 1)!, none) === 'Desligar', 'mover o botão leva o estado junto (não fica na posição)');
  store.getButton(1, 0)!.action = cleanAction(raw); check(displayLabel(store.view(1, 0)!, none) === 'Ligar', 'outro botão na posição antiga começa do 1º');
  const clip = copyButton(store, 1, 1); if ('erro' in clip) throw new Error(clip.erro);
  pasteButton(store, clip, 1, 2, false); check(displayLabel(store.view(1, 2)!, none) === 'Ligar' && displayLabel(store.view(1, 1)!, none) === 'Desligar', 'a cópia tem estado próprio');

  const cfg = parseBackup(JSON.parse(JSON.stringify(exportBackup(store, false))), store.slots).cfg;
  check((cfg.pages[0]!.buttons[1]!.action!.steps as any)[0].face.title === 'Ligar', 'backup mantém a aparência dos estados');
  store.getButton(1, 3)!.action = cleanAction({ type: 'multi', mode: 'cycle', steps: [{ type: 'url', url: 'https://a.example' }, { type: 'url', url: 'https://b.example' }] });
  store.getButton(1, 3)!.label = 'Fixo'; await runAction(store, 1, 3); check(displayLabel(store.view(1, 3)!, none) === 'Fixo', '"Alternar" sem aparência continua como era');

  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log(`\n${checks - fails.length}/${checks} ok`); process.exit(fails.length ? 1 : 0);
}
void main();
