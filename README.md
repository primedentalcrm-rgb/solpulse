# SolPulse — Solana v1 Tx Profiler, RPC Latency Lab & Security Guard

**Live Workbench:** https://primedentalcrm-rgb.github.io/solpulse/

![SolPulse Live Mainnet Dashboard](./assets/preview_radar.png)

**SolPulse** is a zero-dependency, browser-first + CLI developer workbench built for the **Solana** ecosystem (Agave 4.x / Transaction Version 1).

No backend proxy, no API keys required out of the box, no wallet private keys touched — point it at public CORS RPCs, a dedicated FluxRPC / Helius endpoint, or a local Lantern validator (`http://127.0.0.1:8899`).

## Core Modules

1. **Mainnet TPS & Priority Fee Radar**
   - Polls live `getRecentPerformanceSamples` and `getRecentPrioritizationFees`.
   - Plots 20-window throughput history and computes `Economy (P25)`, `Standard (P50)`, `Fast (P75)`, and `Turbo (P95)` microLamports/CU tiers.
   - Outputs copy-ready `ComputeBudgetProgram.setComputeUnitPrice` TypeScript snippets.

2. **Transaction v1 Compute & Cost Profiler**
   - Uses `maxSupportedTransactionVersion: 1` (solving the `-32015 Transaction version (1) is not supported` failure seen in legacy `v0`-only tooling on Agave 4.5.x).
   - Breaks down `computeUnitsConsumed`, Agave `costUnits`, base vs priority fee split, effective `microLamports/CU`, Address Lookup Tables, top-level + inner CPI counts, SOL/SPL balance mutations, and color-coded program logs.

3. **Multi-RPC Latency, CORS & Slot-Drift Benchmark**
   - Runs parallel multi-round `getSlot` + `getLatestBlockhash` + `getVersion` probes.
   - Reports P50 / P95 latency, confirmed slot drift relative to cluster leader, and HTTP/CORS failures.
   - Exports results directly to Markdown tables.

4. **Token-2022 Mint Inspector & Wallet Rent/Delegation Guard**
   - Inspects SPL Token and **Token-2022** mints for active `mintAuthority`, `freezeAuthority`, `permanentDelegate`, `transferFeeConfig`, and `defaultAccountState`.
   - Audits wallet SPL + Token-2022 accounts for active spend delegates, foreign close authorities, and empty ATAs locking reclaimable SOL rent (`spl-token gc`).

## Engineering Lessons Captured During the Build

- **Agave 4.5.x Transaction Version 1**: Real Mainnet Jupiter swaps now return `version: 1` transactions with `meta.costUnits`. Requesting `maxSupportedTransactionVersion: 0` fails with `-32015`. SolPulse defaults to `1` with graceful fallback.
- **Browser CORS vs Public Mainnet RPC**: `api.mainnet-beta.solana.com` responds `HTTP 403` to browser requests carrying an `Origin` header, while free CORS gateways block heavy index methods (`getTokenAccountsByOwner` → `-32602`). SolPulse handles this explicitly with adaptive detection, Devnet/custom RPC switching (FluxRPC / Helius / local Lantern), and a shared zero-dependency Node CLI that runs without browser CORS constraints.

## Quick Start

### Web Workbench
Open `index.html` via any static server (or GitHub Pages):

```bash
npm run serve
```

### Zero-Dependency Node CLI (Node 18+)

```bash
# Benchmark RPC latency & slot drift
node cli/solpulse.mjs bench

# Live Mainnet TPS & priority fee percentiles
node cli/solpulse.mjs fees

# Profile the latest live Mainnet Jupiter v1 transaction (or pass any signature)
node cli/solpulse.mjs tx latest

# Inspect Token-2022 mint security (e.g. PYUSD)
node cli/solpulse.mjs mint 2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo

# Audit wallet delegates & reclaimable rent directly from Mainnet
node cli/solpulse.mjs audit vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg
```

## License
MIT
