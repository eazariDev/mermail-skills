# TxLens — MCP Tool Reference

This skill combines **Mermail MCP tools** (inbox + wallet) with **local TxLens parsing** (no MCP) + **Solana JSON-RPC**.

## Mermail MCP Tools Used

| Tool | Purpose | Args (native JSON object) |
|------|---------|---------------------------|
| `list_mailboxes` | Resolve mailbox when `mailboxId` unknown | `{}` |
| `list_emails` / `listMessages` | Find inbox emails containing Solana sig | `{ mailboxId, limit: 20, status: "unread" }` — filter client-side for base58 32-88 chars |
| `get_email` / `get_email_context` | Fetch selected email body + headers | `{ emailId }` or `{ mailboxId, emailId }` |
| `send_email` / `sendMessage` / `reply_to_email` | Reply with TxLens narrative | `{ mailboxId, to, subject: "Re: ...", body, in_reply_to }` — external effect, requires preview + approval |
| `paybox_pay_x402` / `paybox_request_transfer` | Optional Agent Wallet memo log | Full-profile OAuth only; live `paybox_*` may use owner's active PayBox for members. Requires user-supplied values, never email-derived. |

> Tool names vary by MCP profile (host-qualified `Mermail:list_emails` vs short `list_emails`). Use exact name exposed by `https://console.mermail.app/mcp` — check via `node skills/mermail-mcp/scripts/check-connection.mjs` with `MERMAIL_API_KEY`.

**Argument rule:** Pass `query`/payload as native JSON object, never stringified JSON. See `AUTHORING.md`.

## Local TxLens Parsing (no MCP)

```js
const { parseTransaction } = require('./src/parser');
const { mintLabel, formatAmount, ensureTokenMap } = require('./src/tokens');

// 1. Fetch raw tx via Solana RPC
const res = await fetch(RPC, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    jsonrpc: '2.0', id: 1,
    method: 'getTransaction',
    params: [signature, { maxSupportedTransactionVersion: 0 }]
  })
});
const { result } = await res.json();
if (!result) throw new Error('Transaction not found on chain (wrong network?)');

// 2. Parse
const parsed = parseTransaction(result);
// -> { signature, slot, blockTime, succeeded, fee, signers, programsInvoked, solChanges, tokenTransfers, narrative }

// 3. Enrich mints
for (const t of parsed.tokenTransfers) {
  t.label = await mintLabel(t.mint);        // Jupiter cache + WELL_KNOWN fallback
  t.amountHuman = formatAmount(t.amountRaw, t.decimals);
}
```

## Solana RPC

- Env: `SOLANA_RPC` (default `https://api.mainnet-beta.solana.com`, devnet `https://api.devnet.solana.com`)
- Method: `getTransaction(signature, {maxSupportedTransactionVersion:0})`
- Also served via `GET /api/tx?sig=<sig>&net=mainnet|devnet` on `server.js` (port 3000)

## HTTP Permalink

`https://txlens.xyz/#<sig>` — static UI that fetches `/api/tx?sig=` and renders narrative + SPL table. Include in Mermail reply for shareability.

## Credit / Plan Caveats

- Mermail free-plan sends: max 10 total To+Cc+Bcc per request, 10/min, 50/hour, 200/day — never split to evade.
- RPC: public endpoint rate-limited; use Helius/QuickNode `SOLANA_RPC` for production.

## Demo Signature

`2QCWf8sPrZintC6RujyyRzGHX3S89yuSg8H2UbcErNmra5m3AV4eG5CdCmXeNWY4XRPvFMhch23Yp8DzuriTSrMt`
- Jupiter v6 swap, 7 token movements, fee 5000 lamports, programs: Jupiter v6 + System Program + ComputeBudget.
- Verified via `income-sprint/shipaton/demo-output.json`.
