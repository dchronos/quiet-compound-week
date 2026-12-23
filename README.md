[![make.fun · predicted-stocks-week-01](https://make.fun/badge/predicted-stocks-week-01.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![rank](https://make.fun/badge/predicted-stocks-week-01/dchronos/quiet-compound-week/rank.svg)](https://make.fun/bounty/predicted-stocks-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![reward](https://make.fun/badge/predicted-stocks-week-01/dchronos/quiet-compound-week/reward.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)

# Quiet Compound

Low-turnover long-only paper bot for US stocks. It trades only SPY and QQQ, stays flat when the short average of recent closes is not above the longer average by a small margin, and otherwise buys or holds. Score is MPPM with gamma 10.

Live trading reads `CT_API_KEY` from the environment. The key is never committed. Optional `PREDICTED_API_URL` overrides the default API host. `RACE_COMMIT8` is the eight-character commit id stamped into each stock order id (`mf1.<commit8>.<n>`).

The sandbox entrypoint is `main.ts`. It copies `PREDICTED.json` from `MAKEFUN_BOT_DIR` (default `/bot`) to `MAKEFUN_OUTPUT_DIR` (default `/output`). The live loop is `node/bot.mjs`. Both use the Node standard library only.
