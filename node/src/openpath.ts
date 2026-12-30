// Ação "Abrir arquivo ou pasta". Abrir um programa ou script É executá-lo, então vale a mesma trava de "Executar comando" (desligada por padrão):
// sem a permissão só abrem pastas comuns e documentos de formato conhecido (lista do que PODE; o que não estiver nela pede a permissão).
// Quem abre é a camada platform/ (sem shell: o caminho vai como argumento).
import fs from 'node:fs';
import path from 'node:path';
import { OS } from './env.ts';
import { platform } from './platform/index.ts';
import { commandsAllowed, expandHome } from './command.ts';
import { hasOpenWith } from './platform/mac.ts';

export const PATH_MAX = 400;
export const OPEN_DISABLED = 'abrir programas e scripts está desligado: ative "permitir executar comandos" em Configurações';
type Result = [boolean, string];

/** Formatos que o programa padrão só mostra ou toca. Ficam de fora, de propósito, os que podem rodar algo: html e svg (scripts), doc/xls/ppt antigos e *m (macros), atalhos, pacotes, instaladores… */
const DOCS = new Set(['txt', 'md', 'log', 'csv', 'tsv', 'pdf', 'rtf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'tif', 'tiff', 'heic',
  'mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi']);
/** Pastas do macOS que o sistema trata como programa ou instalador ("open" executa). */
const PACKAGES = /\.(app|appex|action|bundle|component|framework|kext|mpkg|pkg|plugin|prefpane|qlgenerator|saver|scptd|service|terminal|wdgt|workflow|xpc)$/i;

/** O arquivo começa como um "alias" do Finder? Ele pode apontar para um programa com nome de documento. */
function isFinderAlias(p: string): boolean {
  let fd: number | undefined;
  try {
    fd = fs.openSync(p, 'r');
    const b = Buffer.alloc(12); fs.readSync(fd, b, 0, 12, 0);
    return b.toString('latin1', 0, 4) === 'book' && b.toString('latin1', 8, 12) === 'mark';
  } catch { return true; }   // não deu para ler: não dá para afirmar que é só um documento
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

/** Abrir este caminho (real, já sem links simbólicos) pode executar alguma coisa? */
export function runsCode(real: string, isDir: boolean, os: string = OS): boolean {
  if (os === 'win32' && /^[\\/]{2}/.test(real)) return true;   // caminho de rede: abrir já entrega a credencial do Windows ao servidor
  if (isDir) {
    if (os === 'darwin') return PACKAGES.test(real) || fs.existsSync(path.join(real, 'Contents', 'Info.plist'));
    return os === 'win32' && /\.\{[0-9a-f-]{36}\}$/i.test(real);   // pasta especial do Windows (CLSID)
  }
  const ext = path.extname(real).slice(1).toLowerCase();
  return !DOCS.has(ext) || (os === 'darwin' && (isFinderAlias(real) || hasOpenWith(real) || (TEXT.has(ext) && hasExecBit(real))));
}
/** Texto com bit de execução: o macOS pode entregá-lo ao Terminal. (Só texto: em discos FAT/exFAT e de rede todo arquivo aparece com o bit, e um PDF não roda.) */
const TEXT = new Set(['txt', 'md', 'log', 'csv', 'tsv']);
function hasExecBit(p: string): boolean { try { return (fs.statSync(p).mode & 0o111) !== 0; } catch { return true; } }

/** Caminho de rede no Windows: só consultá-lo já autentica no servidor. */
const network = (p: string, os: string): boolean => os === 'win32' && /^[\\/]{2}/.test(p);
/** O caminho é de rede, direto ou por um link simbólico no meio dele? Só lê os links (lstat/readlink): nada é consultado no servidor. */
function reachesNetwork(p: string, os: string, depth = 0): boolean {
  if (os !== 'win32') return false;
  if (network(p, os)) return true;
  if (depth > 16) return false;
  const parts: string[] = []; for (let d = p; path.dirname(d) !== d; d = path.dirname(d)) parts.unshift(d);
  for (const d of parts) {
    let to: string;
    try { if (!fs.lstatSync(d).isSymbolicLink()) continue; to = fs.readlinkSync(d); } catch { return false; }   // não existe: quem responde é a conferência seguinte
    return reachesNetwork(network(to, os) ? to : path.resolve(path.dirname(d), to) + p.slice(d.length), os, depth + 1);
  }
  return false;
}

/** Confere o caminho salvo AGORA, neste computador: completo, existente, e o alvo de verdade (links simbólicos seguidos). */
export function resolveTarget(saved: string, os: string = OS): { real: string; runs: boolean } | { erro: string } {
  const p = expandHome(saved);
  if (!p) return { erro: 'escolha o arquivo ou a pasta' };
  if (/[\x00-\x1f]/.test(p) || !path.isAbsolute(p)) return { erro: 'use o caminho completo do arquivo ou da pasta' };
  if (!commandsAllowed() && reachesNetwork(p, os)) return { erro: OPEN_DISABLED };   // antes de qualquer consulta ao caminho
  let real: string, isDir: boolean;
  try { real = fs.realpathSync(p); const s = fs.statSync(real); isDir = s.isDirectory(); if (!isDir && !s.isFile()) return { erro: 'isto não é um arquivo nem uma pasta' }; }
  catch { return { erro: 'o arquivo ou a pasta não existe' }; }
  if (OS === 'win32' && /[. ]$|^.{2,}:/.test(real)) return { erro: 'nome de arquivo não aceito' };   // o Windows ignora ponto/espaço no fim e ":" abre um fluxo escondido: a extensão enganaria
  return { real, runs: runsCode(real, isDir) };
}

/** Este caminho precisa da permissão? (para uma sequência não rodar pela metade) */
export function needsPermission(saved: string): boolean { const t = resolveTarget(saved); return 'real' in t ? t.runs : t.erro === OPEN_DISABLED; }

export async function openSaved(saved: string): Promise<Result> {
  const t = resolveTarget(saved);
  if ('erro' in t) return [false, t.erro];
  if (t.runs && !commandsAllowed()) return [false, OPEN_DISABLED];
  return platform.openPath(t.real);
}
