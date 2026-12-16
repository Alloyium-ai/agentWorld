import { readFileSync } from 'node:fs';
import { checkMessage, checkTranscript, descriptor } from './contracts.mjs';

const [path, descriptorPath, ...extra] = process.argv.slice(2);
try {
  if (!path || extra.length) throw new Error('Usage: npm run validate -- FILE.json [WORLD.json]');
  const bytes = readFileSync(path);
  const input = JSON.parse(bytes);
  if (Array.isArray(input)) {
    const expected = descriptorPath ? descriptor(readFileSync(descriptorPath)) : undefined;
    checkTranscript(input, expected);
    console.log('Valid hosted transcript, %d messages%s', input.length,
      expected ? ', matched descriptor' : ', descriptor not checked');
  } else if (descriptorPath) {
    throw new Error('Only transcripts can be matched to a descriptor');
  } else if (input?.format !== undefined) {
    const { profile, manifest } = descriptor(bytes);
    console.log('Valid %s descriptor, SHA-256 %s', profile, manifest);
  } else {
    checkMessage(input);
    console.log('Valid message shape, session context not checked');
  }
} catch (error) {
  // A parse error may contain part of a private join ticket.
  console.error(error instanceof SyntaxError ? 'Invalid JSON' : error.message);
  process.exitCode = 1;
}
