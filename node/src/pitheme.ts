// Tema das telas de configuração dos plugins, aplicado ao servir o HTML (o arquivo do plugin não muda).
// - nossos plugins levam a cópia do tema (<html data-deck-kit>): saem como estão;
// - formato antigo (classes uspi-*/sdpi-* do Ulanzi): tema por cima do CSS deles;
// - outros: tema como base, no começo, para o CSS do próprio plugin continuar valendo.
const THEME = '<link rel="stylesheet" href="/pi-theme.css">', LEGACY = '<link rel="stylesheet" href="/pi-legacy.css">';
export function themedPage(html: string): string {
  if (/<html[^>]*\sdata-deck-kit/i.test(html)) return html;
  if (/(uspi|sdpi)-/.test(html)) {
    const at = html.search(/<\/head>/i);
    return at < 0 ? html + THEME + LEGACY : html.slice(0, at) + THEME + LEGACY + html.slice(at);
  }
  const head = /<head[^>]*>/i.exec(html) ?? /<meta[^>]*charset[^>]*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + THEME + html.slice(head.index + head[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? '';
  return doctype + THEME + html.slice(doctype.length);
}
