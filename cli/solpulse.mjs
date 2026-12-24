#!/usr/bin/env node
// cli/solpulse.mjs — Zero-dependency Solana RPC Benchmark, v1 Tx Profiler & Security CLI
import {
  DEFAULT_RPCS,
  rpc_probe,
  net_radar_fetch,
  latest_tx_sig,
  tx_profile,
  wallet_audit,
  mint_inspect,
  dex_route_compare,
  shortAddr,
} from '../rpc.js';

const DEFAULT_CLI_RPC = process.env.SOLPULSE_RPC || 'https://api.mainnet-beta.solana.com';
const FALLBACK_RPC = 'https://solana-rpc.publicnode.com';

function parseArgs(argv) {
  const args = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[k] = next;
        i++;
      } else {
        flags[k] = true;
      }
    } else {
      args.push(a);
    }
  }
  return { cmd: args[0] || 'help', rest: args.slice(1), flags };
}

function pad(s, n) {
  const str = String(s ?? '');
  return str.length >= n ? str.slice(0, n) : str + ' '.repeat(n - str.length);
}

async function cmdBench(flags) {
  const rounds = Number(flags.rounds || 4);
  const targets = [...DEFAULT_RPCS];
  if (flags.rpc) {
    targets.unshift({ id: 'custom', label: 'Custom RPC', cluster: 'custom', url: flags.rpc });
  }
  console.log(`\nSolPulse RPC Benchmark (${rounds} rounds per endpoint)\n`);
  const results = await Promise.all(targets.map((ep) => rpc_probe(ep, rounds)));

  // Compute slot drift per cluster
  const maxSlotByCluster = {};
  for (const r of results) {
    if (r.ok && typeof r.slot === 'number') {
      maxSlotByCluster[r.cluster] = Math.max(maxSlotByCluster[r.cluster] || 0, r.slot);
    }
  }

  console.log(`${pad('ENDPOINT', 24)} ${pad('STATUS', 10)} ${pad('P50', 9)} ${pad('P95', 9)} ${pad('SLOT', 12)} ${pad('DRIFT', 7)} VERSION`);
  console.log('-'.repeat(84));
  for (const r of results) {
    const drift = r.ok && typeof r.slot === 'number' ? maxSlotByCluster[r.cluster] - r.slot : '-';
    const st = r.ok ? (r.failures ? `OK(${r.failures}err)` : 'OK') : `ERR(${r.httpStatus})`;
    console.log(
      `${pad(r.label, 24)} ${pad(st, 10)} ${pad(r.p50 != null ? r.p50 + 'ms' : '-', 9)} ${pad(r.p95 != null ? r.p95 + 'ms' : '-', 9)} ${pad(r.slot ?? '-', 12)} ${pad(drift, 7)} ${r.version || r.error || '-'}`
    );
  }
  if (flags.json) console.log('\n' + JSON.stringify(results, null, 2));
}

async function cmdFees(flags) {
  const url = flags.rpc || FALLBACK_RPC;
  const data = await net_radar_fetch(url);
  if (!data.ok) {
    console.error('Error:', data.error);
    process.exit(1);
  }
  const latest = data.samples[data.samples.length - 1];
  console.log(`\nSolPulse Network & Priority Fee Radar (${url})`);
  console.log(`Solana Core: ${data.version || '-'} | Epoch: ${data.epoch?.epoch ?? '-'} | Latest TPS: ${latest?.totalTps ?? '-'} (${latest?.slotMs ?? '-'} ms/slot)`);
  console.log(`\nPriority Fee Tiers (microLamports / CU across ${data.feeTiers.sampleCount} recent slots):`);
  console.log(`  Economy  (P25): ${data.feeTiers.economy.toLocaleString('en-US')}`);
  console.log(`  Standard (P50): ${data.feeTiers.standard.toLocaleString('en-US')}`);
  console.log(`  Fast     (P75): ${data.feeTiers.fast.toLocaleString('en-US')}`);
  console.log(`  Turbo    (P95): ${data.feeTiers.turbo.toLocaleString('en-US')}`);
  console.log(`  Peak     (Max): ${data.feeTiers.max.toLocaleString('en-US')}`);
  console.log(`\nCopy-paste ComputeBudget snippet:`);
  console.log(`  ComputeBudgetProgram.setComputeUnitPrice({ microLamports: ${data.feeTiers.fast || 10000} })`);
}

async function cmdTx(rest, flags) {
  const url = flags.rpc || FALLBACK_RPC;
  let sig = rest[0];
  if (!sig || sig === 'latest') {
    const latest = await latest_tx_sig(url);
    if (!latest.ok) {
      console.error('Failed to fetch live tx:', latest.error);
      process.exit(1);
    }
    sig = latest.signature;
    console.log(`Fetched live Mainnet tx: ${sig}`);
  }
  const prof = await tx_profile(url, sig);
  if (!prof.ok) {
    console.error('Error:', prof.error);
    process.exit(1);
  }
  console.log(`\nSolPulse Transaction Profiler (v${prof.version})`);
  console.log(`  Signature : ${prof.signature}`);
  console.log(`  Status    : ${prof.success ? 'SUCCESS' : 'FAILED'} | Slot: ${prof.slot} | ALTs: ${prof.altCount}`);
  console.log(`  Compute   : ${prof.cuConsumed.toLocaleString('en-US')} CU${prof.costUnits != null ? ` | Cost Units: ${prof.costUnits.toLocaleString('en-US')}` : ''}`);
  console.log(`  Fees      : ${prof.totalFeeLamports} lamports (base ${prof.baseFeeLamports} + priority ${prof.priorityFeeLamports})`);
  console.log(`  Eff. Rate : ${prof.effectiveMicroLamportsPerCu.toLocaleString('en-US')} microLamports / CU`);
  console.log(`\nInstructions (${prof.instructions.length}):`);
  for (const ix of prof.instructions) {
    console.log(`  #${ix.index} ${pad(ix.programName, 20)} ${pad(ix.action, 22)} CPIs=${ix.cpiCount}`);
  }
  if (prof.tokenDiffs.length) {
    console.log(`\nSPL Token Balance Diffs (${prof.tokenDiffs.length}):`);
    for (const t of prof.tokenDiffs.slice(0, 8)) {
      console.log(`  ${shortAddr(t.owner)} | mint ${shortAddr(t.mint)} | ${t.diff > 0 ? '+' : ''}${t.diff}`);
    }
  }
}

async function cmdAudit(rest, flags) {
  const wallet = rest[0];
  if (!wallet) {
    console.error('Usage: solpulse audit <WALLET_PUBKEY> [--rpc <URL>]');
    process.exit(1);
  }
  // Official mainnet RPC works cleanly from Node.js (no browser Origin header)
  const url = flags.rpc || DEFAULT_CLI_RPC;
  const res = await wallet_audit(url, wallet);
  if (!res.ok) {
    console.error('Error:', res.error);
    process.exit(1);
  }
  console.log(`\nSolPulse Wallet Security & Rent Audit (${url})`);
  console.log(`  Wallet              : ${res.address}`);
  console.log(`  SOL Balance         : ${res.solBalance.toFixed(6)} SOL`);
  console.log(`  Total Token Accts   : ${res.totalTokenAccounts}${res.tokenScanBlocked ? ' (BLOCKED by RPC)' : ''}`);
  console.log(`  Active Holdings     : ${res.activeTokens.length}`);
  console.log(`  Empty ATA Accounts  : ${res.emptyCount} (Reclaimable rent: ${res.reclaimableSol} SOL)`);
  console.log(`  Active Delegates    : ${res.delegated.length} ${res.delegated.length ? '<!> REVIEW APPROVALS' : '(clean)'}`);
  console.log(`  Foreign CloseAuth   : ${res.foreignCloseAuth.length}`);
  console.log(`  Recent Txs Checked  : ${res.recentTxs.length} (${res.failedRecentTxs} failed)`);
  if (res.delegated.length) {
    console.log('\nActive Delegations:');
    for (const d of res.delegated.slice(0, 10)) {
      console.log(`  ATA ${shortAddr(d.pubkey)} | mint ${shortAddr(d.mint)} | delegate ${shortAddr(d.delegate)} | amt ${d.delegatedAmount}`);
    }
  }
  if (res.emptyCount > 0) {
    console.log(`\nReclaim rent via CLI:  spl-token gc`);
  }
}

async function cmdMint(rest, flags) {
  const mint = rest[0] || '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo';
  const url = flags.rpc || FALLBACK_RPC;
  const res = await mint_inspect(url, mint);
  if (!res.ok) {
    console.error('Error:', res.error);
    process.exit(1);
  }
  console.log(`\nSolPulse Token Mint Inspector (${res.program})`);
  console.log(`  Mint       : ${res.address}`);
  console.log(`  Supply     : ${res.supplyUi.toLocaleString('en-US')} (decimals: ${res.decimals})`);
  console.log(`  Extensions : ${res.extensions.length ? res.extensions.join(', ') : 'none'}`);
  console.log(`\nSecurity Checks:`);
  for (const r of res.risks) {
    const tag = r.level === 'high' ? '[HIGH]' : r.level === 'warn' ? '[WARN]' : '[OK]  ';
    console.log(`  ${tag} ${r.text}`);
  }
}

async function cmdRoute(rest, flags) {
  const pair = (flags.pair || 'SOL-USDC').toUpperCase();
  const amount = Number(rest[0] || 10);
  const res = await dex_route_compare(pair, amount, Number(flags.fee || 10715));
  if (!res.ok) {
    console.error('Route quote failed');
    process.exit(1);
  }
  console.log(`\nSolPulse DEX Route Bench (${res.amountUi} ${res.pair.inSymbol} -> ${res.pair.outSymbol} | SOL=$${res.solUsd.toFixed(2)})`);
  console.log(`  Jupiter v1 : ${res.jupiter.ok ? res.jupiter.outUi.toFixed(6) + ' ' + res.pair.outSymbol : 'ERR'} (${res.jupiter.latencyMs}ms | hops: ${res.jupiter.hops.join(' -> ') || '-'})`);
  console.log(`  Raydium v1 : ${res.raydium.ok ? res.raydium.outUi.toFixed(6) + ' ' + res.pair.outSymbol : 'ERR'} (${res.raydium.latencyMs}ms | hops: ${res.raydium.hopCount})`);
  console.log(`  Winner     : ${res.winner} (spread ${res.bpsDiff != null ? (res.bpsDiff >= 0 ? '+' : '') + res.bpsDiff + ' bps' : '-'}${res.deltaUsd != null ? ` / $${res.deltaUsd}` : ''})`);
  console.log(`  Est. TxFee : ${res.networkFee.feeLamports} lamports ($${res.networkFee.feeUsd ?? '-'} at ${res.networkFee.priorityMicroLamports} uLam/CU)`);
}

async function main() {
  const { cmd, rest, flags } = parseArgs(process.argv.slice(2));
  if (cmd === 'bench') return cmdBench(flags);
  if (cmd === 'fees') return cmdFees(flags);
  if (cmd === 'tx') return cmdTx(rest, flags);
  if (cmd === 'audit') return cmdAudit(rest, flags);
  if (cmd === 'mint') return cmdMint(rest, flags);
  if (cmd === 'route') return cmdRoute(rest, flags);

  console.log(`SolPulse CLI — Solana v1 Tx Profiler, RPC Bench, DEX Route Lab & Security Auditor
Usage:
  node cli/solpulse.mjs bench [--rpc <URL>] [--rounds 4] [--json]
  node cli/solpulse.mjs fees  [--rpc <URL>]
  node cli/solpulse.mjs tx    [signature|latest] [--rpc <URL>]
  node cli/solpulse.mjs route [amount] [--pair SOL-USDC|USDC-SOL|SOL-JUP|SOL-BONK]
  node cli/solpulse.mjs audit <WALLET_PUBKEY> [--rpc <URL>]
  node cli/solpulse.mjs mint  <MINT_PUBKEY> [--rpc <URL>]`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
