import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Identity, unbase64 } from '../net/protocol.ts';

// The Python scout and Node bot share the same per-world PKCS#8 format.
export async function fileProfile(file: string | undefined, manifest: string) {
  if (!file) throw Error('Supply an AGENT_PROFILE file for this saved world');
  if (!existsSync(file)) {
    const { privateKey } = generateKeyPairSync('ed25519');
    const key = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
    writeFileSync(file, JSON.stringify({ manifest, key }), { mode: 0o600, flag: 'wx' });
  }
  const record = JSON.parse(readFileSync(file, 'utf8'));
  if (record.manifest !== manifest) throw Error('Profile belongs to another world');
  const bytes = unbase64(record.key);
  const key = createPrivateKey({ key: Buffer.from(bytes), format: 'der', type: 'pkcs8' });
  const raw = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32);
  return Identity.fromPair({
    privateKey: await crypto.subtle.importKey('pkcs8', bytes, 'Ed25519', false, ['sign']),
    publicKey: await crypto.subtle.importKey('raw', raw, 'Ed25519', true, ['verify'])
  });
}
