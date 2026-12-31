// Servidor de releases FALSO, só neste computador (127.0.0.1), para testar a atualização sem publicar nada. Vai dentro do kit (scripts/update-kit.mjs).
//   node servidor-falso.mjs [--porta 8955] [--hash-errado] [--cortar]
// Compacta a pasta nova/ (do mesmo jeito que o release), calcula o SHA-256 e responde como a API do GitHub.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2), has = (f) => args.includes(f);
const PORT = has('--porta') ? Number(args[args.indexOf('--porta') + 1]) : 8955;
const info = JSON.parse(fs.readFileSync(path.join(HERE, 'kit.json'), 'utf8'));
const file = path.join(HERE, info.name), src = path.join(HERE, 'nova', info.folder);
if (!fs.existsSync(file)) {
  console.log('compactando a versão nova (pode demorar um pouco)...');
  if (info.platform === 'darwin') execFileSync('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', src, file], { stdio: 'inherit' });
  else if (info.platform === 'win32') execFileSync('powershell', ['-NoProfile', '-Command', '$ProgressPreference="SilentlyContinue"; Compress-Archive -LiteralPath $env:SDESP_SRC -DestinationPath $env:SDESP_DST -Force'], { env: { ...process.env, SDESP_SRC: src, SDESP_DST: file }, stdio: 'inherit' });
  else execFileSync('tar', ['-czf', file, '-C', path.join(HERE, 'nova'), info.folder], { stdio: 'inherit' });
}
const data = fs.readFileSync(file);
const sha = has('--hash-errado') ? '0'.repeat(64) : crypto.createHash('sha256').update(data).digest('hex');
const origin = `http://127.0.0.1:${PORT}`, assetPath = `/loez/stream-deck-esp/releases/download/v${info.version}/${info.name}`;
http.createServer((req, res) => {
  console.log(new Date().toLocaleTimeString(), req.method, req.url);
  if (req.url === '/repos/loez/stream-deck-esp/releases/latest') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ tag_name: `v${info.version}`, draft: false, prerelease: false, assets: [{ name: info.name, state: 'uploaded', size: data.length, digest: `sha256:${sha}`, browser_download_url: origin + assetPath }] }));
  }
  if (req.url === assetPath) {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': data.length });
    if (has('--cortar')) { res.write(data.subarray(0, data.length >> 1)); return setTimeout(() => res.destroy(), 200); }
    return res.end(data);
  }
  res.writeHead(404); res.end();
}).listen(PORT, '127.0.0.1', () => console.log(`release falsa v${info.version} em ${origin}${has('--hash-errado') ? ' (hash ERRADO)' : ''}${has('--cortar') ? ' (download CORTADO)' : ''}. Ctrl+C encerra.`));
