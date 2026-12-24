// rpc.js — Solana JSON-RPC wrapper layer (browser + Node.js compatible, tx v1 ready)

export const PROGRAM_IDS = {
  SYSTEM: '11111111111111111111111111111111',
  TOKEN: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  TOKEN_2022: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
  COMPUTE_BUDGET: 'ComputeBudget111111111111111111111111111111',
  ATA: 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
  JUPITER_V6: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
  MEMO: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',
};

export const PROGRAM_LABELS = {
  [PROGRAM_IDS.SYSTEM]: 'System Program',
  [PROGRAM_IDS.TOKEN]: 'SPL Token',
  [PROGRAM_IDS.TOKEN_2022]: 'Token-2022',
  [PROGRAM_IDS.COMPUTE_BUDGET]: 'Compute Budget',
  [PROGRAM_IDS.ATA]: 'Associated Token',
  [PROGRAM_IDS.JUPITER_V6]: 'Jupiter v6',
  [PROGRAM_IDS.MEMO]: 'SPL Memo',
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': 'Raydium AMM',
  'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc': 'Orca Whirlpool',
  'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo': 'Meteora DLMM',
};

export const DEFAULT_RPCS = [
  { id: 'publicnode', label: 'PublicNode Mainnet', cluster: 'mainnet', url: 'https://solana-rpc.publicnode.com' },
  { id: 'devnet', label: 'Solana Devnet', cluster: 'devnet', url: 'https://api.devnet.solana.com' },
  { id: 'testnet', label: 'Solana Testnet', cluster: 'testnet', url: 'https://api.testnet.solana.com' },
  { id: 'mainnet-official', label: 'Solana Public Mainnet', cluster: 'mainnet', url: 'https://api.mainnet-beta.solana.com' },
];

export const KNOWN_MINTS = [
  { label: 'USDC (Mainnet)', address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', cluster: 'mainnet' },
  { label: 'PYUSD (Token-2022)', address: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo', cluster: 'mainnet' },
  { label: 'JUP (Mainnet)', address: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', cluster: 'mainnet' },
  { label: 'BONK (Mainnet)', address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', cluster: 'mainnet' },
];

export const LAMPORTS_PER_SOL = 1_000_000_000;
export const ATA_RENT_LAMPORTS = 2_039_280; // standard 165-byte SPL token account rent-exempt minimum

let reqCounter = 1;

export async function rpc_call(url, method, params = [], timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: reqCounter++, method, params }),
      signal: controller.signal,
    });
    const latencyMs = +(performance.now() - t0).toFixed(1);
    const raw = await res.text();
    let payload = null;
    try {
      payload = JSON.parse(raw);
    } catch {
      return { ok: false, httpStatus: res.status, latencyMs, error: `Non-JSON response (HTTP ${res.status})` };
    }
    if (!res.ok || payload?.error) {
      const msg = payload?.error?.message || `HTTP ${res.status}`;
      const code = payload?.error?.code ?? res.status;
      return { ok: false, httpStatus: res.status, latencyMs, code, error: msg };
    }
    return { ok: true, httpStatus: res.status, latencyMs, result: payload.result };
  } catch (err) {
    const latencyMs = +(performance.now() - t0).toFixed(1);
    const reason = err?.name === 'AbortError' ? `Timeout (${timeoutMs}ms)` : (err?.message || String(err));
    return { ok: false, httpStatus: 0, latencyMs, error: reason };
  } finally {
    clearTimeout(timer);
  }
}

export function percentile(sortedNums, p) {
  if (!sortedNums.length) return 0;
  const idx = Math.min(sortedNums.length - 1, Math.max(0, Math.ceil((p / 100) * sortedNums.length) - 1));
  return sortedNums[idx];
}

export async function rpc_probe(endpoint, rounds = 4) {
  const latencies = [];
  let lastSlot = null;
  let version = null;
  let blockhashOk = false;
  let failures = 0;
  let lastError = null;
  let lastHttp = 0;

  // Probe version once
  const verRes = await rpc_call(endpoint.url, 'getVersion', [], 5500);
  if (verRes.ok) {
    version = verRes.result?.['solana-core'] || 'unknown';
  }

  for (let i = 0; i < rounds; i++) {
    const r = await rpc_call(endpoint.url, 'getSlot', [{ commitment: 'confirmed' }], 5500);
    lastHttp = r.httpStatus;
    if (r.ok) {
      latencies.push(r.latencyMs);
      lastSlot = r.result;
    } else {
      failures++;
      lastError = `${r.code ?? r.httpStatus}: ${r.error}`;
    }
  }

  if (latencies.length > 0) {
    const bh = await rpc_call(endpoint.url, 'getLatestBlockhash', [{ commitment: 'confirmed' }], 5500);
    blockhashOk = bh.ok;
    if (bh.ok) latencies.push(bh.latencyMs);
  }

  const sorted = [...latencies].sort((a, b) => a - b);
  return {
    ...endpoint,
    ok: latencies.length > 0,
    samples: latencies,
    p50: sorted.length ? +percentile(sorted, 50).toFixed(1) : null,
    p95: sorted.length ? +percentile(sorted, 95).toFixed(1) : null,
    min: sorted.length ? +sorted[0].toFixed(1) : null,
    slot: lastSlot,
    version,
    blockhashOk,
    failures,
    httpStatus: lastHttp,
    error: lastError,
  };
}

export async function net_radar_fetch(url) {
  const hotAccounts = [PROGRAM_IDS.JUPITER_V6, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'];
  const [perfRes, feeHotRes, feeGlobalRes, epochRes, verRes] = await Promise.all([
    rpc_call(url, 'getRecentPerformanceSamples', [20]),
    rpc_call(url, 'getRecentPrioritizationFees', [hotAccounts]),
    rpc_call(url, 'getRecentPrioritizationFees', []),
    rpc_call(url, 'getEpochInfo', []),
    rpc_call(url, 'getVersion', []),
  ]);

  const samples = (perfRes.ok && Array.isArray(perfRes.result) ? perfRes.result : [])
    .map((s) => {
      const secs = s.samplePeriodSecs || 60;
      const totalTps = Math.round((s.numTransactions || 0) / secs);
      const nonVoteTps = Math.round((s.numNonVoteTransactions ?? s.numTransactions ?? 0) / secs);
      const slotMs = s.numSlots ? Math.round((secs * 1000) / s.numSlots) : 400;
      return { slot: s.slot, totalTps, nonVoteTps, slotMs, secs };
    })
    .reverse();

  const hotList = (feeHotRes.ok && Array.isArray(feeHotRes.result) ? feeHotRes.result : [])
    .map((f) => f.prioritizationFee)
    .filter((v) => typeof v === 'number');
  const globalList = (feeGlobalRes.ok && Array.isArray(feeGlobalRes.result) ? feeGlobalRes.result : [])
    .map((f) => f.prioritizationFee)
    .filter((v) => typeof v === 'number');
  const feeRes = hotList.some((v) => v > 0) ? feeHotRes : feeGlobalRes;
  const rawFees = hotList.some((v) => v > 0) ? hotList : globalList;
  const feeScope = hotList.some((v) => v > 0) ? 'hot accounts (Jupiter/USDC)' : 'global slots';
  const sortedFees = [...rawFees].sort((a, b) => a - b);
  const nonZeroFees = sortedFees.filter((v) => v > 0);
  const activePool = nonZeroFees.length >= 4 ? nonZeroFees : sortedFees;

  const feeTiers = {
    scope: feeScope,
    sampleCount: rawFees.length,
    zeroSharePct: rawFees.length ? Math.round(((rawFees.length - nonZeroFees.length) / rawFees.length) * 100) : 0,
    economy: percentile(activePool, 25),
    standard: percentile(activePool, 50),
    fast: percentile(activePool, 75),
    turbo: percentile(activePool, 95),
    max: sortedFees.length ? sortedFees[sortedFees.length - 1] : 0,
  };

  return {
    ok: perfRes.ok || feeRes.ok,
    error: !perfRes.ok ? perfRes.error : (!feeRes.ok ? feeRes.error : null),
    samples,
    feeTiers,
    epoch: epochRes.ok ? epochRes.result : null,
    version: verRes.ok ? verRes.result?.['solana-core'] : null,
    latencyMs: perfRes.latencyMs,
  };
}

export async function latest_tx_sig(url, address = PROGRAM_IDS.JUPITER_V6) {
  const res = await rpc_call(url, 'getSignaturesForAddress', [address, { limit: 5 }]);
  if (!res.ok || !Array.isArray(res.result) || !res.result.length) {
    return { ok: false, error: res.error || 'No recent signatures found' };
  }
  const clean = res.result.find((s) => !s.err) || res.result[0];
  return { ok: true, signature: clean.signature, slot: clean.slot, blockTime: clean.blockTime };
}

export async function tx_profile(url, signature) {
  // Always request maxSupportedTransactionVersion: 1 for Agave 4.x v1 transactions
  let res = await rpc_call(url, 'getTransaction', [
    signature.trim(),
    { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' },
  ]);
  if (!res.ok && String(res.error || '').toLowerCase().includes('version')) {
    res = await rpc_call(url, 'getTransaction', [
      signature.trim(),
      { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' },
    ]);
  }
  if (!res.ok) return { ok: false, error: res.error, code: res.code };
  if (!res.result) return { ok: false, error: 'Transaction not found on this cluster/RPC' };

  const tx = res.result;
  const meta = tx.meta || {};
  const msg = tx.transaction?.message || {};
  const keys = (msg.accountKeys || []).map((k) => (typeof k === 'string' ? { pubkey: k, signer: false, writable: false } : k));
  const signersCount = keys.filter((k) => k.signer).length || 1;
  const baseFeeLamports = signersCount * 5000;
  const totalFeeLamports = meta.fee || 0;
  const priorityFeeLamports = Math.max(0, totalFeeLamports - baseFeeLamports);
  const cuConsumed = meta.computeUnitsConsumed ?? 0;
  const costUnits = meta.costUnits ?? null;
  const effectiveMicroLamportsPerCu = cuConsumed > 0 ? Math.round((priorityFeeLamports * 1_000_000) / cuConsumed) : 0;

  // SOL diffs
  const preBals = meta.preBalances || [];
  const postBals = meta.postBalances || [];
  const solDiffs = keys
    .map((k, idx) => {
      const diff = (postBals[idx] ?? 0) - (preBals[idx] ?? 0);
      return { pubkey: k.pubkey, signer: !!k.signer, diffLamports: diff, diffSol: diff / LAMPORTS_PER_SOL };
    })
    .filter((d) => d.diffLamports !== 0)
    .sort((a, b) => Math.abs(b.diffLamports) - Math.abs(a.diffLamports));

  // SPL Token diffs
  const tokenMap = new Map();
  for (const b of meta.preTokenBalances || []) {
    const id = `${b.accountIndex}:${b.mint}`;
    tokenMap.set(id, {
      owner: b.owner || keys[b.accountIndex]?.pubkey || 'unknown',
      mint: b.mint,
      pre: Number(b.uiTokenAmount?.uiAmountString ?? b.uiTokenAmount?.uiAmount ?? 0),
      post: 0,
    });
  }
  for (const b of meta.postTokenBalances || []) {
    const id = `${b.accountIndex}:${b.mint}`;
    const existing = tokenMap.get(id) || {
      owner: b.owner || keys[b.accountIndex]?.pubkey || 'unknown',
      mint: b.mint,
      pre: 0,
      post: 0,
    };
    existing.post = Number(b.uiTokenAmount?.uiAmountString ?? b.uiTokenAmount?.uiAmount ?? 0);
    tokenMap.set(id, existing);
  }
  const tokenDiffs = [...tokenMap.values()]
    .map((t) => ({ ...t, diff: +(t.post - t.pre).toFixed(6) }))
    .filter((t) => t.diff !== 0);

  // Top-level instructions + inner CPI count
  const innerByIdx = new Map();
  for (const group of meta.innerInstructions || []) {
    innerByIdx.set(group.index, group.instructions?.length || 0);
  }
  const instructions = (msg.instructions || []).map((ix, idx) => {
    const pid = ix.programId || 'unknown';
    const parsedType = ix.parsed?.type || (ix.data ? `raw (${ix.data.length}b)` : 'compiled');
    return {
      index: idx,
      programId: pid,
      programName: PROGRAM_LABELS[pid] || ix.program || shortAddr(pid),
      action: parsedType,
      cpiCount: innerByIdx.get(idx) || 0,
    };
  });

  return {
    ok: true,
    latencyMs: res.latencyMs,
    signature,
    slot: tx.slot,
    blockTime: tx.blockTime,
    version: tx.version ?? 'legacy',
    altCount: (msg.addressTableLookups || []).length,
    success: meta.err === null,
    err: meta.err,
    totalFeeLamports,
    baseFeeLamports,
    priorityFeeLamports,
    cuConsumed,
    costUnits,
    effectiveMicroLamportsPerCu,
    solDiffs: solDiffs.slice(0, 12),
    tokenDiffs: tokenDiffs.slice(0, 12),
    instructions,
    logs: (meta.logMessages || []).slice(0, 80),
    totalLogs: (meta.logMessages || []).length,
  };
}

export async function wallet_audit(url, ownerPubkey) {
  const addr = ownerPubkey.trim();
  const [balRes, infoRes, sigRes, splRes, t22Res] = await Promise.all([
    rpc_call(url, 'getBalance', [addr]),
    rpc_call(url, 'getAccountInfo', [addr, { encoding: 'jsonParsed' }]),
    rpc_call(url, 'getSignaturesForAddress', [addr, { limit: 10 }]),
    rpc_call(url, 'getTokenAccountsByOwner', [addr, { programId: PROGRAM_IDS.TOKEN }, { encoding: 'jsonParsed' }]),
    rpc_call(url, 'getTokenAccountsByOwner', [addr, { programId: PROGRAM_IDS.TOKEN_2022 }, { encoding: 'jsonParsed' }]),
  ]);

  if (!balRes.ok && !infoRes.ok) {
    return { ok: false, error: balRes.error || infoRes.error };
  }

  const tokenScanBlocked = !splRes.ok && (splRes.code === -32602 || splRes.httpStatus === 403 || splRes.httpStatus === 429);
  const rawAccounts = [
    ...(splRes.ok && Array.isArray(splRes.result?.value) ? splRes.result.value.map((v) => ({ ...v, program: 'SPL Token' })) : []),
    ...(t22Res.ok && Array.isArray(t22Res.result?.value) ? t22Res.result.value.map((v) => ({ ...v, program: 'Token-2022' })) : []),
  ];

  const delegated = [];
  const foreignCloseAuth = [];
  const emptyAccounts = [];
  const activeTokens = [];
  let reclaimableLamports = 0;

  for (const item of rawAccounts) {
    const info = item.account?.data?.parsed?.info;
    if (!info) continue;
    const lamports = item.account?.lamports || ATA_RENT_LAMPORTS;
    const uiAmt = Number(info.tokenAmount?.uiAmount ?? 0);
    const rec = {
      pubkey: item.pubkey,
      mint: info.mint,
      program: item.program,
      amount: uiAmt,
      decimals: info.tokenAmount?.decimals ?? 0,
      state: info.state || 'initialized',
      delegate: info.delegate || null,
      delegatedAmount: Number(info.delegatedAmount?.uiAmount ?? 0),
      closeAuthority: info.closeAuthority || null,
      lamports,
    };

    if (rec.delegate && rec.delegatedAmount > 0) delegated.push(rec);
    if (rec.closeAuthority && rec.closeAuthority !== addr) foreignCloseAuth.push(rec);
    if (uiAmt === 0 && rec.state !== 'frozen') {
      emptyAccounts.push(rec);
      reclaimableLamports += lamports;
    } else if (uiAmt > 0) {
      activeTokens.push(rec);
    }
  }

  const solBalance = (balRes.ok ? balRes.result?.value || 0 : 0) / LAMPORTS_PER_SOL;
  const recentTxs = sigRes.ok && Array.isArray(sigRes.result) ? sigRes.result : [];
  const failedTxs = recentTxs.filter((s) => s.err !== null).length;

  return {
    ok: true,
    address: addr,
    solBalance,
    accountOwner: infoRes.ok ? infoRes.result?.value?.owner || PROGRAM_IDS.SYSTEM : null,
    executable: !!(infoRes.ok && infoRes.result?.value?.executable),
    tokenScanBlocked,
    tokenScanError: tokenScanBlocked ? splRes.error : null,
    totalTokenAccounts: rawAccounts.length,
    activeTokens: activeTokens.slice(0, 25),
    emptyCount: emptyAccounts.length,
    reclaimableSol: +(reclaimableLamports / LAMPORTS_PER_SOL).toFixed(6),
    delegated,
    foreignCloseAuth,
    recentTxs,
    failedRecentTxs: failedTxs,
  };
}

export async function mint_inspect(url, mintPubkey) {
  const addr = mintPubkey.trim();
  const res = await rpc_call(url, 'getAccountInfo', [addr, { encoding: 'jsonParsed' }]);
  if (!res.ok) return { ok: false, error: res.error };
  const val = res.result?.value;
  if (!val) return { ok: false, error: 'Mint account not found on this cluster' };
  const parsed = val.data?.parsed;
  if (!parsed || parsed.type !== 'mint') {
    return { ok: false, error: `Account is not a parsed SPL/Token-2022 mint (type: ${parsed?.type || 'raw'})` };
  }
  const info = parsed.info || {};
  const extensions = Array.isArray(info.extensions) ? info.extensions : [];
  const risks = [];
  if (info.mintAuthority) risks.push({ level: 'warn', text: `Active Mint Authority (${shortAddr(info.mintAuthority)}) — supply can be inflated` });
  else risks.push({ level: 'ok', text: 'Mint Authority revoked (fixed supply)' });

  if (info.freezeAuthority) risks.push({ level: 'warn', text: `Active Freeze Authority (${shortAddr(info.freezeAuthority)}) — holder accounts can be frozen` });
  else risks.push({ level: 'ok', text: 'Freeze Authority revoked' });

  for (const ext of extensions) {
    if (ext.extension === 'permanentDelegate') {
      risks.push({ level: 'high', text: `Token-2022 Permanent Delegate enabled (${shortAddr(ext.state?.delegate || '')})` });
    } else if (ext.extension === 'transferFeeConfig') {
      const bps = ext.state?.newerTransferFee?.transferFeeBasisPoints ?? 0;
      risks.push({ level: bps > 0 ? 'warn' : 'ok', text: `Token-2022 Transfer Fee extension (${bps / 100}%)` });
    } else if (ext.extension === 'defaultAccountState') {
      risks.push({ level: ext.state?.accountState === 'frozen' ? 'high' : 'ok', text: `Default Account State: ${ext.state?.accountState}` });
    }
  }

  const supplyUi = info.decimals ? Number(info.supply) / 10 ** info.decimals : Number(info.supply);
  return {
    ok: true,
    address: addr,
    program: val.owner === PROGRAM_IDS.TOKEN_2022 ? 'Token-2022' : 'SPL Token',
    decimals: info.decimals,
    supplyRaw: info.supply,
    supplyUi,
    mintAuthority: info.mintAuthority || null,
    freezeAuthority: info.freezeAuthority || null,
    extensions: extensions.map((e) => e.extension),
    risks,
  };
}

export function shortAddr(s, n = 5) {
  if (!s || s.length <= n * 2 + 3) return s || '';
  return `${s.slice(0, n)}...${s.slice(-n)}`;
}

export const SWAP_PAIRS = {
  'SOL-USDC': {
    label: 'SOL -> USDC',
    inSymbol: 'SOL',
    outSymbol: 'USDC',
    inMint: 'So11111111111111111111111111111111111111112',
    outMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    inDecimals: 9,
    outDecimals: 6,
  },
  'USDC-SOL': {
    label: 'USDC -> SOL',
    inSymbol: 'USDC',
    outSymbol: 'SOL',
    inMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    outMint: 'So11111111111111111111111111111111111111112',
    inDecimals: 6,
    outDecimals: 9,
  },
  'SOL-JUP': {
    label: 'SOL -> JUP',
    inSymbol: 'SOL',
    outSymbol: 'JUP',
    inMint: 'So11111111111111111111111111111111111111112',
    outMint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    inDecimals: 9,
    outDecimals: 6,
  },
  'SOL-BONK': {
    label: 'SOL -> BONK',
    inSymbol: 'SOL',
    outSymbol: 'BONK',
    inMint: 'So11111111111111111111111111111111111111112',
    outMint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    inDecimals: 9,
    outDecimals: 5,
  },
};

export function spread_bps(a, b) {
  if (!a || !b) return 0;
  const base = Math.min(a, b);
  if (base <= 0) return 0;
  return +(((a - b) / base) * 10_000).toFixed(2);
}

async function fetch_json_timed(url, timeoutMs = 8500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = performance.now();
  try {
    const res = await fetch(url, { signal: controller.signal });
    const latencyMs = +(performance.now() - t0).toFixed(1);
    const data = await res.json();
    if (!res.ok) return { ok: false, latencyMs, error: `HTTP ${res.status}` };
    return { ok: true, latencyMs, data };
  } catch (err) {
    return { ok: false, latencyMs: +(performance.now() - t0).toFixed(1), error: err?.message || String(err) };
  } finally {
    clearTimeout(timer);
  }
}

export async function dex_route_compare(pairKey = 'SOL-USDC', amountUi = 10, priorityMicroLamports = 10_000) {
  const pair = SWAP_PAIRS[pairKey] || SWAP_PAIRS['SOL-USDC'];
  const rawAmt = Math.max(1, Math.round(Number(amountUi) * 10 ** pair.inDecimals));
  const jupUrl = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${pair.inMint}&outputMint=${pair.outMint}&amount=${rawAmt}&slippageBps=50`;
  const rayUrl = `https://transaction-v1.raydium.io/compute/swap-base-in?inputMint=${pair.inMint}&outputMint=${pair.outMint}&amount=${rawAmt}&slippageBps=50&txVersion=V0`;
  const priceUrl = `https://lite-api.jup.ag/price/v3?ids=So11111111111111111111111111111111111111112,${pair.inMint},${pair.outMint}`;

  const [jupRes, rayRes, priceRes] = await Promise.all([
    fetch_json_timed(jupUrl),
    fetch_json_timed(rayUrl),
    fetch_json_timed(priceUrl),
  ]);

  const prices = priceRes.ok ? priceRes.data : {};
  const solUsd = Number(prices?.['So11111111111111111111111111111111111111112']?.usdPrice || 0);
  const outUsd = Number(prices?.[pair.outMint]?.usdPrice || (pair.outSymbol === 'USDC' ? 1 : 0));

  const jupOut = jupRes.ok && jupRes.data?.outAmount ? Number(jupRes.data.outAmount) / 10 ** pair.outDecimals : null;
  const jupHops = jupRes.ok && Array.isArray(jupRes.data?.routePlan)
    ? jupRes.data.routePlan.map((r) => r.swapInfo?.label || 'AMM').filter(Boolean)
    : [];

  const rayData = rayRes.ok && rayRes.data?.success !== false ? rayRes.data?.data : null;
  const rayOut = rayData?.outputAmount ? Number(rayData.outputAmount) / 10 ** pair.outDecimals : null;
  const rayHops = Array.isArray(rayData?.routePlan) ? rayData.routePlan.length : 0;

  const bpsDiff = jupOut && rayOut ? spread_bps(jupOut, rayOut) : null;
  const winner = jupOut && rayOut ? (jupOut >= rayOut ? 'Jupiter v1' : 'Raydium v1') : (jupOut ? 'Jupiter v1' : (rayOut ? 'Raydium v1' : 'None'));
  const deltaOut = jupOut && rayOut ? Math.abs(jupOut - rayOut) : 0;
  const deltaUsd = outUsd ? +(deltaOut * outUsd).toFixed(4) : null;

  // Network fee estimate for a 200k CU swap with calibrated P75 priority fee
  const estCu = 200_000;
  const feeLamports = 5000 + Math.round((estCu * priorityMicroLamports) / 1_000_000);
  const feeSol = feeLamports / LAMPORTS_PER_SOL;
  const feeUsd = solUsd ? +(feeSol * solUsd).toFixed(5) : null;

  return {
    ok: !!(jupOut || rayOut),
    pair,
    amountUi: Number(amountUi),
    solUsd,
    outUsd,
    jupiter: {
      ok: !!jupOut,
      outUi: jupOut,
      priceImpactPct: jupRes.ok ? Number(jupRes.data?.priceImpactPct || 0) : null,
      hops: jupHops,
      slot: jupRes.ok ? jupRes.data?.contextSlot : null,
      latencyMs: jupRes.latencyMs,
      error: jupRes.ok ? null : jupRes.error,
    },
    raydium: {
      ok: !!rayOut,
      outUi: rayOut,
      priceImpactPct: rayData ? Number(rayData.priceImpactPct || 0) : null,
      hopCount: rayHops,
      swapType: rayData?.swapType || null,
      latencyMs: rayRes.latencyMs,
      error: rayOut ? null : (rayRes.error || rayRes.data?.msg || 'No route'),
    },
    winner,
    bpsDiff,
    deltaOut,
    deltaUsd,
    networkFee: { estCu, priorityMicroLamports, feeLamports, feeSol, feeUsd },
  };
}

export async function tx_fetch_base64(url, signature) {
  const res = await rpc_call(url, 'getTransaction', [
    signature.trim(),
    { encoding: 'base64', maxSupportedTransactionVersion: 1, commitment: 'confirmed' },
  ]);
  if (!res.ok) return { ok: false, error: res.error };
  const b64 = res.result?.transaction?.[0];
  if (!b64) return { ok: false, error: 'Base64 transaction payload unavailable' };
  return {
    ok: true,
    base64: b64,
    actualCu: res.result?.meta?.computeUnitsConsumed ?? null,
    actualCostUnits: res.result?.meta?.costUnits ?? null,
    slot: res.result?.slot,
  };
}

export async function tx_simulate(url, base64Tx) {
  const res = await rpc_call(url, 'simulateTransaction', [
    base64Tx.trim(),
    {
      encoding: 'base64',
      sigVerify: false,
      replaceRecentBlockhash: true,
      commitment: 'processed',
    },
  ]);
  if (!res.ok) return { ok: false, error: res.error };
  const val = res.result?.value || {};
  return {
    ok: true,
    latencyMs: res.latencyMs,
    slot: res.result?.context?.slot ?? null,
    err: val.err ?? null,
    unitsConsumed: val.unitsConsumed ?? 0,
    logs: (val.logs || []).slice(0, 60),
    totalLogs: (val.logs || []).length,
  };
}
