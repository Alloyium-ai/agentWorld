import { initialize } from './saves.ts';

if (process.argv.length !== 3 || !process.argv[2]) throw Error('Usage: npm run world:init -- NEW_DIRECTORY');
console.log('Saved world manifest SHA-256', await initialize(process.argv[2], process.env.WORLD_MAP));
