// Plugin "Projetor JMGO (Android TV)": liga/desliga, volume e mudo pela rede local. Também funciona com outros aparelhos Android TV / Google TV,
// mas só o projetor JMGO foi usado pelo autor (e apenas com a versão anterior do plugin). Projeto não oficial: sem relação com a JMGO ou o Google.
// SDK do projeto (deck-plugin.mjs, protocolo v2). Sem dependências.
import { Plugin } from './deck-plugin.mjs';
import { Manager } from './manager.mjs';
import { icon, COLORS } from './icons.mjs';

const plugin = new Plugin();
const EN = plugin.language.startsWith('en');
const T = (pt, en) => (EN ? en : pt);
const short = (b) => b.action.split('.').pop();
// Só para os testes: portas do aparelho falso ("controle,pareamento"). O endereço continua sendo o da configuração.
const ports = /^(\d+),(\d+)$/.exec(process.env.DECK_JMGO_PORTS || '');
const viewers = new Set();   // botões com a tela de configuração aberta
let manager;

const ready = plugin.ready.then(() => plugin.getGlobal()).then((config) => {
  manager = new Manager(config || {}, {
    onChange: () => { plugin.list().forEach(draw); viewers.forEach((b) => b.sendToUI({ type: 'state', state: manager.snapshot() })); },
    save: () => plugin.setGlobal(manager.config),   // endereço, MAC e certificado: arquivo do app que só o dono lê, fora do backup
    log: (t) => plugin.log(t),
    deps: ports ? { remotePort: Number(ports[1]), pairingPort: Number(ports[2]), mdnsSearch: async () => [], scanPort: async () => [], lookupMac: async () => '' } : undefined,
  });
});

function face(b) {
  const a = short(b), s = manager.snapshot();
  if (!s.host || !s.paired) return ['projector', COLORS.warn, T('PAREAR', 'PAIR'), T('Parear\nprojetor', 'Pair\nprojector')];
  const color = s.connected ? COLORS.fg : COLORS.off;
  if (a === 'jmgopower') return s.connected && s.power ? ['power', COLORS.on, 'ON', T('LIGADO', 'ON')] : ['power', COLORS.off, 'OFF', s.connected ? T('DESLIGADO', 'OFF') : 'OFFLINE'];
  if (a === 'jmgovolup') return ['volup', color, 'VOL +', 'VOL +'];
  if (a === 'jmgovoldown') return ['voldown', color, 'VOL -', 'VOL -'];
  if (!s.connected) return ['volume', COLORS.off, '--', 'OFFLINE'];
  return s.muted ? ['mute', COLORS.warn, T('MUDO', 'MUTE'), T('MUDO', 'MUTE')] : ['volume', COLORS.fg, s.volume === null ? '--' : String(s.volume), String(s.volume ?? '--')];
}
function draw(b) {
  const [glyph, color, value, text] = face(b);
  const title = b.settings.jmgoTitle ? `${b.settings.jmgoTitle}\n` : '';
  b.set({ image: icon(glyph, color, value), text: `${title}${text}` });
}

const offline = () => T('Projetor fora da rede; tentando reconectar', 'Projector unreachable; reconnecting');
async function press(b) {
  await ready;
  const a = short(b), s = manager.snapshot();
  if (!s.host || !s.paired) return b.toast(T('Configure e pareie na tela do botão', 'Set up and pair in the button settings'));
  if (a === 'jmgopower') {
    const r = await manager.togglePower();
    return b.toast({ on: T('Ligando...', 'Turning on...'), off: T('Desligando...', 'Turning off...'), wol: T('Ligando pela rede (Wake-on-LAN)...', 'Waking over the network (Wake-on-LAN)...'), nomac: T('Fora da rede e sem MAC: ligue pelo controle', 'Unreachable and no MAC: use the remote'), offline: offline() }[r]);
  }
  const ok = a === 'jmgovolup' ? manager.volumeUp() : a === 'jmgovoldown' ? manager.volumeDown() : manager.mute();
  if (!ok) b.toast(offline());
}

async function message(b, m) {
  await ready;
  viewers.add(b);
  const reply = (extra = {}) => b.sendToUI({ type: 'state', state: manager.snapshot(), ...extra });
  switch (m?.type) {
    case 'hello': return reply();
    case 'target': manager.setTarget({ host: m.host, mac: m.mac }); return reply();
    case 'search': return b.sendToUI({ type: 'found', devices: await manager.search() });
    case 'pair': return manager.pair();
    case 'code': manager.code(m.code); return reply();
    case 'cancel': return manager.cancelPairing();
    case 'forget': return manager.forget();
    case 'test': return press(b);
  }
}

const handlers = {
  onAdd: async (b) => { await ready; manager.start(); draw(b); },
  onRemove: async (b) => { await ready; viewers.delete(b); if (!plugin.list().length) manager.stop(); },
  onSettings: async (b) => { await ready; draw(b); },
  onActive: async (b, active) => { await ready; if (active) draw(b); },
  onPress: press,
  onRotate: async (b, ticks) => { await ready; for (let i = 0; i < Math.min(5, Math.abs(ticks)); i++) if (!(ticks > 0 ? manager.volumeUp() : manager.volumeDown())) break; },
  onMessage: message,
};
for (const name of ['jmgopower', 'jmgovolup', 'jmgovoldown', 'jmgomute']) plugin.action(name, handlers);
