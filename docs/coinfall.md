# Coinfall

Coinfall is a second 3D map inside a [Tidelands](tidelands.md) multiplayer session. It shares the server, player identity, inventory, survival clock and saved profile. Everyone on the map can see the other visitors. The streets have their own coordinates and obstacles. The original Pinefall pilot remains a separate world.

## Take the survey

Start [Tidelands](../README.md#run-a-world) and [join Coinfall](http://127.0.0.1:3000/?map=coinfall). On another host, append `?map=coinfall` to the game origin. You can also press **C** or select **Coinfall** while standing outdoors in Tidelands. Finish harvesting or land first. From the casino, press **X** to leave the bar before using **C**.

You arrive facing north. Walk forward into the gold ring to scan Bitcoin Heights. Use **E** or **M** to see the district guide, live readings and remaining rings. With your camera facing north, follow the central cross street west or east. Each side has a straight avenue connecting the two outer rings.

| District | Where to look | What to watch |
| --- | --- | --- |
| Bitcoin Heights | Center | Gold towers and the hovering Bitcoin emblem |
| Ether Spires | Northwest | Faceted towers and a rotating diamond |
| Solana Quay | Northeast | Stacked terraces and colored bands |
| Lost Keys | Southwest | A graveyard of fictional abandoned projects. A missing market feed never creates a grave |
| Launch Strip | Southeast | Bright, hollow buildings you can walk through. A screen highlights a recent listing when one qualifies |

Step into each 3.2 m ring while grounded. The first five distinct stamps restore up to **25 HP** once per saved player. Normal survival drain continues while exploring. Bring supplies from the islands. **X** or **Exit** returns you to the spot you left. A saved session remembers both completed and unfinished surveys.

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
