// Segredos do modo e-mail criptografados com AES-256-GCM (IV aleatório). A chave aleatória NUNCA fica no mesmo arquivo:
// vai para o cofre do sistema (macOS "security", Linux "secret-tool", Windows DPAPI), sempre pela entrada padrão, nunca em argumento de processo.
// Sem cofre, fica em cofre.pem (0600) na pasta do plugin: proteção fraca. Em qualquer caso, programas do mesmo usuário conseguem ler.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const SERVICE = 'stream-deck-esp.estacao-energia';
const HEX = /^[0-9a-f]{64}$/;

export function run(cmd, args, input = '') {
  return new Promise((resolve) => {
    let out = '';
    let child;
    try { child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'ignore'], timeout: 20000, windowsHide: true }); } catch { return resolve(null); }
    child.on('error', () => resolve(null));
    child.stdout.on('data', (d) => { out += d; });
    child.stdin.on('error', () => {});
    child.on('close', (code) => resolve(code === 0 ? out.trim() : null));
    child.stdin.end(input);
  });
}

const DPAPI = (op) => ['-NoProfile', '-NonInteractive', '-Command',
  `Add-Type -AssemblyName System.Security; $in=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${op}($in,$null,'CurrentUser'))`];

/** Cada cofre: set(conta, chaveHex), get(conta) e del(conta). */
export function stores(dir, exec = run) {
  const keyFile = path.join(dir, 'cofre.pem');
  const file = {
    async set(_a, key) { fs.writeFileSync(keyFile, key, { mode: 0o600 }); fs.chmodSync(keyFile, 0o600); },
    async get() { try { return fs.readFileSync(keyFile, 'utf8').trim(); } catch { return null; } },
    async del() { fs.rmSync(keyFile, { force: true }); },
  };
  return {
    keychain: {
      set: (a, key) => exec('/usr/bin/security', ['-i'], `add-generic-password -U -s ${SERVICE} -a ${a} -w ${key}\n`),
      get: (a) => exec('/usr/bin/security', ['find-generic-password', '-s', SERVICE, '-a', a, '-w']),
      del: (a) => exec('/usr/bin/security', ['delete-generic-password', '-s', SERVICE, '-a', a]),
    },
    'secret-service': {
      set: (a, key) => exec('secret-tool', ['store', '--label=Stream Deck ESP', 'service', SERVICE, 'account', a], key),
      get: (a) => exec('secret-tool', ['lookup', 'service', SERVICE, 'account', a]),
      del: (a) => exec('secret-tool', ['clear', 'service', SERVICE, 'account', a]),
    },
    dpapi: {   // o blob protegido pelo Windows fica em cofre.pem; só o mesmo usuário o abre
      async set(_a, key) {
        const blob = await exec('powershell.exe', DPAPI('Protect'), Buffer.from(key, 'hex').toString('base64'));
        if (blob) await file.set(_a, blob);
      },
      async get() {
        const blob = await file.get(); if (!blob) return null;
        const b64 = await exec('powershell.exe', DPAPI('Unprotect'), blob);
        return b64 ? Buffer.from(b64, 'base64').toString('hex') : null;
      },
      del: () => file.del(),
    },
    file,
  };
}

/** Cofre do sistema deste computador; nos testes, sempre o arquivo (o chaveiro real do usuário nunca é tocado). */
export function systemStore(platform = process.platform, env = process.env) {
  if (env.DECK_ECOFLOW_VAULT === 'file' || env.DECK_ECOFLOW_API || env.DECK_DRYRUN === '1') return 'file';
  return { darwin: 'keychain', linux: 'secret-service', win32: 'dpapi' }[platform] ?? 'file';
}

export class Vault {
  /** ref = { store, account } guardado no config.json (não é segredo). */
  constructor(dir, { exec = run, platform = process.platform, env = process.env, ref = null } = {}) {
    this.stores = stores(dir, exec); this.preferred = systemStore(platform, env); this.ref = ref;
  }
  async newKey() {
    if (this.ref) await this.wipe();
    const key = crypto.randomBytes(32).toString('hex'), account = crypto.randomUUID();
    for (const store of [this.preferred, 'file']) {
      await this.stores[store].set(account, key);
      if (await this.stores[store].get(account) === key) { this.ref = { store, account }; return key; }   // confirma lendo de volta
    }
    throw new Error('vault');
  }
  async key() {
    const key = this.ref && await this.stores[this.ref.store]?.get(this.ref.account);
    return key && HEX.test(key) ? key : null;
  }
  /** Cifra um texto. Sem chave ainda, cria uma. */
  async seal(text) {
    const key = await this.key() ?? await this.newKey();
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
    const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
  }
  /** Decifra; null quando não há chave ou o conteúdo foi alterado. */
  async open(box) {
    const key = await this.key();
    if (!key || !box) return null;
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), Buffer.from(box.iv, 'base64'), { authTagLength: 16 });
      d.setAuthTag(Buffer.from(box.tag, 'base64'));
      return Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8');
    } catch { return null; }
  }
  /** Apaga a chave do cofre. */
  async wipe() {
    if (this.ref) await this.stores[this.ref.store]?.del(this.ref.account);
    await this.stores.file.del();
    this.ref = null;
  }
}
