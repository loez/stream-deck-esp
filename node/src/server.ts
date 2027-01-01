// Servidor HTTP: (1) página de configuração (localhost), (2) API da placa (/api/deck, /api/img/N.raw, /api/press/N, /api/pair) com token,
// (3) anúncio mDNS _streamdeck._tcp.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Bonjour } from 'bonjour-service';
import { PORT, DATA, WEB, UPLOADS, TOKEN_FILE, NOMDNS, DEFAULT_NAMES } from './env.ts';
import { LABEL_MAX, MAX_PAGES, PAGE_NAME_MAX, STRIDE, Store, newPage, DOCK_POS, rebaseIds } from './config.ts';
import { Workspaces } from './workspaces.ts';
import type { Workspace } from './workspaces.ts';
import { CTL, controlOf, applyDefaultControls, staleDefaultName } from './layout.ts';
import { renderSurfacePreview as renderD200Preview } from './d200/surface.ts';
import type { D200Event, D200Status } from './d200/types.ts';
import type { D200Manager } from './d200/manager.ts';
import { turn } from './dial.ts';
import { cycleIndex, hasFaces } from './cycle.ts';
import { finished, isTimer, timerKey, active as timersActive } from './timers.ts';
import { copyButton, copyPage, pasteButton, pastePage, clipSummary } from './copy.ts';
import type { Clip } from './copy.ts';
import { press, lastPressOf } from './press.ts';
import { renderSurfacePreview } from './n4/surface.ts';
import type { DeviceEvent, N4Manager, N4Status } from './n4/types.ts';
import { Profiles, boardKey } from './profiles.ts';
import { PROFILES, blocksFor, templatesFor, templateById, insertBlock, pack, packKeys, buildPage, profileFor, appForProfile, homeSlot } from './blocks.ts';
import { limitsFor, parseSettings, parseScreen } from './settings.ts';
import { tr, trBody, getLang, dictFor, LANG_NAMES } from './i18n.ts';
import { hooks } from './hooks.ts';
import { noticeOf, latestNotice } from './notices.ts';
import { platform } from './platform/index.ts';
import { readResources, resKey, resVer } from './resources.ts';
import { slide, refreshLevel, levelOf, sliderVer, sliderAxis, sliderColor, isAbsolute } from './slider.ts';
import type { SliderAct } from './slider.ts';
import { startUsbBridge } from './usb-port.ts';
import { getStandalone, setStandalone } from './standalone.ts';
import { widgetKey, widgetRefresh, ensureLocation } from './widgets.ts';
import { pushNotice, listNotices, unreadCount, dismissNotice, clearNotices, setNotifListener } from './notify.ts';
import { geocode } from './weather.ts';
import { haEntities } from './netactions.ts';
import { parseGithubUrl, downloadRepoZip } from './plugin-install.ts';
import { PluginStore, ConfirmNeeded } from './loja.ts';
import type { UsbBridge } from './usb-port.ts';
import type { Button } from './config.ts';
import { createApiV1 } from './apiv1.ts';
import { defaultAccess, isThisMachine } from './access.ts';
import type { Access } from './access.ts';
import { fitLabel, labelFit, textWidth, isTitleSize } from './fit.ts';
import { CAR_MAX, CAR_TYPES, CAR_SWITCH, EVERY_MIN, EVERY_MAX, EVERY_DEF, autoRotate, boardSaw, carAllowed, itemsOf, itemStore, setVisible, viewOf, visibleIndex } from './items.ts';
import type { CarItem, Carousel } from './items.ts';
import zlib from 'node:zlib';
import { renderRaw, rawRev, renderPreview, processUpload, pageIconFile, invalidateRaw, toRgb565, boardLabel } from './render.ts';
import { BAT_CURVE, BAT_K, buildProfile, iconCanvas, offlineReport } from './sa-profile.ts';
import { isGif, gifProblem, gifProblemText, GIF_MAX_BYTES, animTiles, planLimits, warmAnims, tileAnimReady, animRev, encodeAnim } from './anim.ts';
import { decodeAside, gifPut, sideFor } from './gifs.ts';
import { listApps, bundleIdOf } from './apps.ts';
import { fetchSiteIcon, composeIcon, FaviconError } from './favicon.ts';
import { OriginChanged } from './plugins.ts';
import type { PluginHost } from './plugins.ts';
import type { AutoSwitch } from './focus.ts';
import { ACTIONS, MULTI_MODES, NO_HOLD, PAGE_OPS, ValueError, cleanAction, runAction, runCmd } from './actions.ts';
import { stateKey, stateRefresh } from './state.ts';
import { exportBackup, parseBackup, stripCommands, saveSafetyCopy } from './backup.ts';
import { recoveries, removeUpload } from './safe-file.ts';
import { boardBlocked, ignoreWhenLocked, setIgnoreWhenLocked, lockEvents, isLocked, isSleeping, lockedBeforeSleep, lockedSince, unlockedSince } from './lock.ts';
import { getSaver, setSaver, addSaverImage, saverImagePath, saverFrame, composeSaver, cut, saverPreview, exportSaver, importSaver, modesFor, sleepsFor, SAVER_MAX_IMAGES } from './screensaver.ts';
import type { SaverKind, Rect } from './screensaver.ts';
import { commandsAllowed, allowCommands } from './command.ts';
import { watchUpdates, updateState, requestUpdate } from './update.ts';
import { iconIndex, iconSvg, renderIcon, HEX, ICON_ID } from './icones.ts';
import { hexRgb, pyInt, pyStr, pyBool, slice, strip } from './util.ts';
import { saveBackground, bgFiles, animUnders, BG_MAX_BYTES } from './background.ts';
import { PLATES } from './card.ts';
import type { Background } from './config.ts';
import { themedFile } from './pitheme.ts';

// ---------- token de pareamento placa <-> Mac ----------
const newToken = () => crypto.randomBytes(24).toString('base64url');   // 32 caracteres, como o token_urlsafe(24) do Python
function loadToken(): string {
  try { const t = fs.readFileSync(TOKEN_FILE, 'utf8').trim(); if (t.length >= 20) return t; } catch { /* gera abaixo */ }
  const t = newToken(); fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true }); fs.writeFileSync(TOKEN_FILE, t, { mode: 0o600 }); fs.chmodSync(TOKEN_FILE, 0o600); return t;
}
let token = loadToken();
/** Token da extensão do Chrome (POST /api/notify): separado do token da placa, e só dá direito a enviar avisos. */
const NOTIFY_TOKEN_FILE = path.join(path.dirname(TOKEN_FILE), 'notify-key');
const loadNotifyToken = (): string => {
  try { const t = fs.readFileSync(NOTIFY_TOKEN_FILE, 'utf8').trim(); if (t.length >= 20) return t; } catch { /* gera abaixo */ }
  const t = newToken(); fs.mkdirSync(path.dirname(NOTIFY_TOKEN_FILE), { recursive: true }); fs.writeFileSync(NOTIFY_TOKEN_FILE, t, { mode: 0o600 }); fs.chmodSync(NOTIFY_TOKEN_FILE, 0o600); return t;
};
let notifyToken = loadNotifyToken();
const pairing = { until: 0, delivered: null as { ip: string; at: number } | null };   // delivered: quem recebeu a chave (a página avisa até o usuário dispensar)
// until: segundos (epoch) até quando a janela de pareamento fica aberta
// Bateria (LiHV 4,35 V, divisor do GPIO9 com K=2,0; curva LiPo: 3,30 V = 0% .. 4,20 V = 100%). Sem bateria/leitura fora de 3,0-4,6 V: null.
export function batteryInfo(mv: number): { mv: number; volts: number; percent: number } | null {
  const v = mv * BAT_K / 1000; if (!mv || v < 3.0 || v > 4.6) return null;
  let pc = 100; if (v <= BAT_CURVE[0]![0]) pc = 0; else for (let i = 1; i < BAT_CURVE.length; i++) if (v <= BAT_CURVE[i]![0]) { const [v0, p0] = BAT_CURVE[i - 1]!, [v1, p1] = BAT_CURVE[i]!; pc = p0 + (p1 - p0) * (v - v0) / (v1 - v0); break; }
  return { mv, volts: Math.round(v * 100) / 100, percent: Math.round(pc) };
}
// Tela da placa: brilho (10..100%, passos de 10) e apagar (a placa acorda no toque e avisa com woke=1). O brilho persiste em display.json.
const DISPLAY_FILE = path.join(DATA, 'display.json');
const display = { pct: 100, off: false, sleepMin: 0 };   // sleepMin: apagar a tela da placa depois de N minutos sem toque (0 = nunca)
const SLEEP_MAX = 240;
let touchedAt = Date.now();   // último toque/arrasto/deslize na placa (ou pedido para acender): conta o apagar por inatividade
const touched = (): void => { touchedAt = Date.now(); };
/** Passou o tempo sem toque? Não vale para a tela de bloqueio (ela tem o próprio "apagar depois de"). Não é gravado: acende no toque. */
const idleOff = (): boolean => display.sleepMin > 0 && Date.now() - Math.max(touchedAt, unlockedSince()) >= display.sleepMin * 60_000;
let powerOffUntil = 0;   // desligar a placa: pedido de uso único (vale ~15 s e é entregue uma só vez em /api/deck; senão ela desligaria de novo ao religar)
try { const d = JSON.parse(fs.readFileSync(DISPLAY_FILE, 'utf8')); if (Number.isInteger(d.pct) && d.pct >= 10 && d.pct <= 100) display.pct = d.pct; if (Number.isInteger(d.sleepMin) && d.sleepMin > 0 && d.sleepMin <= SLEEP_MAX) display.sleepMin = d.sleepMin; } catch { /* padrão */ }
const displayBl = (): number => Math.round(display.pct * 2.55);
export function displayOp(op: string, value?: number): boolean {
  const idle = idleOff();
  if (op === 'up') { display.pct = Math.min(100, display.pct + 10); display.off = false; }
  else if (op === 'down') { display.pct = Math.max(10, display.pct - 10); display.off = false; }
  else if (op === 'set' && Number.isFinite(value)) { display.pct = Math.min(100, Math.max(10, Math.round(value! / 10) * 10)); display.off = false; }
  else if (op === 'off') display.off = true;
  else if (op === 'on') display.off = false;
  else if (op === 'toggle') display.off = idle ? false : !display.off;
  else if (op === 'sleep' && Number.isInteger(value) && value! >= 0 && value! <= SLEEP_MAX) display.sleepMin = value!;
  else if (op === 'poweroff') { powerOffUntil = Date.now() + 15000; return true; }   // não grava em display.json
  else return false;
  touched();
  try { fs.writeFileSync(DISPLAY_FILE, JSON.stringify({ pct: display.pct, ...(display.sleepMin ? { sleepMin: display.sleepMin } : {}) })); } catch { /* sem disco: vale só até reiniciar */ }
  return true;
}
const takePowerOff = (): { pwr?: true } => { if (Date.now() < powerOffUntil) { powerOffUntil = 0; return { pwr: true }; } return {}; };
const board: { ip: string | null; ts: number; unpaired_ip?: string; unpaired_ts?: number; caps: Set<string>; fill: number; batMv: number; saRev?: string } = { ip: null, ts: 0, caps: new Set(), fill: 0, batMv: 0 };   // caps: o que o firmware da placa sabe fazer ("tiles" = botões juntados), informado em /api/deck?cap=
const now = () => Date.now() / 1000;

export function lanIps(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push(a.address);
  return out;
}

const safeEq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
/** int() estrito do Python para pedaços de URL. */
const intOf = (s: string): number | null => (/^\s*[+-]?\d+\s*$/.test(s) ? Number(s.trim()) : null);

const zMemo = new WeakMap<Buffer, Buffer>();
/** Deflate bruto do RGB565 (a placa descompacta com o tinfl da ROM). Em cache pelo próprio Buffer da imagem (o renderRaw devolve o mesmo objeto enquanto o desenho não muda). Só vale se for MENOR que o original. */
function deflated(raw: Buffer): Buffer {
  let z = zMemo.get(raw);
  if (!z) { const c = zlib.deflateRawSync(raw, { level: 6 }); z = c.length < raw.length ? c : raw; zMemo.set(raw, z); }
  return z;
}

/** Eventos aceitos em POST /api/n4/mock/event (aparelho virtual). */
function deviceEvent(d: any): DeviceEvent | null {
  const idx = (v: unknown, n: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;
  if (d?.t === 'key' && idx(d.i, 10) && typeof d.down === 'boolean') return { t: 'key', i: d.i, down: d.down };
  if (d?.t === 'zoneTap' && idx(d.i, 4)) return { t: 'zoneTap', i: d.i };
  if (d?.t === 'swipe' && (d.dir === 'left' || d.dir === 'right')) return { t: 'swipe', dir: d.dir };
  if (d?.t === 'dialPress' && idx(d.i, 4) && typeof d.down === 'boolean') return { t: 'dialPress', i: d.i, down: d.down };
  if (d?.t === 'dialTurn' && idx(d.i, 4) && Number.isInteger(d.delta) && d.delta !== 0 && Math.abs(d.delta) <= 20) return { t: 'dialTurn', i: d.i, delta: d.delta };
  return null;
}
/** Ajustes de bloqueio do aparelho do pedido: N4, D200 ou a placa ESP (um por tamanho de tela). */
const saverKey = (ws: Workspace): string => (ws.id === 'esp' ? `esp:${ws.store.settings.screen.w}x${ws.store.settings.screen.h}` : ws.id);
const saverKind = (ws: Workspace): SaverKind => ws.id;
/** Tudo o que um backup leva: o perfil e, se o usuário mexeu nele, o screensaver deste aparelho. */
const fullBackup = (ws: Workspace, secrets: boolean): Record<string, unknown> => {
  const s = exportSaver(saverKey(ws));
  return { ...exportBackup(ws.store, secrets, { name: ws.profiles.active.name, board: boardKey(ws.store.settings.screen) }), ...(s ? { screensaver: s } : {}) };
};
/** Rotas da placa ESP (token) e a ponte: sempre no workspace esp, mesmo com ?dev=. */
const BOARD_ROUTE = /^\/api\/(deck$|pair$|sa$|(anim|sa|img|press|slide|swipe)\/)/;
const N4_OFF: N4Status = { enabled: false, state: 'off', serial: null, firmware: null, error: null };
const D200_OFF: D200Status = { enabled: false, state: 'off', model: null, serial: null, firmware: null, error: null };
/** Eventos aceitos em POST /api/d200/mock/event (aparelho virtual). */
const d200Event = (d: any): D200Event | null => (d?.t === 'key' && Number.isInteger(d.i) && d.i >= 0 && d.i < 14 && typeof d.down === 'boolean' ? { t: 'key', i: d.i, down: d.down } : null);

export function createServer(espStore: Store, host: PluginHost | null = null, espFocus: AutoSwitch | null = null, espProfiles: Profiles = new Profiles(espStore),
  extra: { workspaces?: Workspaces; n4?: N4Manager | null; d200?: D200Manager | null; access?: Access } = {}): http.Server {
  const access = extra.access ?? defaultAccess();
  const owned = new WeakSet<http.IncomingMessage>();   // pedidos já conferidos: vêm da conta dona (ou trazem a chave)
  const workspaces = extra.workspaces ?? new Workspaces({ store: espStore, profiles: espProfiles, focus: espFocus }), n4 = extra.n4 ?? null, d200 = extra.d200 ?? null;
  const sweeps = new WeakMap<http.ServerResponse, () => void>();
  watchUpdates();
  let clip: Clip | null = null;   // "copiar" botão/página (copy.ts): só na memória
  /** Fundos que um pedido deixou de citar (botão limpo, trocado, página apagada, backup importado...) e que ninguém mais usa, em nenhum perfil ou aparelho: apaga. */
  const bgSweeper = (): (() => void) => {
    const cited = () => new Set(workspaces.all().flatMap((w) => bgFiles(w.store.cfg))), before = cited();
    return () => {
      const now = cited(), gone = [...before].filter((f) => !now.has(f)); if (!gone.length || !workspaces.all().every((w) => w.profiles.ownSafe())) return;   // algum perfil ilegível: não apaga nada
      const used = new Set(workspaces.all().flatMap((w) => [...w.profiles.ownImages()]));
      for (const f of gone) if (!used.has(f)) fs.rmSync(path.join(UPLOADS, f), { force: true });
    };
  };
  const send = (res: http.ServerResponse, code: number, body: unknown = '', ctype = 'application/json') => {
    if (code === 200) sweeps.get(res)?.();
    const buf = Buffer.isBuffer(body) ? body : typeof body === 'string' ? Buffer.from(body) : Buffer.from(JSON.stringify(trBody(body)));   // trBody: mensagens (erro, msg, why, toast) no idioma escolhido
    // conta dona: a conexão fica aberta (quem pediu já foi identificado nela); o resto, como a placa, um pedido por conexão
    const keep = code === 200 && owned.has(res.req) && (res.req.method === 'GET' || res.req.complete);
    res.writeHead(code, { 'Content-Type': ctype + (ctype.startsWith('text') || ctype === 'application/json' ? '; charset=utf-8' : ''), 'Content-Length': buf.length, 'Cache-Control': 'no-store', ...(keep ? {} : { Connection: 'close' }) });
    res.end(buf);
  };
  const readBody = (req: http.IncomingMessage, limit = 8_000_000): Promise<Buffer> => new Promise((resolve, reject) => {
    // grande demais: consome o resto antes de responder (respondendo no meio do envio a conexão é reiniciada e o 413 se perde); absurdo (4x): corta
    const chunks: Buffer[] = []; let size = 0, big = Number(req.headers['content-length'] || 0) > limit;
    if (Number(req.headers['content-length'] || 0) > limit * 4) { req.resume(); return reject(new BodyTooLarge()); }
    req.on('data', (c: Buffer) => { size += c.length; if (big || size > limit) { big = true; chunks.length = 0; if (size > limit * 4) { reject(new BodyTooLarge()); req.destroy(); } } else chunks.push(c); });
    req.on('end', () => { if (big) reject(new BodyTooLarge()); else resolve(Buffer.concat(chunks)); }); req.on('error', reject);
  });
  /** Sempre um objeto (ou lista): `null`, número ou texto soltos são pedido inválido. */
  const readJson = async (req: http.IncomingMessage, limit: number): Promise<any> => {
    const v = JSON.parse((await readBody(req, limit)).toString('utf8'));
    if (v === null || typeof v !== 'object') throw new SyntaxError('pedido inválido');
    return v;
  };

  const remote = (req: http.IncomingMessage) => (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const isBoard = (req: http.IncomingMessage) => (req.headers['user-agent'] || '').startsWith('StreamDeckESP');
  const fromLoopback = (req: http.IncomingMessage) => ['127.0.0.1', '::1'].includes(remote(req)) && ['localhost', '127.0.0.1', '[::1]'].includes(hostName(req.headers.host || ''));
  /** Um site qualquer aberto no navegador pode mandar pedidos a localhost (CSRF): os da nossa página vêm do nosso próprio endereço (ou sem Origin). */
  const ourOrigin = (req: http.IncomingMessage) => !req.headers.origin || new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`, `http://[::1]:${PORT}`]).has(req.headers.origin);
  /** Edição só pela própria máquina (com Host de localhost: evita DNS rebinding) e pela conta dona (access.ts; conferida no começo do pedido). */
  const localOnly = (req: http.IncomingMessage, res: http.ServerResponse): boolean => {
    if (!fromLoopback(req)) { send(res, 403, { erro: 'somente localhost' }); return false; }
    if (!ourOrigin(req)) { send(res, 403, { erro: 'origem não permitida' }); return false; }
    if (owned.has(req)) return true;
    if (req.method === 'GET' && /^\/(index\.html)?(\?|$)/.test(req.url ?? '')) send(res, 403, keyPage(), 'text/html');
    else send(res, 403, { erro: 'acesso só para a conta que abriu o Stream Deck neste computador (ou com a chave do arquivo owner-key)' });
    return false;
  };
  /** Quem não foi reconhecido pode digitar a chave (arquivo owner-key da pasta de dados) neste navegador. */
  const keyPage = (wrong = false): string => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Stream Deck ESP</title>
<body style="font:15px system-ui,sans-serif;background:#1b1c20;color:#eee;max-width:34em;margin:12vh auto;padding:0 16px">
<h1 style="font-size:20px">Stream Deck ESP</h1>
<p>${tr('Esta página é de outra conta deste computador. Abra pelo app, ou cole aqui o conteúdo do arquivo owner-key, que fica na pasta de dados.')}</p>
${wrong ? `<p style="color:#ff8a80">${tr('Chave errada.')}</p>` : ''}
<form method="post" action="/api/owner-key"><input name="key" type="password" autocomplete="off" required style="width:100%;padding:8px;box-sizing:border-box"><p><button style="padding:8px 16px">${tr('Entrar')}</button></p></form>`;
  /** Pedidos que instalam código (plugins): além do localhost, exigem o tipo de conteúdo certo (um site de fora não consegue enviar application/json/zip sem pré-verificação, que o servidor não aceita). */
  const needType = (req: http.IncomingMessage, res: http.ServerResponse, want: RegExp): boolean => {
    if (want.test(String(req.headers['content-type'] ?? ''))) return true;
    send(res, 400, { erro: 'tipo de conteúdo inválido' }); return false;
  };
  /** Versão do ícone/texto de cada botão de plugin ("pagina:slot" -> versão): a página de configuração recarrega só a prévia do botão que mudou. */
  const loja = host ? new PluginStore(host) : null;
  const pluginVers = (store: Store): Record<string, number | string> => {
    const o: Record<string, number | string> = {};
    for (const pg of store.cfg.pages) pg.buttons.forEach((raw, slot) => { const b = viewOf(raw); if (b.action?.type === 'plugin') o[`${pg.id}:${slot}`] = hooks.pluginVersion?.(b) ?? 0; else if (b.action?.type === 'resources' || b.action?.type === 'widget' || b.action?.type === 'notif') o[`${pg.id}:${slot}`] = resVer.get(`${pg.id}:${slot}`) ?? 0; else if (b.action?.type === 'slider') o[`${pg.id}:${slot}`] = sliderVer.get(`${pg.id}:${slot}`) ?? 0;
      if (hasFaces(b.action)) o[`${pg.id}:${slot}`] = cycleIndex(b.action!) + 1;   // "Alternar" com aparência por estado
      if (raw.car) o[`${pg.id}:${slot}`] = (visibleIndex(raw) + 1) * 10_000_000 + Number(o[`${pg.id}:${slot}`] ?? 0);   // girar também muda a versão
      const n = noticeOf(pg.id, slot); if (n) o[`${pg.id}:${slot}`] = `${o[`${pg.id}:${slot}`] ?? 0}n${n.seq}`; });   // aviso de plugin na prévia (e a volta ao normal)
    return o;
  };
  /** Carrossel: que item cada botão mostra agora ("pagina:slot" -> índice). */
  const carShown = (store: Store): Record<string, number> => {
    const o: Record<string, number> = {};
    for (const pg of store.cfg.pages) pg.buttons.forEach((b, slot) => { if (b.car) o[`${pg.id}:${slot}`] = visibleIndex(b); });
    return o;
  };
  const carTimer = setInterval(() => { for (const { store } of workspaces.all()) autoRotate(store); }, 1000); carTimer.unref();   // "a cada X segundos"
  /** Monitor de Recursos: enquanto existir algum botão desse tipo, lê o sistema a cada 2 s e, quando o valor que um botão mostra muda, sobe a versão dele (a placa e a prévia redesenham). */
  const resSeen = new Map<string, string>();
  const resTick = async () => {
    const slots: { store: Store; pid: number; slot: number; kind: string }[] = []; let any = false, needNet = false, needBat = false;   // carrossel: lê mesmo com o item escondido (para já aparecer com o valor)
    for (const { store } of workspaces.all()) for (const pg of store.cfg.pages) pg.buttons.forEach((b, slot) => {
      for (const x of itemsOf(b)) if (x.action?.type === 'resources') { any = true; if (x.action.res === 'net') needNet = true; else if (x.action.res === 'battery') needBat = true; }
      const a = viewOf(b).action; if (a?.type === 'resources') slots.push({ store, pid: pg.id, slot, kind: String(a.res ?? 'all') });
    });
    if (!any) { resSeen.clear(); return; }
    const r = await readResources({ net: needNet, battery: needBat }).catch(() => null); if (!r) return;
    const changed = new Set<Store>();
    for (const { store, pid, slot, kind } of slots) {
      const k = `${pid}:${slot}`, key = resKey(kind, r);
      if (resSeen.get(k) === key) continue;
      resSeen.set(k, key); resVer.set(k, (resVer.get(k) ?? 0) + 1);
      if (store.bumpSlot(pid, slot)) changed.add(store);
    }
    for (const store of changed) store.cfg.rev++;
  };
  if (!process.env.DECK_NORES) setInterval(() => { void resTick(); }, 2000).unref();
  /** Relógio e Clima (widgets.ts): a cada 15 s confere o que cada botão mostra (relógio: o minuto; clima: leitura nova, com cache de 10 min) e sobe a versão dele se mudou. */
  const wdSeen = new Map<string, string>();
  const widgetTick = async (fast = false) => {   // fast: só o "Tocando agora" (a cada 3 s); o normal cuida do relógio e do clima
    const slots: { store: Store; pid: number; slot: number; kind: string }[] = [], kinds = new Set<string>(), mine = (a: any) => a?.type === 'widget' && !isTimer(a) && (String(a.kind) === 'nowplaying') === fast;
    for (const { store } of workspaces.all()) for (const pg of store.cfg.pages) pg.buttons.forEach((b, slot) => { for (const x of itemsOf(b)) if (mine(x.action)) kinds.add(String(x.action!.kind)); const a = viewOf(b).action; if (mine(a)) slots.push({ store, pid: pg.id, slot, kind: String(a!.kind) }); });
    if (!kinds.size) { if (!fast) wdSeen.clear(); return; }
    for (const kind of kinds) await widgetRefresh(kind).catch(() => {});
    const changed = new Set<Store>();
    for (const { store, pid, slot, kind } of slots) {
      const k = `${pid}:${slot}`, key = widgetKey(kind) + '|' + getStandalone().clock.h24 + getStandalone().tz + (getStandalone().weather?.name ?? '');
      if (wdSeen.get(k) === key) continue;
      wdSeen.set(k, key); resVer.set(k, (resVer.get(k) ?? 0) + 1);
      if (store.bumpSlot(pid, slot)) changed.add(store);
    }
    for (const store of changed) store.cfg.rev++;
  };
  if (!process.env.DECK_NORES) { setInterval(() => { void widgetTick(); }, 15_000).unref(); setTimeout(() => { void widgetTick(); }, 1500).unref(); setInterval(() => { void widgetTick(true); }, 3000).unref(); }
  /** Cronômetro/contagem (timers.ts): redesenha, no máximo uma vez por segundo, só os botões de tempo que o aparelho mostra e que mudaram; avisa quando uma contagem termina
   *  (mesmo fora da tela). Não sobe cfg.rev: a placa, o N4, o D200 e a prévia acompanham a versão de cada botão. */
  const tmSeen = new Map<string, string>(); let tmBusy = false;
  const timerTick = (force = false) => {
    for (const x of finished(Date.now(), (t) => workspaces.hasTimer(t))) if (x.sound) void platform.alert?.(tr('A contagem regressiva terminou')).catch(() => {});
    if (!force && !timersActive() && !tmBusy) return;
    tmBusy = timersActive();
    for (const { store } of workspaces.all()) for (const pg of [store.getPage(store.cfg.current), store.dockPage()]) pg?.buttons.forEach((b, slot) => {
      const a = viewOf(b).action; if (!isTimer(a)) return;
      const k = `${store.file}:${pg.id}:${slot}`, key = timerKey(a!);
      if (tmSeen.get(k) === key) return;
      tmSeen.set(k, key); resVer.set(`${pg.id}:${slot}`, (resVer.get(`${pg.id}:${slot}`) ?? 0) + 1); store.bumpSlot(pg.id, slot);
    });
  };
  if (!process.env.DECK_NORES) { setInterval(() => timerTick(), 200).unref(); hooks.timerKick = () => timerTick(true); }
  else hooks.timerKick = () => timerTick(true);
  /** Notificações do navegador (notify.ts): a cada novidade, o botão "Notificações" e a página de histórico (se for a atual) redesenham na hora. */
  setNotifListener(() => {
    for (const { store } of workspaces.all()) {
      let changed = false;
      for (const pg of store.cfg.pages) pg.buttons.forEach((raw, slot) => {
        const b = viewOf(raw);
        if (!(b.action?.type === 'notif' || (b.action?.type === 'widget' && b.action.kind === 'notifications'))) return;
        const k = `${pg.id}:${slot}`; resVer.set(k, (resVer.get(k) ?? 0) + 1);
        if (store.bumpSlot(pg.id, slot)) changed = true;
      });
      if (changed) store.cfg.rev++;
    }
  });
  /** Botões com estado (luz do Home Assistant, mudo): a cada 4 s relê o estado dos botões da página atual e, se mudou, redesenha só esses botões. Também roda ~1 s depois de qualquer toque. */
  const stateTick = async () => {
    const shown = workspaces.all().flatMap(({ store }) => [store.getPage(store.cfg.current), store.dockPage()].flatMap((pg) => (pg ? [{ store, pg }] : [])));   // a página atual e a barra fixa de cada aparelho
    const changed = await stateRefresh(shown.flatMap(({ pg }) => pg.buttons.map((b) => viewOf(b).action)).filter((x): x is NonNullable<typeof x> => !!x));
    if (!changed.size) return;
    for (const { store, pg } of shown) pg.buttons.forEach((b, slot) => { const k = stateKey(viewOf(b).action); if (k && changed.has(k)) store.bumpSlot(pg.id, slot); });
    for (const store of new Set(shown.map((x) => x.store))) store.cfg.rev++;
  };
  if (!process.env.DECK_NORES) { setInterval(() => { void stateTick(); }, 4000).unref(); setTimeout(() => { void stateTick(); }, 2000).unref(); hooks.stateKick = () => { setTimeout(() => { void stateTick(); }, 900).unref(); }; }
  /** Controles deslizantes absolutos (volume): relê o nível do sistema a cada 3 s enquanto houver um na página atual (a placa e a prévia acompanham mudanças feitas por outro lado). */
  const sliderTick = async () => {
    for (const { store } of workspaces.all()) for (const pg of [store.getPage(store.cfg.current), store.dockPage()]) {
      if (!pg) continue;
      for (let slot = 0; slot < pg.buttons.length; slot++) { const a = pg.buttons[slot]!.action; if (a?.type !== 'slider' || !isAbsolute(a)) continue; const k = `${pg.id}:${slot}`, before = levelOf(k); await refreshLevel(k, a as unknown as SliderAct); if (levelOf(k) !== before) store.cfg.rev++; }
    }
  };
  if (!process.env.DECK_NORES) setInterval(() => { void sliderTick(); }, 3000).unref();
  /** Placa por cabo USB (túnel HTTP pela serial, usb.ts). Não roda em instâncias de teste (DECK_NOMDNS sem DECK_USB, DECK_DRYRUN ou DECK_NOUSB): senão uma placa de verdade seria tomada por elas. */
  const usb: UsbBridge | null = process.env.DECK_NOUSB || process.env.DECK_DRYRUN || (NOMDNS && !process.env.DECK_USB) ? null : startUsbBridge({ port: PORT, token: () => token, dataDir: DATA });
  /** Revisão do perfil autônomo (memoizada pela revisão da configuração + as configurações do modo autônomo): "0" = sem perfil. */
  let saMemo: { key: string; rev: string } | null = null;
  const saRev = (): string => { const key = espProfiles.reg.active + '|' + espStore.cfg.rev + '|' + JSON.stringify(getStandalone()) + '|' + espStore.geom.cols + 'x' + espStore.geom.rows; if (!saMemo || saMemo.key !== key) saMemo = { key, rev: buildProfile(espStore)?.rev ?? '0' }; return saMemo.rev; };
  /** Firmware sem a capacidade "saimg" não baixa o perfil autônomo se alguma imagem passa de 64 KB: a página pede para atualizar. */
  const oldFirmware = (): boolean => board.ts > 0 && now() - board.ts < 120 && !board.caps.has('saimg') && !!buildProfile(espStore)?.tiles.some((t) => !t.wd && t.w * t.h * 2 > 65536);
  const espSaver = () => getSaver(saverKey(workspaces.get('esp')));
  /** Que tela própria a placa recebe no lugar da página (sem nomes nem imagens dos botões): a do repouso, a do bloqueio ou nenhuma. Em repouso só vale o
   *  ajuste do repouso; "manter" fica com o que estava quando o computador dormiu. */
  const boardScreen = (): 'sleep' | 'lock' | null => {
    const p = espSaver();
    // modo autônomo e repouso nunca escolhido: como antes do ajuste existir (vale só a regra do bloqueio e a placa passa para o modo autônomo, com o relógio)
    if (isSleeping() && (p.sleepChosen || saRev() === '0')) { if (p.sleep !== 'keep') return 'sleep'; if (!lockedBeforeSleep()) return null; }
    return isLocked() && p.mode !== 'keep' ? 'lock' : null;
  };
  let boardShows: Buffer[] | null = null, staleTouch = 0;   // o que a placa recebeu no lugar da página; consultas normais que faltam para os toques voltarem a valer
  let lockMemo: { key: string; bufs: Buffer[]; revs: number[] } | null = null;
  const lockImages = async (sc: { w: number; h: number }, rects: Rect[], which: 'sleep' | 'lock') => {
    const p = getSaver(`esp:${sc.w}x${sc.h}`), f = saverFrame(p, lockedSince(), Date.now()), sleep = which === 'sleep', noClock = isSleeping();
    const dark = sleep ? p.sleep === 'off' : p.mode === 'off' || f.expired;
    const what = sleep ? `sleep:${dark ? '' : `${p.sleepImage}:${getLang()}`}` : `${dark ? 'dark' : f.key}:${noClock}:${getStandalone().clock.h24}`;
    const key = `${what}:${sc.w}x${sc.h}:${JSON.stringify(rects)}`;
    if (lockMemo?.key !== key) {
      const scene = await composeSaver('esp', sc.w, sc.h, p, f, { dark, noClock, sleep }), bufs = rects.map((r) => toRgb565(cut(scene, r)));
      lockMemo = { key, bufs, revs: bufs.map((b) => (crypto.createHash('sha1').update(b).digest().readUInt32BE(0) & 0x7fffffff) || 1) };
    }
    const light = sleep ? (dark ? null : p.sleepBrightness) : p.mode === 'screensaver' ? p.brightness : null;
    // "ss" faz o firmware apagar quando perde o computador (sem modo autônomo): a imagem do repouso vai sem ele, para continuar na tela
    return { ...lockMemo, dark, light, ss: !sleep || dark || (board.saRev || '0') !== '0' };
  };
  /** Toque na tela de bloqueio (ou logo depois de desbloquear, com a placa ainda nela): não faz nada e não mostra erro. */
  const swallowTouch = (): boolean => boardScreen() !== null || (isLocked() && espSaver().mode !== 'keep') || boardShows !== null || staleTouch > 0;
  /** Chamadas da placa exigem o token no cabeçalho X-Deck (sem ele: 401; uma placa ainda não pareada aparece como "aguardando pareamento"). */
  const boardOk = (req: http.IncomingMessage, res: http.ServerResponse): boolean => {
    if (safeEq(String(req.headers['x-deck'] || ''), token)) {
      // placa já pareada falando com o servidor e nenhuma placa não pareada esperando: não há o que parear, então a janela não deve ficar aberta
      if (pairing.until > now() && now() - (board.unpaired_ts ?? 0) > 10) { pairing.until = 0; console.log('[pareamento] janela fechada: a placa já está pareada'); }
      return true;
    }
    if (isBoard(req)) { board.unpaired_ip = remote(req); board.unpaired_ts = now(); }
    send(res, 401, { erro: 'não pareado' }); return false;
  };
  const apiV1 = createApiV1({ workspaces, board: () => ({ connected: now() - board.ts < 10 }), display: () => ({ ...display, idle: idleOff() }), displayOp, touched });
  const server = http.createServer(async (req, res) => {
    const method = req.method || 'GET'; let p = '?';
    try {
      // concatenado (e não new URL(req.url, base)): "//x" é caminho, não outro host; endereço que não dá para ler é 400, nunca uma queda
      let url: URL; try { if (!req.url?.startsWith('/')) throw new Error('x'); url = new URL('http://x' + req.url); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
      p = url.pathname;
      if (p.startsWith('/api/v1/')) return await apiV1(req, res, url);   // API com token próprio (apiv1.ts); nada abaixo muda
      if (p === '/api/owner-key' && method === 'POST') {   // chave digitada no navegador: vira um cookie deste navegador
        if (!fromLoopback(req) || !ourOrigin(req)) return send(res, 403, { erro: 'somente localhost' });
        const cookie = access.login(new URLSearchParams((await readBody(req, 500)).toString('utf8')).get('key') ?? '');
        if (!cookie) return send(res, 401, keyPage(true), 'text/html');
        res.writeHead(303, { Location: '/', 'Set-Cookie': cookie, 'Content-Length': 0, Connection: 'close' }); return res.end();
      }
      // De qual conta é a conexão: só para pedidos que já passariam como locais. A placa (token nas rotas dela) e a extensão (token próprio) não mudam;
      // o pareamento, pedido deste computador, também é só da conta dona (a placa nunca está neste computador).
      const pairingHere = p === '/api/pair' && isThisMachine(remote(req));
      if (pairingHere || (p !== '/api/pair' && p !== '/api/notify' && fromLoopback(req) && ourOrigin(req) && !(BOARD_ROUTE.test(p) && safeEq(String(req.headers['x-deck'] || ''), token)))) {
        if (await access.allowed(req.socket, req.headers)) owned.add(req);
        else if (pairingHere) return send(res, 403, { erro: 'somente a placa' });
      }
      if (method !== 'GET') sweeps.set(res, bgSweeper());
      // Aparelho do pedido: rotas locais aceitam ?dev=n4 ou ?dev=d200 (query, porque <img> não manda cabeçalho); as da placa são sempre do esp
      const dev = BOARD_ROUTE.test(p) ? null : url.searchParams.get('dev');
      if ((dev === 'n4' || dev === 'd200') && !workspaces.has(dev)) { if (!localOnly(req, res)) return; return send(res, 404, { erro: 'dispositivo indisponível' }); }
      const ws: Workspace = workspaces.get(dev), { store, profiles, focus } = ws;
      /** /api/<prefix>/<pid>/<i><tail> -> [pid, i] ou null */
      const ids = (p: string, prefix: string, tail = ''): [number, number] | null => {
        let rest = p.slice(prefix.length);
        if (tail) { if (!rest.endsWith(tail)) return null; rest = rest.slice(0, -tail.length); }
        const parts = rest.split('/'); if (parts.length !== 2) return null;
        const pid = intOf(parts[0]!), i = intOf(parts[1]!);
        return pid !== null && i !== null && store.getPage(pid) && store.validSlot(i) ? [pid, i] : null;   // aqui i é o slot da página (a placa usa o índice da grade, convertido)
      };
      const pageName = (id: number) => store.getPage(id)?.name;
      const headerText = (): string => {
        const pg = store.getPage(store.cfg.current)!, top = store.topPages(), n = top.length, idx = top.indexOf(pg) + 1;
        const suf = n > 1 && pg.parent === undefined ? `  ${idx}/${n}` : ''; let name = pg.name;   // subpasta: só o nome, sem "2/3"
        while (name && textWidth(name + suf, 12) > 150) name = strip(slice(name, 0, [...name].length - 1));
        return name + suf;
      };
      // ================= GET =================
      if (method === 'GET') {
        if (p === '/api/deck') {   // placa: sempre a página atual
          if (!boardOk(req, res)) return;
          const sc = parseScreen(url.searchParams.get('w'), url.searchParams.get('h'), url.searchParams.get('ppi'));   // a placa informa a tela (firmware antigo não informa: fica a última conhecida)
          if (sc && profiles.onScreen(sc)) console.log(`[placa] tela ${sc.w}x${sc.h} (${sc.ppi} ppi): perfil "${profiles.active.name}", grade recalculada`);
          const via = req.headers['x-deck-via'] === 'usb' ? 'USB' : remote(req);   // pedido repetido pela ponte do cabo (usb.ts)
          if (board.ip !== via) console.log(`[placa] conectada: ${via}`);
          if (now() - board.ts > 30) touched();   // a placa acabou de (re)conectar: o tempo sem uso começa agora
          board.ip = via; board.ts = now(); hooks.lanPeer = () => (now() - board.ts < 120 ? board.ip ?? undefined : undefined);
          board.saRev = url.searchParams.get('sa') ?? undefined; board.caps = new Set((url.searchParams.get('cap') ?? '').split(',').filter(Boolean)); board.fill = Number(url.searchParams.get('fill')) || 0; board.batMv = Number(url.searchParams.get('bmv')) || 0;   // fill: pixels/s que a placa aguenta animar
          const screen = boardScreen();
          if (screen) {   // computador bloqueado ou em repouso: a tela de bloqueio no lugar da página (um botão do tamanho da tela; firmware antigo: a imagem repartida pela grade)
            const sc2 = store.settings.screen, g2 = store.geom, tiled = board.caps.has('tiles');
            const rects: Rect[] = tiled ? [{ x: 0, y: 0, w: sc2.w, h: sc2.h }] : Array.from({ length: g2.count }, (_, k) => ({ x: 5 + (k % g2.cols) * (g2.w + 6), y: g2.top + Math.floor(k / g2.cols) * (g2.h + 6), w: g2.w, h: g2.h }));
            const lk = await lockImages(sc2, rects, screen); boardShows = lk.bufs; staleTouch = 2;
            if (url.searchParams.get('woke') === '1') touched();
            const common = { rev: store.cfg.rev, bl: lk.light === null ? displayBl() : Math.round(lk.light * 2.55), blu: displayBl(), ss: lk.ss, off: display.off || lk.dark, ...takePowerOff(), page: '', sa: saRev(), t: Math.floor(Date.now() / 1000) };
            return send(res, 200, tiled
              ? { ...common, cols: 2, rows: 2, w: sc2.w, h: sc2.h, bar: 8, font: 12, top: 0, tiles: true, buttons: [{ i: 0, x: 0, y: 0, w: sc2.w, h: sc2.h, bar: 8, label: '', fs: 12, img: lk.revs[0] }] }
              : { ...common, cols: g2.cols, rows: g2.rows, w: g2.w, h: g2.h, bar: g2.bar, font: g2.font, top: g2.top, buttons: rects.map((_, k) => ({ label: '', fs: 12, img: lk.revs[k] })) });
          }
          boardShows = null; if (staleTouch) staleTouch--;
          if (url.searchParams.get('woke') === '1') { display.off = false; touched(); }   // acordou por toque
          const off = display.off || idleOff();
          const pg = store.getPage(store.cfg.current)!;
          const g = store.geom, boardIdx = Array.from({ length: g.count }, (_, k) => k);
          if (board.caps.has('tiles')) {   // firmware que desenha botões juntados: lista de botões com retângulo, faixa e texto de cada um (só os visíveis; células cobertas não aparecem)
            const tiles = store.boardTiles(pg.id), revs = DEFAULT_NAMES ? null : await Promise.all(tiles.map((t) => rawRev(store, t.pid, t.slot, true))), anims = board.caps.has('anim') ? animTiles(store, pg.id, tiles, await animUnders(store, tiles)) : [], lim = planLimits(anims, board.fill), animBy = new Map<number, { n: number; rev: number }>();
            await warmAnims(anims, lim);
            for (const at of anims) { try { const a = tileAnimReady(at, lim); if (a) animBy.set(at.i, { n: a.n, rev: animRev(at, lim) }); } catch (e) { console.log(`[anim] ${path.basename(at.key)}: ${e instanceof Error ? e.message : e}`); } }   // GIF com problema: o botão fica estático
            return send(res, 200, { rev: store.cfg.rev, bl: displayBl(), off, ...takePowerOff(), page: headerText(), sa: saRev(), t: Math.floor(Date.now() / 1000), cols: g.cols, rows: g.rows, w: g.w, h: g.h, bar: g.bar, font: g.font, top: g.top, tiles: true,
              buttons: tiles.map((t, ti) => { const bt = store.getButton(t.pid, t.slot)!, tb = store.tileBox(t.c, t.r), f = boardLabel(store, t.pid, t.slot, tb); const sa = bt.action; return { i: t.i, x: t.x, y: t.y, w: t.w, h: t.h, bar: tb.bar, label: f.label, fs: f.fs, img: revs ? revs[ti] : store.revOf(t), ...((animBy.get(t.i)?.n ?? 0) > 1 && !noticeOf(t.pid, t.slot) ? { anim: animBy.get(t.i) } : {}),   // com aviso na tela, o GIF para: os quadros não o têm
                ...(sa?.type === 'slider' && board.caps.has('slide') ? { sl: { o: sliderAxis(sa, t.c, t.r), v: levelOf(`${t.pid}:${t.slot}`), r: isAbsolute(sa) ? 0 : 1, c: sliderColor(sa as unknown as SliderAct) } } : {}) }; }) });
          }
          const lt = store.boardTiles(pg.id, false), lrevs = DEFAULT_NAMES ? null : await Promise.all(lt.map((t) => rawRev(store, t.pid, t.slot, false)));   // firmware sem botões juntados: a versão também é pelo conteúdo
          return send(res, 200, { rev: store.cfg.rev, bl: displayBl(), off, ...takePowerOff(), page: headerText(), sa: saRev(), t: Math.floor(Date.now() / 1000), cols: g.cols, rows: g.rows, w: g.w, h: g.h, bar: g.bar, font: g.font, top: g.top,   // grade, botão e faixa do nome: a placa monta a tela com isto
            buttons: boardIdx.map((k) => { const ti = lt.findIndex((x) => x.i === k), t = lt[ti]!, f = boardLabel(store, t.pid, t.slot, g); return { label: f.label, fs: f.fs, img: lrevs ? lrevs[ti] : store.revOf(t) }; }) });
        }
        if (p.startsWith('/api/anim/') && p.endsWith('.bin')) {   // placa: quadros do GIF do botão i (u16 n, u16 reservado, n x u16 atraso, n quadros RGB565)
          if (!boardOk(req, res)) return;
          if (boardShows) return send(res, 404, { erro: 'sem animação' });
          const i = intOf(p.slice(10, -4)), tiles = store.boardTiles(store.cfg.current), anims = animTiles(store, store.cfg.current, tiles, await animUnders(store, tiles)), at = anims.find((x) => x.i === i);
          if (!at) return send(res, 404, { erro: 'sem animação' });
          const lim = planLimits(anims, board.fill); await warmAnims([at], lim, 2000);
          try { const a = tileAnimReady(at, lim); return a ? send(res, 200, encodeAnim(a), 'application/octet-stream') : send(res, 404, { erro: 'sem animação' }); } catch { return send(res, 404, { erro: 'GIF inválido' }); }
        }
        if (p === '/api/sa') {   // placa: perfil autônomo (leva segredos: só com o token da placa ou pelo cabo)
          if (!boardOk(req, res)) return;
          const prof = buildProfile(store); if (!prof) return send(res, 404, { erro: 'sem perfil autônomo' });
          return send(res, 200, prof);
        }
        if (p.startsWith('/api/sa/img/') && p.endsWith('.raw')) {   // placa: imagem pronta (RGB565) de um botão do perfil
          if (!boardOk(req, res)) return;
          const prof = buildProfile(store), i = intOf(p.slice(12, -4)), t = prof?.tiles.find((x) => x.i === i), pg = prof ? store.getPage(getStandalone().page!) : null;
          const tile = pg && i !== null ? store.tiles(pg.id).find((x) => x.i === i) : null;
          if (!prof || !t || !tile || !pg || t.wd) return send(res, 404, { erro: '?' });   // relógio/clima a placa desenha sozinha
          return send(res, 200, await renderRaw(itemStore(store, pg.id, tile.slot, 0), pg.id, tile.slot, true, false), 'application/octet-stream');   // modo autônomo: só o item 1 do carrossel
        }
        if (p.startsWith('/api/sa/icon/') && p.endsWith('.raw')) {   // placa: ícone do clima 48x48 (RGB565)
          if (!boardOk(req, res)) return;
          const cv = iconCanvas(p.slice(13, -4)); if (!cv) return send(res, 404, { erro: '?' });
          return send(res, 200, toRgb565(cv), 'application/octet-stream');
        }
        if (p.startsWith('/api/img/') && (p.endsWith('.raw') || p.endsWith('.z'))) {   // placa: botão i da página atual (.z: o mesmo RGB565 em deflate bruto; sem ganho, vai o RGB565 cru: tamanho == w*h*2 diz qual veio)
          if (!boardOk(req, res)) return;
          const z = p.endsWith('.z'), i = intOf(p.slice(9, z ? -2 : -4));
          if (boardShows) { const b = i === null ? undefined : boardShows[i]; return b ? send(res, 200, z ? deflated(b) : b, 'application/octet-stream') : send(res, 404, { erro: '?' }); }
          const tiles = board.caps.has('tiles'), src = i === null ? null : store.boardSource(i, tiles);
          if (!src) return send(res, 404, { erro: '?' });   // com botões juntados só existem as imagens dos botões visíveis (células cobertas: 404)
          const raw = await renderRaw(store, src.pid, src.slot, tiles);
          const shown = store.getButton(src.pid, src.slot); if (shown) boardSaw(shown);   // carrossel: a placa já tem o item novo
          return send(res, 200, z ? deflated(raw) : raw, 'application/octet-stream');
        }
        if (!localOnly(req, res)) return;
        if (p === '/' || p === '/index.html') return send(res, 200, fs.readFileSync(path.join(WEB, 'index.html')), 'text/html');
        if (p === '/api/i18n') return send(res, 200, { lang: getLang(), auto: espStore.settings.lang === undefined, langs: LANG_NAMES, dict: dictFor() });   // dicionário da página (auto: idioma ainda não escolhido)
        if (p === '/api/copy') { if (!localOnly(req, res)) return; return send(res, 200, { clip: clipSummary(clip) }); }
        if (p === '/api/config') return send(res, 200, { ...store.cfg, ops: PAGE_OPS, modes: MULTI_MODES });
        if (p === '/n4.js') return send(res, 200, fs.readFileSync(path.join(WEB, 'n4.js')), 'text/javascript');
        if (p === '/bg.js') return send(res, 200, fs.readFileSync(path.join(WEB, 'bg.js')), 'text/javascript');
        if (p === '/d200.js') return send(res, 200, fs.readFileSync(path.join(WEB, 'd200.js')), 'text/javascript');
        if (p === '/update.js') return send(res, 200, fs.readFileSync(path.join(WEB, 'update.js')), 'text/javascript');
        if (p === '/api/update') { if (!localOnly(req, res)) return; return send(res, 200, updateState()); }   // versão nova do app (só dentro do app)
        if (p === '/copy.js') return send(res, 200, fs.readFileSync(path.join(WEB, 'copy.js')), 'text/javascript');
        if (p === '/car.js') return send(res, 200, fs.readFileSync(path.join(WEB, 'car.js')), 'text/javascript');
        if (p === '/n4.css') return send(res, 200, fs.readFileSync(path.join(WEB, 'n4.css')), 'text/css');
        if (p === '/api/devices') {
          // A página só lista o aparelho com connected, present ou configured. present = há sinal dele agora, com folga para não piscar (placa em Wi-Fi consulta de tempos em tempos),
          // ou espera uma providência do usuário (pareamento; USB ocupado pelo programa oficial). configured = o usuário montou algo nele, ou desligou o uso dele (é onde se religa)
          const ago = board.ts ? now() - board.ts : null, st = n4?.status() ?? N4_OFF, st2 = d200?.status() ?? D200_OFF, pairingOpen = pairing.until > now();
          const conf = (w: Workspace) => w.profiles.hasContent(), live = (s: { state: string; plugged?: boolean }) => s.state === 'connected' || s.state === 'busy' || (s.state === 'unavailable' && !!s.plugged);   // plugado e não abriu: aparece, com o erro
          return send(res, 200, [{ id: 'esp', name: 'Stream Deck ESP', connected: ago !== null && ago < 8, present: (ago !== null && ago < 30) || now() - (board.unpaired_ts ?? 0) < 30 || pairingOpen, configured: conf(workspaces.get('esp')), pairing: pairingOpen },
            ...(workspaces.has('n4') ? [{ id: 'n4', name: 'MiraBox N4 Pro', connected: st.state === 'connected', present: live(st), configured: conf(workspaces.get('n4')) || (!!n4 && !st.enabled), status: st }] : []),
            ...(workspaces.has('d200') ? [{ id: 'd200', name: `Ulanzi ${st2.model ?? 'D200'}`, connected: st2.state === 'connected', present: live(st2), configured: conf(workspaces.get('d200')) || (!!d200 && !st2.enabled), status: st2 }] : [])]);
        }
        if (p === '/deck-ui.js') return send(res, 200, fs.readFileSync(path.join(WEB, 'deck-ui.js')), 'text/javascript');   // SDK das telas de configuração dos plugins
        if (p.startsWith('/plugins/')) {   // arquivos da tela de configuração dos plugins (HTML, scripts, imagens; nunca arquivos de dados/segredos)
          const f = host?.staticFile(p); if (!f) return send(res, 404, { erro: 'não encontrado' });
          return send(res, 200, f.ctype === 'text/html' ? themedFile(fs.readFileSync(f.file)) : fs.readFileSync(f.file), f.ctype);
        }
        if (p === '/pi-theme.css' || p === '/pi-legacy.css') return send(res, 200, fs.readFileSync(path.join(WEB, p.slice(1))), 'text/css');   // tema das telas de plugin
        if (p === '/api/plugins') return send(res, 200, { enabled: !!host, rev: host?.rev ?? 0, plugins: host ? host.list() : [], dev: host ? host.devInfo() : { watch: false, links: {} } });
        if (p === '/api/store') {   // loja de plugins: só consulta quando a tela é aberta (?cache=1 redesenha sem ir à rede)
          if (!loja) return send(res, 400, { erro: 'plugins desativados' });
          return send(res, 200, await loja.view(url.searchParams.get('cache') === '1'));
        }
        if (p === '/api/plugins/available') return send(res, 200, host ? host.availableToImport() : []);
        if (p.startsWith('/api/button/') && p.endsWith('/plugin')) {   // atribuição atual e URL da tela de configuração do plugin
          const k = ids(p, '/api/button/', '/plugin'); if (!k) return send(res, 404, { erro: '?' });
          return send(res, 200, { pi: host?.piUrl(k[0], k[1], url.searchParams.get('item') ?? undefined) ?? null });   // ?item=<actionid>: um item do carrossel
        }
        if (p.startsWith('/api/page-icon/') && p.endsWith('.png')) {   // aba da página na configuração: ícone do app vinculado
          const pid = intOf(p.slice(15, -4)); if (pid === null || !store.getPage(pid)) return send(res, 404, { erro: '?' });
          const f = await pageIconFile(store, pid); if (!f) return send(res, 404, { erro: 'sem ícone' });
          return send(res, 200, fs.readFileSync(f), 'image/png');
        }
        if (p === '/api/apps') return send(res, 200, listApps());
        if (p === '/api/blocks') return send(res, 200, {   // blocos prontos, modelos de página e perfis por app (blocks.ts); os nomes já vêm no idioma escolhido
          blocks: blocksFor(store.layout).map((b) => ({ id: b.id, name: tr(b.name), desc: tr(b.desc), c: b.sizes[0]![0], r: b.sizes[0]![1] })),
          templates: templatesFor(store.layout).map((t) => ({ id: t.id, name: tr(t.name), desc: tr(t.desc) })),
          profiles: PROFILES.map((x) => ({ id: x.id, name: x.name, keys: x.keys.length })) });
        if (p === '/api/audio-apps') return send(res, 200, { apps: await (platform.audioApps?.() ?? Promise.resolve([] as string[])).catch(() => [] as string[]) });   // apps com som agora (sugestões do mixer)
        if (p === '/api/standalone') { void ensureLocation().catch(() => {}); const s = getStandalone(); return send(res, 200, { ...s, tzEffective: s.tz || Intl.DateTimeFormat().resolvedOptions().timeZone, rev: saRev(), boardRev: board.saRev ?? null, oldFirmware: oldFirmware(), report: offlineReport(store) }); }   // configurações do modo autônomo / relógio / clima
        if (p === '/api/standalone/geocode') { if (!localOnly(req, res)) return; try { return send(res, 200, await geocode(url.searchParams.get('q') ?? '')); } catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : String(e) }); } }
        if (p === '/api/usb') return send(res, 200, usb?.status() ?? { enabled: false, state: 'off', port: null, board: null, requests: 0, error: null });   // estado da conexão por cabo
        if (p === '/api/resources') return send(res, 200, await readResources());   // CPU/RAM/GPU do computador (plugin "Monitor de Recursos")
        if (p === '/api/status' && ws.id === 'n4') {
          const st = n4?.status() ?? N4_OFF;
          return send(res, 200, { recoveries, connected: st.state === 'connected', n4: st, press: lastPressOf(store), ips: lanIps(), port: PORT, current: store.cfg.current, rev: store.cfg.rev, pluginsRev: host?.rev ?? 0, pv: pluginVers(store), car: carShown(store), notice: latestNotice(), ...(focus ? focus.status() : { front: null, enabled: false, on: false }),
            profile: { id: profiles.active.id, name: profiles.active.name, board: boardKey(store.settings.screen), notice: profiles.notice }, notif: { unread: unreadCount() } });
        }
        if (p === '/api/status' && ws.id === 'd200') {
          const st = d200?.status() ?? D200_OFF;
          return send(res, 200, { recoveries, connected: st.state === 'connected', d200: st, press: lastPressOf(store), ips: lanIps(), port: PORT, current: store.cfg.current, rev: store.cfg.rev, pluginsRev: host?.rev ?? 0, pv: pluginVers(store), car: carShown(store), notice: latestNotice(), ...(focus ? focus.status() : { front: null, enabled: false, on: false }),
            profile: { id: profiles.active.id, name: profiles.active.name, board: boardKey(store.settings.screen), notice: profiles.notice }, notif: { unread: unreadCount() } });
        }
        if (p === '/api/status') {
          const ago = board.ts ? now() - board.ts : null;
          return send(res, 200, { recoveries, paired: pairing.delivered?.ip ?? null, board_ip: board.ip, ago, connected: ago !== null && ago < 8, press: lastPressOf(store), ips: lanIps(), port: PORT, battery: batteryInfo(board.batMv), display: { ...display, idle: idleOff() }, ...(access.open() ? { openToLocalUsers: true } : {}), current: store.cfg.current, rev: store.cfg.rev, pluginsRev: host?.rev ?? 0, pv: pluginVers(store), car: carShown(store), notice: latestNotice(), ...(focus ? focus.status() : { front: null, enabled: false, on: false }),
            profile: { id: profiles.active.id, name: profiles.active.name, board: boardKey(store.settings.screen), notice: profiles.notice }, notif: { unread: unreadCount() }, pairing: Math.max(0, Math.trunc(pairing.until - now())), unpaired_ip: now() - (board.unpaired_ts ?? 0) < 10 ? (board.unpaired_ip ?? null) : null });
        }
        if (p === '/api/notifications') { if (!localOnly(req, res)) return; return send(res, 200, { unread: unreadCount(), items: listNotices() }); }   // lista para o painel da página
        if (p === '/api/notify/token') { if (!localOnly(req, res)) return; return send(res, 200, { token: notifyToken, port: PORT }); }   // mostrado na página para colar nas opções da extensão
        if (p === '/api/backup') {   // exporta a configuração (botões, páginas, imagens, grade) num arquivo; ?secrets=1 inclui tokens e senhas
          const body = Buffer.from(JSON.stringify(fullBackup(ws, url.searchParams.get('secrets') === '1'))), stamp = new Date().toISOString().slice(0, 10);
          res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': body.length, 'Content-Disposition': `attachment; filename="stream-deck-esp-backup-${stamp}.json"`, 'Cache-Control': 'no-store', Connection: 'close' }); return res.end(body);
        }
        if (p === '/api/commands') return send(res, 200, { allow: commandsAllowed() });   // permissão de "Executar comando" (só deste computador)
        if (p === '/api/lock-policy') return send(res, 200, { available: lockEvents(), ignore: ignoreWhenLocked() });
        if (p === '/api/screensaver') return send(res, 200, { available: lockEvents(), modes: modesFor(saverKey(ws)), sleeps: sleepsFor(saverKey(ws)), standalone: saverKind(ws) === 'esp' && saRev() !== '0', max: SAVER_MAX_IMAGES, ...getSaver(saverKey(ws)) });
        if (p === '/api/screensaver/preview.png') { const sc = store.settings.screen; return send(res, 200, await saverPreview(saverKind(ws), sc.w, sc.h, getSaver(saverKey(ws)), Number(url.searchParams.get('i')) || 0, url.searchParams.get('for') === 'sleep'), 'image/png'); }
        if (p.startsWith('/api/screensaver/image/')) { const f = saverImagePath(p.slice(23)); return f ? send(res, 200, fs.readFileSync(f), 'image/jpeg') : send(res, 404, { erro: '?' }); }
        if (p === '/api/icones') return send(res, 200, iconIndex());   // pacote local de ícones: índice de busca/categorias (nada vem da internet)
        if (p.startsWith('/api/icone/') && p.endsWith('.svg')) {   // /api/icone/l/house.svg?c=ffffff&w=2 (l = Lucide, s = logo de marca)
          const id = p.slice(11, -4).replace('/', ':'), c = '#' + (url.searchParams.get('c') || 'ffffff'), ic = ICON_ID.test(id) && HEX.test(c) ? iconSvg(id, c, Number(url.searchParams.get('w')) || 2) : null;
          return ic ? send(res, 200, ic.svg, 'image/svg+xml') : send(res, 404, { erro: '?' });
        }
        if (p.startsWith('/api/upload/')) {   // imagem/GIF enviado a um botão (a configuração mostra o GIF animado)
          const name = decodeURIComponent(p.slice(12));
          if (!/^p\d+_b\d+_\d+\.(png|gif)$/.test(name) || !fs.existsSync(path.join(UPLOADS, name))) return send(res, 404, { erro: '?' });
          return send(res, 200, fs.readFileSync(path.join(UPLOADS, name)), name.endsWith('.gif') ? 'image/gif' : 'image/png');
        }
        if (p.startsWith('/api/preview/') && p.endsWith('.png')) {
          const k = ids(p, '/api/preview/', '.png'); if (!k) return send(res, 404, { erro: '?' });
          const n = url.searchParams.get('item'), from = n !== null && store.getButton(k[0], k[1])!.car ? itemStore(store, k[0], k[1], Number(n) || 0) : store;   // ?item=N: prévia de um item do carrossel
          return send(res, 200, await (store.knobs ? renderSurfacePreview : store.layout ? renderD200Preview : renderPreview)(from, k[0], k[1]), 'image/png');
        }
        if (p === '/api/profiles') return send(res, 200, { active: profiles.active.id, board: boardKey(store.settings.screen), profiles: profiles.list(), notice: profiles.notice });
        if (p === '/api/settings') return send(res, 200, { ...store.settings, os: platform.id, geom: store.geom, limits: limitsFor(store.settings.screen, store.settings.model), stride: STRIDE, dock: store.cfg.dock ?? null,
          ...(store.layout ? { lang: espStore.settings.lang, model: store.layout.model, layout: store.layout, ...(store.knobs ? { ctl: CTL } : {}), ...ws.display!.get() } : {}) });   // grade e fonte atuais + geometria resultante
        if (p === '/api/fit') return send(res, 200, fitLabel(slice(url.searchParams.get('text') ?? '', 0, 200), false, store.geom));   // como o texto ficará na placa
        return send(res, 404, { erro: 'não encontrado' });
      }

      // ================= POST =================
      if (method === 'POST') {
        if (p === '/api/pair') {   // placa: recebe o token se a janela de pareamento estiver aberta (aberta pelo botão "Parear placa" na página local)
          if (!isBoard(req)) return send(res, 403, { erro: 'somente a placa' });
          board.unpaired_ip = remote(req); board.unpaired_ts = now();
          if (now() < pairing.until) { pairing.until = 0; pairing.delivered = { ip: remote(req), at: now() }; console.log(`[pareamento] token entregue a ${remote(req)}`); return send(res, 200, { token }); }
          return send(res, 403, { erro: 'pareamento fechado' });
        }
        if (p.startsWith('/api/slide/')) {   // placa: dedo arrastando num botão-controle (v = posição 0-1000 ao longo do botão, p = 0 encostou / 1 arrastando / 2 soltou). Token como no toque
          if (!boardOk(req, res)) return;
          if (swallowTouch()) return send(res, 200, { ok: true, quiet: true });
          if (boardBlocked()) return send(res, 423, { ok: false, err: 'computador bloqueado' });
          touched();
          const bi = intOf(p.slice(11)), src = bi === null ? null : store.boardSource(bi, board.caps.has('tiles')), v = Number(url.searchParams.get('v')), ph = Number(url.searchParams.get('p') ?? 1);
          const act = src ? store.getButton(src.pid, src.slot)?.action : null;
          if (bi === null || !src || act?.type !== 'slider' || !Number.isFinite(v) || ![0, 1, 2].includes(ph)) return send(res, 404, { erro: '?' });
          const r = slide(`${src.pid}:${src.slot}`, act as unknown as SliderAct, v, ph);
          if (ph === 2 && r.err) console.log(`[slider ${bi}] ${r.err}`);
          return send(res, 200, { ok: !r.err, v: r.level, err: r.err });
        }
        if (p === '/api/swipe/next' || p === '/api/swipe/prev') {   // placa: deslizar o dedo na grade troca de página (como os botões Próxima/Anterior)
          if (!boardOk(req, res)) return;
          if (swallowTouch()) return send(res, 200, { ok: true, quiet: true });
          if (boardBlocked()) return send(res, 423, { ok: false, msg: 'computador bloqueado', toast: tr('computador bloqueado') });
          touched();
          const [ok, msg] = await ACTIONS.page!({ type: 'page', op: p.endsWith('next') ? 'next' : 'prev' }, { store, btn: [store.cfg.current, 0] });
          return send(res, ok ? 200 : 500, { ok, msg, quiet: true });
        }
        if (p.startsWith('/api/press/')) {   // placa (token no X-Deck: também impede disparo por páginas web de outros sites)
          if (!boardOk(req, res)) return;
          if (swallowTouch()) return send(res, 200, { ok: true, quiet: true });
          if (boardBlocked()) return send(res, 423, { ok: false, msg: 'computador bloqueado', toast: tr('computador bloqueado') });
          touched();
          const bi = intOf(p.slice(11)), src = bi === null ? null : store.boardSource(bi, board.caps.has('tiles'));
          if (bi === null || !src) return send(res, 404, { erro: '?' });
          const r = await press(store, src.pid, src.slot, { hold: url.searchParams.get('long') === '1', index: bi, board: true });   // ?long=1: botão segurado (ação alternativa)
          return send(res, r.ok ? 200 : 500, r);   // quiet: navegação, a placa não mostra aviso
        }
        if (p === '/api/notify') {   // extensão do Chrome (extension/): token próprio no X-Deck-Notify; só aceita pedidos do próprio computador
          const host = hostName(req.headers.host || '');
          if (!['127.0.0.1', '::1'].includes(remote(req)) || !['localhost', '127.0.0.1', '[::1]'].includes(host)) return send(res, 403, { erro: 'somente localhost' });
          if (!safeEq(String(req.headers['x-deck-notify'] || ''), notifyToken)) return send(res, 401, { erro: 'token inválido' });
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 8192); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          const n = pushNotice({ source: d?.source, title: d?.title, body: d?.body, tag: d?.tag });
          return send(res, n ? 200 : 429, n ? { ok: true, id: n.id } : { erro: 'aviso vazio ou limite por minuto' });
        }
        if (!localOnly(req, res)) return;
        if (p === '/api/notices/dismiss') { recoveries.length = 0; pairing.delivered = null; return send(res, 200, { ok: true }); }
        if (p === '/api/lock-policy') {   // ignorar a placa com a tela bloqueada (só localhost e só JSON)
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 200); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (typeof d?.ignore !== 'boolean') return send(res, 400, { erro: 'pedido inválido' });
          setIgnoreWhenLocked(d.ignore); return send(res, 200, { ok: true, ignore: ignoreWhenLocked() });
        }
        if (p === '/api/screensaver') {   // o que este aparelho mostra com o computador bloqueado ou em repouso
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 4000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          const next = setSaver(saverKey(ws), d);
          return next ? send(res, 200, { ok: true, ...next }) : send(res, 400, { erro: 'pedido inválido' });
        }
        if (p === '/api/screensaver/image') {   // corpo = a imagem (mesmas conferências do fundo)
          if (!needType(req, res, /^application\/octet-stream/i)) return;
          let body: Buffer; try { body = await readBody(req, BG_MAX_BYTES + 1); } catch { return send(res, 400, { erro: 'arquivo de fundo grande demais (máximo 25 MB)' }); }
          try { return send(res, 200, { ok: true, name: await addSaverImage(saverKey(ws), body, url.searchParams.get('for') === 'sleep') }); } catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : 'imagem de fundo inválida' }); }
        }
        if (p === '/api/update') {   // verificar, instalar (só pelo clique) e ligar/desligar a verificação: repassado ao app
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 200); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          return requestUpdate(d) ? send(res, 200, { ok: true }) : send(res, 400, { erro: 'pedido inválido' });
        }
        if (p === '/api/commands') {   // liga/desliga "Executar comando". Só localhost e da nossa página (localOnly), e só JSON
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 200); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (typeof d?.allow !== 'boolean') return send(res, 400, { erro: 'pedido inválido' });
          allowCommands(d.allow); console.log(`[comando] executar comandos: ${d.allow ? 'ligado' : 'desligado'}`);
          return send(res, 200, { ok: true, allow: commandsAllowed() });
        }
        if (p === '/api/n4' || p === '/api/n4/display' || p === '/api/n4/mock/event') {   // MiraBox N4: ligar/desligar, brilho/LEDs/repouso, evento no aparelho virtual
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 1000); if (d === null || typeof d !== 'object') throw new Error('x'); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (p === '/api/n4') { if (!n4 || typeof d.enabled !== 'boolean') return send(res, 400, { erro: 'pedido inválido' }); n4.setEnabled(d.enabled); return send(res, 200, { ok: true, ...n4.status() }); }
          if (p === '/api/n4/display') {
            const prefs = workspaces.has('n4') ? workspaces.get('n4').display! : null;
            if (!prefs) return send(res, 404, { erro: 'dispositivo indisponível' });
            return prefs.set(d) ? send(res, 200, { ok: true, ...prefs.get() }) : send(res, 400, { erro: 'pedido inválido' });
          }
          const ev = deviceEvent(d);
          if (!ev) return send(res, 400, { erro: 'evento inválido' });
          return n4?.inject(ev) ? send(res, 200, { ok: true }) : send(res, 404, { erro: 'dispositivo indisponível' });
        }
        if (p === '/api/d200' || p === '/api/d200/display' || p === '/api/d200/mock/event') {   // Ulanzi D200: ligar/desligar, brilho/repouso, evento no aparelho virtual
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 1000); if (d === null || typeof d !== 'object') throw new Error('x'); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (p === '/api/d200') { if (!d200 || typeof d.enabled !== 'boolean') return send(res, 400, { erro: 'pedido inválido' }); d200.setEnabled(d.enabled); return send(res, 200, { ok: true, ...d200.status() }); }
          if (p === '/api/d200/display') {
            const prefs = workspaces.has('d200') ? workspaces.get('d200').display! : null;
            if (!prefs) return send(res, 404, { erro: 'dispositivo indisponível' });
            return prefs.set(d) ? send(res, 200, { ok: true, ...prefs.get() }) : send(res, 400, { erro: 'pedido inválido' });
          }
          const ev = d200Event(d);
          if (!ev) return send(res, 400, { erro: 'evento inválido' });
          return d200?.inject(ev) ? send(res, 200, { ok: true }) : send(res, 404, { erro: 'dispositivo indisponível' });
        }
        if (p === '/api/background/plate') {   // placas atrás de textos e widgets sobre o fundo: 0 (transparente) a 75 %
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 200); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (!PLATES.includes(d?.value)) return send(res, 400, { erro: 'pedido inválido' });
          if (d.value) store.cfg.plate = d.value; else delete store.cfg.plate;
          for (const pg of store.cfg.pages) pg.buttons.forEach((b, i) => { b.imgrev++; invalidateRaw(pg.id, i); });
          store.bumpAll(); store.save(); return send(res, 200, { ok: true });
        }
        if ((p === '/api/background' || p === '/api/background/clear') && ws.id === 'd200') return send(res, 400, { erro: 'este aparelho ainda não mostra fundo' });
        if (p === '/api/background' || p === '/api/background/clear') {   // fundo atrás dos botões: enviar (corpo = imagem, GIF ou quadros de vídeo) ou tirar; ?page=<id> (sem = todas as páginas)
          const q = url.searchParams.get('page'), pgb = q === null ? null : store.getPage(Number(q));
          if (q !== null && !pgb) return send(res, 404, { erro: '?' });
          let next: Background | undefined;
          if (p === '/api/background') {
            if (!needType(req, res, /^application\/octet-stream/i)) return;
            const area = url.searchParams.get('area') === 'strip' ? 'strip' : 'full';
            let body: Buffer; try { body = await readBody(req, BG_MAX_BYTES + 1); } catch { return send(res, 400, { erro: 'arquivo de fundo grande demais (máximo 25 MB)' }); }
            try { next = { file: await saveBackground(body), ...(store.knobs ? { area } : {}) }; } catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : 'imagem de fundo inválida' }); }
          } else {
            if (!needType(req, res, /^application\/json/i)) return;
            let d: any; try { d = await readJson(req, 200); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
            next = d?.none === true && pgb ? { file: '' } : undefined;   // none: a página fica sem fundo mesmo havendo um para todas
          }
          const before = bgFiles(store.cfg), target: { bg?: Background } = pgb ?? store.cfg;
          if (next) target.bg = next; else delete target.bg;
          for (const pg of store.cfg.pages) pg.buttons.forEach((b, i) => { b.imgrev++; invalidateRaw(pg.id, i); });   // prévia e placa redesenham
          store.bumpAll(); store.save();
          if (profiles.safeToSweep()) { const used = profiles.usedImages(); for (const f of before) if (!used.has(f)) fs.rmSync(path.join(UPLOADS, f), { force: true }); }
          return send(res, 200, { ok: true });
        }
        if (p === '/api/notifications/clear') { clearNotices(); return send(res, 200, { ok: true }); }
        if (p === '/api/notifications/dismiss') { let d: any; try { d = await readJson(req, 200); } catch { return send(res, 400, { erro: 'pedido inválido' }); } return send(res, dismissNotice(Number(d?.id)) ? 200 : 404, { ok: true }); }
        if (p === '/api/notify/token/reset') { notifyToken = newToken(); fs.writeFileSync(NOTIFY_TOKEN_FILE, notifyToken, { mode: 0o600 }); fs.chmodSync(NOTIFY_TOKEN_FILE, 0o600); return send(res, 200, { token: notifyToken }); }
        if (p.startsWith('/api/merge/') || p.startsWith('/api/unmerge/')) {   // juntar c x r células num só botão / separar
          const mg = /^\/api\/merge\/(\d+)$/.exec(p), um = /^\/api\/unmerge\/(\d+)\/(\d+)$/.exec(p), pid = Number((mg ?? um)?.[1] ?? -1), pgm = store.getPage(pid);
          if ((!mg && !um) || !pgm) return send(res, 400, { erro: 'pedido inválido' });
          let slots: number[];
          if (mg) {
            let d: any; try { d = await readJson(req, 1000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
            const err = store.merge(pid, Number(d.slot), Number(d.c), Number(d.r)); if (err) return send(res, 400, { erro: err });
            slots = store.rectSlots(Number(d.slot), Number(d.c), Number(d.r));
          } else {
            const slot = Number(um![2]), sp = store.spanOf(pid, slot); if (!store.unmerge(pid, slot)) return send(res, 400, { erro: 'este botão não está juntado' });
            slots = store.rectSlots(slot, sp.c, sp.r);
          }
          for (const i of slots) { const bt = pgm.buttons[i]; if (bt) { bt.imgrev++; invalidateRaw(pid, i); store.bumpSlot(pid, i); } }
          store.cfg.rev++; store.save(); return send(res, 200, { ok: true });
        }
        if (p.startsWith('/api/swap/')) {   // arrastar e soltar na grade: troca dois botões de lugar (um deles pode estar vazio = mover)
          const m = /^\/api\/swap\/(\d+)\/(\d+)\/(\d+)$/.exec(p); const pg = m && store.getPage(Number(m[1]));
          const a = m ? Number(m[2]) : -1, b = m ? Number(m[3]) : -1;
          if (m && pg && store.knobs) {   // controles do N4: só entre tipos compatíveis (o knob leva junto o aperto e o trecho da faixa)
            const r = store.swapControls(pg.id, a, b); if ('erro' in r) return send(res, 400, r);
            let aviso: string | undefined;
            for (const i of r.slots) { const bt = pg.buttons[i]!; if (bt.car?.switch === 'hold' && controlOf(i).kind === 'zone') { bt.car.switch = 'tap'; aviso = tr('A faixa de toque não tem “segurar”: o carrossel passou a trocar de item ao tocar.'); } }
            for (const i of r.slots) { pg.buttons[i]!.imgrev++; invalidateRaw(pg.id, i); store.bumpSlot(pg.id, i); }
            store.cfg.rev++; store.save(); return send(res, 200, { ok: true, ...(aviso ? { aviso } : {}) });
          }
          if (!m || !pg || a === b || a >= store.slots || b >= store.slots || (store.layout && (!store.validSlot(a) || !store.validSlot(b)))) return send(res, 400, { erro: 'posições inválidas' });
          const sa = store.spanOf(pg.id, a), sb = store.spanOf(pg.id, b), big = sa.c > 1 || sa.r > 1 || sb.c > 1 || sb.r > 1;
          if (big) {   // botão juntado: troca só com outro do mesmo tamanho, ou vai para um retângulo livre
            if (sa.c === sb.c && sa.r === sb.r) { /* mesmo tamanho: troca normal */ }
            else {
              const moving = sa.c > 1 || sa.r > 1 ? { from: a, to: b, sp: sa } : { from: b, to: a, sp: sb }, other = moving.from === a ? sb : sa;
              if (other.c > 1 || other.r > 1) return send(res, 400, { erro: 'botões juntados de tamanhos diferentes não trocam de lugar' });
              const col = moving.to % STRIDE, row = Math.floor(moving.to / STRIDE);
              if (col + moving.sp.c > store.geom.cols || row + moving.sp.r > store.geom.rows) return send(res, 400, { erro: 'o botão juntado não cabe ali' });   // grade visível: fora dela o botão sumiria da tela
              const mine = new Set(store.rectSlots(moving.from, moving.sp.c, moving.sp.r));
              for (const s of store.rectSlots(moving.to, moving.sp.c, moving.sp.r)) {   // o retângulo de destino só pode ter botões vazios e sem outro botão juntado
                if (mine.has(s)) continue; const bt = pg.buttons[s]!;
                if (bt.action || bt.label || bt.image || bt.bg) return send(res, 400, { erro: 'o destino do botão juntado precisa estar vazio' });
                if (store.spanOf(pg.id, s).c > 1 || store.spanOf(pg.id, s).r > 1) return send(res, 400, { erro: 'o destino cruza outro botão juntado' });
              }
              [pg.buttons[a], pg.buttons[b]] = [pg.buttons[b]!, pg.buttons[a]!];
              for (const i of store.rectSlots(moving.from, moving.sp.c, moving.sp.r).concat(store.rectSlots(moving.to, moving.sp.c, moving.sp.r))) { const bt = pg.buttons[i]; if (bt) { bt.imgrev++; invalidateRaw(pg.id, i); store.bumpSlot(pg.id, i); } }
              store.cfg.rev++; store.save(); return send(res, 200, { ok: true });
            }
          }
          [pg.buttons[a], pg.buttons[b]] = [pg.buttons[b]!, pg.buttons[a]!];
          for (const i of [a, b]) { pg.buttons[i]!.imgrev++; invalidateRaw(pg.id, i); store.bumpSlot(pg.id, i); }
          store.cfg.rev++; store.save();   // o salvamento também reenvia aos plugins a nova posição ("coluna_linha") dos botões deles
          return send(res, 200, { ok: true });
        }
        if (p.startsWith('/api/test/')) {
          const k = ids(p, '/api/test/'); if (!k) return send(res, 404, { erro: '?' });
          const t = url.searchParams.get('turn');   // ?turn=1|-1: testa o giro de um knob pela página
          if (t !== null) {
            if (!store.knobs || controlOf(k[1]).kind !== 'dial' || (t !== '1' && t !== '-1')) return send(res, 400, { erro: 'pedido inválido' });
            const r = await turn(store, k[0], k[1], Number(t), false); return send(res, 200, { ok: !r.err, msg: r.err || r.text || 'ok', ...(r.level !== undefined ? { level: r.level } : {}) });
          }
          const item = url.searchParams.get('item'), tb = store.getButton(k[0], k[1])!;
          if (item !== null && tb.car) { setVisible(tb, Number(item) || 0); store.bumpSlot(k[0], k[1]); store.cfg.rev++; host?.queueSync(); }   // "Testar item": o aparelho passa a mostrá-lo
          const [ok, msg] = await runAction(store, k[0], k[1]); return send(res, 200, { ok, msg });
        }
        if (p === '/api/backup') {   // importa um backup (?mode=new: como perfil novo; senão substitui o perfil em uso). O backup é encaixado na grade da placa conectada; se não couber, recusa sem mudar nada
          if (!needType(req, res, /application\/json/i)) return;
          let parsed: ReturnType<typeof parseBackup>, saved: unknown;
          try { const raw = await readJson(req, 300 * 1024 * 1024); saved = raw.screensaver; parsed = parseBackup(raw, store.slots, store.layout); rebaseIds(parsed.cfg, parsed.files, store.idBase); } catch (e) { return send(res, 400, { erro: e instanceof Error && !(e instanceof SyntaxError) ? e.message : 'arquivo de backup inválido' }); }
          const removed = url.searchParams.get('commands') === 'keep' ? 0 : stripCommands(parsed.cfg);   // comandos só entram com a confirmação de quem importa
          const asNew = url.searchParams.get('mode') === 'new', sc = store.settings.screen, bs = parsed.settings as Record<string, unknown>;
          const okFields = parseSettings({ font: bs.font, status: bs.status, ...(bs.lang !== undefined && !store.layout ? { lang: bs.lang } : {}) }, store.settings), grid = (v: unknown, cur: number) => (Number.isInteger(v) && (v as number) >= 2 && (v as number) <= 12 ? (v as number) : cur);
          const base = { ...(typeof okFields === 'string' ? store.settings : okFields), cols: grid(bs.cols, store.settings.cols), rows: grid(bs.rows, store.settings.rows) };
          const fitted = profiles.fit(parsed.cfg, base, sc);
          if ('nofit' in fitted) return send(res, 400, { erro: store.knobs ? 'o backup não cabe na grade do N4 (5x2)' : store.layout ? 'o backup não cabe na grade do D200 (5x3 com a janela larga)' : 'o backup não cabe na grade desta placa: importe com a placa do tamanho original conectada, ou apague botões do backup', nofit: fitted.nofit, from: parsed.profile });
          saveSafetyCopy(path.join(DATA, 'backups'), fullBackup(ws, true));   // rede de segurança do perfil em uso (com segredos, só no disco do usuário como o config.json)
          fs.mkdirSync(UPLOADS, { recursive: true });
          for (const [n, buf] of Object.entries(parsed.files)) fs.writeFileSync(path.join(UPLOADS, n), buf);
          let name = profiles.active.name;
          if (asNew) {
            if (profiles.reg.profiles.length >= 12) return send(res, 400, { erro: 'máximo de 12 perfis' });
            name = parsed.profile.name ?? tr('Importado'); profiles.addImported(name, fitted, sc);
          } else { store.replaceConfig(fitted.cfg); store.setSettings({ ...fitted.settings, screen: sc }); if (saved) await importSaver(saverKey(ws), saved); }   // o screensaver é do aparelho: só ao substituir
          const used = profiles.usedImages();   // imagens de TODOS os perfis (a limpeza de sobras não apaga as dos outros)
          // com algum perfil ilegível ou corrompido guardado, não apaga nada
          if (profiles.safeToSweep()) try { for (const f of fs.readdirSync(UPLOADS)) if (/^p\d+_b\d+_\d+\.(png|gif)$/.test(f) && !used.has(f)) fs.rmSync(path.join(UPLOADS, f), { force: true }); } catch { /* sobras ficam */ }
          const large = Object.entries(parsed.files).filter(([n, b]) => n.endsWith('.gif') && gifProblem(b, GIF_MAX_BYTES)).length;   // ficam (são os dados do usuário); os pesados demais aparecem parados
          return send(res, 200, { ok: true, large, pages: fitted.cfg.pages.length, moved: fitted.moved, removedCommands: removed, grid: `${fitted.settings.cols}x${fitted.settings.rows}`, profile: profiles.active.name, mode: asNew ? 'new' : 'replace', from: parsed.profile });
        }
        if (p.startsWith('/api/button/') && p.endsWith('/favicon')) {   // ação "Abrir um site": baixa o ícone do próprio site (favicon.ts) e o usa como imagem do botão
          const k = ids(p, '/api/button/', '/favicon'); if (!k) return send(res, 404, { erro: '?' });
          let d: any; try { d = await readJson(req, 2000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          const b = store.getButton(k[0], k[1]); if (!b) return send(res, 404, { erro: '?' });
          const site = typeof d?.url === 'string' && d.url ? d.url : b.action?.type === 'url' ? b.action.url : '';
          let png: Buffer;
          try { const tb = store.boxOf(k[0], k[1]); png = composeIcon(await fetchSiteIcon(site), tb.w, tb.h, b.label.trim() ? tb.bar : 0); }
          catch (e) { return send(res, 400, { erro: e instanceof FaviconError ? e.message : 'não encontrei o ícone deste site' }); }
          if (store.getButton(k[0], k[1]) !== b) return send(res, 404, { erro: '?' });   // a página foi apagada enquanto baixava
          fs.mkdirSync(UPLOADS, { recursive: true });
          const name = `p${k[0]}_b${k[1]}_${Date.now()}.png`; fs.writeFileSync(path.join(UPLOADS, name), png);
          const old = b.image; b.image = name; b.imgrev++; invalidateRaw(k[0], k[1]); store.cfg.rev++; store.bumpSlot(k[0], k[1]);
          store.save(); if (old && old !== name) removeUpload(path.join(UPLOADS, old));
          return send(res, 200, { ok: true });
        }
        if (p.startsWith('/api/button/') && p.endsWith('/icon')) {   // ícone do pacote local -> imagem do botão (PNG em uploads/, como o envio de imagem)
          const k = ids(p, '/api/button/', '/icon'); if (!k) return send(res, 404, { erro: '?' });
          let d: any; try { d = await readJson(req, 10_000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          const tb = store.boxOf(k[0], k[1]), id = pyStr(d.id), color = pyStr(d.color || '#ffffff'), bg = pyStr(d.bg || '#2b2f3f');
          let png: Buffer | null = null; try { png = await renderIcon(id, color, bg, Number(d.stroke) || 2, tb.w, tb.h, d.bar ? tb.bar : 0); } catch { /* ícone inválido */ }
          if (!png) return send(res, 400, { erro: 'ícone inválido' });
          const b = store.getButton(k[0], k[1]); if (!b) return send(res, 404, { erro: '?' });
          fs.mkdirSync(UPLOADS, { recursive: true });
          const name = `p${k[0]}_b${k[1]}_${Date.now()}.png`; fs.writeFileSync(path.join(UPLOADS, name), png);
          const old = b.image; b.image = name; b.imgrev++; store.cfg.rev++;
          store.bumpSlot(k[0], k[1]);
          store.save(); if (old && old !== name) removeUpload(path.join(UPLOADS, old));
          return send(res, 200, { ok: true });
        }
        if (p.startsWith('/api/button/') && p.endsWith('/image')) {
          const k = ids(p, '/api/button/', '/image'); if (!k) return send(res, 404, { erro: '?' });
          const [pid, i] = k; let png: Buffer, body: Buffer;
          try { body = await readBody(req, 26_000_000); } catch (e) { if (!(e instanceof BodyTooLarge)) throw e; return send(res, 413, { erro: 'arquivo grande demais (máximo 25 MB; GIF: 10 MB)' }); }
          if (!store.getButton(pid, i)) return send(res, 404, { erro: '?' });
          if (isGif(body)) {   // GIF animado: guarda o original (a placa recebe os quadros já no tamanho do botão); a prévia e o firmware antigo usam o 1º quadro
            const bad = gifProblem(body, GIF_MAX_BYTES); if (bad) return send(res, 400, { erro: gifProblemText(bad) });
            const box = store.boxOf(pid, i), side = sideFor(box.w, box.h);
            let frames; try { frames = await decodeAside(body, { side }); } catch { return send(res, 400, { erro: 'GIF inválido' }); }   // fora da linha principal; já fica pronto para a placa
            const gb = store.getButton(pid, i); if (!gb) return send(res, 404, { erro: '?' });
            fs.mkdirSync(UPLOADS, { recursive: true });
            const gname = `p${pid}_b${i}_${Date.now()}.gif`, gfile = path.join(UPLOADS, gname); fs.writeFileSync(gfile, body);
            gifPut(`${gfile}:${fs.statSync(gfile).mtimeMs}`, side, frames);
            const gold = gb.image; gb.image = gname; gb.imgrev++; invalidateRaw(pid, i); store.cfg.rev++;
            store.bumpSlot(pid, i);
            store.save(); if (gold && gold !== gname) removeUpload(path.join(UPLOADS, gold));   // nunca apaga o arquivo que acabou de gravar
            return send(res, 200, { ok: true, gif: true });
          }
          try { const tb = store.boxOf(k[0], k[1]); png = await processUpload(body, tb.w, tb.h); } catch { return send(res, 400, { erro: 'imagem inválida' }); }
          const b = store.getButton(pid, i); if (!b) return send(res, 404, { erro: '?' });
          fs.mkdirSync(UPLOADS, { recursive: true });
          const name = `p${pid}_b${i}_${Date.now()}.png`; fs.writeFileSync(path.join(UPLOADS, name), png);
          const old = b.image; b.image = name; b.imgrev++; store.cfg.rev++;
          store.bumpSlot(pid, i);
          store.save(); if (old && old !== name) removeUpload(path.join(UPLOADS, old));
          return send(res, 200, { ok: true });
        }
        if (p.startsWith('/api/button/') && p.endsWith('/bg')) {   // imagem de fundo só deste botão (ESP e D200); tirar: PUT do botão com clearBg
          const k = ids(p, '/api/button/', '/bg'); if (!k) return send(res, 404, { erro: '?' });
          if (!needType(req, res, /^application\/octet-stream/i)) return;
          if (store.knobs) return send(res, 400, { erro: 'no N4 o fundo fica nas configurações do aparelho' });
          let body: Buffer; try { body = await readBody(req, BG_MAX_BYTES + 1); } catch { return send(res, 400, { erro: 'arquivo de fundo grande demais (máximo 25 MB)' }); }
          if (isGif(body) || body.toString('latin1', 0, 4) === 'DKBG') return send(res, 400, { erro: 'o fundo do botão é uma imagem parada (JPEG ou PNG)' });
          let file: string; try { file = await saveBackground(body); } catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : 'imagem de fundo inválida' }); }
          const b = store.getButton(k[0], k[1]); if (!b) return send(res, 404, { erro: '?' });
          b.bg = file; b.imgrev++; invalidateRaw(k[0], k[1]); store.cfg.rev++; store.bumpSlot(k[0], k[1]); store.save();
          return send(res, 200, { ok: true });
        }
        if (p === '/api/block' || p.startsWith('/api/block/')) {   // bloco pronto (botão juntado já configurado) a partir de um botão vazio
          const m = /^\/api\/block\/(\d+)\/(\d+)$/.exec(p); let d: any; try { d = await readJson(req, 1000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (!m) return send(res, 400, { erro: 'pedido inválido' });
          const pid = Number(m[1]), r = insertBlock(store, pid, Number(m[2]), d?.id); if ('erro' in r) return send(res, 400, { erro: r.erro });
          const pgb = store.getPage(pid)!; for (const i of r.slots) { const bt = pgb.buttons[i]; if (bt) { bt.imgrev++; invalidateRaw(pid, i); store.bumpSlot(pid, i); } }
          store.cfg.rev++; store.save(); return send(res, 200, { ok: true, slots: r.slots });
        }
        if (p === '/api/page/template') {   // página nova a partir de um modelo (painel, mixer) ou de um perfil de app (atalhos do app, vinculada a ele)
          let d: any; try { d = await readJson(req, 2000); if (d === null || typeof d !== 'object') throw new Error('x'); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (store.topPages().length >= MAX_PAGES) return send(res, 400, { erro: `máximo de ${MAX_PAGES} páginas` });
          let name = '', fill: (pg: import('./config.ts').Page) => number = () => 0, apps: { name: string; bundle: string }[] | undefined, unbound = false;
          const keysOf = (pr: (typeof PROFILES)[number]) => pr.keys.map((k) => ({ label: tr(k.label), keys: k.keys }));
          if (typeof d.template === 'string') {
            const t = templateById(d.template); if (!t) return send(res, 400, { erro: 'modelo desconhecido' });
            name = tr(t.pageName); fill = (pg) => pack(store, pg, t.blocks.map((id) => ({ id })));
          } else if (typeof d.profile === 'string') {
            const pr = PROFILES.find((x) => x.id === d.profile); if (!pr) return send(res, 400, { erro: 'perfil desconhecido' });
            name = pr.name; fill = (pg) => packKeys(store, pg, keysOf(pr));
            const app = appForProfile(listApps(), pr);   // o app instalado que combina: o vínculo usa o identificador dele
            if (app) { const bundle = await bundleIdOf(app.path); apps = [{ name: app.name, bundle }]; } else unbound = true;
          } else if (d.app && typeof d.app === 'object') {   // o app que estava em foco (a página captura)
            const an = slice(strip(pyStr(d.app.name ?? '')), 0, 120), ab = slice(strip(pyStr(d.app.bundle ?? '')), 0, 200); if (!an) return send(res, 400, { erro: 'app sem nome' });
            const pr = profileFor(an) ?? (ab ? profileFor(ab) : undefined);
            name = slice(an, 0, PAGE_NAME_MAX); apps = [{ name: an, bundle: ab }]; if (pr) fill = (pg) => packKeys(store, pg, keysOf(pr));
          } else return send(res, 400, { erro: 'pedido inválido' });
          const { page, placed } = buildPage(store, slice(name, 0, PAGE_NAME_MAX) || tr('Página {n}', { n: store.topPages().length + 1 }), fill);
          if (apps) page.apps = apps;
          store.cfg.pages.push(page); store.cfg.rev++; store.save(); if (apps) focus?.refresh();
          return send(res, 200, { ok: true, id: page.id, placed, bound: !!apps, unbound });
        }
        if (p === '/api/copy') {   // copia um botão ({pid, slot}) ou uma página ({pid}) para a área de transferência do servidor
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 500); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          const r = d?.slot === undefined ? copyPage(store, Number(d?.pid)) : copyButton(store, Number(d.pid), Number(d.slot));
          if ('erro' in r) return send(res, r.code, { erro: r.erro });
          clip = r; return send(res, 200, { ok: true, clip: clipSummary(clip) });
        }
        if (p === '/api/paste') {   // cola o botão em {pid, slot} (destino ocupado: só com replace) ou a página copiada como página nova
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 500); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          const src = d?.from ? copyButton(store, Number(d.from.pid), Number(d.from.slot)) : clip;   // from: duplicar um botão sem mexer no que foi copiado
          if (!src) return send(res, 400, { erro: 'nada foi copiado ainda' });
          if ('erro' in src) return send(res, src.code, { erro: src.erro });
          const r = d.slot === undefined ? pastePage(store, src) : pasteButton(store, src, Number(d.pid), Number(d.slot), d.replace === true);
          if ('erro' in r) return send(res, r.code, { erro: r.erro, ...(r.cheio ? { cheio: true } : {}) });
          return send(res, 200, r);
        }
        if (p === '/api/page/duplicate') {   // duplica uma página das abas (sem mexer na área de transferência)
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 500); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          const c = copyPage(store, Number(d?.pid)); if ('erro' in c) return send(res, c.code, { erro: c.erro });
          const r = pastePage(store, c, Number(d.pid)); if ('erro' in r) return send(res, r.code, { erro: r.erro });
          return send(res, 200, r);
        }
        if (p === '/api/page') {   // nova página; o último botão já vem como "Início" para nunca ficar preso nela
          let name: string;
          try { const d = await readJson(req, 10_000); name = slice(strip(pyStr('name' in d ? d.name : '')), 0, PAGE_NAME_MAX); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (store.topPages().length >= MAX_PAGES) return send(res, 400, { erro: `máximo de ${MAX_PAGES} páginas` });
          const pid = store.cfg.next_id++, pg = newPage(pid, name || tr('Página {n}', { n: store.topPages().length + 1 }), store.pageLen);
          pg.buttons[homeSlot(store)]!.action = { type: 'page', op: 'home' }; if (store.knobs) applyDefaultControls(pg.buttons); store.cfg.pages.push(pg); store.cfg.rev++; store.save();
          return send(res, 200, { ok: true, id: pid });
        }
        if (p === '/api/plugins/import') {   // copia um plugin da pasta do Ulanzi Studio (ação explícita do usuário na página)
          let dir: string;
          let srcPath = '';
          try { const b = await readJson(req, 10_000); dir = String(b.dir ?? ''); srcPath = String(b.path ?? ''); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          try {
            if (srcPath) { const r = host!.importFromPath(srcPath); return send(res, 200, { ok: true, name: r.name, dir: r.dir }); }   // de qualquer pasta ou .zip
            host!.importPlugin(dir);
          } catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : String(e) }); }
          return send(res, 200, { ok: true });
        }
        if (p === '/api/plugins/install-url') {   // instala (ou atualiza) um plugin a partir da URL de um repositório PÚBLICO do GitHub (ação explícita do usuário na página)
          if (!needType(req, res, /^application\/json/i)) return;
          if (!host) return send(res, 400, { erro: 'plugins desativados' });
          let d: any; try { d = await readJson(req, 4000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          let tmp = '';
          try {
            const g = parseGithubUrl(String(d.url ?? ''));
            tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'deck-gh-')), 'repo.zip');
            await downloadRepoZip(g, tmp);
            const r = host.importFromPath(tmp, { sub: g.sub, update: d.update !== false, origin: `github:${g.owner}/${g.repo}/${g.sub}`.toLowerCase(), confirmOrigin: d.confirm === true });
            return send(res, 200, { ok: true, name: r.name, dir: r.dir, updated: !!r.updated, source: `github.com/${g.owner}/${g.repo}` });
          } catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : String(e), ...(e instanceof OriginChanged ? { confirmOrigin: true } : {}) }); }
          finally { if (tmp) fs.rmSync(path.dirname(tmp), { recursive: true, force: true }); }
        }
        if (p === '/api/store/install') {   // instala ou atualiza um plugin da loja: a página manda só o id
          if (!needType(req, res, /^application\/json/i)) return;
          if (!loja) return send(res, 400, { erro: 'plugins desativados' });
          let d: any; try { d = await readJson(req, 500); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          try { return send(res, 200, { ok: true, ...await loja.install(String(d?.id ?? ''), d?.confirm === true) }); }
          catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : String(e), ...(e instanceof ConfirmNeeded ? { confirm: true } : {}) }); }
        }
        if (p === '/api/plugins/upload') {   // .zip arrastado para a página: o corpo é o próprio arquivo
          if (!needType(req, res, /^application\/(zip|x-zip-compressed)/i)) return;
          if (!host) return send(res, 400, { erro: 'plugins desativados' });
          let body: Buffer; try { body = await readBody(req, 200 * 1024 * 1024); } catch { return send(res, 400, { erro: 'arquivo grande demais (máximo 200 MB)' }); }
          if (!body.length) return send(res, 400, { erro: 'arquivo vazio' });
          const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-zip-')), f = path.join(dir, 'plugin.zip');
          try { fs.writeFileSync(f, body, { mode: 0o600 }); const r = host.importFromPath(f, { update: true, origin: 'zip', confirmOrigin: url.searchParams.get('confirm') === '1' }); return send(res, 200, { ok: true, name: r.name, dir: r.dir, updated: !!r.updated }); }
          catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : String(e), ...(e instanceof OriginChanged ? { confirmOrigin: true } : {}) }); }
          finally { fs.rmSync(dir, { recursive: true, force: true }); }
        }
        if (p === '/api/plugins/dev') {   // modo desenvolvedor: {watch: bool} recarrega as cópias instaladas ao salvar; {uuid, link: "/pasta"} vincula a pasta de código; {uuid, unlink: true}; {uuid, reload: true} reinicia o plugin
          if (!needType(req, res, /^application\/json/i)) return;
          if (!host) return send(res, 400, { erro: 'plugins desativados' });
          let d: any; try { d = await readJson(req, 4000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          try {
            if (typeof d.watch === 'boolean') host.setDevWatch(d.watch);
            if (d.uuid && typeof d.link === 'string') host.linkDev(String(d.uuid), d.link);
            if (d.uuid && d.unlink) host.unlinkDev(String(d.uuid));
            if (d.uuid && d.reload) host.reloadPlugin(String(d.uuid), 'recarregado (manual)');
            return send(res, 200, { ok: true, ...host.devInfo() });
          } catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : String(e) }); }
        }
        if (p === '/api/pick') {   // "Abrir arquivo ou pasta": seletor nativo (ação explícita do usuário); devolve o caminho, não abre nada
          if (!needType(req, res, /^application\/json/i)) return;
          let d: any; try { d = await readJson(req, 200); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (d?.kind !== 'file' && d?.kind !== 'folder') return send(res, 400, { erro: 'pedido inválido' });
          if (process.env.DECK_DRYRUN) return send(res, 200, { path: '' });
          return send(res, 200, { path: await platform.pickPath(d.kind === 'file' ? 'file' : 'dir') });
        }
        if (p === '/api/plugins/pick') {   // abre o seletor nativo de pasta/arquivo (ação explícita do usuário) e devolve o caminho escolhido
          let kind = 'folder'; try { kind = String((await readJson(req, 1000)).kind ?? 'folder'); } catch { /* padrão */ }
          if (process.env.DECK_DRYRUN) return send(res, 200, { path: '' });
          return send(res, 200, { path: await platform.pickPath(kind === 'zip' ? 'zip' : 'folder') });
        }
        if (p.startsWith('/api/button/') && p.endsWith('/plugin')) {   // atribui uma ação de plugin ao botão (imediato: a configuração do plugin vive na tela dele)
          const k = ids(p, '/api/button/', '/plugin'); if (!k) return send(res, 404, { erro: '?' });
          if (!host) return send(res, 400, { erro: 'plugins desativados' });
          let d: any; try { d = await readJson(req, 10_000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          try { const { actionid, item } = host.assign(k[0], k[1], String(d.plugin), String(d.action), { append: d.append === true, ...(d.item !== undefined ? { item: Number(d.item) } : {}) }); return send(res, 200, { ok: true, actionid, item, pi: host.piUrl(k[0], k[1], actionid) }); }
          catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : String(e) }); }
        }
        if (p === '/api/display') {   // brilho / apagar a tela da placa (plugin "Bateria da Placa" e página): {op: up|down|set|off|on|toggle, value?}
          let d: any; try { d = await readJson(req, 1000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (!displayOp(String(d.op ?? ''), Number(d.value))) return send(res, 400, { erro: 'op inválida' });
          return send(res, 200, { ok: true, ...display });
        }
        if (p === '/api/standalone') {   // salva as configurações do modo autônomo (a página); os botões de relógio/clima redesenham sozinhos
          let d: any; try { d = await readJson(req, 4000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          try { const s = setStandalone(d); for (const w of workspaces.all()) w.store.bumpAll(); return send(res, 200, { ok: true, ...s }); } catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : String(e) }); }
        }
        if (p === '/api/standalone/locate') {   // "usar minha localização": cidade aproximada pelo IP público
          const ok = await ensureLocation(true);
          return ok ? send(res, 200, { ok: true, ...getStandalone() }) : send(res, 400, { erro: 'não consegui descobrir a cidade pelo IP (sem internet?)' });
        }
        if (p === '/api/standalone/ha-entities') {   // lista as entidades do Home Assistant (para escolher no editor do botão)
          let d: any; try { d = await readJson(req, 2000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          try { return send(res, 200, await haEntities(String(d.url ?? ''), String(d.token ?? ''))); } catch (e) { return send(res, 400, { erro: e instanceof Error ? (e as any).cause?.code ? `não consegui falar com o Home Assistant (${(e as any).cause.code})` : e.message : String(e) }); }
        }
        if (p === '/api/usb') {   // liga/desliga a conexão por cabo (desligar solta a porta serial: necessário para gravar o firmware com o esptool)
          let d: any; try { d = await readJson(req, 1000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (!usb) return send(res, 400, { erro: 'conexão por cabo indisponível nesta instância' });
          usb.setEnabled(d.enabled !== false); return send(res, 200, { ok: true, ...usb.status() });
        }
        if (p === '/api/autoswitch') {   // liga/desliga a troca automática de página pelo app em foco
          let d: any; try { d = await readJson(req, 1000); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (d.enabled === false) store.cfg.autoswitch = false; else delete store.cfg.autoswitch;
          store.cfg.rev++; store.save(); focus?.refresh(); return send(res, 200, { ok: true, enabled: d.enabled !== false });
        }
        if (p === '/api/profiles/create' || p === '/api/profiles/use' || p === '/api/profiles/dismiss') {   // perfis: criar (vazio ou cópia), usar nesta placa, dispensar o aviso
          let d: any; try { d = await readJson(req, 2000); if (d === null || typeof d !== 'object') throw new Error('x'); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          const sc = store.settings.screen;
          if (p === '/api/profiles/dismiss') { profiles.notice = null; return send(res, 200, { ok: true }); }
          if (p === '/api/profiles/use') { const r = profiles.use(String(d.id ?? ''), sc); if ('erro' in r) return send(res, 400, r); profiles.notice = null; return send(res, 200, { ok: true, id: r.id }); }
          const name = slice(strip(pyStr(d.name ?? '')), 0, 40) || tr('Perfil {n}', { n: profiles.reg.profiles.length + 1 });
          if (profiles.reg.profiles.length >= 12) return send(res, 400, { erro: 'máximo de 12 perfis' });
          if (d.copyFrom) {   // cópia de um perfil existente, compactada para a placa conectada (ou erro se não couber)
            if (!profiles.get(String(d.copyFrom))) return send(res, 400, { erro: 'perfil inexistente' });
            const r = profiles.copyFor(String(d.copyFrom), sc, name); if ('nofit' in r) return send(res, 400, { erro: 'não cabe nesta placa: crie um perfil vazio e monte os botões', nofit: r.nofit });
            profiles.bind(sc, r.id); profiles.activate(r.id); profiles.notice = null; return send(res, 200, { ok: true, id: r.id });
          }
          const id = profiles.createEmpty(name, sc); profiles.bind(sc, id); profiles.activate(id); profiles.notice = null; return send(res, 200, { ok: true, id });
        }
        if (p === '/api/pairing/start') { pairing.until = now() + 90; return send(res, 200, { ok: true, seconds: 90 }); }   // abre a janela de pareamento (90 s)
        if (p === '/api/pairing/stop') { pairing.until = 0; return send(res, 200, { ok: true }); }
        if (p === '/api/token/reset') {   // revoga o token: a placa deixa de ter acesso até ser pareada de novo
          token = newToken(); fs.writeFileSync(TOKEN_FILE, token, { mode: 0o600 }); fs.chmodSync(TOKEN_FILE, 0o600); pairing.until = 0; pairing.delivered = null; board.ts = 0;
          console.log('[pareamento] token revogado'); return send(res, 200, { ok: true });
        }
        if (p.startsWith('/api/current/')) {   // mostrar esta página na placa
          const pid = intOf(p.slice(13));
          if (pid === null || !store.getPage(pid)) return send(res, 404, { erro: '?' });
          store.switchTo(pid); return send(res, 200, { ok: true });
        }
        return send(res, 404, { erro: 'não encontrado' });
      }

      // ================= PUT =================
      if (method === 'PUT') {
        if (!localOnly(req, res)) return;
        if (p.startsWith('/api/profiles/')) {   // renomear um perfil
          let d: any; try { d = await readJson(req, 1000); if (d === null || typeof d !== 'object') throw new Error('x'); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          const name = slice(strip(pyStr(d.name ?? '')), 0, 40);
          return profiles.rename(decodeURIComponent(p.slice(14)), name) ? send(res, 200, { ok: true }) : send(res, 400, { erro: 'perfil inexistente ou nome vazio' });
        }
        if (p === '/api/dock') {   // barra fixa: {pos: 'off' | 'bottom' | 'top' | 'left' | 'right', wide?: boolean}
          let d: any; try { d = await readJson(req, 1000); if (d === null || typeof d !== 'object') throw new Error('x'); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          if (ws.id === 'd200' && d.pos === 'right') return send(res, 400, { erro: 'no D200 a barra fixa não pode ficar à direita (a janela larga não se divide)' });
          if (d.pos === 'off') store.setDock(null);
          else if ((DOCK_POS as readonly string[]).includes(d.pos)) store.setDock(d.pos, d.wide !== false);
          else return send(res, 400, { erro: 'posição da barra inválida' });
          return send(res, 200, { ok: true, dock: store.cfg.dock ?? null });
        }
        if (p === '/api/settings') {   // grade e fonte (a placa relê tudo e refaz a tela sozinha)
          let d: any; try { d = await readJson(req, 1000); if (d === null || typeof d !== 'object' || Array.isArray(d)) throw new Error('x'); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
          const before = espStore.settings.lang;
          if (store.layout && 'lang' in d) {   // o idioma é do app: mora nas configurações do esp
            const l = parseSettings({ lang: d.lang }, espStore.settings); if (typeof l === 'string') return send(res, 400, { erro: l });
            espStore.setSettings(l); delete d.lang;
          }
          const r = parseSettings(d, store.settings); if (typeof r === 'string') return send(res, 400, { erro: r });
          store.setSettings(r);
          if (espStore.settings.lang !== before) for (const w of workspaces.all()) if (w.store !== espStore) w.store.bumpAll();   // os aparelhos USB redesenham no idioma novo, venha a troca de qual aba vier
          return send(res, 200, { ok: true, ...store.settings, geom: store.geom });
        }
        if (p.startsWith('/api/page/')) {   // renomear / mover
          let pid: number | null, d: any;
          try { pid = intOf(p.slice(10)); d = await readJson(req, 10_000); if (pid === null || !store.getPage(pid) || d === null || typeof d !== 'object' || Array.isArray(d)) throw new Error('x'); }
          catch { return send(res, 400, { erro: 'pedido inválido' }); }
          let apps: { name: string; bundle: string }[] | undefined;
          if ('apps' in d) {   // apps vinculados à página (aparece quando um deles está em foco)
            if (!Array.isArray(d.apps) || d.apps.length > 10) return send(res, 400, { erro: 'lista de apps inválida (até 10)' });
            apps = [];
            for (const a of d.apps) {
              if (!a || typeof a !== 'object') return send(res, 400, { erro: 'app inválido' });
              const name = slice(strip(pyStr(a.name ?? '')), 0, 120); let bundle = slice(strip(pyStr(a.bundle ?? '')), 0, 200);
              if (!name) return send(res, 400, { erro: 'app sem nome' });
              if (!bundle && typeof a.path === 'string' && a.path) bundle = await bundleIdOf(a.path);
              if (!apps.some((x) => x.name.toLowerCase() === name.toLowerCase() && x.bundle === bundle)) apps.push({ name, bundle });
            }
          }
          const pages = store.cfg.pages, pg = store.getPage(pid); if (!pg) return send(res, 404, { erro: '?' });
          if (d.home === true && (pg.parent !== undefined || pg.dock || pg.tmp)) return send(res, 400, { erro: 'esta página não pode ser a principal' });
          if (d.home === true) store.cfg.home = pid;
          if (apps) { if (apps.length) pg.apps = apps; else delete pg.apps; }
          if ('name' in d) { const nm = slice(strip(pyStr(d.name)), 0, PAGE_NAME_MAX); if (nm) pg.name = nm; }
          if ('autoBack' in d && pg.parent !== undefined) { if (d.autoBack === true) pg.autoBack = true; else delete pg.autoBack; }   // só vale em subpasta
          if (d.move === -1 || d.move === 1) { const k = pages.indexOf(pg); let j = k + d.move; while (j >= 0 && j < pages.length && pages[j]!.parent !== undefined) j += d.move; if (j >= 0 && j < pages.length) [pages[k], pages[j]] = [pages[j]!, pages[k]!]; }   // pula as subpastas
          if (apps && !DEFAULT_NAMES) store.bumpAll();   // o ícone sugerido dos botões "ir para" depende dos apps vinculados
          store.cfg.rev++; store.save(); if (apps) focus?.refresh();   // nome/ordem aparecem no cabeçalho e nos botões "ir para" (a placa relê o texto a cada consulta; imagens não mudam)
          return send(res, 200, { ok: true });
        }
        if (!p.startsWith('/api/button/')) return send(res, 404, { erro: 'não encontrado' });
        const k = ids(p, '/api/button/'); if (!k) return send(res, 404, { erro: '?' });
        const [pid, i] = k; let d: any;
        try { d = await readJson(req, 100_000); if (d === null || typeof d !== 'object' || Array.isArray(d)) throw new Error('x'); } catch { return send(res, 400, { erro: 'pedido inválido' }); }
        const b = store.getButton(pid, i); if (!b) return send(res, 404, { erro: '?' });
        let imgChanged = false, unCar = false, was: Button['action'] = b.action;
        if (b.car || d.car) {   // carrossel: a página manda a ordem, os títulos e o gesto; as configurações de plugin são sempre as gravadas
          const r = carPut(store, i, b, d);
          if ('erro' in r) return send(res, r.code, { erro: r.erro });
          if ('car' in r) {
            const pos = 'labelPos' in d ? (d.labelPos === 'top' ? 'top' as const : undefined) : b.labelPos;
            const color = 'color' in d ? d.color : b.color;
            if (pyBool(d.clearImage) && b.image) { removeUpload(path.join(UPLOADS, b.image)); b.image = null; }
            if (pyBool(d.clearBg) && b.bg) delete b.bg;
            const shown = itemsOf(b)[visibleIndex(b)]?.action;
            b.action = r.items[0]!.action; b.label = r.items[0]!.label; b.car = r.car; delete b.alt; b.color = typeof color === 'string' && hexRgb(color) ? color : null;
            if (pos) b.labelPos = pos; else delete b.labelPos;
            setTitleStyle(b, d);
            const at = r.items.findIndex((x) => isDeepStrictEqual(x.action, shown)); setVisible(b, at >= 0 ? at : Math.min(visibleIndex(b), r.items.length - 1));
            b.imgrev++; invalidateRaw(pid, i); store.bumpSlot(pid, i); store.cfg.rev++; store.save();
            return send(res, 200, { ok: true });
          }
          d = r.plain; unCar = !!b.car; if (r.keep) was = r.keep.action;   // sobrou um item só: volta a ser um botão comum (depois de tudo conferido)
        }
        const pos = 'labelPos' in d ? (d.labelPos === 'top' ? 'top' as const : undefined) : b.labelPos;   // título em cima; ausente = embaixo
        let lbl = strip(slice(pyStr('label' in d ? d.label : b.label), 0, LABEL_MAX));
        let incoming = 'action' in d ? d.action : b.action;
        if (isTimer(incoming) && isTimer(was) && incoming.kind === was!.kind && !incoming.tid) incoming = { ...incoming, tid: was!.tid };   // editar o botão não perde o que está contando
        // plugin já atribuído: a página não é dona das configurações dele (a tela do plugin as grava): mantém o que está salvo
        if (incoming?.type === 'plugin' && was?.type === 'plugin' && incoming.actionid === was.actionid) { const { showText: _drop, ...keep } = was; incoming = { ...keep, ...(incoming.showText === true ? { showText: true } : {}) }; }   // só "mostrar texto" vem da página
        const kind = store.knobs ? controlOf(i).kind : store.layout ? 'key' as const : undefined, actx = kind ? { kind } : undefined;   // knob, faixa etc. aceitam ações diferentes
        if (ws.id === 'd200' && (incoming?.type === 'slider' || d.alt?.type === 'slider')) return send(res, 400, { erro: 'este aparelho não tem controle deslizante' });
        let act;
        try { act = cleanAction(incoming, false, actx); } catch (e) { if (e instanceof ValueError) return send(res, 400, { erro: e.message }); throw e; }
        if (act?.type === 'folder') {   // subpasta: cria (ou reaproveita) a página oculta da pasta, já com o botão "Voltar" no 1º slot
          if (store.cfg.pages.length >= 200) return send(res, 400, { erro: 'subpastas demais' });
          const here = store.getPage(pid)!, name = slice(lbl || tr('Pasta'), 0, PAGE_NAME_MAX);
          let fp = act.page !== undefined ? store.getPage(Number(act.page)) : undefined;
          if (!fp || fp.parent !== pid) {   // nova (ou a página apontada não é uma pasta desta página)
            const fid = store.cfg.next_id++; fp = newPage(fid, name, store.pageLen); fp.parent = pid;
            const hidden = new Set(store.dockCells().map((c) => c.k)); let first = 0; while (hidden.has(first) && first < store.geom.count - 1) first++;   // fora da barra fixa
            fp.buttons[store.slotOfBoard(first)!] = { label: tr('Voltar'), action: { type: 'page', op: 'up' }, color: null, image: null, imgrev: 1 };
            if (store.knobs) applyDefaultControls(fp.buttons);
            store.cfg.pages.push(fp);
          }
          fp.name = name; act.page = fp.id;
        }
        if (b.action && isDeepStrictEqual(act, b.action)) act = b.action;   // ação igual: o mesmo objeto (o "Alternar" não volta ao 1º passo ao salvar título ou cor)
        if (store.knobs && lbl === b.label && staleDefaultName(i, b, act)) lbl = '';   // "Volume" não fica num knob que virou outra coisa
        let alt = 'alt' in d ? d.alt : (b.alt ?? null);   // ação ao segurar (opcional)
        try { alt = cleanAction(alt, false, actx); } catch (e) { if (e instanceof ValueError) return send(res, 400, { erro: e.message }); throw e; }
        if (alt && (NO_HOLD.includes(alt.type) || alt.type === 'plugin' || kind === 'dial' || kind === 'swipe')) return send(res, 400, { erro: 'esta ação não pode ser usada ao segurar o botão' });
        let color = 'color' in d ? d.color : b.color; color = typeof color === 'string' && hexRgb(color) ? color : null;
        if (!isDeepStrictEqual(act, b.action) || color !== b.color || (!DEFAULT_NAMES && !lbl !== !b.label)) imgChanged = true;   // título que aparece/some muda a faixa e o tamanho do ícone
        if (pyBool(d.clearImage) && b.image) { removeUpload(path.join(UPLOADS, b.image)); b.image = null; imgChanged = true; }
        if (pyBool(d.clearBg) && b.bg) { delete b.bg; imgChanged = true; }
        if (pos !== b.labelPos) imgChanged = true;
        if (pos && (lbl || act || b.image || b.bg)) b.labelPos = pos; else delete b.labelPos;   // botão vazio não guarda posição
        if (setTitleStyle(b, d, !!(lbl || act || b.image || b.bg))) imgChanged = true;
        if (unCar) { delete b.car; imgChanged = true; }
        b.label = lbl; b.action = act; b.color = color; if (alt) b.alt = alt; else delete b.alt;
        if (imgChanged) b.imgrev++;
        if (imgChanged) store.bumpSlot(pid, i);
        store.gcFolders();   // o botão deixou de ser "Subpasta": a pasta e o que tinha nela são apagados
        store.cfg.rev++; store.save();
        return send(res, 200, { ok: true });
      }

      // ================= DELETE =================
      if (method === 'DELETE') {
        if (!localOnly(req, res)) return;
        if (p.startsWith('/api/plugins/')) {   // apaga um plugin importado e limpa todo botão que o usa
          if (!host) return send(res, 400, { erro: 'plugins desativados' });
          try { return send(res, 200, { ok: true, ...await host.removePlugin(decodeURIComponent(p.slice(13))) }); } catch (e) { return send(res, 400, { erro: e instanceof Error ? e.message : String(e) }); }
        }
        if (p.startsWith('/api/profiles/')) { const e = profiles.remove(decodeURIComponent(p.slice(14))); return e ? send(res, 400, { erro: e }) : send(res, 200, { ok: true }); }
        if (!p.startsWith('/api/page/')) return send(res, 404, { erro: 'não encontrado' });
        const pid = intOf(p.slice(10));
        if (pid === null || !store.getPage(pid)) return send(res, 404, { erro: '?' });
        const pg = store.getPage(pid)!;
        if (pg.parent !== undefined) return send(res, 400, { erro: 'esta é uma subpasta: limpe o botão "Subpasta" para apagá-la' });
        if (pg.dock) return send(res, 400, { erro: 'esta é a barra fixa: desligue-a nas configurações da grade' });
        if (store.topPages().length <= 1) return send(res, 400, { erro: 'é preciso manter pelo menos uma página' });
        for (const bb of pg.buttons) if (bb.image) removeUpload(path.join(UPLOADS, bb.image));
        store.cfg.pages.splice(store.cfg.pages.indexOf(pg), 1); store.history = store.history.filter((h) => h !== pid);
        if (store.cfg.current === pid) { store.cfg.current = store.topPages()[0]!.id; store.bumpAll(); }   // a placa mostrava a página apagada: troca as imagens
        if (store.cfg.home === pid) delete store.cfg.home;   // apagou a principal: volta a valer a primeira
        store.gcFolders();   // as subpastas dela vão junto
        store.cfg.rev++; store.save();
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { erro: 'não encontrado' });
    } catch (e) {
      const bad = e instanceof BodyTooLarge ? 413 : e instanceof URIError || e instanceof SyntaxError ? 400 : 500;   // erro de quem pediu não é erro interno
      if (bad === 500) console.error('[erro]', method, p, e);
      if (!res.headersSent) send(res, bad, { erro: bad === 413 ? 'arquivo grande demais' : bad === 400 ? 'pedido inválido' : 'erro interno' });
    }
  });
  server.keepAliveTimeout = 30_000;   // conexões da conta dona são reaproveitadas (a página e os plugins consultam a cada poucos segundos)
  return server;
}

class BodyTooLarge extends Error { constructor() { super('corpo grande demais'); } }
/** Nome do cabeçalho Host sem a porta ("[::1]:8765" -> "[::1]"). */
const hostName = (h: string): string => (h.startsWith('[') ? h.slice(0, h.indexOf(']') + 1) : h.split(':')[0]!);

/** Cor e tamanho do título vindos da página (ausente no pedido = fica como está; valor inválido = padrão). true = mudou. */
function setTitleStyle(b: Button, d: Record<string, any>, keep = true): boolean {
  const color = !keep ? undefined : 'titleColor' in d ? (typeof d.titleColor === 'string' && hexRgb(d.titleColor) ? d.titleColor : undefined) : b.titleColor;
  const size = !keep ? undefined : 'titleSize' in d ? (isTitleSize(d.titleSize) ? d.titleSize : undefined) : b.titleSize;
  const changed = color !== b.titleColor || size !== b.titleSize;
  if (color) b.titleColor = color; else delete b.titleColor;
  if (size) b.titleSize = size; else delete b.titleSize;
  return changed;
}
type CarPut = { erro: string; code: number } | { items: CarItem[]; car: Carousel } | { plain: Record<string, any>; keep?: CarItem };
/** Confere um PUT de botão que tem (ou vai ter) carrossel. Não altera nada. Regras: nenhum item de plugin some sem estar em `drop`; item de plugin novo só nasce em POST .../plugin;
 *  plugin, ação e configurações de um item de plugin vêm do que está gravado (a página só manda actionid, título e "mostrar texto"). */
function carPut(store: Store, slot: number, b: Button, d: Record<string, any>): CarPut {
  const bad = (erro: string, code = 400): CarPut => ({ erro, code });
  const stored = itemsOf(b).filter((x): x is CarItem => !!x.action), mine = new Map(stored.filter((x) => x.action.type === 'plugin').map((x) => [String(x.action.actionid), x.action]));
  const action = 'action' in d ? d.action : b.action, label = 'label' in d ? d.label : b.label, rawCar = 'car' in d ? d.car : b.car;
  if (rawCar && (typeof rawCar !== 'object' || !Array.isArray(rawCar.extra))) return bad('pedido inválido');
  const raw: any[] = [{ action, label }, ...(rawCar?.extra ?? [])];
  if (raw.length > CAR_MAX) return bad('o carrossel já tem 8 itens');
  const many = raw.length > 1, drop = new Set<string>(Array.isArray(d.drop) ? d.drop.map(String) : []);
  const kept = new Set(raw.map((x) => (x?.action?.type === 'plugin' ? String(x.action.actionid) : '')));
  if ([...mine.keys()].some((id) => !kept.has(id) && !drop.has(id))) return bad('o botão mudou: recarregue a página antes de salvar', 409);
  const seen = new Set<string>(), items: CarItem[] = [], kind = store.knobs ? controlOf(slot).kind : store.layout ? 'key' as const : undefined, actx = kind ? { kind } : undefined;
  for (const x of raw) {
    const a = x?.action, title = strip(slice(pyStr(x?.label ?? ''), 0, LABEL_MAX));
    if (!a) { if (many) return bad('ação inválida'); break; }
    if (many && !CAR_TYPES.includes(a.type)) return bad('o carrossel só aceita widgets, monitor de recursos e plugins');
    if (a.type === 'plugin') {
      const id = String(a.actionid), own = mine.get(id);
      if (seen.has(id)) return bad('item repetido no carrossel');
      seen.add(id);
      if (!own) return bad('atribua o plugin pelo seletor de plugins');
      const { showText: _s, ...keep } = own;
      items.push({ action: { ...keep, ...(a.showText === true ? { showText: true } : {}) } as CarItem['action'], label: title });
      continue;
    }
    const same = stored.find((s) => s.action.type !== 'plugin' && isDeepStrictEqual(s.action, a));
    if (same) { items.push({ action: same.action, label: title }); continue; }
    if (!many) { items.push({ action: a, label: title }); continue; }   // botão comum: o caminho normal valida
    try { items.push({ action: cleanAction(a, false, actx)!, label: title }); } catch (e) { if (e instanceof ValueError) return bad(e.message); throw e; }
  }
  if (!many) {
    const one = items[0], { car: _c, drop: _d, ...plain } = d;
    if (one?.action.type === 'plugin') return { plain: { ...plain, action: one.action, label: one.label, alt: null }, keep: one };
    return { plain: { ...plain, ...(one && !('action' in plain) ? { action: one.action } : {}) } };
  }
  if (!carAllowed(store, slot)) return bad('este controle não aceita carrossel');
  if (d.alt) return bad('o carrossel não tem ação de segurar');
  const sw = rawCar.switch ?? 'tap'; let every: number | undefined = rawCar.every === null || rawCar.every === undefined || rawCar.every === 0 ? undefined : Number(rawCar.every);
  if (!(CAR_SWITCH as readonly string[]).includes(sw)) return bad('pedido inválido');
  if (every !== undefined && !(Number.isInteger(every) && every >= EVERY_MIN && every <= EVERY_MAX)) return bad('a troca automática precisa ser de 5 a 3600 segundos');
  if (sw === 'none') every ??= EVERY_DEF;
  return { items, car: { extra: items.slice(1), switch: kind === 'zone' && sw === 'hold' ? 'tap' : sw as Carousel['switch'], ...(every ? { every } : {}) } };
}

export function advertise(port: number): (() => void) | null {
  if (NOMDNS) return null;
  const host = os.hostname().split('.')[0], name = process.env.DECK_MDNS_NAME || `Stream Deck (${host})`;
  let bonjour: Bonjour | null = null, svc: any = null, failed = false, stopped = false, lastLog = 0;
  // Um erro de multicast (ex.: macOS sem a permissão "Rede local" para o app: EHOSTUNREACH em 224.0.0.251) NÃO pode derrubar o servidor:
  // registra (no máximo 1x por minuto) e tenta anunciar de novo a cada 30 s; a placa também pode usar o endereço fixo (serial: H a.b.c.d).
  const onError = (e: unknown) => {
    failed = true;
    if (Date.now() - lastLog > 60_000) { lastLog = Date.now(); console.log(`[mdns] anúncio falhou (${e instanceof Error ? e.message : e}). No macOS, libere "Rede local" para o app em Ajustes do Sistema > Privacidade e Segurança.`); }
  };
  const start = () => {
    failed = false;
    try { bonjour = new Bonjour(undefined, onError); svc = bonjour.publish({ name, type: 'streamdeck', protocol: 'tcp', port, txt: { v: '1' } }); } catch (e) { onError(e); }
  };
  const teardown = () => { try { svc?.stop?.(() => bonjour?.destroy()); } catch { /* já parado */ } try { bonjour?.destroy(); } catch { /* idem */ } bonjour = null; svc = null; };
  start();
  const retry = setInterval(() => { if (failed && !stopped) { teardown(); start(); } }, 30_000); retry.unref();
  return () => { stopped = true; clearInterval(retry); teardown(); };
}
