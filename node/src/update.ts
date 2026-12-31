// Atualização do app: quem verifica e instala é o app (app/update.cjs); o servidor só repassa à página o estado que ele manda pelo canal IPC
// e devolve os pedidos dela. Sem o app (npm start) não há estado e a página não mostra nada.
export type UpdateRequest = { action: 'check' } | { action: 'install' } | { action: 'auto'; value: boolean };
let state: Record<string, unknown> | null = null;

export function watchUpdates(): void {
  if (!process.send) return;
  process.on('message', (m) => { const u = (m as { update?: unknown } | null)?.update; if (u && typeof u === 'object') state = u as Record<string, unknown>; });
  process.send({ update: { action: 'state' } });
}
export const updateState = (): Record<string, unknown> => (state ? { supported: true, ...state } : { supported: false });
/** false = não é um pedido válido, ou não há app do outro lado. */
export function requestUpdate(d: unknown): boolean {
  const r = d as { action?: unknown; value?: unknown } | null;
  if (!state || !process.send || !process.connected) return false;
  if (r?.action === 'check' || r?.action === 'install') process.send({ update: { action: r.action } });
  else if (r?.action === 'auto' && typeof r.value === 'boolean') process.send({ update: { action: 'auto', value: r.value } });
  else return false;
  return true;
}
