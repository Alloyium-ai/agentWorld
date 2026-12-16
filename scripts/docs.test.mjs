import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix as path } from 'node:path';
import test from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import { checkMessage } from './contracts.mjs';

const files = new Set(execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0'));

test('relative links in Markdown point to tracked files', () => {
  for (const file of files) {
    if (!file.endsWith('.md')) continue;
    const text = readFileSync(file, 'utf8');
    for (const [, link] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const [relative] = link.split('#');
      if (!relative || /^[a-z]+:/i.test(relative)) continue;
      const target = path.join(path.dirname(file), decodeURIComponent(relative));
      assert(files.has(target), file + ' links to missing file ' + target);
    }
  }
});

test('introductory JSON messages conform to the wire schema', () => {
  const schema = JSON.parse(readFileSync('protocol/v1/input.schema.json', 'utf8'));
  const check = new Ajv({ strict: true }).compile(schema);
  for (const file of ['protocol/v0/README.md', 'protocol/v1/README.md']) {
    const docs = readFileSync(file, 'utf8');
    const examples = [...docs.matchAll(/^```json\n([\s\S]+?)\n```/gm)];
    assert(examples.length > 0, file + ' needs a wire example');
    for (const [, example] of examples) {
      if (file.startsWith('protocol/v0/')) checkMessage(JSON.parse(example));
      else assert(check(JSON.parse(example)), JSON.stringify(check.errors));
    }
  }
});

test('every documented action example is a valid signed body payload', () => {
  const schema = JSON.parse(readFileSync('protocol/v1/input.schema.json', 'utf8'));
  const check = new Ajv({ strict: true }).compile(schema);
  const docs = readFileSync('protocol/v1/README.md', 'utf8');
  const body = JSON.parse(docs.match(/^```json\n([\s\S]+?)\n```/m)[1]);
  const types = new Set();
  for (const [, example] of docs.matchAll(/\| `(\{"type":.*?\})` \|/g)) {
    body.input.action = JSON.parse(example);
    types.add(body.input.action.type);
    assert(check(body), JSON.stringify(check.errors));
  }
  assert.deepEqual(types, new Set(schema.$defs.action.oneOf.map(branch => branch.properties.type.const)));
});
