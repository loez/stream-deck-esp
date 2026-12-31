// Plugin do OBS: host de plugins falso + servidor obs-websocket 5 falso (porta livre). Nada fala com o OBS real.
import { createHash } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { fakeHost, checkPackage, check, finish, until, sleep } from './plugin-fake-host.ts';

const PASSWORD = 'segredo-do-teste', salt = 'sal', challenge = 'desafio';
const b64 = (s: string) => createHash('sha256').update(s).digest('base64');
const EXPECT = b64(b64(PASSWORD + salt) + challenge);

const state = { scene: 'Jogo', record: false, paused: false, stream: false, cam: false, replay: true, muted: new Map([['Mic', false]]), saved: 0 };
const requests: string[] = [], identified: any[] = []; let attempts = 0, client: WebSocket | null = null;
const wss = new WebSocketServer({ host: '127.0.0.1', port: 0, handleProtocols: (p) => (p.has('obswebsocket.json') ? 'obswebsocket.json' : false) });
await new Promise((r) => wss.once('listening', r));
const port = (wss.address() as { port: number }).port;
const send = (op: number, d: unknown) => client?.send(JSON.stringify({ op, d }));
// como o OBS: cada evento só chega a quem assinou a categoria dele (General 1, Config 2, Scenes 4, Inputs 8, Outputs 64)
const category = (t: string) => (/SceneCollection|Profile/.test(t) ? 2 : /Scene/.test(t) ? 4 : /Input/.test(t) ? 8 : 64);
const event = (eventType: string, eventData: unknown) => { if ((identified.at(-1)?.eventSubscriptions ?? 0) & category(eventType)) send(5, { eventType, eventData }); };
wss.on('connection', (ws) => {
  client = ws; attempts++;
  send(0, { obsWebSocketVersion: '5.5.0', rpcVersion: 1, authentication: { challenge, salt } });
  ws.on('message', (raw) => {
    const { op, d } = JSON.parse(String(raw));
    if (op === 1) { identified.push(d); if (d.authentication !== EXPECT) return ws.close(4009, 'auth'); return send(2, { negotiatedRpcVersion: 1 }); }
    if (op !== 6) return;
    requests.push(d.requestType);
    const q = d.requestData || {};
    const res = ((): object | null => {
      switch (d.requestType) {
        case 'GetSceneList': return { currentProgramSceneName: state.scene, scenes: [{ sceneName: 'Fim' }, { sceneName: 'Jogo' }] };
        case 'SetCurrentProgramScene': state.scene = q.sceneName; event('CurrentProgramSceneChanged', { sceneName: q.sceneName }); return {};
        case 'GetRecordStatus': return { outputActive: state.record, outputPaused: state.paused };
        case 'GetStreamStatus': return { outputActive: state.stream };
        case 'GetVirtualCamStatus': return { outputActive: state.cam };
        case 'GetReplayBufferStatus': return { outputActive: state.replay };
        case 'GetInputList': return { inputs: [{ inputName: 'Mic' }] };
        case 'GetInputMute': return state.muted.has(q.inputName) ? { inputMuted: state.muted.get(q.inputName) } : null;
        case 'ToggleInputMute': { const v = !state.muted.get(q.inputName); state.muted.set(q.inputName, v); event('InputMuteStateChanged', { inputName: q.inputName, inputMuted: v }); return { inputMuted: v }; }
        case 'ToggleRecord': state.record = !state.record; event('RecordStateChanged', { outputActive: state.record, outputState: state.record ? 'OBS_WEBSOCKET_OUTPUT_STARTED' : 'OBS_WEBSOCKET_OUTPUT_STOPPED' }); return { outputActive: state.record };
        case 'ToggleRecordPause': state.paused = !state.paused; event('RecordStateChanged', { outputActive: !state.paused, outputState: state.paused ? 'OBS_WEBSOCKET_OUTPUT_PAUSED' : 'OBS_WEBSOCKET_OUTPUT_RESUMED' }); return {};
        case 'ToggleStream': state.stream = !state.stream; event('StreamStateChanged', { outputActive: state.stream }); return { outputActive: state.stream };
        case 'ToggleVirtualCam': state.cam = !state.cam; event('VirtualcamStateChanged', { outputActive: state.cam }); return { outputActive: state.cam };
        case 'SaveReplayBuffer': if (!state.replay) return null; state.saved++; return {};
        default: return null;
      }
    })();
    send(7, { requestType: d.requestType, requestId: d.requestId, requestStatus: res ? { result: true, code: 100 } : { result: false, code: 600, comment: 'não' }, ...(res ? { responseData: res } : {}) });
  });
});

console.log('== pacote');
checkPackage('obs.deckplugin');

console.log('== senha errada');
const host = await fakeHost('obs.deckplugin', { global: { host: '127.0.0.1', port, password: 'errada' } });
host.add('record', 'rec', {}, '0_0');
await until(() => /SENHA/.test(host.face('rec')), 8000);
check(/SENHA/.test(host.face('rec')), 'o botão avisa que a senha está errada', host.face('rec').slice(-200));
await sleep(4500);
check(attempts === 1, 'não fica tentando com a senha errada', `tentativas: ${attempts}`);
host.press('rec');
check(!!(await until(() => host.got.find((m) => m.type === 'toast' && /senha/i.test(m.message)))), 'o toque avisa para conferir a senha');

console.log('== conectar pela tela do botão');
host.clear();
host.ui('rec', { type: 'connect', host: '127.0.0.1', port, password: PASSWORD });
await until(() => /GRAVAR/.test(host.face('rec')), 8000);
check(/GRAVAR/.test(host.face('rec')), 'conecta e mostra o estado');
check(identified.at(-1)?.authentication === EXPECT && identified.at(-1)?.rpcVersion === 1, 'autenticação conforme a especificação');
check(host.global.password === PASSWORD, 'a senha vai para a configuração global do plugin');
const ui = host.got.filter((m) => m.type === 'ui.send').at(-1);
check(ui && ui.payload.state.hasPassword === true && !JSON.stringify(host.got.filter((m) => m.type !== 'global.set')).includes(PASSWORD), 'a senha não volta para a tela, nem aparece em botão ou log');
check(!host.output.includes(PASSWORD), 'nem na saída do processo');

console.log('== botões');
host.add('scene', 'sc', { scene: 'Fim' }, '1_0');
host.add('pause', 'pa', {}, '2_0'); host.add('stream', 'st', {}, '3_0'); host.add('mute', 'mu', { input: 'Mic' }, '0_1'); host.add('virtualcam', 'vc', {}, '1_1'); host.add('replay', 'rp', {}, '2_1');
await until(() => />Fim</.test(host.face('sc')) && />Mic</.test(host.face('mu')));
check(!/stroke-width="8"\/><g/.test(host.face('sc')), 'cena fora do ar sem destaque');
host.press('sc'); check(!!(await until(() => /x="4" y="4"/.test(host.face('sc')))), 'muda de cena e destaca a que está no ar', host.face('sc'));
host.press('rec'); check(!!(await until(() => />REC</.test(host.face('rec')))), 'grava');
host.press('pa'); check(!!(await until(() => /PAUSADO/.test(host.face('pa')) && /PAUSA</.test(host.face('rec')))), 'pausa a gravação', host.face('rec'));
host.press('pa'); check(!!(await until(() => />REC</.test(host.face('rec')))), 'retoma');
host.press('st'); check(!!(await until(() => /AO VIVO/.test(host.face('st')))), 'transmite');
host.press('mu'); check(!!(await until(() => state.muted.get('Mic') === true && /M38 14l68 68/.test(host.face('mu')))), 'silencia a fonte e mostra o microfone cortado');
event('InputMuteStateChanged', { inputName: 'Mic', inputMuted: false }); check(!!(await until(() => !/M38 14l68 68/.test(host.face('mu')))), 'mudança feita no OBS aparece no botão');
host.press('vc'); check(!!(await until(() => /CÂM. ON/.test(host.face('vc')))), 'câmera virtual');
host.press('rp'); check(!!(await until(() => state.saved === 1)), 'salva o replay');
state.replay = false; host.clear(); host.press('rp');
check(!!(await until(() => host.got.find((m) => m.type === 'toast' && /buffer/i.test(m.message)))), 'replay desligado: aviso claro');

const listed = () => requests.filter((r) => r === 'GetSceneList').length, before = listed();
event('CurrentSceneCollectionChanged', { sceneCollectionName: 'Outra' });
check(!!(await until(() => listed() > before)), 'troca de coleção de cenas: o plugin relê as cenas');

console.log('== OBS fechado e reaberto');
host.clear(); client!.close();
check(!!(await until(() => /OBS OFF/.test(host.face('rec')))), 'desconectou: os botões mostram OBS OFF');
check(!!(await until(() => />REC</.test(host.face('rec')), 12_000)), 'reconecta sozinho e relê o estado');

host.stop(); wss.close();
finish();
