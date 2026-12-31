// Plugin do Painel do Claude Code: host de plugins falso, eventos de hook falsos e uma pasta pessoal temporária. Nada toca o ~/.claude real.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { fakeHost, pluginDir, checkPackage, check, finish, until, sleep } from './plugin-fake-host.ts';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-claude-home-'));
const CONFIG = path.join(HOME, '.claude'), SETTINGS = path.join(CONFIG, 'settings.json'), BASE = path.join(HOME, '.stream-deck-claude-painel'), SESSIONS = path.join(BASE, 'sessions');
const env = { HOME, USERPROFILE: HOME, CLAUDE_CONFIG_DIR: CONFIG, CLAUDE_PROJECT_DIR: '' };
Object.assign(process.env, env);   // também vale para os módulos importados aqui
const NAME = 'claude-code-painel.deckplugin';
const SECRET = 'SEGREDO-rm-rf-/caminho/particular';

fs.mkdirSync(CONFIG, { recursive: true });
const ORIGINAL = { model: 'x', env: { TOKEN: 'nao-pode-sair-daqui' }, hooks: { Stop: [{ hooks: [{ type: 'command', command: '/usr/bin/true' }] }] } };
fs.writeFileSync(SETTINGS, JSON.stringify(ORIGINAL, null, 2), { mode: 0o600 });

console.log('== pacote');
checkPackage(NAME);

console.log('== iniciar');
const host = await fakeHost(NAME, { env });
host.add('session', 's1', {}, '0_0'); host.add('session', 's2', {}, '1_0'); host.add('current', 'key', {}, '2_0'); host.add('summary', 'sum', {}, '3_0');
const knob = { id: 'knob', action: `${host.manifest.id}.current`, key: 'i_3', controller: 'Encoder' };
host.buttons.set('knob', { ...knob, settings: {} });
host.send({ type: 'button.add', ...knob, settings: {} });
const relay = path.join(BASE, 'hook.mjs');
check(!!(await until(() => fs.existsSync(relay) && /SEM SESSÃO/.test(host.face('s1')))), 'cria a pasta privada, copia o retransmissor e mostra as teclas vazias');
if (process.platform !== 'win32') check((fs.statSync(BASE).mode & 0o777) === 0o700 && (fs.statSync(SESSIONS).mode & 0o777) === 0o700, 'pasta só do usuário (0700)');
check(fs.readFileSync(SETTINGS, 'utf8') === JSON.stringify(ORIGINAL, null, 2), 'iniciar o plugin não mexe no settings.json');

/** Roda o retransmissor como o Claude Code: evento pela entrada padrão. */
const hook = (session_id: string, hook_event_name: string, extra: Record<string, unknown> = {}) => spawnSync(process.execPath, [relay], {
  input: JSON.stringify({ session_id, hook_event_name, cwd: `/home/x/${session_id}`, transcript_path: `/home/x/${SECRET}.jsonl`, ...extra }), encoding: 'utf8', env: { ...process.env }, timeout: 8000,
});
const records = () => fs.readdirSync(SESSIONS).filter((f) => f.endsWith('.json')).map((f) => fs.readFileSync(path.join(SESSIONS, f), 'utf8'));
const record = (project: string) => records().map((r) => JSON.parse(r)).find((r) => r.project === project);
const text = (id: string) => String(host.got.filter((m) => m.type === 'button.set' && m.id === id).at(-1)?.text ?? '');
const shows = async (id: string, re: RegExp) => !!(await until(() => re.test(text(id))));
const toast = async (re: RegExp) => !!(await until(() => host.got.find((m) => m.type === 'toast' && re.test(m.message))));

console.log('== estados');
let r = hook('alfa', 'SessionStart', { source: 'startup' });
check(r.status === 0 && r.stdout === '' && r.stderr === '', 'o hook sai com 0 e não escreve nada');
check(await shows('s1', /alfa\nociosa/), 'sessão nova aparece como ociosa', text('s1'));
await sleep(30);
hook('beta', 'UserPromptSubmit', { prompt: SECRET });
check(await shows('s2', /beta\ntrabalhando/), 'segunda sessão na segunda tecla, trabalhando', text('s2'));
r = hook('alfa', 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: SECRET } });
check(r.status === 0 && r.stdout === '', 'pedido de permissão: o hook não responde nada (não aprova nem nega)');
check(await shows('s1', /alfa\npermissão/), 'mostra que espera permissão', text('s1'));
check(await shows('sum', /Esperando 1\nAtivas 1/), 'o resumo conta', text('sum'));
const blink = new Set<string>();
for (let i = 0; i < 100 && blink.size < 2; i++) { blink.add(host.face('s1')); await sleep(30); }
check(blink.size === 2, 'a tecla pisca enquanto espera');
check(!records().join('').includes('SEGREDO') && !records().join('').includes('/home/x'), 'não guarda comando, prompt, caminho nem transcript');
check(!JSON.stringify(host.got).includes('SEGREDO') && !host.output.includes('SEGREDO'), 'nem manda ao app');
if (process.platform !== 'win32') check(fs.readdirSync(SESSIONS).every((f) => (fs.statSync(path.join(SESSIONS, f)).mode & 0o077) === 0), 'arquivos só do usuário');

hook('alfa', 'PostToolUse', { agent_id: 'sub1', tool_name: 'Read' });
check(record('alfa').state === 'waiting', 'ferramenta de um subagente não apaga o pedido da conversa principal');
hook('alfa', 'PostToolUse', { tool_name: 'Bash' });
check(await shows('s1', /alfa\ntrabalhando/), 'ferramenta rodou: volta a trabalhar');
hook('alfa', 'Stop', { last_assistant_message: SECRET, background_tasks: [{ type: 'subagent', status: 'running' }] });
check(record('alfa').state === 'working', 'subagente em segundo plano: continua trabalhando');
hook('alfa', 'Stop', { background_tasks: [{ type: 'shell', status: 'running', command: SECRET }] });
check(await shows('s1', /alfa\nterminou/) && !records().join('').includes('SEGREDO'), 'terminou (um servidor rodando em segundo plano não conta)');
hook('alfa', 'Notification', { notification_type: 'idle_prompt' });
check(record('alfa').state === 'done', 'aviso de ociosa não apaga o "terminou"');
hook('alfa', 'Notification', { notification_type: 'permission_prompt' });
check(record('alfa').state === 'waiting', 'aviso de permissão também marca a espera');
hook('alfa', 'Interrupt', {});
check(record('alfa').state === 'idle', 'interrompida: ociosa');
hook('alfa', 'PreToolUse', { tool_name: 'AskUserQuestion' });
check(await shows('s1', /alfa\npergunta/), 'pergunta do Claude aparece como espera', text('s1'));
hook('alfa', 'StopFailure', { error: 'rate_limit' });
check(await shows('s1', /alfa\nerro/), 'erro da API', text('s1'));
check(hook('alfa', 'EventoNovo').status === 0 && record('alfa').state === 'error', 'evento desconhecido é ignorado');
check(spawnSync(process.execPath, [relay], { input: 'isto não é json', encoding: 'utf8' }).status === 0, 'entrada inválida: sai com 0');

console.log('== teclas e knob');
hook('alfa', 'Stop');
await shows('s1', /alfa\nterminou/);
host.clear(); host.press('s1');
check(await toast(/alfa: terminou/) && await shows('s1', /alfa\nociosa/), 'o toque mostra o detalhe e marca o fim como visto');
hook('beta', 'PermissionRequest', { tool_name: 'Edit' });
await shows('s2', /permissão/);
host.clear(); host.press('sum');
check(await toast(/beta: permissão \(Edit\)/), 'resumo: o toque vai para a que espera, com o nome da ferramenta');
host.rotate('knob', 1);
check(await shows('knob', /alfa\nociosa 1\/2/), 'girar o knob troca de sessão', text('knob'));
host.rotate('knob', -1);
check(await shows('knob', /beta\npermissão 2\/2/), 'e volta', text('knob'));
host.rotate('knob', 1); await shows('knob', /alfa/); host.clear(); host.press('knob');
check(await toast(/beta/) && await shows('knob', /beta/), 'apertar o knob vai para a que espera por você');
host.press('key');
check(await shows('key', /alfa/), 'sem knob: o toque na tecla passa para a próxima sessão', text('key'));
check(!host.got.some((m) => m.type === 'hotkey' || m.type === 'open'), 'nenhum botão envia tecla nem abre nada');

console.log('== número fixo e sessões a mais');
host.add('session', 's5', { slot: '2' }, '4_0');
check(await shows('s5', /beta/), 'tecla com número fixo mostra aquela sessão', text('s5'));
await sleep(30);
hook('gama', 'UserPromptSubmit');
check(!!(await until(() => />\+1</.test(host.face('s2')))), 'a última tecla avisa quantas ficaram de fora');

console.log('== fim, segurar e validade');
hook('gama', 'SessionEnd', { reason: 'other' });
check(!!(await until(() => !/>\+1</.test(host.face('s2')))), 'sessão encerrada sai do painel');
host.clear();
host.send({ type: 'button.down', ...host.buttons.get('s2') }); await sleep(950); host.send({ type: 'button.up', ...host.buttons.get('s2') });
check(await toast(/tirada/) && await shows('sum', /Esperando 0/), 'segurar a tecla tira a sessão do painel', text('s2'));
const old = fs.readdirSync(SESSIONS).find((f) => JSON.parse(fs.readFileSync(path.join(SESSIONS, f), 'utf8')).project === 'alfa')!;
const oldRec = JSON.parse(fs.readFileSync(path.join(SESSIONS, old), 'utf8'));
fs.writeFileSync(path.join(SESSIONS, old), JSON.stringify({ ...oldRec, at: Date.now() + 60_000 }));
hook('alfa', 'UserPromptSubmit');
check(record('alfa').state === oldRec.state, 'evento mais velho que o já anotado é descartado');
fs.writeFileSync(path.join(SESSIONS, old), JSON.stringify({ ...oldRec, at: Date.now() - 13 * 3600_000 }));
check(!!(await until(() => !fs.existsSync(path.join(SESSIONS, old)))), 'sessão sem notícia há mais de 12 h é apagada');

console.log('== fora de vista');
for (const [id, b] of host.buttons) host.send({ type: 'button.active', ...b, id, active: false });
await sleep(500); host.clear();
hook('delta', 'UserPromptSubmit'); await sleep(900);
check(!host.got.some((m) => m.type === 'button.set'), 'botões fora da tela não são redesenhados');
for (const [id, b] of host.buttons) host.send({ type: 'button.active', ...b, id, active: true });
check(await shows('s1', /delta/), 'ao voltar, mostra o estado atual');

console.log('== instalar e remover os hooks (settings.json falso)');
const ui = async (payload: object) => { host.clear(); host.ui('s1', payload); return (await until(() => host.got.find((m) => m.type === 'ui.send'), 30_000))?.payload.state; };
let st = await ui({ type: 'hello' });
check(st.hooks === 'none' && /PermissionRequest/.test(st.snippet) && st.file === SETTINGS, 'a tela mostra que não estão instalados e o trecho para colar');
st = await ui({ type: 'hooks', do: 'install' });
const after = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
check(st.hooks === 'installed' && st.result.ok, 'instala', JSON.stringify(st.result));
check(after.model === 'x' && after.env.TOKEN === ORIGINAL.env.TOKEN && after.hooks.Stop[0].hooks[0].command === '/usr/bin/true' && after.hooks.Stop.length === 2, 'preserva o que já existia');
check(after.hooks.PermissionRequest[0].hooks[0].async === true && !after.hooks.SessionEnd[0].hooks[0].async, 'assíncrono em tudo, menos no SessionEnd');
const backups = () => fs.readdirSync(CONFIG).filter((f) => f.includes('backup-claude-painel'));
check(backups().length === 1 && fs.readFileSync(path.join(CONFIG, backups()[0]!), 'utf8') === JSON.stringify(ORIGINAL, null, 2), 'guarda cópia do arquivo anterior');
check(!JSON.stringify(st).includes(ORIGINAL.env.TOKEN), 'o conteúdo do settings.json não vai para a tela');
const handler = after.hooks.Stop[1].hooks[0];
const run = spawnSync(handler.command, handler.args, { input: JSON.stringify({ session_id: 'eps', hook_event_name: 'UserPromptSubmit', cwd: '/x/eps' }), encoding: 'utf8' });
check(run.status === 0 && !!record('eps'), 'o comando gravado no settings.json funciona de verdade', String(run.stderr));
await ui({ type: 'hooks', do: 'install' });
check(JSON.parse(fs.readFileSync(SETTINGS, 'utf8')).hooks.Stop.length === 2, 'instalar de novo não duplica');
st = await ui({ type: 'hooks', do: 'uninstall' });
check(st.hooks === 'none' && JSON.stringify(JSON.parse(fs.readFileSync(SETTINGS, 'utf8'))) === JSON.stringify(ORIGINAL), 'remover deixa o arquivo como era');
fs.writeFileSync(SETTINGS, '{ quebrado');
st = await ui({ type: 'hooks', do: 'install' });
check(st.hooks === 'invalid' && st.result.ok === false && fs.readFileSync(SETTINGS, 'utf8') === '{ quebrado', 'JSON inválido: recusa e não toca');
fs.rmSync(SETTINGS);
st = await ui({ type: 'hooks', do: 'install' });
check(st.hooks === 'installed' && JSON.parse(fs.readFileSync(SETTINGS, 'utf8')).hooks.Stop.length === 1, 'sem settings.json: cria só com os hooks');
st = await ui({ type: 'options', names: false, blink: false, hours: 24 });
check(host.global.names === false && st.sessions.every((s: string) => /^Sessão \d/.test(s)), 'dá para esconder os nomes dos projetos', JSON.stringify(st.sessions));
st = await ui({ type: 'clear' });
check(st.sessions.length === 0, 'esquecer todas');

console.log('== caminho do programa nos 3 sistemas');
const mod = await import(pathToFileURL(path.join(pluginDir(NAME), 'plugin', 'install.mjs')).href);
const found = (file: string) => (p: string) => p === file;
const base = { home: '/home/u', env: {}, electron: true, execPath: '/Apps/Stream Deck ESP', script: '/home/u/.stream-deck-claude-painel/hook.mjs' };
let h = mod.runner({ ...base, platform: 'darwin', test: found('/opt/homebrew/bin/node') });
check(h.command === '/opt/homebrew/bin/node' && h.args[0] === base.script, 'macOS: Node por caminho completo');
h = mod.runner({ ...base, platform: 'linux', test: () => false, env: { APPIMAGE: '/opt/App.AppImage' } });
check(h.command === '/usr/bin/env' && h.args.join('|') === `ELECTRON_RUN_AS_NODE=1|/opt/App.AppImage|${base.script}` && mod.isOurs(h), 'sem Node: o próprio app (AppImage)');
h = mod.runner({ ...base, platform: 'win32', test: () => false, execPath: 'C:\\Program Files\\Stream Deck ESP\\Stream Deck ESP.exe', script: 'C:\\Users\\u\\.stream-deck-claude-painel\\hook.mjs' });
check(h.shell === 'bash' && h.command === 'ELECTRON_RUN_AS_NODE=1 "C:/Program Files/Stream Deck ESP/Stream Deck ESP.exe" "C:/Users/u/.stream-deck-claude-painel/hook.mjs"' && mod.isOurs(h), 'Windows sem Node: forma de shell', h.command);
h = mod.runner({ ...base, platform: 'win32', env: { ProgramFiles: 'C:\\Program Files' }, test: found('C:\\Program Files\\nodejs\\node.exe') });
check(h.command === 'C:\\Program Files\\nodejs\\node.exe' && !h.shell, 'Windows com Node');

console.log('== troca do settings.json falha');
const rename = fs.renameSync, kept = fs.readFileSync(SETTINGS, 'utf8');
fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => { if (String(to).endsWith('settings.json')) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); rename(from, to); }) as typeof fs.renameSync;   // como no Windows com o arquivo aberto
let thrown = false;
try { mod.install(); } catch { thrown = true; } finally { fs.renameSync = rename; }
check(thrown && fs.readFileSync(SETTINGS, 'utf8') === kept && !fs.readdirSync(CONFIG).some((f) => f.endsWith('.tmp')), 'erro avisado, settings.json intacto e sem temporário com o conteúdo dele');

host.stop();
fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
finish();
