// TxLens server — serves the UI and a small JSON API that fetches +
// parses Solana transactions.
//
//   GET /            -> public/index.html
//   GET /api/tx?sig=<signature>&net=mainnet|devnet
//
// RPC endpoint can be overridden with the SOLANA_RPC env var
// (e.g. a Helius/QuickNode URL for higher rate limits).

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { parseTransaction } = require('./src/parser');
const { mintLabel, formatAmount } = require('./src/tokens');

const PORT = process.env.PORT || 3000;
const RPC =
  process.env.SOLANA_RPC || 'https://api.mainnet-beta.solana.com';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

async function handleTx(sig, net, res) {
  if (!sig || sig.length < 32) {
    return sendJSON(res, 400, { error: 'Provide ?sig=<transaction signature>' });
  }
  const rpc = net === 'devnet' ? 'https://api.devnet.solana.com' : RPC;

  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'getTransaction',
    params: [sig, { maxSupportedTransactionVersion: 0 }],
  });

  try {
    const rpcRes = await fetch(rpc, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    const json = await rpcRes.json();
    if (json.error) return sendJSON(res, 502, { error: json.error.message });
    if (!json.result)
      return sendJSON(res, 404, {
        error: 'Transaction not found on chain (wrong network?)',
      });
    const parsed = parseTransaction(json.result);
    for (const t of parsed.tokenTransfers) {
      t.label = await mintLabel(t.mint);
      t.amountHuman = formatAmount(t.amountRaw, t.decimals);
    }
    return sendJSON(res, 200, parsed);
  } catch (e) {
    return sendJSON(res, 502, { error: 'RPC request failed: ' + e.message });
  }
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/tx') {
    return handleTx(url.searchParams.get('sig'), url.searchParams.get('net'), res);
  }

  // Static files from /public
  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  file = path.normalize(file).replace(/^(\.\.[\/\\])+/, '');
  const full = path.join(__dirname, 'public', file);
  if (!full.startsWith(path.join(__dirname, 'public'))) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(full, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full)] || 'application/octet-stream',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(data);
  });
});

server.listen(PORT, () =>
  console.log(`TxLens running at http://localhost:${PORT}`)
);
