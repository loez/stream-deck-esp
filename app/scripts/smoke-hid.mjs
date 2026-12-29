// Confere que o app empacotado consegue carregar o módulo nativo do node-hid (MiraBox N4) no Node do próprio Electron.
// Só carrega o binário: não lista nem abre nenhum aparelho USB. Rodar depois de `npm run dist`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const dir = fs.readdirSync(DIST).find((d) => d.startsWith(`Stream Deck ESP-${process.platform}-${process.arch}`));
if (!dir) throw new Error('rode "npm run dist" antes');
const root = path.join(DIST, dir);
const mac = path.join(root, 'Stream Deck ESP.app', 'Contents');
const exe = process.platform === 'darwin' ? path.join(mac, 'MacOS', 'Stream Deck ESP') : path.join(root, process.platform === 'win32' ? 'Stream Deck ESP.exe' : 'Stream Deck ESP');
const res = process.platform === 'darwin' ? path.join(mac, 'Resources') : path.join(root, 'resources');
const code = `
  const fs = require('node:fs'), path = require('node:path');
  require.resolve('node-hid'); require('node-hid');
  const base = path.join(path.dirname(require.resolve('node-hid/package.json')), 'prebuilds');
  const dirs = fs.readdirSync(base).filter((d) => d.endsWith(process.platform + '-' + process.arch));
  if (!dirs.length) throw new Error('sem binário do node-hid para ' + process.platform + '-' + process.arch);
  for (const d of dirs.filter((d) => !d.includes('libusb'))) for (const f of fs.readdirSync(path.join(base, d))) if (f.endsWith('.node')) { require(path.join(base, d, f)); console.log('node-hid carregado:', d + '/' + f); }
`;
execFileSync(exe, ['-e', code], { cwd: path.join(res, 'app'), stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
