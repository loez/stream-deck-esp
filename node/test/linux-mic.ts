// Linux (no Docker, com PulseAudio real e um microfone virtual como fonte padrão): o mudo do microfone muda de verdade a fonte e não mexe no volume.
import { execFileSync } from 'node:child_process';
import { platform } from '../src/platform/index.ts';

const pactl = (...a: string[]) => execFileSync('pactl', a, { env: { ...process.env, LC_ALL: 'C' } }).toString().trim();
let bad = 0; const check = (ok: boolean, what: string) => { console.log(`  ${ok ? '✓' : '✗'} ${what}`); if (!ok) bad++; };
const mute = () => pactl('get-source-mute', 'vmic'), vol = () => /(\d+)%/.exec(pactl('get-source-volume', 'vmic'))?.[1];

async function main() {
  console.log('== microfone (PulseAudio real, fonte virtual)');
  check(pactl('get-default-source') === 'vmic', 'microfone virtual é a fonte padrão');
  pactl('set-source-volume', 'vmic', '63%'); pactl('set-source-mute', 'vmic', '0');
  check((await platform.micMuted!()) === false, 'aberto lido');
  check((await platform.micSetMuted!(true))[0] && mute() === 'Mute: yes' && (await platform.micMuted!()) === true, 'silencia (conferido pelo pactl)');
  check((await platform.micSetMuted!(false))[0] && mute() === 'Mute: no' && vol() === '63', 'reativa com o mesmo volume');
  pactl('set-default-source', 'virt.monitor');
  check((await platform.micMuted!()) === null && !(await platform.micSetMuted!(true))[0], 'só o monitor da saída: sem microfone');
  pactl('set-default-source', 'vmic');
  process.exit(bad ? 1 : 0);
}
void main();
