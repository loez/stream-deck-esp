#!/usr/bin/env node
// Próxima versão a partir dos commits (Conventional Commits) desde a última tag vX.Y.Z. Usado pelo workflow `release`.
// Só conta o commit que altera algo que vai nos pacotes da Release (app ou firmware): plugins, docs, testes e ferramentas não geram versão.
//   node tools/versao.mjs [notas.md]   imprime a versão nova (nada, se não há o que publicar) e grava as notas no arquivo
import { execFileSync } from 'node:child_process';
import { realpathSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const CABECALHO = /^(\w+)(\([^)]*\))?(!)?:\s*(.+)$/;
const SEM_VOLTA = /^BREAKING[ -]CHANGE:/m;
// app: app/ e o que o build-server.mjs leva de node/ · firmware: src/, include/ e platformio.ini
const PRODUTO = /^(app\/|node\/(src|web|assets)\/|node\/tsconfig[^/]*\.json$|src\/|include\/|platformio\.ini$)/;
const noPacote = (arquivo) => PRODUTO.test(arquivo) && !arquivo.endsWith('.md');

export function proximaVersao(atual, commits) {
  let nivel = 0;   // 1 patch, 2 minor, 3 major
  const novidades = [], correcoes = [], quebras = [];
  for (const { assunto, corpo = '', arquivos } of commits) {
    if (arquivos && !arquivos.some(noPacote)) continue;
    const [, tipo, , excl, texto] = CABECALHO.exec(assunto) ?? [];
    const quebra = Boolean(excl) || SEM_VOLTA.test(corpo);
    if (quebra) { nivel = 3; quebras.push(texto ?? assunto); }
    else if (tipo === 'feat') { nivel = Math.max(nivel, 2); novidades.push(texto); }
    else if (tipo === 'fix' || tipo === 'perf') { nivel = Math.max(nivel, 1); correcoes.push(texto); }
  }
  if (!nivel) return { versao: '', notas: '' };
  const [a, b, c] = atual.replace(/^v/, '').split('.').map(Number);
  const versao = nivel === 3 ? `${a + 1}.0.0` : nivel === 2 ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
  const notas = [['Mudanças incompatíveis', quebras], ['Novidades', novidades], ['Correções', correcoes]]
    .filter(([, l]) => l.length).map(([t, l]) => `## ${t}\n${l.map((x) => `- ${x}`).join('\n')}\n`).join('\n');
  return { versao, notas };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
  const atual = git('tag', '--merged', 'HEAD', '--list', 'v*', '--sort=-v:refname').split('\n').find((t) => /^v\d+\.\d+\.\d+$/.test(t));
  if (!atual) throw new Error('nenhuma tag vX.Y.Z alcançável: o checkout precisa do histórico completo (fetch-depth: 0)');
  const commits = git('-c', 'core.quotepath=off', 'log', '--no-merges', '--no-renames', '--name-only', '--format=%x01%s%x00%b%x00', `${atual}..HEAD`).split('\x01')
    .filter((r) => r.trim()).map((r) => { const [assunto, corpo, lista = ''] = r.split('\x00'); return { assunto, corpo, arquivos: lista.split('\n').filter(Boolean) }; });
  const { versao, notas } = proximaVersao(atual, commits);
  if (process.argv[2]) writeFileSync(process.argv[2], notas);
  console.log(versao);
}
