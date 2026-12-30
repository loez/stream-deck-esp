// Gravação segura dos arquivos de configuração e o que fazer quando um deles está corrompido: ele é posto de lado (nunca sobrescrito) e a última
// gravação boa (<arquivo>.bak) volta a valer. A página avisa o usuário (recoveries).
import fs from 'node:fs';
import path from 'node:path';

/** No Windows o rename falha por instantes quando o antivírus ou o indexador segura o arquivo: tenta de novo antes de desistir. */
export function renameRetry(from: string, to: string, rename: (a: string, b: string) => void = fs.renameSync): void {
  for (let k = 1; ; k++) {
    try { rename(from, to); return; } catch (e) {
      if (k >= 6 || !['EPERM', 'EACCES', 'EBUSY'].includes(String((e as NodeJS.ErrnoException).code))) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * k);
    }
  }
}
/** Grava `data` em `file` sem deixar o arquivo pela metade (temporário + fsync + rename). `backup`: depois de gravar, deixa uma segunda cópia em <file>.bak. */
export function writeAtomic(file: string, data: string, opts: { backup?: boolean } = {}): void {
  const tmp = file.replace(/\.json$/, '') + '.tmp', fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, data); try { fs.fsyncSync(fd); } catch { /* sistema de arquivos sem fsync */ } } finally { fs.closeSync(fd); }
  renameRetry(tmp, file);
  if (opts.backup) keepBackup(file);
}
/** <file>.bak = o conteúdo atual (quem chama sabe que ele é bom: acabou de gravar ou de ler). Falhar aqui não impede nada. */
export function keepBackup(file: string): void {
  try { fs.copyFileSync(file, file + '.bak'); } catch { /* sem cópia */ }
}

export type JsonRead = { state: 'ok'; value: any } | { state: 'missing' } | { state: 'bad' } | { state: 'unreadable' };
/** Lê um JSON distinguindo "não existe", "conteúdo inválido" e "não consegui ler" (permissão, arquivo preso por outro programa). */
export function readJson(file: string): JsonRead {
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return { state: (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' }; }
  try { return { state: 'ok', value: JSON.parse(text) }; } catch { return { state: 'bad' }; }
}

let holding = false;
/** Há configuração que não deu para ler: nenhuma imagem é apagada até reiniciar (o arquivo de verdade ainda pode citá-la). */
export function holdUploads(): void { holding = true; }
export function removeUpload(file: string): void { if (!holding) fs.rmSync(file, { force: true }); }

const MARK = '.corrompido-';
/** Renomeia o arquivo inválido para <file>.corrompido-<data> (ou copia, se não der para renomear). Devolve o caminho da cópia; null = não foi possível preservar. */
export function quarantine(file: string): string | null {
  const to = file + MARK + new Date().toISOString().replace(/[:.]/g, '-');
  try { fs.renameSync(file, to); return to; } catch { /* preso: tenta copiar */ }
  try { fs.copyFileSync(file, to); return to; } catch { return null; }
}
/** Há algum arquivo posto de lado nesta pasta? Enquanto houver, as imagens "sem uso" não são apagadas: o arquivo corrompido ainda pode citá-las. */
export function hasQuarantined(dir: string): boolean {
  try { return fs.readdirSync(dir).some((f) => /^(config|profiles)\.json\.corrompido-/.test(f)); } catch (e) { return (e as NodeJS.ErrnoException).code !== 'ENOENT'; }
}

/** O que aconteceu na abertura de um arquivo corrompido (mostrado na página até o usuário dispensar). `from`: de onde veio o conteúdo usado. */
export type Recovery = { file: string; copy: string | null; from: 'bak' | 'default' | 'folders' | 'none' };
export const recoveries: Recovery[] = [];
export function reportRecovery(r: Recovery): void {
  recoveries.push(r);
  const what = { bak: 'voltei à última gravação boa (.bak)', default: 'não há cópia boa: comecei com uma configuração nova', folders: 'refiz a lista pelos perfis guardados em disco', none: 'não consegui ler nem preservar o arquivo: nada será gravado por cima dele' }[r.from];
  console.log(`[config] ${path.basename(r.file)} inválido ou ilegível (${r.file}): ${what}.${r.copy ? ` O original ficou em ${r.copy}` : ''}`);
}
