// Processo auxiliar que fica rodando e imprime o estado, uma linha por vez (macOS: osascript; Windows: PowerShell): assim nenhuma consulta abre um processo novo.
import { spawn } from 'node:child_process';

export function lineWatcher<T>(cmd: string, args: string[], parse: (line: string) => T) {
  let proc: ReturnType<typeof spawn> | null = null, latest: T | null = null, startedAt = 0;
  const stop = (): void => { const p = proc; proc = null; latest = null; startedAt = 0; try { p?.kill(); } catch { /* já saiu */ } };
  process.on('exit', stop);
  return {
    /** Última linha lida (null até a primeira). Inicia o processo se preciso; se ele cair, só tenta de novo depois de 30 s. */
    read(): T | null {
      if (!proc && Date.now() - startedAt > 30_000) {
        startedAt = Date.now(); let buf = '';
        const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
        proc = p;
        p.stdout!.setEncoding('utf8').on('data', (d) => {
          if (proc !== p) return;
          buf += String(d); let i;
          while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); try { latest = parse(line); } catch { /* linha cortada: fica a anterior */ } }
        });
        const gone = () => { if (proc === p) { proc = null; latest = null; } };
        p.on('exit', gone); p.on('error', gone);
      }
      return latest;
    },
    stop,
  };
}
