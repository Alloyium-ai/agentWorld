// Copy ranges refer to the last verified JSON string. Game messages use ASCII
// field names, numeric values and restricted names/IDs. Non-ASCII messages can
// travel as a literal so clients never disagree about character offsets.
export type Patch = (string | [number, number])[];
const ascii = (s: string) => !/[^\x00-\x7f]/.test(s);
const block = 12;

export function diff(before: string, after: string): Patch {
  if (!ascii(before) || !ascii(after)) return [after];
  const anchors = new Map<string, number>();
  for (let i = 0; i + block <= before.length; i += block) anchors.set(before.slice(i, i + block), i);
  const patch: Patch = [];
  let literal = 0;
  let shift = 0;
  for (let i = 0; i + block <= after.length;) {
    const key = after.slice(i, i + block);
    // Prefer a matching field in the same row over a repeated key elsewhere.
    const at = i + shift;
    const match = at >= 0 && before.startsWith(key, at) ? at : anchors.get(key);
    if (match === undefined) { i++; continue; }
    let back = 0;
    while (i > literal + back && match > back && before[match-back-1] === after[i-back-1]) back++;
    if (i - back > literal) patch.push(after.slice(literal, i - back));
    let n = block;
    while (i+n < after.length && before[match+n] === after[i+n]) n++;
    patch.push([match-back, n+back]);
    shift = match - i;
    i += n;
    literal = i;
  }
  if (literal < after.length) patch.push(after.slice(literal));
  return patch;
}

export function expand(before: string, patch: Patch, limit = 131072): string {
  if (!Array.isArray(patch) || patch.length > limit / 5) throw Error('Invalid delta');
  const canCopy = ascii(before);
  const chunks: string[] = [];
  let size = 0;
  for (const op of patch) {
    if (typeof op === 'string') {
      size += op.length;
      chunks.push(op);
    } else {
      if (!canCopy || !Array.isArray(op) || op.length !== 2) throw Error('Invalid delta');
      const [start, count] = op;
      if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(count) ||
          count < 1 || start + count > before.length) throw Error('Invalid delta range');
      size += count;
      chunks.push(before.slice(start, start + count));
    }
    if (size > limit) throw Error('Oversized delta');
  }
  return chunks.join('');
}
