// Roblox The Forge — Weighted Ore Multiplier, Weapon Tier & Forge Simulator
(function () {
  const ORES = [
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

  const WEAPON_BRACKETS = [
    { min: 3, max: 5, name: 'Dagger / Short Blade', baseDmg: 14 },
    { min: 6, max: 9, name: 'Straight Sword / Katana', baseDmg: 24 },
    { min: 10, max: 15, name: 'Gauntlets / Greatsword', baseDmg: 36 },
    { min: 16, max: 28, name: 'Colossal Sword / Battle Axe', baseDmg: 54 },
    { min: 29, max: 999, name: 'Heavy Mythic Armor / Colossal Forging', baseDmg: 72 }
  ];

  const slotsContainer = document.getElementById('oreSlots');
  const elAvgMult = document.getElementById('avgMult');
  const elTotalOres = document.getElementById('statOres');
  const elWeaponClass = document.getElementById('statWeapon');
  const elEstDmg = document.getElementById('statDmg');
  const elTraits = document.getElementById('statTraits');
  const elQuality = document.getElementById('qualitySelect');

  const slotState = [
    { ore: 'darkryte', count: 4 },
    { ore: 'magmaite', count: 4 },
    { ore: 'eye_ore', count: 4 },
    { ore: 'rivalite', count: 0 }
  ];

  // Support deep-linked recipe presets (?o1=demonite&c1=4&o2=magmaite&c2=4&o3=eye_ore&c3=4)
  const q = new URLSearchParams(window.location.search);
  for (let i = 0; i < 4; i++) {
    const qo = q.get('o' + (i + 1));
    const qc = q.get('c' + (i + 1));
    if (qo && ORES.some(x => x.id === qo)) slotState[i].ore = qo;
    if (qc !== null && !isNaN(parseInt(qc, 10))) slotState[i].count = Math.max(0, Math.min(50, parseInt(qc, 10)));
  }

  function renderSlots() {
    slotsContainer.innerHTML = '';
    slotState.forEach((st, idx) => {
      const row = document.createElement('div');
      row.className = 'slot-row';
      const opts = ORES.map(o => `<option value="${o.id}" ${o.id === st.ore ? 'selected' : ''}>${o.name} (${o.mult}x)</option>`).join('');
      row.innerHTML = `<select data-i="${idx}">${opts}</select><input type="number" min="0" max="50" value="${st.count}" data-i="${idx}">`;
      row.querySelector('select').addEventListener('change', (e) => { slotState[idx].ore = e.target.value; calc(); });
      row.querySelector('input').addEventListener('input', (e) => { slotState[idx].count = Math.max(0, parseInt(e.target.value, 10) || 0); calc(); });
      slotsContainer.appendChild(row);
    });
  }

  function calc() {
    let totalCount = 0;
    let weightedSum = 0;
    const perOre = {};
    slotState.forEach(st => {
      if (st.count <= 0) return;
      const o = ORES.find(x => x.id === st.ore);
      if (!o) return;
      totalCount += st.count;
      weightedSum += o.mult * st.count;
      perOre[o.id] = (perOre[o.id] || 0) + st.count;
    });

    if (totalCount === 0) {
      elAvgMult.textContent = '0.00x';
      elTotalOres.textContent = '0 Ores';
      elWeaponClass.textContent = 'Add at least 3 ores';
      elEstDmg.textContent = '0 DMG';
      elTraits.textContent = 'None';
      return;
    }

    const avgMult = weightedSum / totalCount;
    const qualMult = parseFloat(elQuality.value) || 1.0;
    const bracket = WEAPON_BRACKETS.find(b => totalCount >= b.min && totalCount <= b.max) || WEAPON_BRACKETS[0];
    const estDmg = Math.round(bracket.baseDmg * avgMult * qualMult);

    // Traits activate at >= 10% ore composition (full strength >= 30%)
    const activeTraits = [];
    Object.keys(perOre).forEach(oid => {
      const pct = Math.round((perOre[oid] / totalCount) * 100);
      if (pct >= 10) {
        const o = ORES.find(x => x.id === oid);
        const tier = pct >= 30 ? 'MAX' : `${pct}%`;
        activeTraits.push(`${o.name.split(' ')[1]} (${tier}: ${o.trait})`);
      }
    });

    elAvgMult.textContent = `${(avgMult * qualMult).toFixed(2)}x`;
    elTotalOres.textContent = `${totalCount} Ores`;
    elWeaponClass.textContent = bracket.name;
    elEstDmg.textContent = `~${estDmg.toLocaleString()} Base DMG`;
    elTraits.textContent = activeTraits.length ? activeTraits.join(' · ') : 'Need ≥10% share of a trait ore';
  }

  elQuality.addEventListener('change', calc);
  renderSlots();
  calc();
})();
