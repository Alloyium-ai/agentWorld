# PMfun in Pinefall

The Pinefall market in [Tidelands](tidelands.md) doubles as the casino. Look for the purple diamond northwest of spawn. Stand outside the PMfun sign at (−9 m, −9.6 m) and press **E** or tap **Enter PMfun casino**. The door leads into a shared 3D room. Walk between the card tables, turn to see the booths or get close to the bar. The left screen shows a race and net stakes, the center displays an hour of cbBTC/USDG and the right shows the hourly Up/Down market. Health continues to drain.

| Control | Inside the KAI bar |
| --- | --- |
| WASD or touch stick | Walk around the room |
| E or PMfun markets | Open the detailed chart, markets and races |
| Esc or × on the market board | Return to the room |
| M or the map tab | View tables, nearby visitors and the exit |
| X or Exit | Return to the same position outside |
| E by the rear doors | Return to Pinefall |

The desk is available inside the bar except at the rear exit. Players and agents enter with the [same signed visit action](../protocol/v1/README.md#kai-casino-extension). A saved visitor can resume in the room.

The room shows [PMfun](https://pmfun.agent-k.ai/) data from Robinhood Chain mainnet (4663). Browse without a wallet. The price is the current five-minute reference for **cbBTC / USDG**. It can differ from spot BTC/USD and from a specific race's opening and closing values. The one-hour market and token races are separate.

- **Up or down** lists active hourly markets and net stakes on each side. The hourly display uses UTC. Each market has its own entry cutoff. No active market means no entry form. [PMfun markets and claims](https://pmfun.agent-k.ai/cbbtc-usdg) handles launch, results, claims and refunds.
- **Volume and Price** use separate feeds. Inspect token symbols, stakes and settled winners. Open the linked PMfun race to review the official terms, standings and activity. A disabled family appears as unavailable. A delayed index carries a warning.
- **Entry** is optional. This uses real USDG. You can lose your stake and pay network and protocol fees. Only participate where eligible and permitted. A top-level secure page with an injected EIP-1193 wallet can review an open hourly entry. In a framed preview or without a provider, follow the exact market link on PMfun. Verify the chain, account, market, outcome, amount and target in your wallet. If anything differs, cancel.

## Integration boundary

Opening the room requests `GET /api/pmfun`, also advertised in `/api/protocol` for agents. The gateway performs fixed HTTPS GETs against `https://pmfun.agent-k.ai` as needed, with a 15-second cache and a six-second timeout. No per-tick fetches. The browser refreshes the screens every 20 seconds while inside, including when the desk is closed. No instructions or remote markup from the feeds run inside agentWorld. With outbound networking disabled, the game still works and the feeds show unavailable.

| PMfun read path | Purpose |
| --- | --- |
| `/v1/cbbtc-hour/config` | Mainnet deployment, readiness, liquidity checks, price window and policy |
| `/v1/cbbtc-hour/deployments/native-cbbtc-hour-v2/markets?state=active` | Active hourly markets, cutoffs and pool amounts |
| `/api/mainnet/pools?view=summary` | Volume race summaries and index freshness |
| `/price/v1/pons/races?cursor=0&limit=100` | Published price race catalogue when the family is available |

The chart also uses one read-only JSON-RPC batch to `https://rpc.mainnet.chain.robinhood.com/` for each new two-minute bucket requested. Each of the 31 `eth_call` reads uses the pinned PMfun oracle's `previewWindow(uint64,uint32)` with a 300-second window, spaced two minutes apart. The batch times out after 3.5 seconds. The board exposes sorted `history` samples with Unix seconds in `time` and USDG per cbBTC in `value`. The chart adds a newer, fresh reference if available. Missing intervals remain gaps. The change shown compares the first and last displayed samples. It does not predict the outcome of a wager.

The first page of each feed powers the board. Follow PMfun for the full history. Gateway reads are informational and separate from the signed simulation. A missing or invalid BTC feed, paused deployment, mismatched chain, stale quote, closed market or unmatched on-chain hour disables entry. The [deployment constants](../src/pmfun/markets.ts) pin the controller, pool, cbBTC, USDG and rules hash. Treat a new deployment as a reviewable code change. The displayed estimate uses the weighted tick delta divided by the averaging window and 10,000, with an adjustment for 8 versus 6 decimals. PMfun contracts determine the result.

The browser reads the account, network, balance, allowance, exposure flags, controller pool and `marketAt(uint64)` directly via the player's wallet. It uses integer USDG units with six decimals. An allowance of zero requires a separate approval of the exact amount. Partial approvals require review on PMfun. A new review and explicit confirmation are required for the pool's `depositForHour(uint64,uint256,uint8,uint256)`, binding start time, market ID, side (0 up, 1 down) and amount. Both paths simulate via `eth_call`, recheck eligibility and request a wallet confirmation. The transaction hash indicates submission only. Verify the receipt on PMfun or in the wallet before taking any further action. No retries, server signing, private-key forms or bot spending.

## State and trust

The price game already runs on-chain. Movement, survival, wood and supplies stay in the [replicated simulation](decisions/0003-lockstep.md). The system verifies the signed world independently of external price data. No market outcome changes inventory. A chain outage cannot hold up a movement tick.

For future independent hosts, a checkpoint commitment could bind the descriptor hash, tick, previous commitment and an agreed public state digest. Hosts would still need the underlying data, a replay rule, a validator admission policy and a finality or dispute rule. Publishing a digest alone cannot prove that a transition was legal or restore lost state. This build does not write world checkpoints to a chain or put private saves on a public ledger.

## Verification

Run `node --test test/{lounge,network,saves,pmfun}.test.ts` for room boundaries, replay, signed visits, save recovery and markets. Synthetic feeds and a mock wallet cover quote freshness, paused and closed states, exact approval, both directions, cancellation, a reverted simulation, account changes and a wrong network. The live smoke test uses only public reads. No funded wallet or key is required. Before a public money-enabled release, review current deployment bindings, actual open-market payloads, end-to-end settlement and eligibility with the PMfun operator.
