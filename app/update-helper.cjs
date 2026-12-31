// Ajudante da atualização no macOS e no Linux (no Windows: update-helper.ps1). Roda FORA do app, a partir de uma cópia na pasta temporária:
// espera o app fechar, guarda a versão atual, põe a nova no lugar (se falhar, devolve a antiga) e reabre. Só módulos nativos do Node.
// Nada é apagado aqui: a versão antiga só sai quando a nova abre (cleanupStale).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const plan = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const result = (ok, error) => { try { fs.writeFileSync(plan.result, JSON.stringify({ ok, error: error ?? null, at: Date.now() })); } catch { /* sem onde anotar */ } };

function swap() {
  if (!fs.statSync(plan.next).isDirectory()) throw new Error('a versão nova não está pronta');
  fs.renameSync(plan.target, plan.old);
  try { fs.renameSync(plan.next, plan.target); }
  catch (e) { fs.renameSync(plan.old, plan.target); throw e; }
}
function relaunch() {
  if (!plan.relaunch) return;
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const args = plan.relaunch.args || [];
  const child = process.platform === 'darwin'
    ? spawn('/usr/bin/open', ['-n', ...(args.includes('--hidden') ? ['-g', '-j'] : []), plan.target, ...(args.length ? ['--args', ...args] : [])], { env, detached: true, stdio: 'ignore', cwd: '/' })
    : spawn(path.join(plan.target, 'Stream Deck ESP'), args, { env, detached: true, stdio: 'ignore', cwd: plan.target });
  child.on('error', (e) => result(false, String(e.message)));
  child.unref();
}

async function main() {
  fs.writeFileSync(plan.started, String(process.pid));
  for (let i = 0; alive(plan.pid); i++) {
    if (i > 450) return result(false, 'o app não fechou');   // 90 s: não troca nada com o app aberto
    await sleep(200);
  }
  await sleep(500);
  try { swap(); result(true); } catch (e) { result(false, String(e.message)); }
  relaunch();
}
main();
