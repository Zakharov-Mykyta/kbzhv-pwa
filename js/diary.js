(() => {
const { state, MEAL_META, UK_MONTHS_GEN, UK_MONTHS_NOM, UK_WEEKDAYS, persistState, updateMacroRing, showToast, closeAllOverlays, parseDateKey, toDateKey, shiftKey, esc, formatSpacedInt, formatOneDecimal, getCurrentTimeStr } = window.KrykhtaCore;
let openEditSheetHandler = () => {};
let switchTabHandler = () => {};

function registerDiaryCallbacks({ onOpenEditSheet, onSwitchTab }) {
  if (onOpenEditSheet) openEditSheetHandler = onOpenEditSheet;
  if (onSwitchTab) switchTabHandler = onSwitchTab;
}

function renderDiary() {
  const dObj = parseDateKey(state.selectedDateKey);
  const dayNum = dObj.getDate();
  const monthStr = UK_MONTHS_GEN[dObj.getMonth()];
  const weekdayStr = UK_WEEKDAYS[dObj.getDay()];

  let titlePrefix = `${dayNum} ${monthStr}`;
  if (state.selectedDateKey === state.TODAY_KEY) titlePrefix = `Сьогодні, ${dayNum} ${monthStr}`;
  else if (state.selectedDateKey === shiftKey(state.TODAY_KEY, -1)) titlePrefix = `Вчора, ${dayNum} ${monthStr}`;

  document.getElementById('currentDateTitle').textContent = titlePrefix;
  document.getElementById('currentDateSubtitle').textContent = weekdayStr;

  const items = state.appState.logs[state.selectedDateKey] || [];
  const targets = state.appState.targets;

  const totals = items.reduce(
    (acc, i) => ({
      kcal: acc.kcal + Number(i.kcal || 0),
      protein: acc.protein + Number(i.protein || 0),
      fat: acc.fat + Number(i.fat || 0),
      carb: acc.carb + Number(i.carb || 0)
    }),
    { kcal: 0, protein: 0, fat: 0, carb: 0 }
  );

  // Calorie display mode: 'remaining' vs 'consumed'
  const isRemaining = state.appState.calorieDisplayMode !== 'consumed';
  const kcalRingLabel = document.getElementById('kcalRingLabel');
  const kcalRingUnit = document.getElementById('kcalRingUnit');
  updateMacroRing('kcalProgressRing', 'kcalRingCurrent', 'kcalRingTarget', totals.kcal, targets.kcal, '#D8B98A', 'ккал', true);
  if (isRemaining) {
    const diff = Math.round(targets.kcal - totals.kcal);
    const valEl = document.getElementById('kcalRingCurrent');
    if (kcalRingLabel) kcalRingLabel.textContent = diff >= 0 ? 'Залишок' : 'Понад ціль';
    if (kcalRingUnit) kcalRingUnit.textContent = 'ккал';
    if (valEl) valEl.textContent = String(Math.abs(diff));
  } else {
    if (kcalRingLabel) kcalRingLabel.textContent = 'Спожито';
    if (kcalRingUnit) kcalRingUnit.textContent = 'ккал';
  }

  updateMacroRing('proteinProgressRing', 'proteinRingCurrent', 'proteinRingTarget', totals.protein, targets.protein, '#0A84FF', 'г');
  updateMacroRing('fatProgressRing', 'fatRingCurrent', 'fatRingTarget', totals.fat, targets.fat, '#FF9F0A', 'г');
  updateMacroRing('carbProgressRing', 'carbRingCurrent', 'carbRingTarget', totals.carb, targets.carb, '#BF5AF2', 'г');

  // Copy yesterday button state
  const yKey = shiftKey(state.selectedDateKey, -1);
  const copyBtn = document.getElementById('copyYesterdayBtn');
  if (copyBtn) {
    const hasYesterday = (state.appState.logs[yKey] || []).length > 0;
    copyBtn.classList.toggle('hidden', !hasYesterday);
  }

  // Optional water & weight tracker
  renderDailyTrackers();

  // Meal cards
  const container = document.getElementById('mealsContainer');
  container.innerHTML = '';

  MEAL_META.forEach(mealMeta => {
    const mealItems = items
      .filter(i => i.meal === mealMeta.id)
      .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
    const mealKcal = mealItems.reduce((sum, item) => sum + Number(item.kcal || 0), 0);
    const groups = [];
    const grouped = new Map();
    mealItems.forEach(item => {
      if (item.dishId) {
        if (!grouped.has(item.dishId)) {
          const group = { id: item.dishId, items: [], time: item.time, plateId: item.plateId || null, grossGrams: item.grossGrams || null };
          grouped.set(item.dishId, group);
          groups.push(group);
        }
        const group = grouped.get(item.dishId);
        group.items.push(item);
        if (!group.plateId && item.plateId) group.plateId = item.plateId;
        if (!group.grossGrams && item.grossGrams) group.grossGrams = item.grossGrams;
      } else {
        groups.push({ id: item.id, items: [item], time: item.time, plateId: item.plateId || null, grossGrams: item.grossGrams || null });
      }
    });

    const card = document.createElement('section');
    card.className = 'bg-[#1C1C1E] rounded-[20px] border border-white/[0.08] overflow-hidden meal-section-card';
    const headerHtml = `
      <div class="px-4 py-3 flex items-center justify-between ${mealItems.length > 0 ? 'border-b border-white/[0.07]' : ''}">
        <div class="flex items-center gap-2">
          <span class="meal-icon">${mealMeta.icon}</span>
          <h2 class="text-[15px] font-semibold text-white">${mealMeta.title}</h2>
          ${mealKcal > 0 ? `<span class="text-[13px] font-medium text-[#8E8E93]">· ${Math.round(mealKcal)} ккал</span>` : ''}
        </div>
      </div>
    `;

    let bodyHtml = '';
    if (groups.length > 0) {
      bodyHtml = `<div class="divide-y divide-white/[0.06]">` + groups.map(group => {
        const groupItems = group.items;
        const first = groupItems[0];
        const isDish = !!first.dishId;
        const grams = groupItems.reduce((sum, item) => sum + Number(item.grams || 0), 0);
        const kcal = groupItems.reduce((sum, item) => sum + Number(item.kcal || 0), 0);
        const protein = groupItems.reduce((sum, item) => sum + Number(item.protein || 0), 0);
        const fat = groupItems.reduce((sum, item) => sum + Number(item.fat || 0), 0);
        const carb = groupItems.reduce((sum, item) => sum + Number(item.carb || 0), 0);
        const title = isDish ? groupItems.map(x => x.name).join(' · ') : first.name;
        const meta = `${esc(group.time || first.time || '')} · ${formatSpacedInt(grams)} г`;
        return `
          <button type="button" data-edit-id="${esc(first.id)}" class="meal-entry-card w-full text-left px-4 py-3 hover:bg-white/[0.03] active:bg-white/[0.06] transition flex items-center justify-between gap-3">
            <div class="min-w-0 flex-1">
              <div class="text-[14px] font-medium text-white ${isDish ? 'whitespace-normal leading-snug' : 'truncate'}">${esc(title)}</div>
              <div class="flex items-center gap-1.5 mt-1.5 flex-wrap">
                <span class="text-[11px] text-[#8E8E93]">${meta}</span>
                <span class="text-[11px] font-medium text-[#A1A1AA]">Б ${formatOneDecimal(protein)} г</span>
                <span class="text-[11px] font-medium text-[#A1A1AA]">Ж ${formatOneDecimal(fat)} г</span>
                <span class="text-[11px] font-medium text-[#A1A1AA]">В ${formatOneDecimal(carb)} г</span>
              </div>
            </div>
            <div class="shrink-0 text-right">
              <span class="text-[15px] font-semibold text-white">${Math.round(kcal)}</span>
              <span class="text-[11px] text-[#8E8E93]"> ккал</span>
            </div>
          </button>
        `;
      }).join('') + `</div>`;
    }

    card.innerHTML = headerHtml + bodyHtml;
    container.appendChild(card);
  });

  renderPlateSelectorUI();
}

function toggleCalorieDisplayMode() {
  state.appState.calorieDisplayMode = state.appState.calorieDisplayMode === 'remaining' ? 'consumed' : 'remaining';
  persistState();
  renderDiary();
}

// ==================== WATER & WEIGHT TRACKERS ====================
function renderDailyTrackers() {
  const card = document.getElementById('dailyTrackersCard');
  if (!card) return;
  const enabled = state.appState.trackersEnabled !== false;
  card.classList.toggle('hidden', !enabled);
  if (!enabled) return;

  const waterRec = state.appState.waterLogs?.[state.selectedDateKey];
  const ml = typeof waterRec === 'object' ? Number(waterRec?.ml || 0) : Number(waterRec || 0);
  const waterEl = document.getElementById('waterTodayValue');
  if (waterEl) waterEl.textContent = `${formatSpacedInt(ml)} мл`;

  const weightInp = document.getElementById('weightTodayInput');
  if (weightInp) {
    const wRec = state.appState.weightLogs?.[state.selectedDateKey];
    const kg = typeof wRec === 'object' ? wRec?.kg : wRec;
    weightInp.value = kg ? String(kg) : '';
  }
}

function adjustWater(deltaMl) {
  if (!state.appState.waterLogs) state.appState.waterLogs = {};
  const rec = state.appState.waterLogs[state.selectedDateKey];
  const current = typeof rec === 'object' ? Number(rec?.ml || 0) : Number(rec || 0);
  const next = Math.max(0, Math.min(10000, current + deltaMl));
  state.appState.waterLogs[state.selectedDateKey] = { ml: next, mod: Date.now() };
  persistState();
  renderDailyTrackers();
}

function saveTodayWeight(val) {
  if (!state.appState.weightLogs) state.appState.weightLogs = {};
  const parsed = Math.round(Number(String(val).replace(',', '.')) * 10) / 10;
  if (!Number.isFinite(parsed) || parsed < 20 || parsed > 350) {
    delete state.appState.weightLogs[state.selectedDateKey];
  } else {
    state.appState.weightLogs[state.selectedDateKey] = { kg: parsed, mod: Date.now() };
    showToast(`Вагу ${parsed} кг збережено`, '⚖️');
  }
  persistState();
}

// ==================== COPY YESTERDAY & QUICK LOG / FAVORITES ====================
function copyYesterdayToSelectedDay() {
  const yKey = shiftKey(state.selectedDateKey, -1);
  const yItems = state.appState.logs[yKey] || [];
  if (!yItems.length) {
    showToast('За вчора немає записів', 'ℹ️');
    return;
  }
  if (!state.appState.logs[state.selectedDateKey]) state.appState.logs[state.selectedDateKey] = [];
  const dishMap = new Map();
  const now = Date.now();
  const addedIds = [];
  const copies = yItems.map((item, idx) => {
    let dishId = null;
    if (item.dishId) {
      if (!dishMap.has(item.dishId)) dishMap.set(item.dishId, `dish_${now}_${idx}`);
      dishId = dishMap.get(item.dishId);
    }
    const id = `copy_${now}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
    addedIds.push(id);
    return { ...item, id, dishId, mod: now };
  });
  state.appState.logs[state.selectedDateKey].push(...copies);
  persistState();
  renderDiary();
  showToast(`Скопійовано ${copies.length} поз. зі вчора`, '📋', {
    onUndo: () => {
      state.appState.logs[state.selectedDateKey] = (state.appState.logs[state.selectedDateKey] || []).filter(i => !addedIds.includes(i.id));
      persistState();
      renderDiary();
    }
  });
}

function openQuickLogSheet() {
  closeAllOverlays();
  const inp = document.getElementById('quickLogSearchInput');
  if (inp) inp.value = '';
  renderQuickLogList();
  const bd = document.getElementById('quickLogBackdrop');
  const sh = document.getElementById('quickLogSheet');
  bd?.classList.add('visible');
  sh?.classList.add('visible');
  requestAnimationFrame(() => {
    bd?.classList.add('open');
    sh?.classList.add('open');
  });
}

function closeQuickLogSheet() {
  const bd = document.getElementById('quickLogBackdrop');
  const sh = document.getElementById('quickLogSheet');
  bd?.classList.remove('open');
  sh?.classList.remove('open');
  setTimeout(() => {
    if (!sh?.classList.contains('open')) {
      bd?.classList.remove('visible');
      sh?.classList.remove('visible');
    }
  }, 340);
}

function collectRecentCandidates() {
  const seen = new Set();
  const recents = [];
  const dates = Object.keys(state.appState.logs || {}).sort().reverse().slice(0, 30);
  dates.forEach(d => {
    const items = state.appState.logs[d] || [];
    const groups = new Map();
    items.forEach(it => {
      const key = it.dishId || it.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(it);
    });
    groups.forEach(groupItems => {
      const title = groupItems.map(x => x.name).join(' · ');
      const norm = title.toLowerCase().trim();
      if (!norm || seen.has(norm)) return;
      seen.add(norm);
      recents.push({
        kind: 'recent',
        title,
        meal: groupItems[0].meal || 'snack',
        grams: groupItems.reduce((s, x) => s + Number(x.grams || 0), 0),
        kcal: groupItems.reduce((s, x) => s + Number(x.kcal || 0), 0),
        items: groupItems.map(x => ({ name: x.name, grams: x.grams, kcal: x.kcal, protein: x.protein, fat: x.fat, carb: x.carb }))
      });
    });
  });
  return recents.slice(0, 30);
}

function renderQuickLogList() {
  const listEl = document.getElementById('quickLogList');
  if (!listEl) return;
  const query = (document.getElementById('quickLogSearchInput')?.value || '').trim().toLowerCase();
  const favs = (state.appState.favorites || []).map(f => ({ ...f, kind: 'fav' }));
  const recents = query ? collectRecentCandidates() : [];
  const combined = [...favs, ...recents].filter(entry => !query || entry.title.toLowerCase().includes(query));

  if (!combined.length) {
    listEl.innerHTML = '<p class="text-[13px] text-[#8E8E93] py-6 text-center">Поки немає збережених чи недавніх страв. Додай страву через ★ у редакторі.</p>';
    return;
  }

  listEl.innerHTML = combined.map((entry, idx) => `
    <div class="flex items-center justify-between gap-2 p-3 rounded-[14px] bg-[#2C2C2E] border border-white/[0.06]">
      <div class="min-w-0 flex-1">
        <div class="text-[14px] font-medium text-white truncate">${entry.kind === 'fav' ? '★ ' : ''}${esc(entry.title)}</div>
        <div class="text-[11px] text-[#8E8E93] mt-0.5">${formatSpacedInt(entry.grams)} г · ${Math.round(entry.kcal)} ккал</div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        ${entry.kind === 'fav' ? `<button type="button" data-del-fav-id="${esc(entry.id)}" class="px-2 py-1.5 rounded-[9px] bg-[#FF453A]/15 text-[#FF453A] text-[11px] font-semibold">✕</button>` : ''}
        <button type="button" data-quick-add-idx="${idx}" class="px-3 py-1.5 rounded-[9px] bg-[#D8B98A] text-[#241D13] text-[12px] font-bold">+ Додати</button>
      </div>
    </div>
  `).join('');

  listEl._candidates = combined;
}

// ==================== DATE STEPPERS & CALENDAR ====================
function initDiaryEvents() {
  document.getElementById('prevDayBtn')?.addEventListener('click', () => {
    const d = parseDateKey(state.selectedDateKey);
    d.setDate(d.getDate() - 1);
    state.selectedDateKey = toDateKey(d);
    renderDiary();
  });

  document.getElementById('nextDayBtn')?.addEventListener('click', () => {
    const d = parseDateKey(state.selectedDateKey);
    d.setDate(d.getDate() + 1);
    state.selectedDateKey = toDateKey(d);
    renderDiary();
  });

  document.getElementById('mealsContainer')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-edit-id]');
    if (btn) openEditSheetHandler(btn.dataset.editId);
  });

  document.getElementById('plateDropdownOptions')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-plate-id]');
    if (btn) selectPlate(btn.dataset.plateId || null, event);
  });

  document.getElementById('platesSettingsList')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-delete-plate-id]');
    if (btn) deletePlate(btn.dataset.deletePlateId);
  });

  document.getElementById('quickLogList')?.addEventListener('click', (event) => {
    const delBtn = event.target.closest('[data-del-fav-id]');
    if (delBtn) {
      const id = delBtn.dataset.delFavId;
      state.appState.favorites = (state.appState.favorites || []).filter(f => f.id !== id);
      state.appState.tombstones[id] = Date.now();
      persistState();
      renderQuickLogList();
      return;
    }
    const addBtn = event.target.closest('[data-quick-add-idx]');
    if (addBtn) {
      const listEl = document.getElementById('quickLogList');
      const entry = listEl?._candidates?.[Number(addBtn.dataset.quickAddIdx)];
      if (!entry) return;
      if (!state.appState.logs[state.selectedDateKey]) state.appState.logs[state.selectedDateKey] = [];
      const now = Date.now();
      const time = getCurrentTimeStr();
      const dishId = entry.items.length > 1 ? `quick_dish_${now}` : null;
      entry.items.forEach((it, i) => {
        state.appState.logs[state.selectedDateKey].push({
          id: `quick_${now}_${i}_${Math.random().toString(36).slice(2, 5)}`,
          dishId,
          mod: now,
          meal: entry.meal || 'snack',
          time,
          name: it.name,
          grams: Number(it.grams),
          kcal: Number(it.kcal),
          protein: Number(it.protein),
          fat: Number(it.fat),
          carb: Number(it.carb)
        });
      });
      persistState();
      renderDiary();
      closeQuickLogSheet();
      showToast(`Додано: ${entry.title}`, '✅');
    }
  });
}

function openCalendarSheet() {
  closeAllOverlays();
  const d = parseDateKey(state.selectedDateKey);
  state.calendarViewDate = new Date(d.getFullYear(), d.getMonth(), 1);
  renderCalendarGrid();

  const bd = document.getElementById('calendarBackdrop');
  const sh = document.getElementById('calendarSheet');
  bd.classList.add('visible');
  sh.classList.add('visible');
  requestAnimationFrame(() => {
    bd.classList.add('open');
    sh.classList.add('open');
  });
}

function closeCalendarSheet() {
  const bd = document.getElementById('calendarBackdrop');
  const sh = document.getElementById('calendarSheet');
  bd.classList.remove('open');
  sh.classList.remove('open');
  setTimeout(() => {
    if (!sh.classList.contains('open')) {
      bd.classList.remove('visible');
      sh.classList.remove('visible');
    }
  }, 340);
}

function shiftCalendarMonth(delta) {
  state.calendarViewDate.setMonth(state.calendarViewDate.getMonth() + delta);
  renderCalendarGrid();
}

function jumpToToday() {
  state.selectedDateKey = state.TODAY_KEY;
  closeCalendarSheet();
  renderDiary();
}

function renderCalendarGrid() {
  const year = state.calendarViewDate.getFullYear();
  const month = state.calendarViewDate.getMonth();
  document.getElementById('calendarMonthTitle').textContent = `${UK_MONTHS_NOM[month]} ${year}`;

  const firstDay = new Date(year, month, 1);
  let startWeekday = firstDay.getDay() - 1;
  if (startWeekday < 0) startWeekday = 6;

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const grid = document.getElementById('calendarDaysGrid');
  grid.innerHTML = '';

  for (let i = 0; i < startWeekday; i++) {
    grid.appendChild(document.createElement('div'));
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateObj = new Date(year, month, day);
    const key = toDateKey(dateObj);
    const dayLogs = state.appState.logs[key] || [];
    const dayKcal = dayLogs.reduce((s, x) => s + x.kcal, 0);
    const isSelected = key === state.selectedDateKey;
    const isToday = key === state.TODAY_KEY;

    let dotColor = '';
    if (dayKcal > 0) {
      dotColor = dayKcal <= state.appState.targets.kcal + 80 ? 'bg-[#D8B98A]' : 'bg-[#FF9F0A]';
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.onclick = () => {
      state.selectedDateKey = key;
      closeCalendarSheet();
      renderDiary();
    };
    btn.className = `h-10 rounded-[12px] flex flex-col items-center justify-center relative transition ${
      isSelected
        ? 'bg-[#D8B98A] text-white font-bold shadow'
        : isToday
          ? 'bg-[#2C2C2E] text-[#D8B98A] font-bold border border-[#D8B98A]/40'
          : 'hover:bg-[#2C2C2E] text-white/90 font-medium'
    }`;
    btn.innerHTML = `
      <span class="text-[13px]">${day}</span>
      <span class="w-1.5 h-1.5 rounded-full mt-0.5 ${isSelected && dotColor ? 'bg-white' : dotColor || 'bg-transparent'}"></span>
    `;
    grid.appendChild(btn);
  }
}

// ==================== PLATES (AUTO-TARE) ====================
function getSelectedPlate() {
  return state.appState.plates.find(p => p.id === state.appState.selectedPlateId) || null;
}

function renderPlateSelectorUI() {
  const selected = getSelectedPlate();
  const label = document.getElementById('selectedPlateLabel');
  const btn = document.getElementById('plateSelectorBtn');
  const opts = document.getElementById('plateDropdownOptions');
  if (!label || !btn || !opts) return;

  if (selected) {
    label.textContent = `${selected.name} -${selected.weight}г`;
    btn.classList.add('border-[#D8B98A]/50', 'text-[#D8B98A]');
  } else {
    label.textContent = 'Без посуду';
    btn.classList.remove('border-[#D8B98A]/50', 'text-[#D8B98A]');
  }

  opts.innerHTML = `
    <button type="button" data-plate-id=""
            class="w-full px-3.5 py-2.5 text-left text-[13px] bg-[#2C2C2E] hover:bg-[#3A3A3C] flex items-center justify-between ${!selected ? 'text-white font-semibold' : 'text-white/80'}">
      <span>Без посуду (чиста вага)</span>
      ${!selected ? '<span class="text-[#D8B98A] font-bold">✓</span>' : ''}
    </button>
  ` + state.appState.plates.map(p => `
    <button type="button" data-plate-id="${esc(p.id)}"
            class="w-full px-3.5 py-2.5 text-left text-[13px] bg-[#2C2C2E] hover:bg-[#3A3A3C] flex items-center justify-between ${selected && selected.id === p.id ? 'text-white font-semibold' : 'text-white/85'}">
      <div>
        <span class="block">${esc(p.name)}</span>
        <span class="text-[11px] text-[#8E8E93]">Тара: −${p.weight} г</span>
      </div>
      ${selected && selected.id === p.id ? '<span class="text-[#D8B98A] font-bold">✓</span>' : ''}
    </button>
  `).join('');
}

function togglePlateDropdown(e) {
  e.stopPropagation();
  document.getElementById('plateDropdownMenu').classList.toggle('hidden');
}

function selectPlate(plateId, e) {
  if (e) e.stopPropagation();
  state.appState.selectedPlateId = plateId;
  document.getElementById('plateDropdownMenu').classList.add('hidden');
  persistState();
  renderPlateSelectorUI();
  const p = getSelectedPlate();
  if (p) showToast(`Обрано: ${p.name} (−${p.weight} г)`, '🍽');
}

function goToPlatesSettings(e) {
  if (e) e.stopPropagation();
  closeAllOverlays();
  switchTabHandler('settings');
  setTimeout(() => {
    const section = document.getElementById('platesSettingsSection');
    if (section) {
      section.scrollIntoView({ behavior: 'smooth', block: 'center' });
      section.classList.add('ring-2', 'ring-[#D8B98A]/60');
      setTimeout(() => section.classList.remove('ring-2', 'ring-[#D8B98A]/60'), 1400);
    }
    const nameInp = document.getElementById('newPlateName');
    if (nameInp) nameInp.focus();
  }, 80);
}

function renderPlatesSettingsList() {
  const list = document.getElementById('platesSettingsList');
  if (!list) return;
  if (state.appState.plates.length === 0) {
    list.innerHTML = `<div class="px-4 py-3 text-[13px] text-[#8E8E93]">Поки немає збереженого посуду</div>`;
    return;
  }
  list.innerHTML = state.appState.plates.map(p => `
    <div class="px-4 py-3 flex items-center justify-between">
      <div>
        <span class="text-[15px] font-medium text-white block">${esc(p.name)}</span>
        <span class="text-[12px] text-[#8E8E93]">Вага посуду: ${p.weight} г</span>
      </div>
      <button type="button" data-delete-plate-id="${esc(p.id)}" class="px-2.5 py-1 rounded-[8px] bg-[#FF453A]/15 text-[#FF453A] text-[12px] font-semibold">
        Видалити
      </button>
    </div>
  `).join('');
}

function addNewPlate(e) {
  e.preventDefault();
  const nameInp = document.getElementById('newPlateName');
  const weightInp = document.getElementById('newPlateWeight');
  const name = nameInp.value.trim();
  const weight = parseInt(weightInp.value, 10);

  if (!name || !weight || weight <= 0) {
    showToast('Вкажи назву посуду та його вагу', '⚠️');
    return;
  }

  state.appState.plates.push({ id: 'plate_' + Date.now(), name, weight });
  nameInp.value = '';
  weightInp.value = '';
  persistState();
  renderPlatesSettingsList();
  renderPlateSelectorUI();
  showToast(`Посуд «${name}» додано`, '🍽');
}

function deletePlate(plateId) {
  const removed = state.appState.plates.find(p => p.id === plateId);
  const wasSelected = state.appState.selectedPlateId === plateId;
  state.appState.plates = state.appState.plates.filter(p => p.id !== plateId);
  if (wasSelected) state.appState.selectedPlateId = null;
  persistState();
  renderPlatesSettingsList();
  renderPlateSelectorUI();
  showToast('Посуд видалено', '🗑️', removed ? {
    onUndo: () => {
      state.appState.plates.push(removed);
      if (wasSelected) state.appState.selectedPlateId = removed.id;
      persistState();
      renderPlatesSettingsList();
      renderPlateSelectorUI();
    }
  } : null);
}

window.KrykhtaDiary = { registerDiaryCallbacks, renderDiary, toggleCalorieDisplayMode, adjustWater, saveTodayWeight, copyYesterdayToSelectedDay, openQuickLogSheet, closeQuickLogSheet, renderQuickLogList, initDiaryEvents, openCalendarSheet, closeCalendarSheet, shiftCalendarMonth, jumpToToday, renderCalendarGrid, getSelectedPlate, renderPlateSelectorUI, togglePlateDropdown, selectPlate, goToPlatesSettings, renderPlatesSettingsList, addNewPlate, deletePlate };
})();
