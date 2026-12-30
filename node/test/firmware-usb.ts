// Firmware no computador: compila include/usbrx.h (recepção pela serial) com o compilador C++ do sistema e roda os casos de test/firmware/usbrx_test.cpp.
// Sem compilador (comum no Windows), o teste é pulado com aviso.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), src = path.join(here, 'firmware', 'usbrx_test.cpp');
const cxx = ['c++', 'g++', 'clang++'].find((c) => spawnSync(c, ['--version'], { stdio: 'ignore' }).status === 0);
if (!cxx) { console.log('firmware-usb: PULADO (sem compilador C++ neste computador)'); process.exit(0); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-fw-')), bin = path.join(dir, process.platform === 'win32' ? 'usbrx.exe' : 'usbrx');
let status = 1;
try {
  const build = spawnSync(cxx, ['-std=c++17', '-Wall', '-o', bin, src], { stdio: 'inherit' });
  if (build.status === 0) status = spawnSync(bin, { stdio: 'inherit' }).status ?? 1;
} finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
console.log(status ? 'firmware-usb: FALHOU' : 'firmware-usb: ok');
process.exit(status);
