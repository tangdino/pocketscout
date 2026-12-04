'use strict';
/**
 * CoinGecko onchain API client for PocketScout (Solana pools).
 *
 * Modes (key resolution order matters — environment first, .env second):
 *   - COINGECKO_API_KEY set + COINGECKO_API_PLAN=pro  -> https://pro-api.coingecko.com, header x-cg-pro-api-key
 *   - COINGECKO_API_KEY set + COINGECKO_API_PLAN=demo -> https://api.coingecko.com,      header x-cg-demo-api-key
 *   - no key                                          -> https://api.coingecko.com,      no header (free, rate-limited)
 *
 * `process.env.COINGECKO_API_KEY` is read BEFORE the .env file so a key injected
 * by a runner always wins over a stale local file. The key is never logged and
 * never written anywhere.
 *
 * Endpoints used:
 *   GET /onchain/networks/solana/trending_pools   (needs a key; best effort)
 *   GET /onchain/networks/solana/new_pools        (works keyless — but ONLY
 *                                                  without the `include=`
 *                                                  parameter, which 401s keyless)
 *
 * Keyless degradation: without a key, trending_pools returns 401, so the
 * "Trending" section is derived from the scanned new pools by 24h volume.
 * With a key, real trending pools lead the feed.
 *
 * The client implements an in-memory response cache (TTL), request pacing
 * (min interval between calls) and exponential backoff on HTTP 429. If every
 * live call fails, callers fall back to the bundled sample dataset, which is
 * labelled SAMPLE end-to-end — the app never pretends sample data is live.
 */
const fs = require('fs');
const path = require('path');
const { scorePool, summarize } = require('./score');

function loadEnvFile() {
  const envPath = path.join(__dirname, '..', '.env');
  const out = {};
  try {
    for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (m && !line.trim().startsWith('#')) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch (_) { /* no .env file: keyless mode */ }
  return out;
}

const fileEnv = loadEnvFile();
const API_KEY = process.env.COINGECKO_API_KEY || fileEnv.COINGECKO_API_KEY || '';
const API_PLAN = (process.env.COINGECKO_API_PLAN || fileEnv.COINGECKO_API_PLAN || (API_KEY ? 'pro' : '')).toLowerCase();

const BASE = API_PLAN === 'pro' ? 'https://pro-api.coingecko.com' : 'https://api.coingecko.com';
const HEADERS = {};
if (API_KEY && API_PLAN === 'pro') HEADERS['x-cg-pro-api-key'] = API_KEY;
if (API_KEY && API_PLAN === 'demo') HEADERS['x-cg-demo-api-key'] = API_KEY;

// Free tier is ~5-15 calls/min; pace conservatively when keyless, faster with a key.
const MIN_INTERVAL_MS = API_KEY ? 400 : 4500;
const CACHE_TTL_MS = 60_000;

const cache = new Map(); // url -> { at, body }
let lastCallAt = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function apiGet(pathname, { ttl = CACHE_TTL_MS } = {}) {
  const url = `${BASE}/api/v3${pathname}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) return { body: hit.body, fromCache: true };

  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = Math.max(0, MIN_INTERVAL_MS - (Date.now() - lastCallAt));
    if (wait) await sleep(wait);
    lastCallAt = Date.now();
    try {
      const res = await fetch(url, { headers: { accept: 'application/json', ...HEADERS } });
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('retry-after') || 0);
        const backoff = retryAfter ? retryAfter * 1000 : 5000 * 2 ** attempt;
        lastErr = new Error(`HTTP 429 rate limited; backing off ${backoff}ms`);
        await sleep(backoff);
        continue;
      }
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const msg = body && body.status && body.status.error_message ? body.status.error_message : `HTTP ${res.status}`;
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }
      cache.set(url, { at: Date.now(), body });
      return { body, fromCache: false };
    } catch (e) {
      lastErr = e;
      if (e.status && e.status !== 429) throw e; // 401/403 etc: no point retrying
      await sleep(1500 * 2 ** attempt);
    }
  }
  throw lastErr || new Error('CoinGecko request failed');
}

/** Normalize one JSON:API pool object (+ included token map) into a flat PocketScout token record. */
function normalizePool(pool, tokenById) {
  const a = pool.attributes || {};
  const num = (v) => (v === null || v === undefined ? null : Number(v));
  const rel = pool.relationships || {};
  const baseRel = rel.base_token && rel.base_token.data;
  const quoteRel = rel.quote_token && rel.quote_token.data;
  const baseTok = baseRel ? tokenById.get(baseRel.id) : null;
  const quoteTok = quoteRel ? tokenById.get(quoteRel.id) : null;
  const dexRel = rel.dex && rel.dex.data;
  const tx24 = (a.transactions && a.transactions.h24) || {};
  const createdAt = a.pool_created_at || null;
  const ageHours = createdAt ? Math.max(0, (Date.now() - Date.parse(createdAt)) / 3.6e6) : null;
  const pc = a.price_change_percentage || {};
  const vol = a.volume_usd || {};
  return {
    poolAddress: a.address,
    baseTokenAddress: baseTok ? baseTok.attributes.address : (baseRel ? baseRel.id.replace(/^solana_/, '') : null),
    symbol: baseTok ? baseTok.attributes.symbol : (a.name || '?').split(' / ')[0],
    name: baseTok ? baseTok.attributes.name : (a.name || '').split(' / ')[0],
    pairName: a.name || null,
    quoteSymbol: quoteTok ? quoteTok.attributes.symbol : (a.name || '').split(' / ')[1] || null,
    imageUrl: baseTok ? (baseTok.attributes.image_url || null) : null,
    dex: dexRel ? dexRel.id : null,
    priceUsd: num(a.base_token_price_usd),
    reserveUsd: num(a.reserve_in_usd),
    fdvUsd: num(a.fdv_usd),
    marketCapUsd: num(a.market_cap_usd),
    volumeUsd: { m5: num(vol.m5), h1: num(vol.h1), h6: num(vol.h6), h24: num(vol.h24) },
    priceChangePct: { m5: num(pc.m5), h1: num(pc.h1), h6: num(pc.h6), h24: num(pc.h24) },
    tx24: {
      buys: tx24.buys ?? null, sells: tx24.sells ?? null,
      buyers: tx24.buyers ?? null, sellers: tx24.sellers ?? null,
    },
    createdAt,
    ageHours: ageHours === null ? null : Math.round(ageHours * 10) / 10,
  };
}

function poolsFromResponse(body) {
  const tokenById = new Map();
  for (const inc of body.included || []) {
    if (inc.type === 'token') tokenById.set(inc.id, inc);
  }
  return (body.data || []).map((p) => normalizePool(p, tokenById));
}

/** Attach score + summary and a stable client-side id to a token record. */
function decorate(rec, section) {
  const scored = scorePool(rec);
  return {
    ...rec,
    id: rec.baseTokenAddress || rec.poolAddress,
    section,
    score: scored.score,
    scoreLabel: scored.label,
    factors: scored.factors,
    summary: summarize(rec, scored),
  };
}

function loadSampleTokens() {
  const p = path.join(__dirname, '..', 'data', 'sample-pools.json');
  const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
  return parsed.pools.map((r, i) => decorate({ ...r, imageUrl: null, dex: r.dex || null }, i < 3 ? 'trending' : 'new'));
}

/**
 * Scan Solana pools and build the PocketScout feed.
 * Returns { tokens, mode: 'live'|'sample', notes: [] }.
 *
 * Live path:
 *   - with a key: trending_pools page 1 (section "trending") + new_pools pages 1–2 (section "new")
 *   - keyless: new_pools pages 1–2 only; the top pools by 24h volume become the "trending" section.
 * Pools are deduplicated to one record per base token (deepest liquidity wins),
 * so the feed reads as a token scanner, not a pool list. Max 30 tokens.
 */
async function getFeed() {
  const notes = [];
  const includeParam = API_KEY ? '&include=base_token,quote_token,dex' : ''; // include= requires a key (verified)
  const trendingPools = [];
  const newPools = [];
  let liveOk = false;

  if (API_KEY) {
    try {
      const { body } = await apiGet(`/onchain/networks/solana/trending_pools?page=1${includeParam}`);
      trendingPools.push(...poolsFromResponse(body));
    } catch (e) {
      notes.push(`trending_pools unavailable (${e.message}); trending section derived from new pools by 24h volume.`);
    }
  } else {
    notes.push('Keyless mode: trending_pools needs an API key, so the Trending section is derived from new pools by 24h volume.');
  }

  try {
    for (let page = 1; page <= 2; page++) {
      const { body } = await apiGet(`/onchain/networks/solana/new_pools?page=${page}${includeParam}`);
      newPools.push(...poolsFromResponse(body));
      liveOk = true;
    }
  } catch (e) {
    notes.push(`new_pools fetch failed: ${e.message}`);
  }

  if (!liveOk && trendingPools.length === 0) {
    notes.push('Live CoinGecko API unreachable — showing bundled SAMPLE data (labelled as such).');
    return { tokens: loadSampleTokens(), mode: 'sample', fetchedAt: new Date().toISOString(), notes };
  }

  // One record per base token: keep the deepest-liquidity pool.
  const bestByToken = new Map();
  const consider = (rec, section) => {
    const key = rec.baseTokenAddress || rec.poolAddress;
    const cur = bestByToken.get(key);
    if (!cur || (rec.reserveUsd || 0) > (cur.rec.reserveUsd || 0)) {
      bestByToken.set(key, { rec, section });
    } else if (section === 'trending') {
      cur.section = 'trending'; // a trending pool marks the token trending even if another pool is deeper
    }
  };
  for (const r of trendingPools) consider(r, 'trending');
  for (const r of newPools) consider(r, 'new');

  let tokens = [...bestByToken.values()];
  if (!tokens.some((t) => t.section === 'trending')) {
    // Keyless (or trending fetch failed): derive trending = top 8 by 24h volume.
    tokens.sort((a, b) => (b.rec.volumeUsd.h24 || 0) - (a.rec.volumeUsd.h24 || 0));
    tokens.forEach((t, i) => { t.section = i < 8 ? 'trending' : 'new'; });
  }
  const trending = tokens.filter((t) => t.section === 'trending')
    .sort((a, b) => (b.rec.volumeUsd.h24 || 0) - (a.rec.volumeUsd.h24 || 0));
  const fresh = tokens.filter((t) => t.section === 'new')
    .sort((a, b) => (a.rec.ageHours ?? 1e9) - (b.rec.ageHours ?? 1e9));
  const ordered = [...trending, ...fresh].slice(0, 30)
    .map((t) => decorate(t.rec, t.section));
  return { tokens: ordered, mode: 'live', fetchedAt: new Date().toISOString(), notes };
}

module.exports = { getFeed, config: { hasKey: Boolean(API_KEY), plan: API_PLAN || 'keyless', base: BASE } };
