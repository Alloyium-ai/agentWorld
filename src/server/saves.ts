import { createPrivateKey, createPublicKey } from 'node:crypto';
import { accessSync, constants, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { islandDigest, rulesDigest } from '../core/replay.ts';
import { FrameVerifier, type Frame, type Observation } from '../net/protocol.ts';
import { describe } from './cluster.ts';
import { createValidator } from './configure.ts';
import { checkpointDigest, Referee, type Checkpoint } from './referee.ts';

const file = (dir: string) => resolve(dir, 'checkpoint.sqlite');

export async function initialize(dir: string, world = 'pinefall') {
  mkdirSync(dirname(resolve(dir)), { recursive: true, mode: 0o700 });
  mkdirSync(dir, { mode: 0o700 }); // Never initialize over an existing save.
  const validators = Array.from({ length: 4 }, (_, i) => createValidator(resolve(dir, i + '.pem')));
  const text = JSON.stringify({ ...describe(validators, world), version: '1.2' });
  const { manifest } = await FrameVerifier.open(text);
  writeFileSync(resolve(dir, 'world.json'), text, { mode: 0o600, flag: 'wx' });
  const db = new DatabaseSync(file(dir));
  try {
    db.exec(`CREATE TABLE head (
      id INTEGER PRIMARY KEY CHECK (id = 1), manifest TEXT NOT NULL,
      tick INTEGER NOT NULL, proof TEXT, snapshot TEXT
    ) STRICT`);
    db.prepare('INSERT INTO head VALUES (1, ?, 0, NULL, NULL)').run(manifest);
  } finally {
    db.close();
  }
  return manifest;
}

function validate(obs: Observation, raw: string, manifest: string): Checkpoint {
  if (typeof raw !== 'string' || obs.saveDigest !== checkpointDigest(raw)) throw Error('Checkpoint digest mismatch');
  const snapshot: Checkpoint = JSON.parse(raw);
  if (snapshot.format !== 1 || snapshot.manifest !== manifest || obs.manifest !== manifest ||
      JSON.stringify(snapshot.state) !== JSON.stringify(obs.state)) throw Error('Checkpoint state mismatch');
  return snapshot;
}

// One authoritative local writer. Every confirmation replaces the whole head in
// one synchronous SQLite transaction. There is no partially replayed log tail.
export class SavedWorld {
  readonly text: string;
  readonly manifest: string;
  readonly initial?: Checkpoint;
  #db: DatabaseSync;
  #tick: number;
  #update;

  private constructor(db: DatabaseSync, text: string, manifest: string, initial?: Checkpoint) {
    this.#db = db;
    this.text = text;
    this.manifest = manifest;
    this.initial = initial;
    this.#tick = initial?.state.tick ?? 0;
    this.#update = db.prepare(
      'UPDATE head SET tick=?, proof=?, snapshot=? WHERE id=1 AND manifest=? AND tick=?'
    );
  }

  static async open(dir: string) {
    const text = readFileSync(resolve(dir, 'world.json'), 'utf8');
    const verifier = await FrameVerifier.open(text);
    const { descriptor, manifest } = verifier;
    if (descriptor.version !== '1.2' || descriptor.rulesDigest !== (descriptor.world === 'tidelands' ? islandDigest : rulesDigest)) throw Error('Incompatible saved world');
    descriptor.validators.forEach((id, i) => {
      const key = createPrivateKey(readFileSync(resolve(dir, i + '.pem')));
      const pub = createPublicKey(key).export({ format: 'der', type: 'spki' });
      if (key.asymmetricKeyType !== 'ed25519' || pub.subarray(-32).toString('base64') !== id) {
        throw Error('Validator key mismatch');
      }
    });
    if (!statSync(file(dir)).isFile()) throw Error('Missing checkpoint database');
    try {
      accessSync(dir, constants.W_OK);
      accessSync(file(dir), constants.W_OK);
    } catch {
      throw Error('Save directory and checkpoint database must be writable');
    }
    const db = new DatabaseSync(file(dir));
    try {
      db.exec('PRAGMA locking_mode=EXCLUSIVE; PRAGMA synchronous=FULL; PRAGMA journal_mode=TRUNCATE; BEGIN EXCLUSIVE');
      if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw Error('Corrupt save database');
      const row = db.prepare('SELECT * FROM head WHERE id=1').get();
      if (row?.manifest !== manifest) throw Error('Missing or foreign save');
      let initial: Checkpoint | undefined;
      if (row.tick !== 0 || row.proof !== null || row.snapshot !== null) {
        if (typeof row.proof !== 'string' || typeof row.snapshot !== 'string') throw Error('Incomplete checkpoint');
        const obs = await verifier.verify(JSON.parse(row.proof));
        if (!obs || obs.state.tick !== row.tick || obs.state.tick <= 0) throw Error('Checkpoint tick mismatch');
        initial = validate(obs, row.snapshot, manifest);
        new Referee(manifest, true, initial, descriptor.world === 'tidelands'); // Check ownership before spawning the cluster.
      }
      // SQLite may silently fall back to a read-only connection. Exercise the
      // write path under the same exclusive lock before starting any children.
      db.exec('UPDATE head SET tick=tick WHERE id=1; COMMIT');
      return new SavedWorld(db, text, manifest, initial);
    } catch (error) {
      db.close();
      throw error;
    }
  }

  // Call only after the gateway has verified three distinct validator signatures.
  commit(frame: Frame, raw?: string) {
    const obs: Observation = JSON.parse(frame.data);
    if (!raw || !Number.isSafeInteger(obs.state.tick) || obs.state.tick <= this.#tick) {
      throw Error('Missing or stale checkpoint');
    }
    validate(obs, raw, this.manifest);
    const update = this.#update.run(obs.state.tick, JSON.stringify(frame), raw, this.manifest, this.#tick);
    if (update.changes !== 1) throw Error('Lost save ownership');
    this.#tick = obs.state.tick;
  }

  close() { this.#db.close(); }
}
