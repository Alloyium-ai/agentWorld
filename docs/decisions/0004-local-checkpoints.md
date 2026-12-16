# 0004 · Save confirmed worlds under a single operator

**Status** · Proposed for [issue 11](https://github.com/Alloyium-ai/agentWorld/issues/11). The branch implements this as an opt-in pilot on top of [0003](0003-lockstep.md).

## Decision to review

A browser that sees a successful delivery should still have that delivery after replacing the server. The same guarantee applies to independent agents. The current in-memory stream can expire its oldest entries and session keys disappear on disconnect.

| Approach | Consequence |
| --- | --- |
| Persist just the ordering stream | Recovery needs a complete history or a checkpoint. The stream alone cannot authenticate the returning player. |
| Periodically checkpoint and journal each subsequent batch | Lower write volume for large worlds. Requires replay of every intervening batch, a safe trimming point and a verified mapping from log position to signed state. |
| Replace the entire verified checkpoint on each confirmation | One recovery record with no intervening batches. Costs one local synchronous transaction and serialization of the private roster at each confirmed tick. |

For this bounded pilot use the third approach. The descriptor pins the rules and signers. The gateway verifies a quorum on the public state and checkpoint digest, then commits them together. A dedicated profile authorizes a fresh session across connections. A restart converts every active player into a suspended player, revokes leases and rejects pre-restart requests. This is an explicit simulation boundary. Preserve the temporary 1.1 protocol alongside 1.2.

## Limits and reversal

A trusted local gateway and volume remain single points of failure. Older valid backups can be replayed by a compromised operator. Profile keys require private local storage. Access controls, key rotation, migrations and recovery across independent operators remain separate work. See [operations and test evidence](../saves.md).

Revisit journaled batches or an independent checkpoint service before increasing the profile cap or when measured flush latency approaches the 100 ms tick budget. To withdraw the experiment, archive the save intact and start a separate temporary world with a fresh pin. Never interpret a saved descriptor as a temporary world.
