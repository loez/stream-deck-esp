// Carrossel: um botão que alterna entre 2 a 8 widgets, monitores ou plugins. Carregado depois de n4.js/d200.js: envolve o painel, o arrastar e o salvar deles.
// Rascunho de um carrossel: draft.action/draft.label são os do item SELECIONADO (os campos de sempre continuam valendo); draft.items guarda a lista e draft.at o índice.
const CAR_MAX = 8, CAR_OK = ['widget', 'resources', 'plugin'];
const carBase = { selectButton, drawPanel, dropOn, save, bindPlugin, uploadImage };
const carClone = (x) => JSON.parse(JSON.stringify(x));
const carSlot = () => !isN4() || ['key', 'zone'].includes(n4Ctl(sel).kind);
const carButton = () => (sel === null || !cfg ? null : page().buttons[sel]);
const carIds = (b) => [b.action, ...((b.car && b.car.extra) || []).map((x) => x.action)].filter((a) => a && a.type === 'plugin' && a.actionid).map((a) => a.actionid);
/** O item tem configuração de plugin GRAVADA? Lê do servidor: a tela do plugin grava sem a página ficar sabendo (o rascunho fica velho). */
async function carConfigured(a) {
  if (!a || a.type !== 'plugin') return false;
  const c = await api('/api/config');
  return c.pages.some((pg) => pg.buttons.some((b) => [b.action, ...((b.car && b.car.extra) || []).map((x) => x.action)].some((x) => x && x.actionid === a.actionid && x.settings && Object.keys(x.settings).length > 0)));
}
const carName = (a) => (!a ? t('Botão vazio') : a.type === 'plugin' ? actionTitle(a) : derive(a));
function carFlush() { if (draft && draft.items) draft.items[draft.at] = { action: draft.action, label: draft.label }; }
function carPick(k) { carFlush(); draft.at = Math.max(0, Math.min(k, draft.items.length - 1)); draft.action = draft.items[draft.at].action; draft.label = draft.items[draft.at].label; }
function carDraft(b, at) {
  const items = carClone([{ action: b.action, label: b.label }, ...b.car.extra]), k = Math.max(0, Math.min(at, items.length - 1));
  draft = { labelPos: b.labelPos, titleColor: b.titleColor, titleSize: b.titleSize, color: b.color, alt: null, items, at: k, action: items[k].action, label: items[k].label, sw: b.car.switch, every: b.car.every || null, drop: [] };
}
const carSig = (items, sw, every, pos, color, tc, ts) => JSON.stringify([items.map((x) => [x.action, x.label || '']), sw, every || null, pos || null, color || null, tc || null, ts || null]);

// ----- estado do item: o que impede de funcionar (um item assim é pulado na troca e continua guardado)
function carState(a) {
  if (!a || a.type !== 'plugin') return '';
  if (!pluginsInfo.enabled) return t('Os plugins estão desativados neste servidor.');
  const p = pluginsInfo.plugins.find((x) => x.uuid === a.plugin);
  if (!p) return t('Não instalado: instale de novo ou remova o item');
  if (!p.supported) return t('Não suportado: {why}', { why: p.why });
  if (p.failed) return t('O plugin falhou ao iniciar');
  return p.running && !p.ready ? t('Plugin iniciando…') : '';
}

selectButton = (i) => {
  const b = page().buttons[i];
  if (!b || !b.car) return carBase.selectButton(i);
  sel = i; pending = false; rectSel = null;   // sem desenhar o painel comum antes: ele pediria a tela de configuração do item visível, que podia chegar por cima da do item selecionado
  carDraft(b, carAt[`${page().id}:${sel}`] || 0); drawGrid(); drawPanel();
};
draftDirty = ((base) => () => {
  if (!draft || !draft.items) return base();
  const b = carButton(); if (!b || !b.car) return false;
  carFlush();
  return carSig(draft.items, draft.sw, draft.every, draft.labelPos, draft.color, draft.titleColor, draft.titleSize) !== carSig([{ action: b.action, label: b.label }, ...b.car.extra], b.car.switch, b.car.every, b.labelPos, b.color, b.titleColor, b.titleSize);
})(draftDirty);

save = async (extra) => {
  if (!draft || !draft.items) {   // botão comum que substitui um carrossel (ação que não entra nele): o pedido diz quais itens podem sumir
    const gone = draft && draft.replaceCar, r = await carBase.save(gone ? { car: null, drop: gone, ...extra } : extra);
    if (gone && !r.erro) delete draft.replaceCar;
    return r;
  }
  carFlush();
  const p = page(), at = sel, items = draft.items, first = items[0], keep = draft.action;
  const item = (x) => ({ action: resolveApps(x.action), label: (x.label || '').trim() });
  const body = Object.assign({ ...item(first), labelPos: draft.labelPos || null, titleColor: draft.titleColor || null, titleSize: draft.titleSize || null, color: draft.color, alt: null, car: items.length > 1 ? { extra: items.slice(1).map(item), switch: draft.sw, every: draft.every || null } : null, drop: draft.drop }, extra);
  const r = await api(`/api/button/${p.id}/${at}`, j('PUT', body));
  await load();
  if (sel !== at || page().id !== p.id) return r;
  const b = carButton();
  if (r.erro) return r;
  pending = false;
  if (b.car) { const id = keep && keep.actionid, k = id ? [b.action, ...b.car.extra.map((x) => x.action)].findIndex((a) => a.actionid === id) : draft.at; carDraft(b, k < 0 ? draft.at : k); }
  else carBase.selectButton(at);
  return r;
};

// ----- acrescentar, trocar de lugar e tirar itens (mudanças de estrutura são salvas na hora)
function carLibAction(data) {
  if (data.startsWith('plug:')) return { type: 'plugin' };
  const [, g, i] = data.split(':'), it = LIB[+g] && LIB[+g].items[+i]; return it ? it.act() : null;
}
async function carAdd(data) {
  const at = sel, p = page(); let b = carButton(); if (!b || !b.action) return;
  const act = carLibAction(data); if (!act || !CAR_OK.includes(act.type)) return msg(t('No carrossel entram só widgets, monitores e plugins.'), 'bad');
  if (isN4() && !accepts(infoOf(data), roleOf(at))) return toast(t('Esta ação não pode ser usada em {name}.', { name: ctlName(at) }));
  if (1 + (b.car ? b.car.extra.length : 0) >= CAR_MAX) return toast(t('O carrossel já tem 8 itens.'));
  if (!b.car && b.alt && !confirm(t('O carrossel não tem ação de segurar: a ação “Ao segurar” deste botão será apagada. Continuar?'))) return;
  if (draftDirty()) { const r = await save(); if (r.erro) return msg(r.erro, 'bad'); b = carButton(); }
  if (sel !== at || !b.action || !CAR_OK.includes(b.action.type)) return;
  if (act.type === 'plugin') {
    const [plugin, action] = data.slice(5).split('|'), r = await api(`/api/button/${p.id}/${at}/plugin`, j('POST', { plugin, action, append: true }));
    if (r.erro) return msg(r.erro, 'bad');
    await load(); if (sel !== at) return; const nb = carButton(); carDraft(nb, r.item); drawPanel();
    return msg(t('{name} adicionado ao carrossel (item {n}).', { name: carName(draft.action), n: r.item + 1 }), 'ok');
  }
  if (!draft.items) {
    if (!b.car) draft = { labelPos: b.labelPos, titleColor: b.titleColor, titleSize: b.titleSize, color: b.color, alt: null, items: [{ action: carClone(b.action), label: b.label }], at: 0, action: carClone(b.action), label: b.label, sw: 'tap', every: null, drop: [] };
    else carDraft(b, 0);
  }
  carFlush(); draft.items.push({ action: act, label: '' }); carPick(draft.items.length - 1);
  const n = draft.items.length, r = await save(); drawPanel();
  if (r.erro) { selectButton(at); return msg(r.erro, 'bad'); }
  msg(t('{name} adicionado ao carrossel (item {n}).', { name: carName(act), n }), 'ok');
}
async function carMove(from, to) {
  if (from === to || to < 0 || to >= draft.items.length) return;
  carFlush(); const cur = draft.items[draft.at], [x] = draft.items.splice(from, 1); draft.items.splice(to, 0, x);
  draft.at = draft.items.indexOf(cur); draft.action = cur.action; draft.label = cur.label;
  const r = await save(); drawPanel(); if (r.erro) msg(r.erro, 'bad'); else { const row = document.querySelector(`.car-row[data-k="${to}"]`); if (row) row.focus(); }
}
async function carRemove(k) {
  const owner = draft; carFlush(); const x = draft.items[k], a = x.action, plug = a.type === 'plugin';
  if (await carConfigured(a) && !confirm(t('Remover “{name}” do carrossel? A configuração do plugin neste item é apagada.', { name: carName(a) }))) return;
  if (draft !== owner || draft.items[k] !== x) return;   // a seleção mudou enquanto a resposta vinha
  if (plug) draft.drop.push(a.actionid);
  draft.items.splice(k, 1);
  const next = Math.min(draft.at > k ? draft.at - 1 : draft.at, draft.items.length - 1);
  draft.at = next; draft.action = draft.items[next].action; draft.label = draft.items[next].label;
  const r = await save(); drawPanel(); if (r.erro) { selectButton(sel); msg(r.erro, 'bad'); }
}

dropOn = async (slot, data) => {
  if (data.startsWith('cell:')) return carBase.dropOn(slot, data);
  const b = page().buttons[slot]; if (!b || !b.car) return carBase.dropOn(slot, data);
  document.body.classList.remove('lib-open');
  const act = carLibAction(data); if (!act) return;
  if (sel !== slot) selectButton(slot);
  if (CAR_OK.includes(act.type)) return carAdd(data);
  if (isN4() && !accepts(infoOf(data), roleOf(slot))) return toast(t('Esta ação não pode ser usada em {name}.', { name: ctlName(slot) }));
  const [, g, i] = data.split(':'), it = LIB[+g].items[+i], n = b.car.extra.length + 1;
  if (!confirm(t('Substituir o carrossel?') + '\n\n' + t('“{a}” não entra no carrossel. Substituir apaga os {n} itens e a configuração dos plugins deles. Para alternar atalhos e apps, use “Várias ações (Alternar)”.', { a: t(it.name), n }))) return;
  draft = { label: b.label, labelPos: b.labelPos, titleColor: b.titleColor, titleSize: b.titleSize, color: b.color, action: act, alt: null, replaceCar: carIds(b) };   // nada é apagado antes de salvar
  if (it.ready) { const r = await save(); drawPanel(); return msg(r.erro || t('Ação aplicada. A placa atualiza em instantes.'), r.erro ? 'bad' : 'ok'); }
  pending = true; drawGrid(); drawPanel(); msg(t('Preencha os campos e clique em Salvar.'), '');
};
uploadImage = (slot, file) => { const b = page().buttons[slot]; return b && b.car ? toast(t('No carrossel não há imagem, ícone nem cor próprios: cada item desenha a sua tela.')) : carBase.uploadImage(slot, file); };

// ----- tela de configuração do plugin do item selecionado
bindPlugin = async () => {
  if (!draft || !draft.items) return carBase.bindPlugin();
  const choose = $('plugin_sel'); if (!choose) return;
  const p = page(), at = sel, k = draft.at, a = draft.action, same = () => sel === at && page().id === p.id && draft && draft.action === a;
  choose.onchange = async () => {
    if (!choose.value) return;
    const [plugin, action] = choose.value.split('|');
    if (await carConfigured(a) && !confirm(t('Trocar a ação apaga a configuração do plugin neste item. Continuar?'))) return bindPlugin();
    if (!same()) return;
    const r = await api(`/api/button/${p.id}/${at}/plugin`, j('POST', { plugin, action, item: k }));
    if (r.erro) return msg(r.erro, 'bad');
    await load(); if (!same()) return; carDraft(carButton(), r.item); drawPanel(); msg(t('Plugin atribuído. Configure abaixo.'), 'ok');
  };
  if (!a.actionid) return;
  const r = await api(`/api/button/${p.id}/${at}/plugin?item=${encodeURIComponent(a.actionid)}`);
  if (!same() || !$('plugin_pi')) return;   // a seleção mudou enquanto a resposta vinha
  $('plugin_pi').innerHTML = r.pi ? `<label>${esc(r.pi.plugin)} · ${esc(r.pi.action)} · ${t('item {n}', { n: k + 1 })}</label><iframe src="${r.pi.url}" title="${t('Configuração do plugin')}"></iframe>` : `<div class="note">${carState(a) || t('Este plugin não tem tela de configuração.')}</div>`;
};

// ----- painel
function carMenu(box) {
  if (!box.hidden) { box.hidden = true; return; }
  const ok = (data) => !isN4() || accepts(infoOf(data), roleOf(sel)), groups = [];
  LIB.forEach((g, gi) => {
    const items = g.items.map((it, ii) => ({ data: `lib:${gi}:${ii}`, name: t(it.name), act: it.act })).filter((x) => CAR_OK.includes(x.act().type) && ok(x.data));
    if (items.length) groups.push({ name: items.every((x) => x.act().type === 'widget') ? t('Widgets') : t(g.name), items });
  });
  const plugins = (pluginsInfo.plugins || []).filter((p) => p.supported);
  for (const p of plugins) { const items = p.actions.filter(pluginActionFits).map((x) => ({ data: `plug:${p.uuid}|${x.uuid}`, name: x.name })).filter((x) => ok(x.data)); if (items.length) groups.push({ name: p.name, items }); }
  box.innerHTML = groups.map((g) => `<b>${esc(g.name)}</b>` + g.items.map((x) => `<button type="button" data-add-car="${esc(x.data)}">${esc(x.name)}</button>`).join('')).join('')
    + (pluginsInfo.enabled && !plugins.length ? `<button type="button" data-get-plugin>${t('Instalar plugin…')}</button>` : '');
  box.hidden = false;
  box.querySelectorAll('[data-add-car]').forEach((el) => el.onclick = () => { box.hidden = true; carAdd(el.dataset.addCar); });
  const inst = box.querySelector('[data-get-plugin]'); if (inst) inst.onclick = () => openSettings('plugins');
}
const carAddHtml = () => `<div class="row"><button type="button" id="car_add">${t('+ Adicionar item')}</button><span class="note" style="margin:0">${t('ou arraste da biblioteca para a lista')}</span></div><div class="car-menu" id="car_menu" hidden></div>`;
function carBindAdd(zone) {
  $('car_add').onclick = () => carMenu($('car_menu'));
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('over'); };
  zone.ondrop = (e) => {
    e.preventDefault(); zone.classList.remove('over'); document.body.classList.remove('dragging', 'lib-peek');
    const d = e.dataTransfer.getData('text/plain');
    if (d.startsWith('car:')) { const row = e.target.closest('.car-row'); if (row) carMove(+d.slice(4), +row.dataset.k); } else if (d.startsWith('lib:') || d.startsWith('plug:')) carAdd(d);
  };
}
/** Botão comum com widget, monitor ou plugin: oferece criar o carrossel. */
function carOffer() {
  const b = carButton(), a = b && b.action;
  if (!a || !draft.action || draft.action.type !== a.type || !CAR_OK.includes(a.type) || (a.type === 'plugin' && !a.actionid) || !carSlot() || !$('b_save')) return;
  const box = document.createElement('div'); box.id = 'car_offer';
  box.innerHTML = `<label style="margin-top:16px">${t('Carrossel (opcional)')}</label><div class="note">${t('Alterne este botão entre 2 a 8 widgets, monitores ou plugins, sem gastar outra tecla.')}</div><div class="car-drop" id="car_zone">${t('Arraste aqui um widget, monitor ou plugin da biblioteca')}</div>${carAddHtml()}`;
  $('b_save').parentElement.before(box);
  carBindAdd($('car_zone'));
}
async function carClear() {
  const p = page(), at = sel, sb = carButton(); if (!sb.car || !confirm(t('Limpar o botão e os {n} itens do carrossel?', { n: sb.car.extra.length + 1 }))) return;
  const r = await api(`/api/button/${p.id}/${at}`, j('PUT', { label: '', labelPos: null, color: null, action: null, alt: null, car: null, drop: carIds(sb), clearImage: true, clearBg: true }));
  if (r.erro) return toast(r.erro);
  await load(); selectButton(at); toast(t('Botão limpo.'));
}
function carPanel() {
  const p = page(), b = p.buttons[sel], cx = panelCtx(), a = draft.action, n = draft.items.length, zone = isN4() && n4Ctl(sel).kind === 'zone';
  const url = `${imgUrl(p, sel, b)}&item=${draft.at}&at=${Date.now()}`;
  const gesture = zone ? t('A faixa de toque não tem “segurar”: tocar troca de item e a ação do item não é executada.') : draft.sw === 'tap' ? t('Segurar (cerca de meio segundo) executa a ação do item visível.') : t('Tocar executa a ação do item visível.');
  $('panel').innerHTML = `
    <div class="cfg-head"><span>${t('Carrossel')} <small>· ${esc(p.name)}, ${esc(cx.where)}</small></span><button class="icon" id="b_clear" title="${t('Limpar botão')} (Delete)">${IC.trash}</button></div>
    <div class="cfg-body">
      <div class="cfg-left">
        <div class="tile" style="width:calc(${cx.w} * min(var(--k, 0.95), 1) * 1px);height:calc(${cx.h} * min(var(--k, 0.95), 1) * 1px)"><img src="${url}" alt=""></div>
        <div class="car-nav"><button type="button" id="car_prev">‹</button><span>${t('Item {n} de {m}', { n: draft.at + 1, m: n })}</span><button type="button" id="car_next">›</button></div>
        <div class="row" style="margin-top:10px">${btnBgHtml(b)}</div>
        <div class="note">${t('No carrossel não há imagem, ícone nem cor próprios: cada item desenha a sua tela.')}</div>
      </div>
      <div class="cfg-right">
        <div class="car-list" id="car_list">${draft.items.map((x, k) => `<div class="car-row ${k === draft.at ? 'on' : ''}" data-k="${k}" tabindex="0" draggable="true"><span class="car-h">⋮⋮</span><span class="car-n">${k + 1}</span><span class="car-t">${esc(x.label || carName(x.action))}</span>${carState(x.action) ? `<small title="${esc(carState(x.action))}">${esc(carState(x.action))}</small>` : ''}<button type="button" class="danger" data-car-rm="${k}" title="${t('Remover do carrossel')}">✕</button></div>`).join('')}</div>
        <div class="note">${t('{n} de 8 itens', { n })}</div>
        ${n < CAR_MAX ? carAddHtml() : ''}
        <label style="margin-top:16px">${t('Trocar de item')}</label>
        <select id="car_sw">${opts({ tap: 'Ao tocar', ...(zone ? {} : { hold: 'Ao segurar' }), none: 'Só sozinho (sem gesto)' }, draft.sw)}</select>
        <label class="chk"><input type="checkbox" id="car_auto" ${draft.every ? 'checked' : ''} ${draft.sw === 'none' ? 'disabled' : ''}> ${t('trocar sozinho a cada')} <input type="number" id="car_every" min="5" max="3600" value="${draft.every || 10}" style="width:80px"> ${t('segundos (mín. 5)')}</label>
        <div class="note">${gesture}</div>
        <div class="step">
          ${a.type === 'plugin' ? '' : `<label>${t('Tipo do item')}</label><select id="car_type">${opts({ widget: 'Relógio / Clima', resources: 'Monitor de Recursos' }, a.type)}</select>`}
          <div class="titlerow" style="margin-top:12px"><label for="f_label">${t('Título:')}</label><input type="text" id="f_label" maxlength="30" value="${esc(draft.label || '')}" placeholder="${t('Título deste item (opcional)')}"><select id="f_pos" title="${t('Posição do título')}" aria-label="${t('Posição do título')}">${opts({ bottom: 'Embaixo', top: 'Em cima' }, draft.labelPos || 'bottom')}</select></div>
          ${titleStyleRow()}
          <div class="msg" id="fit"></div>
          <div id="fields">${fields(a, 'action')}</div>
        </div>
        <div class="row" style="margin-top:20px"><button class="primary" id="b_save">${t('Salvar')}</button><button id="b_test">${t('Testar item')}</button></div>
        <div class="msg" id="msg"></div>
      </div>
    </div>`;
  bindFields(); bindStruct(); bindPlugin(); bindHome();
  btnBgBind(sel, cx.w, cx.h, (text) => { drawPanel(); msg(text, 'ok'); });
  const go = (k) => { carPick(k); drawPanel(); }, apply = async () => { const r = await save(); drawPanel(); msg(r.erro || t('Salvo. A placa atualiza em instantes.'), r.erro ? 'bad' : 'ok'); };
  $('car_prev').onclick = () => go((draft.at + n - 1) % n); $('car_next').onclick = () => go((draft.at + 1) % n);
  document.querySelectorAll('.car-row').forEach((row) => {
    const k = +row.dataset.k;
    row.onclick = (e) => { if (!e.target.closest('button')) go(k); };
    row.onkeydown = (e) => {
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); carMove(k, k + (e.key === 'ArrowUp' ? -1 : 1)); }
      else if (e.key === 'Enter') go(k);
      else if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation();   // Delete na lista não limpa o botão
    };
    row.ondragstart = (e) => { e.dataTransfer.setData('text/plain', 'car:' + k); e.dataTransfer.effectAllowed = 'move'; };
  });
  document.querySelectorAll('[data-car-rm]').forEach((el) => el.onclick = () => carRemove(+el.dataset.carRm));
  if (n < CAR_MAX) carBindAdd($('car_list'));
  else { $('car_list').ondragover = (e) => e.preventDefault(); $('car_list').ondrop = (e) => { e.preventDefault(); const d = e.dataTransfer.getData('text/plain'), row = e.target.closest('.car-row'); if (d.startsWith('car:') && row) carMove(+d.slice(4), +row.dataset.k); else toast(t('O carrossel já tem 8 itens.')); }; }
  $('car_sw').onchange = () => { draft.sw = $('car_sw').value; if (draft.sw === 'none' && !draft.every) draft.every = 10; drawPanel(); };
  $('car_auto').onchange = () => { draft.every = $('car_auto').checked ? Math.max(5, +$('car_every').value || 10) : null; };
  $('car_every').oninput = () => { if (draft.every) draft.every = +$('car_every').value || null; };
  if ($('car_type')) $('car_type').onchange = () => { draft.action = $('car_type').value === 'widget' ? { type: 'widget', kind: 'clock' } : { type: 'resources', res: 'all' }; carFlush(); drawPanel(); };
  $('f_label').oninput = () => { draft.label = $('f_label').value; fitCheck(); }; fitCheck();
  $('f_pos').onchange = () => { draft.labelPos = $('f_pos').value === 'top' ? 'top' : undefined; };
  bindTitleStyle();
  $('b_save').onclick = apply;
  $('b_test').onclick = async () => {
    const at = sel, r0 = await save(); if (r0.erro) return msg(r0.erro, 'bad');
    const k = draft.items ? draft.at : 0, r = await api(`/api/test/${p.id}/${at}?item=${k}`, { method: 'POST' }); await load(); drawPanel(); msg(r.ok ? t('Executado.') : t('Não executou:') + ' ' + r.msg, r.ok ? 'ok' : 'bad');
  };
  $('b_clear').onclick = carClear;
}
drawPanel = () => {
  if (sel !== null && draft && draft.items && carSlot()) return carPanel();
  carBase.drawPanel();
  if (sel !== null && draft && draft.replaceCar) { if ($('b_clear')) $('b_clear').onclick = carClear; }   // o botão gravado ainda é um carrossel
  else if (sel !== null && draft && !pending) carOffer();
};
