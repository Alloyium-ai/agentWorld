import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { FrameVerifier } from '../net/protocol.ts';
import { bus, describe, provision, serverList } from './cluster.ts';

export function createValidator(path: string) {
  const pair = generateKeyPairSync('ed25519');
  writeFileSync(path, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  return pair.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
}

if (import.meta.main) {
  const [command, file, ...keys] = process.argv.slice(2);
  if (command === 'keygen' && file && !keys.length) {
    console.log(createValidator(file));
  } else if (command === 'init' && file && keys.length === 4) {
    const text = JSON.stringify(describe(keys));
    await FrameVerifier.open(text);
    writeFileSync(file, text, { flag: 'wx' });
    console.log('World file created. Provision the stream before starting replicas.');
  } else if (command === 'provision' && file) {
    const verifier = await FrameVerifier.open(readFileSync(file, 'utf8'));
    const nc = await bus(serverList());
    try {
      await provision(nc, verifier.manifest);
      console.log('Manifest SHA-256', verifier.manifest);
    } finally {
      await nc.close();
    }
  } else {
    throw Error('Usage: keygen PRIVATE.pem | init WORLD.json KEY0 KEY1 KEY2 KEY3 | provision WORLD.json');
  }
}
