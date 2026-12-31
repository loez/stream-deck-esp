// Monta um kit para testar a atualização sem publicar release:  npm run update-kit   (ou, para outro sistema, DIST_PLATFORM=win32 DIST_ARCH=x64 depois de um `npm ci --os=win32 --cpu=x64`)
// Gera dist/teste-atualizacao-<sistema>/ com: instalado/ (o app atual, apontando para 127.0.0.1), nova/ (o mesmo app com versão maior), o servidor falso e o iniciar-teste.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), require = createRequire(import.meta.url);
const { assetName } = require('../update.cjs');
const PLAT = process.env.DIST_PLATFORM || process.platform, ARCH = process.env.DIST_ARCH || process.arch, PORT = 8955, APP_PORT = 8990;
const KIT = path.join(APP, 'dist', `teste-atualizacao-${PLAT}-${ARCH}`), BUILD = path.join(KIT, 'build');
const { version } = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'));
const [ma, mi, pa] = version.split('.').map(Number), next = `${ma}.${mi}.${pa + 100}`;

fs.rmSync(KIT, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
execFileSync(process.execPath, [path.join(APP, 'scripts', 'dist.mjs')], { cwd: APP, stdio: 'inherit', env: { ...process.env, DIST_OUT: BUILD, UPDATE_TEST_ORIGIN: `http://127.0.0.1:${PORT}` } });
const folder = fs.readdirSync(BUILD).find((d) => d.startsWith('Stream Deck ESP-'));
const inner = PLAT === 'darwin' ? 'Stream Deck ESP.app' : folder;
const from = PLAT === 'darwin' ? path.join(BUILD, folder, inner) : path.join(BUILD, folder);
const copy = (to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); if (process.platform === 'darwin') execFileSync('/usr/bin/ditto', [from, to]); else fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true }); };
copy(path.join(KIT, 'instalado', inner));
const fresh = path.join(KIT, 'nova', inner); copy(fresh);
const res = PLAT === 'darwin' ? path.join(fresh, 'Contents', 'Resources', 'app') : path.join(fresh, 'resources', 'app');
const pkgFile = path.join(res, 'package.json');
fs.writeFileSync(pkgFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(pkgFile, 'utf8')), version: next }, null, 2));
if (PLAT === 'darwin') execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', process.env.SIGN_IDENTITY || '-', fresh], { stdio: 'inherit' });   // mudou um arquivo: assina de novo
fs.rmSync(BUILD, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
fs.copyFileSync(path.join(APP, 'scripts', 'fake-release.mjs'), path.join(KIT, 'servidor-falso.mjs'));
fs.writeFileSync(path.join(KIT, 'kit.json'), JSON.stringify({ platform: PLAT, version: next, folder: inner, name: assetName(next, PLAT, ARCH) }));

// o app de teste usa dados, porta e logs próprios e não abre USB nem plugins: não encosta no app instalado
if (PLAT === 'win32') {
  fs.writeFileSync(path.join(KIT, 'iniciar-teste.cmd'), ['@echo off', 'set "AQUI=%~dp0"', `set DECK_PORT=${APP_PORT}`, 'set DECK_NOMDNS=1', 'set DECK_NOHID=1', 'set DECK_NOUSB=1', 'set DECK_NOPLUGINS=1', 'set "DECK_LOGS=%AQUI%logs"',
    'start "" "%AQUI%instalado\\Stream Deck ESP-win32-' + ARCH + '\\Stream Deck ESP.exe" "--user-data-dir=%AQUI%perfil"', ''].join('\r\n'));
} else {
  const exe = PLAT === 'darwin' ? 'instalado/Stream Deck ESP.app/Contents/MacOS/Stream Deck ESP' : `instalado/${inner}/Stream Deck ESP`;
  fs.writeFileSync(path.join(KIT, 'iniciar-teste.sh'), `#!/usr/bin/env bash\ncd "$(dirname "$0")"\nexport DECK_PORT=${APP_PORT} DECK_NOMDNS=1 DECK_NOHID=1 DECK_NOUSB=1 DECK_NOPLUGINS=1 DECK_LOGS="$PWD/logs"\n"$PWD/${exe}" "--user-data-dir=$PWD/perfil" &\n`, { mode: 0o755 });
}
console.log(`\nkit: ${KIT}\n  versão instalada ${version} -> nova ${next}\n  1) node servidor-falso.mjs   2) iniciar-teste   (porta do app de teste: ${APP_PORT})`);
