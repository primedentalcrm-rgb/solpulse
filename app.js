// app.js — SolPulse Web Workbench controller
import {
  DEFAULT_RPCS,
  rpc_probe,
  net_radar_fetch,
  latest_tx_sig,
  tx_profile,
  wallet_audit,
  mint_inspect,
  dex_route_compare,
  tx_fetch_base64,
  tx_simulate,
  shortAddr,
} from './rpc.js';

const state = {
  rpcUrl: 'https://solana-rpc.publicnode.com',
  benchTargets: [...DEFAULT_RPCS],
  lastBenchResults: [],
  lastFeeSnippet: '',
  lastFastPriorityFee: 10_000,
  lastTxSig: '',
  lastTxActualCu: null,
};

const $ = (id) => document.getElementById(id);

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getActiveRpc() {
  const sel = $('rpcSelect').value;
  if (sel === 'custom') {
    const u = $('customRpcInput').value.trim();
    return u || state.rpcUrl;
  }
  return sel;
}

// --- Tab navigation ---
document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    const target = $(`tab-${btn.dataset.tab}`);
    if (target) target.classList.add('active');
  });
});

// --- RPC selector ---
$('rpcSelect').addEventListener('change', () => {
  const isCustom = $('rpcSelect').value === 'custom';
  $('customRpcInput').classList.toggle('hidden', !isCustom);
  if (!isCustom) {
    state.rpcUrl = $('rpcSelect').value;
    refreshRadar();
  }
});

$('applyRpcBtn').addEventListener('click', () => {
  state.rpcUrl = getActiveRpc();
  refreshRadar();
});

// --- Module 1: Network & Fee Radar ---
function renderTpsChart(samples) {
  const wrap = $('tpsChartWrap');
  if (!samples.length) {
    wrap.innerHTML = '<div class="muted">No performance samples returned by this RPC.</div>';
    return;
  }
  const w = 680;
  const h = 210;
  const padL = 48;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const vals = samples.map((s) => s.totalTps);
  const maxV = Math.max(...vals, 100);
  const minV = Math.max(0, Math.min(...vals) * 0.85);
  const span = Math.max(1, maxV - minV);

  const pts = samples.map((s, i) => {
    const x = padL + (i / Math.max(1, samples.length - 1)) * (w - padL - padR);
    const y = padT + (1 - (s.totalTps - minV) / span) * (h - padT - padB);
    return { x: +x.toFixed(1), y: +y.toFixed(1), ...s };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
  const areaPath = `${linePath} L${pts[pts.length - 1].x},${h - padB} L${pts[0].x},${h - padB} Z`;

  const gridLines = [0, 0.5, 1]
    .map((f) => {
      const y = (padT + f * (h - padT - padB)).toFixed(1);
      const v = Math.round(maxV - f * span);
      return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#1e2a38" stroke-dasharray="3,3" />
              <text x="${padL - 8}" y="${+y + 4}" text-anchor="end" fill="#8b9bb0" font-size="11" font-family="JetBrains Mono">${v}</text>`;
    })
    .join('');

  const dots = pts
    .map(
      (p) =>
        `<circle cx="${p.x}" cy="${p.y}" r="3.2" fill="#14f195"><title>Slot ${p.slot}: ${p.totalTps} TPS (${p.slotMs}ms/slot)</title></circle>`
    )
    .join('');

  wrap.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <defs>
        <linearGradient id="tpsGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#14f195" stop-opacity="0.34" />
          <stop offset="100%" stop-color="#14f195" stop-opacity="0.01" />
        </linearGradient>
      </defs>
      ${gridLines}
      <path d="${areaPath}" fill="url(#tpsGrad)" />
      <path d="${linePath}" fill="none" stroke="#14f195" stroke-width="2.4" />
      ${dots}
      <text x="${padL}" y="${h - 6}" fill="#8b9bb0" font-size="11" font-family="JetBrains Mono">Slot ${pts[0].slot}</text>
      <text x="${w - padR}" y="${h - 6}" text-anchor="end" fill="#8b9bb0" font-size="11" font-family="JetBrains Mono">Latest ${pts[pts.length - 1].slot}</text>
    </svg>`;
}

async function refreshRadar() {
  const url = state.rpcUrl;
  $('refreshRadarBtn').disabled = true;
  $('refreshRadarBtn').textContent = 'Polling...';
  const data = await net_radar_fetch(url);
  $('refreshRadarBtn').disabled = false;
  $('refreshRadarBtn').textContent = 'Refresh Telemetry';

  if (!data.ok) {
    $('tpsChartWrap').innerHTML = `<div class="danger mono small">RPC Error: ${escapeHtml(data.error)}</div>`;
    return;
  }

  const latest = data.samples[data.samples.length - 1];
  $('teleCore').textContent = data.version || '--';
  $('teleEpoch').textContent = data.epoch?.epoch ?? '--';
  $('teleTps').textContent = latest ? latest.totalTps.toLocaleString('en-US') : '--';
  $('teleSlotMs').textContent = latest ? `${latest.slotMs}ms` : '--';

  $('feeEco').textContent = data.feeTiers.economy.toLocaleString('en-US');
  $('feeStd').textContent = data.feeTiers.standard.toLocaleString('en-US');
  $('feeFast').textContent = data.feeTiers.fast.toLocaleString('en-US');
  $('feeTurbo').textContent = data.feeTiers.turbo.toLocaleString('en-US');
  $('zeroShare').textContent = `${data.feeTiers.zeroSharePct}% of ${data.feeTiers.sampleCount} slots`;

  const avgTps = data.samples.length
    ? Math.round(data.samples.reduce((a, b) => a + b.totalTps, 0) / data.samples.length)
    : 0;
  $('tpsBadge').textContent = `avg ${avgTps.toLocaleString('en-US')} TPS · ${data.latencyMs}ms`;

  renderTpsChart(data.samples);

  const recFee = Math.max(data.feeTiers.fast || 10_000, 1_000);
  state.lastFastPriorityFee = recFee;
  const snippet = `import { ComputeBudgetProgram } from "@solana/web3.js";

// Calibrated live via SolPulse (${data.feeTiers.sampleCount} recent slots)
const priorityIx = ComputeBudgetProgram.setComputeUnitPrice({
  microLamports: ${recFee}, // Fast (P75) | Turbo (P95): ${data.feeTiers.turbo}
});
const limitIx = ComputeBudgetProgram.setComputeUnitLimit({
  units: 200_000, // Tune to observed CU * 1.15 headroom
});`;
  state.lastFeeSnippet = snippet;
  $('feeSnippet').textContent = snippet;
}

$('refreshRadarBtn').addEventListener('click', refreshRadar);
$('copyFeeSnippetBtn').addEventListener('click', async () => {
  if (!state.lastFeeSnippet) return;
  await navigator.clipboard.writeText(state.lastFeeSnippet);
  $('copyFeeSnippetBtn').textContent = 'Copied';
  setTimeout(() => ($('copyFeeSnippetBtn').textContent = 'Copy TS'), 1400);
});

// --- Module 2: Tx v1 Compute Profiler ---
async function inspectTx(sig) {
  const statusEl = $('txStatus');
  statusEl.classList.remove('hidden');
  statusEl.className = 'status-line mono';
  statusEl.textContent = `Fetching getTransaction(maxSupportedTransactionVersion: 1) for ${shortAddr(sig, 10)}...`;
  $('txOutput').classList.add('hidden');

  const p = await tx_profile(state.rpcUrl, sig);
  if (!p.ok) {
    statusEl.className = 'status-line mono danger';
    statusEl.textContent = `Error: ${p.error}`;
    return;
  }

  statusEl.classList.add('hidden');
  $('txOutput').classList.remove('hidden');
  state.lastTxSig = p.signature;
  state.lastTxActualCu = p.cuConsumed;

  $('txVerStatus').innerHTML = `v${escapeHtml(p.version)} · <span class="${p.success ? 'accent' : 'danger'}">${p.success ? 'OK' : 'ERR'}</span>`;
  $('txSlotMeta').textContent = `Slot ${p.slot.toLocaleString('en-US')} · ${p.latencyMs}ms`;
  $('txCu').textContent = p.cuConsumed.toLocaleString('en-US');
  const cuPct = Math.min(100, (p.cuConsumed / 1_400_000) * 100);
  $('txCuShare').textContent = `${cuPct.toFixed(1)}% of 1.4M tx limit`;
  $('txCostUnits').textContent = p.costUnits != null ? p.costUnits.toLocaleString('en-US') : 'n/a';
  $('txFeeTotal').textContent = `${p.totalFeeLamports.toLocaleString('en-US')} lam`;
  $('txFeeSplit').textContent = `base ${p.baseFeeLamports} + prio ${p.priorityFeeLamports}`;
  $('txEffRate').textContent = p.effectiveMicroLamportsPerCu.toLocaleString('en-US');
  $('txAltBadge').textContent = `Address Lookup Tables: ${p.altCount}`;
  $('cuBarFill').style.width = `${Math.max(2, cuPct).toFixed(1)}%`;

  $('txIxBody').innerHTML = p.instructions
    .map(
      (ix) => `<tr>
        <td class="mono muted">#${ix.index}</td>
        <td><span class="mono">${escapeHtml(ix.programName)}</span></td>
        <td class="mono small">${escapeHtml(ix.action)}</td>
        <td class="mono">${ix.cpiCount ? `<span class="badge badge-ok">${ix.cpiCount} CPI</span>` : '0'}</td>
      </tr>`
    )
    .join('');

  const diffRows = [
    ...p.solDiffs.map(
      (d) => `<tr>
        <td class="mono">${shortAddr(d.pubkey, 6)}${d.signer ? ' <span class="badge">signer</span>' : ''}</td>
        <td class="mono">SOL</td>
        <td class="mono ${d.diffLamports > 0 ? 'accent' : 'warn'}">${d.diffLamports > 0 ? '+' : ''}${d.diffSol.toFixed(6)}</td>
      </tr>`
    ),
    ...p.tokenDiffs.map(
      (t) => `<tr>
        <td class="mono">${shortAddr(t.owner, 6)}</td>
        <td class="mono muted">${shortAddr(t.mint, 5)}</td>
        <td class="mono ${t.diff > 0 ? 'accent' : 'warn'}">${t.diff > 0 ? '+' : ''}${t.diff}</td>
      </tr>`
    ),
  ];
  $('txDiffBody').innerHTML = diffRows.length
    ? diffRows.join('')
    : '<tr><td colspan="3" class="muted">No balance mutations</td></tr>';

  $('txLogCount').textContent = `${p.totalLogs} lines`;
  $('txLogs').innerHTML = p.logs
    .map((line) => {
      const esc = escapeHtml(line);
      if (line.includes('failed') || line.includes('Error')) return `<span class="danger">${esc}</span>`;
      if (line.includes('success')) return `<span class="accent">${esc}</span>`;
      if (line.includes('invoke [')) return `<span class="cyan">${esc}</span>`;
      return esc;
    })
    .join('\n');
}

$('inspectTxBtn').addEventListener('click', () => {
  const sig = $('txSigInput').value.trim();
  if (sig) inspectTx(sig);
});

$('fetchLiveTxBtn').addEventListener('click', async () => {
  $('fetchLiveTxBtn').disabled = true;
  $('fetchLiveTxBtn').textContent = 'Fetching...';
  const latest = await latest_tx_sig(state.rpcUrl);
  $('fetchLiveTxBtn').disabled = false;
  $('fetchLiveTxBtn').textContent = 'Fetch Live Jupiter Tx';
  if (!latest.ok) {
    $('txStatus').classList.remove('hidden');
    $('txStatus').className = 'status-line mono danger';
    $('txStatus').textContent = `Could not fetch live tx: ${latest.error}`;
    return;
  }
  $('txSigInput').value = latest.signature;
  await inspectTx(latest.signature);
});

// --- Module 2b: Pre-Flight Transaction Simulator ---
async function runSimulation(b64, actualCu = null) {
  const out = $('simOutput');
  out.classList.remove('hidden');
  out.innerHTML = '<div class="muted mono small">Running simulateTransaction(sigVerify: false, replaceRecentBlockhash: true)...</div>';
  const sim = await tx_simulate(state.rpcUrl, b64);
  if (!sim.ok) {
    out.innerHTML = `<div class="risk-row"><span class="badge badge-high">ERR</span><span>${escapeHtml(sim.error)}</span></div>`;
    return;
  }
  const deltaHtml =
    actualCu != null
      ? `<div class="kv-box"><span class="k">Actual On-Chain CU</span><span class="v mono cyan">${actualCu.toLocaleString('en-US')}</span></div>`
      : '';
  const statusCls = sim.err ? 'badge-warn' : 'badge-ok';
  const statusLabel = sim.err ? 'SIM ERR (STATE CHANGED)' : 'SIM OK';
  out.innerHTML = `
    <div class="kv-grid" style="margin-top:10px;">
      <div class="kv-box"><span class="k">Simulation Result</span><span class="v"><span class="badge ${statusCls}">${statusLabel}</span> <span class="mono small muted">${sim.latencyMs}ms</span></span></div>
      <div class="kv-box"><span class="k">Predicted Compute Units</span><span class="v mono accent">${sim.unitsConsumed.toLocaleString('en-US')} CU</span></div>
      ${deltaHtml}
      <div class="kv-box"><span class="k">Simulated Slot</span><span class="v mono">${sim.slot ? sim.slot.toLocaleString('en-US') : '--'}</span></div>
    </div>
    ${sim.err ? `<div class="risk-row"><span class="badge badge-warn">ERR DETAIL</span><span class="mono small">${escapeHtml(JSON.stringify(sim.err))}</span></div>` : ''}
    <pre class="log-box mono" style="max-height:170px;">${escapeHtml(sim.logs.join('\n') || 'No simulation logs returned')}</pre>`;
}

$('runSimBtn').addEventListener('click', () => {
  const b64 = $('simBase64Input').value.trim();
  if (b64) runSimulation(b64, null);
});

$('simFromCurrentTxBtn').addEventListener('click', async () => {
  $('simFromCurrentTxBtn').disabled = true;
  $('simFromCurrentTxBtn').textContent = 'Fetching raw tx...';
  let sig = $('txSigInput').value.trim() || state.lastTxSig;
  if (!sig) {
    const latest = await latest_tx_sig(state.rpcUrl);
    if (latest.ok) {
      sig = latest.signature;
      $('txSigInput').value = sig;
    }
  }
  if (!sig) {
    $('simFromCurrentTxBtn').disabled = false;
    $('simFromCurrentTxBtn').textContent = 'Load & Re-Simulate Current Tx';
    return;
  }
  const raw = await tx_fetch_base64(state.rpcUrl, sig);
  $('simFromCurrentTxBtn').disabled = false;
  $('simFromCurrentTxBtn').textContent = 'Load & Re-Simulate Current Tx';
  if (!raw.ok) {
    $('simOutput').classList.remove('hidden');
    $('simOutput').innerHTML = `<div class="risk-row"><span class="badge badge-high">ERR</span><span>${escapeHtml(raw.error)}</span></div>`;
    return;
  }
  $('simBase64Input').value = raw.base64;
  await runSimulation(raw.base64, raw.actualCu);
});

// --- Module 3: DEX Route Lab (Jupiter v1 vs Raydium v1) ---
async function runDexBench() {
  const pair = $('dexPairSelect').value;
  const amt = Number($('dexAmtInput').value || 10);
  $('runDexBenchBtn').disabled = true;
  $('runDexBenchBtn').textContent = 'Quoting...';
  $('dexStatus').classList.remove('hidden');
  $('dexStatus').className = 'status-line mono';
  $('dexStatus').textContent = `Fetching live quotes for ${amt} ${pair} from Jupiter v1, Raydium v1 & Jupiter Price v3...`;

  const res = await dex_route_compare(pair, amt, state.lastFastPriorityFee);
  $('runDexBenchBtn').disabled = false;
  $('runDexBenchBtn').textContent = 'Compare Live Routes';

  if (!res.ok) {
    $('dexStatus').className = 'status-line mono danger';
    $('dexStatus').textContent = 'Could not fetch quotes from either DEX API.';
    return;
  }

  $('dexStatus').classList.add('hidden');
  $('dexOutput').classList.remove('hidden');

  $('dexWinner').textContent = res.winner;
  $('dexSolPrice').textContent = res.solUsd ? `Live SOL: $${res.solUsd.toFixed(2)}` : '';
  $('dexSpreadBps').textContent = res.bpsDiff != null ? `${Math.abs(res.bpsDiff)} bps` : '--';
  $('dexSpreadUsd').textContent =
    res.deltaUsd != null ? `saves ~$${res.deltaUsd.toFixed(4)} (${res.deltaOut.toFixed(4)} ${res.pair.outSymbol})` : `${res.deltaOut.toFixed(4)} ${res.pair.outSymbol}`;
  $('dexTxFeeUsd').textContent = res.networkFee.feeUsd != null ? `$${res.networkFee.feeUsd.toFixed(5)}` : `${res.networkFee.feeLamports} lam`;
  $('dexTxFeeLam').textContent = `${res.networkFee.feeLamports.toLocaleString('en-US')} lam @ ${res.networkFee.priorityMicroLamports.toLocaleString('en-US')} uLam/CU`;
  $('dexLatency').textContent = `${res.jupiter.latencyMs}ms / ${res.raydium.latencyMs}ms`;

  $('jupBadge').textContent = res.jupiter.ok ? `${res.jupiter.latencyMs}ms` : 'ERR';
  $('jupDetails').innerHTML = res.jupiter.ok
    ? `<div class="kv-grid">
        <div class="kv-box"><span class="k">Quoted Output</span><span class="v mono accent">${res.jupiter.outUi.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${res.pair.outSymbol}</span></div>
        <div class="kv-box"><span class="k">Price Impact</span><span class="v mono">${(res.jupiter.priceImpactPct * 100).toFixed(4)}%</span></div>
        <div class="kv-box"><span class="k">Route AMMs</span><span class="v mono small">${escapeHtml(res.jupiter.hops.join(' -> ') || 'Direct')}</span></div>
        <div class="kv-box"><span class="k">Context Slot</span><span class="v mono">${res.jupiter.slot ? res.jupiter.slot.toLocaleString('en-US') : '--'}</span></div>
      </div>`
    : `<div class="risk-row"><span class="badge badge-high">ERR</span><span>${escapeHtml(res.jupiter.error)}</span></div>`;

  $('rayBadge').textContent = res.raydium.ok ? `${res.raydium.latencyMs}ms` : 'ERR';
  $('rayBadge').className = `badge mono ${res.raydium.ok ? 'badge-ok' : 'badge-high'}`;
  $('rayDetails').innerHTML = res.raydium.ok
    ? `<div class="kv-grid">
        <div class="kv-box"><span class="k">Quoted Output</span><span class="v mono cyan">${res.raydium.outUi.toLocaleString('en-US', { maximumFractionDigits: 6 })} ${res.pair.outSymbol}</span></div>
        <div class="kv-box"><span class="k">Price Impact</span><span class="v mono">${Number(res.raydium.priceImpactPct).toFixed(4)}%</span></div>
        <div class="kv-box"><span class="k">Route Hops</span><span class="v mono">${res.raydium.hopCount} hop(s) · ${escapeHtml(res.raydium.swapType || 'BaseIn')}</span></div>
        <div class="kv-box"><span class="k">Net vs Jupiter</span><span class="v mono">${res.bpsDiff != null ? `${res.bpsDiff >= 0 ? '-' : '+'}${Math.abs(res.bpsDiff)} bps` : '--'}</span></div>
      </div>`
    : `<div class="risk-row"><span class="badge badge-high">ERR</span><span>${escapeHtml(res.raydium.error)}</span></div>`;

  $('dexCliCmd').textContent = `node cli/solpulse.mjs route ${amt} --pair ${pair}`;
}

$('runDexBenchBtn').addEventListener('click', runDexBench);
$('dexPairSelect').addEventListener('change', runDexBench);
document.querySelectorAll('[data-dex-amt]').forEach((chip) => {
  chip.addEventListener('click', () => {
    $('dexAmtInput').value = chip.dataset.dexAmt;
    runDexBench();
  });
});

// --- Module 3: RPC Latency & Drift Lab ---
async function runBenchmark() {
  $('runBenchBtn').disabled = true;
  $('runBenchBtn').textContent = 'Probing endpoints...';
  $('benchBody').innerHTML = '<tr><td colspan="9" class="muted center mono">Running 4x getSlot + getLatestBlockhash probes in parallel...</td></tr>';

  const results = await Promise.all(state.benchTargets.map((ep) => rpc_probe(ep, 4)));
  state.lastBenchResults = results;
  $('runBenchBtn').disabled = false;
  $('runBenchBtn').textContent = 'Run 4-Round Benchmark';

  const maxSlotByCluster = {};
  let maxP95 = 1;
  for (const r of results) {
    if (r.ok && typeof r.slot === 'number') {
      maxSlotByCluster[r.cluster] = Math.max(maxSlotByCluster[r.cluster] || 0, r.slot);
    }
    if (r.p95) maxP95 = Math.max(maxP95, r.p95);
  }

  $('benchBody').innerHTML = results
    .map((r) => {
      const drift = r.ok && typeof r.slot === 'number' ? maxSlotByCluster[r.cluster] - r.slot : null;
      const barW = r.p50 ? Math.min(100, Math.round((r.p50 / maxP95) * 100)) : 0;
      const statusBadge = r.ok
        ? `<span class="badge badge-ok">200 OK</span>`
        : `<span class="badge badge-high">${r.httpStatus ? `HTTP ${r.httpStatus}` : 'BLOCKED/ERR'}</span>`;
      const driftHtml =
        drift === null
          ? '<span class="muted">--</span>'
          : drift === 0
            ? '<span class="accent mono">0 (lead)</span>'
            : `<span class="warn mono">-${drift}</span>`;
      return `<tr>
        <td><strong>${escapeHtml(r.label)}</strong><div class="mono muted small">${escapeHtml(r.url)}</div></td>
        <td><span class="tag">${escapeHtml(r.cluster)}</span></td>
        <td>${statusBadge}</td>
        <td class="mono">${r.p50 != null ? `${r.p50}ms` : '--'}</td>
        <td class="mono">${r.p95 != null ? `${r.p95}ms` : '--'}</td>
        <td>${r.ok ? `<div class="mini-bar-wrap"><div class="mini-bar-fill" style="width:${barW}%"></div></div>` : `<span class="danger small">${escapeHtml(r.error || 'Failed')}</span>`}</td>
        <td class="mono">${r.slot ? r.slot.toLocaleString('en-US') : '--'}</td>
        <td>${driftHtml}</td>
        <td class="mono small">${escapeHtml(r.version || '--')}</td>
      </tr>`;
    })
    .join('');
}

$('runBenchBtn').addEventListener('click', runBenchmark);

$('addLanternBtn').addEventListener('click', () => {
  $('benchCustomUrl').value = 'http://127.0.0.1:8899';
});

$('addBenchRpcBtn').addEventListener('click', () => {
  const u = $('benchCustomUrl').value.trim();
  if (!u) return;
  if (!state.benchTargets.some((t) => t.url === u)) {
    state.benchTargets.unshift({
      id: `custom-${Date.now()}`,
      label: u.includes('127.0.0.1') || u.includes('localhost') ? 'Local Lantern / RPC' : 'Custom RPC',
      cluster: 'custom',
      url: u,
    });
  }
  $('benchCustomUrl').value = '';
  runBenchmark();
});

$('exportBenchBtn').addEventListener('click', async () => {
  if (!state.lastBenchResults.length) return;
  const lines = [
    '| Endpoint | Cluster | Status | P50 | P95 | Slot | Core |',
    '|---|---|---|---|---|---|---|',
    ...state.lastBenchResults.map(
      (r) => `| ${r.label} | ${r.cluster} | ${r.ok ? 'OK' : `ERR ${r.httpStatus}`} | ${r.p50 ?? '-'}ms | ${r.p95 ?? '-'}ms | ${r.slot ?? '-'} | ${r.version ?? '-'} |`
    ),
  ];
  await navigator.clipboard.writeText(lines.join('\n'));
  $('exportBenchBtn').textContent = 'Copied MD';
  setTimeout(() => ($('exportBenchBtn').textContent = 'Copy Markdown'), 1400);
});

// --- Module 4: Mint & Wallet Security Guard ---
async function scanMint(addr) {
  $('mintResult').innerHTML = '<div class="muted mono small">Inspecting mint account on-chain...</div>';
  const res = await mint_inspect(state.rpcUrl, addr);
  if (!res.ok) {
    $('mintResult').innerHTML = `<div class="risk-row"><span class="badge badge-high">ERR</span><span>${escapeHtml(res.error)}</span></div>`;
    return;
  }
  $('mintProgBadge').textContent = res.program;
  $('mintProgBadge').className = `badge mono ${res.program === 'Token-2022' ? 'badge-warn' : 'badge-ok'}`;

  const risksHtml = res.risks
    .map((r) => {
      const cls = r.level === 'high' ? 'badge-high' : r.level === 'warn' ? 'badge-warn' : 'badge-ok';
      return `<div class="risk-row"><span class="badge ${cls}">${r.level.toUpperCase()}</span><span>${escapeHtml(r.text)}</span></div>`;
    })
    .join('');

  $('mintResult').innerHTML = `
    <div class="kv-grid">
      <div class="kv-box"><span class="k">Program</span><span class="v mono">${escapeHtml(res.program)}</span></div>
      <div class="kv-box"><span class="k">Decimals</span><span class="v mono">${res.decimals}</span></div>
      <div class="kv-box"><span class="k">Total Supply</span><span class="v mono">${res.supplyUi.toLocaleString('en-US')}</span></div>
      <div class="kv-box"><span class="k">Extensions</span><span class="v mono small">${res.extensions.length ? escapeHtml(res.extensions.join(', ')) : 'None'}</span></div>
    </div>
    ${risksHtml}`;
}

async function runWalletAudit(addr, overrideRpc = null) {
  const rpc = overrideRpc || state.rpcUrl;
  $('walletResult').innerHTML = `<div class="muted mono small">Auditing SOL balance, SPL/Token-2022 delegates &amp; rent via ${escapeHtml(rpc)}...</div>`;
  const res = await wallet_audit(rpc, addr);
  if (!res.ok) {
    $('walletResult').innerHTML = `<div class="risk-row"><span class="badge badge-high">ERR</span><span>${escapeHtml(res.error)}</span></div>`;
    return;
  }

  let blockBanner = '';
  if (res.tokenScanBlocked) {
    blockBanner = `
      <div class="risk-row">
        <span class="badge badge-warn">RPC LIMIT</span>
        <span class="small">
          Public Mainnet gateway blocked <code>getTokenAccountsByOwner</code> (${escapeHtml(res.tokenScanError)}).
          Switch to a custom FluxRPC/Helius/Lantern RPC, test on Devnet, or run CLI without CORS block:
          <code>node cli/solpulse.mjs audit ${escapeHtml(addr)}</code>
        </span>
      </div>`;
  }

  const delHtml = res.delegated.length
    ? res.delegated
        .slice(0, 6)
        .map(
          (d) => `<div class="risk-row"><span class="badge badge-high">DELEGATE</span><span class="mono small">Mint ${shortAddr(d.mint)} · delegated ${d.delegatedAmount} to ${shortAddr(d.delegate)}</span></div>`
        )
        .join('')
    : !res.tokenScanBlocked
      ? `<div class="risk-row"><span class="badge badge-ok">CLEAN</span><span>Zero active SPL/Token-2022 spend approvals found.</span></div>`
      : '';

  const rentHtml =
    !res.tokenScanBlocked && res.emptyCount > 0
      ? `<div class="risk-row"><span class="badge badge-warn">RENT</span><span>${res.emptyCount} empty token accounts lock <strong class="mono">${res.reclaimableSol} SOL</strong>. Reclaim safely via <code>spl-token gc</code>.</span></div>`
      : '';

  $('walletResult').innerHTML = `
    <div class="kv-grid">
      <div class="kv-box"><span class="k">SOL Balance</span><span class="v mono accent">${res.solBalance.toFixed(6)} SOL</span></div>
      <div class="kv-box"><span class="k">Recent Txs (last 10)</span><span class="v mono">${res.recentTxs.length} (${res.failedRecentTxs} failed)</span></div>
      <div class="kv-box"><span class="k">Token Accounts</span><span class="v mono">${res.tokenScanBlocked ? 'RPC blocked' : `${res.totalTokenAccounts} (${res.activeTokens.length} non-zero)`}</span></div>
      <div class="kv-box"><span class="k">Reclaimable Rent</span><span class="v mono warn">${res.tokenScanBlocked ? 'Use CLI/Custom RPC' : `${res.reclaimableSol} SOL (${res.emptyCount} empty)`}</span></div>
    </div>
    ${blockBanner}
    ${delHtml}
    ${rentHtml}`;
}

document.querySelectorAll('[data-mint]').forEach((chip) => {
  chip.addEventListener('click', () => {
    $('mintInput').value = chip.dataset.mint;
    scanMint(chip.dataset.mint);
  });
});
$('inspectMintBtn').addEventListener('click', () => {
  const m = $('mintInput').value.trim();
  if (m) scanMint(m);
});

document.querySelectorAll('[data-wallet]').forEach((chip) => {
  chip.addEventListener('click', () => {
    $('walletInput').value = chip.dataset.wallet;
    const rpc = chip.dataset.cluster === 'devnet' ? 'https://api.devnet.solana.com' : state.rpcUrl;
    runWalletAudit(chip.dataset.wallet, rpc);
  });
});
$('auditWalletBtn').addEventListener('click', () => {
  const w = $('walletInput').value.trim();
  if (w) runWalletAudit(w);
});
$('switchDevnetBtn').addEventListener('click', () => {
  const w = $('walletInput').value.trim() || 'vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg';
  $('walletInput').value = w;
  runWalletAudit(w, 'https://api.devnet.solana.com');
});

// --- Boot ---
async function boot() {
  await refreshRadar();
  scanMint($('mintInput').value.trim());
  runDexBench();
}

boot();
