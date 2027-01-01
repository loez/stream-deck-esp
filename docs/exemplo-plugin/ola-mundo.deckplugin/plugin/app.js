// Plugin de exemplo com o SDK do projeto (deck-plugin.mjs): sem dependências, o app roda este arquivo com `node plugin/app.js 127.0.0.1 <porta>`.
import zlib from 'node:zlib';
import { Plugin } from './deck-plugin.mjs';

// PNG de cor sólida 144x144 (sem biblioteca de imagem): assinatura + IHDR + IDAT (zlib) + IEND
function pngSolido(r, g, b) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const bloco = (tipo, dados) => { const t = Buffer.from(tipo), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(dados.length); c.writeUInt32BE(crc(Buffer.concat([t, dados]))); return Buffer.concat([l, t, dados, c]); };
  const W = 144, linha = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: W }, () => [r, g, b]).flat())]);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco('IHDR', ihdr), bloco('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: W }, () => linha)))), bloco('IEND', Buffer.alloc(0))]);
}
const CORES = { vermelho: [220, 50, 50], verde: [40, 170, 90], azul: [50, 110, 220] };

let passo = 1, bloqueado = false;   // passo: configuração GLOBAL (vale para todos os botões); bloqueado: evento do computador

function desenhar(b) {   // ícone (PNG em Buffer) + texto que o app desenha por cima (só aparece se o usuário marcar "mostrar texto do plugin")
  const cor = CORES[b.settings.cor] || CORES.azul;
  const titulo = bloqueado ? (EN ? 'Locked' : 'Bloqueado') : b.settings.titulo || (EN ? 'Taps' : 'Toques');
  b.set({ image: pngSolido(...cor), text: `${titulo}\n${b.state.toques || 0}` });
}

const plugin = new Plugin();   // endereço/porta: argumentos do processo; id: plugin.json
const EN = plugin.language === 'en';
const somar = (b, n) => { b.state.toques = Math.max(0, (b.state.toques || 0) + n); desenhar(b); };
const usar = (g) => { passo = Number(g.passo) || 1; };

plugin.action('contador', {
  onAdd: desenhar,                                                               // botão atribuído (ou o serviço acabou de subir)
  onPress: (b) => { somar(b, passo); b.toast(`${EN ? 'Taps' : 'Toques'}: ${b.state.toques}`); },   // tecla (e aperto do knob)
  onRotate: (b, ticks) => somar(b, ticks * passo),                               // knob: ticks > 0 = horário
  onSettings: desenhar,                                                          // a configuração do botão mudou (tela de configuração)
  onActive: (b, ativo) => { if (ativo) desenhar(b); },                           // a página voltou para o aparelho
});
plugin.onGlobalSettings(usar);                                                   // a tela gravou a configuração global
plugin.getGlobal().then(usar);
for (const [evento, valor] of [['lock', true], ['unlock', false]]) plugin.on(evento, () => { bloqueado = valor; plugin.list().forEach(desenhar); });   // pedidos em "events" no plugin.json
