// Comandos de mídia no Linux com um playerctl falso: vão para o player que toca e, se ele recusar, não caem no 1º da lista.
// Precisa de shell POSIX, por isso não roda no Windows. Uso: node test/mpris.ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

delete process.env.DECK_DRYRUN;
if (process.platform === 'win32') { console.log('mpris: pulado no Windows'); process.exit(0); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-mpris-')), log = path.join(dir, 'chamadas');
fs.writeFileSync(path.join(dir, 'playerctl'), `#!/bin/sh
echo "$*" >> "${log}"
[ "$1" = "-a" ] && { printf 'Paused\\037firefox.instance_1\\nPlaying\\037spotify\\n'; exit 0; }
[ -f "${dir}/recusa" ] && { echo "sem próxima faixa" >&2; exit 1; }
exit 0
`, { mode: 0o755 });
process.env.PATH = `${dir}${path.delimiter}${process.env.PATH}`;
const { default: linux } = await import('../src/platform/linux.ts');

let fails = 0;
const check = (ok: boolean, name: string, extra = '') => { console.log(`  ${ok ? '✓' : '✗'} ${name} ${ok ? '' : extra}`); if (!ok) fails++; };
const calls = () => { const c = fs.readFileSync(log, 'utf8').trim().split('\n').filter((l) => !l.startsWith('-a')); fs.rmSync(log); return c; };

let r = await linux.media('next'), c = calls();
check(r[0] && c.join('|') === '-p spotify next', 'próxima vai para o player que está tocando', c.join('|'));
fs.writeFileSync(path.join(dir, 'recusa'), '');
r = await linux.media('next'); c = calls();
check(!r[0] && c.join('|') === '-p spotify next', 'player recusou: devolve o erro, sem comando para outro player', JSON.stringify([r, c]));

fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
console.log(fails ? `${fails} falha(s)` : '2/2 verificações passaram');
process.exit(fails ? 1 : 0);
