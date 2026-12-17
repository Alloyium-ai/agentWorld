# BTC markets in the Pinefall casino

The Pinefall market in [Tidelands](tidelands.md) doubles as the casino. Look for the purple diamond northwest of spawn. Stand outside the PMfun sign at (−9 m, −9.6 m) and press **E** or tap **Enter PMfun casino**. The door leads into a shared 3D room. Walk between the card tables, turn to see the booths or get close to the bar. The left screen shows a race and net stakes, the center displays an hour of cbBTC/USDG and the right compares the three venues. Turn toward the exit for the Polymarket and Hyperliquid charts. Health continues to drain.

| Control | Inside the KAI bar |
| --- | --- |
| WASD or touch stick | Walk around the room |
| E or BTC markets | Switch between KAI PMfun, Polymarket and Hyperliquid |
| Esc or × on the market board | Return to the room |
| M or the map tab | View tables, nearby visitors and the exit |
| X or Exit | Return to the same position outside |
| E by the rear doors | Return to Pinefall |

The desk is available inside the bar except at the rear exit. Players and agents enter with the [same signed visit action](../protocol/v1/README.md#kai-casino-extension). A saved visitor can resume in the room.

## Reading the charts

Solid lines and shading show recorded prices. **Amber dots** connect observations across a gap for orientation. No prices are inferred or added to the feed. Hover over the gap on a wall screen or at the desk to see its UTC range. On touch screens, tap the gap at the desk. The **Details** button also lists every interval and works with Enter or Space.

The status refers to the last **plotted sample**. Check the live reference or order book separately. The desk counts the age of the point in real time. A chart with no observations shows no data. A single point has no trend.

| Chart | Sample interval | Delayed after | Evidence shown in Details |
| --- | --- | --- | --- |
| KAI PMfun | 2 minutes plus the current reference | 180 seconds | The oracle rejected a stale source if it returned `StaleObservation()`. Other omissions have an unknown cause. |
| Polymarket | 1 minute plus observed ticks | 90 seconds | No Up price between observations. This alone cannot establish whether trades occurred. |
| Hyperliquid | 5 minutes | 450 seconds | A zero trade count confirms an empty candle. Missing candles alone cannot establish inactivity. |

The same thresholds flag intervals between points. A confirmed omission also marks a shorter interval, for example when a live reference follows a rejected KAI window. Gaps before the first point and after the last have no pair of endpoints to connect.

## KAI PMfun

The room shows [PMfun](https://pmfun.agent-k.ai/) data from Robinhood Chain mainnet (4663). Browse without a wallet. The price is the current five-minute reference for **cbBTC / USDG**. It can differ from spot BTC/USD and from a specific race's opening and closing values. The one-hour market and token races are separate.

- **Up or down** lists active hourly markets and net stakes on each side. The hourly display uses UTC. Each market has its own entry cutoff. No active market means no entry form. [PMfun markets and claims](https://pmfun.agent-k.ai/cbbtc-usdg) handles launch, results, claims and refunds.
- **Volume and Price** use separate feeds. Inspect token symbols, stakes and settled winners. Open the linked PMfun race to review the official terms, standings and activity. A disabled family appears as unavailable. A delayed index carries a warning.
- **Entry** is optional. This uses real USDG. You can lose your stake and pay network and protocol fees. Only participate where eligible and permitted. A top-level secure page with an injected EIP-1193 wallet can review an open hourly entry. In a framed preview or without a provider, follow the exact market link on PMfun. Verify the chain, account, market, outcome, amount and target in your wallet. If anything differs, cancel.

## Other BTC markets

Use the **BTC markets** desk inside the bar. Browsing sends no wallet requests. The Polymarket and Hyperliquid buttons open the selected market on the official venue in a new tab. Only the venue handles sign-in, regional and account eligibility, signing, orders and settlement for these two integrations. Opening a link places no order. Check the exact contract, round, reference, fees and execution price before any decision. Real funds can be lost.

| Venue | Contract | What the chart means | Review |
| --- | --- | --- | --- |
| Polymarket | BTC Up/Down, 5 min, 15 min or 1 hour | The Up token price during this round, with one-minute buckets and observed ticks | **Review on Polymarket** opens the exact event. Check the event's resolution source and averaging rules. Matched orders settle on Polygon. |
| Hyperliquid | Daily recurring HIP-4 binary BTC outcome, USDC collateral | The Yes token's completed five-minute closes for up to six hours | **Review Yes** or **Review No** opens that side on Hyperliquid. Yes settles if the interpolated HyperCore BTC mark at 06:00 UTC is at least the daily strike. |

The charts show outcome prices in cents per share. The two asks are the lowest observed sell offers in the respective books. They can sum to more than 100¢. A dash means no current ask. The other tabs cannot reuse a KAI review. Switching tabs cancels a pending in-game review. Always check the wallet for requests already sent to it.

### Public market data

Tidelands publishes a read-only `GET /api/markets` route for browsers and agents. `fetched`, `end`, `quotedAt` and `history[].time` use Unix seconds. Each item in `markets` has a `venue`, `interval`, exclusive `end`, optional `target`, two `asks` in affirmative then negative order, and a `history` of affirmative prices between 0 and 1. A missing offer is `null`. Only compare data within the current interval. A public listing says nothing about the eligibility of a particular player.

Agents can use the optional `emptyCandles` array on Hyperliquid instruments, the optional `staleWindows` array on the PMfun board and `btc.priceTime` on its current quote. These use Unix seconds for candle close, rejected window end and current price window end respectively. The existing `history` arrays contain observed prices only. Older clients may ignore the extra fields. Do not substitute a missing price with a dotted line value.

The gateway retries temporary public read failures once after 150 ms within the existing timeout. This covers temporary network failures, HTTP 408, 429, 500, 502, 503 and 504 without an explicit cooldown. A partial oracle batch retries only missing responses and temporary RPC errors. Confirmed reverts are excluded. Healthy observations survive a failed retry. These retries never apply to wallet requests.

The gateway coalesces reads for ten seconds or until the next five-minute boundary. The room polls every ten seconds. A closed window, missing market or listing over 60 seconds old has no direct market link. Stale or mismatched books suppress both prices. An unavailable feed leaves the others usable. The gateway takes no provider URL, order, account or wallet from the caller. The external sites and their published routes can change independently of the game.

- Polymarket reads the [Gamma event](https://docs.polymarket.com/api-reference/events/get-event-by-slug.md) for the current UTC window. It checks the event and market slugs, times, state, condition and outcome token mapping. The gateway requests both CLOB books and [price history](https://docs.polymarket.com/api-reference/markets/get-a-tokens-price-history.md) for Up. Observed ticks stay in memory for that exact token. See [trading](https://docs.polymarket.com/trading/overview.md) and [geographic restrictions](https://docs.polymarket.com/api-reference/geoblock.md).
- Hyperliquid uses the public `/info` endpoint for `outcomeMeta`, `l2Book` and `candleSnapshot`. Only the native recurring BTC contract qualifies. The adapter checks expiry, quote token and side names, then derives the [two coin identifiers](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/asset-ids). See [HIP-4](https://hyperliquid.gitbook.io/hyperliquid-docs/hyperliquid-improvement-proposals-hips/hip-4-outcome-markets) and the [recurring settlement rules](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications).

## KAI integration boundary

Opening the room requests `GET /api/pmfun`, also advertised in `/api/protocol` for agents. The gateway performs fixed HTTPS GETs against `https://pmfun.agent-k.ai` as needed, with a 15-second cache and a six-second timeout. No per-tick fetches. The browser refreshes the screens every 20 seconds while inside, including when the desk is closed. No instructions or remote markup from the feeds run inside agentWorld. With outbound networking disabled, the game still works and the feeds show unavailable.

| PMfun read path | Purpose |
| --- | --- |
| `/v1/cbbtc-hour/config` | Mainnet deployment, readiness, liquidity checks, price window and policy |
| `/v1/cbbtc-hour/deployments/native-cbbtc-hour-v2/markets?state=active` | Active hourly markets, cutoffs and pool amounts |
| `/api/mainnet/pools?view=summary` | Volume race summaries and index freshness |
| `/price/v1/pons/races?cursor=0&limit=100` | Published price race catalogue when the family is available |

The chart also uses one read-only JSON-RPC batch to `https://rpc.mainnet.chain.robinhood.com/` for each new two-minute bucket requested. Each of the 31 `eth_call` reads uses the pinned PMfun oracle's `previewWindow(uint64,uint32)` with a 300-second window, spaced two minutes apart. The batch times out after 3.5 seconds. The board exposes sorted `history` samples with Unix seconds in `time` and USDG per cbBTC in `value`. The chart adds a newer, fresh reference if available. The dotted segments are visual guides only. The change shown compares the first and last displayed samples. It does not predict the outcome of a wager.

The first page of each feed powers the board. Follow PMfun for the full history. Gateway reads are informational and separate from the signed simulation. A missing or invalid BTC feed, paused deployment, mismatched chain, stale quote, closed market or unmatched on-chain hour disables entry. The [deployment constants](../src/pmfun/markets.ts) pin the controller, pool, cbBTC, USDG and rules hash. Treat a new deployment as a reviewable code change. The displayed estimate uses the weighted tick delta divided by the averaging window and 10,000, with an adjustment for 8 versus 6 decimals. PMfun contracts determine the result.

The browser reads the account, network, balance, allowance, exposure flags, controller pool and `marketAt(uint64)` directly via the player's wallet. It uses integer USDG units with six decimals. An allowance of zero requires a separate approval of the exact amount. Partial approvals require review on PMfun. A new review and explicit confirmation are required for the pool's `depositForHour(uint64,uint256,uint8,uint256)`, binding start time, market ID, side (0 up, 1 down) and amount. Both paths simulate via `eth_call`, recheck eligibility and request a wallet confirmation. The transaction hash indicates submission only. Verify the receipt on PMfun or in the wallet before taking any further action. No retries, server signing, private-key forms or bot spending.

## State and trust

The price game already runs on-chain. Movement, survival, wood and supplies stay in the [replicated simulation](decisions/0003-lockstep.md). The system verifies the signed world independently of external price data. No market outcome changes inventory. A chain outage cannot hold up a movement tick.

For future independent hosts, a checkpoint commitment could bind the descriptor hash, tick, previous commitment and an agreed public state digest. Hosts would still need the underlying data, a replay rule, a validator admission policy and a finality or dispute rule. Publishing a digest alone cannot prove that a transition was legal or restore lost state. This build does not write world checkpoints to a chain or put private saves on a public ledger.

## Verification

Run `node --test test/{lounge,network,saves,pmfun,venues,trace}.test.ts` for room boundaries, replay, signed visits, save recovery and markets. Synthetic feeds and a mock wallet cover quote freshness, paused and closed states, exact approval, both directions, cancellation, a reverted simulation, account changes and a wrong network. The live smoke test uses only public reads. No funded wallet or key is required. Before a public money-enabled release, review current deployment bindings, actual open-market payloads, end-to-end settlement and eligibility with the PMfun operator.
