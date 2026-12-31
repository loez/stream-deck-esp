// As listas que o plugin mostra: onde buscar na API, como virar itens e quais endereços podem ser abertos.

/** Só abre páginas do próprio github.com por https; qualquer outra coisa vira null. */
export function safeUrl(u) {
  try { const x = new URL(String(u)); return x.protocol === 'https:' && x.hostname === 'github.com' && !x.port && !x.username && !x.password ? x.href : null; }
  catch { return null; }
}

/** "dono/repo" (ou o endereço dele no github.com) -> "dono/repo"; inválido -> ''. */
export function parseRepo(v) {
  const s = String(v ?? '').trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/+$/, '').replace(/\.git$/i, '');
  const m = /^([A-Za-z0-9-]+)\/([\w.-]+)$/.exec(s);
  return m && m[2] !== '.' && m[2] !== '..' ? `${m[1]}/${m[2]}` : '';
}
export const parseWorkflow = (v) => { const s = String(v ?? '').trim().replace(/^\.github\/workflows\//, ''); return /^([\w .-]+\.ya?ml|\d+)$/i.test(s) ? s : ''; };

export const LISTS = ['reviews', 'mine', 'notifications', 'workflow'];

/** De onde vêm os dados de um botão. null = falta escolher o repositório. */
export function sourceOf(kind, settings = {}) {
  if (kind !== 'workflow') return { kind, id: kind };
  const repo = parseRepo(settings.repo);
  if (!repo) return null;
  const workflow = parseWorkflow(settings.workflow), branch = String(settings.branch ?? '').trim();
  return { kind, repo, workflow, branch, id: JSON.stringify([kind, repo.toLowerCase(), workflow, branch]) };
}

const QUERY = { reviews: 'is:open is:pr review-requested:@me archived:false', mine: 'is:open is:pr author:@me archived:false' };

export function request(src) {
  if (QUERY[src.kind]) return { url: `/search/issues?${new URLSearchParams({ q: QUERY[src.kind], sort: 'updated', order: 'desc', per_page: '30' })}`, resource: 'search' };
  if (src.kind === 'notifications') return { url: '/notifications?per_page=50', resource: 'core' };
  const q = new URLSearchParams({ per_page: '10', ...(src.branch ? { branch: src.branch } : {}) });
  const at = src.workflow ? `workflows/${encodeURIComponent(src.workflow)}/runs` : 'runs';
  return { url: `/repos/${src.repo}/actions/${at}?${q}`, resource: 'core' };
}

/** Página que mostra a lista inteira no navegador. */
export function listPage(src) {
  if (src.kind === 'reviews') return 'https://github.com/pulls/review-requested';
  if (src.kind === 'mine') return 'https://github.com/pulls';
  if (src.kind === 'notifications') return 'https://github.com/notifications';
  return `https://github.com/${src.repo}/actions${src.workflow && !/^\d+$/.test(src.workflow) ? `/workflows/${encodeURIComponent(src.workflow)}` : ''}`;
}

/** A notificação traz o endereço da API; o da página é montado a partir do repositório e do número. */
export function notificationUrl(n) {
  const repo = safeUrl(n?.repository?.html_url);
  if (!repo) return 'https://github.com/notifications';
  const api = String(n.subject?.url ?? ''), type = n.subject?.type;
  let m;
  if ((m = /\/pulls\/(\d+)$/.exec(api))) return `${repo}/pull/${m[1]}`;
  if ((m = /\/issues\/(\d+)$/.exec(api))) return `${repo}/issues/${m[1]}`;
  if ((m = /\/commits\/([0-9a-f]{7,64})$/i.exec(api))) return `${repo}/commit/${m[1]}`;
  if (type === 'Release') return `${repo}/releases`;
  if (type === 'Discussion') return `${repo}/discussions`;
  if (type === 'CheckSuite' || type === 'WorkflowRun') return `${repo}/actions`;
  return repo;
}

/** 'ok' | 'fail' | 'run' | 'wait' | 'off' a partir de status/conclusion de uma execução. */
export function runState(r) {
  if (r.status !== 'completed') return r.status === 'in_progress' ? 'run' : 'wait';
  if (r.conclusion === 'success') return 'ok';
  if (['failure', 'timed_out', 'startup_failure'].includes(r.conclusion)) return 'fail';
  if (r.conclusion === 'action_required') return 'wait';
  return 'off';
}

const shortRepo = (full) => String(full ?? '').split('/').pop();

/** Resposta da API -> { count: texto do contador, items: [{ head, sub, title, url, state? }] }. */
export function parse(src, { data, next }) {
  if (QUERY[src.kind]) {
    const items = (data.items ?? []).map((i) => ({ head: shortRepo(String(i.repository_url ?? '')), sub: `#${i.number}`, title: String(i.title ?? ''), url: i.html_url }));
    return { count: String(data.total_count ?? items.length), items };
  }
  if (src.kind === 'notifications') {
    const items = (Array.isArray(data) ? data : []).map((n) => ({ head: String(n.repository?.name ?? ''), sub: '', title: String(n.subject?.title ?? ''), url: notificationUrl(n) }));
    return { count: next ? `${items.length}+` : String(items.length), items };
  }
  const items = (data.workflow_runs ?? []).map((r) => ({ head: String(r.name ?? shortRepo(src.repo)), sub: `#${r.run_number ?? ''}`, title: String(r.display_title ?? r.head_branch ?? ''), branch: String(r.head_branch ?? ''), url: r.html_url, state: runState(r) }));
  return { count: String(items.length), items };
}
