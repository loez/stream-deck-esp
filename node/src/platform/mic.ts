// Mudo do microfone no macOS e no Linux, com o executor de comandos injetável (testes usam um falso; nada de mexer no microfone de quem roda o teste).
//  - macOS não tem "mudo" de entrada: silencia-se zerando o volume de entrada do dispositivo padrão. O volume anterior fica num arquivo e volta ao reativar.
//  - Linux (PulseAudio/PipeWire) tem mudo de verdade na fonte padrão; o volume não é tocado.
import fs from 'node:fs';
import type { Result } from './types.ts';

export type Run = (cmd: string[]) => Promise<[number, string, string]>;
export type Mic = { micMuted(): Promise<boolean | null>; micSetMuted(muted: boolean): Promise<Result> };
export const MIC_DEFAULT_VOL = 75;   // usado só quando não sabemos o volume de antes (ex.: já estava zerado quando o app foi aberto)

export function macMic(run: Run, file: string, script: string): Mic {
  let perChannel = false;   // microfone sem controle geral de volume (vários headsets USB): o AppleScript não o enxerga
  const parse = ([rc, o]: [number, string, string]): number | null => {   // "missing value" vira null
    const s = o.trim(), v = Number(s);
    return rc === 0 && s !== '' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null;
  };
  const channels = (...args: string[]) => run(['osascript', '-l', 'JavaScript', script, ...args]);
  const read = async (): Promise<number | null> => {
    const v = parse(await run(['osascript', '-e', 'input volume of (get volume settings)']));
    perChannel = v === null;
    return v ?? parse(await channels());
  };
  const write = (v: number) => (perChannel ? channels(String(Math.round(v))) : run(['osascript', '-e', `set volume input volume ${Math.round(v)}`]));
  const saved = (): number | null => { try { const v = Number(JSON.parse(fs.readFileSync(file, 'utf8')).volume); return Number.isFinite(v) && v > 0 && v <= 100 ? v : null; } catch { return null; } };
  const NOCTL = 'este microfone não deixa o macOS ajustar o volume de entrada';
  return {
    async micMuted() { const v = await read(); return v === null ? null : v === 0; },
    async micSetMuted(muted) {
      const v = await read(); if (v === null) return [false, NOCTL];
      if (muted) {
        if (v === 0) return [true, 'ok'];
        try { fs.writeFileSync(file, JSON.stringify({ volume: v })); } catch { return [false, 'não consegui guardar o volume do microfone']; }   // sem guardar, não zera: o volume se perderia
        await write(0);
        return (await read()) === 0 ? [true, 'ok'] : [false, NOCTL];
      }
      if (v > 0) return [true, 'ok'];
      const back = saved(); await write(back ?? MIC_DEFAULT_VOL);
      const now = await read(); if (!now) return [false, NOCTL];
      return [true, back === null ? `microfone reativado em ${MIC_DEFAULT_VOL}% (o volume anterior não era conhecido)` : 'ok'];
    },
  };
}

export function linuxMic(run: Run): Mic {
  const SRC = '@DEFAULT_SOURCE@';
  const noMic = async (): Promise<boolean> => { const [rc, o] = await run(['pactl', 'get-default-source']); return rc === 0 && o.trim().endsWith('.monitor'); };   // sem microfone o padrão vira o "monitor" da saída
  const read = async (): Promise<boolean | null> => {
    let [rc, o] = await run(['pactl', 'get-source-mute', SRC]);
    if (rc === 0 && o.trim()) return /yes|sim/i.test(o);
    [rc, o] = await run(['wpctl', 'get-volume', '@DEFAULT_AUDIO_SOURCE@']);
    return rc === 0 && /Volume/i.test(o) ? /MUTED/.test(o) : null;
  };
  return {
    async micMuted() { return (await noMic()) ? null : read(); },
    async micSetMuted(muted) {
      if (await noMic()) return [false, 'nenhum microfone encontrado'];
      const v = muted ? '1' : '0';
      let [rc] = await run(['pactl', 'set-source-mute', SRC, v]);
      if (rc !== 0) [rc] = await run(['wpctl', 'set-mute', '@DEFAULT_AUDIO_SOURCE@', v]);
      if (rc !== 0) return [false, 'instale pulseaudio-utils (pactl) ou wireplumber (wpctl)'];
      return (await read()) === muted ? [true, 'ok'] : [false, 'o microfone não mudou de estado'];
    },
  };
}
