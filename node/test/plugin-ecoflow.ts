// Plugin Estação de Energia: host de plugins falso + nuvem falsa (HTTP) + broker MQTT falso, só em 127.0.0.1.
// Nada fala com a EcoFlow, não usa chave real e não toca no chaveiro do sistema.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import crypto from 'node:crypto';
import { fakeHost, checkPackage, pluginDir, check, finish, until, sleep } from './plugin-fake-host.ts';
// @ts-expect-error módulo JS do plugin, sem tipos
import { sign, signString, testApi, testMqtt, privateLogin } from '../../plugins-proprios/estacao-energia.deckplugin/plugin/ecoflow.mjs';
// @ts-expect-error módulo JS do plugin, sem tipos
import { FAMILIES, profile, detect, readings, num } from '../../plugins-proprios/estacao-energia.deckplugin/plugin/models.mjs';
// @ts-expect-error módulo JS do plugin, sem tipos
import { Vault, systemStore } from '../../plugins-proprios/estacao-energia.deckplugin/plugin/vault.mjs';

type Data = Record<string, any>;
const NAME = 'estacao-energia.deckplugin';

console.log('== pacote');
checkPackage(NAME);
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir(NAME), 'plugin.json'), 'utf8'));
check(manifest.id === 'io.github.loez.ecoflow' && !/ecoflow/i.test(manifest.name), 'nome neutro e id esperado');

console.log('== assinatura (vetor de teste da documentação)');
const vec = { sn: '123456789', params: { cmdSet: 11, id: 24, eps: 0 } };
check(signString(vec, 'Fp4SvIprYSDPXtYJidEtUAd1o', '345164', '1671171709428') === 'params.cmdSet=11&params.eps=0&params.id=24&sn=123456789&accessKey=Fp4SvIprYSDPXtYJidEtUAd1o&nonce=345164&timestamp=1671171709428', 'texto assinado igual ao da documentação');
check(sign(vec, 'Fp4SvIprYSDPXtYJidEtUAd1o', '345164', '1671171709428', 'WIbFEKre0s6sLnh4ei7SPUeYnptHG6V') === '07c13b65e037faf3b153d51613638fa80003c4c38d2407379a7f52851af1473e', 'assinatura igual à da documentação');
check(signString({ a: [1, { b: true }], z: { y: 'x' } }, 'k', '1', '2') === 'a[0]=1&a[1].b=true&z.y=x&accessKey=k&nonce=1&timestamp=2', 'listas e objetos achatados');
check(testApi({ DECK_ECOFLOW_API: 'https://evil.test' }) === '' && testApi({ DECK_ECOFLOW_API: 'http://127.0.0.1.evil.test:1' }) === '' && testApi({ DECK_ECOFLOW_API: 'http://127.0.0.1:1234' }) === 'http://127.0.0.1:1234'
  && testMqtt({ DECK_ECOFLOW_MQTT: 'mqtt://10.0.0.1:1883' }) === '', 'troca de servidor só para 127.0.0.1');

console.log('== modelos');
check(detect({ sn: 'R331ZEB4ZEAL0528' }) === 'delta2' && detect({ productName: 'DELTA Max', sn: 'zzz' }) === 'deltamax' && detect({ sn: 'XXXX00000000' }) === '' && detect({ model: 'delta2', sn: 'XXXX' }) === 'delta2'
  && detect({ productName: 'DELTA Pro 3' }) === 'deltapro3', 'detecção por nome, prefixo e escolha manual');
const unknown = profile('', 'public');
check(!unknown.known && !Object.keys(unknown.switches).length && !Object.keys(unknown.numbers).length && readings(unknown, { 'pd.soc': 50 }).soc === 50, 'modelo desconhecido: só leitura');
check(!profile('deltapro3', 'private').supported && !profile('river2', 'public').supported && !Object.keys(profile('deltapro3', 'private').switches).length, 'família sem formato confirmado num modo: sem comandos');

// ---------------- cada família: formato exato de cada comando ----------------
// [id do comando, ligar(bool) ou valor, miolo esperado (sem id/sn), efeito no aparelho simulado]
type Case = [string, boolean | number, Data, Data];
const q = (moduleType: number, operateType: string, params: Data, extra: Data = {}) => ({ version: '1.0', moduleType, operateType, ...extra, params });
const n = (params: Data, needAck = true) => ({ cmdId: 17, cmdFunc: 254, dest: 2, dirDest: 1, dirSrc: 1, needAck, params });
const tcp = (moduleType: number, params: Data) => ({ moduleType, operateType: 'TCP', params });
const pro = (params: Data) => ({ params: { cmdSet: 32, ...params } });
const maxp = (moduleType: number, params: Data) => ({ operateType: 'TCP', moduleType, params: { cmdSet: 32, ...params } });
const cc = (cmdCode: string, params: Data) => ({ cmdCode, params });

const base = { 'pd.soc': 80, 'pd.wattsInSum': 10, 'pd.wattsOutSum': 240 };
const D2: Data = { ...base, 'mppt.cfgAcEnabled': 0, 'mppt.cfgAcXboost': 0, 'mppt.cfgAcOutVol': 127, 'mppt.cfgAcOutFreq': 60, 'mppt.chgPauseFlag': 0, 'mppt.cfgChgWatts': 400, 'pd.dcOutState': 0, 'mppt.carState': 0, 'pd.carState': 0, 'bms_emsStatus.maxChargeSoc': 100, 'bms_emsStatus.minDsgSoc': 0 };
const D2M: Data = { ...base, 'inv.cfgAcEnabled': 0, 'inv.cfgAcXboost': 0, 'inv.cfgAcOutVol': 127, 'inv.cfgAcOutFreq': 2, 'inv.chgPauseFlag': 0, 'inv.SlowChgWatts': 400, 'inv.FastChgWatts': 2400, 'pd.dcOutState': 0, 'pd.carState': 0, 'bms_emsStatus.maxChargeSoc': 100, 'bms_emsStatus.minDsgSoc': 0 };
const OLD: Data = { ...base, 'inv.cfgAcEnabled': 0, 'inv.cfgAcXboost': 0, 'mppt.carState': 0, 'pd.carSwitch': 0, 'pd.dcOutState': 0, 'ems.maxChargeSoc': 100, 'bmsMaster.maxChargeSoc': 100, 'inv.maxChargeSoc': 100, 'ems.minDsgSoc': 0, 'inv.cfgSlowChgWatts': 400 };
const d2Lim: Case[] = [
  ['maxsoc', 90, q(2, 'upsConfig', { maxChgSoc: 90 }), { 'bms_emsStatus.maxChargeSoc': 90 }],
  ['minsoc', 10, q(2, 'dsgCfg', { minDsgSoc: 10 }), { 'bms_emsStatus.minDsgSoc': 10 }],
];
const dc: Case = ['dc12', true, q(5, 'mpptCar', { enabled: 1 }), { 'mppt.carState': 1, 'pd.carState': 1 }];
const usbC: Case = ['usb', true, q(1, 'dcOutCfg', { enabled: 1 }), { 'pd.dcOutState': 1 }];

const PUBLIC: Record<string, { sn: string; data: Data; cases: Case[] }> = {
  delta2: { sn: 'R331TEST00000001', data: D2, cases: [
    ['ac', true, q(5, 'acOutCfg', { enabled: 1, xboost: 0, out_voltage: 127, out_freq: 2 }), { 'mppt.cfgAcEnabled': 1 }],
    ['xboost', true, q(5, 'acOutCfg', { enabled: 0, xboost: 1, out_voltage: 127, out_freq: 2 }), { 'mppt.cfgAcXboost': 1 }],
    usbC, dc, ...d2Lim, ['chargew', 600, q(5, 'acChgCfg', { chgWatts: 600, chgPauseFlag: 0 }), { 'mppt.cfgChgWatts': 600 }]] },
  delta2max: { sn: 'R351TEST00000001', data: D2M, cases: [
    ['ac', true, q(3, 'acOutCfg', { enabled: 1, xboost: 0, out_voltage: 127, out_freq: 2 }), { 'inv.cfgAcEnabled': 1 }],
    usbC, dc, ...d2Lim, ['chargew', 600, q(3, 'acChgCfg', { fastChgWatts: 2400, slowChgWatts: 600, chgPauseFlag: 0 }), { 'inv.SlowChgWatts': 600 }]] },
  river2pro: { sn: 'R621TEST00000001', data: D2, cases: [['ac', true, q(5, 'acOutCfg', { enabled: 1, xboost: 0, out_voltage: 127, out_freq: 2 }), { 'mppt.cfgAcEnabled': 1 }], dc, ...d2Lim] },
  deltapro: { sn: 'DCABTEST00000001', data: OLD, cases: [
    ['ac', true, pro({ id: 66, enabled: 1, xboost: 0 }), { 'inv.cfgAcEnabled': 1 }], ['xboost', true, pro({ id: 66, enabled: 0, xboost: 1 }), { 'inv.cfgAcXboost': 1 }],
    ['dc12', true, pro({ id: 81, enabled: 1 }), { 'mppt.carState': 1 }], ['maxsoc', 90, pro({ id: 49, maxChgSoc: 90 }), { 'ems.maxChargeSoc': 90 }],
    ['minsoc', 10, pro({ id: 51, minDsgSoc: 10 }), { 'ems.minDsgSoc': 10 }], ['chargew', 600, pro({ id: 69, slowChgPower: 600 }), { 'inv.cfgSlowChgWatts': 600 }]] },
  deltamax: { sn: 'DACBTEST00000001', data: OLD, cases: [
    ['ac', true, maxp(3, { id: 66, enabled: 1 }), { 'inv.cfgAcEnabled': 1 }], ['dc12', true, maxp(5, { id: 81, enabled: 1 }), { 'mppt.carState': 1 }],
    ['usb', true, maxp(1, { id: 34, enabled: 1 }), { 'pd.dcOutState': 1 }], ['maxsoc', 90, maxp(3, { id: 49, maxChgSoc: 90 }), { 'ems.maxChargeSoc': 90 }],
    ['minsoc', 10, maxp(2, { id: 51, minDsgSoc: 10 }), { 'ems.minDsgSoc': 10 }]] },
  deltapro3: { sn: 'MR51TEST00000001', data: { cmsBattSoc: 80, flowInfoAcHvOut: 0, flowInfoAcLvOut: 0, flowInfo12v: 0, xboostEn: false, cmsMaxChgSoc: 100, cmsMinDsgSoc: 0, plugInInfoAcInChgPowMax: 400 }, cases: [
    ['ac', true, n({ cfgHvAcOutOpen: true }), { flowInfoAcHvOut: 2 }], ['ac2', true, n({ cfgLvAcOutOpen: true }), { flowInfoAcLvOut: 2 }], ['dc12', true, n({ cfgDc12vOutOpen: true }), { flowInfo12v: 2 }],
    ['xboost', true, n({ cfgXboostEn: true }), { xboostEn: true }], ['maxsoc', 90, n({ cfgMaxChgSoc: 90 }), { cmsMaxChgSoc: 90 }], ['minsoc', 10, n({ cfgMinDsgSoc: 10 }, false), { cmsMinDsgSoc: 10 }],
    ['chargew', 600, n({ cfgPlugInInfoAcInChgPowMax: 600 }), { plugInInfoAcInChgPowMax: 600 }]] },
  delta3maxplus: { sn: 'D3M1TEST00000001', data: { cmsBattSoc: 80, flowInfoAcOut: 4, flowInfoAc2Out: 4, flowInfo12v: 4, xboostEn: false, cmsMaxChgSoc: 100, cmsMinDsgSoc: 0 }, cases: [
    ['ac', true, n({ cfgAcOutOpen: true }), { flowInfoAcOut: 14 }], ['ac2', true, n({ cfgAc2OutOpen: true }), { flowInfoAc2Out: 14 }], ['dc12', true, n({ cfgDc12vOutOpen: true }), { flowInfo12v: 14 }],
    ['xboost', true, n({ cfgXboostEn: true }), { xboostEn: true }], ['maxsoc', 90, n({ cfgMaxChgSoc: 90 }), { cmsMaxChgSoc: 90 }], ['minsoc', 10, n({ cfgMinDsgSoc: 10 }, false), { cmsMinDsgSoc: 10 }]] },
  delta3max: { sn: 'D3N1TEST00000001', data: { cmsBattSoc: 80, flowInfoAcOut: 4, flowInfo12v: 4, xboostEn: false, cmsMaxChgSoc: 100, cmsMinDsgSoc: 0 }, cases: [
    ['ac', true, n({ cfgAcOutOpen: true }), { flowInfoAcOut: 14 }], ['dc12', true, n({ cfgDc12vOutOpen: true }), { flowInfo12v: 14 }], ['maxsoc', 90, n({ cfgMaxChgSoc: 90 }), { cmsMaxChgSoc: 90 }]] },
  deltaproultra: { sn: 'Y711TEST00000001', data: { 'hs_yj751_pd_appshow_addr.soc': 80, 'hs_yj751_pd_appshow_addr.showFlag': 2064, 'hs_yj751_pd_app_set_info_addr.acXboost': 1, 'hs_yj751_pd_app_set_info_addr.acOutFreq': 60,
    'hs_yj751_pd_app_set_info_addr.chgMaxSoc': 100, 'hs_yj751_pd_app_set_info_addr.dsgMinSoc': 0, 'hs_yj751_pd_app_set_info_addr.chgC20SetWatts': 900, 'hs_yj751_pd_app_set_info_addr.chg5p8SetWatts': 3900 }, cases: [
    ['ac', true, cc('YJ751_PD_AC_DSG_SET', { enable: 1, xboost: 1, outFreq: 60 }), { 'hs_yj751_pd_appshow_addr.showFlag': 2068 }],
    ['maxsoc', 90, cc('YJ751_PD_CHG_SOC_MAX_SET', { maxChgSoc: 90 }), { 'hs_yj751_pd_app_set_info_addr.chgMaxSoc': 90 }],
    ['minsoc', 10, cc('YJ751_PD_DSG_SOC_MIN_SET', { minDsgSoc: 10 }), { 'hs_yj751_pd_app_set_info_addr.dsgMinSoc': 10 }],
    ['chargew', 1200, cc('YJ751_PD_AC_CHG_SET', { chgC20Watts: 1200, chg5p8Watts: 3900 }), { 'hs_yj751_pd_app_set_info_addr.chgC20SetWatts': 1200 }]] },
  powerstream: { sn: 'HW51TEST00000001', data: { '20_1.batSoc': 80, '20_1.upperLimit': 100, '20_1.lowerLimit': 5 }, cases: [
    ['maxsoc', 90, cc('WN511_SET_BAT_UPPER_PACK', { upperLimit: 90 }), { '20_1.upperLimit': 90 }], ['minsoc', 10, cc('WN511_SET_BAT_LOWER_PACK', { lowerLimit: 10 }), { '20_1.lowerLimit': 10 }]] },
  smartplug: { sn: 'HW52TEST00000001', data: { '2_1.switchSta': false, '2_1.watts': 105 }, cases: [['power', true, cc('WN511_SOCKET_SET_PLUG_SWITCH_MESSAGE', { plugSwitch: 1 }), { '2_1.switchSta': true }]] },
  stream: { sn: 'BK11TEST00000001', data: { cmsBattSoc: 80, relay2Onoff: false, relay3Onoff: false }, cases: [['ac', true, n({ cfgRelay2Onoff: true }), { relay2Onoff: true }], ['ac2', true, n({ cfgRelay3Onoff: true }), { relay3Onoff: true }]] },
  stream5000: { sn: 'ES21TEST00000001', data: { 'sysEnergyStreamReport-bpSoc': 80, 'devSwitch-acSocketOnoff': false }, cases: [['ac', true, { ...n({ devSwitch: { acSocketOnoff: true } }), cmdId: 38 }, { 'devSwitch-acSocketOnoff': true }]] },
  wave: { sn: 'KT21TEST00000001', data: { 'bms.bmsSoc': 80, 'pd.powerMode': 2 }, cases: [['power', true, q(1, 'powerMode', { powerMode: 1 }), { 'pd.powerMode': 1 }]] },
  glacier: { sn: 'BX11TEST00000001', data: { 'bms_bmsStatus.soc': 80, 'pd.coolMode': 0 }, cases: [['power', true, q(1, 'ecoMode', { mode: 1 }), { 'pd.coolMode': 1 }]] },
  shp2: { sn: 'HD31TEST00000001', data: { 'backupIncreInfo.backupBatPer': 80, foceChargeHight: 100, chargeWattPower: 6000 }, cases: [
    ['maxsoc', 90, cc('PD303_APP_SET', { foceChargeHight: 90 }), { foceChargeHight: 90 }], ['chargew', 3000, cc('PD303_APP_SET', { chargeWattPower: 3000 }), { chargeWattPower: 3000 }]] },
};
const READONLY: Record<string, { sn: string; data: Data }> = {
  shp1: { sn: 'SP10TEST00000001', data: { 'heartbeat.backupBatPer': 80 } },
  powerocean: { sn: 'HJ31TEST00000001', data: { bpSoc: 80 } },
  powerkits: { sn: 'M106TEST00000001', data: { soc: 80 } },
};

const oldCases = (mod: (k: string) => number, dcId: number | null, extra: Case[]): Case[] => [
  ['ac', true, tcp(mod('ac'), { id: 66, enabled: 1 }), { 'inv.cfgAcEnabled': 1 }],
  ...(dcId === null ? [] : [['dc12', true, tcp(mod('dc12'), { id: dcId, enabled: 1 }), { 'mppt.carState': 1, 'pd.carSwitch': 1 }] as Case]), ...extra];
const xb = (moduleType: number): Case => ['xboost', true, tcp(moduleType, { id: 66, xboost: 1 }), { 'inv.cfgAcXboost': 1 }];
const mx = (moduleType: number, id: number, key: string): Case => ['maxsoc', 90, tcp(moduleType, { id, maxChgSoc: 90 }), { [key]: 90 }];
const mn = (moduleType: number): Case => ['minsoc', 10, tcp(moduleType, { id: 51, minDsgSoc: 10 }), { 'ems.minDsgSoc': 10 }];
const slow = (w: number): Case => ['chargew', w, tcp(0, { slowChgPower: w, id: 69 }), { 'inv.cfgSlowChgWatts': w }];
const pAc = (moduleType: number, key: string, extra: Data = {}): Case => ['ac', true, { moduleType, operateType: 'acOutCfg', ...extra, params: { enabled: 1, out_voltage: -1, out_freq: 255, xboost: 255 } }, { [key]: 1 }];
const pXb: Case = ['xboost', true, { moduleType: 5, operateType: 'acOutCfg', params: { enabled: 255, out_voltage: -1, out_freq: 255, xboost: 1 } }, { 'mppt.cfgAcXboost': 1 }];
const strip = (c: Data) => { const { version, ...r } = c; return r; };
const pUsb: Case = ['usb', true, strip(usbC[2]), usbC[3]], pDc: Case = ['dc12', true, strip(dc[2]), dc[3]];
const pMax: Case = ['maxsoc', 90, { moduleType: 2, operateType: 'upsConfig', params: { maxChgSoc: 90 } }, d2Lim[0]![3]];
const pMin: Case = ['minsoc', 10, { moduleType: 2, operateType: 'dsgCfg', params: { minDsgSoc: 10 } }, d2Lim[1]![3]];
const pCh = (w: number): Case => ['chargew', w, { moduleType: 5, operateType: 'acChgCfg', params: { chgWatts: w, chgPauseFlag: 255 } }, { 'mppt.cfgChgWatts': w }];
const pDelta: Case[] = [pAc(5, 'mppt.cfgAcEnabled'), pXb, pUsb, pDc, pMax, pMin, pCh(600)];
const SN_M = 'R351TEST00000001';
const PRIVATE: Record<string, { data: Data; cases: Case[] }> = {
  delta2: { data: D2, cases: pDelta }, delta3_1500: { data: D2, cases: pDelta },
  delta2max: { data: D2M, cases: [pAc(3, 'inv.cfgAcEnabled', { moduleSn: SN_M }), pUsb, pDc,
    ['maxsoc', 90, { moduleType: 2, operateType: 'upsConfig', moduleSn: SN_M, params: { maxChgSoc: 90 } }, d2Lim[0]![3]],
    ['chargew', 600, { moduleType: 3, operateType: 'acChgCfg', moduleSn: SN_M, params: { slowChgWatts: 600, fastChgWatts: 2400, chgPauseFlag: 0 } }, { 'inv.SlowChgWatts': 600 }]] },
  river2: { data: D2, cases: [pAc(5, 'mppt.cfgAcEnabled'), pXb, pDc, pMin, pCh(300)] },
  river2max: { data: D2, cases: [pAc(5, 'mppt.cfgAcEnabled'), pXb, pDc, pMax, pMin, pCh(600)] },
  river2pro: { data: D2, cases: [pAc(5, 'mppt.cfgAcEnabled'), pXb, pDc, pMax, pMin, pCh(600)] },
  deltapro: { data: OLD, cases: oldCases(() => 0, 81, [xb(0), mx(0, 49, 'ems.maxChargeSoc'), mn(0), slow(600)]) },
  deltamax: { data: OLD, cases: oldCases(() => 0, 81, [xb(5), ['usb', true, tcp(0, { enabled: 1, id: 34 }), { 'pd.dcOutState': 1 }], mx(2, 49, 'ems.maxChargeSoc'), mn(2), slow(600)]) },
  deltamini: { data: OLD, cases: oldCases(() => 0, 81, [xb(0), mx(0, 49, 'ems.maxChargeSoc'), slow(600)]) },
  riverpro: { data: OLD, cases: oldCases(() => 0, 34, [xb(0), mx(0, 49, 'bmsMaster.maxChargeSoc')]) },
  rivermax: { data: OLD, cases: oldCases(() => 0, 34, [xb(0), mx(0, 49, 'bmsMaster.maxChargeSoc')]) },
  rivermini: { data: OLD, cases: oldCases(() => 0, null, [xb(0), mx(0, 0, 'inv.maxChargeSoc')]) },
  wave: { data: { 'pd.powerMode': 2 }, cases: [['power', true, { moduleType: 1, operateType: 'powerMode', params: { powerMode: 1 } }, { 'pd.powerMode': 1 }]] },
  glacier: { data: { 'pd.coolMode': 0 }, cases: [['power', true, { moduleType: 1, operateType: 'ecoMode', params: { mode: 1 } }, { 'pd.coolMode': 1 }]] },
};

const clean = (body: Data) => { const { id, sn, from, ...r } = body; return r; };
const canon = (v: any): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
const numeric = (id: string) => ['maxsoc', 'minsoc', 'chargew'].includes(id);

console.log('== formato dos comandos, família por família');
for (const [mode, table] of [['public', PUBLIC], ['private', PRIVATE]] as const) {
  const key = mode === 'public' ? 'pub' : 'priv';
  const supported = Object.keys(FAMILIES).filter((f) => FAMILIES[f][key]).filter((f) => !(mode === 'public' && f in READONLY));
  check(canon(supported.sort()) === canon(Object.keys(table).sort()), `${mode}: toda família com suporte tem caso de teste`, String(supported.filter((f) => !(f in table))));
  for (const [family, t] of Object.entries<any>(table)) {
    const p = profile(family, mode), sn = t.sn ?? (family === 'delta2max' ? SN_M : 'SNTEST0000000001');
    const bad: string[] = [];
    for (const [id, v, body] of t.cases as Case[]) {
      const core = numeric(id) ? p.numbers[id]?.cmd(v, t.data, sn) : p.switches[id]?.cmd(v, t.data, sn);
      if (!core || canon(clean(core)) !== canon(body)) bad.push(`${id}: ${JSON.stringify(core)}`);
      if (canon(Object.keys(core ?? {}).includes('sn')) === 'true') bad.push(`${id}: sn no miolo`);
    }
    check(!bad.length, `${mode} ${family}: ${t.cases.length} comandos no formato esperado`, bad.join(' | '));
  }
}
const noReading = { ...D2 }; delete noReading['mppt.cfgAcOutFreq'];
check(profile('delta2', 'public').switches.ac.cmd(true, noReading, 'x') === null && profile('delta2', 'public').switches.ac.cmd(true, { ...D2, 'mppt.cfgAcOutFreq': 7 }, 'x') === null, 'AC sem leitura (ou frequência inválida): nenhum comando');
check(profile('delta2', 'public').switches.ac.cmd(true, { ...D2, 'mppt.cfgAcOutFreq': 50 }, 'x').params.out_freq === 1 && profile('delta2', 'public').switches.ac.cmd(true, { ...D2, 'mppt.cfgAcOutFreq': 1 }, 'x').params.out_freq === 1, 'frequência lida vira o código da API');
check(profile('deltaproultra', 'public').switches.dc12 === undefined && profile('deltaproultra', 'public').switches.usb === undefined, 'Delta Pro Ultra sem saída DC (bit de estado ambíguo)');
check(readings(profile('powerstream', 'public'), { '20_1.pv1InputWatts': 100, '20_1.pv2InputWatts': 50, '20_1.invOutputWatts': 2000 }).in === 15 && num({ a: '' }, 'a') === null, 'watts em décimos convertidos');

// ---------------- cofre ----------------
console.log('== cofre (comandos falsos, sem tocar no chaveiro real)');
const vdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'deck-eco-vault-'));
check(systemStore('darwin', {}) === 'keychain' && systemStore('linux', {}) === 'secret-service' && systemStore('win32', {}) === 'dpapi'
  && systemStore('darwin', { DECK_ECOFLOW_API: 'http://127.0.0.1:1' }) === 'file' && systemStore('darwin', { DECK_ECOFLOW_VAULT: 'file' }) === 'file', 'escolha do cofre; nos testes sempre o arquivo');
for (const platform of ['darwin', 'linux', 'win32']) {
  const seen: { cmd: string; args: string[]; input: string }[] = [], kept = new Map<string, string>();
  const exec = async (cmd: string, args: string[], input = '') => {
    seen.push({ cmd, args, input });
    if (platform === 'darwin') {
      if (args[0] === '-i') { const a = /-a (\S+) -w (\S+)/.exec(input)!; kept.set(a[1]!, a[2]!); return ''; }
      const a = args.at(args.indexOf('-a') + 1)!;
      if (args[0] === 'delete-generic-password') { kept.delete(a); return ''; }
      return kept.get(a) ?? null;
    }
    if (platform === 'linux') {
      const a = args.at(-1)!;
      if (args[0] === 'store') { kept.set(a, input); return ''; }
      if (args[0] === 'clear') { kept.delete(a); return ''; }
      return kept.get(a) ?? null;
    }
    return args.at(-1)!.includes('::Protect(') ? Buffer.from('dpapi:' + input).toString('base64') : Buffer.from(input, 'base64').toString().slice(6);
  };
  const dir = vdir(), vault = new Vault(dir, { exec, platform, env: {} });
  const box = await vault.seal('senha-muito-secreta'), key = platform === 'win32' ? '' : [...kept.values()][0]!;
  check(await vault.open(box) === 'senha-muito-secreta' && !JSON.stringify(box).includes('senha') && vault.ref.store !== 'file', `${platform}: cifra, lê de volta e decifra`);
  check(seen.every((s) => !s.args.join(' ').includes('senha') && !(key && s.args.join(' ').includes(key)) && !/[0-9a-f]{64}/.test(s.args.join(' '))), `${platform}: nenhum segredo em argumento de processo`);
  check(await vault.open({ ...box, data: Buffer.from('outra coisa').toString('base64') }) === null, `${platform}: conteúdo alterado não abre`);
  await vault.wipe();
  check(kept.size === 0 && !fs.existsSync(path.join(dir, 'cofre.pem')) && await vault.open(box) === null, `${platform}: apagar remove a chave`);
}
{
  const dir = vdir(), vault = new Vault(dir, { exec: async () => null, platform: 'darwin', env: {} });
  const box = await vault.seal('x'), file = path.join(dir, 'cofre.pem');
  check(vault.ref.store === 'file' && await vault.open(box) === 'x' && (process.platform === 'win32' || (fs.statSync(file).mode & 0o777) === 0o600), 'sem cofre do sistema: chave em arquivo 0600 separado');
  const a = await vault.seal('x');
  check(a.iv !== box.iv && a.data !== box.data, 'IV novo a cada cifragem');
}

// ---------------- nuvem falsa ----------------
const AK = 'AKfalsa1234567890', SK = 'SKfalsaSegredo0987654321', MAIL = 'pessoa@teste.invalid', PASS = 'Senha#Secreta-42', MQTT_PASS = 'mqtt-senha-falsa-777', TOKEN = 'token-falso-abc123';
const cloud = new Map<string, { data: Data; online: number; name: string; product?: string; ignore?: boolean }>();
const effects = new Map<string, Data>();   // sn + miolo esperado -> mudança no aparelho
const learn = (sn: string, cases: Case[]) => { for (const [, , body, patch] of cases) effects.set(sn + canon(body), patch); };
const puts: { sn: string; body: Data }[] = [], published: { sn: string; body: Data }[] = [], hits: string[] = [];
let badSignature = 0;
const act = (sn: string, body: Data) => { const c = clean(body); if ('from' in body) delete c.version; const d = cloud.get(sn)!, patch = effects.get(sn + canon(c)); if (patch && !d.ignore) Object.assign(d.data, patch); };

const server = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x'); let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    hits.push(`${req.method} ${u.pathname}`);
    const out = (code: string, data?: unknown) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ code, message: 'x', data })); };
    if (u.pathname === '/auth/login') {
      const b = JSON.parse(raw);
      return b.email === MAIL && Buffer.from(b.password, 'base64').toString() === PASS ? out('0', { token: TOKEN, user: { userId: '4242' } }) : out('2026');
    }
    if (u.pathname === '/iot-auth/app/certification') return req.headers.authorization === `Bearer ${TOKEN}` ? out('0', { url: 'mqtt.ecoflow.com', port: '8883', certificateAccount: 'app-conta', certificatePassword: MQTT_PASS }) : out('401');
    const body = raw ? JSON.parse(raw) : Object.fromEntries(u.searchParams);
    if (req.headers.accesskey !== AK || req.headers.sign !== sign(body, AK, req.headers.nonce, req.headers.timestamp, SK)) { badSignature++; return out('8513'); }
    if (u.pathname.endsWith('/device/list')) return out('0', [...cloud].map(([sn, d]) => ({ sn, deviceName: d.name, online: d.online, ...(d.product && { productName: d.product }) })));
    if (u.pathname.endsWith('/device/quota/all')) return out('0', cloud.get(body.sn)?.data);
    if (u.pathname.endsWith('/device/quota') && req.method === 'PUT') { puts.push({ sn: body.sn, body }); act(body.sn, body); return out('0'); }
    out('404');
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));

// ---------------- broker MQTT falso ----------------
const sockets = new Set<net.Socket>(), subscribed = new Set<string>();
const pkt = (type: number, body: Buffer) => { const len: number[] = []; let x = body.length; do { const d = x % 128; x = Math.floor(x / 128); len.push(x ? d | 128 : d); } while (x); return Buffer.concat([Buffer.from([type, ...len]), body]); };
const s2 = (s: string) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]); };
let mqttPass = MQTT_PASS, connects = 0;
const broker = net.createServer((sock) => {
  sockets.add(sock); sock.on('error', () => {}); sock.on('close', () => sockets.delete(sock));
  let buf: Buffer = Buffer.alloc(0);
  sock.on('data', (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      let len = 0, mult = 1, i = 1, d = 128;
      while (d & 128) { if (i >= buf.length) return; d = buf[i++]!; len += (d & 127) * mult; mult *= 128; }
      if (buf.length < i + len) return;
      const head = buf[0]!, body = buf.subarray(i, i + len); buf = buf.subarray(i + len);
      const type = head >> 4;
      if (type === 1) { connects++; const ok = body.includes(Buffer.from(mqttPass)); sock.write(Buffer.from([0x20, 2, 0, ok ? 0 : 5])); }
      else if (type === 8) { const topics: string[] = []; for (let at = 2; at < body.length;) { const l = body.readUInt16BE(at); topics.push(body.toString('utf8', at + 2, at + 2 + l)); at += 3 + l; } topics.forEach((t) => subscribed.add(t)); sock.write(pkt(0x90, Buffer.concat([body.subarray(0, 2), Buffer.from(topics.map(() => 1))]))); }
      else if (type === 12) sock.write(Buffer.from([0xd0, 0]));
      else if (type === 3) {
        const l = body.readUInt16BE(0), topic = body.toString('utf8', 2, 2 + l), m = JSON.parse(body.toString('utf8', 4 + l));
        sock.write(pkt(0x40, body.subarray(2 + l, 4 + l)));
        const [, user, sn, kind] = /^\/app\/(\d+)\/([^/]+)\/thing\/property\/(get|set)$/.exec(topic) ?? [];
        if (user !== '4242' || !sn || !cloud.has(sn)) continue;
        const dev = cloud.get(sn)!, send = (t: string, o: unknown) => sock.write(pkt(0x30, Buffer.concat([s2(t), Buffer.from(JSON.stringify(o))])));
        if (kind === 'get') send(`${topic}_reply`, { operateType: m.operateType, id: m.id, data: { online: dev.online, quotaMap: dev.data } });
        else { published.push({ sn, body: m }); act(sn, m); send(`${topic}_reply`, { data: { ack: 0 } }); }
      }
    }
  });
});
await new Promise<void>((r) => broker.listen(0, '127.0.0.1', r));
const env = {
  DECK_ECOFLOW_API: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`, DECK_ECOFLOW_MQTT: `mqtt://127.0.0.1:${(broker.address() as net.AddressInfo).port}`,
  DECK_ECOFLOW_VAULT: 'file', DECK_ECOFLOW_POLL_MS: '200', DECK_ECOFLOW_CONFIRM_MS: '30', DECK_ECOFLOW_TIMEOUT_MS: '800',
};
const keyOf = (sn: string) => crypto.createHash('sha256').update(sn).digest('hex').slice(0, 10);
const PUB_CFG = { 'config.json': { mode: 'public', public: { accessKey: AK, secretKey: SK, host: 'api.ecoflow.com' }, interval: 10 } };
const ACTION: Record<string, string> = { ac: 'ac', ac2: 'ac', usb: 'usb', dc12: 'dc12', xboost: 'xboost', power: 'ligar', maxsoc: 'carga-max', minsoc: 'descarga-min', chargew: 'carga-ac' };
const outputs: string[] = [];
type Host = Awaited<ReturnType<typeof fakeHost>>;
const toasts = (h: Host) => h.got.filter((m) => m.type === 'toast').map((m) => m.message as string);
const toast = async (h: Host, re: RegExp, from = 0, ms = 5000) => !!(await until(() => toasts(h).slice(from).some((t) => re.test(t)), ms));
const press = async (h: Host, id: string, re: RegExp) => { const n0 = toasts(h).length; h.press(id); const ok = await toast(h, re, n0); return ok || `(${toasts(h).slice(n0).join(' / ')})`; };
const expect = async (h: Host, id: string, re: RegExp, what: string) => { const r = await press(h, id, re); check(r === true, what, String(r)); };
const shows = async (h: Host, id: string, re: RegExp, what: string) => check(!!(await until(() => re.test(h.face(id)))), what, h.face(id).slice(-300));
const stop = (h: Host) => { outputs.push(h.output, JSON.stringify(h.got), JSON.stringify(h.global)); h.stop(); };

/** Uma família de ponta a ponta: um botão por comando, o aparelho simulado muda e o plugin confirma. */
async function e2e(mode: 'public' | 'private', family: string, sn: string, data: Data, cases: Case[], host: Host) {
  cloud.set(sn, { data: structuredClone(data), online: 1, name: family });
  learn(sn, cases);
  const bad: string[] = [];
  let i = 0;
  for (const [id, v] of cases) {
    const bid = `${mode}-${family}-${i++}`;
    const before = structuredClone(data);
    Object.assign(cloud.get(sn)!.data, before);
    host.add(ACTION[id]!, bid, { device: keyOf(sn), ...(id === 'ac2' && { port: 'ac2' }), ...(typeof v === 'number' && { value: v }) }, `${i}_0`);
    const r = await press(host, bid, /: (ligado|desligado|\d+( W|%))$/);
    if (r !== true) bad.push(`${id} ${r}`);
    host.send({ type: 'button.remove', ...host.buttons.get(bid) });
  }
  check(!bad.length, `${mode} ${family}: enviado uma vez e confirmado (${cases.length})`, bad.join(' | '));
  cloud.delete(sn);
}

console.log('== API oficial, família por família (ponta a ponta)');
{
  for (const [family, t] of Object.entries(PUBLIC)) {
    const h = await fakeHost(NAME, { env, files: PUB_CFG });
    const before = puts.length;
    await e2e('public', family, t.sn, t.data, t.cases, h);
    if (puts.length - before !== t.cases.length) check(false, `${family}: um PUT por toque`, `${puts.length - before}`);
    stop(h);
  }
  check(badSignature === 0, 'todas as chamadas assinadas corretamente');
  for (const [family, t] of Object.entries(READONLY)) {
    cloud.set(t.sn, { data: t.data, online: 1, name: family });
    const h = await fakeHost(NAME, { env, files: PUB_CFG });
    const before = puts.length;
    h.add('bateria', 'b', { device: keyOf(t.sn) }); h.add('ac', 'a', { device: keyOf(t.sn) });
    await shows(h, 'b', />80%</, `${family}: lê a bateria`);
    await expect(h, 'a', /sem comando confirmado/, `${family}: AC mostra o motivo`);
    check(puts.length === before, `${family}: nada é enviado`);
    stop(h); cloud.delete(t.sn);
  }
}

console.log('== segurança dos comandos');
{
  const sn = 'R331TEST00000009', sn2 = 'R331TEST00000010';
  const on = { ...D2, 'mppt.cfgAcEnabled': 1, 'inv.outputWatts': 230 };
  cloud.set(sn, { data: structuredClone(on), online: 1, name: 'Garagem' });
  cloud.set(sn2, { data: { ...D2, 'pd.soc': 33 }, online: 1, name: 'Sala' });
  cloud.set('QQQQ000000000001', { data: { 'pd.soc': 55 }, online: 1, name: 'Novo' });
  const off = { ...q(5, 'acOutCfg', { enabled: 0, xboost: 0, out_voltage: 127, out_freq: 2 }) };
  effects.set(sn + canon(off), { 'mppt.cfgAcEnabled': 0 });
  const h = await fakeHost(NAME, { env, files: PUB_CFG });
  h.add('ac', 'ac', { device: keyOf(sn) }); h.add('bateria', 'b1', { device: keyOf(sn) }, '1_0'); h.add('bateria', 'b2', { device: keyOf(sn2) }, '2_0');
  await shows(h, 'b1', />80%</, 'primeira estação'); await shows(h, 'b2', />33%</, 'segunda estação: cada botão escolhe a sua');
  await shows(h, 'ac', />ON<[\s\S]*230 W/, 'tecla AC ligada com os watts');
  let from = puts.length;
  await expect(h, 'ac', /230 W agora\. Toque de novo em 3 s/, 'primeiro toque para desligar só avisa, com os watts');
  check(puts.length === from && /Desligar\?/.test(h.face('ac')), 'nada enviado no primeiro toque');
  await sleep(3200);
  await expect(h, 'ac', /Toque de novo/, 'depois de 3 s o toque pede confirmação de novo');
  check(puts.length === from, 'nada enviado');
  await expect(h, 'ac', /AC: desligado/, 'segundo toque dentro do prazo desliga e confirma');
  check(puts.length === from + 1 && canon(clean(puts.at(-1)!.body)) === canon(off), 'um comando, preservando tensão, 60 Hz e X-Boost');

  Object.assign(cloud.get(sn)!.data, on);
  await expect(h, 'ac', /Toque de novo/, 'arma de novo');
  cloud.get(sn)!.data['mppt.cfgAcEnabled'] = 0; from = puts.length;
  await expect(h, 'ac', /Já está desligado/, 'se desligou sozinho, o segundo toque não religa');
  check(puts.length === from, 'nada enviado');

  cloud.get(sn)!.online = 0;
  await expect(h, 'ac', /offline: nada enviado/, 'offline: não alterna');
  cloud.get(sn)!.online = 1; delete cloud.get(sn)!.data['mppt.cfgAcEnabled'];
  await expect(h, 'ac', /Sem leitura do estado/, 'sem estado: não alterna');
  cloud.get(sn)!.data['mppt.cfgAcEnabled'] = 0; delete cloud.get(sn)!.data['mppt.cfgAcOutFreq'];
  await expect(h, 'ac', /Leitura incompleta/, 'sem a frequência lida: não envia');
  check(puts.length === from, 'nenhum comando nesses casos');

  Object.assign(cloud.get(sn)!.data, { ...D2 }); cloud.get(sn)!.ignore = true; from = puts.length;
  await expect(h, 'ac', /Sem confirmação/, 'aparelho que ignora: avisa');
  await sleep(600);
  check(puts.length === from + 1, 'o comando não é repetido sozinho');
  cloud.get(sn)!.ignore = false;

  h.add('descarga-min', 'min', { device: keyOf(sn2), value: 30 }, '3_0');
  cloud.get(sn2)!.data['pd.soc'] = 25; effects.set(sn2 + canon(q(2, 'dsgCfg', { minDsgSoc: 30 })), { 'bms_emsStatus.minDsgSoc': 30 }); from = puts.length;
  await expect(h, 'min', /pode desligar as saídas/, 'limite de descarga acima da carga pede confirmação');
  check(puts.length === from, 'nada enviado');
  await expect(h, 'min', /30%$/, 'segundo toque aplica');

  h.add('carga-ac', 'kw', { device: keyOf(sn2), value: 400 }, '4_0'); cloud.get(sn2)!.data['mppt.cfgChgWatts'] = 200;
  effects.set(sn2 + canon(q(5, 'acChgCfg', { chgWatts: 500, chgPauseFlag: 0 })), { 'mppt.cfgChgWatts': 500 });
  await shows(h, 'kw', />200 W</, 'tecla mostra a potência atual');
  from = puts.length; h.rotate('kw', 1);
  await shows(h, 'kw', />500 W<[\s\S]*aperte/, 'knob escolhe o próximo valor');
  check(puts.length === from, 'girar não envia');
  await expect(h, 'kw', /500 W$/, 'apertar aplica o escolhido');
  h.add('carga-ac', 'bad', { device: keyOf(sn2), value: 99999 }, '5_0');
  await expect(h, 'bad', /Escolha um valor entre/, 'valor fora da faixa é recusado');

  h.add('bateria', 'u', { device: keyOf('QQQQ000000000001') }, '0_1'); h.add('ac', 'ua', { device: keyOf('QQQQ000000000001') }, '1_1');
  await shows(h, 'u', />55%</, 'modelo desconhecido: lê o que vier');
  await expect(h, 'ua', /Modelo desconhecido: só leitura/, 'e explica por que não comanda');
  h.clear(); h.ui('ua', { type: 'set_model', device: keyOf('QQQQ000000000001'), model: 'delta2' });
  const st: any = await until(() => h.got.find((m) => m.type === 'ui.send' && m.payload.devices?.some((d: any) => d.model === 'delta2'))?.payload);
  check(!!st && !JSON.stringify(st).includes('QQQQ000000000001') && !JSON.stringify(st).includes(SK), 'escolha manual do modelo; a tela recebe o número mascarado e nenhuma chave');

  console.log('== só consulta com botão visível; recuo em erro');
  for (const b of h.buttons.values()) h.send({ type: 'button.active', ...b, active: false });
  await sleep(500); let count = hits.length; await sleep(800);
  check(hits.length === count, 'nenhum botão visível: nenhuma chamada', `${hits.length - count}`);
  h.send({ type: 'button.active', ...h.buttons.get('b1'), active: true });
  check(!!(await until(() => hits.length > count)), 'volta a consultar quando aparece');
  cloud.get(sn)!.data = undefined as any;   // resposta sem dados
  await sleep(300); cloud.get(sn)!.data = structuredClone(D2);
  h.send({ type: 'button.active', ...h.buttons.get('b1'), active: false });
  stop(h);
  cloud.clear();
}

console.log('== conectar pela tela (chaves)');
{
  cloud.set('R331TEST00000011', { data: D2, online: 1, name: 'A' });
  const h = await fakeHost(NAME, { env });
  h.add('bateria', 'b'); await shows(h, 'b', />configurar</, 'sem configuração');
  h.clear(); h.ui('b', { type: 'connect', mode: 'public', accessKey: AK, secretKey: 'errada' });
  check(!!(await until(() => h.got.find((m) => m.payload?.error && /recusadas/.test(m.payload.error)))), 'chave errada: erro claro');
  check(!fs.existsSync(path.join(h.dir, 'config.json')), 'nada gravado');
  h.ui('b', { type: 'connect', mode: 'public', accessKey: AK, secretKey: SK });
  await shows(h, 'b', />80%</, 'conecta e mostra');
  const file = path.join(h.dir, 'config.json');
  check(process.platform === 'win32' || (fs.statSync(file).mode & 0o777) === 0o600, 'config.json 0600');
  check(!JSON.stringify(h.global).includes(SK) && !JSON.stringify(h.got).includes(SK), 'a chave não volta para a tela nem vai para o global');
  stop(h); cloud.clear();
}

console.log('== modo e-mail (não oficial)');
{
  let h = await fakeHost(NAME, { env });
  h.add('bateria', 'b');
  const ui = (re: RegExp) => until(() => h.got.find((m) => m.type === 'ui.send' && re.test(`${m.payload.error ?? ''}${m.payload.message ?? ''}`)));
  h.ui('b', { type: 'connect', mode: 'private', email: MAIL, password: PASS });
  check(!!(await ui(/avisos/)) && !hits.includes('POST /auth/login'), 'sem aceitar os riscos não faz login');
  h.ui('b', { type: 'connect', mode: 'private', email: MAIL, password: 'errada', accept: true });
  check(!!(await ui(/Login recusado/)), 'senha errada: erro claro');
  h.ui('b', { type: 'connect', mode: 'private', email: MAIL, password: PASS, accept: true });
  check(!!(await ui(/Conectado/)), 'login feito');
  const file = path.join(h.dir, 'config.json'), saved = () => fs.readFileSync(file, 'utf8');
  const key = fs.readFileSync(path.join(h.dir, 'cofre.pem'), 'utf8');
  const leak = (t: string) => [PASS, Buffer.from(PASS).toString('base64'), MQTT_PASS, TOKEN, key].some((s) => t.includes(s));
  check(!leak(saved()) && JSON.parse(saved()).private.password.iv, 'config.json sem senha, token, credenciais nem chave');
  check(process.platform === 'win32' || (fs.statSync(file).mode & 0o777) === 0o600, 'config.json 0600');
  const SNP = 'R331TEST00000012';
  cloud.set(SNP, { data: structuredClone(D2), online: 1, name: 'A' });
  h.ui('b', { type: 'add_device', sn: SNP.toLowerCase(), name: 'Escritório', model: 'delta2' });
  await shows(h, 'b', />80%</, 'aparelho adicionado pelo número de série; latestQuotas lido');
  check([...subscribed].includes(`/app/device/property/${SNP}`) && [...subscribed].includes(`/app/4242/${SNP}/thing/property/get_reply`), 'assina os tópicos');
  h.add('ac', 'ac', {}, '1_0'); learn(SNP, [pDelta[0]!]);
  let from = published.length;
  await expect(h, 'ac', /AC: ligado/, 'liga pelo MQTT e confirma');
  check(published.length === from + 1 && published.at(-1)!.body.version === '1.0' && canon(clean(published.at(-1)!.body)) === canon({ version: '1.0', ...pDelta[0]![2] }), 'um publish, no formato privado');
  from = published.length;
  await expect(h, 'ac', /Toque de novo/, 'desligar também pede segundo toque');
  check(published.length === from, 'nada publicado');
  cloud.get(SNP)!.online = 0;
  await expect(h, 'ac', /offline: nada enviado/, 'offline pelo latestQuotas: não alterna');
  cloud.get(SNP)!.online = 1;

  // conexão derrubada e credenciais vencidas: novo login com a senha decifrada
  mqttPass = 'outra'; const logins = hits.filter((x) => x === 'POST /auth/login').length;
  const cfgSession = JSON.parse(saved()).private.session.data;
  mqttPass = MQTT_PASS;
  const dir = h.dir, keep = { 'config.json': JSON.parse(saved()) };
  fs.copyFileSync(path.join(dir, 'cofre.pem'), path.join(os.tmpdir(), `deck-eco-key-${process.pid}`));
  stop(h);
  // mesmo config, processo novo: reusa as credenciais sem novo login
  h = await restart(keep, `deck-eco-key-${process.pid}`);
  h.add('bateria', 'b'); await shows(h, 'b', />80%</, 'reinício usa as credenciais cifradas');
  check(hits.filter((x) => x === 'POST /auth/login').length === logins && !!cfgSession, 'sem novo login no reinício');
  mqttPass = 'nova-senha-do-broker'; for (const s of sockets) s.destroy();
  const relogin = await until(() => hits.filter((x) => x === 'POST /auth/login').length > logins, 8000);
  check(!!relogin, 'broker recusou: faz um novo login');
  await sleep(1500);
  check(hits.filter((x) => x === 'POST /auth/login').length === logins + 1, 'só um (sem insistir na conta)');
  mqttPass = MQTT_PASS;
  check(!leak(h.output) && !leak(JSON.stringify(h.got)) && !leak(JSON.stringify(h.global)), 'segredos fora de log, tela e global');
  h.ui('b', { type: 'logout' });
  check(!!(await until(() => !fs.existsSync(path.join(h.dir, 'config.json')) && !fs.existsSync(path.join(h.dir, 'cofre.pem')))), 'desconectar apaga config e chave');
  stop(h); fs.rmSync(path.join(os.tmpdir(), `deck-eco-key-${process.pid}`), { force: true }); cloud.clear();
}
/** Um processo novo do plugin com o mesmo config.json e a mesma chave. */
async function restart(files: Record<string, unknown>, keyName: string) {
  const h = await fakeHost(NAME, { env, files });
  fs.copyFileSync(path.join(os.tmpdir(), keyName), path.join(h.dir, 'cofre.pem'));
  return h;
}

console.log('== modo e-mail, família por família (ponta a ponta)');
{
  for (const [family, t] of Object.entries(PRIVATE)) {
    const h = await fakeHost(NAME, { env });
    const sn = family === 'delta2max' ? SN_M : `PRIV${family.toUpperCase().replace(/[^A-Z0-9]/g, '')}0001`;
    h.add('bateria', 'b'); h.ui('b', { type: 'connect', mode: 'private', email: MAIL, password: PASS, accept: true });
    await until(() => h.got.find((m) => m.payload?.message === 'Conectado'));
    cloud.set(sn, { data: structuredClone(t.data), online: 1, name: family });
    h.ui('b', { type: 'add_device', sn, name: family, model: family });
    await until(() => h.got.find((m) => m.payload?.devices?.length));
    const before = published.length;
    await e2e('private', family, sn, t.data, t.cases, h);
    if (published.length - before !== t.cases.length) check(false, `${family}: um publish por toque`, `${published.length - before}`);
    stop(h);
  }
  const h = await fakeHost(NAME, { env });
  h.add('bateria', 'b'); h.ui('b', { type: 'connect', mode: 'private', email: MAIL, password: PASS, accept: true });
  await until(() => h.got.find((m) => m.payload?.message === 'Conectado'));
  h.ui('b', { type: 'add_device', sn: 'MR51TEST00000009', name: 'P3', model: 'auto' });
  await shows(h, 'b', />modo e-mail</, 'família protobuf no modo e-mail: aviso');
  h.add('ac', 'a', {}, '1_0');
  await expect(h, 'a', /sem suporte no modo e-mail/, 'e nenhum comando');
  stop(h);
}

const all = outputs.join('\n');
check(![SK, PASS, MQTT_PASS, TOKEN, 'R331TEST00000001'].some((s) => all.includes(s)), 'em nenhum momento: chave, senha, token ou número de série completo em log, tela ou global');
check(privateLogin.length >= 3, 'login privado recebe e-mail, senha e servidor');
server.close(); broker.close(); for (const s of sockets) s.destroy();
finish();
