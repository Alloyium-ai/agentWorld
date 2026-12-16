import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix as path } from 'node:path';
import test from 'node:test';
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
  for (const file of ['README.md', 'protocol/v0/README.md']) {
    const docs = readFileSync(file, 'utf8');
    const examples = [...docs.matchAll(/^```json\n([\s\S]+?)\n```/gm)];
    assert(examples.length > 0, file + ' needs a wire example');
    for (const [, example] of examples) checkMessage(JSON.parse(example));
  }
});
