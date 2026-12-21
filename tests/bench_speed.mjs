'use strict';

import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const forge = require('../calc.js');

// Exact baseline implementation preserved from commit ef7f77e for apples-to-apples benchmarking
const BASELINE_ORES = [
  { id: 'darkryte', name: '🔥 Darkryte (Mythic)', mult: 6.3, trait: '+15% Shadow Crit / Dodge' },
  { id: 'demonite', name: '😈 Demonite (Mythic)', mult: 5.5, trait: 'Burn AoE Proc on Hit' },
  { id: 'magmaite', name: '🌋 Magmaite (Legendary)', mult: 5.0, trait: '+35% Explosion Blast DMG' },
  { id: 'fireite', name: '☄️ Fireite (Legendary)', mult: 4.5, trait: 'Ignite DoT (20% Burn)' },
  { id: 'mythril', name: '💎 Mythril (Legendary)', mult: 3.5, trait: '+15% Max Health / Armor' },
  { id: 'lightite', name: '⚡ Lightite (Epic)', mult: 4.6, trait: '+15% Move & Swing Speed' },
  { id: 'obsidian', name: '🖤 Obsidian (Epic)', mult: 2.35, trait: '+30% Vitality Shield' },
  { id: 'uranium', name: '☢️ Uranium (Epic)', mult: 3.0, trait: '5% Max HP AoE Aura' },
  { id: 'rivalite', name: '🩸 Rivalite (Rare)', mult: 3.33, trait: '+20% Critical Chance' },
  { id: 'eye_ore', name: '👁️ Eye Ore (Rare)', mult: 4.0, trait: '+15% Weapon DMG (-10% HP)' },
  { id: 'diamond', name: '💠 Diamond (Uncommon)', mult: 2.0, trait: 'Balanced Early-Mid Stat' },
  { id: 'gold', name: '🪙 Gold (Common)', mult: 0.65, trait: 'Starter Filler Ore' },
  { id: 'iron', name: '⚙️ Iron (Common)', mult: 0.35, trait: 'Starter Ore' }
];

const BASELINE_BRACKETS = [
  { min: 3, max: 5, name: 'Dagger / Short Blade', baseDmg: 14 },
  { min: 6, max: 9, name: 'Straight Sword / Katana', baseDmg: 24 },
  { min: 10, max: 15, name: 'Gauntlets / Greatsword', baseDmg: 36 },
  { min: 16, max: 28, name: 'Colossal Sword / Battle Axe', baseDmg: 54 },
  { min: 29, max: 999, name: 'Heavy Mythic Armor / Colossal Forging', baseDmg: 72 }
];

function baselineCalc(slotState, qualVal) {
  let totalCount = 0;
  let weightedSum = 0;
  const perOre = {};
  slotState.forEach((st) => {
    if (st.count <= 0) return;
    const o = BASELINE_ORES.find((x) => x.id === st.ore);
    if (!o) return;
    totalCount += st.count;
    weightedSum += o.mult * st.count;
    perOre[o.id] = (perOre[o.id] || 0) + st.count;
  });

  if (totalCount === 0) {
    return { mult: '0.00x', ores: '0 Ores', weapon: 'Add at least 3 ores', dmg: '0 DMG', traits: 'None' };
  }

  const avgMult = weightedSum / totalCount;
  const qualMult = parseFloat(qualVal) || 1.0;
  const bracket = BASELINE_BRACKETS.find((b) => totalCount >= b.min && totalCount <= b.max) || BASELINE_BRACKETS[0];
  const estDmg = Math.round(bracket.baseDmg * avgMult * qualMult);

  const activeTraits = [];
  Object.keys(perOre).forEach((oid) => {
    const pct = Math.round((perOre[oid] / totalCount) * 100);
    if (pct >= 10) {
      const o = BASELINE_ORES.find((x) => x.id === oid);
      const tier = pct >= 30 ? 'MAX' : `${pct}%`;
      activeTraits.push(`${o.name.split(' ')[1]} (${tier}: ${o.trait})`);
    }
  });

  return {
    mult: `${(avgMult * qualMult).toFixed(2)}x`,
    ores: `${totalCount} Ores`,
    weapon: bracket.name,
    dmg: `~${estDmg.toLocaleString()} Base DMG`,
    traits: activeTraits.length ? activeTraits.join(' · ') : 'Need ≥10% share of a trait ore'
  };
}

// Deterministic PRNG (Mulberry32) for reproducible sample generation
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(0x20261221);
const SAMPLE_SIZE = 2048;
const qualities = ['0.85', '1.0', '1.15'];
const samples = [];
const indexedSamples = [];
const sampleQuals = [];

for (let i = 0; i < SAMPLE_SIZE; i++) {
  const s = [];
  const si = [];
  for (let k = 0; k < 4; k++) {
    const idx = Math.floor(rng() * BASELINE_ORES.length);
    const ore = BASELINE_ORES[idx].id;
    const count = Math.floor(rng() * 16);
    s.push({ ore, count });
    si.push({ ore, idx, count });
  }
  samples.push(s);
  indexedSamples.push(si);
  sampleQuals.push(qualities[i % 3]);
}

// Warmup V8 TurboFan JIT
const buf = forge.createForgeBuffer();
const view = {};
for (let i = 0; i < 10000; i++) {
  const idx = i & (SAMPLE_SIZE - 1);
  baselineCalc(samples[idx], sampleQuals[idx]);
  forge.computeForgeFast(indexedSamples[idx], sampleQuals[idx], buf);
  forge.formatForgeFast(buf, view);
}

const ITERS = 200000;

function bench(fn) {
  const t0 = performance.now();
  const sink = fn();
  const ms = performance.now() - t0;
  return { ms, sink };
}

// 1. Baseline original calc()
const rBase = bench(() => {
  let acc = 0;
  for (let i = 0; i < ITERS; i++) {
    const idx = i & (SAMPLE_SIZE - 1);
    const out = baselineCalc(samples[idx], sampleQuals[idx]);
    acc += out.dmg.length + out.traits.length;
  }
  return acc;
});

// 2. Optimized full formatted path (string IDs)
const rFmtStr = bench(() => {
  let acc = 0;
  for (let i = 0; i < ITERS; i++) {
    const idx = i & (SAMPLE_SIZE - 1);
    forge.computeForgeFast(samples[idx], sampleQuals[idx], buf);
    forge.formatForgeFast(buf, view);
    acc += view.dmg.length + view.traits.length;
  }
  return acc;
});

// 3. Optimized full formatted path (pre-indexed slots as used by live UI)
const rFmtIdx = bench(() => {
  let acc = 0;
  for (let i = 0; i < ITERS; i++) {
    const idx = i & (SAMPLE_SIZE - 1);
    forge.computeForgeFast(indexedSamples[idx], sampleQuals[idx], buf);
    forge.formatForgeFast(buf, view);
    acc += view.dmg.length + view.traits.length;
  }
  return acc;
});

// 4. Optimized zero-allocation numeric core (pre-indexed slots, e.g. recipe sweep/solver)
const rCoreIdx = bench(() => {
  let acc = 0;
  for (let i = 0; i < ITERS; i++) {
    const idx = i & (SAMPLE_SIZE - 1);
    forge.computeForgeFast(indexedSamples[idx], sampleQuals[idx], buf);
    acc += buf.estDmg + buf.effCents + buf.traitCount;
  }
  return acc;
});

// 5. Realistic interactive DOM update cycle with dirty-flag diffing (mock DOM counting textContent writes)
function runDomBench() {
  const DOM_ITERS = 50000;
  // Simulate a user nudging slot 1 count up/down while weapon bracket & traits often stay unchanged
  const seq = [];
  for (let i = 0; i < 64; i++) {
    seq.push([
      { ore: 'darkryte', idx: 0, count: 4 + (i % 3) },
      { ore: 'magmaite', idx: 2, count: 4 },
      { ore: 'eye_ore', idx: 9, count: 4 },
      { ore: 'rivalite', idx: 8, count: 0 }
    ]);
  }
  let baseWrites = 0;
  const baseDom = { mult: '', ores: '', weapon: '', dmg: '', traits: '' };
  const t0 = performance.now();
  for (let i = 0; i < DOM_ITERS; i++) {
    const res = baselineCalc(seq[i & 63], '1.15');
    baseDom.mult = res.mult; baseWrites++;
    baseDom.ores = res.ores; baseWrites++;
    baseDom.weapon = res.weapon; baseWrites++;
    baseDom.dmg = res.dmg; baseWrites++;
    baseDom.traits = res.traits; baseWrites++;
  }
  const baseMs = performance.now() - t0;

  let optWrites = 0;
  const optDom = { mult: '', ores: '', weapon: '', dmg: '', traits: '' };
  const prev = {};
  const t1 = performance.now();
  for (let i = 0; i < DOM_ITERS; i++) {
    forge.computeForgeFast(seq[i & 63], '1.15', buf);
    forge.formatForgeFast(buf, view);
    if (prev.mult !== view.mult) { optDom.mult = prev.mult = view.mult; optWrites++; }
    if (prev.ores !== view.ores) { optDom.ores = prev.ores = view.ores; optWrites++; }
    if (prev.weapon !== view.weapon) { optDom.weapon = prev.weapon = view.weapon; optWrites++; }
    if (prev.dmg !== view.dmg) { optDom.dmg = prev.dmg = view.dmg; optWrites++; }
    if (prev.traits !== view.traits) { optDom.traits = prev.traits = view.traits; optWrites++; }
  }
  const optMs = performance.now() - t1;
  return { baseMs, optMs, baseWrites, optWrites, speedup: baseMs / optMs };
}

const rDom = runDomBench();

console.log('=== Roblox The Forge Calculator Speed Benchmark ===');
console.log(`Iterations: ${ITERS.toLocaleString()} evaluations (${SAMPLE_SIZE} random 4-slot recipes)`);
console.log(`1. Baseline original calc():               ${rBase.ms.toFixed(2)} ms  (${Math.round(ITERS / (rBase.ms / 1000)).toLocaleString()} ops/s)`);
console.log(`2. Optimized formatted (string IDs):       ${rFmtStr.ms.toFixed(2)} ms  (${Math.round(ITERS / (rFmtStr.ms / 1000)).toLocaleString()} ops/s)  -> ${(rBase.ms / rFmtStr.ms).toFixed(2)}x faster`);
console.log(`3. Optimized formatted (UI pre-indexed):   ${rFmtIdx.ms.toFixed(2)} ms  (${Math.round(ITERS / (rFmtIdx.ms / 1000)).toLocaleString()} ops/s)  -> ${(rBase.ms / rFmtIdx.ms).toFixed(2)}x faster`);
console.log(`4. Optimized zero-alloc numeric solver:    ${rCoreIdx.ms.toFixed(2)} ms  (${Math.round(ITERS / (rCoreIdx.ms / 1000)).toLocaleString()} ops/s)  -> ${(rBase.ms / rCoreIdx.ms).toFixed(2)}x faster`);
console.log(`5. Interactive UI loop + dirty-flag DOM:   ${rDom.baseMs.toFixed(2)} ms -> ${rDom.optMs.toFixed(2)} ms  -> ${rDom.speedup.toFixed(2)}x faster (DOM writes: ${rDom.baseWrites.toLocaleString()} -> ${rDom.optWrites.toLocaleString()}, -${((1 - rDom.optWrites / rDom.baseWrites) * 100).toFixed(1)}%)`);
console.log(`Checksums: base=${rBase.sink}, fmtStr=${rFmtStr.sink}, fmtIdx=${rFmtIdx.sink}, core=${rCoreIdx.sink}`);
