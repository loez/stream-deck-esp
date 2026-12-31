// Teste do plugin Casa Inteligente (Tuya): serviço real contra um host falso e uma Tuya Cloud FALSA em 127.0.0.1 (confere a assinatura). Sem rede externa, aparelhos ou conta. Uso: npm run test:plugin-tuya
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { check, finish, until, sleep, fakeHost, pluginDir, checkPackage } from './plugin-fake-host.ts';

const NAME = 'casa-inteligente-tuya.deckplugin';
const load = (f: string) => import(pathToFileURL(path.join(pluginDir(NAME), 'plugin', f)).href);
const D = await load('devices.mjs'), { TuyaClient, safeEndpoint, scrub, ENDPOINTS } = await load('tuya.mjs');

// ---------- Tuya falsa ----------
const ID = 'chaveDeTeste0000', SECRET = 'segredo-de-teste-000000000000000';
const AC = 'aparelho-ar-000000001', PLUG = 'aparelho-tomada-0001', TV = 'aparelho-tv-000000001', IRAC = 'aparelho-arir-0000001';
const devices = [{ id: AC, name: 'Ar Teste', category: 'kt', online: true }, { id: PLUG, name: 'Tomada Teste', category: 'cz', online: true }, { id: TV, name: 'TV Teste', category: 'infrared_tv', online: true }, { id: IRAC, name: 'Ar IR Teste', category: 'infrared_ac', online: true }];
const status: Record<string, { code: string; value: unknown }[]> = {
  [AC]: [{ code: 'switch', value: true }, { code: 'temp_set', value: 23 }, { code: 'mode', value: 'cold' }, { code: 'fan_speed_enum', value: 'auto' }],
  [PLUG]: [{ code: 'switch_1', value: false }, { code: 'cur_power', value: 1234 }, { code: 'countdown_1', value: 0 }],
  [IRAC]: [{ code: 'power', value: '0' }, { code: 'temp', value: '24' }, { code: 'mode', value: '1' }, { code: 'wind', value: '2' }],
};
const calls: { method: string; url: string; body: any }[] = [];
let badSignature = 0, failNext: number | null = null;
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const url = req.url!, h = req.headers as Record<string, string>;
    const text = [req.method, crypto.createHash('sha256').update(body).digest('hex'), '', url].join('\n');
    const expected = crypto.createHmac('sha256', SECRET).update(ID + (h.access_token ?? '') + h.t + text).digest('hex').toUpperCase();
    const send = (j: object) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(j)); };
    const ok = (result: unknown) => send({ success: true, result });
    if (h.client_id !== ID || h.sign !== expected) { badSignature++; return send({ success: false, code: 1004, msg: 'sign invalid' }); }
    calls.push({ method: req.method!, url, body: body ? JSON.parse(body) : null });
    if (url === '/v1.0/token?grant_type=1') return ok({ access_token: 'token-de-teste', expire_time: 7200 });
    if (failNext !== null && url.endsWith('/commands')) { const code = failNext; failNext = null; return send({ success: false, code, msg: `falha ${AC}` }); }
    if (url.startsWith('/v1.0/users?')) return ok({ list: [{ uid: 'usuario-teste' }] });
    if (url === '/v1.0/users/usuario-teste/devices') return ok(devices);
    const m = /^\/v1\.0\/devices\/([^/]+)\/(status|commands|functions)$/.exec(url);
    if (m?.[2] === 'status') return ok(status[m[1]!] ?? []);
    if (m?.[2] === 'commands') return ok(true);
    if (m?.[2] === 'functions') return ok({ functions: [{ code: 'option', values: '{"range":["mute","menu"]}' }] });
    send({ success: false, code: 1108, msg: 'uri path invalid' });
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const commands = (dev: string) => calls.filter((c) => c.url === `/v1.0/devices/${dev}/commands`).map((c) => c.body.commands);
const env = { DECK_TUYA_BASE: base };

console.log('\n== pacote');
checkPackage(NAME);

console.log('\n== funções puras');
check(safeEndpoint('https://exemplo.invalid') === ENDPOINTS[0] && safeEndpoint(ENDPOINTS[2] + '/') === ENDPOINTS[2], 'a chave só vai para um endereço oficial da Tuya');
check(!/10\.0\.0|aa:bb|aparelho-ar/.test(scrub(`erro 10.0.0.9 aa:bb:cc:dd:ee:ff ${AC}`)), 'o log não leva IP, MAC nem id de aparelho');
check(JSON.stringify(D.translateIrAcCommands([{ code: 'switch', value: true }, { code: 'temp_set', value: 40 }, { code: 'fan_speed_enum', value: 'middle' }, { code: 'fan', value: 'middle' }, { code: 'display', value: false }])) === '[{"code":"switch","value":true},{"code":"temp","value":30},{"code":"fan","value":"mid"}]', 'ar IR: traduz e limita os comandos');
const old = { [`x.power___0_0___aaa`]: { deviceId: 'dev-a', actionType: 'power' }, [`x.plugpower___0_0___bbb`]: { deviceId: 'dev-b' } };
check(D.legacyButton(old, 'x.power', 'aaa')?.deviceId === 'dev-a', 'migração: acha o MESMO botão (ação e id)');
check(D.legacyButton(old, 'x.power', 'zzz') === null && D.legacyButton(old, 'x.tempup', 'aaa') === null, 'migração: nunca herda pela posição nem de outra ação');
{
  process.env.DECK_TUYA_BASE = base;
  const c = new TuyaClient({ clientId: ID, clientSecret: SECRET });
  const list = await c.devices();
  check(list.length === 4 && badSignature === 0, 'cliente: assinatura aceita e aparelhos listados', String(badSignature));
  process.env.DECK_TUYA_BASE = 'https://exemplo.invalid';
  const t = await c.fetchJson('GET', '/x', '', '').catch(() => null);
  check(t === null || t?.success === false, 'DECK_TUYA_BASE só vale para 127.0.0.1');
  delete process.env.DECK_TUYA_BASE;
}

console.log('\n== sem configuração');
{
  const h = await fakeHost(NAME, { env });
  h.add('power', 'b1');
  await until(() => h.shown('b1').includes('Configurar\nTuya'));
  check(h.shown('b1').includes('Configurar\nTuya'), 'sem chaves, o botão pede para configurar');
  h.press('b1');
  check(!!await until(() => h.got.find((m) => m.type === 'toast' && /Configure/.test(m.message))), 'tocar avisa o que falta');
  h.clear(); h.ui('b1', { type: 'credentials', endpoint: ENDPOINTS[0], clientId: ID, clientSecret: SECRET });
  const info = await until(() => h.got.find((m) => m.type === 'ui.send' && m.payload.configured));
  check(info?.payload.devices.length === 4 && !JSON.stringify(info).includes(SECRET), 'a tela recebe os aparelhos, nunca o segredo');
  check(h.global.clientSecret === SECRET && !h.got.some((m) => m.type === 'button.settings.save'), 'chaves guardadas na configuração global, não no botão');
  h.stop();
}

console.log('\n== ações');
{
  const h = await fakeHost(NAME, { env, global: { clientId: ID, clientSecret: SECRET, devices } });
  h.add('power', 'p', { deviceId: AC }); h.add('tempup', 'u', { deviceId: AC }, '1_0'); h.add('tempdial', 'd', { deviceId: AC }, '2_0');
  await until(() => h.shown('p').includes('23°'));
  check(h.shown('p').includes('23°') && h.shown('u').includes('23°'), 'mostra a temperatura lida');
  check(h.shown('p').startsWith('resources/keys/power-on.png|') && h.shown('u').startsWith('resources/keys/tempup.png|') && h.shown('d').startsWith('resources/keys/tempdial.png|'), 'usa as imagens das teclas', h.shown('p'));
  check(calls.filter((c) => c.url === `/v1.0/devices/${AC}/status`).length === 1, 'três botões do mesmo aparelho fazem UMA leitura');
  h.press('u');
  await until(() => commands(AC).length === 1);
  check(JSON.stringify(commands(AC)[0]) === '[{"code":"temp_set","value":24}]', '+1 °C envia temp_set');
  await until(() => h.shown('p').includes('24°'));
  h.rotate('d', 1); h.rotate('d', 1); h.rotate('d', 1);
  await until(() => commands(AC).length === 2); await sleep(500);
  check(commands(AC).length === 2 && commands(AC)[1]![0].value === 27, 'três passos do knob viram um comando só');
  h.press('p');
  await until(() => commands(AC).length === 3);
  check(JSON.stringify(commands(AC)[2]) === '[{"code":"switch","value":false}]' && h.shown('p').includes('OFF'), 'desliga o ar e mostra OFF');
  h.clear(); failNext = 28841002; h.press('p');
  const toast = await until(() => h.got.find((m) => m.type === 'toast'));
  await sleep(100);
  check(/venceu/.test(toast?.message ?? '') && h.shown('p').includes('OFF'), 'falha explica o motivo e desfaz a mudança');
  check(!h.output.includes(AC) && !h.got.some((m) => m.type === 'log' && (m.message.includes(AC) || m.message.includes(SECRET))), 'log sem id de aparelho nem segredo');

  h.add('plugpower', 'pl', { deviceId: PLUG }, '0_1'); h.add('plugtimer', 'ti', { deviceId: PLUG, plugTimerMinutes: '5' }, '1_1');
  await until(() => h.shown('pl').includes('OFF'));
  h.press('ti');
  await until(() => commands(PLUG).length === 2, 6000);
  check(JSON.stringify(commands(PLUG)) === '[[{"code":"switch_1","value":true}],[{"code":"countdown_1","value":300}]]', 'timer liga a tomada e depois agenda', JSON.stringify(commands(PLUG)));
  await until(() => h.shown('ti').includes('5min'));
  check(h.shown('ti').includes('5min'), 'mostra o tempo que falta');

  h.add('irvolume', 'v', { deviceId: TV }, '0_2'); h.add('irkey', 'k', { deviceId: TV, irKey: 'direction:up' }, '1_2'); h.add('irchannel', 'c', { deviceId: TV, irChannelNumber: '12' }, '2_2');
  await sleep(300);
  check(!calls.some((c) => c.url === `/v1.0/devices/${TV}/status`), 'TV por IR não é consultada (não informa estado)');
  h.press('k'); await until(() => commands(TV).length === 1);
  h.press('c'); await until(() => commands(TV).length === 2);
  h.press('v'); await until(() => commands(TV).length === 3);
  h.rotate('v', 2); h.rotate('v', 9); await until(() => commands(TV).length === 4);
  check(JSON.stringify(commands(TV).map((c) => c[0])) === '[{"code":"direction","value":"up"},{"code":"channel","value":12},{"code":"option","value":"mute"},{"code":"volume_control","value":5}]', 'teclas, canal, mudo e knob de volume (limitado a 5)', JSON.stringify(commands(TV)));

  h.add('preset', 'pr', { deviceId: IRAC, targetTemp: '20', targetMode: 'cold', targetSwing: 'on' }, '0_3');
  await sleep(300); h.press('pr'); await until(() => commands(IRAC).length === 1);
  check(JSON.stringify(commands(IRAC)[0]) === '[{"code":"switch","value":true},{"code":"temp","value":20},{"code":"mode","value":"cold"}]', 'preset no ar IR: sem oscilação', JSON.stringify(commands(IRAC)));
  h.stop();
}

console.log('\n== migração da versão antiga');
{
  const h = await fakeHost(NAME, { env });
  h.add('power', 'm1', { deviceId: AC, deviceName: 'Sala', clientId: ID, clientSecret: SECRET, endpoint: ENDPOINTS[0], actionType: 'power', jmgoHost: 'exemplo.local', refreshInterval: '30' });
  await until(() => h.got.find((m) => m.type === 'button.settings.save'));
  const saved = h.got.find((m) => m.type === 'button.settings.save')?.settings;
  check(h.global.clientSecret === SECRET && h.global.refreshSeconds === undefined, 'credenciais salvas no botão vão para a configuração global (intervalo antigo não)');
  check(JSON.stringify(saved) === JSON.stringify({ deviceId: AC, deviceName: 'Sala' }), 'o botão fica sem segredo e mantém o aparelho', JSON.stringify(saved));
  h.stop();
}
{
  const ctx = 'com.smartlife.ulanzistudio.accontrol';
  const h = await fakeHost(NAME, { env, files: { 'config.json': { clientId: ID, clientSecret: SECRET, deviceId: AC }, 'buttons.json': { [`${ctx}.plugpower___0_0___velho`]: { deviceId: PLUG } } } });
  h.add('power', 'novo', {}, '0_0');
  await until(() => h.shown('novo').includes('23°'));
  check(h.global.clientSecret === SECRET && h.global.defaultDeviceId === AC && h.shown('novo').includes('23°'), 'pasta atualizada no lugar: aproveita o config.json antigo');
  check(!h.got.some((m) => m.type === 'button.settings.save'), 'botão novo não herda o que estava na mesma posição');
  h.add('plugpower', 'velho', {}, '3_3');
  await until(() => h.got.find((m) => m.type === 'button.settings.save' && m.id === 'velho'));
  check(h.got.find((m) => m.type === 'button.settings.save' && m.id === 'velho')?.settings.deviceId === PLUG, 'botão antigo sem ajuste salvo: recupera pelo id, mesmo noutra posição');
  h.stop();
}

server.close();
finish();
