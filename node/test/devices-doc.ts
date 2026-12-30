// As tabelas de resolução de docs/APARELHOS.md e docs/en/DEVICES.md saem do próprio código do servidor; este teste falha se ficarem desatualizadas.
// Atualizar: node test/devices-doc.ts --write
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-docs-'));
Object.assign(process.env, { DECK_DATA: TMP, DECK_DRYRUN: '1', DECK_NOMDNS: '1' });
delete process.env.DECK_DEFAULT_NAMES; delete process.env.DECK_GRID_H;
const { geometry, limitsFor, tileBox, DEFAULT_SETTINGS, N4_SETTINGS, D200_SETTINGS, GAP, TOP_STATUS } = await import('../src/settings.ts');
const { N4, D200 } = await import('../src/layout.ts');
const { N4_ART, N4_STRIP_Y, n4Rect } = await import('../src/background.ts');
const { textWidth } = await import('../src/fit.ts');
type Geom = ReturnType<typeof geometry>;

const BOARDS = [
  { name: 'ES3C28P (ESP32-S3), 320x240', screen: { w: 320, h: 240, ppi: 143 } },
  { name: 'JC1060P470C (ESP32-P4), 1024x600', screen: { w: 1024, h: 600, ppi: 170 } },
];
const range = ([a, b]: readonly number[]) => Array.from({ length: b! - a! + 1 }, (_, i) => a! + i);
const table = (head: string[], rows: (string | number)[][]) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const fits = (ch: string, g: { textW: number }, px: number) => { let n = 0; while (textWidth(ch.repeat(n + 1), px) <= g.textW) n++; return n; };

function block(en: boolean): string {
  const t = (pt: string, us: string) => (en ? us : pt), dec = (v: number) => (en ? v.toFixed(2) : v.toFixed(2).replace('.', ','));
  const strip = (g: Geom) => `${g.bar} · ${g.w}x${g.h - g.bar}`;
  const out: string[] = [];

  for (const b of BOARDS) {
    const lim = limitsFor(b.screen), base = { ...DEFAULT_SETTINGS, screen: b.screen };
    const cols = range(lim.cols), rows = range(lim.rows), [fmin, fmax] = lim.font;
    out.push(`### ${b.name}`, '', t(`Grades: ${cols[0]} a ${cols.at(-1)} colunas x ${rows[0]} a ${rows.at(-1)} linhas; fonte do título de ${fmin} a ${fmax} px. "Faixa · livre" = altura da faixa do título e área que sobra para o desenho.`,
      `Grids: ${cols[0]} to ${cols.at(-1)} columns x ${rows[0]} to ${rows.at(-1)} rows; title font from ${fmin} to ${fmax} px. "Strip · free" = title strip height and the area left for the drawing.`), '');
    out.push(table([t('Grade', 'Grid'), t('Botão', 'Button'), t('L/A', 'W/H'), t(`Faixa · livre (fonte 12)`, 'Strip · free (font 12)'), t(`Fonte ${fmin}`, `Font ${fmin}`), t(`Fonte ${fmax}`, `Font ${fmax}`), t('Altura sem barra de status', 'Height without status bar')],
      cols.flatMap((c) => rows.map((r) => {
        const s = { ...base, cols: c, rows: r }, g = geometry(s);
        return [`${c}x${r}`, `${g.w}x${g.h}`, dec(g.w / g.h), strip(g), strip(geometry({ ...s, font: fmin })), strip(geometry({ ...s, font: fmax })), geometry({ ...s, status: false }).h];
      }))), '');
    const wide = Math.max(...cols), tall = Math.max(...rows);
    out.push(t('**Botões juntados.** A largura depende só das colunas da grade e de quantas são juntadas; a altura, só das linhas. Um botão `c` x `r` mede a largura de `c` pela altura de `r`.',
      '**Merged buttons.** Width depends only on the grid columns and how many are merged; height only on the rows. A `c` x `r` button has the width for `c` and the height for `r`.'), '');
    out.push(table([t('Largura: colunas da grade', 'Width: grid columns'), ...range([1, wide]).map((c) => `${c}`)],
      cols.map((n) => { const g = geometry({ ...base, cols: n }); return [n, ...range([1, wide]).map((c) => (c <= n ? tileBox(g, c, 1).w : ''))]; })), '');
    out.push(table([t('Altura: linhas da grade', 'Height: grid rows'), ...range([1, tall]).map((r) => `${r}`)],
      rows.map((n) => { const g = geometry({ ...base, rows: n }); return [n, ...range([1, tall]).map((r) => (r <= n ? tileBox(g, 1, r).h : ''))]; })), '');
  }

  const n4 = geometry(N4_SETTINGS), d2 = geometry(D200_SETTINGS), zone = { ...n4, w: N4.zones.w, h: N4.zones.h, textW: N4.zones.w - 7 }, wide = { ...d2, w: D200.wide.w, h: D200.wide.h, textW: D200.wide.w - 7 };
  const k0 = n4Rect({ kind: 'key', i: 0 }, 'full')!, k1 = n4Rect({ kind: 'key', i: 1 }, 'full')!, k5 = n4Rect({ kind: 'key', i: 5 }, 'full')!, z0 = n4Rect({ kind: 'zone', i: 0 }, 'full')!, z1 = n4Rect({ kind: 'zone', i: 1 }, 'full')!;
  out.push('### MiraBox N4 Pro', '', table([t('Área', 'Area'), t('Quantidade', 'Count'), t('Resolução', 'Resolution'), t('L/A', 'W/H')], [
    [t('Tecla', 'Key'), `${N4.keys.cols * N4.keys.rows} (${N4.keys.cols}x${N4.keys.rows})`, `${n4.w}x${n4.h}`, dec(n4.w / n4.h)],
    [t('Trecho (botão) da faixa de toque', 'Touch strip section (button)'), N4.zones.n, `${zone.w}x${zone.h}`, dec(zone.w / zone.h)],
    [t('Faixa inteira (fundo "Só a faixa")', 'Whole strip ("Strip only" background)'), 1, `${N4_ART.strip.w}x${N4_ART.strip.h}`, dec(N4_ART.strip.w / N4_ART.strip.h)],
    [t('Tela inteira (fundo "Teclas e faixa")', 'Whole screen ("Keys and strip" background)'), 1, `${N4_ART.full.w}x${N4_ART.full.h}`, dec(N4_ART.full.w / N4_ART.full.h)],
    [t('Knob', 'Knob'), N4.dials, t('sem tela', 'no screen'), ''],
  ]), '', t(`No fundo, as teclas ficam em x = ${k0.x} + ${k1.x - k0.x}·coluna, y = ${k0.y} + ${k5.y - k0.y}·linha; a faixa visível começa em y = ${N4_STRIP_Y}, com os trechos em x = ${z0.x} + ${z1.x - z0.x}·i, y = ${z0.y}. O estado do knob é desenhado no trecho acima dele (quando o trecho está vazio).`,
    `On the background, keys are at x = ${k0.x} + ${k1.x - k0.x}·column, y = ${k0.y} + ${k5.y - k0.y}·row; the visible strip starts at y = ${N4_STRIP_Y}, with sections at x = ${z0.x} + ${z1.x - z0.x}·i, y = ${z0.y}. A knob's state is drawn in the section above it (when that section is empty).`), '');
  out.push('### Ulanzi D200 / D200H', '', table([t('Área', 'Area'), t('Quantidade', 'Count'), t('Resolução', 'Resolution'), t('L/A', 'W/H')], [
    [t('Tecla', 'Key'), D200.keys.cols * D200.keys.rows - 2, `${d2.w}x${d2.h}`, dec(d2.w / d2.h)],
    [t('Botão duplo (janela larga)', 'Double button (wide window)'), 1, `${wide.w}x${wide.h}`, dec(wide.w / wide.h)],
  ]), '');

  out.push(t('### Título no N4 e no D200', '### Title on the N4 and D200'), '', table([t('Aparelho', 'Device'), t('Fonte', 'Font'), t('Faixa', 'Strip'), t('Livre na tecla', 'Free on key'), t('Livre no trecho / janela larga', 'Free on section / wide window'), t('Linhas', 'Lines')],
    [['N4', N4_SETTINGS, limitsFor(N4_SETTINGS.screen, 'n4pro').font, zone], ['D200', D200_SETTINGS, limitsFor(D200_SETTINGS.screen, 'd200').font, wide]].flatMap(([name, s, [min, max], big]: any) =>
      [...new Set([min, s.font, max])].map((font: any) => { const g = geometry({ ...s, font }); return [name, font, g.bar, `${g.w}x${g.h - g.bar}`, `${big.w}x${big.h - g.bar}`, g.lines]; }))), '');

  out.push(t('### Quanto texto cabe por linha (fonte preferida)', '### How much text fits on a line (preferred font)'), '');
  const esp = (i: number, cols: number, rows: number) => geometry({ ...DEFAULT_SETTINGS, screen: BOARDS[i]!.screen, cols, rows });
  out.push(table([t('Área', 'Area'), t('Fonte', 'Font'), t('Largura útil', 'Usable width'), t('Letras "a" / "M"', '"a" / "M" characters'), t('Linhas', 'Lines')],
    ([['S3 4x2', esp(0, 4, 2)], ['S3 4x4', esp(0, 4, 4)], ['P4 4x2', esp(1, 4, 2)], ['P4 8x6', esp(1, 8, 6)], [t('N4 tecla', 'N4 key'), n4], [t('N4 trecho', 'N4 section'), zone], [t('D200 tecla', 'D200 key'), d2], [t('D200 botão duplo', 'D200 double button'), wide]] as [string, Geom][])
      .map(([name, g]) => [name, g.sizes[0]!, `${g.textW} px`, `${fits('a', g, g.sizes[0]!)} / ${fits('M', g, g.sizes[0]!)}`, g.lines])), '');
  out.push(t(`Vão entre botões nas ESP: ${GAP} px. Barra de status: ${TOP_STATUS} px no topo.`, `Gap between buttons on the ESP: ${GAP} px. Status bar: ${TOP_STATUS} px on top.`));
  return out.join('\n');
}

const START = '<!-- medidas:inicio (gerado por node/test/devices-doc.ts) -->', END = '<!-- medidas:fim -->';
const docs = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs');
let fails = 0;
for (const [file, en] of [[path.join(docs, 'APARELHOS.md'), false], [path.join(docs, 'en', 'DEVICES.md'), true]] as const) {
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), a = text.indexOf(START), z = text.indexOf(END), want = `${START}\n\n${block(en)}\n\n`;
  if (a < 0 || z < a) { console.log(`  ✗ ${path.basename(file)}: marcadores ausentes`); fails++; continue; }
  if (process.argv.includes('--write')) { fs.writeFileSync(file, text.slice(0, a) + want + text.slice(z)); console.log(`  ✓ ${path.basename(file)} atualizado`); }
  else if (text.slice(a, z) === want) console.log(`  ✓ ${path.basename(file)}: tabelas de resolução iguais ao código`);
  else { console.log(`  ✗ ${path.basename(file)}: tabelas desatualizadas; rode: node test/devices-doc.ts --write`); fails++; }
}
fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
console.log(`\n2 verificações, ${fails} falha(s)`);
process.exit(fails ? 1 : 0);
