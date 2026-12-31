// Plugin "Soundboard": teclas tocam arquivos de som do usuário (tocar/parar, repetir, volume por tecla), "parar tudo" e volume geral (teclas ou knob).
// SDK do projeto (deck-plugin.mjs, protocolo v2). Sem dependências. O tocador está em player.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Plugin } from './deck-plugin.mjs';
import { Sounds, commands } from './player.mjs';
import { icon, COLORS } from './icons.mjs';

const plugin = new Plugin();
const EN = plugin.language.startsWith('en');
const T = (pt, en) => (EN ? en : pt);
const short = (b) => b.action.split('.').pop();
const sounds = new Sounds();
const STEP = 5;          // por toque nas teclas de volume e por passo do knob
const ERROR_MS = 4000;   // quanto tempo o botão mostra ERRO
let master = 100, saving = null;

const percent = (v, fallback = 100) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? fallback : Math.max(0, Math.min(100, Math.round(Number(v)))));

/** Caminho como o usuário colou: tira aspas ("Copiar como caminho" do Windows) e abre o "~". */
function fileOf(b) {
  let f = String(b.settings.file ?? '').trim().replace(/^"(.*)"$|^'(.*)'$/, '$1$2');
  if (/^~[\\/]/.test(f)) f = path.join(os.homedir(), f.slice(2));
  return f;
}
/** '' = pode tocar; senão [texto no ícone, aviso]. */
function problem(b) {
  const f = fileOf(b);
  if (!f) return [T('SEM SOM', 'NO SOUND'), T('Escolha o arquivo na tela do botão', 'Pick the file in the button settings')];
  if (!path.isAbsolute(f)) return [T('CAMINHO?', 'PATH?'), T('Informe o caminho completo do arquivo', 'Enter the full path of the file')];
  try { if (fs.statSync(f).isFile()) return ''; } catch { /* não existe */ }
  return [T('SUMIU', 'MISSING'), T('Arquivo não encontrado', 'File not found')];
}
const nameOf = (b) => String(b.settings.title || '').trim() || path.basename(fileOf(b)).replace(/\.[^.]+$/, '');

function face(b) {   // [ícone, texto para "mostrar texto"]
  const a = short(b);
  if (a === 'stopall') { const n = sounds.size; return [icon('stopall', n ? COLORS.stop : COLORS.off, n ? T(`PARAR ${n}`, `STOP ${n}`) : T('PARAR', 'STOP'), { active: n > 0 }), T('Parar tudo', 'Stop all')]; }
  if (a === 'volume' || a === 'volup' || a === 'voldown') {
    const label = a === 'volup' ? '+' : a === 'voldown' ? '-' : '';
    return [icon(a, master ? COLORS.fg : COLORS.warn, `${master}%`, { level: master }), `Volume ${label}\n${master}%`];
  }
  const playing = sounds.has(b.id), loop = b.settings.loop === true;
  if (b.state.error) return [icon('play', COLORS.warn, T('ERRO', 'ERROR')), T('Erro ao tocar', 'Playback error')];
  const p = problem(b);
  if (p) return [icon('play', COLORS.warn, p[0]), p[0]];
  return [icon(playing ? 'stop' : 'play', playing ? COLORS.on : COLORS.fg, nameOf(b), { active: playing, loop }), nameOf(b)];
}
function draw(b) { const [image, text] = face(b); b.set({ image, text }); }
const drawAll = (...names) => names.forEach((n) => plugin.list(n).forEach(draw));

function clearError(b) { clearTimeout(b.state.timer); b.state.error = false; }
function fail(b, message) {
  plugin.log(message, 'error');
  b.alert(); b.toast(T('Não consegui tocar o som', 'Could not play the sound'));
  clearTimeout(b.state.timer);
  b.state.error = true;
  b.state.timer = setTimeout(() => { b.state.error = false; if (plugin.buttons.get(b.id) === b) draw(b); }, ERROR_MS);
}

function toggle(b) {
  if (sounds.stop(b.id)) { draw(b); return drawAll('stopall'); }
  clearError(b);
  const p = problem(b);
  if (p) { draw(b); b.alert(); return b.toast(p[1]); }
  const file = fileOf(b), loop = b.settings.loop === true;
  if (!commands({ file, volume: 1, loop }).length) { fail(b, `sem programa de som para ${path.extname(file) || 'este arquivo'} (no Linux: instale pipewire ou pulseaudio-utils)`); return draw(b); }
  sounds.play(b.id, { file, loop, volume: () => (percent(b.settings.volume) * master) / 10000 }, (error) => {
    if (error) fail(b, error.message);
    draw(b); drawAll('stopall');
  });
  draw(b); drawAll('stopall');
}
function stopAll() { sounds.stopAll(); drawAll('sound', 'stopall'); }

/** Volume geral: vale para o próximo toque (e, na repetição, na próxima volta); os programas do sistema não mudam o volume de um som já tocando. */
function setMaster(v) {
  master = percent(v, master);
  drawAll('volume', 'volup', 'voldown');
  clearTimeout(saving);
  saving = setTimeout(() => plugin.setGlobal({ volume: master }), 300);   // o knob manda muitos passos: grava uma vez
}

const ready = plugin.ready.then(() => plugin.getGlobal()).then((g) => { master = percent(g.volume); });
const after = (fn) => async (...args) => { await ready; fn(...args); };
const common = { onAdd: after((b) => draw(b)), onSettings: after((b) => { clearError(b); draw(b); }), onActive: after((b, on) => { if (on) draw(b); }) };

plugin.action('sound', { ...common, onPress: after(toggle),
  // outro arquivo ou outra repetição: o que está tocando para
  onSettings: after((b) => {
    const s = `${fileOf(b)}|${b.settings.loop === true}`;
    if (b.state.sig !== undefined && b.state.sig !== s && sounds.stop(b.id)) drawAll('stopall');
    b.state.sig = s; clearError(b); draw(b);
  }),
  onAdd: after((b) => { b.state.sig = `${fileOf(b)}|${b.settings.loop === true}`; draw(b); }),
  onRemove: (b) => { clearTimeout(b.state.timer); if (sounds.stop(b.id)) drawAll('stopall'); },
  onMessage: after((b, m) => {
    if (m?.type === 'test' && !sounds.has(b.id)) toggle(b);
    else if (m?.type === 'stop' && sounds.stop(b.id)) { draw(b); drawAll('stopall'); }
    const p = problem(b);
    b.sendToUI({ type: 'status', error: p ? p[1] : '' });
  }),
});
plugin.action('stopall', { ...common, onPress: after(stopAll) });
plugin.action('volup', { ...common, onPress: after(() => setMaster(master + STEP)) });
plugin.action('voldown', { ...common, onPress: after(() => setMaster(master - STEP)) });
// Num knob: girar ajusta, apertar para tudo. Numa tecla (aparelho sem knob): tocar também para tudo.
plugin.action('volume', { ...common, onPress: after(stopAll), onRotate: after((b, ticks) => setMaster(master + ticks * STEP)) });

// O app encerra o plugin (ou cai): os sons iniciados aqui param junto. No Windows o Node já encerra os filhos.
const quit = () => { sounds.stopAll(); process.exit(0); };
plugin.onClose = quit;
process.on('SIGTERM', quit);
process.on('SIGINT', quit);
process.on('exit', () => sounds.stopAll());
