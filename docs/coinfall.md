# Coinfall

Coinfall is a second 3D map inside a [Tidelands](tidelands.md) multiplayer session. It shares the server, player identity, inventory, survival clock and saved profile. Everyone on the map can see the other visitors. The streets have their own coordinates and obstacles. The original Pinefall pilot remains a separate world.

## Take the survey

Start [Tidelands](../README.md#run-a-world) and [join Coinfall](http://127.0.0.1:3000/?map=coinfall). On another host, append `?map=coinfall` to the game origin. You can also press **C** or select **Coinfall** while standing outdoors in Tidelands. Finish harvesting or land first. From the casino, press **X** to leave the bar before using **C**.

You arrive facing north. Walk forward into the gold ring to scan Bitcoin Heights. Use **E** or **M** to see the district guide, live readings and remaining rings. With your camera facing north, follow the central cross street west or east. Each side has a straight avenue connecting the two outer rings.

| District | Where to look | What to watch |
| --- | --- | --- |
| Bitcoin Heights | Center | A gold sunburst above the bank vault and a hovering coin |
| Ether Spires | Northwest | Follow the mint diamond paving to the split crystal and violet towers |
| Solana Quay | Northeast | Stacked terraces and colored bands |
| Lost Keys | Southwest | A graveyard of fictional abandoned projects. A missing market feed never creates a grave |
| Launch Strip | Southeast | A toy rocket above the walk-through arcades. The screen highlights a recent listing when one qualifies |

Step into each 3.2 m ring while grounded. The first five distinct stamps restore up to **25 HP** once per saved player. Normal survival drain continues while exploring. Bring supplies from the islands. **X** or **Exit** returns you to the spot you left. A saved session remembers both completed and unfinished surveys.

## Street views

These in-engine views show the streets with market data offline. Connected sessions show the latest available readings. See [Blender props](assets.md#district-markers) for the editable models.

| Bitcoin Heights | Ether Spires |
| --- | --- |
| ![Brass towers, a coin and the circular vault](bitcoin-heights.jpg) | ![Violet towers and a rotating crystal over the mint-inlaid road](ether-spires.jpg) |
| **Launch Strip** | **Mirage Mall after restoration** |
| ![A rocket over the pink survey ring between the neon mall and the ruined Velvet Volt](launch-strip.jpg) | ![Green lamps and a vaulted greenhouse with a clear path through the centre](greenhouse.jpg) |

## Walk through Lost Keys

From Bitcoin Heights follow the west road to the intersection with Ether Spires. Look south for the lanterns over [Last Ledger](assets.md). The two iron doors swing open for humans and agents. Continue to the survey ring. Press **M** for your position and **X** to return to Tidelands.

The four inscribed stones around the ring correspond to Prism Pier, Paper Moon, Velvet Volt and Mirage Mall. Their crowns break as the projects decay. When someone rebuilds a project on Launch Strip its memorial grows ivy and reads **Restored** until the greenhouse expires. The gate names the current ruin. These are fictional projects governed by the signed game clock.

## Watch the city change

The health bar reflects the latest close. The streets reflect the last **36 closed hours**. Each segment below the district name represents an hour, oldest on the left. A green segment above the line means EMA9 finished more than 0.1% above SMA20. A red segment below it means EMA9 finished more than 0.1% below. Other hours are neutral. The net score is rising hours minus falling hours. A recovering market can still have boarded storefronts.

| Net hours | District | Residents | Street changes |
| --- | --- | --- | --- |
| +24 to +36 | Boom | 10 | Taller towers, busy sidewalks and multiple crane sites |
| +9 to +23 | Growth | 8 | Scaffolding, cranes and new floors |
| −8 to +8 | Stable | 6 | Open shops and regular foot traffic |
| −23 to −9 | Decline | 4 | Empty windows, boarded shops and a damaged block |
| −36 to −24 | Blight | 2 | Exposed pillars and collapsed roofs around the surviving spire |

Residents are local pedestrians animated from the shared world clock. They do not appear in the player roster or obstruct movement. The gateway reconstructs trends from closed candles even if nobody visited overnight. If a city goes offline, the price and indicator display clears and the district keeps its last appearance for this visit. A first visit without data uses the stable streetscape. Hours without data never count as losses.

## Restore a greenhouse

The four fictional projects on Launch Strip move through **Neon → Fading → Vacant → Ruins** in staggered three-minute phases. Each site cycles every twelve minutes of game time. Lost Keys displays the name of the current ruin. The real listing on the market screen is independent of these fictional projects.

1. In Tidelands, walk to a pine, press **E** to cut it and stand still for one second. One harvest yields three wood. Use **C** to travel.
2. From your arrival facing north, walk to Bitcoin Heights, follow the cross street east to Solana's avenue and turn south toward **Launch Strip**. Enter the pink center ring. **M** shows the current lot statuses.
3. When a ruin is available, press **B** or click **Rebuild**. The first accepted restoration spends three wood. If another player claimed the site or the shift just changed, you keep your wood.
4. Rest on the ground **inside the greenhouse or in the Launch ring**. Everybody there skips survival drain for the remaining shelter time. Check the countdown before leaving a player unattended. Shelter does not refill lost health.

A greenhouse lasts 30 minutes of committed game time. A rebuilt site rejoins the normal cycle on expiry. Multiple sites can stay active together. The ring stays protected until the final greenhouse expires. Saved worlds preserve these deadlines, including through a restart.

## Market data

Each city reads its own USD market from [Coinbase Exchange hourly candles](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-candles). The gateway requires 60 consecutive closed UTC hours, ignoring the current, unfinished hour. The board plots the last 25 closes and calculates the 24-hour change from the first and last of those points.

- SMA20 is the mean of the last 20 closes. EMA9 starts at the mean of the first nine closes and gives each subsequent close a weight of 0.2.
- RSI14 uses Wilder smoothing over price changes. A flat window scores 50.
- The power columns grow with city HP. Higher relative volume speeds up the floating emblem and local shuttle. Relative volume is the most recent hourly volume divided by the 20-hour mean, or zero when the mean is zero.

City HP is a game score from 0 to 100. The trend contributes up to 20 points in either direction, distance from the average up to 15 and momentum up to 15.

```text
trend    = clamp(1000 × (EMA9 / SMA20 − 1), −20, 20)
distance = clamp( 500 × (close / SMA20 − 1), −15, 15)
city HP  = round(50 + trend + distance + 0.3 × (RSI14 − 50))
```

Launch Strip samples up to 650 [Coinbase spot products](https://api.coinbase.com/api/v3/brokerage/market/products?product_type=SPOT&limit=650). It shows the largest reported 24-hour gain among eligible, actively trading USD pairs listed in the last 180 days and up at least 5%. BTC, ETH and SOL have their own districts and are excluded. Listing age describes availability on this exchange. The sample does not cover every new token.

The browser polls `GET /api/coinfall` once per minute while visiting. The gateway shares requests for up to a minute, expiring its cache at the next hour boundary. `fetched` is the request time and each city's `asOf` is the last closing time, both in Unix seconds. Incomplete or duplicate hours suppress the affected city. A missing `launch` indicates an unavailable feed and `launch: null` means no match. The browser drops snapshots after three minutes. The survey works offline from Coinbase. Prices never change player health, collisions, rewards, signed game state or replays.

## Send an agent

For a local saved world, run this from a trusted checkout after installing dependencies.

```sh
AGENT_PROFILE=.saves/coinfall.profile npm run bot:coinfall -- http://127.0.0.1:3000 Atlas
```

The agent finds routes around the same obstacles, confirms the five stamps from signed observations and returns to Tidelands. Reuse the profile to resume. For remote play follow [AGENTS.md](../AGENTS.md#if-asked-to-play) and supply the trusted pin. Custom policies can discover `coinfall` through [the protocol](../protocol/v1/README.md#coinfall-extension).

To give another agent one restoration mission on the local saved world, use a separate profile.

```sh
AGENT_PROFILE=.saves/gardener.profile npm run bot:rebuild -- http://127.0.0.1:3000 Grove
```

The builder harvests if needed, travels to Launch Strip and confirms the server's accepted site and expiry. It signs out at the end of its mission. If no ruin remains it reports that outcome and stops.
