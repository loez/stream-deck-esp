// Volume de entrada por canal (CoreAudio), para microfones sem controle geral: neles o AppleScript responde "missing value"
// (ex.: headsets USB que só têm volume no canal 1). Uso: osascript -l JavaScript mic.js [volume 0-100]
// Imprime o maior volume dos canais (0-100), depois de ajustar se pedido; "missing value" se nenhum canal for ajustável.
ObjC.import('CoreAudio');
ObjC.import('Foundation');
ObjC.bindFunction('AudioObjectGetPropertyData', ['int', ['unsigned int', 'void *', 'unsigned int', 'void *', 'void *', 'void *']]);
ObjC.bindFunction('AudioObjectSetPropertyData', ['int', ['unsigned int', 'void *', 'unsigned int', 'void *', 'unsigned int', 'void *']]);
ObjC.bindFunction('AudioObjectHasProperty', ['bool', ['unsigned int', 'void *']]);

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
function get(obj, addr) {
  var size = data(u32(4)), value = data(u32(0));
  return $.AudioObjectGetPropertyData(obj, addr.mutableBytes, 0, null, size.mutableBytes, value.mutableBytes) === 0 ? read(value) : null;
}
function toFloat(b) { return new DataView(new Uint8Array(b).buffer).getFloat32(0, true); }
function fromFloat(f) { var v = new DataView(new ArrayBuffer(4)); v.setFloat32(0, f, true); return [v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3)]; }

function run(argv) {
  var dev = get(1, address('dIn ', 'glob', 0));   // dispositivo de entrada padrão
  if (!dev) return 'missing value';
  var id = (dev[0] | (dev[1] << 8) | (dev[2] << 16) | (dev[3] << 24)) >>> 0, found = [];
  for (var ch = 0; ch <= 8; ch++) {
    var addr = address('volm', 'inpt', ch);
    if (!$.AudioObjectHasProperty(id, addr.mutableBytes)) continue;
    if (argv.length) {
      var value = data(fromFloat(Math.max(0, Math.min(100, Number(argv[0]))) / 100));
      $.AudioObjectSetPropertyData(id, addr.mutableBytes, 0, null, 4, value.mutableBytes);
    }
    var cur = get(id, addr);
    if (cur) found.push(toFloat(cur) * 100);
  }
  return found.length ? String(Math.round(Math.max.apply(null, found))) : 'missing value';
}
