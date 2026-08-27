// TxLens parser — turns a raw Solana getTransaction response into a
// structured, human-readable summary.
//
// Input:  the `result` object returned by the JSON-RPC method
//         getTransaction(signature, { maxSupportedTransactionVersion: 0 })
// Output: { overview, solChanges, tokenTransfers, programsInvoked, narrative }

'use strict';

// Well-known program IDs -> friendly names.
// (Extensible: PRs welcome.)
const KNOWN_PROGRAMS = {
  '11111111111111111111111111111111': 'Solana System Program',
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: 'SPL Token Program',
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: 'Associated Token Account Program',
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: 'Jupiter Aggregator v6',
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': 'Raydium AMM v4',
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: 'Orca Whirlpools',
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: 'Raydium Concentrated Liquidity',
  pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA: 'Pump.fun AMM',
  '6EF8vrectN9o7Bf1TVDDBhOrphggWBvRHfWkwnuSYYwY': 'Pump.fun Router',
  metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s: 'Metaplex Token Metadata',
  PwDiXFxQsGra4sZTT8QUoySyGSwiZC2oNNU1P9qgCA2: 'Metaplex Bubblegum (cNFT)',
  '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin': 'Serum DEX v3',
  DLockwTEAtku1bQFKyA9zcJaxiNkLeiSDExSojRV8fE: 'Streamflow Token Lock',
  Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB: 'Merkle Stream (Streamflow)',
  FLUXubRmkEi2q6K3Y9kBPg9248ggaZVsoSFhtJHSrm1X: 'FluxBeam',
  '39hzFYp63ACdUggKvMoDweKSSvpKnbTjjrCThMTn6VKK': 'Sanctum Infinity',
  stake9vCSOQ9eqhmRTFowZ4yHw8qYh7MyZjcLmujDhpbS: 'Sanctum Stake Pool',
  DdTxyoZilbKZnsUsg44Lin3UcyTt5KGEKJSpxBxSYWJc: 'Tensor Marketplace',
  '5X4evRqv8fdBeah3FmXHSQ432om1doNKAsdzJ9obWjfn': 'Tensor Curation',
  M2mx93Ek1vCorMLZv5Ni9BxrABUayupdwA3bsyZYUVW: 'Magic Eden (Audience)',
  Wn5u6NqrswWhDMDHUEm5UutDjuNeMMwfDaS7emjenae: 'Magic Eden V2',
  '6mVBEcPgNdufrNcKM2TkGxPjrcUFgbnuBoNT9ydLKYs6': 'OpenBook V2',
  srmqPvymJeFKQ4zGQed1GFppgkRHL9kaELCbyksJtPX: 'OpenBook (Serum) v3',
};

const LAMPORTS_PER_SOL = 1_000_000_000;

function short(address) {
  if (!address || address.length <= 8) return address;
  return address.slice(0, 4) + '…' + address.slice(-4);
}

function lamportsToSol(lamports) {
  return lamports / LAMPORTS_PER_SOL;
}

function fmtSol(lamports) {
  const sol = lamportsToSol(Math.abs(lamports));
  return sol.toLocaleString('en-US', { maximumFractionDigits: 9 }) + ' SOL';
}

function programName(pubkey) {
  return KNOWN_PROGRAMS[pubkey] || short(pubkey);
}

/**
 * @param {object} tx - result of getTransaction(...)
 * @returns {object} parsed summary
 */
function parseTransaction(tx) {
  if (!tx) throw new Error('Transaction not found on chain');

  const message = tx.transaction.message;
  const accountKeys = (message.accountKeys || []).map(a =>
    typeof a === 'string' ? a : a.pubkey
  );
  const meta = tx.meta;

  // --- Overview -----------------------------------------------------------
  const signers = message.accountKeys
    .map((a, i) => ({ pubkey: typeof a === 'string' ? a : a.pubkey, signer: a.signer }))
    .filter(a => a.signer)
    .map(a => a.pubkey);

  const succeeded = !meta.err;
  const fee = meta.fee || 0;

  // Programs invoked (top-level + inner), de-duplicated, in order seen.
  const programsSeen = [];
  const pushProgram = pk => {
    if (!programsSeen.includes(pk)) programsSeen.push(pk);
  };
  for (const ix of message.instructions || []) pushProgram(ix.programIdIndex);
  for (const inner of meta.innerInstructions || [])
    for (const ix of inner.instructions || []) pushProgram(ix.programIdIndex);
  const programsInvoked = programsSeen.map(idx => {
    const pk = accountKeys[idx];
    return { pubkey: pk, name: programName(pk), known: !!KNOWN_PROGRAMS[pk] };
  });

  // --- Native SOL balance changes -----------------------------------------
  const pre = meta.preBalances || [];
  const post = meta.postBalances || [];
  const solChanges = accountKeys
    .map((pk, i) => ({
      pubkey: pk,
      deltaLamports: (post[i] ?? 0) - (pre[i] ?? 0),
    }))
    .filter(c => c.deltaLamports !== 0)
    .sort((a, b) => Math.abs(b.deltaLamports) - Math.abs(a.deltaLamports))
    .map(c => ({ ...c, delta: c.deltaLamports }));

  // --- SPL token transfers -------------------------------------------------
  // Reconstruct net token movements from pre/post token balances.
  const tokenDeltas = new Map(); // mint+owner -> {mint, owner, delta, decimals}
  const trackBalance = (bal, sign) => {
    if (!bal) return;
    const key = bal.mint + '|' + bal.owner;
    const cur =
      tokenDeltas.get(key) ||
      { mint: bal.mint, owner: bal.owner, delta: 0,
        decimals: bal.uiTokenAmount ? bal.uiTokenAmount.decimals : null };
    cur.delta += sign * Number(bal.uiTokenAmount ? bal.uiTokenAmount.amount : 0);
    tokenDeltas.set(key, cur);
  };
  for (const b of meta.preTokenBalances || []) trackBalance(b, -1);
  for (const b of meta.postTokenBalances || []) trackBalance(b, +1);

  const tokenTransfers = [...tokenDeltas.values()]
    .filter(t => t.delta !== 0 && t.owner)
    .map(t => ({
      mint: t.mint,
      owner: t.owner,
      amountRaw: t.delta.toString(),
      decimals: t.decimals,
    }));

  // Group into swap-like pairs when two opposite deltas of the same mint exist
  // across different owners is already covered by owner-level rows above.

  // --- Narrative ------------------------------------------------------------
  const lines = [];
  const mainSigner = signers[0] || accountKeys[0];

  if (!succeeded) {
    lines.push(`❌ Transaction FAILED: ${JSON.stringify(meta.err)}`);
  } else {
    lines.push('✅ Transaction succeeded.');
  }
  lines.push(
    `👤 Signed by ${short(mainSigner)}, paying ${fmtSol(fee)} in fees.`
  );

  const biggest = solChanges.find(c => Math.abs(c.deltaLamports) > 5000);
  if (biggest) {
    const dir = biggest.deltaLamports > 0 ? 'received' : 'sent';
    const who = signers.includes(biggest.pubkey) ? 'the signer' : short(biggest.pubkey);
    lines.push(`💰 ${short(biggest.pubkey)} ${dir} ${fmtSol(biggest.deltaLamports)}.`);
  }

  const knownNames = programsInvoked.filter(p => p.known).map(p => p.name);
  if (knownNames.length) {
    lines.push(`🧩 Interacted with: ${[...new Set(knownNames)].join(', ')}.`);
  }

  if (tokenTransfers.length >= 2) {
    lines.push(
      `🔁 ${tokenTransfers.length} token balance movements detected — likely a swap or transfer set.`
    );
  } else if (tokenTransfers.length === 1) {
    lines.push('🔁 One SPL token balance changed.');
  }

  return {
    signature: tx.transaction.signatures?.[0],
    slot: tx.slot,
    blockTime: tx.blockTime,
    succeeded,
    fee,
    signers,
    programsInvoked,
    solChanges: solChanges.map(c => ({ ...c, human: fmtSol(c.deltaLamports) })),
    tokenTransfers,
    narrative: lines.join('\n'),
  };
}

module.exports = { parseTransaction, KNOWN_PROGRAMS, lamportsToSol, fmtSol };
