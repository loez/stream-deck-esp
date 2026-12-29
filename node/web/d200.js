// ---------- Ulanzi D200 / D200H na página de configuração ----------
// Carregado depois do n4.js (que cuida da lista de aparelhos) e antes da partida: "embrulha" as funções da página. Fora do D200 tudo cai na função anterior.
// Grade 5x3 de botões comuns; a janela larga é o slot 19 (colunas 3 e 4 da última linha) e o slot 20 não existe. Sem deslizante, sem juntar e sem fundo de página (o de cada botão vale). Barra fixa embaixo, em cima ou à esquerda (mesma regra de Store.dockCells).
const isD200 = () => DEV === 'd200' && !!st && st.model === 'd200';
{
  const prev = { t, dockCells, tilesOf, fitScale, drawGrid, shiftSelect, drawTileBar, panelCtx, libFilter, drawGridBar, drawStatus, drawProfilesPane, pluginActionFits };

  // ----- no D200 não existe "placa"
  const WORDS = {
    '(na placa agora)': '(no D200 agora)',
    'Para onde a placa volta quando um app vinculado perde o foco, e pelo botão Início': 'Para onde o D200 volta quando um app vinculado perde o foco, e pelo botão Início',
    'O botão se atualiza sozinho (a cada 2 segundos); tocar nele mostra os números na placa. A GPU pode não estar disponível em alguns computadores.': 'O botão se atualiza sozinho (a cada 2 segundos); tocar nele mostra os números no D200. A GPU pode não estar disponível em alguns computadores.',
    'mostrar na placa o texto que o plugin envia (ex.: 25°C, horário)': 'mostrar no D200 o texto que o plugin envia (ex.: 25°C, horário)',
    'Usando um GIF animado (a placa mostra a animação; a prévia da grade mostra o 1º quadro).': 'Usando um GIF animado (o D200 mostra só o 1º quadro, por enquanto).',
    'Instale a extensão da pasta extension/ do projeto (chrome://extensions, Modo do desenvolvedor, Carregar sem compactação) e cole nas opções dela a porta e a chave abaixo. Os avisos dos sites aparecem no botão Notificações da placa.': 'Instale a extensão da pasta extension/ do projeto (chrome://extensions, Modo do desenvolvedor, Carregar sem compactação) e cole nas opções dela a porta e a chave abaixo. Os avisos dos sites aparecem no botão Notificações do D200.',
    'Salva os botões, as páginas, as imagens enviadas e a grade do perfil em uso («{p}», placa {b}) num arquivo. Os outros perfis, os plugins e o modo autônomo não entram.': 'Salva os botões, as páginas e as imagens enviadas do perfil em uso («{p}») num arquivo. Os outros perfis e os plugins não entram.',
    'O backup é encaixado na grade da placa conectada ({b}): se os botões não couberem, a importação é recusada e nada muda. Você pode substituir o perfil em uso («{p}») ou importar como um perfil novo. Antes de substituir, uma cópia do perfil em uso é guardada na pasta backups/.': 'Você pode substituir o perfil em uso («{p}») ou importar como um perfil novo. Se os botões não couberem no D200, nada muda. Antes de substituir, uma cópia do perfil em uso é guardada na pasta backups/.',
    '(perfil «{p}», placa {b})': '(perfil «{p}»)',
    'Para quem cria plugins: vincule a pasta do seu código a um plugin instalado e, ao salvar um arquivo nela, o app copia para o plugin e reinicia só ele (a placa atualiza sozinha, sem reiniciar o app).': 'Para quem cria plugins: vincule a pasta do seu código a um plugin instalado e, ao salvar um arquivo nela, o app copia para o plugin e reinicia só ele (o D200 atualiza sozinho, sem reiniciar o app).',
    'Ação aplicada. A placa atualiza em instantes.': 'Ação aplicada.', 'Salvo. A placa atualiza em instantes.': 'Salvo.', 'Mostrar na placa': 'Mostrar', 'GIF enviado: a placa mostra a animação.': 'Imagem enviada.' };
  t = (k, v) => prev.t(DEV === 'd200' && WORDS[k] ? WORDS[k] : k, v);

  // ----- grade
  const WIDE = () => st.layout.wide;
  dockCells = () => {
    if (!isD200()) return prev.dockCells();
    if (!cfg.dock || !dockPage()) return [];
    const pos = cfg.dock.pos, ks = pos === 'bottom' ? (cfg.dock.wide === false ? [10, 11, 12] : [10, 11, 12, 13]) : pos === 'top' ? [0, 1, 2, 3, 4] : pos === 'left' ? [0, 5, 10] : [];
    return ks.map((k, j) => { const col = k % 5, row = Math.floor(k / 5); return { j, k, col, row, slot: row * st.stride + col }; });
  };
  tilesOf = (p) => (isD200() ? prev.tilesOf(p).map((x) => (x.slot === WIDE().slot ? { ...x, c: 2 } : x)) : prev.tilesOf(p));
  fitScale = () => {
    if (!isD200()) return prev.fitScale();
    if (!$('grid')) return;
    const narrow = window.innerWidth <= 900, stage = $('grid').closest('.stage');
    const availW = stage.clientWidth - (narrow ? 16 : 32) - (narrow ? 28 : 44), availH = Math.max(220, window.innerHeight * (narrow ? 0.5 : 0.46)) - 70;
    // em unidades da tela do aparelho: 5 teclas de 196 + 4 vãos de 66 na largura; 3 + 2 na altura
    document.documentElement.style.setProperty('--k', Math.max(0.24, Math.min(0.55, availW / 1244, availH / 720)).toFixed(3));
  };
  drawGrid = () => { prev.drawGrid(); if (isD200()) $('grid').classList.add('d200grid'); };
  shiftSelect = (slot) => { if (!isD200()) return prev.shiftSelect(slot); rectSel = null; selectButton(slot); };   // não dá para juntar botões
  drawTileBar = () => {
    if (!isD200()) return prev.drawTileBar();
    const bar = $('tilebar'), p = page(), b = sel === null ? null : p.buttons[sel];
    if (!b || p.dock || b.action || b.image || (b.label || '').trim() || b.color || b.bg || !BLK || !BLK.blocks.length) { bar.innerHTML = ''; return; }
    bar.innerHTML = `<span>${t('Bloco pronto:')}</span> <select id="tb_block">${BLK.blocks.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select><button id="tb_ins">${t('Inserir')}</button>`;
    $('tb_ins').onclick = async () => { const at = sel, r = await api(`/api/block/${p.id}/${at}`, j('POST', { id: $('tb_block').value })); if (r.erro) return toast(r.erro); await load(); selectButton(at); toast(t('Bloco inserido.')); };
  };

  // ----- painel e biblioteca: sem controle deslizante (não há arrasto nem knobs)
  panelCtx = () => {
    const cx = prev.panelCtx(); if (!isD200()) return cx;
    const { slider: _s, ...types } = cx.types, wide = sel === WIDE().slot;
    return { ...cx, types, ...(wide ? { where: t('janela larga'), w: WIDE().w, h: WIDE().h } : {}), holdNote: t('Segurar a tecla por cerca de meio segundo executa esta ação no lugar da normal.') };
  };
  // o D200 não tem knobs: ação de plugin que só funciona em knob não aparece
  pluginActionFits = (x) => (isD200() ? x.controllers.includes('Keypad') : prev.pluginActionFits(x));
  libFilter = (it) => {
    if (!isD200()) return prev.libFilter(it);
    if (it.act) return it.act().type !== 'slider' && prev.libFilter(it);
    const [uuid, action] = String(it.data).replace(/^plug:/, '').split('|'), x = (pluginsInfo.plugins || []).find((p) => p.uuid === uuid)?.actions.find((a) => a.uuid === action);
    return (!x || pluginActionFits(x)) && prev.libFilter(it);
  };

  // ----- configurações: aba do aparelho
  const STATE = { connected: 'Conectado', searching: 'Procurando o D200…', off: 'Desligado', busy: 'D200 ocupado por outro programa', unavailable: 'USB indisponível' };
  let last = null;
  const stateHtml = (s) => !s ? '' : `<span class="dot ${s.state === 'connected' ? 'on' : s.state === 'searching' || s.state === 'busy' ? 'warn' : ''}" style="display:inline-block"></span> <b>${t(STATE[s.state] || s.state)}</b>`
    + (s.state === 'connected' ? ` <small>${esc([s.model, s.serial, s.firmware && 'fw ' + s.firmware].filter(Boolean).join(' · '))}</small>` : '')
    + (s.state === 'busy' ? `<div class="note">${t('Feche o Ulanzi Studio: só um programa por vez pode usar o aparelho.')}</div>` : '')
    + (s.error ? `<div class="note">${esc(s.error)}</div>` : '');
  drawGridBar = () => {
    if (!isD200()) return prev.drawGridBar();
    const L = st.limits, sleeps = [...new Set([0, 1, 5, 10, 30, 60, st.sleepMin])].sort((a, b) => a - b);
    const dockVal = !cfg.dock ? 'off' : cfg.dock.pos === 'bottom' && cfg.dock.wide === false ? 'bottom-keys' : cfg.dock.pos;
    $('gridbar').innerHTML = `<label>${t('Idioma')} <select id="g_lang">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${k === LANG ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <div id="d200_state" style="width:100%">${stateHtml(last)}</div>
      <label class="chk" style="margin:0;width:100%"><input type="checkbox" id="d200_on" ${last && last.enabled ? 'checked' : ''}> ${t('usar o Ulanzi D200 (conexão USB)')}</label>
      <label class="n4range">${t('Brilho da tela')} <input type="range" id="d200_bl" min="10" max="100" value="${st.brightness}"> <span id="d200_blv">${st.brightness}%</span></label>
      <label>${t('Apagar a tela após')} <select id="d200_sleep">${sleeps.map((m) => `<option value="${m}" ${m === st.sleepMin ? 'selected' : ''}>${m ? t('{n} min sem uso', { n: m }) : t('nunca')}</option>`).join('')}</select></label>
      <label>${t('Fonte do título')} <select id="g_font">${Array.from({ length: L.font[1] - L.font[0] + 1 }, (_, k) => L.font[0] + k).map((v) => `<option ${v === st.geom.font ? 'selected' : ''}>${v}</option>`).join('')}</select> px</label>
      <label>${t('Barra fixa')} <select id="g_dock" title="${t('Uma linha ou coluna que aparece em todas as páginas (navegação, volume...). Os botões da página nessa área ficam guardados.')}">${Object.entries({ off: 'Desligada', bottom: 'Embaixo', 'bottom-keys': 'Embaixo (só as 3 teclas)', top: 'Em cima', left: 'À esquerda' }).map(([k, v]) => `<option value="${k}" ${dockVal === k ? 'selected' : ''}>${t(v)}</option>`).join('')}</select></label>
      ${cfg.dock ? `<button id="g_dock_edit">${t('Editar barra fixa')}</button>` : ''}`;
    $('g_lang').onchange = async () => { const r = await api('/api/settings', j('PUT', { lang: $('g_lang').value })); if (r.erro) return alert(r.erro); location.reload(); };
    $('d200_on').onchange = async () => { const r = await api('/api/d200', j('POST', { enabled: $('d200_on').checked })); if (r.erro) return toast(r.erro); last = r; status(); };
    const display = async (patch) => { const r = await api('/api/d200/display', j('POST', patch)); if (r.erro) return toast(r.erro); Object.assign(st, patch); };
    $('d200_bl').oninput = () => { $('d200_blv').textContent = $('d200_bl').value + '%'; };
    $('d200_bl').onchange = () => display({ brightness: +$('d200_bl').value });
    $('d200_sleep').onchange = () => display({ sleepMin: +$('d200_sleep').value });
    $('g_font').onchange = async () => { const r = await api('/api/settings', j('PUT', { font: +$('g_font').value })); if (r.erro) return alert(r.erro); await load(); };
    $('g_dock').onchange = async () => { const v = $('g_dock').value, r = await api('/api/dock', j('PUT', v === 'bottom-keys' ? { pos: 'bottom', wide: false } : { pos: v })); if (r.erro) return alert(r.erro); sel = null; if (cfg.pages.find((x) => x.id === pg && x.dock)) pg = topOf(live); await load(); drawPanel(); };
    if ($('g_dock_edit')) $('g_dock_edit').onclick = () => { if (dockPage()) { closeSettings(); goPage(dockPage().id); } };
  };
  drawStatus = (s) => {
    if (DEV !== 'd200') return prev.drawStatus(s);
    last = s.d200;
    const state = s.d200.state;
    $('dot').className = 'dot' + (state === 'connected' ? ' on' : state === 'searching' || state === 'busy' ? ' warn' : '');
    $('board').textContent = t(STATE[state] || state);
    const info = stateHtml(s.d200); if ($('boardinfo').dataset.d200 !== info) { $('boardinfo').dataset.d200 = info; $('boardinfo').innerHTML = info; }
    const box = $('d200_state'); if (box && box.dataset.d200 !== info) { box.dataset.d200 = info; box.innerHTML = info; $('d200_on').checked = s.d200.enabled; }
  };
  drawProfilesPane = async () => {
    await prev.drawProfilesPane(); if (DEV !== 'd200') return;
    const note = document.querySelector('#set_profiles h3 + .note'); if (note) note.textContent = t('Os perfis do D200 são separados dos da placa ESP: cada um tem as suas páginas.');
    document.querySelectorAll('#set_profiles [data-pu]').forEach((b) => { b.textContent = t('Usar'); });
    if ($('pf_new')) $('pf_new').textContent = t('Criar e usar');
  };
}
