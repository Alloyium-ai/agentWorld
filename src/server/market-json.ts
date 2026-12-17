import { Agent, request } from 'node:https';
import { setTimeout as wait } from 'node:timers/promises';

// Market reads are opt-in by visiting the venue. No player, wallet, origin or
// join credentials are forwarded. The API accepts no caller-selected path.
const agent = new Agent({ proxyEnv: process.env, maxSockets: 6 });
const transient = new Set(['ABORT_ERR','ECONNRESET','ETIMEDOUT','EAI_AGAIN','EPIPE','ECONNREFUSED']);
export class TemporaryReadError extends Error {}

// Only used by the fixed public market reads, including read-only POSTs.
// Reserve time for one retry without extending the caller's overall deadline.
export async function retryRead<T>(budget: number, read: (timeout: number) => Promise<T>) {
  const end = performance.now() + budget;
  try {
    return await read(Math.floor(budget * .65));
  } catch (err) {
    if (!(err instanceof TemporaryReadError) && !transient.has((err as NodeJS.ErrnoException)?.code ?? '')) throw err;
    await wait(150);
    const remaining = Math.floor(end - performance.now());
    if (remaining < 100) throw err;
    return read(remaining);
  }
}

export const readJson = (url: string, body?: string, timeout = 2900) =>
  retryRead(timeout, limit => requestJson(url,body,limit));

export const requestJson = (url: string, body: string | undefined, timeout: number) => new Promise<unknown>((resolve, reject) => {
  request(url, { agent, signal: AbortSignal.timeout(timeout), method: body ? 'POST' : 'GET',
    headers: { accept: 'application/json', ...(body && { 'content-type': 'application/json' }) } }, res => {
    res.on('error', reject);
    const status = res.statusCode ?? 0;
    if (status !== 200 || !res.headers['content-type']?.includes('application/json')) {
      // Leave explicit server cooldowns to a later refresh.
      const temporary = [408,429,500,502,503,504].includes(status) && !res.headers['retry-after'];
      reject(temporary ? new TemporaryReadError() : Error('Market data unavailable'));
      res.resume();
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
