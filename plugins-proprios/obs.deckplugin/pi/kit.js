// Utilitários das telas dos nossos plugins (cada um leva uma cópia em pi/kit.js). Uso, depois de /deck-ui.js:  const { ui, T, $, status, hello, confirmed, options } = DeckKit();
window.DeckKit = function () {
  const ui = new DeckUI(), EN = String(ui.language).startsWith('en'), T = (pt, en) => (EN ? en : pt), $ = (id) => document.getElementById(id);
  document.documentElement.lang = EN ? 'en' : 'pt-BR';
  for (const el of document.querySelectorAll('[data-pt]')) el.textContent = el.getAttribute(EN ? 'data-en' : 'data-pt');
  for (const el of document.querySelectorAll('[data-pt-label]')) el.label = el.getAttribute(EN ? 'data-en-label' : 'data-pt-label');
  // aviso discreto "Salvo" depois de cada gravação (a configuração é gravada ao mudar o campo)
  let flash = null, timer = 0;
  const save = ui.save.bind(ui);
  ui.save = (settings) => {
    save(settings);
    if (!flash) { flash = document.createElement('div'); flash.className = 'saved'; flash.setAttribute('role', 'status'); document.body.append(flash); }
    flash.textContent = ui.ws.readyState === 1 ? T('Salvo', 'Saved') : T('Sem conexão com o app', 'Not connected to the app');
    flash.hidden = false; clearTimeout(timer); timer = setTimeout(() => { flash.hidden = true; }, 1400);
  };
  let answered = false;
  ui.onMessage(() => { answered = true; });
  /** Pede o estado ao serviço do plugin; repete enquanto ele não responder (pode estar ligando) e avisa em `id` se não vier nada. */
  const hello = (id, message = { type: 'hello' }, tries = 0) => {
    if (answered) return;
    if (tries === 6) return status(id, T('O plugin não respondeu. Feche e abra este botão; se continuar, recarregue o plugin em Configurações.', 'The plugin did not answer. Close and reopen this button; if it persists, reload the plugin in Settings.'), 'warn');
    ui.send(message); setTimeout(() => hello(id, message, tries + 1), 1500);
  };
  /** Linha de estado: kind = '' | 'ok' | 'warn' | 'error' | 'busy'. Texto vazio esconde. */
  const status = (id, text, kind) => { const el = $(id); el.setAttribute('role', 'status'); el.hidden = !text; el.textContent = text || ''; el.dataset.kind = kind || ''; };
  /** Botão de dois cliques: o primeiro só pergunta (volta ao texto original em 5 s). */
  const confirmed = (button, ask, fn) => {
    let label = '', timer = 0;
    button.addEventListener('click', () => {
      if (timer) { clearTimeout(timer); timer = 0; button.textContent = label; return fn(); }
      label = button.textContent; button.textContent = ask;
      timer = setTimeout(() => { timer = 0; button.textContent = label; }, 5000);
    });
  };
  /** Preenche um <select> com [[valor, texto]] (só textContent: os nomes podem vir de fora). */
  const options = (select, pairs) => select.replaceChildren(...pairs.map(([value, text]) => { const o = document.createElement('option'); o.value = value; o.textContent = text; return o; }));
  return { ui, EN, T, $, status, hello, confirmed, options };
};
