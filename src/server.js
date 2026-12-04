'use strict';
/**
 * PocketScout server (Node stdlib http only — zero dependencies).
 *
 *   npm start            -> http://localhost:4323
 *
 * On boot it scans Solana pools once so the page has data immediately, then serves:
 *   GET  /                       mobile-first single-page app (installable web app)
 *   GET  /manifest.webmanifest   web app manifest
 *   GET  /icon.svg               app icon
 *   GET  /api/status             mode (live/sample), plan, last fetch time
 *   GET  /api/feed               scanned tokens with safety scores (cached server-side)
 *   POST /api/refresh            force a rescan
 *
 * The watchlist and the alerts feed live entirely in the browser (localStorage):
 * the server is a stateless scanner, the phone keeps the user's stars.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { getFeed, config } = require('./coingecko');

const PORT = Number(process.env.PORT || 4323);
const PUBLIC = path.join(__dirname, '..', 'public');

let latest = { tokens: [], mode: 'sample', fetchedAt: null, notes: [] };
let fetching = false;

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'content-type': type });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function refresh() {
  if (fetching) return latest;
  fetching = true;
  try {
    latest = await getFeed();
    return latest;
  } finally {
    fetching = false;
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/') return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'index.html')), 'text/html; charset=utf-8');
    if (url.pathname === '/manifest.webmanifest') return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'manifest.webmanifest')), 'application/manifest+json');
    if (url.pathname === '/icon.svg') return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'icon.svg')), 'image/svg+xml');
    if (url.pathname === '/api/status') {
      return send(res, 200, {
        mode: latest.mode, plan: config.plan, hasKey: config.hasKey,
        fetchedAt: latest.fetchedAt, tokens: latest.tokens.length, fetching,
      });
    }
    if (url.pathname === '/api/feed') {
      if (!latest.tokens.length && !fetching) await refresh();
      return send(res, 200, latest);
    }
    if (url.pathname === '/api/refresh' && req.method === 'POST') {
      const r = await refresh();
      return send(res, 200, { mode: r.mode, fetchedAt: r.fetchedAt, tokens: r.tokens.length });
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    return send(res, 500, { error: String((e && e.message) || e) });
  }
});

server.listen(PORT, async () => {
  console.log(`PocketScout: http://localhost:${PORT}  (Data by CoinGecko API)`);
  try {
    const r = await refresh();
    console.log(`Initial scan: mode=${r.mode} tokens=${r.tokens.length}${r.notes.length ? ' — ' + r.notes.join(' ') : ''}`);
  } catch (e) {
    console.error('Initial scan failed:', e.message);
  }
});
