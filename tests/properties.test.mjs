'use strict';

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const forge = require('../calc.js');
const indexnow = require('../scripts/indexnow.js');

// Zero-dependency deterministic Mulberry32 PRNG
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

function genSlots(rng, minSlots = 0, maxSlots = 6, maxCount = 50) {
  const n = randInt(rng, minSlots, maxSlots);
  const out = [];
  for (let i = 0; i < n; i++) {
    const ore = forge.ORES[randInt(rng, 0, forge.ORES.length - 1)].id;
    out.push({ ore, count: randInt(rng, 0, maxCount) });
  }
  return out;
}

// Deterministic counterexample shrinker for slot arrays
function shrinkSlots(slots, predicate) {
  let best = slots.map((s) => ({ ...s }));
  let improved = true;
  while (improved) {
    improved = false;
    // Try dropping each slot
    for (let i = 0; i < best.length; i++) {
      const cand = best.slice(0, i).concat(best.slice(i + 1));
      if (!predicate(cand)) {
        best = cand;
        improved = true;
        break;
      }
    }
    if (improved) continue;
    // Try bisecting each slot count toward 0
    for (let i = 0; i < best.length; i++) {
      if (best[i].count > 0) {
        const half = Math.floor(best[i].count / 2);
        const cand = best.map((s, idx) => (idx === i ? { ...s, count: half } : { ...s }));
        if (!predicate(cand)) {
          best = cand;
          improved = true;
          break;
        }
        if (best[i].count > 1) {
          const minus1 = best.map((s, idx) => (idx === i ? { ...s, count: s.count - 1 } : { ...s }));
          if (!predicate(minus1)) {
            best = minus1;
            improved = true;
            break;
          }
        }
      }
    }
  }
  return best;
}

function forAllSlots(seed, trials, genFn, propFn) {
  const rng = mulberry32(seed);
  for (let t = 0; t < trials; t++) {
    const sample = genFn(rng);
    let ok = false;
    let err = null;
    try {
      ok = propFn(sample) !== false;
    } catch (e) {
      err = e;
    }
    if (!ok) {
      const minCase = shrinkSlots(sample, (c) => {
        try { return propFn(c) !== false; } catch (_) { return false; }
      });
      assert.fail(
        `Property failed at seed=${seed} trial=${t}. Minimal counterexample: ${JSON.stringify(minCase)}` +
        (err ? `\nError: ${err.message}` : '')
      );
    }
  }
}

test('P1: Exact 10% trait activation threshold (no false activation from Math.round)', () => {
  // Explicit minimal counterexample from original calc.js: 2/21 = 9.5238% < 10%
  const ce = forge.computeForge([{ ore: 'darkryte', count: 2 }, { ore: 'magmaite', count: 19 }], 1.15);
  assert.equal(ce.activeTraits.some((t) => t.id === 'darkryte'), false, '9.52% must NOT activate');
  assert.equal(ce.activeTraits.some((t) => t.id === 'magmaite'), true);

  // Exact boundary 1/10 = 10% MUST activate
  const exact10 = forge.computeForge([{ ore: 'darkryte', count: 1 }, { ore: 'magmaite', count: 9 }], 1.15);
  const d10 = exact10.activeTraits.find((t) => t.id === 'darkryte');
  assert.ok(d10, '10.0% MUST activate');
  assert.equal(d10.pct, 10);
  assert.equal(d10.isMax, false);

  forAllSlots(101, 500, (rng) => genSlots(rng, 1, 6, 40), (slots) => {
    const res = forge.computeForge(slots, 1.15);
    const totals = new Map();
    let sum = 0;
    for (const s of slots) {
      if (s.count > 0) {
        totals.set(s.ore, (totals.get(s.ore) || 0) + s.count);
        sum += s.count;
      }
    }
    const activeMap = new Map(res.activeTraits.map((t) => [t.id, t]));
    for (const [id, c] of totals.entries()) {
      const shouldActivate = c * 10 >= sum;
      assert.equal(activeMap.has(id), shouldActivate);
    }
    return true;
  });
});

test('P2: Exact 30% MAX trait threshold, floor display < 30, and Pigeonhole <= 3 MAX traits', () => {
  // Explicit minimal counterexample from original calc.js: 8/27 = 29.6296% < 30%
  const ce = forge.computeForge([
    { ore: 'darkryte', count: 8 },
    { ore: 'magmaite', count: 8 },
    { ore: 'eye_ore', count: 8 },
    { ore: 'rivalite', count: 3 }
  ], 1.15);
  for (const id of ['darkryte', 'magmaite', 'eye_ore']) {
    const tr = ce.activeTraits.find((t) => t.id === id);
    assert.ok(tr);
    assert.equal(tr.isMax, false, `${id} at 8/27=29.63% must NOT be MAX`);
    assert.equal(tr.pct, 29, 'Non-MAX trait must display 29%, never misleading 30%');
  }

  // Exact boundary 3/10 = 30% MUST be MAX
  const exact30 = forge.computeForge([
    { ore: 'darkryte', count: 3 }, { ore: 'magmaite', count: 3 },
    { ore: 'eye_ore', count: 3 }, { ore: 'rivalite', count: 1 }
  ], 1.15);
  assert.equal(exact30.activeTraits.filter((t) => t.isMax).length, 3);
  assert.equal(exact30.activeTraits.find((t) => t.id === 'rivalite').isMax, false);
  assert.equal(exact30.activeTraits.find((t) => t.id === 'rivalite').pct, 10);

  forAllSlots(202, 500, (rng) => genSlots(rng, 1, 8, 50), (slots) => {
    const res = forge.computeForge(slots, 1.0);
    const totals = new Map();
    let sum = 0;
    for (const s of slots) {
      if (s.count > 0) {
        totals.set(s.ore, (totals.get(s.ore) || 0) + s.count);
        sum += s.count;
      }
    }
    let maxCount = 0;
    for (const tr of res.activeTraits) {
      const c = totals.get(tr.id);
      const exactMax = c * 10 >= 3 * sum;
      assert.equal(tr.isMax, exactMax);
      if (tr.isMax) {
        maxCount++;
        assert.equal(tr.pct, 30);
        assert.ok(tr.text.includes('(MAX:'));
      } else {
        assert.ok(tr.pct >= 10 && tr.pct <= 29, `Expected 10..29, got ${tr.pct}`);
        assert.ok(!tr.text.includes('(MAX:'));
      }
    }
    assert.ok(maxCount <= 3, `Pigeonhole violated: ${maxCount} MAX traits`);
    assert.ok(res.activeTraits.length <= 10, `Pigeonhole violated: ${res.activeTraits.length} >=10% traits`);
    return true;
  });
});

test('P3: Weapon bracket monotonicity, sub-minimum <3 guard, and no wraparound >999', () => {
  // Explicit counterexamples: 0, 1, 2 ores cannot forge; 999 -> 1000 must NOT drop to Dagger
  for (const n of [0, 1, 2]) {
    const r = forge.computeForge(n === 0 ? [] : [{ ore: 'darkryte', count: n }], 1.15);
    assert.equal(r.bracketIndex, -1);
    assert.equal(r.baseDmg, 0);
    assert.equal(r.estDmg, 0);
    assert.equal(r.formatted.weapon, 'Add at least 3 ores');
    assert.equal(r.formatted.dmg, '0 DMG');
  }
  const r999 = forge.computeForge([{ ore: 'darkryte', count: 999 }], 1.15);
  const r1000 = forge.computeForge([{ ore: 'darkryte', count: 1000 }], 1.15);
  const rHuge = forge.computeForge([{ ore: 'darkryte', count: 5_000_000 }], 1.15);
  assert.equal(r999.bracketIndex, 4);
  assert.equal(r1000.bracketIndex, 4);
  assert.equal(rHuge.bracketIndex, 4);
  assert.equal(r1000.baseDmg, 72);
  assert.equal(r1000.estDmg, r999.estDmg);

  // Exhaustive monotonicity check over 0..1200 ores
  let prevBase = 0;
  let prevDmg = 0;
  for (let n = 0; n <= 1200; n++) {
    const r = forge.computeForge([{ ore: 'magmaite', count: n }], 1.15);
    assert.ok(r.baseDmg >= prevBase, `baseDmg decreased at n=${n}`);
    assert.ok(r.estDmg >= prevDmg, `estDmg decreased at n=${n}`);
    prevBase = r.baseDmg;
    prevDmg = r.estDmg;
  }
});

test('P4: Strict scale invariance (count_i -> k * count_i) across all qualities & scales', () => {
  // Explicit counterexample from original calc.js: 3/3/3 vs 4/4/4 Darkryte+Magmaite+Eye Ore
  const r9 = forge.computeForge([
    { ore: 'darkryte', count: 3 }, { ore: 'magmaite', count: 3 }, { ore: 'eye_ore', count: 3 }
  ], 1.15);
  const r12 = forge.computeForge([
    { ore: 'darkryte', count: 4 }, { ore: 'magmaite', count: 4 }, { ore: 'eye_ore', count: 4 }
  ], 1.15);
  assert.equal(r9.formatted.mult, '5.87x');
  assert.equal(r12.formatted.mult, '5.87x');
  assert.equal(r9.effCents, r12.effCents);
  assert.equal(r9.avgMult, r12.avgMult);
  assert.equal(r9.effMult, r12.effMult);

  const rngQ = mulberry32(404);
  const quals = [0.85, 1.0, 1.15];
  forAllSlots(404, 400, (rng) => genSlots(rng, 1, 5, 30), (slots) => {
    const q = quals[randInt(rngQ, 0, quals.length - 1)];
    const k = randInt(rngQ, 2, 17);
    const scaled = slots.map((s) => ({ ore: s.ore, count: s.count * k }));
    const a = forge.computeForge(slots, q);
    const b = forge.computeForge(scaled, q);
    assert.equal(a.avgMult, b.avgMult);
    assert.equal(a.effMult, b.effMult);
    assert.equal(a.effCents, b.effCents);
    assert.equal(a.formatted.mult, b.formatted.mult);
    assert.deepEqual(a.activeTraits, b.activeTraits);
    return true;
  });
});

test('P5: Permutation invariance and split-merge conservation', () => {
  const rng2 = mulberry32(505);
  forAllSlots(505, 400, (rng) => genSlots(rng, 1, 6, 40), (slots) => {
    const orig = forge.computeForge(slots, 1.15);
    // Reverse & Fisher-Yates shuffle
    const perm = slots.slice();
    for (let i = perm.length - 1; i > 0; i--) {
      const j = randInt(rng2, 0, i);
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    const pRes = forge.computeForge(perm, 1.15);
    assert.equal(pRes.totalCount, orig.totalCount);
    assert.equal(pRes.avgMult, orig.avgMult);
    assert.equal(pRes.effMult, orig.effMult);
    assert.equal(pRes.effCents, orig.effCents);
    assert.equal(pRes.estDmg, orig.estDmg);
    assert.deepEqual(
      new Set(pRes.activeTraits.map((t) => t.text)),
      new Set(orig.activeTraits.map((t) => t.text))
    );

    // Split every slot into two halves
    const split = [];
    for (const s of slots) {
      const a = Math.floor(s.count / 2);
      const b = s.count - a;
      split.push({ ore: s.ore, count: a }, { ore: s.ore, count: b });
    }
    const sRes = forge.computeForge(split, 1.15);
    assert.equal(sRes.totalCount, orig.totalCount);
    assert.equal(sRes.avgMult, orig.avgMult);
    assert.equal(sRes.effMult, orig.effMult);
    assert.equal(sRes.effCents, orig.effCents);
    assert.equal(sRes.estDmg, orig.estDmg);
    assert.deepEqual(
      new Set(sRes.activeTraits.map((t) => t.text)),
      new Set(orig.activeTraits.map((t) => t.text))
    );
    return true;
  });
});

test('P6: Convex hull bounds min(mult) <= avgMult <= max(mult) (including 3x1 Iron)', () => {
  // Explicit counterexample from original calc.js: 3 slots of 1 Iron -> 0.3499999999999999 < 0.35
  const ironSplit = forge.computeForge([
    { ore: 'iron', count: 1 }, { ore: 'iron', count: 1 }, { ore: 'iron', count: 1 }
  ], 1.0);
  assert.equal(ironSplit.avgMult, 0.35);
  assert.equal(ironSplit.effMult, 0.35);
  assert.equal(ironSplit.formatted.mult, '0.35x');

  forAllSlots(606, 500, (rng) => genSlots(rng, 1, 6, 50), (slots) => {
    const active = slots.filter((s) => s.count > 0);
    if (active.length === 0) return true;
    const mults = active.map((s) => forge.ORES[forge.ORE_INDEX[s.ore]].mult);
    const minM = Math.min(...mults);
    const maxM = Math.max(...mults);
    const r = forge.computeForge(slots, 1.15);
    assert.ok(r.avgMult >= minM, `avgMult ${r.avgMult} < min ${minM}`);
    assert.ok(r.avgMult <= maxM, `avgMult ${r.avgMult} > max ${maxM}`);
    assert.ok(r.effMult >= minM * 1.15 - 1e-12);
    assert.ok(r.effMult <= maxM * 1.15 + 1e-12);
    return true;
  });
});

test('P7: Monotonicity in quality and ore multiplier upgrades', () => {
  forAllSlots(707, 300, (rng) => genSlots(rng, 1, 4, 25), (slots) => {
    const rSub = forge.computeForge(slots, 0.85);
    const rNorm = forge.computeForge(slots, 1.0);
    const rMast = forge.computeForge(slots, 1.15);
    assert.ok(rSub.effMult <= rNorm.effMult && rNorm.effMult <= rMast.effMult);
    assert.ok(rSub.effCents <= rNorm.effCents && rNorm.effCents <= rMast.effCents);
    assert.ok(rSub.estDmg <= rNorm.estDmg && rNorm.estDmg <= rMast.estDmg);

    // Replacing any positive slot with Darkryte (highest mult 6.30x) never lowers avgMult or estDmg
    const upgraded = slots.map((s, idx) => (idx === 0 ? { ore: 'darkryte', count: s.count } : s));
    const rUp = forge.computeForge(upgraded, 1.15);
    assert.ok(rUp.avgMult >= rMast.avgMult);
    assert.ok(rUp.effCents >= rMast.effCents);
    assert.ok(rUp.estDmg >= rMast.estDmg);
    return true;
  });
});

test('P8: Full canonical multi-word ore label preserved (Eye Ore, never Eye)', () => {
  const r = forge.computeForge([{ ore: 'eye_ore', count: 4 }], 1.15);
  assert.equal(r.activeTraits.length, 1);
  assert.equal(r.activeTraits[0].label, 'Eye Ore');
  assert.equal(r.activeTraits[0].text, 'Eye Ore (MAX: +15% Weapon DMG (-10% HP))');
  assert.equal(r.formatted.traits, 'Eye Ore (MAX: +15% Weapon DMG (-10% HP))');

  // Every ore's label appears verbatim in its trait text
  for (const o of forge.ORES) {
    const single = forge.computeForge([{ ore: o.id, count: 5 }], 1.0);
    assert.ok(single.formatted.traits.startsWith(`${o.label} (MAX:`));
  }
});

test('P9: Adversarial inputs, negative/NaN/Infinity quality, prototype keys & huge counts never crash or go negative', () => {
  // Negative / non-finite / zero qualities safely fallback to 1.0
  for (const badQ of [-1.15, -100, 0, -0, NaN, Infinity, -Infinity, 'abc', null, undefined, '']) {
    const r = forge.computeForge(forge.DEFAULT_SLOTS, badQ);
    assert.equal(r.formatted.mult, '5.10x', `bad quality ${String(badQ)} must fallback to 1.0x`);
    assert.ok(Number.isFinite(r.estDmg) && r.estDmg >= 0);
  }

  // Huge quality clamps cleanly without Infinity/NaN
  const hugeQ = forge.computeForge(forge.DEFAULT_SLOTS, 1e308);
  assert.ok(Number.isFinite(hugeQ.effMult) && Number.isFinite(hugeQ.estDmg));
  assert.match(hugeQ.formatted.mult, /^\d+\.\d{2}x$/);

  // Prototype-pollution & XSS ore IDs, out-of-range indices, non-array slots
  assert.equal(forge.computeForge(null, 1.15).totalCount, 0);
  assert.equal(forge.computeForge(undefined, 1.15).totalCount, 0);
  assert.equal(forge.computeForge('bad', 1.15).totalCount, 0);

  const evilSlots = [
    null,
    undefined,
    { ore: '__proto__', count: 10 },
    { ore: 'constructor', count: 10 },
    { ore: 'toString', count: 10 },
    { ore: Object.create(null), count: 10 },
    { ore: '<script>alert(1)</script>', count: 10 },
    { ore: 'darkryte', idx: -1, count: 4 },
    { ore: 'darkryte', idx: 999, count: 4 },
    { ore: 'darkryte', count: -5 },
    { ore: 'darkryte', count: NaN },
    { ore: 'darkryte', count: Infinity },
    { ore: 'darkryte', count: '4abc' }
  ];
  // Only the two valid darkryte entries with bad idx fallback to ORE_INDEX['darkryte'] -> 8 darkryte
  const evilRes = forge.computeForge(evilSlots, 1.15);
  assert.equal(evilRes.totalCount, 8);
  assert.equal(evilRes.formatted.mult, '7.25x');
  assert.equal(({}).darkryte, undefined, 'Object.prototype must remain clean');

  // Large counts (> 1e6 -> BigInt exact path) and clamping (> 1e9)
  const big = forge.computeForge([
    { ore: 'darkryte', count: 5_000_000 },
    { ore: 'magmaite', count: 5_000_000 },
    { ore: 'eye_ore', count: 5_000_000 }
  ], 1.15);
  assert.equal(big.totalCount, 15_000_000);
  assert.equal(big.formatted.mult, '5.87x');
  assert.equal(big.activeTraits.length, 3);
  assert.ok(big.activeTraits.every((t) => t.isMax));

  const extreme = forge.computeForge([
    { ore: 'darkryte', count: 1e308 },
    { ore: 'darkryte', count: 1e308 }
  ], 1.15);
  assert.ok(Number.isFinite(extreme.estDmg) && extreme.estDmg > 0);
  assert.equal(extreme.formatted.mult, '7.25x');
});

test('P10: parseQuerySlots partial presets, clamping, XSS safety & round-trip identity', () => {
  // Empty and UTM-only query preserves defaults
  assert.deepEqual(forge.parseQuerySlots('').map((s) => [s.ore, s.count]), [
    ['darkryte', 4], ['magmaite', 4], ['eye_ore', 4], ['rivalite', 0]
  ]);
  assert.deepEqual(forge.parseQuerySlots('?utm_source=google&ref=1').map((s) => [s.ore, s.count]), [
    ['darkryte', 4], ['magmaite', 4], ['eye_ore', 4], ['rivalite', 0]
  ]);

  // Partial preset MUST zero omitted slots (fixes default ore leak!)
  const partial = forge.parseQuerySlots('?o1=darkryte&c1=12');
  assert.deepEqual(partial.map((s) => [s.ore, s.count]), [
    ['darkryte', 12], ['magmaite', 0], ['eye_ore', 0], ['rivalite', 0]
  ]);

  // Malicious & boundary query parameters
  const dirty = forge.parseQuerySlots('?o1=__proto__&c1=999&o2=toString&c2=-5&o3=<img src=x>&c3=4abc&c4=1e5');
  assert.deepEqual(dirty.map((s) => [s.ore, s.count]), [
    ['darkryte', 50], ['magmaite', 0], ['eye_ore', 0], ['rivalite', 0]
  ]);

  // Property: round-trip serialization -> parseQuerySlots is an identity for 300 random 4-slot configs
  const rng = mulberry32(1010);
  for (let i = 0; i < 300; i++) {
    const slots = genSlots(rng, 4, 4, 50);
    const qs = slots.map((s, k) => `o${k + 1}=${encodeURIComponent(s.ore)}&c${k + 1}=${s.count}`).join('&');
    const parsed = forge.parseQuerySlots(`?${qs}`);
    assert.deepEqual(parsed.map((s) => ({ ore: s.ore, count: s.count })), slots);
    for (const s of parsed) assert.equal(s.idx, forge.ORE_INDEX[s.ore]);
  }
});

test('P11: 100% exact parity with all 21 published guide recipes across the site', () => {
  const guideRecipes = [
    ['4D+4M+4E', [['darkryte', 4], ['magmaite', 4], ['eye_ore', 4]], '5.87x', 211],
    ['3D+3L+3R', [['darkryte', 3], ['lightite', 3], ['rivalite', 3]], '5.45x', 131],
    ['3D+3M+3E', [['darkryte', 3], ['magmaite', 3], ['eye_ore', 3]], '5.87x', 141],
    ['3F+3L+3R', [['fireite', 3], ['lightite', 3], ['rivalite', 3]], '4.76x', 114],
    ['3E+3R+3Di', [['eye_ore', 3], ['rivalite', 3], ['diamond', 3]], '3.58x', 86],
    ['5D+5De+5M', [['darkryte', 5], ['demonite', 5], ['magmaite', 5]], '6.44x', 232],
    ['6D+6De+6M', [['darkryte', 6], ['demonite', 6], ['magmaite', 6]], '6.44x', 348],
    ['6M+6F+6E', [['magmaite', 6], ['fireite', 6], ['eye_ore', 6]], '5.18x', 279],
    ['12D', [['darkryte', 12]], '7.25x', 261],
    ['10My+10O+10U', [['mythril', 10], ['obsidian', 10], ['uranium', 10]], '3.39x', 244],
    ['10D+10My+10O', [['darkryte', 10], ['mythril', 10], ['obsidian', 10]], '4.66x', 335],
    ['10L+10My+10O', [['lightite', 10], ['mythril', 10], ['obsidian', 10]], '4.01x', 288],
    ['4De+4D+4M', [['demonite', 4], ['darkryte', 4], ['magmaite', 4]], '6.44x', 232],
    ['3De+3F+3E', [['demonite', 3], ['fireite', 3], ['eye_ore', 3]], '5.37x', 129],
    ['6De+6M+6R', [['demonite', 6], ['magmaite', 6], ['rivalite', 6]], '5.30x', 286],
    ['4M+4F+4E', [['magmaite', 4], ['fireite', 4], ['eye_ore', 4]], '5.18x', 186],
    ['3M+3L+3R', [['magmaite', 3], ['lightite', 3], ['rivalite', 3]], '4.96x', 119],
    ['3E+3L+3R', [['eye_ore', 3], ['lightite', 3], ['rivalite', 3]], '4.57x', 110],
    ['6E+6De+6M', [['eye_ore', 6], ['demonite', 6], ['magmaite', 6]], '5.56x', 300],
    ['4R+4M+4E', [['rivalite', 4], ['magmaite', 4], ['eye_ore', 4]], '4.73x', 170],
    ['2R+2E+1Di', [['rivalite', 2], ['eye_ore', 2], ['diamond', 1]], '3.83x', 54]
  ];
  for (const [label, mix, expMult, expDmg] of guideRecipes) {
    const slots = mix.map(([ore, count]) => ({ ore, count }));
    const r = forge.computeForge(slots, 1.15);
    assert.equal(r.formatted.mult, expMult, `${label} mult mismatch`);
    assert.equal(r.estDmg, expDmg, `${label} dmg mismatch`);
  }
});

test('P12: Reusable buffer fast path has zero state bleed and matches computeForge', () => {
  const rng = mulberry32(1212);
  const buf = forge.createForgeBuffer();
  const view = {};
  const quals = ['0.85', '1.0', '1.15', 1.15, 2.5, 1.333333];
  for (let i = 0; i < 400; i++) {
    const slots = genSlots(rng, 0, 5, i % 20 === 0 ? 500_000 : 30);
    const q = quals[i % quals.length];
    forge.computeForgeFast(slots, q, buf);
    forge.formatForgeFast(buf, view);
    const full = forge.computeForge(slots, q);
    assert.equal(buf.totalCount, full.totalCount);
    assert.equal(buf.effCents, full.effCents);
    assert.equal(buf.estDmg, full.estDmg);
    assert.equal(buf.traitCount, full.activeTraits.length);
    assert.deepEqual(view, full.formatted);
  }
});

test('P13: DOM mountCalculator (Fragment, clamping to 50, dirty-flag writes) & bindMatrixGa', () => {
  // Minimal mock DOM verifying zero innerHTML usage, event delegation, clamping, and GA4 events
  function makeEl(tag, id = '') {
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      id,
      name: '',
      value: '',
      min: '',
      max: '',
      type: '',
      className: '',
      dataset: {},
      children: [],
      _text: '',
      textWrites: 0,
      get textContent() { return this._text; },
      set textContent(v) { this._text = String(v); this.textWrites++; if (v === '') this.children = []; },
      appendChild(child) {
        if (child.tagName === 'FRAGMENT') { this.children.push(...child.children); child.children = []; }
        else this.children.push(child);
        return child;
      },
      cloneNode() {
        const c = makeEl(tag, id);
        c.children = this.children.map((ch) => ch.cloneNode());
        return c;
      },
      addEventListener(evt, fn) {
        if (!listeners.has(evt)) listeners.set(evt, []);
        listeners.get(evt).push(fn);
      },
      dispatch(evt, eventObj) {
        for (const fn of (listeners.get(evt) || [])) fn(eventObj);
      },
      hasAttribute(k) { return Boolean(this._attrs && this._attrs[k]); },
      getAttribute(k) { return (this._attrs && this._attrs[k]) || ''; },
      closest(sel) {
        if (sel === 'a[href]' && this.tagName === 'A' && this._attrs && this._attrs.href) return this;
        if (sel.includes('button') && this.tagName === 'BUTTON') return this;
        return null;
      }
    };
    return el;
  }

  const elsById = {
    oreSlots: makeEl('div', 'oreSlots'),
    qualitySelect: Object.assign(makeEl('select', 'qualitySelect'), { value: '1.15' }),
    avgMult: makeEl('div', 'avgMult'),
    statOres: makeEl('strong', 'statOres'),
    statWeapon: makeEl('strong', 'statWeapon'),
    statDmg: makeEl('strong', 'statDmg'),
    statTraits: makeEl('strong', 'statTraits')
  };
  const docListeners = new Map();
  const doc = {
    getElementById: (id) => elsById[id] || null,
    createElement: (tag) => makeEl(tag),
    createDocumentFragment: () => makeEl('fragment'),
    addEventListener: (evt, fn) => {
      if (!docListeners.has(evt)) docListeners.set(evt, []);
      docListeners.get(evt).push(fn);
    }
  };
  const gaEvents = [];
  const win = {
    location: { pathname: '/roblox-the-forge-calc/', search: '?o1=darkryte&c1=4&o2=magmaite&c2=4&o3=eye_ore&c3=4&c4=0' },
    gtag: (cmd, name, params) => gaEvents.push({ cmd, name, params })
  };

  assert.equal(forge.mountCalculator(win, doc), true);
  assert.equal(elsById.oreSlots.children.length, 4);
  assert.equal(elsById.avgMult.textContent, '5.87x');
  assert.equal(elsById.statDmg.textContent, '~211 Base DMG');
  assert.ok(elsById.statTraits.textContent.includes('Eye Ore (MAX:'));

  // Typing 1000 into slot 0 MUST clamp to 50 (preventing wraparound bug!)
  const inp0 = elsById.oreSlots.children[0].children[1];
  inp0.value = '1000';
  elsById.oreSlots.dispatch('input', { target: inp0 });
  assert.equal(inp0.value, '50');
  assert.equal(elsById.statOres.textContent, '58 Ores');
  assert.equal(elsById.statWeapon.textContent, 'Heavy Mythic Armor / Colossal Forging');

  // Re-dispatching identical value must NOT trigger redundant DOM textContent writes (dirty flag!)
  const writesBefore = elsById.avgMult.textWrites;
  elsById.oreSlots.dispatch('input', { target: inp0 });
  assert.equal(elsById.avgMult.textWrites, writesBefore);

  // Non-calculator page (missing #oreSlots) must gracefully return false without throwing
  assert.equal(forge.mountCalculator(win, { getElementById: () => null }), false);

  // bindMatrixGa is idempotent and fires matrix_cross_click
  assert.equal(forge.bindMatrixGa(win, doc), true);
  assert.equal(forge.bindMatrixGa(win, doc), false);
  const link = makeEl('a');
  link._attrs = { href: 'https://acfun233333-boop.github.io/robux-tax-calculator/', 'data-matrix-link': '1' };
  link._text = 'Robux Calc';
  for (const fn of docListeners.get('click')) fn({ target: link });
  assert.equal(gaEvents.length, 1);
  assert.equal(gaEvents[0].name, 'matrix_cross_click');
  assert.equal(gaEvents[0].params.target_site, 'robux-tax-calculator');
});

test('P14: SEO / i18n / Ad / Asset integrity across all 18 HTML pages & IndexNow single source of truth', () => {
  const expectedPages = [
    'index.html', 'es/index.html', 'ja/index.html', 'pt/index.html', 'zh/index.html',
    '30-percent-trait-threshold-guide.html', 'all-ores-tier-list-multipliers.html',
    'best-armor-recipes-the-forge.html', 'best-greatsword-recipes-the-forge.html',
    'best-katana-recipes-the-forge.html', 'darkryte-best-recipes.html',
    'demonite-best-recipes.html', 'eye-ore-crit-recipes.html',
    'magmaite-best-recipes.html', 'rivalite-best-recipes.html'
  ];
  for (const rel of expectedPages) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `Missing page: ${rel}`);
    const html = fs.readFileSync(full, 'utf8');
    // Static H1 preserved (never "Loading...")
    const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    assert.ok(h1 && h1[1].trim().length > 5 && !/loading/i.test(h1[1]), `Invalid H1 in ${rel}`);
    // Dual Adsterra slots + GA4 preserved
    assert.ok(html.includes('58e7ec0127e7b1b1457c7a83a70e2176'), `Missing 728x90 ad in ${rel}`);
    assert.ok(html.includes('1bdbbdad6a2acc6546c24332c0c0223d'), `Missing native ad in ${rel}`);
    assert.ok(html.includes('G-F8TZXJ3XPX'), `Missing GA4 tag in ${rel}`);
    // Relative CSS & calc.js paths resolve to real files
    const isSubdir = rel.includes('/');
    const expCss = isSubdir ? '../style.css' : 'style.css';
    const expJs = isSubdir ? '../calc.js' : 'calc.js';
    assert.ok(html.includes(`href="${expCss}"`), `Wrong stylesheet path in ${rel}`);
    assert.ok(html.includes(`src="${expJs}"`), `Wrong calc.js path in ${rel}`);
    // Deduplication verified: zero inline duplicated matrix blocks left
    assert.ok(!html.includes('data-matrix-css="1"'), `Leftover inline matrix CSS in ${rel}`);
    assert.ok(!html.includes('window.__matrixGaBound'), `Leftover inline GA script in ${rel}`);
  }
  // Required verification / policy / SEO files exist
  for (const f of ['about.html', 'privacy.html', 'google3d7322812dec8cd5.html', 'robots.txt', 'sitemap.xml', 'llms.txt', '.nojekyll', 'f4c8a9e2b7d14036958e2a1c6f3b0d94.txt']) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `Missing required SEO file: ${f}`);
  }
  // IndexNow derives all 17 URLs directly from sitemap.xml
  const payload = indexnow.buildPayload();
  assert.equal(payload.host, 'acfun233333-boop.github.io');
  assert.equal(payload.key, 'f4c8a9e2b7d14036958e2a1c6f3b0d94');
  assert.equal(payload.urlList.length, 17);
  assert.ok(payload.urlList.includes('https://acfun233333-boop.github.io/roblox-the-forge-calc/zh/'));
});
