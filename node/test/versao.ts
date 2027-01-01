// Cálculo da próxima versão (tools/versao.mjs).
import assert from 'node:assert/strict';
import { proximaVersao } from '../../tools/versao.mjs';

const v = (...s: string[]) => proximaVersao('v1.13.1', s.map((assunto) => ({ assunto }))).versao;
assert.equal(v('docs: a', 'ci: b', 'chore: c', 'release: versão 1.13.1', 'sem prefixo'), '');
assert.equal(v(), '');
assert.equal(v('fix(n4): a', 'docs: b'), '1.13.2');
assert.equal(v('perf: a'), '1.13.2');
assert.equal(v('fix: a', 'feat: b', 'fix: c'), '1.14.0');
assert.equal(v('feat!: a', 'fix: b'), '2.0.0');
assert.equal(v('refactor(api)!: a'), '2.0.0');
assert.equal(proximaVersao('v1.13.1', [{ assunto: 'fix: a', corpo: 'BREAKING CHANGE: muda o contrato' }]).versao, '2.0.0');
assert.equal(proximaVersao('v1.9.9', [{ assunto: 'feat: nova tela' }]).notas, '## Novidades\n- nova tela\n');
// só publica o que muda os pacotes
const toca = (assunto: string, ...arquivos: string[]) => proximaVersao('v1.13.1', [{ assunto, arquivos }]).versao;
assert.equal(toca('feat: plugin', 'plugins-proprios/x.deckplugin/plugin/app.mjs', 'docs/PLUGINS.md', 'node/test/x.ts', 'node/package.json'), '');
assert.equal(toca('feat!: a', 'tools/versao.mjs', 'app/README.md'), '');
for (const f of ['app/main.cjs', 'node/src/server.ts', 'node/web/index.html', 'node/assets/icon.js', 'src/main.cpp', 'include/x.h', 'platformio.ini'])
  assert.equal(toca('fix: a', 'docs/x.md', f), '1.13.2', f);
assert.equal(proximaVersao('v1.13.1', [{ assunto: 'feat: plugin', arquivos: ['plugins-proprios/x'] }, { assunto: 'fix: app', arquivos: ['app/main.cjs'] }]).notas, '## Correções\n- app\n');
console.log('versao: ok');
