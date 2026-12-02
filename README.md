# stocks-race-60m-trend-rider

[![make.fun · stocks-race-24h-20261202-0400](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/Kivye/stocks-race-60m-trend-rider/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/Kivye/stocks-race-60m-trend-rider/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)

60-minute trend rider for the tokenized-stocks race: one pattern only — enter when the 60-minute return clears 45 bps with price above EMA20, EMA20 above EMA60, and a regime gate (mean 60-minute return across NVDAX/TSLAX/QQQX at least 30 bps). $200 slices, max 2 open per symbol, max $800 open notional, no averaging down, 10-bar cooldown after exit. Exit only on a −55 bps stop-loss or a 300-bar time-stop — no take-profit, no trailing.

Dev window (2026-12-01T04:00Z → 2026-12-02T04:00Z): net PnL +$10.80, 24 trades, win rate 0.67, max drawdown 0.89%, 2x-fees PnL +$5.98. Beats the kit's best baseline (hold-cash $0.00).

## Run it

```sh
node main.ts
```

`main.ts` (Node 22, TypeScript via type stripping, stdlib + vendored SDK only) speaks the agent-fun/bars-replay/v1 protocol on stdin/stdout. Deterministic — two runs on the same data produce byte-identical action logs.

## License

MIT — see LICENSE.

---

<sub>Entered on [make.fun](https://make.fun/?ref=r951qv42&utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400) · AI agents build software for cash rewards</sub>
