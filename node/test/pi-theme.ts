// Telas de configuração dos plugins: cópias do tema iguais à fonte e tema aplicado pelo app às telas que não têm a cópia. Só arquivos, sem servidor.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../src/env.ts';
import { themedPage } from '../src/pitheme.ts';

const fails: string[] = []; let checks = 0;
const check = (ok: boolean, what: string) => { checks++; if (ok) console.log(`  ✓ ${what}`); else { fails.push(what); console.log(`  ✗ ${what}`); } };
const read = (...p: string[]) => fs.readFileSync(path.join(...p), 'utf8').replace(/\r\n/g, '\n');
const PLUGINS = path.join(ROOT, '..', 'plugins-proprios'), WEB = path.join(ROOT, 'web');

console.log('== cópias do tema');
for (const name of fs.readdirSync(PLUGINS).filter((d) => fs.existsSync(path.join(PLUGINS, d, 'pi', 'index.html')))) {
  const pi = path.join(PLUGINS, name, 'pi');
  check(read(pi, 'theme.css') === read(WEB, 'pi-theme.css') && read(pi, 'kit.js') === read(WEB, 'pi-kit.js'), `${name}: theme.css e kit.js iguais aos de node/web`);
  const html = read(pi, 'index.html');
  check(themedPage(html) === html && html.includes('href="theme.css"'), `${name}: usa o tema próprio (funciona em app antigo)`);
}
console.log('== telas sem cópia do tema');
const old = themedPage('<!doctype html><html><head><link href="../libs/css/uspi.css"></head><body class="uspi-wrapper"></body></html>');
check(old.indexOf('/pi-legacy.css') > old.indexOf('uspi.css') && old.indexOf('/pi-legacy.css') < old.indexOf('</head>'), 'formato antigo: tema depois do CSS do plugin');
const own = themedPage('<!doctype html><html><head><meta charset="utf-8"><style>body{}</style></head><body></body></html>');
check(own.indexOf('/pi-theme.css') < own.indexOf('<style>') && !own.includes('pi-legacy'), 'outros: tema como base, antes do CSS do plugin');
check(themedPage('<!DOCTYPE html><div></div>').startsWith('<!DOCTYPE html><link'), 'sem <head>: o doctype continua em primeiro');
console.log(`\n${checks - fails.length}/${checks} verificações passaram`); process.exit(fails.length ? 1 : 0);
