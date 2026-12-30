// ---------- fundo (imagem, GIF ou vídeo) atrás dos botões: bloco em Configurações, para a placa e para o N4 ----------
// Carregado depois do n4.js: acrescenta o bloco ao fim da aba do aparelho. O vídeo é convertido em quadros aqui mesmo (o servidor não precisa de ffmpeg).
let bgScope = 'page', bgArea = 'full', bgBusy = false;
const BG_FPS = 12, BG_SECONDS = 20;
const VIDEO_FILE_MAX = 100_000_000, GIF_FILE_MAX = 10_000_000;   // arquivo escolhido (o vídeo vira quadros aqui; o servidor recebe até 25 MB)

const BG_MAX = 24_500_000;   // o servidor aceita até 25 MB
const bgBlob = (cv, q) => new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('quadro'))), 'image/jpeg', q));
const bgFail = (msg) => Object.assign(new Error(msg), { shown: true });
/** JPEG do quadro dentro da cota: baixa a qualidade até caber. */
async function bgFit(cv, budget) {
  let blob;
  for (const q of [0.82, 0.7, 0.55, 0.4, 0.25, 0.12]) { blob = await bgBlob(cv, q); if (blob.size <= budget) break; }
  return blob;
}
/** Pacote 'DKBG': largura, altura, quantos, atraso, depois tamanho+JPEG de cada quadro. */
async function bgPack(w, h, n, delay, draw, progress) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const o = cv.getContext('2d'), head = new DataView(new ArrayBuffer(12));
  [68, 75, 66, 71].forEach((c, k) => head.setUint8(k, c));
  head.setUint16(4, w); head.setUint16(6, h); head.setUint16(8, n); head.setUint16(10, delay);
  const parts = [head.buffer];
  let total = 12;
  for (let k = 0; k < n; k++) {
    await draw(k, o);
    const blob = await bgFit(cv, BG_MAX / n - 4), len = new DataView(new ArrayBuffer(4)); len.setUint32(0, blob.size);
    total += 4 + blob.size; parts.push(len.buffer, blob); progress(k + 1, n);
  }
  if (total > 25_000_000) throw bgFail(t('O vídeo ficou grande demais mesmo com qualidade baixa. Use um trecho mais curto.'));
  return new Blob(parts);
}
const bgDraw = (o, img, r, w, h) => { o.fillStyle = '#000'; o.fillRect(0, 0, w, h); o.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, w, h); };
/** Alguns navegadores (WebKit) ainda entregam preto logo depois de posicionar o 1º quadro. */
async function bgFirstFrame(o, draw, w, h) {
  for (let tries = 0; tries < 12; tries++) {
    draw();
    const d = o.getImageData(0, 0, w, h).data;
    for (let i = 0; i < d.length; i += 401 * 4) if (d[i] > 8 || d[i + 1] > 8 || d[i + 2] > 8) return;
    await new Promise((ok) => setTimeout(ok, 120));
  }
}
function bgSeek(v, at) {
  return new Promise((ok, no) => { const to = setTimeout(() => no(new Error('tempo')), 8000); v.onseeked = () => { clearTimeout(to); ok(); }; v.currentTime = at; });
}
/** Vídeo -> quadros do trecho [start, end], recortado em `rect`. */
async function bgFromVideo(v, w, h, rect, start, end, progress) {
  const n = Math.max(1, Math.min(BG_FPS * BG_SECONDS, Math.floor((end - start) * BG_FPS)));
  return bgPack(w, h, n, Math.round(1000 / BG_FPS), async (k, o) => {
    await bgSeek(v, start + k / BG_FPS + 0.001);
    const draw = () => bgDraw(o, v, rect, w, h);
    if (k === 0) await bgFirstFrame(o, draw, w, h); else draw();
  }, progress);
}
/** GIF, WebP animado e APNG: quadro a quadro (ImageDecoder). */
async function bgFromAnimation(data, type, w, h, rect, progress) {
  const bad = () => bgFail(t('Imagem animada em WebP ou APNG não é aceita aqui. Use GIF ou MP4.'));
  const dec = new ImageDecoder({ data, type });
  try {
    await dec.tracks.ready; await dec.completed;
    const count = dec.tracks.selectedTrack.frameCount, ends = [];
    let total = 0;
    for (let i = 0; i < count && total < BG_SECONDS * 1000; i++) { const { image } = await dec.decode({ frameIndex: i }); total += (image.duration || 100_000) / 1000; image.close(); ends.push(total); }
    const n = Math.max(1, Math.min(BG_FPS * BG_SECONDS, Math.round(total / 1000 * BG_FPS)));
    const body = await bgPack(w, h, n, Math.round(1000 / BG_FPS), async (k, o) => {
      const i = ends.findIndex((e) => e > k * 1000 / BG_FPS), { image } = await dec.decode({ frameIndex: i < 0 ? ends.length - 1 : i });
      bgDraw(o, image, rect, w, h); image.close();
    }, progress);
    return { body, cut: ends.length < count };
  } catch (e) { throw e.shown ? e : bad(); }
  finally { dec.close(); }
}
const bgCanDecode = async (type) => !!window.ImageDecoder && ImageDecoder.isTypeSupported(type);
/** 'image/webp' ou 'image/png' se o arquivo for animado. */
async function bgAnimated(file) {
  const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer()), text = String.fromCharCode(...head);
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return text.includes('ANIM') ? 'image/webp' : null;
  if (text.startsWith('\x89PNG')) { const a = text.indexOf('acTL'), d = text.indexOf('IDAT'); return a > 0 && (d < 0 || a < d) ? 'image/png' : null; }
  return null;
}
const bgQuery = () => (bgScope === 'page' ? `&page=${page().id}` : '');
const bgTarget = () => (isN4() ? (bgArea === 'strip' ? [800, 134] : [800, 480]) : [st.screen.w, st.screen.h]);

/** Janela de recorte: moldura na proporção da tela (arrastar e ampliar) e, no vídeo, o trecho. Devolve null se cancelar. */
function bgCropper(media, sw, sh, w, h, duration, hint) {
  return new Promise((done) => {
    const k = Math.min(640 / sw, 360 / sh), ratio = w / h, base = Math.min(sw, sh * ratio);
    let zoom = 1, cx = sw / 2, cy = sh / 2, start = 0, end = Math.min(duration || 0, BG_SECONDS);
    const veil = document.createElement('div'); veil.id = 'bg_crop';
    veil.style.cssText = 'position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center';
    const range = (id, min, max, step, value) => `<input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}" style="flex:1">`;
    const row = (label, inner) => `<label style="display:flex;gap:8px;align-items:center">${label} ${inner}</label>`;
    veil.innerHTML = `<div style="background:#1c1c22;color:#eee;border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:10px;max-width:680px;max-height:95vh;overflow:auto">
      <b>${t('Recortar para caber')}</b><small>${hint || t('Arraste a moldura para escolher o que aparece. Proporção da tela: {w}×{h}.', { w, h })}</small>
      <div id="bg_stage" style="position:relative;width:${Math.round(sw * k)}px;height:${Math.round(sh * k)}px;overflow:hidden;align-self:center;touch-action:none;background:#000">
        <div id="bg_frame" style="position:absolute;border:2px solid #19d9c8;box-shadow:0 0 0 2000px rgba(0,0,0,.6);cursor:move"></div></div>
      ${row(t('Ampliar'), range('bg_zoom', 1, 4, 0.01, 1))}
      ${duration ? row(t('Início'), range('bg_start', 0, Math.max(0, duration - 0.5), 0.1, 0)) + row(t('Fim'), range('bg_end', 0.5, duration, 0.1, end)) + '<small id="bg_span"></small>' : ''}
      <div style="display:flex;gap:8px;justify-content:flex-end"><button id="bg_cancel">${t('Cancelar')}</button><button id="bg_ok">${t('Aplicar')}</button></div></div>`;
    document.body.appendChild(veil);
    const stage = veil.querySelector('#bg_stage'), frame = veil.querySelector('#bg_frame');
    media.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none';
    stage.insertBefore(media, frame);
    const rect = () => {
      const cw = base / zoom, ch = cw / ratio;
      cx = Math.max(cw / 2, Math.min(sw - cw / 2, cx)); cy = Math.max(ch / 2, Math.min(sh - ch / 2, cy));
      return { x: cx - cw / 2, y: cy - ch / 2, w: cw, h: ch };
    };
    const place = () => { const r = rect(); Object.assign(frame.style, { left: `${r.x * k - 2}px`, top: `${r.y * k - 2}px`, width: `${r.w * k}px`, height: `${r.h * k}px` }); };
    let grab = null;
    frame.onpointerdown = (e) => { grab = { x: e.clientX, y: e.clientY, cx, cy }; frame.setPointerCapture(e.pointerId); };
    frame.onpointermove = (e) => { if (!grab) return; cx = grab.cx + (e.clientX - grab.x) / k; cy = grab.cy + (e.clientY - grab.y) / k; place(); };
    frame.onpointerup = frame.onpointercancel = () => { grab = null; };
    veil.querySelector('#bg_zoom').oninput = (e) => { zoom = Number(e.target.value); place(); };
    const span = () => { const el = veil.querySelector('#bg_span'); if (el) el.textContent = t('Trecho: {a} a {b} s (até {n} s).', { a: start.toFixed(1), b: end.toFixed(1), n: BG_SECONDS }); };
    const trim = (moved) => {   // mantém pelo menos 0,5 s e no máximo BG_SECONDS; quem foi mexido manda
      const a = veil.querySelector('#bg_start'), b = veil.querySelector('#bg_end');
      start = Number(a.value); end = Number(b.value);
      if (moved === 'start') end = Math.min(duration, Math.max(start + 0.5, Math.min(end, start + BG_SECONDS)));
      else start = Math.max(0, Math.min(end - 0.5, Math.max(start, end - BG_SECONDS)));
      a.value = start; b.value = end; media.currentTime = moved === 'start' ? start : end; span();
    };
    if (duration) { veil.querySelector('#bg_start').oninput = () => trim('start'); veil.querySelector('#bg_end').oninput = () => trim('end'); }
    const close = (result) => { veil.remove(); done(result); };
    veil.querySelector('#bg_cancel').onclick = () => close(null);
    veil.querySelector('#bg_ok').onclick = () => close({ rect: rect(), start, end });
    place(); span();
  });
}

const bgBadVideo = () => bgFail(t('Este vídeo não abre aqui (ProRes e AVI não são aceitos). Use MP4 (H.264) ou WebM.'));
/** Abre o arquivo, deixa recortar e devolve o que enviar. null = cancelado. */
async function bgPrepare(file, w, h, progress) {
  const url = URL.createObjectURL(file);
  try {
    if (/^video\//.test(file.type) || /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(file.name)) {
      if (file.size > VIDEO_FILE_MAX) throw bgFail(t('O vídeo é grande demais (máximo 100 MB).'));
      const v = document.createElement('video'); v.muted = true; v.preload = 'auto';
      await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(bgBadVideo()); v.src = url; });
      if (!v.videoWidth) throw bgBadVideo();
      const length = Number.isFinite(v.duration) ? v.duration : BG_SECONDS;
      const pick = await bgCropper(v, v.videoWidth, v.videoHeight, w, h, length);
      if (!pick) return null;
      return { body: await bgFromVideo(v, w, h, pick.rect, pick.start, pick.end, progress), cut: false };
    }
    if ((file.type === 'image/gif' || /\.gif$/i.test(file.name)) && file.size > GIF_FILE_MAX) throw bgFail(t('GIF grande demais (máximo 10 MB)'));
    const heic = /hei[cf]/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(bgFail(heic ? t('Fotos HEIC não abrem aqui. Exporte como JPEG ou PNG.') : t('Este arquivo não é uma imagem que abra aqui. Use JPEG, PNG, GIF, MP4 ou WebM.'))); img.src = url; });
    const gif = file.type === 'image/gif' || /\.gif$/i.test(file.name), animated = gif ? 'image/gif' : await bgAnimated(file);
    if (animated && !(await bgCanDecode(animated))) {   // sem como recortar aqui: o GIF vai inteiro
      if (!gif) throw bgFail(t('Imagem animada em WebP ou APNG não é aceita aqui. Use GIF ou MP4.'));
      return { body: file, cut: false };
    }
    const pick = await bgCropper(img, img.naturalWidth, img.naturalHeight, w, h, 0);
    if (!pick) return null;
    if (animated) return await bgFromAnimation(await file.arrayBuffer(), animated, w, h, pick.rect, progress);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; bgDraw(cv.getContext('2d'), img, pick.rect, w, h);
    return { body: await bgBlob(cv, 0.92), cut: false };
  } finally { URL.revokeObjectURL(url); }
}
async function bgSend(file) {
  if (bgBusy) return;
  bgBusy = true;
  try {
    const where = { dev: DEV, query: `area=${bgArea}${bgQuery()}` };   // o destino é o de quando o arquivo foi escolhido
    const [w, h] = bgTarget();
    const ready = await bgPrepare(file, w, h, (k, n) => { const el = $('bg_msg'); if (el) el.textContent = t('Convertendo o vídeo: {k} de {n} quadros…', { k, n }); });
    if (!ready || DEV !== where.dev) return;   // cancelado, ou a tela mudou de aparelho: nada é aplicado
    const r = await api(`/api/background?${where.query}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: ready.body });
    if (r.erro) return toast(r.erro);
    await load(); toast(ready.cut ? t('Fundo aplicado. Só os primeiros {n} s foram usados.', { n: BG_SECONDS }) : t('Fundo aplicado.'));
  } catch (e) { toast(e && e.shown ? e.message : t('Não foi possível usar este arquivo como fundo.')); }
  finally { bgBusy = false; const el = $('bg_msg'); if (el) el.textContent = ''; }
}
async function bgClear(none) {
  const r = await api(`/api/background/clear?x=1${bgQuery()}`, j('POST', { none }));
  if (r.erro) return toast(r.erro);
  await load(); toast(t('Fundo removido.'));
}
function bgStatus() {
  const p = page(), own = p.bg, b = bgScope === 'page' ? own ?? cfg.bg : cfg.bg;
  if (!b || !b.file) return bgScope === 'page' && own ? t('Esta página está sem fundo.') : t('Sem fundo.');
  const kind = /\.gif$/.test(b.file) ? 'GIF' : /\.bgv$/.test(b.file) ? t('vídeo') : t('imagem');
  return bgScope === 'page' && !own ? t('Usando o fundo de todas as páginas ({kind}).', { kind }) : t('Fundo atual: {kind}.', { kind });
}
function bgBlock() {
  const bar = $('gridbar'); if (!bar || !st || !cfg) return;
  let box = $('bg_box');
  if (!box) { box = document.createElement('div'); box.id = 'bg_box'; box.style.cssText = 'width:100%;display:flex;flex-wrap:wrap;gap:8px;align-items:center;border-top:1px solid rgba(127,127,127,.3);padding-top:8px'; bar.appendChild(box); }
  const opt = (v, cur, label) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${label}</option>`;
  const plate = `<label>${t('Cartões e tarjas sobre o fundo')} <select id="bg_plate">${[0, 25, 50, 75].map((v) => opt(v, cfg.plate || 0, v ? `${v}%` : t('transparentes'))).join('')}</select></label>`;
  const bindPlate = () => { $('bg_plate').onchange = async () => { const r = await api('/api/background/plate', j('POST', { value: Number($('bg_plate').value) })); if (r.erro) return toast(r.erro); await load(); bgBlock(); }; };
  if (DEV === 'd200') {   // no D200 não há fundo de página: a imagem é escolhida em cada botão
    box.innerHTML = `<b style="width:100%">${t('Fundo')}</b>${plate}<small style="width:100%">${t('A imagem de fundo é escolhida em cada botão, no painel dele.')}</small>`;
    return bindPlate();
  }
  box.innerHTML = `<b style="width:100%">${t('Fundo')}</b>
    <label>${t('Aplicar em')} <select id="bg_scope">${opt('page', bgScope, t('Esta página'))}${opt('all', bgScope, t('Todas as páginas'))}</select></label>
    ${isN4() ? `<label>${t('Área')} <select id="bg_area">${opt('full', bgArea, t('Teclas e faixa'))}${opt('strip', bgArea, t('Só a faixa'))}</select></label>` : ''}
    <label>${t('Imagem, GIF ou vídeo')} <input type="file" id="bg_file" accept="image/*,video/mp4,video/webm,video/quicktime"></label>
    <button id="bg_rm">${t('Remover')}</button>${plate}
    ${bgScope === 'page' && cfg.bg ? `<button id="bg_none">${t('Sem fundo nesta página')}</button>` : ''}
    <small style="width:100%">${esc(bgStatus())} ${isN4() ? t('Na tela do N4 o fundo é uma imagem só, atrás das teclas e da faixa.') : t('Aparece dentro dos botões. GIF mostra o primeiro quadro.')}</small>
    <small style="width:100%">${t('Aceita JPEG, PNG, GIF (até 10 MB), MP4 (H.264) e WebM (até 100 MB). Animação e vídeo: até {n} s, sem som. Você recorta antes de aplicar (tela {w}×{h}).', { n: BG_SECONDS, w: bgTarget()[0], h: bgTarget()[1] })}</small>
    <small id="bg_msg" style="width:100%"></small>`;
  bindPlate();
  $('bg_scope').onchange = () => { bgScope = $('bg_scope').value; bgBlock(); };
  if ($('bg_area')) $('bg_area').onchange = () => { bgArea = $('bg_area').value; bgBlock(); };
  $('bg_file').onchange = async () => { const f = $('bg_file').files[0]; if (f) { await bgSend(f); bgBlock(); } };
  $('bg_rm').onclick = async () => { await bgClear(false); bgBlock(); };
  if ($('bg_none')) $('bg_none').onclick = async () => { await bgClear(true); bgBlock(); };
}
// ----- fundo próprio de um botão (placas ESP e D200; vale mais que o da página; imagem parada). No N4 o fundo é o das configurações.
const btnBgHtml = (b) => (isN4() ? '' : `<button id="bb_up">${t('Imagem de fundo…')}</button>${b.bg ? `<button id="bb_rm">${t('Tirar o fundo')}</button>` : ''}<input type="file" id="bb_file" accept="image/*" hidden>`);
/** Abre a imagem, recorta na proporção do botão (w×h) e devolve o JPEG; null = cancelado. */
async function btnBgPrepare(file, w, h) {
  if (file.size > 25_000_000) throw bgFail(t('arquivo de fundo grande demais (máximo 25 MB)'));
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(bgFail(t('Este arquivo não é uma imagem que abra aqui. Use JPEG ou PNG.'))); img.src = url; });
    const pick = await bgCropper(img, img.naturalWidth, img.naturalHeight, w, h, 0, t('Arraste a moldura para escolher o que aparece no botão ({w}×{h}).', { w, h }));
    if (!pick) return null;
    const k = Math.min(2, 1280 / Math.max(w, h)), cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    bgDraw(cv.getContext('2d'), img, pick.rect, cv.width, cv.height);
    return await bgBlob(cv, 0.92);
  } finally { URL.revokeObjectURL(url); }
}
/** Liga os botões do btnBgHtml ao botão `slot`. `done(mensagem)` redesenha o painel. */
function btnBgBind(slot, w, h, done) {
  const input = $('bb_file'); if (!input) return;
  $('bb_up').onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0]; input.value = ''; if (!file) return;
    const dev = DEV, pid = page().id;
    try {
      const body = await btnBgPrepare(file, w, h); if (!body || DEV !== dev) return;
      const r = await api(`/api/button/${pid}/${slot}/bg`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body });
      if (r.erro) return toast(r.erro);
      await load(); done(t('Fundo aplicado.'));
    } catch (e) { toast(e && e.shown ? e.message : t('Não foi possível usar este arquivo como fundo.')); }
  };
  if ($('bb_rm')) $('bb_rm').onclick = async () => { const r = await save({ clearBg: true }); if (r.erro) return toast(r.erro); done(t('Fundo removido.')); };
}
{
  const before = drawGridBar;
  drawGridBar = () => { before(); bgBlock(); };
}
