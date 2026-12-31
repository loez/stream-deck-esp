// Plugin Soundboard: host de plugins falso + tocador falso (um script que só anota e espera). Nenhum som é tocado.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fakeHost, checkPackage, check, finish, until, sleep, pluginDir } from './plugin-fake-host.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-soundboard-'));
const LOG = path.join(tmp, 'tocados.jsonl'), FAKE = path.join(tmp, 'tocador.mjs');
// o "som" é um texto: ms=<quanto dura> exit=<código>; sem nada, toca "para sempre"
fs.writeFileSync(FAKE, `import fs from 'node:fs';
const [file, volume, loop] = process.argv.slice(2);
fs.appendFileSync(process.env.DECK_FAKE_LOG, JSON.stringify({ pid: process.pid, file, volume, loop }) + '\\n');
const c = fs.readFileSync(file, 'utf8');
setTimeout(() => process.exit(Number(/exit=(\\d+)/.exec(c)?.[1] ?? 0)), Number(/ms=(\\d+)/.exec(c)?.[1] ?? 60000));
`);
const sound = (name: string, content = '') => { const f = path.join(tmp, name); fs.writeFileSync(f, content); return f; };
const long = sound("Buzina; $(x) 'a' & b.wav")   /* sem aspas duplas: o Windows não as aceita em nome de arquivo */, other = sound('aplauso.mp3'), short = sound('curto.wav', 'ms=80'), broken = sound('quebrado.wav', 'ms=10 exit=3');
const log = (): { pid: number; file: string; volume: string; loop: string }[] => { try { return fs.readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const dead = (pid: number) => until(() => !alive(pid));

console.log('== pacote');
checkPackage('soundboard.deckplugin');

console.log('== comandos por sistema');
const { commands } = await import('../../plugins-proprios/soundboard.deckplugin/plugin/player.mjs' as string);
const evil = '/x/a; rm -rf $HOME `y`.wav';
const mac = commands({ file: evil, volume: 0.5, loop: false, platform: 'darwin', env: {}, exists: () => true });
check(mac.length === 1 && mac[0].cmd === '/usr/bin/afplay' && mac[0].args.join('|') === `-v|0.500|${evil}`, 'macOS: afplay por caminho completo, arquivo como um argumento só');
const win = commands({ file: 'C:\\som\\a b.mp3', volume: 0.5, loop: true, platform: 'win32', env: { SystemRoot: 'D:\\Windows' }, exists: () => true });
check(win[0].cmd === 'D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' && win[0].args.includes('-File') && !win[0].args.includes('-Command')
  && win[0].args.slice(win[0].args.indexOf('-Sound')).join('|') === '-Sound|C:\\som\\a b.mp3|-Volume|50|-Loop' && win[0].loops === true, 'Windows: PowerShell por caminho completo, -File e o arquivo como argumento', JSON.stringify(win));
check(fs.existsSync(path.join(pluginDir('soundboard.deckplugin'), 'plugin', 'play.ps1')), 'play.ps1 vai no plugin');
const linux = commands({ file: evil, volume: 0.5, loop: false, platform: 'linux', env: { PATH: '', LC_ALL: 'pt_BR.UTF-8' }, exists: () => true });
check(linux.map((c: any) => c.cmd).join() === '/usr/bin/pw-play,/usr/bin/paplay,/usr/bin/aplay', 'Linux: pw-play, paplay, aplay, mesmo com PATH vazio');
check(linux[0].args[1] === evil && linux[0].args[0] === '--volume=0.500' && linux[0].env.LC_NUMERIC === 'C' && !('LC_ALL' in linux[0].env) && linux[1].args[0] === '--volume=32768', 'Linux: volume de cada programa, número com ponto em qualquer idioma');
const alsa = (file: string) => commands({ file, volume: 1, loop: false, platform: 'linux', env: {}, exists: (f: string) => f === '/usr/bin/aplay' });
check(alsa('/a.wav').length === 1 && alsa('/a.mp3').length === 0, 'Linux só com aplay: só WAV/AU/VOC');

const env = { DECK_SOUNDBOARD_PLAYER: FAKE, DECK_FAKE_LOG: LOG };
const host = await fakeHost('soundboard.deckplugin', { env, global: { volume: 80 } });
const last = () => log().at(-1)!;
const started = async (n: number) => { await until(() => log().length >= n); return log()[n - 1]!; };

console.log('== tocar e parar');
host.add('sound', 'a', { file: long, volume: 50 }, '0_0');
host.add('sound', 'b', { file: other, title: 'Palmas' }, '1_0');
host.add('stopall', 'all', {}, '2_0');
host.add('volume', 'vol', {}, '0_1');
await until(() => host.face('vol') && host.face('b'));
check(/>Palmas</.test(host.face('b')) && /80%/.test(host.face('vol')), 'mostra o nome e o volume guardado');
host.press('a');
const p1 = await started(1);
check(p1.file === long && p1.volume === '0.400' && p1.loop === '0', 'toca o arquivo (nome com aspas e símbolos) com volume da tecla x geral', JSON.stringify(p1));
check(!!(await until(() => /x="4" y="4"/.test(host.face('a')) && /PARAR 1/.test(host.face('all')))), 'destaca a tecla e conta no "parar tudo"');
host.press('a');
check(!!(await dead(p1.pid)) && !!(await until(() => !/x="4" y="4"/.test(host.face('a')))), 'tocar de novo para o processo');

console.log('== parar tudo');
host.press('a'); const p2 = await started(2); host.press('b'); const p3 = await started(3);
check(alive(p2.pid) && alive(p3.pid), 'dois sons juntos');
host.press('all');
check(!!(await dead(p2.pid)) && !!(await dead(p3.pid)) && !!(await until(() => />PARAR</.test(host.face('all')))), 'parar tudo encerra os dois');

console.log('== acabar sozinho, repetir e erro');
host.add('sound', 'c', { file: short }, '3_0');
let n = log().length;
host.press('c'); await started(n + 1); await sleep(600);
check(log().length === n + 1 && !/x="4" y="4"/.test(host.face('c')), 'som curto: toca uma vez e a tecla volta');
host.add('sound', 'r', { file: short, loop: true }, '4_0');
n = log().length; host.press('r');
check(!!(await until(() => log().length >= n + 3)), 'repetir: recomeça quando acaba', `${log().length - n}`);
host.press('r'); await sleep(500); const stopped = log().length; await sleep(600);
check(log().length === stopped, 'tocar de novo encerra a repetição');
host.add('sound', 'e', { file: broken, loop: true }, '0_2');
n = log().length; host.press('e');
check(!!(await until(() => />ERRO</.test(host.face('e')))), 'programa com erro: ERRO na tecla', host.face('e'));
await sleep(500);
check(log().length === n + 1, 'e não fica repetindo o erro');
check(host.got.some((m) => m.type === 'toast' && /tocar/.test(m.message)) && /saiu com 3/.test(JSON.stringify(host.got.filter((m) => m.type === 'log'))), 'aviso e log com o motivo');
check(!!(await until(() => !/>ERRO</.test(host.face('e')), 7000)), 'ERRO some depois');

console.log('== arquivo faltando');
n = log().length;
host.add('sound', 'x', {}, '1_2'); host.add('sound', 'y', { file: path.join(tmp, 'nao-existe.wav') }, '2_2'); host.add('sound', 'z', { file: 'relativo.wav' }, '3_2');
await until(() => host.face('z'));
check(/SEM SOM/.test(host.face('x')) && /SUMIU/.test(host.face('y')) && /CAMINHO\?/.test(host.face('z')), 'cada problema aparece na tecla');
host.press('x'); host.press('y'); host.press('z'); await sleep(400);
check(log().length === n, 'e nada é iniciado');
host.clear(); host.ui('y', { type: 'hello' });
check(!!(await until(() => host.got.find((m) => m.type === 'ui.send' && /não encontrado/.test(m.payload.error)))), 'a tela recebe o motivo');

console.log('== volume');
host.rotate('vol', 2); check(!!(await until(() => />90%</.test(host.face('vol')))), 'knob aumenta em passos de 5%');
host.rotate('vol', -100); check(!!(await until(() => />0%</.test(host.face('vol')))), 'não passa de 0');
host.rotate('vol', 100); check(!!(await until(() => />100%</.test(host.face('vol')))), 'nem de 100');
host.add('volup', 'up', {}, '1_1'); host.add('voldown', 'down', {}, '2_1');
host.press('down'); host.press('down'); host.press('up'); check(!!(await until(() => />95%</.test(host.face('vol')) && />95%</.test(host.face('up')))), 'teclas de volume (aparelhos sem knob)');
check(!!(await until(() => host.global.volume === 95)), 'o volume geral é guardado');
n = log().length; host.press('a'); const p4 = await started(n + 1);
check(p4.volume === '0.475', 'vale no próximo toque', p4.volume);
host.press('vol');
check(!!(await dead(p4.pid)), 'apertar o knob (ou a tecla de volume) para tudo');

console.log('== trocar, remover e encerrar');
host.press('a'); const p5 = await started(n + 2);
host.send({ type: 'button.settings', ...host.buttons.get('a'), settings: { file: long, volume: 10 } });
await sleep(300); check(alive(p5.pid), 'mudar só o volume não interrompe');
host.send({ type: 'button.settings', ...host.buttons.get('a'), settings: { file: other, volume: 10 } });
check(!!(await dead(p5.pid)), 'trocar o arquivo para o som');
host.press('b'); const p6 = await started(n + 3);
host.send({ type: 'button.remove', ...host.buttons.get('b') });
check(!!(await dead(p6.pid)), 'tirar o botão para o som dele');
host.press('a'); const p7 = last(); await started(n + 4); const p8 = last();
check(alive(p8.pid), 'tocando antes de fechar', String(p7.pid));
host.stop();
check(!!(await dead(p8.pid)), 'o app fecha: o plugin encerra os processos que iniciou');

fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
finish();
