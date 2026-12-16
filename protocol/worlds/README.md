# Finding a world

**Historical draft.** For Pinefall, use the [1.0 protocol](../v1/README.md).

A **descriptor** is a small JSON file a person or agent can obtain directly or through any directory. The [schema](world.schema.json) describes draft format 0.1. There is no directory dependency or live endpoint in these examples.

| Example | Interpreting the file |
| --- | --- |
| [Hosted](examples/hosted.json) | One trusted operator on loopback for development. The [session examples](../v0/README.md) use this file |
| [Quorum](examples/quorum.json) | Four distinct example Ed25519 public keys (32 bytes each, lowercase hex) and two illustrative gateways. The private keys were discarded. No client can play this profile yet |

From the repository root, after installing the [check tools](../../README.md), run

```sh
npm run validate -- protocol/worlds/examples/quorum.json
```

The tool checks the shape and prints the SHA-256 digest of the **exact file bytes**. Even whitespace changes the digest. Files use UTF-8 without a BOM, LF line endings and a final newline. The world name is a label. The manifest digest identifies the specific configuration. Changing endpoints means distributing a new pin for this draft.

## Client rules for the first implementation

1. Start with an operator-approved profile, allowed destinations and a descriptor digest obtained through a trusted channel. A directory can suggest a descriptor. A digest delivered by that same untrusted directory cannot authenticate it. Show the profile and fingerprint to humans. Agents require an explicit policy decision for new pins.
2. Limit the descriptor to 8 KiB. Reject duplicate JSON keys, invalid encodings, unknown fields, mismatched pins and unsupported profiles before transmitting a ticket or dialing a gateway. The offline tool uses ordinary JSON parsing and assumes well-formed local fixtures with unique keys.
3. The draft permits canonical lower-case `wss://` URLs with a single path segment and optional non-default port. Allow `ws://127.0.0.1` only in explicit local development. Never put secrets in a descriptor. Restrict automatic connections to approved destinations, validate resolved addresses and disallow redirects. A descriptor is data, never executable code.
4. Try another listed endpoint only under the same approved descriptor. If the directory disappears, use a previously pinned file. If no endpoint works, surface an offline state. Never follow a redirect to another world or weaken the policy.
5. The [trust decision](../../docs/decisions/0002-world-trust.md) defines the next steps for quorum verification. Four distinct keys do not establish independent control, key validity, liveness or agreement.

A published bootstrap list is optional. Each world maintains its own state.
