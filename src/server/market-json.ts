import { Agent, request } from 'node:https';

// Market reads are opt-in by visiting the venue. No player, wallet, origin or
// join credentials are forwarded. The API accepts no caller-selected path.
const agent = new Agent({ proxyEnv: process.env, maxSockets: 6 });
export const readJson = (url: string, body?: string, timeout = 2900) => new Promise<unknown>((resolve, reject) => {
  request(url, { agent, signal: AbortSignal.timeout(timeout), method: body ? 'POST' : 'GET',
    headers: { accept: 'application/json', ...(body && { 'content-type': 'application/json' }) } }, res => {
    res.on('error', reject);
    if (res.statusCode !== 200 || !res.headers['content-type']?.includes('application/json')) {
      res.resume();
      reject(Error('Market data unavailable'));
      return;
    }
    let text = '';
    res.setEncoding('utf8');
    res.on('data', chunk => {
      text += chunk;
      if (text.length > 1048576) res.destroy(Error('Oversized market response'));
    });
    res.once('end', () => {
      try { resolve(JSON.parse(text)); } catch (error) { reject(error); }
    });
  }).on('error', reject).end(body);
});

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Missing market record');
  return value as Record<string, unknown>;
}
