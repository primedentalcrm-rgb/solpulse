import test from 'node:test';
import assert from 'node:assert/strict';
import {
  percentile,
  spread_bps,
  shortAddr,
  net_radar_fetch,
  mint_inspect,
  dex_route_compare,
} from '../rpc.js';

test('percentile computes expected quantiles', () => {
  const arr = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  assert.equal(percentile(arr, 50), 50);
  assert.equal(percentile(arr, 95), 100);
  assert.equal(percentile([], 50), 0);
});

test('spread_bps computes basis points difference accurately', () => {
  assert.equal(spread_bps(101, 100), 100);
  assert.equal(spread_bps(100, 100), 0);
  assert.equal(spread_bps(99, 100), -101.01);
});

test('shortAddr abbreviates long base58 strings safely', () => {
  assert.equal(shortAddr('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 4), 'EPjF...Dt1v');
  assert.equal(shortAddr('SOL', 4), 'SOL');
});

test('live Mainnet hot-account priority fee radar returns valid telemetry', async () => {
  const res = await net_radar_fetch('https://solana-rpc.publicnode.com');
  assert.equal(res.ok, true);
  assert.ok(res.samples.length > 0, 'Expected performance samples');
  assert.ok(res.feeTiers.sampleCount > 0, 'Expected priority fee slots');
});

test('live Token-2022 PYUSD mint inspection flags Permanent Delegate', async () => {
  const res = await mint_inspect(
    'https://solana-rpc.publicnode.com',
    '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo'
  );
  assert.equal(res.ok, true);
  assert.equal(res.program, 'Token-2022');
  assert.ok(res.extensions.includes('permanentDelegate'));
  assert.ok(res.risks.some((r) => r.level === 'high'));
});

test('live Jupiter v1 vs Raydium v1 DEX route comparison returns valid quotes', async () => {
  const res = await dex_route_compare('SOL-USDC', 1, 10000);
  assert.equal(res.ok, true);
  assert.ok(res.jupiter.ok || res.raydium.ok);
  assert.ok(res.solUsd > 0);
});
