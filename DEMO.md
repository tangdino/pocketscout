# PocketScout — 3-minute demo script

**Setup:** `npm start`, open http://localhost:4323 on a phone (or a 390px-wide browser window).

1. **The problem (0:00–0:30).** "Solana pools launch and die in hours, and the tools
   that track them are desktop dashboards. If you live on your phone — especially a
   Solana Mobile phone — you need the answer in one glance: what's moving, and how
   fragile is it? That's PocketScout."
2. **The scan (0:30–1:20).** Scroll the Scan tab: Trending on Solana first, then Fresh
   pools. Each card: price, 24h change, liquidity, 24h volume, FDV — and the safety
   score bar. Point at a brand-new pool with a tiny reserve: the score is low and the
   one-line summary says exactly why.
3. **The breakdown (1:20–1:50).** Tap a card: the detail sheet shows the full stat grid
   and the score broken into its four factors — liquidity depth, trading balance, pool
   age, FDV sanity — each with its points and reason. Nothing is a black box.
4. **Watch + alerts (1:50–2:40).** Star two tokens, switch to the Watch tab: only your
   tokens, refreshed with the latest scan. Switch to Alerts: any watched token that
   moved ±10% in 24h, scored under 40, or dropped 10+ points is flagged — computed
   in-app from CoinGecko data, no server account, the watchlist never leaves the phone.
5. **Trust & data (2:40–3:00).** Point at the header: live/sample mode badge and
   "Data by CoinGecko API". Mention the engineering: zero dependencies, installable
   web app (manifest, bottom nav, safe areas), keyless-first CoinGecko access with
   caching and rate-limit pacing, and a clearly labelled SAMPLE fallback — it never
   fakes live data.
