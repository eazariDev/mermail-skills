// Token metadata loader — maps SPL mint addresses to human-readable symbols.
// Fetches Jupiter's token list once, caches to disk, falls back gracefully
// to raw truncated mints when offline.

'use strict';

const fs = require('fs');
const path = require('path');

const CACHE_FILE = path.join(__dirname, '..', 'data', 'token-cache.json');
const SOURCES = [
  'https://tokens.jup.ag/tokens?tags=verified', // verified list first
  'https://tokens.jup.ag/tokens',               // everything
];

let cachePromise = null;

// Guaranteed minimum set — always available even if the list fetch fails.
const WELL_KNOWN = {
  So11111111111111111111111111111111111111112: { symbol: 'wSOL', name: 'Wrapped SOL', decimals: 9 },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  Es9vMFrzaCERm2frvJHgzW8qwxtvYH95e6mrdAmYhU6k: { symbol: 'USDT', name: 'Tether USD', decimals: 6 },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: 'BONK', name: 'Bonk', decimals: 5 },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { symbol: 'JUP', name: 'Jupiter', decimals: 6 },
};

function loadDiskCache() {
  try {
    return new Map(Object.entries(JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'))));
  } catch {
    return null;
  }
}

function saveDiskCache(map) {
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(Object.fromEntries(map)));
  } catch { /* non-fatal */ }
}

async function ensureTokenMap() {
  if (!cachePromise) {
    cachePromise = (async () => {
      const disk = loadDiskCache();
      if (disk && disk.size > 1000) {
        for (const [m, meta] of Object.entries(WELL_KNOWN)) if (!disk.has(m)) disk.set(m, meta);
        return disk;
      }

      const map = disk || new Map();
      for (const [m, meta] of Object.entries(WELL_KNOWN)) if (!map.has(m)) map.set(m, meta);
      for (const url of SOURCES) {
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
          if (!res.ok) continue;
          const data = await res.json();
          const arr = Array.isArray(data)
            ? data
            : Object.entries(data).map(([mint, t]) => ({ address: mint, ...t }));
          for (const t of arr) {
            const mint = t.address || t.mint;
            if (!mint || !t.symbol) continue;
            map.set(mint, {
              symbol: t.symbol,
              name: t.name || t.symbol,
              decimals: t.decimals ?? null,
            });
          }
          if (map.size > 500) {
            saveDiskCache(map);
            console.error(`[tokens] cached ${map.size} tokens from ${url}`);
            return map;
          }
        } catch { /* try next source */ }
      }
      return map;
    })();
  }
  return cachePromise;
}

/** Human label for a mint: SYMBOL or truncated address. */
async function mintLabel(mint) {
  const map = await ensureTokenMap();
  const meta = map && map.get(mint);
  if (meta && meta.symbol) return meta.symbol;
  if (meta && meta.name && meta.name.length <= 10) return meta.name;
  return mint.slice(0, 4) + '…' + mint.slice(-4);
}

/** Format a raw token amount using its decimals. */
function formatAmount(amountRaw, decimals) {
  const n = Number(amountRaw);
  if (!Number.isFinite(n)) return String(amountRaw);
  const d = typeof decimals === 'number' ? decimals : 0;
  return (n / 10 ** d).toLocaleString('en-US', { maximumFractionDigits: Math.min(d, 6) });
}

module.exports = { ensureTokenMap, mintLabel, formatAmount };
