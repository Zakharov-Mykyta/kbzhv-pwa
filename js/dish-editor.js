(() => {
const { state, persistState, dishEditorElement, showToast, closeAllOverlays, esc, formatOneDecimal, getCurrentTimeStr } = window.KrykhtaCore;
const { distributeDishGrams, parseGeminiFoodResponse } = window.KrykhtaUtils;
const { geminiRequest } = window.KrykhtaGemini;
const { renderDiary } = window.KrykhtaDiary;
let saveAssistantActionDraftHandler = () => {};
let editSheetSession = 0;
let editSheetCloseTimer = null;
function registerDishEditorCallbacks({ onSaveAssistantDraft }) {
  if (onSaveAssistantDraft) saveAssistantActionDraftHandler = onSaveAssistantDraft;
}

  // ==================== EDIT ITEM SHEET (WITH PLATE TARE) ====================
function openEditSheet(itemId) {
    closeAllOverlays();
    const allItems = state.appState.logs[state.selectedDateKey] || [];
    const item = allItems.find(i => i.id === itemId);
    if (!item) return;

    const isGroup = !!item.dishId;
    const groupItems = isGroup
      ? allItems.filter(i => i.dishId === item.dishId).sort((a,b) => String(a.time || '').localeCompare(String(b.time || '')))
      : [item];
    const safeItems = groupItems.map(entry => {
      const grams = Math.max(1, Number(entry.grams) || 1);
      return {
        ...entry,
        originalName: entry.name,
        originalGrams: grams,
        perGram: {
          kcal: Number(entry.kcal || 0) / grams,
          protein: Number(entry.protein || 0) / grams,
          fat: Number(entry.fat || 0) / grams,
          carb: Number(entry.carb || 0) / grams
        }
      };
    });
    const totalGrams = safeItems.reduce((sum, entry) => sum + entry.grams, 0);
    const initialPlateId = groupItems.find(entry => entry.plateId)?.plateId || '';
    const firstGross = groupItems.find(entry => entry.grossGrams)?.grossGrams || null;
    const plateSelect = dishEditorElement('editItemPlateSelect');
    plateSelect.innerHTML = `<option value="">Без посуду</option>` +
      state.appState.plates.map(plate => `<option value="${plate.id}">${esc(plate.name)} (−${plate.weight} г)</option>`).join('');
    plateSelect.value = initialPlateId;

    state.editingItemState = isGroup ? {
      id: item.id,
      dishId: item.dishId,
      isGroup: true,
      items: safeItems,
      selectedIngredientIndex: 0,
      meal: item.meal,
      plateId: initialPlateId,
      grossGrams: firstGross,
      totalGrams,
      isSaving: false
    } : {
      id: item.id,
      originalName: item.name,
      meal: item.meal,
      plateId: initialPlateId,
      perGram: safeItems[0].perGram,
      isGroup: false,
      isSaving: false
    };

    const singleNameWrap = document.getElementById('editSingleNameWrap');
    const dishEditor = document.getElementById('editDishEditor');
    const title = document.querySelector('#editSheet h3');
    singleNameWrap.classList.toggle('hidden', isGroup);
    dishEditor.classList.toggle('hidden', !isGroup);
    title.textContent = isGroup ? 'Редагувати тарілку' : 'Редагувати запис';

    document.getElementById('editItemName').value = item.name;
    document.getElementById('editItemTime').value = item.time || getCurrentTimeStr();
    const dateInp = document.getElementById('editItemDate');
    if (dateInp) dateInp.value = state.selectedDateKey;
    dishEditorElement('editItemGrams').value = isGroup ? totalGrams : item.grams;
    document.getElementById('editItemSlider').value = Math.min(800, isGroup ? totalGrams : item.grams);
    document.getElementById('editItemSlider').classList.toggle('hidden', isGroup);

    const bd = document.getElementById('editBackdrop');
    const sh = document.getElementById('editSheet');
    const session = ++editSheetSession;
    if (editSheetCloseTimer) {
      clearTimeout(editSheetCloseTimer);
      editSheetCloseTimer = null;
    }
    bd.classList.add('visible');
    sh.classList.add('visible');
    sh.scrollTop = 0;

    const activePlate = state.appState.plates.find(plate => plate.id === initialPlateId);
    dishEditorElement('editItemGrossGrams').value = firstGross || (activePlate ? totalGrams + activePlate.weight : '');
    syncEditPlateUI(totalGrams);
    selectEditMeal(item.meal);
    if (isGroup) renderDishEditor();
    updateEditPreview(totalGrams);

    requestAnimationFrame(() => {
      if (session !== editSheetSession) return;
      sh.scrollTop = 0;
      bd.classList.add('open');
      sh.classList.add('open');
      requestAnimationFrame(() => {
        if (session === editSheetSession && isGroup && state.editingItemState?.isGroup) renderDishEditor();
      });
    });
  }

  function getDishTotalGrams() {
    if (!state.editingItemState?.isGroup) return 0;
    return state.editingItemState.items.reduce((sum, entry) => sum + Math.max(1, Number(entry.grams) || 1), 0);
  }

  function getDishEditorTareWeight(plate) {
    if (!plate) return 0;
    if (state.editingItemState?.context === 'assistant' && state.editingItemState.tareEligible === false) return 0;
    return Math.max(0, Number(plate.weight) || 0);
  }

function setDishTotalGrams(total, updateInput = true) {
    if (!state.editingItemState?.isGroup) return;
    const items = state.editingItemState.items;
    const grams = distributeDishGrams(total, items.map(entry => entry.grams));
    items.forEach((entry, index) => { entry.grams = grams[index]; });
    state.editingItemState.totalGrams = grams.reduce((sum,value) => sum+value,0);
    if (updateInput) dishEditorElement('editItemGrams').value = state.editingItemState.totalGrams;
    const plate = state.appState.plates.find(p => p.id === state.editingItemState.plateId);
    if (plate) {
      const tareWeight = getDishEditorTareWeight(plate);
      const gross = state.editingItemState.totalGrams + tareWeight;
      dishEditorElement('editItemGrossGrams').value = gross;
      state.editingItemState.grossGrams = gross;
      if (state.editingItemState.context === 'assistant' && state.editingItemState.sourceGrossGrams != null) {
        state.editingItemState.sourceGrossGrams = gross;
      }
    }
    setEditWeightValidity(state.editingItemState.totalGrams);
    renderDishEditor();
    updateEditPreview(state.editingItemState.totalGrams);
    if (state.editingItemState.context === 'assistant') saveAssistantActionDraftHandler(state.editingItemState.messageId);
  }

function setDishIngredientName(index, value) {
    const entry = state.editingItemState?.items?.[index];
    if (!entry) return;
    entry.name = value;
    if (state.editingItemState.selectedIngredientIndex === index) {
      const title = dishEditorElement('dishSelectedTitle');
      if (title) title.textContent = value.trim() || 'Без назви';
    }
    if (state.editingItemState.context === 'assistant') saveAssistantActionDraftHandler(state.editingItemState.messageId);
  }

function setDishIngredientGrams(index, value) {
    if (!state.editingItemState?.isGroup) return;
    const items = state.editingItemState.items;
    if (!items[index]) return;
    const total = getDishTotalGrams();
    const requested = Math.max(1, Math.round(Number(value) || 1));
    if (items.length === 1) {
      items[0].grams = requested;
      state.editingItemState.totalGrams = requested;
    } else {
      const target = Math.min(requested, Math.max(1, total - (items.length - 1)));
      const others = items.map((entry, i) => i === index ? 0 : entry.grams);
      const rest = distributeDishGrams(total - target, others.filter((_,i) => i !== index));
      let cursor = 0;
      items.forEach((entry, i) => { entry.grams = i === index ? target : rest[cursor++]; });
      state.editingItemState.totalGrams = total;
    }
    dishEditorElement('editItemGrams').value = state.editingItemState.totalGrams;
    const plate = state.appState.plates.find(p => p.id === state.editingItemState.plateId);
    if (plate) {
      const tareWeight = getDishEditorTareWeight(plate);
      const gross = state.editingItemState.totalGrams + tareWeight;
      dishEditorElement('editItemGrossGrams').value = gross;
      state.editingItemState.grossGrams = gross;
    }
    renderDishEditor();
    updateEditPreview(state.editingItemState.totalGrams);
    if (state.editingItemState.context === 'assistant') saveAssistantActionDraftHandler(state.editingItemState.messageId);
  }

function setDishIngredientShare(value) {
    if (!state.editingItemState?.isGroup || state.editingItemState.items.length < 2) return;
    const editState = state.editingItemState;
    const index = editState.selectedIngredientIndex;
    const total = getDishTotalGrams();
    const count = editState.items.length;
    const maxGrams = Math.max(1, total - (count - 1));
    const targetGrams = Math.max(1, Math.min(maxGrams, Math.round(total * Number(value) / 100)));
    const otherIndexes = editState.items.map((_,i) => i).filter(i => i !== index);
    const otherWeights = otherIndexes.map(i => editState.items[i].grams);
    const redistributed = distributeDishGrams(total - targetGrams, otherWeights);
    editState.items[index].grams = targetGrams;
    otherIndexes.forEach((itemIndex, n) => { editState.items[itemIndex].grams = redistributed[n]; });
    editState.totalGrams = total;
    dishEditorElement('editItemGrams').value = total;
    const plate = state.appState.plates.find(p => p.id === editState.plateId);
    if (plate) {
      const tareWeight = getDishEditorTareWeight(plate);
      const gross = total + tareWeight;
      dishEditorElement('editItemGrossGrams').value = gross;
      editState.grossGrams = gross;
    }
    refreshDishEditorVisuals();
    updateEditPreview(total);
    if (state.editingItemState.context === 'assistant') saveAssistantActionDraftHandler(state.editingItemState.messageId);
  }

function selectDishIngredient(index) {
    if (!state.editingItemState?.isGroup || !state.editingItemState.items[index]) return;
    state.editingItemState.selectedIngredientIndex = index;
    renderDishEditor();
  }

function focusDishIngredient(index) {
    if (!state.editingItemState?.isGroup || !state.editingItemState.items[index]) return;
    state.editingItemState.selectedIngredientIndex = index;
    refreshDishEditorVisuals(false);
  }

function removeDishIngredient(index) {
    if (!state.editingItemState?.isGroup) return;
    if (state.editingItemState.items.length <= 1) {
      showToast('У тарілці має залишитися хоча б один складник', '⚠️');
      return;
    }
    state.editingItemState.items.splice(index, 1);
    state.editingItemState.selectedIngredientIndex = Math.max(0, Math.min(state.editingItemState.selectedIngredientIndex, state.editingItemState.items.length - 1));
    state.editingItemState.totalGrams = getDishTotalGrams();
    dishEditorElement('editItemGrams').value = state.editingItemState.totalGrams;
    const plate = state.appState.plates.find(p => p.id === state.editingItemState.plateId);
    if (plate) {
      const tareWeight = getDishEditorTareWeight(plate);
      const gross = state.editingItemState.totalGrams + tareWeight;
      dishEditorElement('editItemGrossGrams').value = gross;
      state.editingItemState.grossGrams = gross;
    }
    renderDishEditor();
    updateEditPreview(state.editingItemState.totalGrams);
    if (state.editingItemState.context === 'assistant') saveAssistantActionDraftHandler(state.editingItemState.messageId);
  }

const DISH_SLICE_COLORS = ['#D8B98A','#0A84FF','#FF9F0A','#BF5AF2','#FF6482','#64D2FF','#A1A1AA','#D0A5FF'];

function dishSlicePath(startAngle, endAngle, radius = 96) {
    const cx = 120, cy = 120;
    const start = { x: cx + radius * Math.cos(startAngle), y: cy + radius * Math.sin(startAngle) };
    const end = { x: cx + radius * Math.cos(endAngle), y: cy + radius * Math.sin(endAngle) };
    const large = endAngle - startAngle > Math.PI ? 1 : 0;
    return `M ${cx} ${cy} L ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)} Z`;
  }

  function buildDishPieSvg() {
    const items = state.editingItemState?.items || [];
    const total = Math.max(1, getDishTotalGrams());
    let angle = -Math.PI / 2;
    const parts = [
      '<circle cx="120" cy="126" r="111" fill="rgba(0,0,0,.26)"/>',
      '<circle cx="120" cy="120" r="111" fill="#D7D4CF" opacity=".14"/>'
    ];
    items.forEach((entry,index) => {
      const share = Math.max(0, Number(entry.grams) || 0) / total;
      const sweep = Math.PI * 2 * share;
      const start = angle, end = angle + sweep;
      const selected = index === state.editingItemState.selectedIngredientIndex;
      const radius = selected ? 101 : 96;
      let path;
      if (share >= .9999) path = '<circle cx="120" cy="120" r="96" fill="' + DISH_SLICE_COLORS[index % DISH_SLICE_COLORS.length] + '" />';
      else path = `<path class="dish-pie-slice ${selected ? 'selected' : ''}" d="${dishSlicePath(start,end,radius)}" fill="${DISH_SLICE_COLORS[index % DISH_SLICE_COLORS.length]}" onclick="selectDishIngredient(${index})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();selectDishIngredient(${index})}" role="button" tabindex="0" aria-label="${esc(entry.name)} ${Math.round(share*100)} відсотків" />`;
      parts.push(path);
      if (share >= .075) {
        const mid = start + sweep / 2;
        const labelRadius = radius * .62;
        const x = 120 + Math.cos(mid) * labelRadius;
        const y = 120 + Math.sin(mid) * labelRadius;
        parts.push(`<text class="dish-pie-label" x="${x.toFixed(1)}" y="${y.toFixed(1)}">${Math.round(share*100)}%</text>`);
      }
      angle = end;
    });
    parts.push('<circle cx="120" cy="120" r="111" fill="none" stroke="#9A9A9F" stroke-opacity=".3" stroke-width="5"/>');
    return parts.join('');
  }

function refreshDishEditorVisuals(updateList = true) {
    if (!state.editingItemState?.isGroup) return;
    const items = state.editingItemState.items;
    const total = Math.max(1,getDishTotalGrams());
    const index = Math.max(0,Math.min(state.editingItemState.selectedIngredientIndex,items.length-1));
    state.editingItemState.selectedIngredientIndex = index;
    const selected = items[index];
    const share = selected ? selected.grams / total * 100 : 0;
    const svg = dishEditorElement('dishPieSvg');
    if (svg) svg.innerHTML = buildDishPieSvg();
    const title = dishEditorElement('dishSelectedTitle');
    const meta = dishEditorElement('dishSelectedMeta');
    if (title) title.textContent = selected?.name || '';
    if (meta) meta.textContent = selected ? `${selected.grams} г · ${formatOneDecimal(share)}%` : '—';
    const value = dishEditorElement('dishShareValue');
    if (value) value.textContent = `${Math.round(share)}%`;
    const slider = dishEditorElement('dishShareSlider');
    if (slider) {
      slider.value = String(Math.max(1,Math.min(99,Math.round(share))));
      slider.style.setProperty('--range-progress', `${Math.max(1,Math.min(99,share))}%`);
      slider.disabled = items.length < 2;
      slider.max = String(Math.max(1,Math.floor(100*(total-(items.length-1))/total)));
    }
    const count = dishEditorElement('dishIngredientCount');
    if (count) count.textContent = `${items.length} ${items.length === 1 ? 'продукт' : items.length < 5 ? 'продукти' : 'продуктів'}`;
    const list = dishEditorElement('dishIngredientsList');
    if (list && updateList) list.innerHTML = items.map((entry,i) => {
      const pct = entry.grams / total * 100;
      return `<div class="dish-ingredient-row ${i===index?'selected':''}" onclick="selectDishIngredient(${i})">
        <span class="dish-ingredient-dot" style="background:${DISH_SLICE_COLORS[i % DISH_SLICE_COLORS.length]}"></span>
        <input class="dish-ingredient-name" type="text" value="${esc(entry.name)}" aria-label="Назва інгредієнта" onclick="event.stopPropagation()" onfocus="focusDishIngredient(${i})" oninput="setDishIngredientName(${i},this.value)" />
        <input class="dish-ingredient-grams" type="number" inputmode="numeric" min="1" max="10000" value="${entry.grams}" aria-label="Вага в грамах" onclick="event.stopPropagation()" onchange="setDishIngredientGrams(${i},this.value)" />
        <span class="dish-ingredient-percent">${formatOneDecimal(pct)}%</span>
        <button type="button" class="dish-remove-ingredient" aria-label="Прибрати інгредієнт" onclick="event.stopPropagation();removeDishIngredient(${i})">×</button>
      </div>`;
    }).join('');
    else if (list) list.querySelectorAll('.dish-ingredient-row').forEach((row,i) => row.classList.toggle('selected', i === index));
  }

function renderDishEditor() {
    refreshDishEditorVisuals();
  }

function setEditWeightValidity(netGrams) {
    if (!state.editingItemState) return true;
    const isValid = Number.isFinite(netGrams) && netGrams > 0;
    state.editingItemState.hasInvalidWeight = !isValid;
    const gramsInput = dishEditorElement('editItemGrams');
    if (gramsInput) {
      gramsInput.classList.toggle('text-[#FF453A]', !isValid);
      gramsInput.classList.toggle('text-[#D8B98A]', isValid);
    }
    const saveButton = state.editingItemState.context === 'assistant'
      ? document.querySelector('#assistantActionModalFooter .assistant-action-modal-confirm')
      : document.querySelector('#editSheet button[onclick="saveEditingItem()"]');
    if (saveButton && !state.editingItemState.isSaving) {
      saveButton.disabled = !isValid;
      saveButton.classList.toggle('pointer-events-none', !isValid);
    }
    return isValid;
  }

function syncEditPlateUI(currentNetGrams) {
    if (!state.editingItemState) return;
    const plateSelect = dishEditorElement('editItemPlateSelect');
    const plateId = plateSelect?.value || '';
    state.editingItemState.plateId = plateId;
    const plate = state.appState.plates.find(p => p.id === plateId);
    const grossRow = dishEditorElement('editGrossRow');
    const net = state.editingItemState.isGroup ? getDishTotalGrams() : currentNetGrams;

    if (plate) {
      grossRow.classList.remove('hidden');
      const grossInp = dishEditorElement('editItemGrossGrams');
      const tareWeight = getDishEditorTareWeight(plate);
      const parsedGross = parseInt(grossInp.value, 10);
      const grossVal = Number.isFinite(parsedGross) && parsedGross >= 0 ? parsedGross : (net + tareWeight);
      grossInp.value = grossVal;
      const netVal = grossVal - tareWeight;
      if (!state.editingItemState.isGroup) {
        dishEditorElement('editItemGrams').value = netVal;
        dishEditorElement('editItemSlider').value = Math.max(10, Math.min(800, netVal));
      } else if (netVal <= 0 || netVal < state.editingItemState.items.length) {
        dishEditorElement('editItemGrams').value = netVal;
      }
      if (state.editingItemState.context === 'assistant') state.editingItemState.grossGrams = grossVal;
      setEditWeightValidity(netVal);
      updateEditPreview(netVal > 0 ? (state.editingItemState.isGroup && netVal >= state.editingItemState.items.length ? net : netVal) : 0);
    } else {
      grossRow.classList.add('hidden');
      state.editingItemState.grossGrams = null;
      setEditWeightValidity(net);
      updateEditPreview(net);
    }
  }

function handleEditPlateChange() {
    if (!state.editingItemState) return;
    const netNow = state.editingItemState.isGroup ? getDishTotalGrams() : (parseInt(dishEditorElement('editItemGrams').value, 10) || 100);
    const plateId = dishEditorElement('editItemPlateSelect').value;
    const plate = state.appState.plates.find(p => p.id === plateId);
    const previousPlateId = state.editingItemState.plateId || '';
    state.editingItemState.plateId = plateId;
    if (plate) {
      const tareWeight = getDishEditorTareWeight(plate);
      const explicitGross = state.editingItemState.context === 'assistant' &&
        state.editingItemState.tareEligible !== false &&
        Number(state.editingItemState.sourceGrossGrams) > 0
        ? Math.round(Number(state.editingItemState.sourceGrossGrams))
        : null;
      const gross = explicitGross != null ? explicitGross : (Math.max(1, netNow) + tareWeight);
      const net = gross - tareWeight;
      dishEditorElement('editItemGrossGrams').value = gross;
      state.editingItemState.grossGrams = gross;
      if (explicitGross != null && state.editingItemState.isGroup && net >= state.editingItemState.items.length) {
        setDishTotalGrams(net);
      } else if (explicitGross == null && state.editingItemState.context === 'assistant' && state.editingItemState.sourceGrossGrams != null) {
        state.editingItemState.sourceGrossGrams = gross;
      }
    } else {
      state.editingItemState.grossGrams = null;
      if (previousPlateId && state.editingItemState.context === 'assistant' &&
          state.editingItemState.tareEligible !== false && Number(state.editingItemState.sourceGrossGrams) > 0 &&
          state.editingItemState.isGroup) {
        setDishTotalGrams(Math.round(Number(state.editingItemState.sourceGrossGrams)));
      }
    }
    syncEditPlateUI(Math.max(1, netNow));
    if (state.editingItemState.context === 'assistant') saveAssistantActionDraftHandler(state.editingItemState.messageId);
  }

function handleEditGrossInput() {
    if (!state.editingItemState) return;
    const plate = state.appState.plates.find(p => p.id === state.editingItemState.plateId);
    if (!plate) return;
    const rawValue = String(dishEditorElement('editItemGrossGrams').value || '').trim();
    const parsedGross = rawValue === '' ? 0 : parseInt(rawValue, 10);
    const grossVal = Number.isFinite(parsedGross) ? Math.max(0, parsedGross) : 0;
    const tareWeight = getDishEditorTareWeight(plate);
    const netVal = grossVal - tareWeight;
    state.editingItemState.grossGrams = rawValue === '' ? null : grossVal;
    if (state.editingItemState.context === 'assistant' && state.editingItemState.sourceGrossGrams != null) {
      state.editingItemState.sourceGrossGrams = state.editingItemState.grossGrams;
    }
    if (netVal <= 0) {
      dishEditorElement('editItemGrams').value = netVal;
      if (!state.editingItemState.isGroup) dishEditorElement('editItemSlider').value = 10;
      setEditWeightValidity(netVal);
      updateEditPreview(0);
    } else if (state.editingItemState.isGroup) {
      if (netVal < state.editingItemState.items.length) {
        dishEditorElement('editItemGrams').value = netVal;
        setEditWeightValidity(netVal);
        updateEditPreview(netVal);
      } else {
        setEditWeightValidity(netVal);
        setDishTotalGrams(netVal);
      }
    } else {
      dishEditorElement('editItemGrams').value = netVal;
      dishEditorElement('editItemSlider').value = Math.min(800, netVal);
      setEditWeightValidity(netVal);
      updateEditPreview(netVal);
    }
    if (state.editingItemState.context === 'assistant') saveAssistantActionDraftHandler(state.editingItemState.messageId);
  }

function closeEditSheet() {
    if (state.editingItemState?.isSaving) return;
    const stateBeingClosed = state.editingItemState;
    const bd = document.getElementById('editBackdrop');
    const sh = document.getElementById('editSheet');
    const session = ++editSheetSession;
    if (editSheetCloseTimer) clearTimeout(editSheetCloseTimer);
    bd.classList.remove('open');
    sh.classList.remove('open');
    editSheetCloseTimer = setTimeout(() => {
      editSheetCloseTimer = null;
      if (session !== editSheetSession || sh.classList.contains('open')) return;
      sh.scrollTop = 0;
      bd.classList.remove('visible');
      sh.classList.remove('visible');
      if (state.editingItemState === stateBeingClosed) state.editingItemState = null;
    }, 340);
  }

function updateEditPreview(grams) {
    if (!state.editingItemState) return;
    let nutrition;
    if (Number(grams) <= 0) {
      nutrition = { kcal:0, protein:0, fat:0, carb:0 };
    } else if (state.editingItemState.isGroup) {
      const currentTotal = getDishTotalGrams();
      const ratio = currentTotal > 0 ? Number(grams) / currentTotal : 1;
      nutrition = state.editingItemState.items.reduce((sum, entry) => ({
        kcal: sum.kcal + entry.perGram.kcal * entry.grams * ratio,
        protein: sum.protein + entry.perGram.protein * entry.grams * ratio,
        fat: sum.fat + entry.perGram.fat * entry.grams * ratio,
        carb: sum.carb + entry.perGram.carb * entry.grams * ratio
      }), { kcal:0, protein:0, fat:0, carb:0 });
    } else {
      const g = Math.max(1, Number(grams) || 0);
      const pg = state.editingItemState.perGram;
      nutrition = { kcal:pg.kcal*g, protein:pg.protein*g, fat:pg.fat*g, carb:pg.carb*g };
    }
    dishEditorElement('previewKcal').textContent = `${Math.round(nutrition.kcal)} ккал`;
    dishEditorElement('previewProtein').textContent = `${formatOneDecimal(nutrition.protein)} г`;
    dishEditorElement('previewFat').textContent = `${formatOneDecimal(nutrition.fat)} г`;
    dishEditorElement('previewCarb').textContent = `${formatOneDecimal(nutrition.carb)} г`;
  }

  document.getElementById('editItemSlider').addEventListener('input', (e) => {
    if (state.editingItemState?.isGroup) return;
    const netVal = parseInt(e.target.value, 10);
    dishEditorElement('editItemGrams').value = netVal;
    const plate = state.appState.plates.find(p => p.id === state.editingItemState?.plateId);
    if (plate) {
      const grossVal = netVal + plate.weight;
      dishEditorElement('editItemGrossGrams').value = grossVal;
      state.editingItemState.grossGrams = grossVal;
    }
    setEditWeightValidity(netVal);
    updateEditPreview(netVal);
  });

  dishEditorElement('editItemGrams').addEventListener('input', (e) => {
    if (!state.editingItemState) return;
    const raw = String(e.target.value || '').trim();
    const parsed = parseInt(raw, 10);
    const plate = state.appState.plates.find(p => p.id === state.editingItemState?.plateId);
    if (raw === '' || !Number.isFinite(parsed) || parsed <= 0) {
      setEditWeightValidity(Number.isFinite(parsed) ? parsed : 0);
      updateEditPreview(0);
      if (plate && Number.isFinite(parsed)) {
        const grossVal = Math.max(0, parsed + getDishEditorTareWeight(plate));
        dishEditorElement('editItemGrossGrams').value = grossVal;
        state.editingItemState.grossGrams = grossVal;
      }
      return;
    }
    const netVal = parsed;
    setEditWeightValidity(netVal);
    if (state.editingItemState.isGroup) {
      if (plate) {
        const grossVal = netVal + getDishEditorTareWeight(plate);
        dishEditorElement('editItemGrossGrams').value = grossVal;
        state.editingItemState.grossGrams = grossVal;
      }
      if (netVal >= state.editingItemState.items.length) setDishTotalGrams(netVal, false);
      else updateEditPreview(netVal);
      return;
    }
    dishEditorElement('editItemSlider').value = Math.min(800, netVal);
    if (plate) {
      const grossVal = netVal + plate.weight;
      dishEditorElement('editItemGrossGrams').value = grossVal;
      state.editingItemState.grossGrams = grossVal;
    }
    updateEditPreview(netVal);
  });

function assistantActionTotalGramsChanged() {
    if (state.editingItemState?.context !== 'assistant' || !state.editingItemState.isGroup) return;
    const input = dishEditorElement('editItemGrams');
    const raw = String(input?.value || '').trim();
    const parsed = parseInt(raw, 10);
    const plate = state.appState.plates.find(p => p.id === state.editingItemState?.plateId);
    if (raw === '' || !Number.isFinite(parsed) || parsed <= 0) {
      setEditWeightValidity(Number.isFinite(parsed) ? parsed : 0);
      updateEditPreview(0);
      if (plate && Number.isFinite(parsed)) {
        const grossVal = Math.max(0, parsed + getDishEditorTareWeight(plate));
        dishEditorElement('editItemGrossGrams').value = grossVal;
        state.editingItemState.grossGrams = grossVal;
      }
      saveAssistantActionDraftHandler(state.editingItemState.messageId);
      return;
    }
    setEditWeightValidity(parsed);
    if (parsed >= state.editingItemState.items.length) {
      setDishTotalGrams(parsed, false);
    } else {
      if (plate) {
        const grossVal = parsed + getDishEditorTareWeight(plate);
        dishEditorElement('editItemGrossGrams').value = grossVal;
        state.editingItemState.grossGrams = grossVal;
      }
      updateEditPreview(parsed);
    }
    saveAssistantActionDraftHandler(state.editingItemState.messageId);
  }

function selectEditMeal(mealId) {
    if (state.editingItemState) state.editingItemState.meal = mealId;
    (dishEditorElement('editMealSelector')?.querySelectorAll('button') || []).forEach(btn => {
      btn.className = btn.dataset.meal === mealId
        ? 'py-1.5 rounded-[9px] text-[12px] font-semibold bg-[#1C1C1E] text-white shadow transition'
        : 'py-1.5 rounded-[9px] text-[12px] font-medium text-[#8E8E93] transition';
    });
    if (state.editingItemState?.context === 'assistant') saveAssistantActionDraftHandler(state.editingItemState.messageId);
  }

  async function recalculateEditedFoodWithGemini(name, grams, meal) {
    const key = (state.appState.apiKey || '').trim();
    if (!key) throw new Error('Gemini не налаштований. Додай API-ключ у налаштуваннях.');
    const mealNames = { breakfast: 'сніданок', lunch: 'обід', dinner: 'вечеря', snack: 'перекус' };
    const extraInstruction = `Зараз потрібно ПЕРЕРАХУВАТИ КБЖВ ОДНІЄЇ конкретної страви після редагування її назви. Поверни рівно один елемент JSON-масиву. Вага вже є чистою їстівною вагою без посуду: ${grams} г. Не змінюй цю вагу і не віднімай тару. Прийом їжі: ${mealNames[meal] || 'перекус'}. Оціни калорії, білки, жири та вуглеводи саме для цієї кількості. Не додавай інші продукти, яких немає в назві. Формат: [{"name":${JSON.stringify(name)},"meal":"${meal}","grams":${grams},"kcal":0,"protein":0,"fat":0,"carb":0}].`;
    const model = state.appState.geminiModel || 'gemini-2.5-flash';
    const raw = await geminiRequest(
      model,
      key,
      buildGeminiSystemInstruction(null, extraInstruction),
      `Перерахуй КБЖВ для страви «${name}», чиста вага ${grams} г. Поверни лише JSON-масив з одним елементом.`
    );
    const parsed = parseGeminiFoodResponse(raw);
    if (!parsed.length) throw new Error('Gemini не повернув розрахунок.');
    return parsed[0];
  }

  async function recalculateEditedDishNames(changedItems, meal) {
    const key = (state.appState.apiKey || '').trim();
    if (!key) throw new Error('Gemini не налаштований. Додай API-ключ у налаштуваннях.');
    const model = state.appState.geminiModel || 'gemini-2.5-flash';
    const mealNames = { breakfast:'сніданок', lunch:'обід', dinner:'вечеря', snack:'перекус' };
    const descriptions = changedItems.map((item,index) => `${index+1}. ${item.name} — чиста вага ${item.grams} г`).join('\n');
    const instruction = `Перерахуй КБЖВ для кожного з перелічених інгредієнтів ОКРЕМО. Не об'єднуй їх в одну страву. Для кожного збережи точну назву та вказану чисту вагу. Прийом їжі: ${mealNames[meal] || 'перекус'}. Поверни JSON-масив рівно з ${changedItems.length} елементів у тому самому порядку, один елемент на кожен рядок. Не додавай жодних не зазначених інгредієнтів. Усі kcal/protein/fat/carb мають бути для вказаної ваги, а не на 100 г. Формат: [{"name":"...","meal":"${meal}","grams":100,"kcal":0,"protein":0,"fat":0,"carb":0}].`;
    const raw = await geminiRequest(model, key, buildGeminiSystemInstruction(null, instruction), `Перерахуй окремо такі інгредієнти:\n${descriptions}\nПоверни лише JSON-масив.`);
    const parsed = parseGeminiFoodResponse(raw);
    if (parsed.length !== changedItems.length) throw new Error(`Gemini повернув ${parsed.length} позицій замість ${changedItems.length}.`);
    return parsed;
  }

async function saveEditingItem() {
    if (!state.editingItemState || state.editingItemState.isSaving) return;
    const allItems = state.appState.logs[state.selectedDateKey] || [];
    const editState = state.editingItemState;
    const saveButton = document.querySelector('#editSheet button[onclick="saveEditingItem()"]');
    const previousButtonText = saveButton ? saveButton.textContent : 'Зберегти зміни';
    const time = document.getElementById('editItemTime').value || getCurrentTimeStr();
    const meal = editState.meal;
    const plate = state.appState.plates.find(p => p.id === editState.plateId);
    const parsedGrams = parseInt(dishEditorElement('editItemGrams').value, 10);
    if (editState.hasInvalidWeight || !Number.isFinite(parsedGrams) || parsedGrams <= 0) {
      showToast('Вага їжі має бути більшою за 0 г', '⚠️');
      return;
    }
    if (editState.isGroup && parsedGrams < editState.items.length) {
      showToast(`Вага має бути не менше ${editState.items.length} г`, '⚠️');
      return;
    }
    const newGrams = parsedGrams;
    const grossVal = plate ? (parseInt(dishEditorElement('editItemGrossGrams').value, 10) || newGrams + plate.weight) : null;

    if (editState.isGroup) {
      if (!editState.items.length) return;
      const liveItems = editState.items.map(entry => ({
        ...entry,
        name: String(entry.name || '').trim() || entry.originalName,
        grams: Math.max(1, Math.round(Number(entry.grams) || 1))
      }));
      const changed = liveItems.filter(entry => entry.name.localeCompare(String(entry.originalName || ''), 'uk', { sensitivity:'base' }) !== 0);
      let recalculatedById = new Map();
      if (changed.length) {
        if (!(state.appState.apiKey || '').trim()) {
          showToast('Для перерахунку змінених інгредієнтів потрібен Gemini API-ключ', '⚠️');
          return;
        }
        editState.isSaving = true;
        if (saveButton) { saveButton.disabled = true; saveButton.textContent = 'Gemini перераховує…'; saveButton.classList.add('opacity-60'); }
        try {
          const recalculated = await recalculateEditedDishNames(changed, meal);
          changed.forEach((entry,index) => recalculatedById.set(entry.id, recalculated[index]));
        } catch (error) {
          const message = String(error.message || 'Невідома помилка').replace(/\s+/g,' ').slice(0,180);
          showToast(`Не вдалося перерахувати: ${message}`, '⚠️');
          editState.isSaving = false;
          if (saveButton) { saveButton.disabled = false; saveButton.textContent = previousButtonText; saveButton.classList.remove('opacity-60'); }
          return;
        }
      }

      const keepIds = new Set(liveItems.map(entry => entry.id));
      const originalGroup = allItems.filter(entry => entry.dishId === editState.dishId);
      originalGroup.forEach(entry => { if (!keepIds.has(entry.id)) state.appState.tombstones[entry.id] = Date.now(); });
      state.appState.logs[state.selectedDateKey] = allItems.filter(entry => entry.dishId !== editState.dishId || keepIds.has(entry.id));
      const currentLog = state.appState.logs[state.selectedDateKey];

      liveItems.forEach((entry,index) => {
        const recalculated = recalculatedById.get(entry.id);
        const grams = entry.grams;
        const nutrition = recalculated ? {
          kcal: Number(recalculated.kcal) || 0,
          protein: Number(recalculated.protein) || 0,
          fat: Number(recalculated.fat) || 0,
          carb: Number(recalculated.carb) || 0
        } : {
          kcal: Math.round(entry.perGram.kcal * grams),
          protein: Math.round(entry.perGram.protein * grams * 10) / 10,
          fat: Math.round(entry.perGram.fat * grams * 10) / 10,
          carb: Math.round(entry.perGram.carb * grams * 10) / 10
        };
        const originalIndex = currentLog.findIndex(original => original.id === entry.id);
        const updated = {
          ...entry,
          mod: Date.now(),
          name: entry.name,
          meal,
          time,
          grams,
          dishId: editState.dishId,
          plateId: index === 0 && plate ? plate.id : null,
          grossGrams: index === 0 && plate ? grossVal : null,
          plateNote: index === 0 && plate ? `${grossVal} г − ${plate.weight} г тари` : null,
          ...nutrition
        };
        delete updated.originalName; delete updated.originalGrams; delete updated.perGram;
        if (originalIndex >= 0) currentLog[originalIndex] = updated;
      });
      editState.isSaving = false;
      if (saveButton) { saveButton.disabled = false; saveButton.textContent = previousButtonText; saveButton.classList.remove('opacity-60'); }
      const targetDate = document.getElementById('editItemDate')?.value || state.selectedDateKey;
    if (targetDate !== state.selectedDateKey) {
      const src = state.appState.logs[state.selectedDateKey] || [];
      const toMove = src.filter(it => editState.isGroup ? it.dishId === editState.dishId : it.id === editState.id);
      state.appState.logs[state.selectedDateKey] = src.filter(it => editState.isGroup ? it.dishId !== editState.dishId : it.id !== editState.id);
      if (!state.appState.logs[targetDate]) state.appState.logs[targetDate] = [];
      state.appState.logs[targetDate].push(...toMove);
      state.selectedDateKey = targetDate;
    }
    persistState(); closeEditSheet(); renderDiary();
      showToast(changed.length ? 'Складник змінено, Gemini оновив КБЖВ' : 'Тарілку оновлено', changed.length ? '✨' : '✅');
      return;
    }

    const idx = allItems.findIndex(i => i.id === editState.id);
    if (idx === -1) return;
    const newName = document.getElementById('editItemName').value.trim() || allItems[idx].name;
    const { perGram } = editState;
    const nameChanged = newName.localeCompare(String(editState.originalName || allItems[idx].name), 'uk', { sensitivity:'base' }) !== 0;
    let nutrition = {
      kcal: Math.round(perGram.kcal * newGrams),
      protein: Math.round(perGram.protein * newGrams * 10) / 10,
      fat: Math.round(perGram.fat * newGrams * 10) / 10,
      carb: Math.round(perGram.carb * newGrams * 10) / 10
    };
    if (nameChanged) {
      if (!(state.appState.apiKey || '').trim()) { showToast('Для перерахунку назви спочатку налаштуй Gemini у налаштуваннях', '⚠️'); return; }
      editState.isSaving = true;
      if (saveButton) { saveButton.disabled = true; saveButton.textContent = 'Gemini перераховує…'; saveButton.classList.add('opacity-60'); }
      try {
        const recalculated = await recalculateEditedFoodWithGemini(newName, newGrams, meal);
        nutrition = { kcal:recalculated.kcal, protein:recalculated.protein, fat:recalculated.fat, carb:recalculated.carb };
      } catch (error) {
        const message = String(error.message || 'Невідома помилка').replace(/\s+/g, ' ').slice(0, 150);
        showToast(`Не вдалося перерахувати КБЖВ: ${message}`, '⚠️');
        editState.isSaving = false;
        if (saveButton) { saveButton.disabled = false; saveButton.textContent = previousButtonText; saveButton.classList.remove('opacity-60'); }
        return;
      }
    }
    allItems[idx] = {
      ...allItems[idx], mod:Date.now(), name:newName, meal, time, grams:newGrams,
      plateId:plate ? plate.id : null, grossGrams:grossVal,
      plateNote:plate ? `${grossVal}г − ${plate.weight}г` : null,
      ...nutrition
    };
    editState.isSaving = false;
    if (saveButton) { saveButton.disabled = false; saveButton.textContent = previousButtonText; saveButton.classList.remove('opacity-60'); }
    const targetDate = document.getElementById('editItemDate')?.value || state.selectedDateKey;
    if (targetDate !== state.selectedDateKey) {
      const src = state.appState.logs[state.selectedDateKey] || [];
      const toMove = src.filter(it => editState.isGroup ? it.dishId === editState.dishId : it.id === editState.id);
      state.appState.logs[state.selectedDateKey] = src.filter(it => editState.isGroup ? it.dishId !== editState.dishId : it.id !== editState.id);
      if (!state.appState.logs[targetDate]) state.appState.logs[targetDate] = [];
      state.appState.logs[targetDate].push(...toMove);
      state.selectedDateKey = targetDate;
    }
    persistState(); closeEditSheet(); renderDiary();
    showToast(nameChanged ? 'Назву змінено, КБЖВ перераховано Gemini' : 'Запис оновлено', nameChanged ? '✨' : '✅');
  }

function deleteEditingItem() {
  if (!state.editingItemState) return;
  const editState = state.editingItemState;
  const sourceDate = state.selectedDateKey;
  const allItems = state.appState.logs[sourceDate] || [];
  const removed = editState.isGroup
    ? allItems.filter(item => item.dishId === editState.dishId)
    : allItems.filter(item => item.id === editState.id);
  const removedIds = removed.map(i => i.id);
  removed.forEach(item => { state.appState.tombstones[item.id] = Date.now(); });
  state.appState.logs[sourceDate] = allItems.filter(item => editState.isGroup ? item.dishId !== editState.dishId : item.id !== editState.id);
  persistState();
  closeEditSheet();
  renderDiary();
  showToast(editState.isGroup ? 'Тарілку видалено' : 'Запис видалено', '🗑️', {
    onUndo: () => {
      if (!state.appState.logs[sourceDate]) state.appState.logs[sourceDate] = [];
      state.appState.logs[sourceDate].push(...removed);
      removedIds.forEach(id => { delete state.appState.tombstones[id]; });
      persistState();
      renderDiary();
      showToast('Запис відновлено', '↩️');
    }
  });
}

function saveEditingToFavorites() {
  if (!state.editingItemState) return;
  const editState = state.editingItemState;
  const parsedGrams = parseInt(dishEditorElement('editItemGrams').value, 10);
  if (editState.hasInvalidWeight || !Number.isFinite(parsedGrams) || parsedGrams <= 0) {
    showToast('Вага їжі має бути більшою за 0 г', '⚠️');
    return;
  }
  if (!Array.isArray(state.appState.favorites)) state.appState.favorites = [];
  const items = editState.isGroup
    ? editState.items.map(it => ({
        name: String(it.name || '').trim() || 'Інгредієнт',
        grams: Math.max(1, Math.round(Number(it.grams) || 1)),
        kcal: Math.round(Number(it.perGram.kcal) * Number(it.grams)),
        protein: Math.round(Number(it.perGram.protein) * Number(it.grams) * 10) / 10,
        fat: Math.round(Number(it.perGram.fat) * Number(it.grams) * 10) / 10,
        carb: Math.round(Number(it.perGram.carb) * Number(it.grams) * 10) / 10
      }))
    : (() => {
        const g = Math.max(1, Number(dishEditorElement('editItemGrams').value) || 1);
        const name = document.getElementById('editItemName').value.trim() || editState.originalName;
        return [{
          name,
          grams: Math.round(g),
          kcal: Math.round(editState.perGram.kcal * g),
          protein: Math.round(editState.perGram.protein * g * 10) / 10,
          fat: Math.round(editState.perGram.fat * g * 10) / 10,
          carb: Math.round(editState.perGram.carb * g * 10) / 10
        }];
      })();

  const title = items.map(x => x.name).join(' · ');
  const grams = items.reduce((s, x) => s + x.grams, 0);
  const kcal = items.reduce((s, x) => s + x.kcal, 0);
  state.appState.favorites.unshift({
    id: 'fav_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
    mod: Date.now(),
    title,
    meal: editState.meal || 'snack',
    grams,
    kcal,
    items
  });
  persistState();
  showToast('Додано в Мої страви', '★');
}

function duplicateEditingToToday() {
  if (!state.editingItemState) return;
  const editState = state.editingItemState;
  const parsedGrams = parseInt(dishEditorElement('editItemGrams').value, 10);
  if (editState.hasInvalidWeight || !Number.isFinite(parsedGrams) || parsedGrams <= 0) {
    showToast('Вага їжі має бути більшою за 0 г', '⚠️');
    return;
  }
  const targetDate = document.getElementById('editItemDate')?.value || state.TODAY_KEY;
  if (!state.appState.logs[targetDate]) state.appState.logs[targetDate] = [];
  const now = Date.now();
  const time = getCurrentTimeStr();
  if (editState.isGroup) {
    const dishId = `dup_dish_${now}`;
    editState.items.forEach((it, idx) => {
      const g = Math.max(1, Math.round(Number(it.grams) || 1));
      state.appState.logs[targetDate].push({
        id: `dup_${now}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        dishId,
        mod: now,
        meal: editState.meal || 'snack',
        time,
        name: String(it.name || '').trim() || 'Інгредієнт',
        grams: g,
        kcal: Math.round(it.perGram.kcal * g),
        protein: Math.round(it.perGram.protein * g * 10) / 10,
        fat: Math.round(it.perGram.fat * g * 10) / 10,
        carb: Math.round(it.perGram.carb * g * 10) / 10
      });
    });
  } else {
    const g = Math.max(1, Math.round(Number(dishEditorElement('editItemGrams').value) || 1));
    const name = document.getElementById('editItemName').value.trim() || editState.originalName;
    state.appState.logs[targetDate].push({
      id: `dup_${now}_${Math.random().toString(36).slice(2, 5)}`,
      mod: now,
      meal: editState.meal || 'snack',
      time,
      name,
      grams: g,
      kcal: Math.round(editState.perGram.kcal * g),
      protein: Math.round(editState.perGram.protein * g * 10) / 10,
      fat: Math.round(editState.perGram.fat * g * 10) / 10,
      carb: Math.round(editState.perGram.carb * g * 10) / 10
    });
  }
  state.selectedDateKey = targetDate;
  persistState();
  closeEditSheet();
  renderDiary();
  showToast('Запис продубльовано', '📋');
}

window.KrykhtaDishEditor = { registerDishEditorCallbacks, openEditSheet, setDishTotalGrams, setDishIngredientName, setDishIngredientGrams, setDishIngredientShare, selectDishIngredient, focusDishIngredient, removeDishIngredient, DISH_SLICE_COLORS, dishSlicePath, refreshDishEditorVisuals, renderDishEditor, syncEditPlateUI, handleEditPlateChange, handleEditGrossInput, closeEditSheet, updateEditPreview, assistantActionTotalGramsChanged, selectEditMeal, saveEditingItem, deleteEditingItem, saveEditingToFavorites, duplicateEditingToToday };
})();
