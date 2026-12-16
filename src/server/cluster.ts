import { connect, type NatsConnection } from '@nats-io/transport-node';
import { jetstreamManager, StorageType } from '@nats-io/jetstream';
import { randomBytes } from 'node:crypto';
import { archipelago } from '../core/islands.ts';
import { islandDigest, rulesDigest } from '../core/replay.ts';
import { terrain } from '../core/world.ts';
import type { Descriptor } from '../net/protocol.ts';

export function describe(validators: string[], world = 'pinefall'): Descriptor {
  if (world !== 'tidelands' && world !== 'pinefall') throw Error('Unknown map');
  const islands = world === 'tidelands';
  return {
    version: '1.1', profile: 'lockstep', world, epoch: randomBytes(16).toString('hex'),
    tickHz: 10, rulesDigest: islands ? islandDigest : rulesDigest, terrain: islands ? archipelago : terrain, validators
  };
}

export function serverList() {
  if (!process.env.NATS_SERVERS) throw Error('Set NATS_SERVERS to a comma-separated list of brokers');
  return process.env.NATS_SERVERS.split(',');
}

export function bus(servers: string[]) {
  return connect({
    servers, maxReconnectAttempts: -1, reconnectTimeWait: 200,
    timeout: 1500, user: process.env.NATS_USER, pass: process.env.NATS_PASSWORD
  });
}

export const streamName = (id: string) => 'AW_' + id;
export const subjects = (id: string) => ({
  hints: id + '.committed', inputs: id + '.inputs', votes: id + '.votes', ticks: id + '.ticks'
});

export async function provision(nc: NatsConnection, id: string) {
  const manager = await jetstreamManager(nc, { timeout: 2000 });
  const stream = await manager.streams.add({
    name: streamName(id), subjects: [subjects(id).ticks], num_replicas: 3,
    storage: StorageType.Memory, max_bytes: 32 * 1024 * 1024, max_msg_size: 131072,
    max_msgs: 36000
  });
  return stream.cluster?.leader;
}
