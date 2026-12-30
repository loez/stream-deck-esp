// Microfone padrão pelo CoreAudio, para o que o AppleScript não alcança: mudo do próprio aparelho, faixa do volume em dB
// e volume por canal (headsets USB sem controle geral). Uso: osascript -l JavaScript mic.js [volume 0-100 | info | mute 0|1]
//   sem argumento ou com número: imprime o maior volume dos canais (0-100), depois de ajustar; "missing value" se não houver.
//   info: {"dev": nome|null, "mute": 0|1|null, "minDb": n|null} - aparelho, mudo do aparelho (null = não tem) e quanto o volume zero ainda deixa passar.
//   mute: liga/desliga o mudo do aparelho e imprime o mesmo que info.
ObjC.import('CoreAudio');
ObjC.import('Foundation');
ObjC.bindFunction('AudioObjectGetPropertyData', ['int', ['unsigned int', 'void *', 'unsigned int', 'void *', 'void *', 'void *']]);
ObjC.bindFunction('AudioObjectSetPropertyData', ['int', ['unsigned int', 'void *', 'unsigned int', 'void *', 'unsigned int', 'void *']]);
ObjC.bindFunction('AudioObjectHasProperty', ['bool', ['unsigned int', 'void *']]);
ObjC.bindFunction('AudioObjectIsPropertySettable', ['int', ['unsigned int', 'void *', 'void *']]);

// As estruturas vão como bytes: montados aqui e passados por NSData (o JXA não monta structs em C).
function data(bytes) {
  var bin = bytes.map(function (b) { return String.fromCharCode(b); }).join('');
  return $.NSMutableData.dataWithData($(bin).dataUsingEncoding($.NSISOLatin1StringEncoding));   // $() mantém os zeros; uma "C string" cortaria no primeiro
}
function read(d) {
  var s = $.NSString.alloc.initWithDataEncoding(d, $.NSISOLatin1StringEncoding).js, out = [];
  for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 255);
  return out;
}
function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
function fourcc(s) { return ((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3)) >>> 0; }
function address(selector, scope, element) { return data(u32(fourcc(selector)).concat(u32(fourcc(scope)), u32(element))); }
function get(obj, addr, bytes) {
  var zeros = [], n = bytes || 4;
  while (zeros.length < n) zeros.push(0);
  var size = data(u32(n)), value = data(zeros);
  return $.AudioObjectGetPropertyData(obj, addr.mutableBytes, 0, null, size.mutableBytes, value.mutableBytes) === 0 ? read(value) : null;
}
function toFloat(b) { return new DataView(new Uint8Array(b).buffer).getFloat32(0, true); }
function fromFloat(f) { var v = new DataView(new ArrayBuffer(4)); v.setFloat32(0, f, true); return [v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3)]; }

function channelsWith(id, selector) {   // endereços do seletor que o aparelho tem (0 = geral; 1..8 = canais)
  var out = [];
  for (var ch = 0; ch <= 8; ch++) { var a = address(selector, 'inpt', ch); if ($.AudioObjectHasProperty(id, a.mutableBytes)) out.push(a); }
  return out;
}
function settable(id, addr) {
  var yes = data([0]);
  return $.AudioObjectIsPropertySettable(id, addr.mutableBytes, yes.mutableBytes) === 0 && read(yes)[0] === 1;
}
function info(id, set) {
  var mutes = channelsWith(id, 'mute').filter(function (a) { return settable(id, a); });
  if (set !== undefined) mutes.forEach(function (a) { var v = data(u32(set)); $.AudioObjectSetPropertyData(id, a.mutableBytes, 0, null, 4, v.mutableBytes); });
  var states = mutes.map(function (a) { var v = get(id, a); return v && v[0] ? 1 : 0; });
  var mins = channelsWith(id, 'vdb#').map(function (a) {
    var v = get(id, a, 16);   // dois doubles: mínimo e máximo
    return v ? new DataView(new Uint8Array(v).buffer).getFloat64(0, true) : null;
  }).filter(function (n) { return n !== null; });
  var name = get(id, address('name', 'glob', 0), 256);   // nome do aparelho (bytes até o zero): o volume guardado é de cada um
  return JSON.stringify({
    dev: name && name[0] ? String.fromCharCode.apply(null, name.slice(0, name.indexOf(0) < 0 ? name.length : name.indexOf(0))) : null,
    mute: states.length ? Math.min.apply(null, states) : null,
    minDb: mins.length ? Math.max.apply(null, mins) : null,
  });
}

function run(argv) {
  var dev = get(1, address('dIn ', 'glob', 0));   // dispositivo de entrada padrão
  if (!dev) return 'missing value';
  var id = (dev[0] | (dev[1] << 8) | (dev[2] << 16) | (dev[3] << 24)) >>> 0, found = [];
  if (argv[0] === 'info') return info(id);
  if (argv[0] === 'mute') return info(id, argv[1] === '1' ? 1 : 0);
  channelsWith(id, 'volm').forEach(function (addr) {
    if (argv.length) {
      var value = data(fromFloat(Math.max(0, Math.min(100, Number(argv[0]))) / 100));
      $.AudioObjectSetPropertyData(id, addr.mutableBytes, 0, null, 4, value.mutableBytes);
    }
    var cur = get(id, addr);
    if (cur) found.push(toFloat(cur) * 100);
  });
  return found.length ? String(Math.round(Math.max.apply(null, found))) : 'missing value';
}
