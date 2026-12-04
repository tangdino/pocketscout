# 🔍 PocketScout — Solana Tokens at a Glance

**Built for the Superteam × CoinGecko "Long Tail" Hackathon — Seeker (Solana Mobile) track.**

Solana moves at phone speed: a pool can launch, trend and collapse while a desktop
dashboard is still loading. PocketScout is built for that reality — a **mobile-first,
glanceable Solana token scanner** designed phone-screen first, in the spirit of Solana
Mobile / Seeker: open it, and in one scroll you know what's trending, what's brand new,
and how fragile each pool looks.

Every scanned token gets a card with price, 24h change, liquidity, volume and FDV —
plus a **transparent safety score (0–100)** built from four factors the data actually
supports (liquidity depth, trading balance, pool age, FDV sanity), with the full
breakdown one tap away. Star the tokens you care about into a **watchlist that lives
on your phone** (localStorage), and PocketScout's **Alerts tab** flags watched tokens
that move ±10% or more in 24h, score under 40, or drop 10+ score points between scans.
It installs as a web app (manifest + theme colour, bottom navigation, big touch
targets, safe-area aware) — no app store required.

**Data by CoinGecko API.**

---

## Dashboard

![PocketScout — mobile scan view with safety scores](screenshots/mobile.png)

*The PocketScout scan view at phone size (390×844): trending and fresh Solana pools,
each with a safety score bar and a one-line plain-language summary.*

## Quick start

Requirements: Node.js ≥ 20. **Zero npm dependencies** — nothing to install.

```bash
# 1. (optional) configure an API key — the app also runs keyless, see below
cp .env.example .env        # then paste your CoinGecko key into .env

# 2. start the app
npm start                   # -> http://localhost:4323
```

Open it on your phone (or a 390px-wide browser window): the layout, navigation and
touch targets are designed for a phone viewport first.

## How it works

```
CoinGecko onchain API ──> Scanner ──> Phone UI (public/index.html)
 /onchain/networks/solana/            Scan tab: trending + fresh token cards
   trending_pools                     Watch tab: your starred tokens (localStorage)
   new_pools                          Alerts tab: computed in-app from live data
        │
        └──> Safety score (src/score.js): liquidity 35 + trading balance 25
             + pool age 20 + FDV sanity 20, every factor explained in the UI
```

1. **Scanner** (`src/coingecko.js`) — fetches Solana `trending_pools` (with a key) and
   `new_pools` pages 1–2, normalises the JSON:API pool records, and deduplicates to
   **one record per base token** (deepest-liquidity pool wins), so the feed reads as a
   token scanner rather than a raw pool list. Keyless, `trending_pools` returns 401, so
   the Trending section is derived from the scanned pools by 24h volume instead.
2. **Safety score** (`src/score.js`) — a transparent heuristic, not a black box:
   liquidity depth (0–35), 24h volume/liquidity balance (0–25; both dead pools and
   absurd turnover score poorly), pool age (0–20), and FDV-vs-liquidity sanity (0–20).
   The detail view shows every factor's points and the reason behind them, plus a
   one-line plain-language summary assembled only from facts in the record.
3. **Watchlist** — starring a token stores it in the browser's localStorage with a
   snapshot of its price and score. The Watch tab merges the snapshot with the latest
   scan, so a token that falls out of the current scan still shows (marked as last-seen).
4. **Alerts** — computed entirely in the app from the live feed, for watched tokens
   only: |24h change| ≥ 10%, safety score < 40, or a score drop of 10+ points since the
   previous scan (previous scores are kept in localStorage). The tab states plainly
   that alerts are computed in-app from CoinGecko data.
5. **Server** (`src/server.js`) — zero-dependency HTTP server on port 4323 with a JSON
   API (`/api/status`, `/api/feed`, `/api/refresh`), the web app manifest and the icon.
   The server is a stateless scanner; all personal state stays on the phone.

## How the CoinGecko API is used

- **Endpoints**: `/onchain/networks/solana/trending_pools` and
  `/onchain/networks/solana/new_pools` (GeckoTerminal-powered onchain data: pool price,
  liquidity/reserve, FDV, volume windows, transaction counts, pool creation time).
- **Key handling**: the key is resolved **environment first, `.env` second**
  (`process.env.COINGECKO_API_KEY` wins over the file, so a key injected by a runner is
  never shadowed by a stale local file). `COINGECKO_API_PLAN=pro` → base
  `https://pro-api.coingecko.com`, header `x-cg-pro-api-key` (Analyst plan). `demo` →
  public base with `x-cg-demo-api-key`. No key → public base, keyless. The key is never
  logged, never committed (`.env` is git-ignored; only `.env.example` ships).
- **Keyless reality**: `new_pools` works without a key — but only **without** the
  `include=` parameter (adding `include=base_token,quote_token` makes it return 401
  keyless), so keyless scans parse token symbols from pool names and addresses from
  relationship ids. `trending_pools` needs a key; without one the app degrades
  gracefully as described above.
- **Free-tier etiquette**: in-memory response cache (60 s TTL), request pacing
  (≥4.5 s between calls keyless, 0.4 s with a key), and exponential backoff honouring
  `Retry-After` on HTTP 429.
- **Offline fallback**: if the API is unreachable, the feed falls back to the bundled
  sample dataset (`data/sample-pools.json`) and the mode is labelled `sample` in the
  API, with a visible **SAMPLE DATA** banner in the UI. The app never silently pretends
  sample data is live.

## Demo

See [DEMO.md](DEMO.md) for the 3-minute demo script.

## Project layout

```
src/coingecko.js   onchain API client (env-first key handling, cache, pacing,
                   backoff), Solana pool scanner + feed builder
src/score.js       transparent safety score (4 factors) + one-line summaries
src/server.js      zero-dependency HTTP server (port 4323) + JSON API + manifest
public/index.html  mobile-first installable web app: Scan / Watch / Alerts,
                   bottom navigation, detail sheet (shows "Data by CoinGecko API")
public/manifest.webmanifest  web app manifest (standalone, theme colour)
public/icon.svg    app icon
data/sample-pools.json  bundled SAMPLE dataset (synthetic, clearly labelled)
screenshots/       mobile-viewport screenshot
logs/              reserved for runtime logs (generated at runtime)
```

*PocketScout is a scanner, not financial advice. The safety score is a heuristic, not an
audit. Data by CoinGecko API.*
