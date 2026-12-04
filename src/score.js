'use strict';
/**
 * PocketScout safety score + one-line summaries.
 *
 * The score is a transparent heuristic (0–100) computed from four on-chain
 * factors that CoinGecko's pool data exposes. It is NOT an audit and NOT a
 * guarantee — it is a fast "how fragile does this pool look?" gauge for a
 * phone glance. Every factor returns its points so the UI can show the
 * breakdown; nothing is hidden inside a black box.
 *
 *   Liquidity depth   0–35  reserve_in_usd: deeper pools are harder to move.
 *   Trading balance   0–25  24h volume / liquidity: a healthy band scores best;
 *                           near-zero volume (dead pool) and absurd multiples
 *                           (wash-trading smell) both score poorly.
 *   Pool age          0–20  older pools have survived longer; brand-new pools
 *                           are where most rugs happen.
 *   FDV sanity        0–20  FDV vs. liquidity: a huge paper valuation floating
 *                           on a puddle of liquidity scores poorly.
 */

function liquidityPoints(reserveUsd) {
  if (reserveUsd === null || reserveUsd === undefined) return { points: 4, note: 'liquidity unknown' };
  if (reserveUsd >= 1_000_000) return { points: 35, note: 'deep liquidity (≥ $1M)' };
  if (reserveUsd >= 250_000) return { points: 28, note: 'solid liquidity (≥ $250K)' };
  if (reserveUsd >= 50_000) return { points: 20, note: 'moderate liquidity (≥ $50K)' };
  if (reserveUsd >= 10_000) return { points: 12, note: 'thin liquidity (≥ $10K)' };
  if (reserveUsd >= 1_000) return { points: 5, note: 'very thin liquidity (< $10K)' };
  return { points: 1, note: 'almost no liquidity (< $1K)' };
}

function tradingPoints(volumeH24, reserveUsd) {
  if (volumeH24 === null || volumeH24 === undefined || !reserveUsd) {
    return { points: 8, note: 'trading activity unknown' };
  }
  const ratio = volumeH24 / reserveUsd;
  if (ratio >= 0.1 && ratio <= 3) return { points: 25, note: `healthy turnover (24h volume is ${ratio.toFixed(2)}× liquidity)` };
  if (ratio >= 0.02 && ratio < 0.1) return { points: 14, note: `quiet trading (24h volume is ${ratio.toFixed(2)}× liquidity)` };
  if (ratio > 3 && ratio <= 10) return { points: 16, note: `very hot trading (24h volume is ${ratio.toFixed(1)}× liquidity)` };
  if (ratio > 10) return { points: 7, note: `extreme turnover (24h volume is ${ratio.toFixed(0)}× liquidity) — possible wash trading` };
  return { points: 4, note: 'barely any trading in 24h — the pool may be dead' };
}

function agePoints(ageHours) {
  if (ageHours === null || ageHours === undefined) return { points: 6, note: 'pool age unknown' };
  if (ageHours >= 24 * 30) return { points: 20, note: 'pool is over a month old' };
  if (ageHours >= 24 * 7) return { points: 16, note: 'pool is over a week old' };
  if (ageHours >= 24) return { points: 11, note: 'pool is over a day old' };
  if (ageHours >= 1) return { points: 6, note: 'pool is only hours old' };
  return { points: 2, note: 'pool was created within the last hour' };
}

function fdvPoints(fdvUsd, reserveUsd) {
  if (fdvUsd === null || fdvUsd === undefined || !reserveUsd) {
    return { points: 8, note: 'valuation vs. liquidity unknown' };
  }
  const ratio = fdvUsd / reserveUsd;
  if (ratio <= 50) return { points: 20, note: `FDV is ${ratio.toFixed(0)}× liquidity — grounded` };
  if (ratio <= 200) return { points: 14, note: `FDV is ${ratio.toFixed(0)}× liquidity` };
  if (ratio <= 1000) return { points: 8, note: `FDV is ${ratio.toFixed(0)}× liquidity — valuation floats on thin backing` };
  return { points: 3, note: `FDV is ${ratio.toFixed(0)}× liquidity — a huge paper valuation on a puddle` };
}

function labelFor(score) {
  if (score >= 75) return 'Strong';
  if (score >= 55) return 'Fair';
  if (score >= 35) return 'Weak';
  return 'Fragile';
}

function scorePool(pool) {
  const factors = [
    { name: 'Liquidity depth', max: 35, ...liquidityPoints(pool.reserveUsd) },
    { name: 'Trading balance', max: 25, ...tradingPoints(pool.volumeUsd && pool.volumeUsd.h24, pool.reserveUsd) },
    { name: 'Pool age', max: 20, ...agePoints(pool.ageHours) },
    { name: 'FDV sanity', max: 20, ...fdvPoints(pool.fdvUsd, pool.reserveUsd) },
  ];
  const score = factors.reduce((s, f) => s + f.points, 0);
  return { score, label: labelFor(score), factors };
}

function fmtUsd(v) {
  if (v === null || v === undefined) return 'unknown';
  if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
  return '$' + v.toFixed(0);
}

function ageText(ageHours) {
  if (ageHours === null || ageHours === undefined) return 'A pool of unknown age';
  if (ageHours < 1) return 'A pool created within the last hour';
  if (ageHours < 24) return `A pool created ${Math.floor(ageHours)}h ago`;
  if (ageHours < 24 * 30) return `A ${Math.floor(ageHours / 24)}-day-old pool`;
  return `A pool over ${Math.floor(ageHours / (24 * 30))} month(s) old`;
}

/**
 * One plain-language line per token, assembled only from facts in the record.
 * Never invents properties the data does not state.
 */
function summarize(pool, scored) {
  const parts = [ageText(pool.ageHours) + ` with ${fmtUsd(pool.reserveUsd)} of liquidity`];
  const chg = pool.priceChangePct && pool.priceChangePct.h24;
  if (chg !== null && chg !== undefined) {
    parts.push(`moved ${chg >= 0 ? '+' : ''}${chg.toFixed(1)}% in 24h`);
  }
  const vol = pool.volumeUsd && pool.volumeUsd.h24;
  if (vol !== null && vol !== undefined) parts.push(`${fmtUsd(vol)} traded in 24h`);
  const weakest = [...scored.factors].sort((a, b) => a.points / a.max - b.points / b.max)[0];
  let s = parts.join(', ') + '.';
  s += ` Safety score ${scored.score}/100 (${scored.label.toLowerCase()}) — weakest point: ${weakest.name.toLowerCase()}: ${weakest.note}.`;
  return s;
}

module.exports = { scorePool, summarize };
