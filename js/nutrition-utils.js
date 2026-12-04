(() => {
// Pure utility functions for dates, formatting, nutrition math, and sync merging.
// Zero DOM dependencies so this module can be unit-tested directly in Node.

function toDateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateKey(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d);
}

function shiftKey(key, days) {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

function esc(v) {
  return String(v).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function formatSpacedInt(num) {
  return Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function formatOneDecimal(num) {
  return (Math.round(num * 10) / 10).toFixed(1).replace(/\.0$/, '');
}

function getCurrentTimeStr(now = new Date()) {
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function distributeDishGrams(total, weightHints) {
  const count = weightHints.length;
  if (!count) return [];
  const safeTotal = Math.max(count, Math.round(Number(total) || count));
  const safeWeights = weightHints.map(w => Math.max(1, Number(w) || 1));
  const weightSum = safeWeights.reduce((sum, w) => sum + w, 0);
  const exact = safeWeights.map(w => safeTotal * w / weightSum);
  const allocated = exact.map(v => Math.max(1, Math.floor(v)));
  let diff = safeTotal - allocated.reduce((sum, v) => sum + v, 0);
  if (diff > 0) {
    exact
      .map((v, i) => ({ i, frac: v - Math.floor(v) }))
      .sort((a, b) => b.frac - a.frac)
      .slice(0, diff)
      .forEach(part => { allocated[part.i] += 1; });
  } else if (diff < 0) {
    const order = exact
      .map((v, i) => ({ i, frac: v - Math.floor(v) }))
      .sort((a, b) => a.frac - b.frac);
    let safety = 0;
    while (diff < 0 && safety < count * 4) {
      const candidate = order[safety % order.length];
      if (allocated[candidate.i] > 1) {
        allocated[candidate.i] -= 1;
        diff += 1;
      }
      safety += 1;
    }
  }
  return allocated;
}

function parseGeminiFoodResponse(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    list = JSON.parse(cleaned);
  }
  if (!Array.isArray(list) || !list.length) {
    throw new Error('Gemini не знайшов жодної страви у запиті.');
  }
  const allowedMeals = ['breakfast', 'lunch', 'dinner', 'snack'];
  const items = list.map(item => {
    const name = String(item.name || '').trim();
    const grams = Math.round(Number(item.grams));
    const kcal = Math.round(Number(item.kcal));
    const protein = Math.round(Number(item.protein) * 10) / 10;
    const fat = Math.round(Number(item.fat) * 10) / 10;
    const carb = Math.round(Number(item.carb) * 10) / 10;
    const meal = allowedMeals.includes(item.meal) ? item.meal : null;
    if (!name || !Number.isFinite(grams) || grams <= 0 || ![kcal, protein, fat, carb].every(v => Number.isFinite(v) && v >= 0)) {
      return null;
    }
    return { name, meal, grams, kcal, protein, fat, carb };
  }).filter(Boolean);
  if (!items.length) throw new Error('Gemini повернув некоректні числові дані КБЖВ.');
  return items;
}

function normalizeItemsToTotalGrams(items, totalGrams) {
  if (!Array.isArray(items) || !items.length || !Number.isFinite(totalGrams) || totalGrams <= 0) return items;
  const currentTotal = items.reduce((sum, item) => sum + Number(item.grams || 0), 0);
  if (currentTotal <= 0 || Math.abs(currentTotal - totalGrams) <= 1) return items;
  const exact = items.map(item => totalGrams * (Number(item.grams) || 0) / currentTotal);
  const allocated = exact.map(value => Math.max(1, Math.floor(value)));
  let remainder = totalGrams - allocated.reduce((sum, value) => sum + value, 0);
  if (remainder > 0) {
    exact
      .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
      .sort((a, b) => b.fraction - a.fraction)
      .slice(0, remainder)
      .forEach(part => { allocated[part.index]++; });
  }
  return items.map((item, index) => {
    const originalGrams = Math.max(1, Number(item.grams) || 1);
    const grams = allocated[index];
    const ratio = grams / originalGrams;
    return {
      ...item,
      grams,
      kcal: Math.round(Number(item.kcal || 0) * ratio),
      protein: Math.round(Number(item.protein || 0) * ratio * 10) / 10,
      fat: Math.round(Number(item.fat || 0) * ratio * 10) / 10,
      carb: Math.round(Number(item.carb || 0) * ratio * 10) / 10
    };
  });
}

function parseExplicitFoodGrams(promptText) {
  const matches = [...String(promptText || '').matchAll(/(\d+(?:[.,]\d+)?)\s*(?:г|гр|грам|грами|грамів|мл|g|ml)(?![а-яіїєґa-z0-9])/gi)];
  if (matches.length !== 1) return null;
  const value = Math.round(Number(matches[0][1].replace(',', '.')));
  return Number.isFinite(value) && value > 0 ? value : null;
}

function hasMultipleExplicitFoodWeights(promptText) {
  return [...String(promptText || '').matchAll(/(\d+(?:[.,]\d+)?)\s*(?:г|гр|грам|грами|грамів|мл|g|ml)(?![а-яіїєґa-z0-9])/gi)].length > 1;
}

function mergeRemoteState(localState, remoteState, now = Date.now()) {
  const rm = remoteState || {};
  const ts = { ...(rm.tombstones || {}) };
  for (const k in (localState.tombstones || {})) {
    ts[k] = Math.max(ts[k] || 0, localState.tombstones[k]);
  }
  const cutoff = now - 90 * 864e5;
  for (const k in ts) {
    if (ts[k] < cutoff) delete ts[k];
  }

  const dates = new Set([...Object.keys(localState.logs || {}), ...Object.keys(rm.logs || {})]);
  const out = {};
  dates.forEach(d => {
    const m = new Map();
    [...((rm.logs || {})[d] || []), ...((localState.logs || {})[d] || [])].forEach(it => {
      const o = m.get(it.id);
      if (!o || (it.mod || 0) >= (o.mod || 0)) m.set(it.id, it);
    });
    const arr = [...m.values()].filter(it => !(ts[it.id] > (it.mod || 0)));
    arr.sort((a, b) => String(a.time).localeCompare(String(b.time)));
    if (arr.length) out[d] = arr;
  });

  const next = {
    ...localState,
    logs: out,
    tombstones: ts
  };

  if ((rm.settingsMod || 0) > (localState.settingsMod || 0)) {
    if (rm.targets) next.targets = rm.targets;
    if (rm.plates) next.plates = rm.plates;
    if (rm.calorieDisplayMode) next.calorieDisplayMode = rm.calorieDisplayMode;
    if (typeof rm.trackersEnabled === 'boolean') next.trackersEnabled = rm.trackersEnabled;
    next.settingsMod = rm.settingsMod;
    if (!(next.plates || []).some(p => p.id === next.selectedPlateId)) next.selectedPlateId = null;
  }

  // Merge favorites by id
  if (Array.isArray(rm.favorites) || Array.isArray(localState.favorites)) {
    const favMap = new Map();
    [...(rm.favorites || []), ...(localState.favorites || [])].forEach(f => {
      if (!f || !f.id) return;
      const prev = favMap.get(f.id);
      if (!prev || (f.mod || 0) >= (prev.mod || 0)) favMap.set(f.id, f);
    });
    next.favorites = [...favMap.values()].filter(f => !(ts[f.id] > (f.mod || 0)));
  }

  // Merge waterLogs & weightLogs (latest mod or remote)
  const mergeScalarLog = (localMap = {}, remoteMap = {}) => {
    const merged = { ...localMap };
    Object.keys(remoteMap).forEach(k => {
      const rVal = remoteMap[k];
      const lVal = merged[k];
      if (!lVal || (typeof rVal === 'object' && (rVal.mod || 0) >= (lVal.mod || 0))) {
        merged[k] = rVal;
      }
    });
    return merged;
  };
  next.waterLogs = mergeScalarLog(localState.waterLogs, rm.waterLogs);
  next.weightLogs = mergeScalarLog(localState.weightLogs, rm.weightLogs);

  return next;
}

function computeStatsMetrics(series, kcalTarget, proteinTarget) {
  const validDays = series.filter(d => d.kcal > 0 && (!d.isToday || d.kcal >= 600));
  const balanceKcal = validDays.reduce((sum, d) => sum + Math.round(d.kcal - kcalTarget), 0);
  const kcalOnTargetDays = validDays.filter(d => Math.abs(d.kcal - kcalTarget) <= Math.max(120, kcalTarget * 0.1)).length;
  const proteinOnTargetDays = validDays.filter(d => d.protein >= proteinTarget * 0.9).length;
  return {
    validCount: validDays.length,
    balanceKcal,
    kcalOnTargetDays,
    proteinOnTargetDays,
    kcalOnTargetPct: validDays.length ? Math.round((kcalOnTargetDays / validDays.length) * 100) : 0
  };
}

globalThis.KrykhtaUtils = {
  toDateKey, parseDateKey, shiftKey, esc, formatSpacedInt, formatOneDecimal, getCurrentTimeStr,
  distributeDishGrams, parseGeminiFoodResponse, normalizeItemsToTotalGrams,
  parseExplicitFoodGrams, hasMultipleExplicitFoodWeights, mergeRemoteState, computeStatsMetrics
};
})();
