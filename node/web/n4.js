// ---------- MiraBox N4 Pro na página de configuração ----------
// Carregado depois do script principal e antes da partida: "embrulha" as funções dele. Com a placa ESP selecionada tudo cai na função original.
// Controle = um Button comum da página: teclas nos slots da grade; knob (giro) 48+i, aperto 56+i, trecho da faixa 64+i, deslizar 72+i (ver src/layout.ts).
const isN4 = () => DEV === 'n4' && !!st && st.model === 'n4pro';
let devices = [], pinned = null, pairingSeen = false, knobTab = 'turn', libAll = false, dragInfo = null, libKey = '', switching = false;
const base = { pluginActionFits, drawGrid, drawTileBar, drawPanel, drawGridBar, syncImgs, fitScale, fitCheck, fields, derive, resolveApps, panelCtx, emptyPanel, libFilter, drawLib, dropOn, dropCell, uploadImage, selectButton, drawStatus, openNewMenu, setTab, drawProfilesPane };

// ----- no N4 não existe "placa": os avisos do app principal que falam nela trocam por textos neutros
const N4_WORDS = {
  '(na placa agora)': '(no N4 agora)',
  'Para onde a placa volta quando um app vinculado perde o foco, e pelo botão Início': 'Para onde o N4 volta quando um app vinculado perde o foco, e pelo botão Início',
  'O botão se atualiza sozinho (a cada 2 segundos); tocar nele mostra os números na placa. A GPU pode não estar disponível em alguns computadores.': 'O botão se atualiza sozinho (a cada 2 segundos); tocar nele mostra os números no N4. A GPU pode não estar disponível em alguns computadores.',
  'mostrar na placa o texto que o plugin envia (ex.: 25°C, horário)': 'mostrar no N4 o texto que o plugin envia (ex.: 25°C, horário)',
  'Usando um GIF animado (a placa mostra a animação; a prévia da grade mostra o 1º quadro).': 'Usando um GIF animado (o N4 mostra a animação; a prévia da grade mostra o 1º quadro).',
  'Instale a extensão da pasta extension/ do projeto (chrome://extensions, Modo do desenvolvedor, Carregar sem compactação) e cole nas opções dela a porta e a chave abaixo. Os avisos dos sites aparecem no botão Notificações da placa.': 'Instale a extensão da pasta extension/ do projeto (chrome://extensions, Modo do desenvolvedor, Carregar sem compactação) e cole nas opções dela a porta e a chave abaixo. Os avisos dos sites aparecem no botão Notificações do N4.',
  'Salva os botões, as páginas, as imagens enviadas e a grade do perfil em uso («{p}», placa {b}) num arquivo. Os outros perfis, os plugins e o modo autônomo não entram.': 'Salva os botões, os knobs, as páginas e as imagens enviadas do perfil em uso («{p}») num arquivo. Os outros perfis e os plugins não entram.',
  'O backup é encaixado na grade da placa conectada ({b}): se os botões não couberem, a importação é recusada e nada muda. Você pode substituir o perfil em uso («{p}») ou importar como um perfil novo. Antes de substituir, uma cópia do perfil em uso é guardada na pasta backups/.': 'Você pode substituir o perfil em uso («{p}») ou importar como um perfil novo. Se os botões não couberem no N4, nada muda. Antes de substituir, uma cópia do perfil em uso é guardada na pasta backups/.',
  '(perfil «{p}», placa {b})': '(perfil «{p}»)',
  'Para quem cria plugins: vincule a pasta do seu código a um plugin instalado e, ao salvar um arquivo nela, o app copia para o plugin e reinicia só ele (a placa atualiza sozinha, sem reiniciar o app).': 'Para quem cria plugins: vincule a pasta do seu código a um plugin instalado e, ao salvar um arquivo nela, o app copia para o plugin e reinicia só ele (o N4 atualiza sozinho, sem reiniciar o app).',
  'Ação aplicada. A placa atualiza em instantes.': 'Ação aplicada.', 'Salvo. A placa atualiza em instantes.': 'Salvo.', 'Mostrar na placa': 'Mostrar', 'GIF enviado: a placa mostra a animação.': 'Imagem enviada.' };
const tBase = t;
t = (k, v) => tBase(isN4() && N4_WORDS[k] ? N4_WORDS[k] : k, v);

// ----- que controle é cada slot
function n4Ctl(slot) {
  const c = st.ctl;
  if (slot >= c.swipe) return { kind: 'swipe', i: slot - c.swipe };
  if (slot >= c.zone) return { kind: 'zone', i: slot - c.zone };
  if (slot >= c.dialPress) return { kind: 'dialPress', i: slot - c.dialPress };
  if (slot >= c.dial) return { kind: 'dial', i: slot - c.dial };
  return { kind: 'key', i: Math.floor(slot / st.stride) * st.cols + (slot % st.stride) };
}
const isKnob = (slot) => ['dial', 'dialPress'].includes(n4Ctl(slot).kind);
function ctlName(slot) {
  const c = n4Ctl(slot), n = c.i + 1;
  if (c.kind === 'key') return t('Tecla {n}', { n });
  if (c.kind === 'zone') return t('Trecho {n} da faixa', { n });
  if (c.kind === 'swipe') return c.i ? t('Deslizar para a direita') : t('Deslizar para a esquerda');
  return t('Knob {n}', { n });
}
// "papel" do controle para saber quais ações aceita: key | zone | swipe | dial (girar) | press (apertar/segurar)
const roleOf = (slot) => { const k = n4Ctl(slot).kind; return k === 'dialPress' ? 'press' : k; };

// ----- compatibilidade de ação x controle
function accepts(info, role) {
  if (!info || !info.type) return true;
  const { type } = info;
  if (type === 'plugin') return (info.controllers || ['Keypad']).includes(role === 'dial' ? 'Encoder' : 'Keypad');
  if (role === 'dial') return type === 'slider' || type === 'rotate';
  if (type === 'slider' || type === 'rotate') return false;
  if (role === 'press' || role === 'swipe') return type !== 'resources' && type !== 'widget';
  return true;
}
function infoOf(data) {   // o que está sendo arrastado: item da biblioteca ('lib:g:i' | 'plug:uuid|acao')
  if (data.startsWith('lib:')) { const [, g, i] = data.split(':'), it = LIB[+g] && LIB[+g].items[+i]; return it ? { type: it.act().type } : null; }
  if (data.startsWith('plug:')) {
    const [u, a] = data.slice(5).split('|'), p = (pluginsInfo.plugins || []).find((x) => x.uuid === u), x = p && p.actions.find((y) => y.uuid === a);
    return { type: 'plugin', controllers: (x && x.controllers) || ['Keypad'] };
  }
  return null;
}
// Mover/trocar um controle já configurado: mesmos pares que o servidor aceita
function canMove(from, to) {
  const a = n4Ctl(from).kind, b = n4Ctl(to).kind;
  return a === b || (a === 'key' && b === 'zone') || (a === 'zone' && b === 'key');
}
// Qual slot um alvo recebe: soltar no knob vai para o giro se a ação gira; senão para o aperto
function slotFor(el, info) {
  if (el.dataset.knob === undefined) { const i = +el.dataset.i; return !info || (info.move !== undefined ? canMove(info.move, i) : accepts(info, roleOf(i))) ? i : null; }
  const k = +el.dataset.knob, dial = st.ctl.dial + k, press = st.ctl.dialPress + k;
  if (!info) return dial;
  if (info.move !== undefined) { const c = n4Ctl(info.move).kind; return c === 'dial' ? dial : c === 'dialPress' ? press : null; }
  return accepts(info, 'dial') ? dial : accepts(info, 'press') ? press : null;
}

pluginActionFits = (x) => !isN4() || sel === null || accepts({ type: 'plugin', controllers: x.controllers }, roleOf(sel));

// ----- nomes e rótulos
derive = (a) => (a && a.type === 'rotate') ? t(a.mode === 'pages' ? 'Páginas' : a.mode === 'deckBrightness' ? 'Brilho do N4' : a.mode === 'command' ? 'Comando' : 'Girar') : base.derive(a);
const nameOf = (b) => (b && (b.label || (b.action && (b.action.type === 'plugin' ? actionTitle(b.action).split(': ').pop() : derive(b.action))))) || '';

// ----- desenho do aparelho: 10 teclas, faixa com 4 trechos, 4 knobs
const zoneUrl = (p, slot, b) => {   // trecho vazio mostra o knob: a prévia precisa mudar quando o knob muda
  const d = slot - st.ctl.zone + st.ctl.dial, dial = p.buttons[d] || {}, pr = st.ctl.dialPress + slot - st.ctl.zone;
  return imgUrl(p, slot, b) + '&k=' + encodeURIComponent([dial.imgrev, dial.label, dial.color, pv[p.id + ':' + d] || 0, pv[p.id + ':' + pr] || 0].join('_'));
};
const cellUrl = (p, slot) => { const b = p.buttons[slot]; return n4Ctl(slot).kind === 'zone' ? zoneUrl(p, slot, b) : imgUrl(p, slot, b); };
const filled = (b) => !!(b && (b.action || b.image || (b.label || '').trim() || b.color));
function screenHtml(p, slot, extra = '', attrs = '') {
  const b = p.buttons[slot]; if (!b) return '';
  const zone = n4Ctl(slot).kind === 'zone', k = n4Ctl(slot).i, dial = p.buttons[st.ctl.dial + k], press = p.buttons[st.ctl.dialPress + k];
  const ghost = pending && slot === sel && draft && draft.action;
  return `<div class="btn n4t ${zone ? 'n4zone' : 'n4key'} ${slot === sel ? 'sel' : ''} ${extra}" data-i="${slot}" draggable="true" title="${esc(ctlName(slot))}" ${attrs}><img src="${cellUrl(p, slot)}" alt="">${b.image && /\.gif$/i.test(b.image) ? '<span class="gifbadge">GIF</span>' : ''}${zone && !filled(b) && !filled(dial) && !filled(press) ? `<span class="n4hint">${k + 1}</span>` : ''}${ghost ? `<div class="ghost">${IC[draft.action.type] || IC.plug}<small>${t('não salvo')}</small></div>` : ''}</div>`;
}
function knobHtml(p, k) {
  const ds = st.ctl.dial + k, ps = st.ctl.dialPress + k, d = p.buttons[ds] || {}, pr = p.buttons[ps] || {};
  const on = sel === ds || sel === ps, chip = (slot, icon, text, title) => `<button type="button" class="n4chip n4t ${sel === slot ? 'sel' : ''}" data-i="${slot}" title="${esc(title)}"><i>${icon}</i><span>${esc(text)}</span></button>`;
  return `<div class="n4knob n4t ${on ? 'on' : ''}" data-knob="${k}" draggable="true" title="${esc(ctlName(ds))}">
    <button type="button" class="n4cap" data-i="${ds}" style="--led:${esc(d.color || 'var(--acc)')}" aria-label="${esc(ctlName(ds))}"><b></b></button>
    ${chip(ds, '⟳', nameOf(d) || '—', t('Girar'))}
    ${chip(ps, '●', nameOf(pr) || (pr.alt ? derive(pr.alt) : '—'), pr.alt ? t('Apertar (segurar: {name})', { name: derive(pr.alt) }) : t('Apertar'))}</div>`;
}
function swipeHtml(p, side) {
  const slot = st.ctl.swipe + side, b = p.buttons[slot] || {};
  return `<button type="button" class="n4swipe n4t ${sel === slot ? 'sel' : ''} ${b.action ? 'set' : ''}" data-i="${slot}" draggable="true" title="${esc(ctlName(slot) + ': ' + (b.action ? nameOf(b) : t('troca de página')))}">${side ? IC.right : IC.left}</button>`;
}
function n4Fit() {
  const stage = $('grid').closest('.stage'), narrow = window.innerWidth <= 900;
  const availW = stage.clientWidth - (narrow ? 16 : 32) - (narrow ? 28 : 44);
  const availH = Math.max(330, window.innerHeight * (narrow ? 0.6 : 0.58)) - 130;   // 130 = knobs, nomes e margens
  const w = 5 * 112, kw = (availW - 40) / w, kh = (availH - 30) / (2 * 112 + w / 4 * 0.6);
  document.documentElement.style.setProperty('--k', Math.max(0.5, Math.min(0.82, kw, kh)).toFixed(3));
}
fitScale = () => { if (!isN4()) return base.fitScale(); if ($('grid')) n4Fit(); };
function n4Grid() {
  const p = page(), grid = $('grid'); drawCrumb(); n4Fit();
  grid.className = 'n4grid'; grid.removeAttribute('style');
  const dp = dockPage(), dock = new Map(dockCells().map((c) => [c.k, c]));
  const keys = Array.from({ length: 10 }, (_, i) => {
    const slot = Math.floor(i / 5) * st.stride + (i % 5), c = dock.get(i);
    if (p.dock) return c ? screenHtml(p, c.slot) : '<div class="n4off"></div>';
    if (c) return screenHtml(dp, c.slot, 'dock', `data-dock="1" title="${esc(t('Barra fixa: clique para editar'))}"`).replace(' n4t ', ' ').replace(' sel ', ' ').replace('draggable="true"', 'draggable="false"');
    return screenHtml(p, slot);
  }).join('');
  const strip = p.dock ? '' : `<div class="n4strip">${swipeHtml(p, 0)}${[0, 1, 2, 3].map((k) => screenHtml(p, st.ctl.zone + k)).join('')}${swipeHtml(p, 1)}</div>
    <div class="n4knobs">${[0, 1, 2, 3].map((k) => knobHtml(p, k)).join('')}</div>`;
  grid.innerHTML = `<div class="n4keys">${keys}</div>${strip}`;
  grid.querySelectorAll('.btn, .n4chip, .n4cap, .n4swipe, .n4knob').forEach((el) => {
    const knob = el.dataset.knob !== undefined, slot = () => (knob ? st.ctl.dial + +el.dataset.knob : +el.dataset.i);
    el.onclick = (e) => {
      e.stopPropagation();
      if (el.dataset.dock) { if (dockPage()) { goPage(dockPage().id); selectButton(+el.dataset.i); } return; }
      const i = slot(), b = page().buttons[i], now = Date.now();
      if (lastClick.i === i && now - lastClick.t < 450 && b && b.action && b.action.type === 'folder' && b.action.page != null) { lastClick = { i: -1, t: 0 }; return goPage(+b.action.page); }
      lastClick = { i, t: now }; if (knob || el.classList.contains('n4cap')) knobTab = 'turn'; selectButton(i);
    };
    if (el.getAttribute('draggable') !== 'true') return;
    el.ondragstart = (e) => { e.stopPropagation(); const i = slot(); dragInfo = { move: i }; e.dataTransfer.setData('text/plain', 'cell:' + i); e.dataTransfer.effectAllowed = 'move'; document.body.classList.add('dragging'); el.classList.add('moving'); markDrop(); };
    el.ondragend = () => { dragEnd(); el.classList.remove('moving'); };
  });
  drawTileBar();
}
drawGrid = () => { if (isN4()) return n4Grid(); $('grid').className = 'grid'; base.drawGrid(); };
syncImgs = () => {
  if (!isN4()) return base.syncImgs();
  if (!document.body.classList.contains('dragging')) {   // nomes, cores de LED e telas que passaram a ter conteúdo
    const p = page(), dp = dockPage(); let stale = false;
    document.querySelectorAll('#grid .btn').forEach((el) => { const own = el.dataset.dock ? dp : p, i = +el.dataset.i; if (!own || !own.buttons[i]) { stale = true; return; } const im = el.querySelector('img'), u = cellUrl(own, i); if (im.getAttribute('src') !== u) im.setAttribute('src', u); });
    if (stale) return n4Grid();
    document.querySelectorAll('#grid .n4knob').forEach((el) => { const tmp = document.createElement('div'); tmp.innerHTML = knobHtml(p, +el.dataset.knob); const fresh = tmp.firstElementChild; el.querySelector('.n4cap').style.cssText = fresh.querySelector('.n4cap').style.cssText; const a = el.querySelectorAll('.n4chip span'), b = fresh.querySelectorAll('.n4chip span'); a.forEach((s, n) => { s.textContent = b[n].textContent; }); });
  }
};

// ----- arrastar e soltar
function markDrop() { document.querySelectorAll('#grid .n4t').forEach((el) => el.classList.toggle('nodrop', !!dragInfo && slotFor(el, dragInfo) === null)); }
function dragEnd() { dragInfo = null; document.body.classList.remove('dragging', 'lib-peek'); document.querySelectorAll('#grid .nodrop, #grid .over, #grid .moving').forEach((el) => el.classList.remove('nodrop', 'over', 'moving')); }
dropCell = (e) => {
  if (!isN4()) return base.dropCell(e);
  const el = e.target.closest('.n4t'); if (!el || el.dataset.dock) return null;
  const files = e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  if (files) { if (el.dataset.knob !== undefined) el.dataset.drop = st.ctl.dial + +el.dataset.knob; return el.classList.contains('btn') || el.dataset.knob !== undefined ? el : null; }   // imagem: tela (tecla/trecho) ou knob (ícone na faixa)
  const slot = slotFor(el, dragInfo); if (slot === null) return null;
  el.dataset.drop = slot; return el;
};
dropOn = async (slot, data) => {
  if (!isN4()) return base.dropOn(slot, data);
  const tab = knobTab, own = slot === sel;
  document.body.classList.remove('lib-open');
  if (data.startsWith('cell:')) { const from = +data.slice(5); dragEnd(); if (!canMove(from, slot)) return toast(t('Esta ação não pode ser usada em {name}.', { name: ctlName(slot) })); return base.dropOn(slot, data); }
  const info = infoOf(data); dragEnd(); if (!info) return;
  if (!accepts(info, roleOf(slot))) {   // duplo clique com o outro lado do knob selecionado: a ação vai para o lado que a aceita
    const k = isKnob(slot) ? n4Ctl(slot).i : -1, other = k < 0 ? null : roleOf(slot) === 'dial' ? st.ctl.dialPress + k : st.ctl.dial + k;
    if (other === null || !accepts(info, roleOf(other))) return toast(t('Esta ação não pode ser usada em {name}.', { name: ctlName(slot) }));
    slot = other;
  }
  if (tab === 'hold' && own && roleOf(slot) === 'press' && data.startsWith('lib:')) {   // aba Segurar: a ação vira a de segurar
    const [, g, i] = data.split(':'), it = LIB[+g].items[+i], a = it.act(); if (!TYPES_HOLD[typeKey(a)]) return toast(t('esta ação não pode ser usada ao segurar o botão'));
    draft.alt = a; if (it.ready) { const r = await save(); drawPanel(); return msg(r.erro || t('Ação aplicada.'), r.erro ? 'bad' : 'ok'); }
    drawPanel(); return msg(t('Preencha os campos e clique em Salvar.'), '');
  }
  return base.dropOn(slot, data);
};
uploadImage = (slot, file) => (isN4() && !['key', 'zone', 'dial'].includes(n4Ctl(slot).kind) ? toast(t('Imagem só vale para teclas, trechos da faixa e knobs.')) : base.uploadImage(slot, file));
selectButton = (i) => {
  if (isN4()) { const k = n4Ctl(i).kind; if (k === 'dial') knobTab = 'turn'; else if (k === 'dialPress' && knobTab !== 'hold') knobTab = 'press'; }
  base.selectButton(i);
};

// ----- biblioteca de ações
const KNOB_GROUP = { name: 'Girar os knobs', ic: IC.slider, items: [
  { name: 'Girar: uma ação para cada lado', ic: IC.slider, act: () => ({ type: 'rotate', left: null, right: null }) },
  { name: 'Girar: trocar de página', ic: IC.page, act: () => ({ type: 'rotate', left: null, right: null, mode: 'pages' }), ready: true },
  { name: 'Girar: brilho do N4', ic: IC.sun, act: () => ({ type: 'rotate', left: null, right: null, mode: 'deckBrightness' }), ready: true },
  { name: 'Girar: executar comando', ic: IC.command, act: () => ({ type: 'rotate', left: null, right: null, mode: 'command', command: '' }) },
] };
libFilter = (it) => {
  if (!isN4()) return base.libFilter(it);
  if (it.name === t('Resumo em linha (botão largo)')) return false;
  if (libAll || sel === null) return true;
  return accepts(infoOf(it.data), roleOf(sel));
};
function syncLibGroup() { const at = LIB.indexOf(KNOB_GROUP); if (isN4() && at < 0) LIB.push(KNOB_GROUP); if (!isN4() && at >= 0) LIB.splice(at, 1); }
drawLib = () => {
  syncLibGroup(); base.drawLib();
  if (!isN4()) return;
  if (sel !== null) {
    const role = roleOf(sel), sub = role === 'dial' ? t('Girar') : role === 'press' ? (knobTab === 'hold' ? t('Segurar') : t('Apertar')) : '';
    $('lib').insertAdjacentHTML('afterbegin', `<div class="n4filter"><span>${libAll ? t('Todas as ações') : t('Ações para {name}', { name: ctlName(sel) + (sub ? ' · ' + sub : '') })}</span><button type="button" id="n4all">${libAll ? t('Filtrar') : t('Ver todas')}</button></div>`);
    $('n4all').onclick = () => { libAll = !libAll; drawLib(); };
  }
  document.querySelectorAll('#lib .item').forEach((el) => {
    const start = el.ondragstart;
    el.ondragstart = (e) => { dragInfo = infoOf(el.dataset.d); start(e); markDrop(); };
    el.addEventListener('dragend', dragEnd);
  });
};
function syncLib() { const k = DEV + ':' + (isN4() && sel !== null ? sel + knobTab : ''); if (k !== libKey) { libKey = k; drawLib(); } }

// ----- campos: girar (ação rotate) e controle deslizante num knob
const SIDE_TYPES = () => Object.assign({ none: 'Nada' }, STEP_TYPES);
const SIDES = [['left', 'Girar à esquerda'], ['right', 'Girar à direita'], ['holdLeft', 'Apertado, girar à esquerda'], ['holdRight', 'Apertado, girar à direita']];
let holdOpen = false;
function rotateFields(a, path) {
  const mode = a.mode || 'sides';
  const head = `<label>${t('Ao girar')}</label><select data-f="${path}.mode" data-rr>${opts({ sides: 'Uma ação para cada lado', pages: 'Trocar de página', deckBrightness: 'Brilho do N4', command: 'Executar comando' }, mode)}</select>`;
  if (mode === 'command') return head + `<label>${t('Comando ao girar')}</label><input type="text" data-f="${path}.command" value="${esc(a.command || '')}" maxlength="2000" placeholder="${t('Ex.: ajustar %d')}" autocomplete="off" autocapitalize="off" spellcheck="false"><div class="note">${t('%d vira o número de passos com sinal (negativo = anti-horário). Girando rápido, os passos se somam e vão no próximo comando. Precisa de "permitir executar comandos".')}</div>`;
  if (mode === 'pages') return head + `<div class="note">${t('Para a direita vai à próxima página; para a esquerda, à anterior.')}</div>`;
  if (mode === 'deckBrightness') return head + `<div class="note">${t('Muda o brilho das telas do N4.')}</div>`;
  const side = ([key, name]) => `<div class="step"><label>${t(name)}</label><select data-type="${path}.${key}">${opts(SIDE_TYPES(), typeKey(a[key]))}</select>${fields(a[key], path + '.' + key)}</div>`;
  return head + SIDES.slice(0, 2).map(side).join('') + `<details id="n4hold" ${holdOpen || a.holdLeft || a.holdRight ? 'open' : ''}><summary>${t('Com o knob apertado (opcional)')}</summary>${SIDES.slice(2).map(side).join('')}</details>`;
}
function knobSliderFields(a, path) {
  const m = a.mode || 'volume', f = (k) => `data-f="${path}.${k}"`;
  return `<label>${t('O que controla')}</label><select ${f('mode')} data-rr>${opts(SL_MODES, m)}</select>`
    + (m === 'appvolume' ? `<label>${t('Aplicativo')}</label><input type="text" list="sl_apps" autocomplete="off" maxlength="40" ${f('app')} value="${esc(a.app || 'spotify')}" placeholder="spotify"><datalist id="sl_apps">${slApps().map((x) => `<option value="${esc(x)}">`).join('')}</datalist><div class="note">${t('No macOS só o Spotify ("spotify") e o Apple Music ("music") têm controle de volume próprio. No Windows e no Linux vale qualquer app que esteja tocando (discord, chrome, firefox, vlc…): digite parte do nome. No Linux precisa do PulseAudio ou PipeWire (pactl).')}</div>` : '')
    + (m === 'scrub' ? `<label>${t('Girar à direita envia')}</label><select ${f('inc')} data-rr>${opts(SL_KEYS, a.inc || 'right')}</select><label>${t('Girar à esquerda envia')}</label><select ${f('dec')} data-rr>${opts(SL_KEYS, a.dec || 'left')}</select>` : '')
    + (m === 'volume' || m === 'appvolume' ? `<label>${t('Quanto muda a cada clique do knob (%)')}</label><input type="number" min="1" max="20" ${f('step')} data-num value="${a.step ?? 5}">` : `<div class="note">${t('Cada clique do knob é um passo.')}</div>`);
}
DEFAULTS.rotate = () => ({ type: 'rotate', left: null, right: null });
fields = (a, path) => {
  if (isN4() && a) {
    if (a.type === 'rotate') return rotateFields(a, path);
    if (a.type === 'slider' && sel !== null && n4Ctl(sel).kind === 'dial') return knobSliderFields(a, path);
  }
  return base.fields(a, path);
};
resolveApps = (a) => {
  if (!a || a.type !== 'rotate') return base.resolveApps(a);
  const out = { ...a }; if (out.mode === 'sides') delete out.mode;
  for (const [k] of SIDES) if (k in out) out[k] = resolveApps(out[k]) || null;
  return out;
};
fitCheck = () => { if (isN4() && sel !== null && n4Ctl(sel).kind !== 'key') { const el = $('fit'); if (el) el.textContent = ''; return; } base.fitCheck(); };

// ----- painel de configuração
const TYPES_DIAL = () => ({ none: 'Nada', slider: 'Controle deslizante', rotate: 'Ação ao girar', plugin: 'Plugins de Terceiros' });
const typesFor = (role) => Object.fromEntries(Object.entries(TYPES).filter(([k]) => accepts({ type: k === 'goto' ? 'page' : k, controllers: ['Keypad'] }, role) || k === 'none'));
panelCtx = () => {
  const cx = base.panelCtx(); if (!isN4()) return cx;
  const c = n4Ctl(sel), b = page().buttons[sel];
  const box = c.kind === 'zone' ? st.layout.zones : st.layout.keys;
  return { ...cx, where: ctlName(sel), types: { ...typesFor(c.kind), ...(b.action && !accepts({ type: b.action.type }, c.kind) ? { [typeKey(b.action)]: TYPES[typeKey(b.action)] || b.action.type } : {}) }, w: box.w, h: box.h,
    hold: c.kind !== 'zone', holdNote: t('Segurar a tecla por cerca de meio segundo executa esta ação no lugar da normal.'),
    empty: c.kind === 'zone' ? t('{name} vazio: mostra o estado do knob {n}, e tocar nele faz o mesmo que apertar o knob. Arraste uma ação para transformá-lo num botão.', { name: ctlName(sel), n: c.i + 1 }) : t('{name} vazia. Arraste uma ação da lista ao lado para ela, ou dê duplo clique numa ação.', { name: ctlName(sel) }) };
};
emptyPanel = () => { base.emptyPanel(); if (isN4()) { document.querySelector('#panel .empty').textContent = t('Selecione uma tecla, um trecho da faixa ou um knob para configurar, ou arraste uma ação da lista ao lado.'); syncLib(); } };
function controlPanel() {   // knobs e deslizar: não têm imagem própria
  const p = page(), c = n4Ctl(sel), a = draft.action, knob = c.kind !== 'swipe', role = roleOf(sel), tab = knob ? knobTab : 'swipe', hold = tab === 'hold';
  const dial = knob ? p.buttons[st.ctl.dial + c.i] : null, pluginDial = !!(dial && dial.action && dial.action.type === 'plugin');
  const types = role === 'dial' ? TYPES_DIAL() : typesFor(role);
  if (tab === 'press' && pluginDial) delete types.plugin;   // o plugin do giro já cuida do aperto
  if (!hold && a && !types[typeKey(a)]) types[typeKey(a)] = TYPES[typeKey(a)] || a.type;
  const select = (path, map, val) => `<select data-type="${path}">${opts(map, typeKey(val))}</select>`;
  let body;
  if (tab === 'turn') body = `<div class="titlerow"><label for="f_label">${t('Nome do knob:')}</label><input type="text" id="f_label" maxlength="30" value="${esc(draft.label || '')}" placeholder="${t('Aparece na faixa, acima do knob')}"></div>
    <label>${t('Cor do LED')}</label><div class="row"><input type="color" id="f_color" value="${draft.color || '#19d9c8'}"><label class="chk" style="margin:0"><input type="checkbox" id="f_auto" ${draft.color ? '' : 'checked'}> ${t('automática')}</label></div>
    <label>${t('Ícone na faixa')}</label><div class="row"><button id="b_up">${t('Enviar imagem ou GIF…')}</button><button id="b_ic">${t('Escolher um ícone…')}</button>${p.buttons[sel].image ? `<button id="b_rmimg">${t('Voltar ao ícone')}</button>` : ''}<input type="file" id="f_file" accept="image/*" hidden></div>
    <label>${t('Ao girar o knob')}</label>${select('action', types, a)}<div id="fields">${fields(a, 'action')}</div>`;
  else if (hold) body = `<label>${t('Ao segurar o knob apertado')}</label><div class="note">${t('Segurar por cerca de meio segundo executa esta ação no lugar da de apertar.')}</div>${select('alt', TYPES_HOLD, draft.alt)}<div id="fields_alt">${fields(draft.alt, 'alt')}</div>`;
  else body = `<label>${tab === 'swipe' ? t('Ao deslizar o dedo na faixa') : t('Ao apertar o knob')}</label>${pluginDial && tab === 'press' && !a ? `<div class="note">${t('O knob está com um plugin: o aperto é tratado por ele. Escolha uma ação aqui só se quiser outra coisa.')}</div>` : ''}${select('action', types, a)}<div id="fields">${fields(a, 'action')}</div>${tab === 'swipe' && !a ? `<div class="note">${c.i ? t('Vazio: volta à página anterior.') : t('Vazio: vai à próxima página.')}</div>` : ''}`;
  const tabs = knob ? `<div class="n4tabs">${[['turn', t('Girar')], ['press', t('Apertar')], ['hold', t('Segurar')]].map(([k, v]) => `<button type="button" class="tab2 ${tab === k ? 'on' : ''}" data-k="${k}">${v}</button>`).join('')}</div>` : '';
  const tests = tab === 'turn' ? `<button data-test="-1">${t('Testar esquerda')}</button><button data-test="1">${t('Testar direita')}</button>` : hold ? '' : `<button data-test="">${t('Testar')}</button>`;
  $('panel').innerHTML = `<div class="cfg-head"><span>${esc(ctlName(sel))} <small>· ${esc(p.name)}</small></span><button class="icon" id="b_clear" title="${knob ? t('Limpar o knob') : t('Limpar')} (Delete)">${IC.trash}</button></div>
    ${tabs}<div class="n4cfg">${body}<div class="row" style="margin-top:20px"><button class="primary" id="b_save">${t('Salvar')}</button>${tests}</div><div class="msg" id="msg"></div></div>`;
  bindFields(); bindStruct(); bindPlugin(); bindFolder(); bindHome();
  if ($('b_up')) {
    const at = sel, done = async (text) => { await load(); drawPanel(); msg(text, 'ok'); };
    $('b_up').onclick = () => $('f_file').click(); $('b_ic').onclick = () => openIconPicker(at, () => done(t('Ícone aplicado.')));
    $('f_file').onchange = (e) => base.uploadImage(at, e.target.files[0]);
    if ($('b_rmimg')) $('b_rmimg').onclick = async () => { const r = await save({ clearImage: true }); if (r.erro) return msg(r.erro, 'bad'); drawPanel(); msg(t('Voltou ao ícone.'), 'ok'); };
  }
  const det = $('n4hold'); if (det) det.ontoggle = () => { holdOpen = det.open; };
  if ($('f_label')) $('f_label').oninput = () => { draft.label = $('f_label').value; };
  if ($('f_color')) { $('f_color').oninput = () => { $('f_auto').checked = false; draft.color = $('f_color').value; }; $('f_auto').onchange = () => { draft.color = $('f_auto').checked ? null : $('f_color').value; }; }
  document.querySelectorAll('.n4tabs button').forEach((el) => el.onclick = () => { knobTab = el.dataset.k; base.selectButton(knobTab === 'turn' ? st.ctl.dial + c.i : st.ctl.dialPress + c.i); });
  $('b_save').onclick = async () => { const r = await save(); if (!r.erro) drawPanel(); msg(r.erro || t('Salvo.'), r.erro ? 'bad' : 'ok'); };
  document.querySelectorAll('[data-test]').forEach((el) => el.onclick = async () => {
    const at = sel, r0 = await save(); if (r0.erro) return msg(r0.erro, 'bad');
    const r = await api(`/api/test/${p.id}/${at}${el.dataset.test ? '?turn=' + el.dataset.test : ''}`, { method: 'POST' }); await load();
    msg(r.ok ? t('Executado.') + (r.msg && r.msg !== 'ok' ? ' ' + r.msg : '') : t('Não executou:') + ' ' + r.msg, r.ok ? 'ok' : 'bad');
  });
  $('b_clear').onclick = async () => {   // knob: limpa o giro, o aperto e o segurar
    if (knob && !confirm(t('Limpar o giro, o aperto e o segurar deste knob nesta página?'))) return;
    for (const slot of knob ? [st.ctl.dial + c.i, st.ctl.dialPress + c.i] : [sel]) {
      const r = await api(`/api/button/${p.id}/${slot}`, j('PUT', { label: '', labelPos: null, color: null, action: null, alt: null, clearImage: true })); if (r.erro) return toast(r.erro);
    }
    await load(); selectButton(sel); toast(t('Limpo.'));
  };
}
drawPanel = () => {
  if (!isN4()) return base.drawPanel();
  if (sel !== null && draft && !['key', 'zone'].includes(n4Ctl(sel).kind)) controlPanel(); else base.drawPanel();
  syncLib();
};

// ----- blocos prontos (só 1x1) e menu de página nova
drawTileBar = () => {
  if (!isN4()) return base.drawTileBar();
  const bar = $('tilebar'), p = page(), b = sel === null ? null : p.buttons[sel];
  if (!b || p.dock || n4Ctl(sel).kind !== 'key' || filled(b) || !BLK || !BLK.blocks.length) { bar.innerHTML = ''; return; }
  bar.innerHTML = `<span>${t('Bloco pronto:')}</span> <select id="tb_block">${BLK.blocks.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select><button id="tb_ins">${t('Inserir')}</button>`;
  $('tb_ins').onclick = async () => { const at = sel, r = await api(`/api/block/${p.id}/${at}`, j('POST', { id: $('tb_block').value })); if (r.erro) return toast(r.erro); await load(); selectButton(at); toast(t('Bloco inserido.')); };
};
openNewMenu = () => { base.openNewMenu(); if (!isN4()) return; const h = document.querySelector('#newmenu small'); if (h && BLK && BLK.templates.length) h.textContent = t('Modelos'); };

// ----- configurações: aba do aparelho
const N4_STATE = { connected: 'Conectado', searching: 'Procurando o N4…', off: 'Desligado', busy: 'N4 ocupado por outro programa', unavailable: 'USB indisponível' };
let lastN4 = null;
function n4StateHtml(s) {
  if (!s) return '';
  return `<span class="dot ${s.state === 'connected' ? 'on' : s.state === 'searching' || s.state === 'busy' ? 'warn' : ''}"></span> <b>${t(N4_STATE[s.state] || s.state)}</b>`
    + (s.state === 'connected' ? ` <small>${esc([s.serial, s.firmware && 'fw ' + s.firmware].filter(Boolean).join(' · '))}</small>` : '')
    + (s.state === 'busy' ? `<div class="note">${t('Feche o aplicativo oficial (Stream Dock ou Ulanzi Studio): só um programa por vez pode usar o aparelho.')}</div>` : '')
    + (s.error ? `<div class="note">${esc(s.error)}</div>` : '');
}
drawGridBar = () => {
  if (!isN4()) return base.drawGridBar();
  const L = st.limits, range = (k, id, label, min, max, unit) => `<label class="n4range">${label} <input type="range" id="${id}" min="${min}" max="${max}" value="${st[k]}"> <span id="${id}v">${st[k]}${unit}</span></label>`;
  const sleeps = [...new Set([0, 1, 5, 10, 30, 60, st.sleepMin])].sort((a, b) => a - b);
  $('gridbar').innerHTML = `<label>${t('Idioma')} <select id="g_lang">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${k === LANG ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    <div id="n4_state" style="width:100%">${n4StateHtml(lastN4)}</div>
    <label class="chk" style="margin:0;width:100%"><input type="checkbox" id="n4_on" ${lastN4 && lastN4.enabled ? 'checked' : ''}> ${t('usar o MiraBox N4 Pro (conexão USB)')}</label>
    ${range('brightness', 'n4_bl', t('Brilho da tela'), 10, 100, '%')}${range('led', 'n4_led', t('Brilho dos LEDs'), 0, 100, '%')}
    <label>${t('Apagar a tela após')} <select id="n4_sleep">${sleeps.map((m) => `<option value="${m}" ${m === st.sleepMin ? 'selected' : ''}>${m ? t('{n} min sem uso', { n: m }) : t('nunca')}</option>`).join('')}</select></label>
    <label>${t('Fonte do título')} <select id="g_font">${Array.from({ length: L.font[1] - L.font[0] + 1 }, (_, k) => L.font[0] + k).map((v) => `<option ${v === st.geom.font ? 'selected' : ''}>${v}</option>`).join('')}</select> px</label>
    <label>${t('Barra fixa')} <select id="g_dock" title="${t('Uma linha ou coluna que aparece em todas as páginas (navegação, volume...). Os botões da página nessa área ficam guardados.')}">${Object.entries({ off: 'Desligada', bottom: 'Embaixo', top: 'Em cima', left: 'À esquerda', right: 'À direita' }).map(([k, v]) => `<option value="${k}" ${(cfg.dock ? cfg.dock.pos : 'off') === k ? 'selected' : ''}>${t(v)}</option>`).join('')}</select></label>
    ${cfg.dock ? `<button id="g_dock_edit">${t('Editar barra fixa')}</button>` : ''}`;
  $('g_lang').onchange = async () => { const r = await api('/api/settings', j('PUT', { lang: $('g_lang').value })); if (r.erro) return alert(r.erro); location.reload(); };
  $('n4_on').onchange = async () => { const r = await api('/api/n4', j('POST', { enabled: $('n4_on').checked })); if (r.erro) return toast(r.erro); lastN4 = r; status(); };
  const display = async (patch) => { const r = await api('/api/n4/display', j('POST', patch)); if (r.erro) return toast(r.erro); Object.assign(st, patch); };
  for (const [id, k] of [['n4_bl', 'brightness'], ['n4_led', 'led']]) { $(id).oninput = () => { $(id + 'v').textContent = $(id).value + '%'; }; $(id).onchange = () => display({ [k]: +$(id).value }); }
  $('n4_sleep').onchange = () => display({ sleepMin: +$('n4_sleep').value });
  $('g_font').onchange = async () => { const r = await api('/api/settings', j('PUT', { font: +$('g_font').value })); if (r.erro) return alert(r.erro); await load(); };
  $('g_dock').onchange = async () => { const r = await api('/api/dock', j('PUT', { pos: $('g_dock').value })); if (r.erro) return alert(r.erro); sel = null; if (cfg.pages.find((x) => x.id === pg && x.dock)) pg = topOf(live); await load(); drawPanel(); };
  if ($('g_dock_edit')) $('g_dock_edit').onclick = () => { if (dockPage()) { closeSettings(); goPage(dockPage().id); } };
};
setTab = (tab) => base.setTab(DEV !== 'esp' && tab === 'auto' ? 'board' : tab);
drawProfilesPane = async () => {
  await base.drawProfilesPane(); if (!isN4()) return;
  const note = document.querySelector('#set_profiles h3 + .note'); if (note) note.textContent = t('Os perfis do N4 são separados dos da placa ESP: cada um tem as suas páginas.');
  document.querySelectorAll('#set_profiles [data-pu]').forEach((b) => { b.textContent = t('Usar'); });
  if ($('pf_new')) $('pf_new').textContent = t('Criar e usar');
};
drawStatus = (s) => {
  if (!isN4()) return base.drawStatus(s);
  lastN4 = s.n4;
  const state = s.n4.state;
  $('dot').className = 'dot' + (state === 'connected' ? ' on' : state === 'searching' || state === 'busy' ? ' warn' : '');
  $('board').textContent = t(N4_STATE[state] || state);
  const info = n4StateHtml(s.n4); if ($('boardinfo').dataset.n4 !== info) { $('boardinfo').dataset.n4 = info; $('boardinfo').innerHTML = info; }
  const box = $('n4_state'); if (box && box.dataset.n4 !== info) { box.dataset.n4 = info; box.innerHTML = info; $('n4_on').checked = s.n4.enabled; }
};

// ----- troca de aparelho
const brandName = () => { const d = devices.find((x) => x.id === DEV); return DEV !== 'esp' && d ? d.name : 'Stream Deck'; };
function chrome() {   // textos e itens que mudam conforme o aparelho (esp, ou um ligado por USB ao computador: n4, d200)
  const usb = DEV !== 'esp';
  for (const id of ['n4', 'd200']) document.body.classList.toggle('dev-' + id, DEV === id);
  document.querySelector('.device .brand').textContent = brandName();
  $('pairbtn').parentElement.hidden = usb; delete $('boardinfo').dataset.n4; delete $('boardinfo').dataset.d200;
  document.querySelector('.tab2[data-tab="auto"]').hidden = usb;
  const tab = document.querySelector('.tab2[data-tab="board"]'); tab.dataset.src = usb ? 'Aparelho e tela' : 'Placa e tela'; tab.textContent = t(tab.dataset.src);
}
// Só aparece no seletor o aparelho ligado, com sinal recente, ou com coisa montada pelo usuário (ver /api/devices). `pinned`: o que o usuário pediu para abrir mesmo sem nada disso
const visible = (d) => d.connected || d.present || d.configured || d.id === pinned;
function drawSwitch() {
  const box = $('devsw'), shown = devices.filter((d) => visible(d) || (d.id === DEV && editing()));
  box.hidden = shown.length < 2 && (!shown.length || shown[0].id === DEV);   // um só (e é o aberto): não há o que escolher
  const html = shown.map((d) => `<button type="button" class="${d.id === DEV ? 'on' : ''}" data-dev="${d.id}"><i class="${d.connected ? 'ok' : ''}"></i>${esc(d.id === 'n4' ? 'N4 Pro' : d.id === 'd200' ? d.name.replace('Ulanzi ', '') : 'ESP')}</button>`).join('');
  if (box.dataset.h !== html) { box.dataset.h = html; box.innerHTML = html; box.querySelectorAll('[data-dev]').forEach((b) => b.onclick = () => { pinned = null; setDevice(b.dataset.dev, true); }); }
  const esp = devices.find((d) => d.id === 'esp');
  $('nodev').hidden = !esp || devices.some((d) => d.connected || d.present || d.configured);
  $('espadd').hidden = DEV === 'esp' || !esp || visible(esp);   // com a ESP fora do seletor, este é o caminho até o pareamento
}
async function fetchDevices() {   // sem o ?dev= de propósito (a lista vale para os dois)
  try { const r = await fetch('/api/devices'); if (r.ok) devices = await r.json(); } catch { /* servidor parado */ }
}
// há algo em andamento que a troca automática de aparelho atropelaria?
const editing = () => !!(pending || draftDirty() || rectSel || document.body.matches('.dragging') || document.querySelector('.modal-back:not([hidden]), #bg_crop, .pop:not([hidden]), .picker'));
async function setDevice(id, remember) {   // remember: escolha do usuário (a troca automática não apaga a preferência)
  if (remember) localStorage.setItem('deck-dev', id);
  if (id === DEV || switching) return;
  switching = true; document.body.classList.add('switching');   // sem cliques enquanto a tela mostra o aparelho antigo
  try {
    DEV = id;
    sel = null; pg = null; draft = null; pending = false; rectSel = null; menuFor = null; appNav = null; lastRev = null; BLK = null; pv = {}; lastN4 = null; knobTab = 'turn'; libAll = false; lastClick = { i: -1, t: 0 };
    for (const m of ['pagemenu', 'newmenu', 'statusmenu']) $(m).hidden = true;
    $('grid').className = 'grid'; $('grid').removeAttribute('style'); $('tilebar').innerHTML = '';
    chrome(); await load(); emptyPanel(); libKey = ''; drawLib(); await status(); drawSwitch();
    if (!$('settings').hidden) setTab('board');
  } finally { switching = false; document.body.classList.remove('switching'); }
}
/** O aparelho a abrir quando o aberto não está no seletor: um ligado, senão um visível. */
const fallback = () => devices.find((d) => d.connected) || devices.find(visible);
async function followDevices() {
  const before = devices.find((d) => d.id === DEV);
  await fetchDevices();
  const esp = devices.find((d) => d.id === 'esp'), pairing = !!(esp && esp.pairing);
  const cur = devices.find((d) => d.id === DEV);
  if (cur && before && before.id === cur.id && before.configured && !cur.configured) pinned = DEV;   // apagou o que tinha montado no aparelho aberto: não sai dele no meio do trabalho
  // pareamento aberto por fora (menu do ícone do app): mostra a placa. Com algo sendo editado, espera e tenta de novo
  if (!pairing || DEV === 'esp') pairingSeen = pairing;
  const asked = pairing && !pairingSeen;
  const other = cur && visible(cur) ? null : fallback();
  if (asked && !editing()) { pairingSeen = true; await setDevice('esp'); }
  else if (!cur && devices.length) await setDevice('esp');
  else if (other && !editing()) await setDevice(other.id);
  drawSwitch(); document.querySelector('.device .brand').textContent = brandName();
}
async function pairEsp() { pinned = 'esp'; await setDevice('esp'); await api('/api/pairing/start', j('POST')); pairingSeen = true; await fetchDevices(); drawSwitch(); $('statusmenu').hidden = false; status(); }
initDevices = async () => {
  await fetchDevices();
  const want = localStorage.getItem('deck-dev'), asking = devices.find((d) => d.id === 'esp' && d.pairing);   // janela aberta pelo "Parear a placa" do menu do app: já abre na placa
  const first = asking || devices.find((d) => d.id === want && visible(d)) || fallback();
  if (first) DEV = first.id;
  pairingSeen = !!asking;
  $('nodev_pair').onclick = (e) => { e.stopPropagation(); pairEsp(); }; $('espadd_b').onclick = (e) => { e.stopPropagation(); pairEsp(); };
  chrome(); drawSwitch();
  setInterval(followDevices, 3000);
};
// soltar fora de um alvo (ou numa tela que sumiu no meio) não pode deixar a página em "modo arrastar"
document.addEventListener('drop', () => { if (isN4()) dragEnd(); });
