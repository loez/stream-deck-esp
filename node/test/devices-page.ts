// A troca de aparelho da página (web/n4.js) sem navegador: o trecho do seletor roda num contexto falso. Sem servidor, sem USB.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../src/env.ts';

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what} ${detail}`); } };

const SRC = fs.readFileSync(path.join(ROOT, 'web', 'n4.js'), 'utf8').replace(/\r\n/g, '\n');
const from = SRC.indexOf('// Só aparece no seletor'), to = SRC.indexOf('// soltar fora de um alvo');
if (from < 0 || to < from) throw new Error('trecho do seletor não encontrado em web/n4.js');
const d = (id: string, o: Record<string, boolean> = {}) => ({ id, name: id, connected: false, present: false, configured: false, pairing: false, ...o });
type Dev = ReturnType<typeof d>;

/** Uma página nova com esta lista em /api/devices; `set` troca a lista, `tick` é a volta de 3 s. */
async function page(list: Dev[], want?: string) {
  let server = list, dirty = false;
  const els = new Map<string, any>(), prefs = new Map(want ? [['deck-dev', want]] : []);
  const el = () => ({ hidden: false, innerHTML: '', textContent: '', className: '', dataset: {}, querySelectorAll: () => [], removeAttribute() {} });
  const ctx: any = vm.createContext({
    $: (id: string) => els.get(id) ?? els.set(id, el()).get(id),
    document: { body: { matches: () => false, classList: { add() {}, remove() {} } }, querySelector: (q: string) => (q.startsWith('.modal-back') ? null : el()) },
    localStorage: { getItem: (k: string) => prefs.get(k) ?? null, setItem: (k: string, v: string) => prefs.set(k, v) },
    fetch: async () => ({ ok: true, json: async () => structuredClone(server) }),
    setInterval: () => 0, esc: (s: string) => s, j: () => ({}), isDirty: () => dirty,
    api: async () => ({}), load: async () => {}, status: async () => {}, emptyPanel() {}, drawLib() {}, setTab() {}, chrome() {}, brandName: () => '',
  });
  vm.runInContext(`let DEV = 'esp', devices = [], pinned = null, pairingSeen = false, switching = false, initDevices;
    let sel, pg, draft, pending = false, rectSel = null, menuFor, appNav, lastRev, BLK, pv, lastN4, knobTab, libAll, lastClick, libKey;
    const draftDirty = () => isDirty();\n` + SRC.slice(from, to), ctx);
  await vm.runInContext('initDevices()', ctx);
  return {
    dev: (): string => vm.runInContext('DEV', ctx),
    set: (l: Dev[]) => { server = l; },
    edit: (on: boolean) => { dirty = on; },
    tick: async () => { await vm.runInContext('followDevices()', ctx); },
    pick: async (id: string) => { await vm.runInContext(`setDevice(${JSON.stringify(id)}, true)`, ctx); },
  };
}

console.log('== apagar o último botão não muda de aparelho');
const n4 = d('n4', { connected: true, present: true });
let p = await page([d('esp', { configured: true }), n4]);
await p.pick('esp'); await p.tick();
check(p.dev() === 'esp', 'na ESP, escolhida pelo usuário');
p.set([d('esp'), n4]); await p.tick(); await p.tick();
check(p.dev() === 'esp', 'ficou sem nada montado: a página segue nela', p.dev());

console.log('== pareamento pelo menu do app');
p = await page([d('esp', { present: true, pairing: true }), n4], 'n4');
check(p.dev() === 'esp', 'janela aberta durante o pareamento: já abre na placa', p.dev());
p = await page([d('esp'), n4]);
check(p.dev() === 'n4', 'sem pareamento, abre no aparelho ligado');
p.set([d('esp', { present: true, pairing: true }), n4]); await p.tick();
check(p.dev() === 'esp', 'janela já aberta: vai para a placa', p.dev());
await p.pick('n4'); await p.tick();
check(p.dev() === 'n4', 'o usuário volta ao N4 e não é puxado de novo', p.dev());

console.log('== pareamento com algo sendo editado');
p = await page([d('esp'), n4]);
p.edit(true); p.set([d('esp', { present: true, pairing: true }), n4]); await p.tick();
check(p.dev() === 'n4', 'editando: não troca', p.dev());
p.edit(false); await p.tick();
check(p.dev() === 'esp', 'terminou de editar com a janela ainda aberta: vai para a placa', p.dev());

console.log(`\n${checks} verificações, ${fails.length} falha(s)`); process.exit(fails.length ? 1 : 0);
