// Rede de segurança das configurações de plugin: antes de gravar o config, o que ia sumir (botão limpo, item de carrossel removido, página ou perfil apagado, importação...)
// vai para DATA/lixeira-plugins.jsonl (uma linha JSON por item, só o dono lê). Não depende de quem causou a perda: compara com a última gravação.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './env.ts';
import type { Config } from './config.ts';
import { pluginItems } from './items.ts';

export const TRASH_FILE = path.join(DATA, 'lixeira-plugins.jsonl');
const LIMIT = 2_000_000;   // passou disto, a atual vira <arquivo>.1 (ficam duas gerações)

export type Kept = { action: string; filled: boolean; label: string; page: number; slot: number };
const filled = (s: unknown): boolean => !!s && typeof s === 'object' && Object.keys(s).length > 0;
/** Os itens de plugin da configuração (cópias em texto: as configurações mudam no próprio objeto). */
export function snapshot(cfg: Config): Map<string, Kept> {
  return new Map(pluginItems(cfg).map((x) => [String(x.action.actionid), { action: JSON.stringify(x.action), filled: filled(x.action.settings), label: x.label, page: x.pg.id, slot: x.slot }]));
}
/** O que existia e sumiu, ou teve as configurações esvaziadas. */
export function lost(before: Map<string, Kept>, after: Map<string, Kept>): Kept[] {
  return [...before].filter(([id, k]) => { const n = after.get(id); return !n || (k.filled && !n.filled); }).map(([, k]) => k);
}
/** Guarda os itens. false = não deu para guardar (quem chama NÃO deve gravar por cima). */
export function toTrash(file: string, items: Kept[]): boolean {
  if (!items.length) return true;
  try {
    fs.mkdirSync(path.dirname(TRASH_FILE), { recursive: true });
    try { if (fs.statSync(TRASH_FILE).size > LIMIT) fs.renameSync(TRASH_FILE, TRASH_FILE + '.1'); } catch { /* ainda não existe */ }
    const at = new Date().toISOString();
    fs.appendFileSync(TRASH_FILE, items.map((k) => JSON.stringify({ at, config: path.relative(DATA, file), page: k.page, slot: k.slot, label: k.label, action: JSON.parse(k.action) })).join('\n') + '\n', { mode: 0o600 });
    return true;
  } catch (e) { console.error('[lixeira] não deu para guardar', TRASH_FILE, e instanceof Error ? e.message : e); return false; }
}
/** A lixeira não pôde ser escrita: guarda o config que está no disco (ainda com tudo) antes de regravar. false = nem isso deu. */
export function keepPrevious(file: string): boolean {
  const to = `${file}.sem-lixeira-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  try { fs.copyFileSync(file, to, fs.constants.COPYFILE_EXCL); fs.chmodSync(to, 0o600); console.error('[lixeira] cópia do config anterior em', to); return true; } catch (e) { console.error('[lixeira] sem cópia do config anterior; nada foi gravado', e instanceof Error ? e.message : e); return false; }
}
/** Cópia única do config de antes do carrossel (<arquivo>.antes-carrossel): feita uma vez, nunca reescrita. */
export function keepOriginal(file: string): void {
  const to = file + '.antes-carrossel';
  try { fs.copyFileSync(file, to, fs.constants.COPYFILE_EXCL); fs.chmodSync(to, 0o600); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') console.error('[config] sem a cópia de segurança', to, e instanceof Error ? e.message : e); }
}
