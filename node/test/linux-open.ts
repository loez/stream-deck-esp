// Efeito de verdade no Linux (só no contêiner, ver test/linux/): "Abrir arquivo ou pasta" chama o programa padrão registrado, e o atalho com a tecla Super chega ao X11.
// Precisa de Xvfb (DISPLAY), xdg-utils, xdotool e xev.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-open-linux-'));
Object.assign(process.env, { HOME: path.join(TMP, 'home'), DECK_DATA: path.join(TMP, 'data'), XDG_DATA_HOME: path.join(TMP, 'home', '.local', 'share'), XDG_CONFIG_HOME: path.join(TMP, 'home', '.config') });
delete process.env.XDG_CURRENT_DESKTOP; delete process.env.XDG_SESSION_TYPE; delete process.env.WAYLAND_DISPLAY; delete process.env.DECK_DRYRUN;
const { openSaved } = await import('../src/openpath.ts');
const { allowCommands } = await import('../src/command.ts');
const { platform } = await import('../src/platform/index.ts');
const { parseHotkey } = await import('../src/actions.ts');

let checks = 0, fails = 0;
const check = (ok: boolean, what: string, detail: unknown = '') => { checks++; if (!ok) fails++; console.log(`  ${ok ? '✓' : '✗'} ${what}${ok ? '' : ' ' + JSON.stringify(detail)}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const marks = () => { try { return fs.readFileSync(path.join(TMP, 'marca'), 'utf8'); } catch { return ''; } };
const until = async (fn: () => boolean) => { for (let k = 0; k < 60 && !fn(); k++) await sleep(100); return fn(); };

// Nunca ficar preso: se algo do ambiente faltar (xev, janela que não aparece), falha em vez de esperar para sempre.
setTimeout(() => { console.log('  ✗ o teste passou de 90 s'); process.exit(1); }, 90_000).unref();

const apps = path.join(process.env.XDG_DATA_HOME!, 'applications');
fs.mkdirSync(apps, { recursive: true }); fs.mkdirSync(process.env.XDG_CONFIG_HOME!, { recursive: true });
fs.writeFileSync(path.join(TMP, 'marca.sh'), `#!/bin/sh\necho "$1" >> "${path.join(TMP, 'marca')}"\n`, { mode: 0o755 });
fs.writeFileSync(path.join(apps, 'marca.desktop'), `[Desktop Entry]\nType=Application\nName=Marca\nExec=${path.join(TMP, 'marca.sh')} %f\nMimeType=text/plain;inode/directory;application/x-shellscript;text/x-shellscript;\n`);
fs.writeFileSync(path.join(process.env.XDG_CONFIG_HOME!, 'mimeapps.list'), '[Default Applications]\ntext/plain=marca.desktop\ninode/directory=marca.desktop\napplication/x-shellscript=marca.desktop\ntext/x-shellscript=marca.desktop\n');
const doc = path.join(TMP, 'um documento.txt'), dir = path.join(TMP, 'uma pasta'), script = path.join(TMP, 'faz.sh');
fs.writeFileSync(doc, 'ola\n'); fs.mkdirSync(dir); fs.writeFileSync(script, '#!/bin/sh\n', { mode: 0o755 });

console.log('— Linux: abrir arquivo ou pasta (xdg-open de verdade)');
let r = await openSaved(doc); check(r[0] && await until(() => marks().includes(doc)), 'documento vai para o programa padrão, com o caminho inteiro', [r, marks()]);
r = await openSaved(dir); check(r[0] && await until(() => marks().includes(dir)), 'pasta vai para o programa padrão', [r, marks()]);
r = await openSaved(script); await sleep(800); check(!r[0] && !marks().includes(script), 'script sem permissão: nada é aberto', r);
allowCommands(true); r = await openSaved(script); check(r[0] && await until(() => marks().includes(script)), 'script com permissão: abre', r);

console.log('— Linux: tecla Super chega ao X11 (xev)');
const xev = spawn('stdbuf', ['-oL', 'xev', '-name', 'decktest', '-event', 'keyboard'], { stdio: ['ignore', 'pipe', 'inherit'] });
xev.on('exit', (rc) => { if (rc) { console.log(`  ✗ o xev não rodou (código ${rc}): instale x11-utils`); process.exit(1); } });
let seen = ''; xev.stdout.on('data', (d) => { seen += String(d); });
await sleep(800);
const focus = spawn('xdotool', ['search', '--sync', '--name', 'decktest', 'windowfocus', '--sync'], { stdio: 'inherit' });
await new Promise((res) => { focus.on('exit', res); setTimeout(() => { focus.kill(); res(null); }, 10_000); });
const press = async (keys: string) => { seen = ''; const [mods, key] = parseHotkey(keys); const res = await platform.hotkey(mods, key); await sleep(500); return { res, ev: seen.replace(/\n(?!\n)/g, ' ') }; };
const state = (ev: string, sym: string) => new RegExp(`KeyPress event[^\\n]*?state (0x[0-9a-f]+)[^\\n]*?keysym 0x[0-9a-f]+, ${sym}\\)`).exec(ev)?.[1];
let k = await press('win+d'); check(k.res[0] && /Super_L\)/.test(k.ev) && state(k.ev, 'd') === '0x40', 'win+d: Super apertada quando o D chega', [k.res, state(k.ev, 'd'), k.ev.slice(0, 600)]);
k = await press('cmd+d'); check(state(k.ev, 'd') === '0x4' && !/Super/.test(k.ev), 'cmd+d continua sendo Ctrl+D', [k.res, state(k.ev, 'd')]);
xev.kill();
allowCommands(false);
fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
console.log(`\n${checks} verificações, ${fails} falha(s)`);
process.exit(fails ? 1 : 0);
