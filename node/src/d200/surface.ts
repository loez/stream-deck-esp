// Imagem de uma tecla do Ulanzi D200/D200H (196x196; janela larga 458x196). Como no N4, o aparelho não desenha nada sozinho: a faixa do nome, o ponto de estado
// e o aviso curto são compostos aqui, sobre o desenho comum dos botões (render.ts). Sem fundo de página nesta versão (o de cada botão vale). Aqui o GIF sai no 1º quadro; a animação é do runtime (anim.ts).
import { createCanvas } from '@napi-rs/canvas';
import type { Canvas } from '@napi-rs/canvas';
import { renderButton } from '../render.ts';
import { drawLabel, drawToast as drawCommon, BG } from '../n4/surface.ts';
import type { Toast } from '../n4/surface.ts';
import type { Store } from '../config.ts';

export type { Toast };
const TOAST_SCALE = 1.75;   // o aviso foi desenhado para telas de 112 px
/** Aviso curto sobre uma tecla do D200. */
export function drawToast(cv: Canvas, toast: Toast): void {
  const top = createCanvas(Math.round(cv.width / TOAST_SCALE), Math.round(cv.height / TOAST_SCALE));
  drawCommon(top, toast); cv.getContext('2d').drawImage(top, 0, 0, cv.width, cv.height);
}

export async function renderSurface(store: Store, pid: number, slot: number, toast?: Toast): Promise<Canvas> {
  const { w: W, h: H } = store.boxOf(pid, slot), cv = createCanvas(W, H), o = cv.getContext('2d');
  o.fillStyle = BG; o.fillRect(0, 0, W, H);
  const img = await renderButton(store, pid, slot, true, true);
  if (img.width !== W || img.height !== H) {   // desenho menor que a tela: centraliza, continuando a cor do canto
    const p = img.getContext('2d').getImageData(0, 0, 1, 1).data; o.fillStyle = `rgb(${p[0]},${p[1]},${p[2]})`; o.fillRect(0, 0, W, H);
  }
  o.drawImage(img, (W - img.width) / 2, (H - img.height) / 2);
  drawLabel(o, store, pid, slot, 1, !!store.view(pid, slot)?.bg);
  if (toast) drawToast(cv, toast);
  return cv;
}
/** PNG para a página de configuração (GET /api/preview?dev=d200). */
export async function renderSurfacePreview(store: Store, pid: number, slot: number): Promise<Buffer> {
  return (await renderSurface(store, pid, slot)).toBuffer('image/png');
}
