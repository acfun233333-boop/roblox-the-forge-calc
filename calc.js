// Roblox The Forge — Weighted Ore Multiplier, Weapon Tier & Forge Simulator
(function (root) {
  'use strict';

  const MAX_SLOT_COUNT = 50;
  const MAX_ENGINE_COUNT = 1e9;
  const MAX_QUALITY = 1e6;
  const MIN_FORGE_ORES = 3;

  // [id, emoji, label, rarity, mult100, trait]
  const ORE_DEFS = [
    ['darkryte', '🔥', 'Darkryte', 'Mythic', 630, '+15% Shadow Crit / Dodge'],
    ['demonite', '😈', 'Demonite', 'Mythic', 550, 'Burn AoE Proc on Hit'],
    ['magmaite', '🌋', 'Magmaite', 'Legendary', 500, '+35% Explosion Blast DMG'],
    ['fireite', '☄️', 'Fireite', 'Legendary', 450, 'Ignite DoT (20% Burn)'],
    ['mythril', '💎', 'Mythril', 'Legendary', 350, '+15% Max Health / Armor'],
    ['lightite', '⚡', 'Lightite', 'Epic', 460, '+15% Move & Swing Speed'],
    ['obsidian', '🖤', 'Obsidian', 'Epic', 235, '+30% Vitality Shield'],
    ['uranium', '☢️', 'Uranium', 'Epic', 300, '5% Max HP AoE Aura'],
    ['rivalite', '🩸', 'Rivalite', 'Rare', 333, '+20% Critical Chance'],
    ['eye_ore', '👁️', 'Eye Ore', 'Rare', 400, '+15% Weapon DMG (-10% HP)'],
    ['diamond', '💠', 'Diamond', 'Uncommon', 200, 'Balanced Early-Mid Stat'],
    ['gold', '🪙', 'Gold', 'Common', 65, 'Starter Filler Ore'],
    ['iron', '⚙️', 'Iron', 'Common', 35, 'Starter Ore']
  ];

  const ORE_COUNT = ORE_DEFS.length;
  const ORE_INDEX = Object.create(null);
  const MULT100 = new Int32Array(ORE_COUNT);
  const ORES = new Array(ORE_COUNT);
  const TRAIT_STR = new Array(ORE_COUNT);

  for (let i = 0; i < ORE_COUNT; i++) {
    const [id, emoji, label, rarity, mult100, trait] = ORE_DEFS[i];
    ORE_INDEX[id] = i;
    MULT100[i] = mult100;
    ORES[i] = Object.freeze({ id, name: `${emoji} ${label} (${rarity})`, label, rarity, mult: mult100 / 100, mult100, trait });
    const tbl = new Array(31);
    for (let p = 0; p < 30; p++) tbl[p] = `${label} (${p}%: ${trait})`;
    tbl[30] = `${label} (MAX: ${trait})`;
    TRAIT_STR[i] = tbl;
  }

  const WEAPON_BRACKETS = Object.freeze([
    Object.freeze({ min: 3, max: 5, name: 'Dagger / Short Blade', baseDmg: 14 }),
    Object.freeze({ min: 6, max: 9, name: 'Straight Sword / Katana', baseDmg: 24 }),
    Object.freeze({ min: 10, max: 15, name: 'Gauntlets / Greatsword', baseDmg: 36 }),
    Object.freeze({ min: 16, max: 28, name: 'Colossal Sword / Battle Axe', baseDmg: 54 }),
    Object.freeze({ min: 29, max: Infinity, name: 'Heavy Mythic Armor / Colossal Forging', baseDmg: 72 })
  ]);
  const BRK_DMG = Int32Array.from(WEAPON_BRACKETS, (b) => b.baseDmg);
  const BRK_NAME = WEAPON_BRACKETS.map((b) => b.name);

  // Precomputed zero-allocation formatting LUTs covering 100% of in-game crucible ranges
  const FRAC_X = Array.from({ length: 100 }, (_, i) => (i < 10 ? `.0${i}x` : `.${i}x`));
  const MULT_LUT = Array.from({ length: 801 }, (_, c) => `${(c / 100) | 0}${FRAC_X[c % 100]}`);
  const ORES_LUT = Array.from({ length: 201 }, (_, c) => `${c} Ores`);
  const DMG_LUT = Array.from({ length: 601 }, (_, d) => `~${d} Base DMG`);
  const QUAL_STR_LUT = Object.assign(Object.create(null), { '1.15': 115, '1.0': 100, '1': 100, '1.00': 100, '0.85': 85 });

  const DEFAULT_SLOTS = Object.freeze([
    { ore: 'darkryte', count: 4 }, { ore: 'magmaite', count: 4 },
    { ore: 'eye_ore', count: 4 }, { ore: 'rivalite', count: 0 }
  ]);

  const INT_RE = /^\s*[+-]?\d+\s*$/;
  const _cnt = new Int32Array(ORE_COUNT);
  const _seen = new Int32Array(ORE_COUNT);

  function sanitizeCount(val, max = MAX_SLOT_COUNT) {
    let n;
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) return 0;
      n = Math.trunc(val);
    } else if (typeof val === 'string' && INT_RE.test(val)) {
      n = Number(val);
      if (n === Infinity) return max;
      if (!Number.isFinite(n)) return 0;
    } else {
      return 0;
    }
    return n <= 0 ? 0 : (n > max ? max : n);
  }

  function sanitizeQuality(val) {
    const q = typeof val === 'number' ? val : Number(val);
    return !Number.isFinite(q) || q <= 0 ? 1.0 : (q > MAX_QUALITY ? MAX_QUALITY : q);
  }

  function getBracketIndex(totalCount) {
    return totalCount < 3 ? -1 : totalCount <= 5 ? 0 : totalCount <= 9 ? 1 : totalCount <= 15 ? 2 : totalCount <= 28 ? 3 : 4;
  }

  function formatInt(n) {
    if (n < 1000) return String(n);
    const s = String(n);
    let out = '';
    for (let i = 0, len = s.length; i < len; i++) {
      if (i > 0 && (len - i) % 3 === 0) out += ',';
      out += s[i];
    }
    return out;
  }

  function formatCentsX(cents) {
    if (cents >= 0 && cents <= 800) return MULT_LUT[cents];
    const whole = Math.floor(cents / 100);
    return whole + FRAC_X[cents - whole * 100];
  }

  function createForgeBuffer() {
    return {
      totalCount: 0, weightedSum100: 0, avgMult: 0, effMult: 0, effCents: 0,
      bracketIndex: -1, baseDmg: 0, estDmg: 0, traitCount: 0,
      traitIdx: new Int32Array(ORE_COUNT), traitPct: new Int32Array(ORE_COUNT)
    };
  }

  function writeResult(res, totalCount, weightedSum100, avgMult, effMult, effCents, bi, baseDmg, estDmg, tLen) {
    res.totalCount = totalCount; res.weightedSum100 = weightedSum100; res.avgMult = avgMult;
    res.effMult = effMult; res.effCents = effCents; res.bracketIndex = bi;
    res.baseDmg = baseDmg; res.estDmg = estDmg; res.traitCount = tLen;
    return res;
  }

  function computeExactLarge(slots, quality, res) {
    const counts = new BigInt64Array(ORE_COUNT), seen = new Int32Array(ORE_COUNT);
    let seenLen = 0, bigTot = 0n, bigSum = 0n;
    for (let i = 0, n = slots.length; i < n; i++) {
      const st = slots[i];
      if (!st) continue;
      const c = sanitizeCount(st.count, MAX_ENGINE_COUNT);
      if (c <= 0) continue;
      const rawIdx = st.idx;
      const idx = (rawIdx !== undefined && rawIdx === (rawIdx | 0) && rawIdx >= 0 && rawIdx < ORE_COUNT) ? rawIdx : (typeof st.ore === 'string' ? ORE_INDEX[st.ore] : undefined);
      if (idx === undefined) continue;
      if (counts[idx] === 0n) seen[seenLen++] = idx;
      const bc = BigInt(c);
      counts[idx] += bc; bigTot += bc; bigSum += BigInt(MULT100[idx]) * bc;
    }
    const totalCount = Number(bigTot), q = sanitizeQuality(quality), q100 = Math.round(q * 100);
    const isExactQ = Math.abs(q * 100 - q100) <= 1e-12 && q100 <= 1e8;
    const bi = getBracketIndex(totalCount), baseDmg = bi < 0 ? 0 : BRK_DMG[bi];
    const weightedSum100 = Number(bigSum), avgMult = weightedSum100 / (100 * totalCount);
    let effMult, effCents, estDmg, tLen = 0;
    if (isExactQ) {
      const num = bigSum * BigInt(q100);
      effMult = Number(num) / (10000 * totalCount);
      effCents = Number((2n * num + 100n * bigTot) / (200n * bigTot));
      estDmg = bi < 0 ? 0 : Number((2n * BigInt(baseDmg) * num + 10000n * bigTot) / (20000n * bigTot));
    } else {
      effMult = avgMult * q; effCents = Math.round(effMult * 100); estDmg = bi < 0 ? 0 : Math.round(baseDmg * effMult);
    }
    for (let i = 0; i < seenLen; i++) {
      const idx = seen[i], bc = counts[idx];
      if (bc * 10n >= bigTot) {
        res.traitIdx[tLen] = idx;
        res.traitPct[tLen++] = bc * 10n >= 3n * bigTot ? 30 : Number((bc * 100n) / bigTot);
      }
    }
    return writeResult(res, totalCount, weightedSum100, avgMult, effMult, effCents, bi, baseDmg, estDmg, tLen);
  }

  function computeForgeFast(slots, quality, out) {
    const res = out || createForgeBuffer();
    let totalCount = 0, weightedSum100 = 0, seenLen = 0;

    if (Array.isArray(slots)) {
      for (let i = 0, n = slots.length; i < n; i++) {
        const st = slots[i];
        if (!st) continue;
        let c = st.count;
        if (typeof c === 'number') {
          if (c <= 0 || !Number.isFinite(c)) continue;
          if (c !== (c | 0)) c = Math.floor(c);
          if (c <= 0) continue;
        } else {
          c = sanitizeCount(c, MAX_ENGINE_COUNT);
          if (c <= 0) continue;
        }
        const rawIdx = st.idx;
        const idx = (rawIdx !== undefined && rawIdx === (rawIdx | 0) && rawIdx >= 0 && rawIdx < ORE_COUNT) ? rawIdx : (typeof st.ore === 'string' ? ORE_INDEX[st.ore] : undefined);
        if (idx === undefined) continue;
        if (c > 1e6 || totalCount + c > 1e6) {
          for (let j = 0; j < seenLen; j++) _cnt[_seen[j]] = 0;
          return computeExactLarge(slots, quality, res);
        }
        if (_cnt[idx] === 0) _seen[seenLen++] = idx;
        _cnt[idx] += c;
        totalCount += c;
        weightedSum100 += MULT100[idx] * c;
      }
    }

    if (totalCount === 0) return writeResult(res, 0, 0, 0, 0, 0, -1, 0, 0, 0);

    let q, q100, isExactQ;
    const fastQ100 = typeof quality === 'string' ? QUAL_STR_LUT[quality] : undefined;
    if (fastQ100 !== undefined) {
      q100 = fastQ100; q = q100 * 0.01; isExactQ = true;
    } else {
      q = sanitizeQuality(quality);
      q100 = Math.round(q * 100);
      isExactQ = Math.abs(q * 100 - q100) <= 1e-12 && q100 <= 1e8;
      if (isExactQ && q100 > 1000) {
        for (let j = 0; j < seenLen; j++) _cnt[_seen[j]] = 0;
        return computeExactLarge(slots, quality, res);
      }
    }

    const bi = totalCount < 3 ? -1 : totalCount <= 5 ? 0 : totalCount <= 9 ? 1 : totalCount <= 15 ? 2 : totalCount <= 28 ? 3 : 4;
    const baseDmg = bi < 0 ? 0 : BRK_DMG[bi];
    const avgMult = weightedSum100 / (100 * totalCount);
    let effMult, effCents, estDmg;

    if (isExactQ) {
      const num = weightedSum100 * q100;
      effMult = num / (10000 * totalCount);
      effCents = Math.floor((2 * num + 100 * totalCount) / (200 * totalCount));
      estDmg = bi < 0 ? 0 : Math.floor((2 * baseDmg * num + 10000 * totalCount) / (20000 * totalCount));
    } else {
      effMult = avgMult * q; effCents = Math.round(effMult * 100); estDmg = bi < 0 ? 0 : Math.round(baseDmg * effMult);
    }

    let tLen = 0;
    const maxTrait = 3 * totalCount;
    for (let i = 0; i < seenLen; i++) {
      const idx = _seen[i], c = _cnt[idx];
      _cnt[idx] = 0;
      const c10 = c * 10;
      if (c10 >= totalCount) {
        res.traitIdx[tLen] = idx;
        res.traitPct[tLen++] = c10 >= maxTrait ? 30 : ((c * 100) / totalCount) | 0;
      }
    }
    return writeResult(res, totalCount, weightedSum100, avgMult, effMult, effCents, bi, baseDmg, estDmg, tLen);
  }

  function formatForgeFast(res, view) {
    const out = view || {}, tot = res.totalCount;
    if (tot === 0) {
      out.mult = '0.00x'; out.ores = '0 Ores'; out.weapon = 'Add at least 3 ores'; out.dmg = '0 DMG'; out.traits = 'None';
      return out;
    }
    let traits = '';
    for (let i = 0, n = res.traitCount; i < n; i++) {
      const s = TRAIT_STR[res.traitIdx[i]][res.traitPct[i]];
      traits = i === 0 ? s : `${traits} · ${s}`;
    }
    const ec = res.effCents, bi = res.bracketIndex, dmg = res.estDmg;
    out.mult = ec <= 800 ? MULT_LUT[ec] : formatCentsX(ec);
    out.ores = tot <= 200 ? ORES_LUT[tot] : `${tot} Ores`;
    out.weapon = bi < 0 ? 'Add at least 3 ores' : BRK_NAME[bi];
    out.dmg = bi < 0 ? '0 DMG' : (dmg <= 600 ? DMG_LUT[dmg] : `~${formatInt(dmg)} Base DMG`);
    out.traits = traits || 'Need ≥10% share of a trait ore';
    return out;
  }

  function computeForge(slots, quality) {
    const raw = computeForgeFast(slots, quality);
    const formatted = formatForgeFast(raw);
    const activeTraits = new Array(raw.traitCount);
    for (let i = 0; i < raw.traitCount; i++) {
      const o = ORES[raw.traitIdx[i]], pct = raw.traitPct[i];
      activeTraits[i] = { id: o.id, label: o.label, pct, isMax: pct >= 30, trait: o.trait, text: TRAIT_STR[raw.traitIdx[i]][pct] };
    }
    return {
      totalCount: raw.totalCount, avgMult: raw.avgMult, effMult: raw.effMult, effCents: raw.effCents,
      bracketIndex: raw.bracketIndex, bracketName: formatted.weapon, baseDmg: raw.baseDmg, estDmg: raw.estDmg,
      activeTraits, formatted
    };
  }

  function parseQuerySlots(search) {
    const q = search instanceof URLSearchParams ? search : new URLSearchParams(search || '');
    const hasCount = q.has('c1') || q.has('c2') || q.has('c3') || q.has('c4');
    const slots = new Array(4);
    for (let i = 0; i < 4; i++) {
      const def = DEFAULT_SLOTS[i], qo = q.get(`o${i + 1}`), qc = q.get(`c${i + 1}`);
      const ore = qo !== null && ORE_INDEX[qo] !== undefined ? qo : def.ore;
      const count = qc !== null ? sanitizeCount(qc, MAX_SLOT_COUNT) : (hasCount ? 0 : def.count);
      slots[i] = { ore, idx: ORE_INDEX[ore], count };
    }
    return slots;
  }

  function bindMatrixGa(win, doc) {
    if (!win || !doc || win.__matrixGaBound) return false;
    win.__matrixGaBound = true;
    const siteSlug = ((win.location && win.location.pathname) || '').split('/').filter(Boolean)[0] || 'root';
    const shareRe = /download|share|copy|png|export|certificate|challenge|导出|下载|分享|复制|证书/;
    const inputRe = /^(INPUT|SELECT|TEXTAREA)$/;
    const hostRe = /github\.io\/([^\/?#]+)/;
    let lastToolTs = 0;
    const sendEvt = (name, params) => {
      try { if (typeof win.gtag === 'function') win.gtag('event', name, Object.assign({ site_slug: siteSlug }, params)); } catch (_) {}
    };
    const sendTool = (label) => {
      const now = Date.now();
      if (now - lastToolTs > 4000) { lastToolTs = now; sendEvt('tool_use', { action_label: label.slice(0, 60) }); }
    };
    doc.addEventListener('click', (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      const a = t.closest('a[href]');
      if (a) {
        const href = a.getAttribute('href') || '';
        if (a.hasAttribute('data-matrix-link') || (href.indexOf('acfun233333-boop.github.io/') !== -1 && href.indexOf(`/${siteSlug}/`) === -1)) {
          const m = href.match(hostRe);
          sendEvt('matrix_cross_click', { target_site: m ? m[1] : href, link_text: (a.textContent || '').trim().slice(0, 60) });
        }
        return;
      }
      const btn = t.closest('button, [role="button"]');
      if (!btn) return;
      const text = (btn.id || btn.textContent || '').trim();
      if (shareRe.test(`${btn.id || ''} ${btn.textContent || ''}`.toLowerCase())) sendEvt('share_or_download', { action_label: text.slice(0, 60) });
      else sendTool(text);
    }, { passive: true });
    doc.addEventListener('change', (e) => {
      const el = e.target;
      if (el && inputRe.test(el.tagName)) sendTool(el.id || el.name || el.tagName);
    }, { passive: true });
    return true;
  }

  function mountCalculator(win, doc) {
    const slotsContainer = doc.getElementById('oreSlots');
    const elQuality = doc.getElementById('qualitySelect');
    if (!slotsContainer || !elQuality) return false;

    const els = {
      mult: doc.getElementById('avgMult'), ores: doc.getElementById('statOres'),
      weapon: doc.getElementById('statWeapon'), dmg: doc.getElementById('statDmg'), traits: doc.getElementById('statTraits')
    };
    const slotState = parseQuerySlots(win.location ? win.location.search : '');
    const buf = createForgeBuffer(), view = {}, prev = {};

    const update = () => {
      computeForgeFast(slotState, elQuality.value, buf);
      formatForgeFast(buf, view);
      for (const k of ['mult', 'ores', 'weapon', 'dmg', 'traits']) {
        if (els[k] && prev[k] !== view[k]) els[k].textContent = prev[k] = view[k];
      }
    };

    const selectTpl = doc.createElement('select');
    for (let i = 0; i < ORE_COUNT; i++) {
      const opt = doc.createElement('option');
      opt.value = ORES[i].id;
      opt.textContent = `${ORES[i].name} (${ORES[i].mult}x)`;
      selectTpl.appendChild(opt);
    }

    const frag = doc.createDocumentFragment();
    for (let i = 0; i < slotState.length; i++) {
      const row = doc.createElement('div');
      row.className = 'slot-row';
      const sel = selectTpl.cloneNode(true);
      sel.value = slotState[i].ore; sel.dataset.i = String(i);
      const inp = doc.createElement('input');
      inp.type = 'number'; inp.min = '0'; inp.max = String(MAX_SLOT_COUNT);
      inp.value = String(slotState[i].count); inp.dataset.i = String(i);
      row.appendChild(sel); row.appendChild(inp);
      frag.appendChild(row);
    }
    slotsContainer.textContent = '';
    slotsContainer.appendChild(frag);

    slotsContainer.addEventListener('change', (e) => {
      const el = e.target;
      if (!el || el.tagName !== 'SELECT') return;
      const i = Number(el.dataset.i), idx = ORE_INDEX[el.value];
      if (idx !== undefined && slotState[i]) { slotState[i].ore = el.value; slotState[i].idx = idx; update(); }
    });
    slotsContainer.addEventListener('input', (e) => {
      const el = e.target;
      if (!el || el.tagName !== 'INPUT') return;
      const i = Number(el.dataset.i);
      if (!slotState[i]) return;
      const raw = el.value, clamped = sanitizeCount(raw, MAX_SLOT_COUNT);
      slotState[i].count = clamped;
      if (raw !== '' && (Number(raw) > MAX_SLOT_COUNT || Number(raw) < 0)) el.value = String(clamped);
      update();
    });

    elQuality.addEventListener('change', update);
    update();
    return true;
  }

  const api = {
    ORES, ORE_INDEX, WEAPON_BRACKETS, DEFAULT_SLOTS, MAX_SLOT_COUNT, MAX_ENGINE_COUNT, MAX_QUALITY, MIN_FORGE_ORES,
    sanitizeCount, sanitizeQuality, getBracketIndex, formatInt, formatCentsX,
    parseQuerySlots, createForgeBuffer, computeForgeFast, formatForgeFast, computeForge, bindMatrixGa, mountCalculator
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else if (root) root.ForgeCalc = api;

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const boot = () => { bindMatrixGa(window, document); mountCalculator(window, document); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
    else boot();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
