// Confere que o app empacotado em dist/ passa nas regras da atualização: um arquivo novo na raiz (ex.: ao subir o Electron) faria o app só avisar, sem atualizar.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const DIST = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'dist');
const { installTarget } = createRequire(import.meta.url)('../update.cjs');
const dir = fs.readdirSync(DIST).find((d) => d.startsWith(`Stream Deck ESP-${process.platform}-${process.arch}`));
if (!dir) throw new Error('rode "npm run dist" antes');
const exe = process.platform === 'darwin' ? path.join(DIST, dir, 'Stream Deck ESP.app', 'Contents', 'MacOS', 'Stream Deck ESP') : path.join(DIST, dir, process.platform === 'win32' ? 'Stream Deck ESP.exe' : 'Stream Deck ESP');
const at = installTarget({ execPath: exe, platform: process.platform, packaged: true });
if (!at.target) { console.error('atualização: o pacote não é reconhecido:', at.reason, fs.readdirSync(path.join(DIST, dir))); process.exit(1); }
console.log('atualização: pacote reconhecido em', at.target);
