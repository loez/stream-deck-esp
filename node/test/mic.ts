// Mudo do microfone: comandos e leitura de volta com um executor FALSO (nenhum microfone de verdade é tocado), o estado do botão e o desenho.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { linuxMic, macMic, MIC_DEFAULT_VOL } from '../src/platform/mic.ts';
import type { Run } from '../src/platform/mic.ts';
import { platform } from '../src/platform/index.ts';
import { Store } from '../src/config.ts';
import { cleanAction, runAction } from '../src/actions.ts';
import { renderButton } from '../src/render.ts';
import { stateKey, stateOf, stateRefresh, stateTag } from '../src/state.ts';

let checks = 0; const fails: string[] = [];
const check = (ok: boolean, what: string, detail = '') => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what + ' ' + detail); console.log(`  ✗ ${what} ${detail}`); } };

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-mic-')), file = path.join(tmp, 'mic.json');
  console.log('== macOS (volume de entrada zerado)');
  let vol: string = '62', stuck = false, chan = 'missing value'; const sent: string[] = [];
  let devMute: number | null = null, minDb: number | null = -96, broken = false, dev: string | null = 'Mesa';
  const osa: Run = async (c) => { if (c[1] === '-l') { if (c[4] === 'mute' && !stuck) devMute = Number(c[5]); if (c[4] === 'info' || c[4] === 'mute') return broken ? [1, '', 'falhou'] : [0, JSON.stringify({ dev, mute: devMute, minDb }), '']; if (c[4] !== undefined && !stuck) chan = c[4]; return [0, chan + '\n', '']; } const s = c[2]!; sent.push(s); const m = /^set volume input volume (\d+)$/.exec(s); if (m) { if (!stuck) vol = m[1]!; return [0, '', '']; } return [0, vol + '\n', '']; };
  const mac = macMic(osa, file, 'mic.js');
  check((await mac.micMuted()) === false, 'aberto lido');
  check((await mac.micSetMuted(true))[0] && vol === '0' && (await mac.micMuted()) === true, 'silencia zerando e confere');
  await mac.micSetMuted(true); check(JSON.parse(fs.readFileSync(file, 'utf8')).volume === 62, 'silenciar de novo não perde o volume guardado');
  check((await macMic(osa, file, 'mic.js').micSetMuted(false))[0] && vol === '62', 'reativa no volume anterior (inclusive depois de reiniciar o app)');
  fs.rmSync(file); vol = '0';
  const r = await mac.micSetMuted(false); check(r[0] && vol === String(MIC_DEFAULT_VOL) && r[1].includes('75%'), 'volume anterior desconhecido: usa o padrão e avisa', r[1]);
  vol = 'missing value'; check((await mac.micMuted()) === null && !(await mac.micSetMuted(true))[0], 'dispositivo sem controle de volume: sem estado e erro');
  chan = '27'; check((await mac.micMuted()) === false && (await mac.micSetMuted(true))[0] && chan === '0' && (await mac.micMuted()) === true, 'sem controle geral: zera pelos canais e confere');
  check((await mac.micSetMuted(false))[0] && chan === '27', 'sem controle geral: volta ao volume anterior');
  stuck = false; vol = '40'; devMute = 0;
  check((await mac.micSetMuted(true))[0] && (devMute as number | null) === 1 && vol === '40' && (await mac.micMuted()) === true, 'aparelho com mudo próprio: usa o mudo e não mexe no volume');
  check((await mac.micSetMuted(false))[0] && (devMute as number | null) === 0 && (await mac.micMuted()) === false, 'mudo próprio: desliga');
  devMute = null; minDb = -33.5;
  const g = await mac.micSetMuted(true); check(!g[0] && g[1].includes('não pode ser silenciado') && vol === '40' && (await mac.micMuted()) === false, 'zero que ainda capta: avisa, não mexe no volume nem marca mudo', g[1]);
  fs.writeFileSync(file, JSON.stringify({ volume: 27 })); vol = '0';
  check((await mac.micMuted()) === false && !(await mac.micSetMuted(true))[0] && vol === '27', 'ficou zerado pela versão anterior: mostra aberto e devolve o volume');
  minDb = null; vol = '40'; check(!(await mac.micSetMuted(true))[0] && vol === '40', 'faixa desconhecida: não promete silêncio');
  minDb = -96;
  vol = '50'; stuck = true; check(!(await mac.micSetMuted(true))[0], 'o volume não mudou: erro (não confia no código de retorno)');

  console.log('\n== macOS: leitura falha e volume por aparelho');
  stuck = false; devMute = null; minDb = -96; fs.writeFileSync(file, JSON.stringify({ volume: 80 }));
  broken = true; vol = '0'; let n = sent.length;
  const bad = await mac.micSetMuted(true); check(!bad[0] && vol === '0' && !sent.slice(n).some((s) => s.startsWith('set volume')), 'info falhou: silenciar não mexe no volume (nem reabre o que estava zerado)', `${bad[1]} ${vol}`);
  check((await mac.micMuted()) === null, 'info falhou: sem estado');
  vol = '40'; n = sent.length; check(!(await mac.micSetMuted(false))[0] && !sent.slice(n).some((s) => s.startsWith('set volume')), 'info falhou: reativar um volume aberto não afirma nada');
  vol = '0'; check((await mac.micSetMuted(false))[0] && vol === '80', 'info falhou: reativar ainda desfaz o zero');
  broken = false; minDb = null; vol = '0'; n = sent.length; check(!(await mac.micSetMuted(true))[0] && vol === '0' && !sent.slice(n).some((s) => s.startsWith('set volume')), 'faixa não lida: silenciar não aumenta o volume', vol);
  minDb = -96; fs.rmSync(file); dev = 'Mesa'; vol = '62'; await mac.micSetMuted(true); dev = 'Headset'; vol = '30'; await mac.micSetMuted(true);
  dev = 'Mesa'; vol = '0'; await mac.micSetMuted(false); check(vol === '62', 'cada microfone volta ao próprio volume', vol);
  dev = 'Headset'; vol = '0'; await mac.micSetMuted(false); check(vol === '30', 'inclusive o segundo', vol);
  dev = 'Outro'; vol = '0'; const unk = await mac.micSetMuted(false); check(unk[0] && vol === String(MIC_DEFAULT_VOL) && unk[1].includes('75%'), 'microfone sem volume guardado não herda o de outro', vol);
  dev = null; vol = '0'; await mac.micSetMuted(false); check(vol === '30', 'sem nome do aparelho: o último guardado', vol);

  console.log('\n== Linux (pactl / wpctl)');
  let muted = false, source = 'alsa_input.mic', pactl = true;
  const sh: Run = async (c) => {
    if (c[0] === 'pactl') {
      if (!pactl) return [127, '', ''];
      if (c[1] === 'get-default-source') return [0, source + '\n', ''];
      if (c[1] === 'set-source-mute') { muted = c[3] === '1'; return [0, '', '']; }
      return [0, `Mute: ${muted ? 'yes' : 'no'}\n`, ''];
    }
    if (c[1] === 'set-mute') { muted = c[3] === '1'; return [0, '', '']; }
    return [0, `Volume: 0.50${muted ? ' [MUTED]' : ''}\n`, ''];
  };
  const lin = linuxMic(sh);
  check((await lin.micMuted()) === false && (await lin.micSetMuted(true))[0] && muted && (await lin.micMuted()) === true, 'pactl: silencia e lê de volta');
  pactl = false; check((await lin.micSetMuted(false))[0] && !muted, 'sem pactl: wpctl');
  pactl = true; source = 'alsa_output.hdmi.monitor'; check((await lin.micMuted()) === null && !(await lin.micSetMuted(true))[0], 'sem microfone (fonte padrão é o monitor da saída): sem estado e erro');

  console.log('\n== botão');
  let mic = false as boolean | null;
  Object.assign(platform, { micMuted: async () => mic, micSetMuted: async (m: boolean) => { mic = m; return [true, 'ok']; } });
  const store = new Store(path.join(tmp, 'c.json'), path.join(tmp, 's.json')), act = { type: 'media', key: 'micmute' };
  check(cleanAction(act, false, { kind: 'key' })?.key === 'micmute', 'ação aceita');
  store.getButton(1, 0)!.action = act;
  await stateRefresh([act]); const open = await renderButton(store, 1, 0);
  check(stateKey(act) === 'mic' && stateOf(act) === 'on', 'aberto: bolinha verde');
  await runAction(store, 1, 0); check(mic === true, 'toque silencia');
  await stateRefresh([act]); const shut = await renderButton(store, 1, 0);
  check(stateTag(act) === 'alert' && !open.toBuffer('image/png').equals(shut.toBuffer('image/png')), 'mudo: desenho diferente (microfone cortado, vermelho)');
  await Promise.all([runAction(store, 1, 0), runAction(store, 1, 0)]); check(mic === true, 'dois toques seguidos alternam duas vezes');
  mic = null; const no = await runAction(store, 1, 0); await stateRefresh([act]); check(!no[0] && stateOf(act) === null, 'sem leitura: erro e sem marca', no[1]);

  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log(`\n${checks - fails.length}/${checks} ok`); if (fails.length) { console.log(fails.join('\n')); process.exit(1); }
  process.exit(0);
}
void main();
