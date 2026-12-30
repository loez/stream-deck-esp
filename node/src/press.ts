// Toque num botão (placa ESP ou N4): executa a ação (ou a de segurar), registra o último toque, volta da subpasta "autoBack" e monta o aviso curto.
import { runAction, toastFor } from './actions.ts';
import type { Store } from './config.ts';
import { rotate, unrotateIfUnseen } from './items.ts';

export type LastPress = { i: number; ok: boolean; msg: string; t: number };
export type PressResult = { ok: boolean; msg: string; quiet: boolean; toast: string };   // quiet: navegação que deu certo (não mostrar aviso)
const last = new WeakMap<Store, LastPress>();
export const lastPressOf = (store: Store): LastPress | null => last.get(store) ?? null;

/** opts.hold = segurado; opts.index = número do botão no aparelho (o que aparece no log e no /api/status; padrão: o slot). */
export async function press(store: Store, pid: number, slot: number, opts: { hold?: boolean; index?: number; onRelease?: (up: () => void) => void; board?: boolean } = {}): Promise<PressResult> {
  const index = opts.index ?? slot, car = store.getButton(pid, slot)?.car;
  if (car) {   // carrossel: um gesto troca de item, o outro executa o item visível
    if (car.switch === (opts.hold ? 'hold' : 'tap')) { rotate(store, pid, slot); last.set(store, { i: index, ok: true, msg: 'ok', t: Date.now() / 1000 }); return { ok: true, msg: 'ok', quiet: true, toast: '' }; }
    opts = { ...opts, hold: false };
    if (opts.board) unrotateIfUnseen(store, pid, slot);   // placa ESP: consulta de tempos em tempos, a tela pode estar um item atrás
  }
  const kind = store.view(pid, slot)?.action?.type, quiet = kind === 'page' || kind === 'folder';
  const [ok, msg] = await runAction(store, pid, slot, opts.hold, opts.onRelease); last.set(store, { i: index, ok, msg, t: Date.now() / 1000 });
  const here = store.getPage(pid);   // subpasta com "voltar automaticamente": depois de uma ação de verdade, volta à página de origem
  if (ok && here?.autoBack && here.parent !== undefined && store.getPage(here.parent) && kind !== 'page' && kind !== 'folder' && store.cfg.current === pid) store.switchTo(here.parent, false);
  if (!ok) console.log(`[botao ${index}] ERRO ${msg}`);   // toque que deu certo não vai para o log (enchia o arquivo)
  return { ok, msg, quiet: quiet && ok, toast: toastFor(store, pid, slot, ok, msg) };
}
