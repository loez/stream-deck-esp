// Tema das telas de configuração dos plugins, aplicado ao servir o HTML (o arquivo do plugin não muda).
// - nossos plugins levam a cópia do tema (<html data-deck-kit>): saem como estão;
// - formato antigo (classes uspi-*/sdpi-* do Ulanzi): tema por cima do CSS deles;
// - outros: tema como base, no começo, para o CSS do próprio plugin continuar valendo.
const THEME = '<link rel="stylesheet" href="/pi-theme.css">', LEGACY = '<link rel="stylesheet" href="/pi-legacy.css">';
/** O mesmo sobre os bytes do arquivo: a tela pode não ser UTF-8 (lida como latin1, byte a byte, nada muda além do <link>). UTF-16 sai como está. */
export function themedFile(file: Buffer): Buffer {
  const utf16 = (file[0] === 0xff && file[1] === 0xfe) || (file[0] === 0xfe && file[1] === 0xff);
  return utf16 ? file : Buffer.from(themedPage(file.toString('latin1')), 'latin1');
}
export function themedPage(html: string): string {
  if (/<html[^>]*\sdata-deck-kit/i.test(html)) return html;
  if (/(uspi|sdpi)-/.test(html)) {
    const at = html.search(/<\/head>/i);
    return at < 0 ? html + THEME + LEGACY : html.slice(0, at) + THEME + LEGACY + html.slice(at);
  }
  const head = /<head(?:\s[^>]*)?>/i.exec(html) ?? /<meta[^>]*charset[^>]*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + THEME + html.slice(head.index + head[0].length);
  const start = /^(?:\uFEFF|\xEF\xBB\xBF)?(?:\s*<!doctype[^>]*>)?/i.exec(html)![0];   // o BOM e o doctype continuam em primeiro
  return start + THEME + html.slice(start.length);
}
