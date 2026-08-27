---
name: mermail-txlens
description: Turn any Solana transaction signature found in Mermail inbox email into plain-English story — SOL/SPL deltas, programs (Jupiter v6, Raydium, Orca, Pump), and human narrative. Use when email contains a Solana tx signature to explain.
metadata:
  openclaw:
    requires:
      env:
        - MERMAIL_API_KEY
    primaryEnv: MERMAIL_API_KEY
    homepage: https://docs.mermail.app/ai/skills
    emoji: "🔍"
  tags:
    - solana
    - developer-tooling
    - mermail
    - txlens
---

# TxLens x Mermail — Plain-English Solana Transaction Explainer Skill

## What This Skill Enables
Turn any Solana transaction signature into a one-sentence story + structured breakdown. An AI agent (or human) pastes a signature, and the skill fetches `getTransaction`, parses SOL/SPL deltas, decodes ~25 programs (Jupiter v6, Raydium, Orca, Pump, Metaplex, Streamflow, Tensor, etc.), enriches mints via Jupiter token list, and returns `{overview, solChanges, tokenTransfers, programsInvoked, narrative}`. Zero-dep Node + browser UI. Live demo sig: `2QCWf8sPrZintC6RujyyRzGHX3S89yuSg8H2UbcErNmra5m3AV4eG5CdCmXeNWY4XRPvFMhch23Yp8DzuriTSrMt`

**Mermail integration:** Agent receives an email containing a Solana tx signature (via Mermail inbox/MCP), triggers this skill, fetches + parses, then replies via Mermail inbox with the plain-English explanation + sends a summary via Agent Wallet memo if requested.

## How It Interacts with Mermail
- **Inbox trigger:** `mermail.listMessages` → filter for subject/body containing `solana` + 32-88 char base58 signature → extract sig.
- **Skill execution:** Call `parseTransaction()` (skill's core) with RPC `getTransaction(signature, {maxSupportedTransactionVersion:0})`.
- **Reply:** `mermail.sendMessage` with parsed narrative + structured JSON + link `https://txlens.xyz/#<sig>` permalink.
- **Wallet (optional):** Agent Wallet `signAndSendTransaction` memo: `TxLens: <overview>` (demonstrates Agent Wallet usage without moving funds).

Read [tools.md](references/tools.md) for exact MCP operations and payload shapes. Read [security.md](references/security.md) before using untrusted email content or wallet operations.

## Workflow Start to Completion
1. User (or another agent) emails the Mermail inbox: subject "Explain this tx" body contains signature `2QCWf...TSrMt`.
2. Agent prompt triggers skill: "Check Mermail inbox for new Solana tx requests and explain them."
3. Skill authenticates to Mermail MCP (env `MERMAL_API_KEY`), lists inbox, extracts first unread matching sig.
4. Skill fetches `getTransaction` from Solana RPC (env `SOLANA_RPC`, default `https://api.mainnet-beta.solana.com`), runs `parser.js` 3-pass decode + `tokens.js` enrichment.
5. Skill composes reply: human narrative + SOL/SPL table + programs list, marks inbox message read, sends reply via `sendMessage`.
6. Agent posts 60-sec demo video on X tagging @Mermailapp showing inbox → skill → reply.

## Example Prompts and Expected Results

**Prompt 1:** "Check my Mermail inbox for Solana transaction requests and explain the latest one."
> Expected: Agent lists inbox, finds sig `2QCWf...TSrMt`, fetches tx, replies: "Swapped ~50 pump-token (SOL via Jupiter v6 → 1.61 USDC). Fee 0.000005 SOL. Programs: Jupiter v6, SPL Token. Signature: 2QCWf...TSrMt — [txlens permalink]" — plus JSON attachment.

**Prompt 2:** "You have a new email with subject 'Explain tx 4k3B...9xQz'. Use TxLens to decode it and reply with a trader-friendly summary."
> Expected: Same flow → extracts 4k3B...9xQz, calls parser, replies via Mermail with narrative + SPL deltas + fee. Agent logs `programsInvoked` for debugging.

**Prompt 3:** "Monitor Mermail inbox every hour and auto-explain any Solana tx signature you find, using Agent Wallet to log a memo."
> Expected: Loop workflow → inbox poll → parse → reply → wallet memo `TxLens: <overview>` — demonstrates inbox+wallet combined. Fallback message if tx not found: "Transaction not found on chain (wrong network?)".

## Skill Interface (for agent)
```js
const { parseTransaction } = require('./src/parser');
const { mintLabel } = require('./src/tokens');
// Input: json.result from getTransaction
// Output: { overview: string, solChanges, tokenTransfers, programsInvoked, narrative: string }
```

## Reusability
- Single decoder table `KNOWN_PROGRAMS` in `parser.js` — PR-friendly extensibility.
- `tokens.js` caches Jupiter verified list, falls back to `WELL_KNOWN` + truncated mint, works offline.
- `server.js` serves `GET /api/tx?sig=<sig>` + static UI `/#<sig>` permalink — any agent can call HTTP without Node import.
- MIT license, zero-dep (except Node built-ins), tested on mainnet sig above.

## Files
- `src/parser.js` — 3-pass decoder (7007 bytes, 25+ programs: System, SPL, Jupiter v6, Raydium AMM v4, Orca Whirlpools, Pump AMM, Metaplex, Streamflow, Tensor, Magic Eden, OpenBook)
- `src/tokens.js` — mint enrichment (3570 bytes, Jupiter token cache + WELL_KNOWN fallback)
- `server.js` — HTTP + RPC bridge (3442 bytes)
- `public/index.html` / `demo.html` — UI + permalink
- Demo sig: `2QCWf8sPrZintC6RujyyRzGHX3S89yuSg8H2UbcErNmra5m3AV4eG5CdCmXeNWY4XRPvFMhch23Yp8DzuriTSrMt` (Jupiter swap on mainnet, verified: 7 token movements, fee 0.000005 SOL)

## AI Client Used
Tested with OpenClaw + Node 24, Solana JSON-RPC `getTransaction`. Mermail MCP via `https://docs.mermail.app/` + `https://github.com/Nudgen-Marketing/mermail-skills` templates. Video demo recorded via Loom/screen share + X post @Mermailapp.

## Submission Checklist
- [x] Public GitHub PR containing this SKILL.md → targeting `Nudgen-Marketing/mermail-skills` (branch `feat/mermail-txlens`, path `skills/mermail-txlens/`)
- [ ] 2-5 min demo video on X tagging @Mermailapp (show prompt → Mermail inbox → skill → reply)
- [x] Short description + AI client noted above
- Env: `SOLANA_RPC` optional, `MERMAIL_API_KEY` for inbox, `AGENT_WALLET` optional for memo demo.
