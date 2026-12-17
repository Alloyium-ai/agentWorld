import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { initialize } from './saves.ts';

const folder = resolve(process.env.WORLD_SAVE ?? '.saves/tidelands');
if (!existsSync(folder)) {
  console.log('Saved Tidelands manifest SHA-256', await initialize(folder, 'tidelands'));
}
if (JSON.parse(readFileSync(resolve(folder, 'world.json'), 'utf8')).world !== 'tidelands') {
  throw Error('Use a separate directory for Tidelands');
}
process.env.WORLD_SAVE = folder;
process.env.BOTS ??= '4';
await import('./start.ts');
