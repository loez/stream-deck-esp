// Copiar, colar e duplicar botões e páginas (a lógica fica no servidor, copy.ts; aqui só os botões da página). Vem depois dos outros módulos: acrescenta aos painéis e menus já montados.
let clipInfo = null;   // {what: 'button' | 'page', name} do que foi copiado (nunca o conteúdo)
const CP_IC = { copy: svg('<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a1 1 0 011-1h9"/>', 20), paste: svg('<rect x="6" y="5" width="12" height="15" rx="2"/><path d="M9 5V4h6v1M9 11h6M9 15h4"/>', 20), dup: svg('<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a1 1 0 011-1h9M13.5 11v5M11 13.5h5"/>', 20) };
const cpFilled = (b) => !!(b && (b.action || b.alt || b.image || (b.label || '').trim() || b.color || b.bg));

async function copyButtonUi() {
  if (sel === null) return;
  const r = await api('/api/copy', j('POST', { pid: page().id, slot: sel })); if (r.erro) return toast(r.erro);
  clipInfo = r.clip; drawPanel(); toast(t('Botão copiado: escolha o destino e cole (vale em outra página ou aparelho).'));
}
async function pasteButtonUi(replace = false) {
  if (sel === null) return;
  const pid = page().id, at = sel, r = await api('/api/paste', j('POST', { pid, slot: at, replace }));
  if (r.cheio) { if (confirm(t('Substituir o botão? O que está nele (inclusive subpasta e imagem) será apagado.'))) return pasteButtonUi(true); return; }
  if (r.erro) return toast(r.erro);
  await load(); selectButton(at); toast(r.aviso || t('Colado.'));
}
/** Primeira posição livre que este controle aceita (teclas com teclas, zonas com zonas), na mesma página. */
function freeSlot() {
  const p = page(), kind = isN4() ? n4Ctl(sel).kind : 'key';
  if (isN4() && kind !== 'key') { const base = st.ctl[kind]; return [0, 1, 2, 3].map((i) => base + i).find((s) => s !== sel && p.buttons[s] && !cpFilled(p.buttons[s])); }
  const found = [...document.querySelectorAll('#grid [data-i]:not([data-dock])')].map((el) => +el.dataset.i).find((s) => s !== sel && s < 48 && p.buttons[s] && !cpFilled(p.buttons[s]));
  return found;
}
async function duplicateButtonUi() {
  if (sel === null) return;
  const to = freeSlot(); if (to === undefined) return toast(t('Não há posição livre nesta página: use Copiar e cole em outra.'));
  const pid = page().id, r = await api('/api/paste', j('POST', { pid, slot: to, from: { pid, slot: sel } }));
  if (r.erro) return toast(r.erro);
  await load(); selectButton(to); toast(r.aviso || t('Botão duplicado.'));
}

function cpDecorate() {
  if (sel === null || !draft) return;
  const head = document.querySelector('#panel .cfg-head'), empty = document.querySelector('#panel .empty'), canPaste = clipInfo && clipInfo.what === 'button';
  if (head && !head.querySelector('#b_copy')) {
    const b = page().buttons[sel], box = document.createElement('span'); box.className = 'cpbtns';
    const btn = (id, ic, title, fn) => { const el = document.createElement('button'); el.type = 'button'; el.className = 'icon cp'; el.id = id; el.title = title; el.setAttribute('aria-label', title); el.innerHTML = ic; el.onclick = fn; box.appendChild(el); };
    if (cpFilled(b)) { btn('b_copy', CP_IC.copy, t('Copiar botão (o que está salvo)') + ' (' + CP_KEY + 'C)', copyButtonUi); btn('b_dup', CP_IC.dup, t('Duplicar numa posição livre'), duplicateButtonUi); }
    if (canPaste) btn('b_paste', CP_IC.paste, t('Colar') + ' (' + CP_KEY + 'V)', () => pasteButtonUi());
    const trash = head.querySelector('#b_clear'); if (trash) box.appendChild(trash);
    head.appendChild(box);
  } else if (!head && empty && canPaste && !empty.querySelector('#e_paste')) {
    const row = document.createElement('div'); row.className = 'row'; row.style.cssText = 'justify-content:center;margin-top:10px';
    row.innerHTML = `<button type="button" id="e_paste">${esc(t('Colar botão copiado'))}</button>`; empty.appendChild(row); row.firstChild.onclick = () => pasteButtonUi();
  }
}
const CP_KEY = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+';
const cpBase = { drawPanel, drawPageMenu, openNewMenu };
drawPanel = () => { cpBase.drawPanel(); cpDecorate(); };

drawPageMenu = () => {
  cpBase.drawPageMenu();
  const bar = document.querySelector('#pagemenu .pagebar'), p = tops().find((x) => x.id === menuFor); if (!bar || !p) return;
  const dup = document.createElement('button'), copy = document.createElement('button'), del = bar.querySelector('#p_del');
  dup.id = 'p_dup'; dup.textContent = t('Duplicar'); copy.id = 'p_copy'; copy.textContent = t('Copiar'); copy.title = t('Copiar a página para colar em outro perfil ou aparelho (menu “+”)');
  bar.insertBefore(dup, del); bar.insertBefore(copy, del);
  dup.onclick = async () => { const r = await api('/api/page/duplicate', j('POST', { pid: p.id })); if (r.erro) return alert(r.erro); menuFor = null; pg = r.id; sel = null; await load(); drawPanel(); showOnBoard(r.id); toast(r.aviso || t('Página duplicada.')); };
  copy.onclick = async () => { const r = await api('/api/copy', j('POST', { pid: p.id })); if (r.erro) return alert(r.erro); clipInfo = r.clip; menuFor = null; drawPageMenu(); toast(t('Página copiada: cole pelo menu “+”.')); };
};
openNewMenu = () => {
  cpBase.openNewMenu();
  const box = document.querySelector('#newmenu .nm'); if ($('newmenu').hidden || !box || !clipInfo || clipInfo.what !== 'page' || box.querySelector('#nm_paste')) return;
  const el = document.createElement('button'); el.id = 'nm_paste'; el.textContent = t('Colar página “{name}”', { name: clipInfo.name }); box.prepend(el);
  el.onclick = async () => { const r = await api('/api/paste', j('POST', {})); $('newmenu').hidden = true; if (r.erro) return alert(r.erro); pg = r.id; sel = null; await load(); drawPanel(); showOnBoard(r.id); toast(r.aviso || t('Página colada.')); };
};

// ⌘/Ctrl+C e V no botão selecionado (fora de campos de texto e sem texto marcado na página)
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.repeat || e.defaultPrevented) return;
  const k = e.key.toLowerCase(); if (k !== 'c' && k !== 'v') return;
  if (sel === null || rectSel || e.target.isContentEditable || e.target.closest?.('input, textarea, select') || String(window.getSelection())) return;
  if (document.querySelector('.modal-back:not([hidden]), #bg_crop, .pop:not([hidden]), .picker')) return;
  if (k === 'c' && cpFilled(page().buttons[sel])) { e.preventDefault(); copyButtonUi(); }
  else if (k === 'v' && clipInfo && clipInfo.what === 'button') { e.preventDefault(); pasteButtonUi(); }
});
api('/api/copy').then((r) => { clipInfo = r.clip; }).catch(() => {});
