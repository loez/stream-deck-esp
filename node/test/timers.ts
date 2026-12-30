// Cronômetro e contagem regressiva: tempo calculado pelo relógio (injetado), estado por identificação, toque/segurar, carrossel, término, desenho. Nada é executado no sistema.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { platform } from '../src/platform/index.ts';
import { Store, rebaseIds, emptyButton } from '../src/config.ts';
import { Workspaces } from '../src/workspaces.ts';
import { Profiles } from '../src/profiles.ts';
import { cleanAction, runAction } from '../src/actions.ts';
import { press } from '../src/press.ts';
import { renderButton, renderRaw } from '../src/render.ts';
import { resVer } from '../src/resources.ts';
import { active, clearAll, finished, isTimer, tap, tapNoHold, timerCanvas, timerKey, timerText, view, BLINK_MS } from '../src/timers.ts';
import { effectiveLabel } from '../src/fit.ts';

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail: unknown = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${JSON.stringify(detail)}`); } };
const png = (c: any) => c.toBuffer('image/png') as Buffer;

async function main() {
  console.log('== ação');
  const sw = cleanAction({ type: 'widget', kind: 'stopwatch' }, false, { kind: 'key' })!, cd = cleanAction({ type: 'widget', kind: 'countdown', seconds: 90 })!;
  check(isTimer(sw) && isTimer(cd) && typeof sw.tid === 'string' && sw.tid !== cd.tid && cd.seconds === 90 && !('sound' in cd), 'aceita e dá identificação própria', [sw, cd]);
  check(cleanAction(sw)!.tid === sw.tid, 'salvar de novo mantém a identificação');
  for (const bad of [0, 90_000, 'x', 1.5]) { let err = ''; try { cleanAction({ type: 'widget', kind: 'countdown', seconds: bad }); } catch (e) { err = (e as Error).message; } check(!!err, `tempo inválido recusado (${bad})`); }
  check(!isTimer({ type: 'widget', kind: 'clock' }) && cleanAction({ type: 'widget', kind: 'clock' })!.tid === undefined, 'relógio continua como era');
  check(effectiveLabel({ label: '', action: cd } as any, () => undefined) === 'Contagem regressiva', 'nome sugerido');

  console.log('\n== cronômetro');
  let t = 1_000_000;
  check(view(sw, t).phase === 'idle' && timerText(view(sw, t).secs) === '00:00', 'parado em 00:00');
  check(tap(sw, t) === 'iniciado' && view(sw, t + 61_500).secs === 61 && active(t), 'conta pelo relógio');
  check(timerKey(sw, t + 61_100) === timerKey(sw, t + 61_900) && timerKey(sw, t + 61_900) !== timerKey(sw, t + 62_100), 'a imagem muda uma vez por segundo');
  check(tap(sw, t + 62_000) === 'pausado' && view(sw, t + 999_000).secs === 62 && !active(t + 999_000), 'pausado não anda');
  tap(sw, t + 100_000); check(view(sw, t + 103_000).secs === 65, 'retoma de onde parou');
  check(timerText(3725) === '1:02:05', 'com horas');

  console.log('\n== contagem regressiva');
  clearAll(); check(view(cd, t).secs === 90, 'mostra o total');
  tap(cd, t); check(view(cd, t + 89_200).secs === 1 && view(cd, t + 89_200).phase === 'running' && finished(t + 89_200).length === 0, 'quase no fim');
  check(finished(t + 90_100).length === 1 && finished(t + 91_000).length === 0, 'avisa uma vez só');
  const a0 = view(cd, t + 90_200), a1 = view(cd, t + 91_200);
  check(a0.phase === 'done' && a0.secs === 0 && a0.blink !== a1.blink && !view(cd, t + 90_000 + BLINK_MS + 1500).blink, 'pisca no primeiro minuto e depois fica fixo');
  check(!png(timerCanvas(cd, 112, 112, null, t + 90_200)).equals(png(timerCanvas(cd, 112, 112, null, t + 91_200))), 'o piscar aparece no desenho');
  check(tap(cd, t + 95_000) === 'zerado' && view(cd, t + 95_000).phase === 'idle', 'tocar depois de terminar zera');
  tap(cd, t); check(view({ ...cd, seconds: 60 }, t + 1000).phase === 'idle', 'mudar o tempo recomeça');
  clearAll(); tap(cd, t); tapNoHold(cd, t + 5000); check(tapNoHold(cd, t + 5500) === 'zerado', 'sem "segurar": tocar de novo logo depois de pausar zera');
  tapNoHold(cd, t); tapNoHold(cd, t + 5000); check(tapNoHold(cd, t + 8000) === 'iniciado', 'depois de 2 s o toque retoma');

  console.log('\n== no botão');
  clearAll();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-tm-')), store = new Store(path.join(tmp, 'c.json'), path.join(tmp, 's.json'));
  store.getButton(1, 0)!.action = cd;
  const before = await renderRaw(store, 1, 0, true);
  const r = await runAction(store, 1, 0); resVer.set('1:0', (resVer.get('1:0') ?? 0) + 1);
  check(r[0] && view(cd).phase === 'running' && !(await renderRaw(store, 1, 0, true)).equals(before), 'toque começa e a imagem da placa muda', r);
  await runAction(store, 1, 0, true); check(view(cd).phase === 'idle', 'segurar zera');
  const p = await press(store, 1, 0); check(p.toast.includes('iniciado'), 'o aviso diz o que aconteceu', p.toast);
  await press(store, 1, 0, { hold: true }); check(view(cd).phase === 'idle', 'segurar pela placa zera');
  store.getButton(1, 1)!.action = sw; store.getButton(1, 1)!.car = { extra: [{ action: { type: 'widget', kind: 'clock' }, label: '' }], switch: 'tap' };
  await press(store, 1, 1, { hold: true }); check(view(sw).phase === 'running', 'carrossel que troca no toque: segurar executa (começa)');
  await press(store, 1, 1, { hold: true }); check(view(sw).phase === 'paused', 'e executa de novo (pausa)');
  await press(store, 1, 1, { hold: true }); check(view(sw).phase === 'idle', 'de novo logo depois: zera');
  for (const [w, h] of [[112, 112], [176, 112], [196, 196], [458, 196], [73, 96]] as const) check((await Promise.resolve(timerCanvas(cd, w, h))).width === w, `desenha ${w}x${h}`);
  check((await renderButton(store, 1, 0)).width > 0, 'prévia');
  const cfg = structuredClone(store.cfg), oldTid = cd.tid; rebaseIds(cfg, {}, 10000);
  check(cfg.pages[0]!.buttons[0]!.action!.tid !== oldTid, 'backup levado a outro aparelho conta separado');
  check(typeof platform.alert === 'function', 'o sistema tem aviso de término');

  console.log('\n== imagem fora da página atual');
  clearAll(); store.getButton(1, 2)!.action = { ...cd, tid: 'aaaaaaaa-1' }; const act2 = store.getButton(1, 2)!.action!;
  tap(act2, Date.now() - 5000); const img1 = await renderRaw(store, 1, 2, true); clearAll(); tap(act2, Date.now() - 20_000);
  check(!(await renderRaw(store, 1, 2, true)).equals(img1), 'a imagem da placa acompanha a contagem sem o relógio da página (sem subir resVer)');

  console.log('\n== contagem apagada, trocada ou substituída não toca');
  const quick = cleanAction({ type: 'widget', kind: 'countdown', seconds: 1 })!, ws = new Workspaces({ store, profiles: new Profiles(store, tmp) });
  const run = async (change: () => void): Promise<number> => { clearAll(); store.getButton(1, 3)!.action = { ...quick }; tap(quick, t); change(); return finished(t + 5000, (x) => ws.hasTimer(x)).length; };
  check((await run(() => {})) === 1, 'no botão: toca');
  check((await run(() => { store.getButton(1, 3)!.action = null; })) === 0 && !active(t + 5000), 'apagada: não toca e é esquecida');
  check((await run(() => { store.getButton(1, 3)!.action = { ...quick, seconds: 60 }; })) === 0, 'outro tempo: não toca');
  check((await run(() => { store.getButton(1, 3)!.action = { type: 'url', url: 'https://example.com' }; })) === 0, 'outra ação: não toca');
  check((await run(() => { const c = structuredClone(store.cfg); c.pages[0]!.buttons[3] = emptyButton(); store.replaceConfig(c); })) === 0, 'configuração substituída (importação de backup): não toca');
  check((await run(() => { const b = store.getButton(1, 3)!; b.action = { type: 'multi', mode: 'seq', steps: [] }; b.car = { extra: [{ action: { ...quick }, label: '' }], switch: 'tap' }; })) === 1, 'num item de carrossel: toca');
  delete store.getButton(1, 3)!.car; store.getButton(1, 3)!.action = { ...quick }; store.save();
  const other = ws.get('esp').profiles.createEmpty('Outro', store.settings.screen); ws.get('esp').profiles.activate(other);
  clearAll(); tap(quick, t); check(finished(t + 5000, (x) => ws.hasTimer(x)).length === 1, 'em outro perfil (não ativo): continua valendo');

  console.log('\n== cronômetro com "ao segurar" antigo');
  clearAll(); const both = store.getButton(store.cfg.current, 4)!; both.action = sw; both.alt = { type: 'widget', kind: 'clock' };
  await runAction(store, store.cfg.current, 4); await runAction(store, store.cfg.current, 4); await runAction(store, store.cfg.current, 4);
  check(view(sw).phase === 'idle', 'como segurar faz outra coisa, tocar de novo logo depois de pausar zera', view(sw).phase);

  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log(`\n${checks - fails.length}/${checks} ok`); process.exit(fails.length ? 1 : 0);
}
void main();
