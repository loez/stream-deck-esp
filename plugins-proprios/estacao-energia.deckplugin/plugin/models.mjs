// Tabela por família de aparelho: onde ler cada valor e qual é o formato de cada comando, separado por API.
//   pub  = API oficial de desenvolvedor (formatos da documentação pública em developer.ecoflow.com, lida em 01/01/2027)
//   priv = API do aplicativo, NÃO oficial (formatos conferidos no projeto tolwi/hassio-ecoflow-cloud, Apache 2.0; usado como referência, sem cópia de código)
// Regra: só existe comando aqui quando o formato está confirmado para AQUELA família naquela API. Nada por analogia.
// Um comando devolve o "miolo" (o envelope é do transporte) ou null quando falta uma leitura do aparelho que precisa ser preservada.

// ---------------- leitura ----------------
export const num = (d, keys) => {
  for (const k of [keys].flat()) {
    const v = d?.[k];
    if (v === true || v === false) return Number(v);
    if (v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
};
const onOff = (v) => (v === 1 ? true : v === 0 ? false : null);
const sum = (d, keys, scale = 1) => {
  let total = null;
  for (const k of keys) { const v = num(d, k); if (v !== null) total = (total ?? 0) + v * scale; }
  return total;
};
const rid = () => 100000000 + Math.floor(Math.random() * 899999999);

// ---------------- definições de interruptor e de valor ----------------
/** state: chaves do estado; cmd(on, dados, sn); watts: chaves somadas na confirmação de desligamento. */
const sw = (label, state, cmd, { watts = [], scale = 1, decode = onOff, confirm = true } = {}) =>
  ({ label, state: [state].flat(), cmd, decode, confirm, watts: (d) => sum(d, watts, scale) });
const value = (state, min, max, cmd) => ({ state: [state].flat(), min, max, cmd });

const USB_W = ['pd.usb1Watts', 'pd.usb2Watts', 'pd.qcUsb1Watts', 'pd.qcUsb2Watts', 'pd.typec1Watts', 'pd.typec2Watts'];
const BMS = { soc: ['bms_emsStatus.lcdShowSoc', 'pd.soc', 'bms_bmsStatus.soc'], in: ['pd.wattsInSum'], out: ['pd.wattsOutSum'], chg: ['bms_emsStatus.chgRemainTime'], dsg: ['bms_emsStatus.dsgRemainTime'] };
const EMS = { soc: ['ems.lcdShowSoc', 'pd.soc', 'bmsMaster.soc'], in: ['pd.wattsInSum'], out: ['pd.wattsOutSum'], chg: ['ems.chgRemainTime'], dsg: ['ems.dsgRemainTime'] };
const PDREAD = { soc: ['pd.soc', 'bmsMaster.soc', 'inv.soc'], in: ['pd.wattsInSum'], out: ['pd.wattsOutSum'], chg: ['pd.remainTime'], dsg: ['pd.remainTime'] };
const CMS = { soc: ['cmsBattSoc'], in: ['powInSumW'], out: ['powOutSumW'], chg: ['cmsChgRemTime'], dsg: ['cmsDsgRemTime'] };

// ---------------- Delta 2, River 2 e parentes (moduleType + operateType) ----------------
// A API oficial manda { moduleType, operateType, params }. Tensão, frequência e X-Boost vão como LIDOS do aparelho.
const freqCode = (v) => (v === 1 || v === 2 ? v : v === 50 ? 1 : v === 60 ? 2 : null);   // 1 = 50 Hz, 2 = 60 Hz
const mod = (moduleType, operateType, params, extra) => ({ id: rid(), version: '1.0', moduleType, operateType, ...extra, params });
const pubAc = (moduleType, p) => (over, d) => {
  const enabled = over.enabled ?? num(d, `${p}.cfgAcEnabled`), xboost = over.xboost ?? num(d, `${p}.cfgAcXboost`);
  const out_voltage = num(d, `${p}.cfgAcOutVol`), out_freq = freqCode(num(d, `${p}.cfgAcOutFreq`));
  if ([enabled, xboost, out_voltage, out_freq].includes(null)) return null;
  return mod(moduleType, 'acOutCfg', { enabled, xboost, out_voltage, out_freq });
};
const pubAcSwitches = (moduleType, p) => ({
  ac: sw('AC', `${p}.cfgAcEnabled`, (on, d) => pubAc(moduleType, p)({ enabled: Number(on) }, d), { watts: ['inv.outputWatts'] }),
  xboost: sw('X-Boost', `${p}.cfgAcXboost`, (on, d) => pubAc(moduleType, p)({ xboost: Number(on) }, d), { watts: ['inv.outputWatts'] }),
});
const dc12 = (cmd) => sw('12 V', ['mppt.carState', 'pd.carState'], cmd, { watts: ['pd.carWatts'] });
const usbPort = (cmd) => sw('USB', 'pd.dcOutState', cmd, { watts: USB_W });
const car = (on) => mod(5, 'mpptCar', { enabled: Number(on) });
const usb = (on) => mod(1, 'dcOutCfg', { enabled: Number(on) });
const maxSoc = (extra) => value('bms_emsStatus.maxChargeSoc', 50, 100, (v, d, sn) => mod(2, 'upsConfig', { maxChgSoc: v }, extra?.(sn)));
const minSoc = (extra) => value('bms_emsStatus.minDsgSoc', 0, 30, (v, d, sn) => mod(2, 'dsgCfg', { minDsgSoc: v }, extra?.(sn)));

// no modo e-mail o envelope (id e version) é do transporte
const plain = (cmd) => (...args) => { const { id, version, ...core } = cmd(...args); return core; };
const plainValue = (v) => ({ ...v, cmd: plain(v.cmd) });

// API do aplicativo: nos campos de AC, 255 e -1 significam "não mexer" (preserva o que está no aparelho).
const privAc = (moduleType, p, extra) => sw('AC', `${p}.cfgAcEnabled`, (on, d, sn) => ({ moduleType, operateType: 'acOutCfg', ...extra?.(sn), params: { enabled: Number(on), out_voltage: -1, out_freq: 255, xboost: 255 } }), { watts: ['inv.outputWatts'] });
const privXboost = (moduleType, p) => sw('X-Boost', `${p}.cfgAcXboost`, (on) => ({ moduleType, operateType: 'acOutCfg', params: { enabled: 255, out_voltage: -1, out_freq: 255, xboost: Number(on) } }), { watts: ['inv.outputWatts'] });
const privCharge = (min, max) => value('mppt.cfgChgWatts', min, max, (v) => ({ moduleType: 5, operateType: 'acChgCfg', params: { chgWatts: v, chgPauseFlag: 255 } }));
const privD2 = (chargeMin, chargeMax, { usb: hasUsb = true, dc = true, max = true, min = true } = {}) => ({
  read: BMS,
  switches: { ac: privAc(5, 'mppt'), xboost: privXboost(5, 'mppt'), ...(hasUsb && { usb: usbPort(plain(usb)) }), ...(dc && { dc12: dc12(plain(car)) }) },
  numbers: { ...(max && { maxsoc: plainValue(maxSoc()) }), ...(min && { minsoc: plainValue(minSoc()) }), chargew: privCharge(chargeMin, chargeMax) },
});

// ---------------- comandos "TCP" (Delta Pro, Delta Max, River antigos) ----------------
const tcp = (moduleType, params) => ({ moduleType, operateType: 'TCP', params });
const acXb = (d, over) => {
  const enabled = over.enabled ?? num(d, 'inv.cfgAcEnabled'), xboost = over.xboost ?? num(d, 'inv.cfgAcXboost');
  return enabled === null || xboost === null ? null : { enabled, xboost };
};
const proPub = (id, p) => ({ params: { cmdSet: 32, id, ...p } });   // Delta Pro oficial: só sn + params
const maxPub = (moduleType, id, p) => ({ id: rid(), operateType: 'TCP', moduleType, params: { cmdSet: 32, id, ...p } });
const oldPriv = ({ read = EMS, moduleType = () => 0, xb = true, dcId, dcKey = 'mppt.carState', usbId, maxId, maxKey = 'ems.maxChargeSoc', maxMin = 50, minId, chargeMin, chargeMax } = {}) => ({
  read,
  switches: {
    ac: sw('AC', 'inv.cfgAcEnabled', (on) => tcp(moduleType('ac'), { id: 66, enabled: Number(on) }), { watts: ['inv.outputWatts'] }),
    ...(xb && { xboost: sw('X-Boost', 'inv.cfgAcXboost', (on) => tcp(moduleType('xboost'), { id: 66, xboost: Number(on) }), { watts: ['inv.outputWatts'] }) }),
    ...(dcId !== undefined && { dc12: sw('12 V', dcKey, (on) => tcp(moduleType('dc12'), { id: dcId, enabled: Number(on) }), { watts: ['pd.carWatts'] }) }),
    ...(usbId !== undefined && { usb: usbPort((on) => tcp(moduleType('usb'), { id: usbId, enabled: Number(on) })) }),
  },
  numbers: {
    ...(maxId !== undefined && { maxsoc: value(maxKey, maxMin, 100, (v) => tcp(moduleType('maxsoc'), { id: maxId, maxChgSoc: v })) }),
    ...(minId !== undefined && { minsoc: value('ems.minDsgSoc', 0, 30, (v) => tcp(moduleType('minsoc'), { id: minId, minDsgSoc: v })) }),
    ...(chargeMax && { chargew: value('inv.cfgSlowChgWatts', chargeMin, chargeMax, (v) => tcp(0, { slowChgPower: v, id: 69 })) }),
  },
});

// ---------------- Delta Pro 3 e Delta 3 Max (cmdId/cmdFunc, só API oficial) ----------------
const cfg = (params, needAck = true) => ({ cmdId: 17, cmdFunc: 254, dest: 2, dirDest: 1, dirSrc: 1, needAck, params });
const flow = (map) => (v) => (v in map ? map[v] : null);
const cfgSwitch = (label, state, key, decode, watts) => sw(label, state, (on) => cfg({ [key]: on }), { watts, decode });
const boolState = (v) => onOff(v);
const xboostNew = sw('X-Boost', 'xboostEn', (on) => cfg({ cfgXboostEn: on }), { watts: ['powGetAcOut'], decode: boolState });
const cfgNumbers = {
  maxsoc: value('cmsMaxChgSoc', 50, 100, (v) => cfg({ cfgMaxChgSoc: v })),
  minsoc: value('cmsMinDsgSoc', 0, 30, (v) => cfg({ cfgMinDsgSoc: v }, false)),
};
const d3flow = flow({ 4: false, 14: true });   // 4 = desligado; outro valor não documentado = estado desconhecido
const d3max = (ac2) => ({
  read: CMS,
  switches: {
    ac: cfgSwitch('AC', 'flowInfoAcOut', 'cfgAcOutOpen', d3flow, ['powGetAcOut']),
    ...(ac2 && { ac2: cfgSwitch('AC 2', 'flowInfoAc2Out', 'cfgAc2OutOpen', d3flow, ['powGetAc2Out']) }),
    dc12: cfgSwitch('12 V', 'flowInfo12v', 'cfgDc12vOutOpen', d3flow, ['powGet12v']),
    xboost: xboostNew,
  },
  numbers: cfgNumbers,
});
const dp3flow = flow({ 0: false, 2: true });

// ---------------- Delta Pro Ultra ----------------
const DPU = 'hs_yj751_pd_appshow_addr', DPUSET = 'hs_yj751_pd_app_set_info_addr';
const code = (cmdCode, params) => ({ cmdCode, params });
const dpuAc = (over, d) => {
  const flag = num(d, `${DPU}.showFlag`), enable = over.enable ?? (flag === null ? null : (flag >> 2) & 1);   // 3º dígito binário, da direita
  const xboost = over.xboost ?? num(d, `${DPUSET}.acXboost`), outFreq = num(d, `${DPUSET}.acOutFreq`);
  return [enable, xboost, outFreq].includes(null) || ![50, 60].includes(outFreq) ? null : code('YJ751_PD_AC_DSG_SET', { enable, xboost, outFreq });
};

// ---------------- famílias ----------------
export const FAMILIES = {
  delta2: {
    label: 'DELTA 2 / E980', products: ['DELTA 2'], prefixes: ['R331'],
    pub: {
      read: BMS,
      switches: { ...pubAcSwitches(5, 'mppt'), usb: usbPort(usb), dc12: dc12(car) },
      numbers: {
        maxsoc: maxSoc(), minsoc: minSoc(),
        chargew: value('mppt.cfgChgWatts', 200, 1200, (v, d) => { const p = num(d, ['mppt.chgPauseFlag', 'mqtt.chgPauseFlag']); return p === null ? null : mod(5, 'acChgCfg', { chgWatts: v, chgPauseFlag: p }); }),
      },
    },
    priv: privD2(200, 1200),
  },
  delta2max: {
    label: 'DELTA 2 Max', products: ['DELTA 2 Max'], prefixes: ['R351'],
    pub: {
      read: BMS,
      switches: { ...pubAcSwitches(3, 'inv'), usb: usbPort(usb), dc12: dc12(car) },
      numbers: {
        maxsoc: maxSoc(), minsoc: minSoc(),
        chargew: value('inv.SlowChgWatts', 200, 2400, (v, d) => {
          const fast = num(d, 'inv.FastChgWatts'), pause = num(d, 'inv.chgPauseFlag');
          return fast === null || pause === null ? null : mod(3, 'acChgCfg', { fastChgWatts: fast, slowChgWatts: v, chgPauseFlag: pause });
        }),
      },
    },
    priv: {
      read: BMS,
      // sem X-Boost: há relato aberto de que o aparelho ignora o comando por esta API
      switches: { ac: privAc(3, 'inv', (sn) => ({ moduleSn: sn })), usb: usbPort(plain(usb)), dc12: dc12(plain(car)) },
      numbers: {
        maxsoc: plainValue(maxSoc((sn) => ({ moduleSn: sn }))), minsoc: plainValue(minSoc((sn) => ({ moduleSn: sn }))),
        chargew: value('inv.SlowChgWatts', 200, 2400, (v, d, sn) => { const fast = num(d, 'inv.FastChgWatts'); return fast === null ? null : { moduleType: 3, operateType: 'acChgCfg', moduleSn: sn, params: { slowChgWatts: v, fastChgWatts: fast, chgPauseFlag: 0 } }; }),
      },
    },
  },
  delta3_1500: { label: 'DELTA 3 1500', products: ['DELTA 3 1500'], prefixes: [], priv: privD2(200, 1500) },
  river2: { label: 'River 2', products: ['RIVER 2'], prefixes: [], priv: privD2(100, 360, { usb: false, max: false }) },
  river2max: { label: 'River 2 Max', products: ['RIVER 2 Max'], prefixes: [], priv: privD2(50, 660, { usb: false }) },
  river2pro: {
    label: 'River 2 Pro', products: ['RIVER 2 Pro'], prefixes: ['R621'],
    pub: {
      read: BMS,
      switches: { ...pubAcSwitches(5, 'mppt'), dc12: dc12(car) },
      numbers: { maxsoc: maxSoc(), minsoc: minSoc() },
    },
    priv: privD2(100, 950, { usb: false }),
  },
  deltapro: {
    label: 'DELTA Pro', products: ['DELTA Pro'], prefixes: ['DCAB'],
    pub: {
      read: EMS,
      switches: {
        ac: sw('AC', 'inv.cfgAcEnabled', (on, d) => { const p = acXb(d, { enabled: Number(on) }); return p && proPub(66, p); }, { watts: ['inv.outputWatts'] }),
        xboost: sw('X-Boost', 'inv.cfgAcXboost', (on, d) => { const p = acXb(d, { xboost: Number(on) }); return p && proPub(66, p); }, { watts: ['inv.outputWatts'] }),
        dc12: sw('12 V', 'mppt.carState', (on) => proPub(81, { enabled: Number(on) }), { watts: ['pd.carWatts'] }),
      },
      numbers: {
        maxsoc: value('ems.maxChargeSoc', 50, 100, (v) => proPub(49, { maxChgSoc: v })),
        minsoc: value('ems.minDsgSoc', 0, 30, (v) => proPub(51, { minDsgSoc: v })),
        chargew: value('inv.cfgSlowChgWatts', 200, 2900, (v) => proPub(69, { slowChgPower: v })),
      },
    },
    priv: oldPriv({ dcId: 81, maxId: 49, minId: 51, chargeMin: 200, chargeMax: 2900 }),
  },
  deltamax: {
    label: 'DELTA Max', products: ['DELTA Max'], prefixes: ['DACB'],
    pub: {
      read: EMS,
      switches: {
        ac: sw('AC', 'inv.cfgAcEnabled', (on) => maxPub(3, 66, { enabled: Number(on) }), { watts: ['inv.outputWatts'] }),
        dc12: sw('12 V', 'mppt.carState', (on) => maxPub(5, 81, { enabled: Number(on) }), { watts: ['pd.carWatts'] }),
        usb: usbPort((on) => maxPub(1, 34, { enabled: Number(on) })),
      },
      numbers: {
        maxsoc: value('ems.maxChargeSoc', 50, 100, (v) => maxPub(3, 49, { maxChgSoc: v })),
        minsoc: value('ems.minDsgSoc', 0, 30, (v) => maxPub(2, 51, { minDsgSoc: v })),
      },
    },
    priv: oldPriv({ moduleType: (k) => ({ xboost: 5, maxsoc: 2, minsoc: 2 }[k] ?? 0), dcId: 81, usbId: 34, maxId: 49, minId: 51, chargeMin: 100, chargeMax: 2000 }),
  },
  deltamini: { label: 'DELTA Mini', products: ['DELTA Mini'], prefixes: [], priv: oldPriv({ dcId: 81, maxId: 49, chargeMin: 200, chargeMax: 900 }) },
  riverpro: { label: 'River Pro', products: ['RIVER Pro'], prefixes: [], priv: oldPriv({ read: PDREAD, dcId: 34, dcKey: 'pd.carSwitch', maxId: 49, maxKey: 'bmsMaster.maxChargeSoc', maxMin: 30 }) },
  rivermax: { label: 'River Max', products: ['RIVER Max'], prefixes: [], priv: oldPriv({ read: PDREAD, dcId: 34, dcKey: 'pd.carSwitch', maxId: 49, maxKey: 'bmsMaster.maxChargeSoc', maxMin: 30 }) },
  rivermini: { label: 'River Mini', products: ['RIVER Mini'], prefixes: [], priv: oldPriv({ read: PDREAD, maxId: 0, maxKey: 'inv.maxChargeSoc', maxMin: 30 }) },
  deltapro3: {
    label: 'DELTA Pro 3', products: ['DELTA Pro 3'], prefixes: ['MR51'], privUnsupported: true,
    pub: {
      read: CMS,
      switches: {
        ac: cfgSwitch('AC (alta)', 'flowInfoAcHvOut', 'cfgHvAcOutOpen', dp3flow, ['powGetAcHvOut']),
        ac2: cfgSwitch('AC (baixa)', 'flowInfoAcLvOut', 'cfgLvAcOutOpen', dp3flow, ['powGetAcLvOut']),
        dc12: cfgSwitch('12 V', 'flowInfo12v', 'cfgDc12vOutOpen', dp3flow, ['powGet12v']),
        xboost: xboostNew,
      },
      numbers: { ...cfgNumbers, chargew: value('plugInInfoAcInChgPowMax', 200, 3000, (v) => cfg({ cfgPlugInInfoAcInChgPowMax: v })) },
    },
  },
  delta3maxplus: { label: 'DELTA 3 Max Plus', products: ['DELTA 3 Max Plus'], prefixes: ['D3M1'], privUnsupported: true, pub: d3max(true) },
  delta3max: { label: 'DELTA 3 Max', products: ['DELTA 3 Max'], prefixes: ['D3N1'], privUnsupported: true, pub: d3max(false) },
  deltaproultra: {
    label: 'DELTA Pro Ultra', products: ['DELTA Pro Ultra'], prefixes: ['Y711'], privUnsupported: true,
    pub: {
      read: { soc: [`${DPU}.soc`], in: [`${DPU}.wattsInSum`], out: [`${DPU}.wattsOutSum`], chg: [`${DPU}.remainTime`], dsg: [`${DPU}.remainTime`] },
      // sem a saída DC: a documentação não diz de que lado contar o bit de estado dela
      switches: {
        ac: sw('AC', `${DPU}.showFlag`, (on, d) => dpuAc({ enable: Number(on) }, d), { decode: (v) => Boolean((v >> 2) & 1), watts: [`${DPU}.wattsOutSum`] }),
        xboost: sw('X-Boost', `${DPUSET}.acXboost`, (on, d) => dpuAc({ xboost: Number(on) }, d), { watts: [`${DPU}.wattsOutSum`] }),
      },
      numbers: {
        maxsoc: value(`${DPUSET}.chgMaxSoc`, 50, 100, (v) => code('YJ751_PD_CHG_SOC_MAX_SET', { maxChgSoc: v })),
        minsoc: value(`${DPUSET}.dsgMinSoc`, 0, 30, (v) => code('YJ751_PD_DSG_SOC_MIN_SET', { minDsgSoc: v })),
        chargew: value(`${DPUSET}.chgC20SetWatts`, 600, 1800, (v, d) => { const p = num(d, `${DPUSET}.chg5p8SetWatts`); return p === null ? null : code('YJ751_PD_AC_CHG_SET', { chgC20Watts: v, chg5p8Watts: p }); }),
      },
    },
  },
  powerstream: {
    label: 'PowerStream', products: ['PowerStream'], prefixes: ['HW51'], privUnsupported: true,
    pub: {
      read: { soc: ['20_1.batSoc'], in: ['20_1.pv1InputWatts'], inExtra: ['20_1.pv2InputWatts'], out: ['20_1.invOutputWatts'], scale: 0.1, chg: ['20_1.chgRemainTime'], dsg: ['20_1.dsgRemainTime'] },
      switches: {},
      numbers: {
        maxsoc: value('20_1.upperLimit', 70, 100, (v) => code('WN511_SET_BAT_UPPER_PACK', { upperLimit: v })),
        minsoc: value('20_1.lowerLimit', 1, 30, (v) => code('WN511_SET_BAT_LOWER_PACK', { lowerLimit: v })),
      },
    },
  },
  smartplug: {
    label: 'Smart Plug', products: ['Smart Plug'], prefixes: ['HW52'], privUnsupported: true,
    pub: {
      read: { soc: [], in: [], out: ['2_1.watts'], scale: 0.1, chg: [], dsg: [] },
      switches: { power: sw('Tomada', '2_1.switchSta', (on) => code('WN511_SOCKET_SET_PLUG_SWITCH_MESSAGE', { plugSwitch: Number(on) }), { watts: ['2_1.watts'], scale: 0.1 }) },
      numbers: {},
    },
  },
  stream: {
    label: 'STREAM', products: ['Stream AC', 'Stream PRO', 'Stream Ultra', 'Stream Ultra X', 'Stream Max', 'Stream AC Pro'], prefixes: ['BK11', 'BK31', 'BK41'], privUnsupported: true,
    pub: {
      read: { soc: ['cmsBattSoc'], in: ['powGetPvSum'], out: ['powGetSysLoad'], chg: [], dsg: [] },
      switches: {
        ac: sw('AC 1', 'relay2Onoff', (on) => cfg({ cfgRelay2Onoff: on })),
        ac2: sw('AC 2', 'relay3Onoff', (on) => cfg({ cfgRelay3Onoff: on })),
      },
      numbers: {},
    },
  },
  stream5000: {
    label: 'STREAM 5000', products: ['STREAM 5000', 'STREAM AC 5000'], prefixes: ['ES21'], privUnsupported: true,
    pub: {
      read: { soc: ['sysEnergyStreamReport-bpSoc', 'bpSoc'], in: ['sysEnergyStreamReport-pvPwr'], out: ['sysEnergyStreamReport-loadPwr'], chg: [], dsg: [] },
      switches: { ac: sw('Tomada AC', 'devSwitch-acSocketOnoff', (on) => ({ cmdId: 38, cmdFunc: 254, dest: 2, dirDest: 1, dirSrc: 1, needAck: true, params: { devSwitch: { acSocketOnoff: on } } })) },
      numbers: {},
    },
  },
  wave: {
    label: 'WAVE (ar-condicionado)', products: ['WAVE 2'], prefixes: ['KT21'],
    pub: {
      read: { soc: ['bms.bmsSoc', 'pd.batSoc'], in: [], out: ['pd.sysPowerWatts'], chg: [], dsg: [] },
      switches: { power: sw('Ligar', 'pd.powerMode', (on) => ({ id: rid(), version: '1.0', moduleType: 1, operateType: 'powerMode', params: { powerMode: on ? 1 : 2 } }), { decode: flow({ 1: true, 2: false, 3: false }), watts: ['pd.sysPowerWatts'] }) },
      numbers: {},
    },
    priv: {
      read: { soc: ['bms.soc', 'pd.batSoc'], in: [], out: ['pd.sysPowerWatts'], chg: [], dsg: [] },
      switches: { power: sw('Ligar', 'pd.powerMode', (on) => ({ moduleType: 1, operateType: 'powerMode', params: { powerMode: on ? 1 : 2 } }), { decode: flow({ 1: true, 2: false, 3: false }), watts: ['pd.sysPowerWatts'] }) },
      numbers: {},
    },
  },
  glacier: {
    label: 'GLACIER (geladeira)', products: ['GLACIER'], prefixes: ['BX11'],
    pub: {
      read: { soc: ['bms_bmsStatus.soc', 'bms_emsStatus.lcdSoc'], in: ['bms_bmsStatus.inWatts'], out: ['bms_bmsStatus.outWatts'], chg: ['bms_emsStatus.chgRemain'], dsg: ['bms_emsStatus.dsgRemain'] },
      switches: { power: sw('ECO', 'pd.coolMode', (on) => ({ id: rid(), version: '1.0', moduleType: 1, operateType: 'ecoMode', params: { mode: Number(on) } }), { confirm: false }) },
      numbers: {},
    },
    priv: {
      read: { soc: ['bms_bmsStatus.soc', 'bms_emsStatus.lcdSoc'], in: ['bms_bmsStatus.inWatts'], out: ['bms_bmsStatus.outWatts'], chg: ['bms_emsStatus.chgRemain'], dsg: ['bms_emsStatus.dsgRemain'] },
      switches: { power: sw('ECO', 'pd.coolMode', (on) => ({ moduleType: 1, operateType: 'ecoMode', params: { mode: Number(on) } }), { confirm: false }) },
      numbers: {},
    },
  },
  shp2: {
    label: 'Smart Home Panel 2', products: ['Smart Home Panel 2'], prefixes: ['HD31'], privUnsupported: true,
    pub: {
      read: { soc: ['backupIncreInfo.backupBatPer'], in: [], out: [], chg: [], dsg: [] },
      switches: {},   // os circuitos da casa não são acionados por este plugin
      numbers: {
        maxsoc: value('foceChargeHight', 80, 100, (v) => code('PD303_APP_SET', { foceChargeHight: v })),
        chargew: value('chargeWattPower', 500, 7200, (v) => code('PD303_APP_SET', { chargeWattPower: v })),
      },
    },
  },
  shp1: { label: 'Smart Home Panel', products: ['Smart Home Panel'], prefixes: ['SP10'], privUnsupported: true, pub: { read: { soc: ['heartbeat.backupBatPer', 'backupBatPer'], in: [], out: [], chg: [], dsg: [] }, switches: {}, numbers: {} } },
  powerocean: { label: 'PowerOcean', products: ['Power Ocean'], prefixes: ['HJ31'], privUnsupported: true, pub: { read: { soc: ['bpSoc'], in: ['mpptPwr'], out: ['sysLoadPwr'], chg: [], dsg: [] }, switches: {}, numbers: {} } },
  powerkits: { label: 'Power Kits', products: ['Power Kits'], prefixes: ['M106', 'M109'], privUnsupported: true, pub: { read: { soc: ['bms.soc', 'totalSoc', 'soc'], in: ['totalInWatts', 'inWatts'], out: ['totalOutWatts', 'outWatts'], chg: [], dsg: ['totalRemainTime', 'remainTime'] }, switches: {}, numbers: {} } },
};

// modelo desconhecido: só leitura do que vier
const ANY = [BMS, EMS, PDREAD, CMS];
export const UNKNOWN_READ = Object.fromEntries(['soc', 'in', 'out', 'chg', 'dsg'].map((k) => [k, [...new Set(ANY.flatMap((r) => r[k]))]]));

const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Modelo pela escolha manual, pelo nome do produto informado na lista ou pelo prefixo do número de série. '' = desconhecido. */
export function detect({ model, productName, sn } = {}) {
  if (model && model !== 'auto' && Object.hasOwn(FAMILIES, model)) return model;
  const name = norm(productName), entries = Object.entries(FAMILIES);
  const byName = name && entries.find(([, f]) => f.products.some((p) => norm(p) === name));
  if (byName) return byName[0];
  const serial = norm(sn);
  return entries.find(([, f]) => f.prefixes.some((p) => serial.startsWith(p)))?.[0] ?? '';
}
/** O que a família oferece naquela API ('public' | 'private'); sempre devolve leitura, mesmo desconhecida. */
export function profile(family, mode) {
  const f = FAMILIES[family], p = f?.[mode === 'private' ? 'priv' : 'pub'];
  return { family: f ? family : '', label: f?.label ?? '', known: !!f, supported: !!p, ...(p ?? { read: UNKNOWN_READ, switches: {}, numbers: {} }) };
}
/** Bateria, watts e tempo a partir das chaves da família. Tempo em minutos. */
export function readings(prof, d) {
  const r = prof.read, scale = r.scale ?? 1;
  const inW = sum(d, [r.in, r.inExtra].filter(Boolean).map((k) => [k].flat().find((x) => num(d, x) !== null)).filter(Boolean), scale);
  const first = (keys) => { const v = num(d, keys); return v === null ? null : v * scale; };
  return { soc: num(d, r.soc), in: inW, out: first(r.out), chg: num(d, r.chg), dsg: num(d, r.dsg) };
}
