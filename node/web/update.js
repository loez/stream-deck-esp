// ---------- atualização do app: aviso na página e bloco em Configurações (só quando a página é servida pelo app) ----------
// Instalar só acontece pelo clique em "Atualizar". Nenhum texto vindo da internet entra aqui: só o número da versão, já validado pelo app.
let upd = null, updSig = '', updLater = '', updSeen = false;   // updSeen: a falha da troca já foi lida
const UPD_ERRORS = () => ({
  check: t('Não consegui verificar agora. Confira a internet.'), network: t('O download falhou. Confira a internet e tente de novo.'), hash: t('O arquivo baixado não confere com o publicado. Nada foi alterado.'),
  signature: t('A assinatura do app baixado não confere. Nada foi alterado.'), package: t('Não consegui abrir o pacote baixado. Nada foi alterado.'), extract: t('Não consegui abrir o pacote baixado. Nada foi alterado.'),
  disk: t('Não há espaço ou permissão para preparar a atualização. Nada foi alterado.'), helper: t('Não consegui iniciar a instalação. Nada foi alterado.'), swap: t('Não foi possível trocar os arquivos. A versão anterior continua instalada.'), other: t('A atualização falhou. Nada foi alterado.'),
});
const UPD_REASONS = () => ({ dev: t('Rodando pelo código-fonte: atualize com git.'), readonly: t('Sem permissão para escrever na pasta do app: baixe pela página.'), layout: t('Instalação fora do padrão: baixe pela página.'), sandbox: t('Instalação fora do padrão: baixe pela página.'), 'no-package': t('Ainda não há pacote para este sistema.') });
const updBusy = () => ['downloading', 'preparing', 'installing'].includes(upd?.phase);
const updProgress = () => upd.phase === 'downloading' ? t('Baixando a atualização… {p}%', { p: upd.percent }) : t('Instalando a atualização…');
const updSend = async (body) => { await api('/api/update', j('POST', body)); setTimeout(updPoll, 300); };
/** Texto e botões da versão nova (usados no aviso e no bloco das configurações). */
function updOffer(id) {
  if (updBusy()) return `<span>${updProgress()}</span>`;
  if (upd.phase !== 'available') return '';
  const why = upd.canInstall ? '' : ' ' + (UPD_REASONS()[upd.reason] ?? t('Esta versão não tem como ser conferida: baixe pela página.'));
  return `<span>${t('Há uma versão nova: {v}.', { v: esc(upd.latest) })}${why}${upd.error ? ' ' + (UPD_ERRORS()[upd.error] ?? UPD_ERRORS().other) : ''}</span>
    ${upd.canInstall ? `<button type="button" class="primary" id="${id}_go">${t('Atualizar')}</button>` : ''}<a href="${esc(upd.page)}" target="_blank" rel="noopener" style="color:#9cc7ff">${t('Ver a versão')}</a>`;
}
function updBind(id) {
  const go = $(id + '_go');
  if (go) go.onclick = () => { if (confirm(t('Atualizar para a versão {v}?\n\nO app fecha, troca de versão e abre de novo. Seus botões e ajustes não mudam.', { v: upd.latest }))) { go.disabled = true; updSend({ action: 'install' }); } };
}
function updNote() {
  const el = $('updnote'); if (!el) return;
  if (updBusy()) updSeen = false;
  const failed = upd?.error === 'swap' && !updBusy() && !updSeen;   // depois de reabrir, a verificação automática volta para 'available' com o erro junto
  const show = upd?.supported && (updBusy() || failed || (upd.phase === 'available' && updLater !== upd.latest));
  el.hidden = !show; el.style.display = show ? 'flex' : 'none'; if (!show) return;
  el.innerHTML = failed ? `<span>${UPD_ERRORS().swap}</span> <button type="button" id="upd_later">${t('Entendi')}</button>` : updOffer('upd') + (updBusy() ? '' : ` <button type="button" id="upd_later">${t('Depois')}</button>`);
  updBind('upd');
  const later = $('upd_later'); if (later) later.onclick = () => { updLater = upd.latest; if (failed) updSeen = true; updNote(); };
}
function updBox() {
  const box = $('set_update'); if (!box) return;
  if (!upd?.supported) { box.innerHTML = ''; return; }
  const status = upd.phase === 'checking' ? t('Verificando…') : upd.error === 'check' ? UPD_ERRORS().check : upd.phase === 'idle' && upd.checkedAt ? t('Você já está na versão mais recente ({v}).', { v: esc(upd.current) }) : '';
  box.innerHTML = `<h3 style="margin-top:18px">${t('Atualizações')}</h3>
    <div class="note">${t('Versão instalada: {v}', { v: esc(upd.current) })}${upd.updated ? ' · ' + t('atualizada agora') : ''}</div>
    <label class="chk"><input type="checkbox" id="upd_auto" ${upd.auto ? 'checked' : ''}> ${t('verificar atualizações automaticamente')}</label>
    <div class="note">${t('Ligado, o app consulta a página de versões do projeto no GitHub ao abrir e de tempos em tempos. Nada é instalado sem o seu clique.')}</div>
    <div class="row" style="gap:10px;align-items:center;flex-wrap:wrap">${upd.phase === 'available' || updBusy() ? updOffer('updb') : `<button type="button" id="upd_check">${t('Verificar agora')}</button> <span class="note">${status}</span>`}</div>`;
  $('upd_auto').onchange = () => updSend({ action: 'auto', value: $('upd_auto').checked });
  if ($('upd_check')) $('upd_check').onclick = () => updSend({ action: 'check' });
  updBind('updb');
}
const drawUpdateBox = () => { updBox(); void updPoll(); };
async function updPoll() {
  const r = await api('/api/update').catch(() => null); if (!r || r.erro) return;
  upd = r;
  const sig = JSON.stringify(r); if (sig === updSig) return; updSig = sig;
  updNote(); updBox();
}
function startUpdateWatch() { void updPoll(); setInterval(() => { void updPoll(); }, 2000); }
