// Mudo do microfone no macOS e no Linux, com o executor de comandos injetável (testes usam um falso; nada de mexer no microfone de quem roda o teste).
//  - macOS: usa o mudo do próprio aparelho, se existir; senão zera o volume de entrada, mas só quando o zero é silêncio
//    (vários headsets ainda captam no zero). O volume anterior fica num arquivo e volta ao reativar.
//  - Linux (PulseAudio/PipeWire) tem mudo de verdade na fonte padrão; o volume não é tocado.
import fs from 'node:fs';
import type { Result } from './types.ts';

export type Run = (cmd: string[]) => Promise<[number, string, string]>;
export type Mic = { micMuted(): Promise<boolean | null>; micSetMuted(muted: boolean): Promise<Result> };
export const MIC_SILENT_DB = -60;   // volume mínimo do aparelho (dB) a partir do qual "zero" conta como silêncio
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
  const NOMUTE = 'este microfone não pode ser silenciado pelo macOS';
  const device = async (...args: string[]): Promise<{ mute: number | null; minDb: number | null }> => {
    const [rc, o] = await channels(...(args.length ? args : ['info']));
    try { const d = JSON.parse(o); if (rc === 0) return { mute: d.mute ?? null, minDb: d.minDb ?? null }; } catch { /* sem leitura */ }
    return { mute: null, minDb: null };
  };
  const zeroIsSilent = (d: { minDb: number | null }): boolean => d.minDb !== null && d.minDb <= MIC_SILENT_DB;   // sem saber a faixa, não promete silêncio
  const restore = async (): Promise<[boolean, string]> => {   // volume zerado volta ao de antes
    const back = saved(); await write(back ?? MIC_DEFAULT_VOL);
    const now = await read(); if (!now) return [false, NOCTL];
    return [true, back === null ? `microfone reativado em ${MIC_DEFAULT_VOL}% (o volume anterior não era conhecido)` : 'ok'];
  };
  return {
    async micMuted() {
      const d = await device(); if (d.mute === 1) return true;
      const v = await read();
      if (v === null) return d.mute === null ? null : false;
      return v === 0 && (d.mute !== null || zeroIsSilent(d));   // zero que ainda capta não conta como mudo
    },
    async micSetMuted(muted) {
      const d = await device();
      if (d.mute !== null) {   // 1º: o mudo do próprio aparelho (o volume não é tocado)
        if ((await device('mute', muted ? '1' : '0')).mute !== (muted ? 1 : 0)) return [false, 'o microfone não mudou de estado'];
        return !muted && (await read()) === 0 ? restore() : [true, 'ok'];
      }
      const v = await read(); if (v === null) return [false, NOCTL];
      if (!muted) return v > 0 ? [true, 'ok'] : restore();
      if (!zeroIsSilent(d)) {   // 3º: nem mudo nem silêncio no zero: não finge (e devolve o volume, se estava zerado)
        if (v === 0) await restore();
        return [false, NOMUTE];
      }
      if (v === 0) return [true, 'ok'];   // 2º: o zero é silêncio
      try { fs.writeFileSync(file, JSON.stringify({ volume: v })); } catch { return [false, 'não consegui guardar o volume do microfone']; }   // sem guardar, não zera: o volume se perderia
      await write(0);
      return (await read()) === 0 ? [true, 'ok'] : [false, NOCTL];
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
