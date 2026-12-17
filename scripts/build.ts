import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { compileProp } from './prop.ts';

await build({
  entryPoints: ['src/web/main.ts'], bundle: true, format: 'esm', target: 'es2022',
  minify: true, outfile: 'dist/game.js', logLevel: 'info',
  plugins: [{
    name: 'agentworld-props',
    setup(builder) {
      builder.onLoad({ filter: /\.glb$/ }, async ({ path }) => ({
        loader: 'json', contents: JSON.stringify(await compileProp(await readFile(path)))
      }));
    }
  }]
});
