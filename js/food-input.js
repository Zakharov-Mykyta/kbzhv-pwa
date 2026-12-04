(() => {
const { state, DEFAULT_GEMINI_PROMPT, persistState, showToast, esc, getCurrentTimeStr } = window.KrykhtaCore;
const { parseGeminiFoodResponse, normalizeItemsToTotalGrams, parseExplicitFoodGrams, hasMultipleExplicitFoodWeights } = window.KrykhtaUtils;
const { buildGeminiSystemInstruction, geminiRequest } = window.KrykhtaGemini;
const { renderDiary, closeCalendarSheet } = window.KrykhtaDiary;
const { switchTab } = window.KrykhtaDashboard;
let closeEditSheetHandler = () => {};
let sendMessageHandler = () => {};
function registerFoodInputCallbacks({ onCloseEditSheet, onSendMessage }) {
  if (onCloseEditSheet) closeEditSheetHandler = onCloseEditSheet;
  if (onSendMessage) sendMessageHandler = onSendMessage;
}

function quickAddItem(name, grams, kcal, protein, fat, carb, meal) {
  if (!state.appState.logs[state.selectedDateKey]) state.appState.logs[state.selectedDateKey] = [];
  state.appState.logs[state.selectedDateKey].push({
    id: 'item_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
    mod: Date.now(),
    meal,
    time: getCurrentTimeStr(),
    name, grams, kcal, protein, fat, carb
  });
  persistState();
  renderDiary();
  showToast(`Додано: ${name} (+${kcal} ккал)`);
}

function prefillMealHint(mealId) {
  const map = { breakfast: 'На сніданок ', lunch: 'На обід ', dinner: 'На вечерю ', snack: 'Перекус ' };
  switchTab('assistant');
  const input = document.getElementById('foodPromptInput');
  input.value = map[mealId] || '';
  updateComposerActions();
  input.focus();
}

function updateComposerActions() {
  const input = document.getElementById('foodPromptInput');
  const mic = document.getElementById('micBtn');
  const send = document.getElementById('foodSubmitBtn');
  if (!input || !mic || !send) return;
  const isRecording = mic.classList.contains('is-recording');
  const hasContent = Boolean(input.value.trim()) || Boolean(state.pendingFoodImage);
  mic.hidden = hasContent && !isRecording;
  send.hidden = !hasContent || isRecording;
}

function closeAttachmentMenu() {
  const attachmentMenu = document.getElementById('attachmentMenu');
  const attachmentMenuBtn = document.getElementById('attachmentMenuBtn');
  attachmentMenu?.classList.add('hidden');
  attachmentMenuBtn?.classList.remove('is-open');
  attachmentMenuBtn?.setAttribute('aria-expanded', 'false');
}

let _rec = null;
let _recCleanupTimer = null;

function resetVoiceRecognition(rec) {
  if (rec && _rec !== rec) return;
  _rec = null;
  if (_recCleanupTimer) { clearTimeout(_recCleanupTimer); _recCleanupTimer = null; }
  const banner = document.getElementById('voiceBanner');
  const mic = document.getElementById('micBtn');
  banner?.classList.add('hidden');
  mic?.classList.remove('is-recording');
  mic?.setAttribute('aria-pressed', 'false');
  updateComposerActions();
}

function scheduleVoiceCleanup(rec, delay = 1800) {
  if (_rec !== rec) return;
  if (_recCleanupTimer) clearTimeout(_recCleanupTimer);
  _recCleanupTimer = setTimeout(() => {
    if (_rec !== rec) return;
    try { rec.abort(); } catch (_) {}
    resetVoiceRecognition(rec);
  }, delay);
}

function cancelVoiceRecognitionForBackground() {
  const rec = _rec;
  if (!rec) return;
  resetVoiceRecognition(rec);
  try { rec.abort(); } catch (_) {}
}

function detectMealCategory(text) {
  const t = String(text || '').toLowerCase();
  if (t.includes('снідан')) return 'breakfast';
  if (t.includes('обід')) return 'lunch';
  if (t.includes('вечер')) return 'dinner';
  if (t.includes('перекус') || t.includes('кава') || t.includes('чай') || t.includes('яблук')) return 'snack';
  const h = new Date().getHours();
  if (h < 11) return 'breakfast';
  if (h < 16) return 'lunch';
  if (h < 21) return 'dinner';
  return 'snack';
}

function offlineSmartParse(promptText, activePlate = null) {
  let clean = String(promptText || '').trim();
  const meal = detectMealCategory(clean);
  const weightMatch = clean.match(/(\d+(?:[.,]\d+)?)\s*(г|гр|грам|грамів|мл|g|ml)/i);
  let grams = weightMatch ? Math.round(parseFloat(weightMatch[1].replace(',', '.'))) : null;
  let plateNote = null;
  let grossGrams = null;

  if (activePlate && grams) {
    grossGrams = grams;
    grams = Math.max(25, grams - activePlate.weight);
    plateNote = `${grossGrams}г − ${activePlate.weight}г`;
  }

  const lower = clean.toLowerCase();
  const db = [
    { keys: ['греч', 'круп'], name: 'Гречка варена', per100: [110, 3.8, 1.1, 21], defG: 200 },
    { keys: ['філе', 'куряч', 'курк', 'грудк'], name: 'Куряче філе варене', per100: [148, 30.2, 2.6, 0], defG: 160 },
    { keys: ['борщ'], name: 'Борщ український', per100: [62, 2.8, 2.5, 6.8], defG: 350 },
    { keys: ['рис'], name: 'Рис відварний', per100: [130, 2.7, 0.3, 28], defG: 180 },
    { keys: ['вівсян', 'каша'], name: 'Вівсянка на воді', per100: [88, 3.0, 1.6, 15], defG: 220 },
    { keys: ['яєчн', 'яйц', 'омлет'], name: 'Яєчня / Яйця (2 шт)', per100: [155, 12.6, 11.2, 1.1], defG: 110 },
    { keys: ['сир', 'творог'], name: 'Сир кисломолочний 5%', per100: [121, 17.2, 5.0, 1.8], defG: 180 },
    { keys: ['мед'], name: 'Мед натуральний', per100: [304, 0.3, 0, 82.4], defG: 15 },
    { keys: ['банан'], name: 'Банан', per100: [89, 1.1, 0.3, 22.8], defG: 120 },
    { keys: ['яблук'], name: 'Яблуко', per100: [52, 0.3, 0.2, 13.8], defG: 160 },
    { keys: ['хліб'], name: 'Хліб цільнозерновий', per100: [247, 9.0, 3.2, 44], defG: 60 },
    { keys: ['лосос', 'риб', 'форел'], name: 'Лосось запечений', per100: [206, 20.4, 13.4, 0], defG: 140 },
    { keys: ['салат', 'овоч', 'помідор', 'огірок'], name: 'Овочевий салат', per100: [48, 1.4, 2.4, 5.1], defG: 200 },
    { keys: ['кава', 'лате', 'капуч'], name: 'Капучино без цукру', per100: [45, 2.3, 2.4, 3.5], defG: 250 }
  ];

  const matched = [];
  db.forEach(entry => {
    if (entry.keys.some(k => lower.includes(k))) matched.push(entry);
  });

  if (matched.length === 0) {
    const g = grams || 250;
    const cleanName = clean.replace(/^(на\s+)?(сніданок|обід|вечерю|перекус)\s*/i, '').replace(/\d+\s*(г|гр|грам|мл)/gi, '').trim() || 'Страва';
    return [{
      name: cleanName.charAt(0).toUpperCase() + cleanName.slice(1),
      meal, grams: g,
      kcal: Math.round(g * 1.45),
      protein: Math.round(g * 0.08 * 10) / 10,
      fat: Math.round(g * 0.045 * 10) / 10,
      carb: Math.round(g * 0.16 * 10) / 10,
      plateNote, grossGrams
    }];
  }

  const totalDef = matched.reduce((s, e) => s + e.defG, 0);
  return matched.map((entry, idx) => {
    const portionG = grams ? Math.max(15, Math.round(grams * (entry.defG / totalDef))) : entry.defG;
    const k = portionG / 100;
    return {
      name: entry.name,
      meal,
      grams: portionG,
      kcal: Math.round(entry.per100[0] * k),
      protein: Math.round(entry.per100[1] * k * 10) / 10,
      fat: Math.round(entry.per100[2] * k * 10) / 10,
      carb: Math.round(entry.per100[3] * k * 10) / 10,
      plateNote: idx === 0 ? plateNote : null,
      grossGrams: idx === 0 ? grossGrams : null
    };
  });
}

async function parseWithGeminiIfAvailable(promptText, activePlate = null, imageDataUrl = null, totalGrams = null) {
  const key = (state.appState.apiKey || '').trim();
  const model = (state.appState.geminiModel || '').trim();
  if (imageDataUrl && (!key || !model)) {
    throw new Error('Для аналізу фото потрібен Gemini API-ключ та вибрана модель у Налаштуваннях.');
  }
  if (!key || !model) {
    return { items: offlineSmartParse(promptText, activePlate), source: 'offline' };
  }
  const extra = totalGrams
    ? `Загальна чиста вага всієї страви дорівнює рівно ${totalGrams} г. Сума grams усіх елементів у JSON-масиві має дорівнювати ${totalGrams}.`
    : '';
  const systemInstruction = buildGeminiSystemInstruction(DEFAULT_GEMINI_PROMPT, state.appState.geminiPrompt, activePlate, extra);
  const raw = await geminiRequest(model, key, systemInstruction, promptText, imageDataUrl);
  let items = parseGeminiFoodResponse(raw);
  if (totalGrams) items = normalizeItemsToTotalGrams(items, totalGrams);
  return { items, source: 'gemini' };
}

function updateFoodRequestWeightHint() {
  const gramsInput = document.getElementById('foodRequestGrams');
  const plateSelect = document.getElementById('foodRequestPlateSelect');
  const hint = document.getElementById('foodRequestWeightHint');
  if (!gramsInput || !plateSelect || !hint) return;
  const entered = Number(gramsInput.value);
  const plate = state.appState.plates.find(p => p.id === plateSelect.value) || null;
  if (!plate || !Number.isFinite(entered) || entered <= 0) {
    hint.textContent = plate ? `Тара «${plate.name}» (−${plate.weight} г) відніметься від загальної ваги.` : '';
    return;
  }
  const net = entered - Number(plate.weight || 0);
  hint.textContent = net > 0
    ? `Чиста вага їжі: ${entered} г − ${plate.weight} г (${plate.name}) = ${net} г.`
    : `Вага менша за тару (${plate.weight} г). Перевір значення.`;
}

function openFoodRequestSheet(promptText, imageDataUrl = state.pendingFoodImage) {
  closeEditSheetHandler();
  closeCalendarSheet();
  document.getElementById('periodDropdownMenu').classList.add('hidden');

  const rememberedPlate = state.appState.plates.some(p => p.id === state.appState.selectedPlateId)
    ? state.appState.selectedPlateId : '';
  state.pendingFoodRequest = {
    text: promptText,
    imageDataUrl: imageDataUrl || null,
    totalGrams: parseExplicitFoodGrams(promptText),
    meal: detectMealCategory(promptText),
    time: getCurrentTimeStr(),
    plateId: rememberedPlate
  };

  document.getElementById('foodRequestText').textContent = promptText || (imageDataUrl ? 'Розпізнати їжу на фото' : '');
  const gramsInput = document.getElementById('foodRequestGrams');
  gramsInput.value = state.pendingFoodRequest.totalGrams || '';
  updateFoodRequestWeightHint();
  const photoWrap = document.getElementById('foodRequestPhotoWrap');
  const photo = document.getElementById('foodRequestPhoto');
  if (imageDataUrl) { photo.src = imageDataUrl; photoWrap.classList.remove('hidden'); }
  else { photo.removeAttribute('src'); photoWrap.classList.add('hidden'); }
  const plateSelect = document.getElementById('foodRequestPlateSelect');
  plateSelect.innerHTML = `<option value="">Без посуду</option>` +
    state.appState.plates.map(p => `<option value="${esc(p.id)}">${esc(p.name)} · ${p.weight} г</option>`).join('');
  plateSelect.value = rememberedPlate;
  updateFoodRequestWeightHint();
  document.getElementById('foodRequestTime').value = state.pendingFoodRequest.time;
  document.getElementById('foodRequestError').classList.add('hidden');
  document.getElementById('confirmFoodRequestBtn').disabled = false;
  document.getElementById('confirmFoodRequestBtn').textContent = 'Розпізнати та додати';
  selectFoodRequestMeal(state.pendingFoodRequest.meal);

  const backdrop = document.getElementById('foodRequestBackdrop');
  const sheet = document.getElementById('foodRequestSheet');
  backdrop.classList.add('visible');
  sheet.classList.add('visible');
  requestAnimationFrame(() => {
    backdrop.classList.add('open');
    sheet.classList.add('open');
  });
}

function closeFoodRequestSheet() {
  if (state.isParsingFood) return;
  const backdrop = document.getElementById('foodRequestBackdrop');
  const sheet = document.getElementById('foodRequestSheet');
  if (!backdrop || !sheet) return;
  backdrop.classList.remove('open');
  sheet.classList.remove('open');
  setTimeout(() => {
    if (!sheet.classList.contains('open')) {
      backdrop.classList.remove('visible');
      sheet.classList.remove('visible');
    }
  }, 340);
  if (!state.isParsingFood) state.pendingFoodRequest = null;
}

function selectFoodRequestMeal(mealId) {
  if (state.pendingFoodRequest) state.pendingFoodRequest.meal = mealId;
  document.querySelectorAll('#foodRequestMealSelector button').forEach(btn => {
    btn.className = btn.dataset.meal === mealId
      ? 'py-2 rounded-[9px] text-[11px] font-semibold bg-[#1C1C1E] text-white shadow transition'
      : 'py-2 rounded-[9px] text-[11px] font-medium text-[#8E8E93] transition';
  });
}

async function confirmFoodRequest() {
  if (!state.pendingFoodRequest || state.isParsingFood) return;
  const input = document.getElementById('foodPromptInput');
  const submitButton = document.getElementById('foodSubmitBtn');
  const confirmButton = document.getElementById('confirmFoodRequestBtn');
  const aiBanner = document.getElementById('aiParsingBanner');
  const aiLabel = document.getElementById('aiParsingLabel');
  const text = state.pendingFoodRequest.text;
  const imageDataUrl = state.pendingFoodRequest.imageDataUrl || null;
  const meal = state.pendingFoodRequest.meal;
  const time = document.getElementById('foodRequestTime').value || getCurrentTimeStr();
  const gramsValue = Number(document.getElementById('foodRequestGrams').value);
  const enteredTotalGrams = Number.isFinite(gramsValue) && gramsValue > 0 ? Math.round(gramsValue) : null;
  const plateId = document.getElementById('foodRequestPlateSelect').value;
  const activePlate = state.appState.plates.find(p => p.id === plateId) || null;
  const includesPlateWeight = Boolean(activePlate && enteredTotalGrams && !hasMultipleExplicitFoodWeights(text));
  const totalGrams = enteredTotalGrams
    ? enteredTotalGrams - (includesPlateWeight ? Number(activePlate.weight || 0) : 0)
    : null;
  if (totalGrams !== null && totalGrams <= 0) {
    const errorEl = document.getElementById('foodRequestError');
    errorEl.textContent = 'Вага їжі має бути більшою за вагу посуду.';
    errorEl.classList.remove('hidden');
    return;
  }

  if (!text.trim() && !imageDataUrl) return;
  state.pendingFoodRequest.time = time;
  state.pendingFoodRequest.totalGrams = totalGrams;
  state.pendingFoodRequest.plateId = plateId;
  state.appState.selectedPlateId = plateId || null;

  state.isParsingFood = true;
  confirmButton.disabled = true;
  confirmButton.textContent = 'Розпізнаю…';
  submitButton.disabled = true;
  submitButton.classList.add('opacity-50');
  aiLabel.textContent = state.appState.apiKey
    ? `Gemini · ${state.appState.geminiModel || 'обрана модель'}…`
    : (imageDataUrl ? 'Для фото потрібен Gemini API…' : 'Локальний парсер…');
  aiBanner.classList.remove('hidden');
  input.disabled = true;

  try {
    const requestText = text || 'Проаналізуй їжу на доданому фото. Визнач видимі продукти та приблизну порцію.';
    const result = await parseWithGeminiIfAvailable(requestText, activePlate, imageDataUrl, totalGrams);
    const parsedItems = result.items;
    if (!parsedItems.length) throw new Error('Не вдалося розпізнати позиції.');

    if (!state.appState.logs[state.selectedDateKey]) state.appState.logs[state.selectedDateKey] = [];
    const dishId = 'dish_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    let totalAdded = 0;
    parsedItems.forEach((item, index) => {
      totalAdded += item.kcal;
      const grossGrams = includesPlateWeight && activePlate && index === 0 ? enteredTotalGrams : null;
      const hasPlate = !!(activePlate && index === 0);
      state.appState.logs[state.selectedDateKey].push({
        id: 'ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        dishId,
        mod: Date.now(),
        meal,
        time,
        name: item.name,
        grams: item.grams,
        plateId: hasPlate ? activePlate.id : null,
        grossGrams,
        plateNote: grossGrams && activePlate ? `${grossGrams} г − ${activePlate.weight} г тари` : null,
        source: result.source === 'gemini' ? (imageDataUrl ? 'gemini-photo' : 'gemini') : 'offline',
        kcal: item.kcal,
        protein: item.protein,
        fat: item.fat,
        carb: item.carb
      });
    });

    persistState();
    input.value = '';
    removeFoodImage();
    updateComposerActions();
    state.isParsingFood = false;
    closeFoodRequestSheet();
    renderDiary();
    showToast(result.source === 'gemini'
      ? `Тарілку додано · ${parsedItems.length} складн. · ${Math.round(totalAdded)} ккал`
      : `Тарілку додано локально · ${parsedItems.length} складн.`, result.source === 'gemini' ? '✨' : 'ℹ️');
  } catch (error) {
    const message = String(error.message || 'Невідома помилка').replace(/\s+/g, ' ').slice(0, 180);
    const errorEl = document.getElementById('foodRequestError');
    errorEl.textContent = state.appState.apiKey ? `Не вдалося виконати запит: ${message}` : message;
    errorEl.classList.remove('hidden');
    showToast(state.appState.apiKey ? `Gemini: ${message.slice(0, 100)}` : 'Не вдалося розпізнати запис', '⚠️');
  } finally {
    aiBanner.classList.add('hidden');
    input.disabled = false;
    state.isParsingFood = false;
    submitButton.disabled = false;
    submitButton.classList.remove('opacity-50');
    confirmButton.disabled = false;
    confirmButton.textContent = 'Розпізнати та додати';
    input.focus();
  }
}

function imageFileToDataUrl(file, maxDimension = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type || !file.type.startsWith('image/')) return reject(new Error('Обери файл зображення.'));
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const longest = Math.max(img.naturalWidth || 1, img.naturalHeight || 1);
        const scale = longest > maxDimension ? maxDimension / longest : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return reject(new Error('Не вдалося обробити зображення.'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Не вдалося прочитати зображення.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Не вдалося відкрити файл зображення.'));
    reader.readAsDataURL(file);
  });
}

function removeFoodImage() {
  state.pendingFoodImage = null;
  ['foodCameraInput', 'foodGalleryInput'].forEach(id => {
    const input = document.getElementById(id);
    if (input) input.value = '';
  });
  document.getElementById('foodImagePreview')?.classList.add('hidden');
  const nameEl = document.getElementById('foodImagePreviewName');
  if (nameEl) nameEl.textContent = '';
  updateComposerActions();
}

function handleFoodImageSelection(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  (async () => {
    try {
      state.pendingFoodImage = await imageFileToDataUrl(file);
      const nameEl = document.getElementById('foodImagePreviewName');
      if (nameEl) nameEl.textContent = file.name || 'Фото страви';
      document.getElementById('foodImagePreview')?.classList.remove('hidden');
      updateComposerActions();
      showToast('Фото додано', '📷');
    } catch (error) {
      removeFoodImage();
      showToast(error.message || 'Не вдалося додати фото', '⚠️');
    }
  })();
}

function initFoodInputEvents() {
  const attachmentMenu = document.getElementById('attachmentMenu');
  const attachmentMenuBtn = document.getElementById('attachmentMenuBtn');

  attachmentMenuBtn?.addEventListener('click', () => {
    const willOpen = attachmentMenu.classList.contains('hidden');
    attachmentMenu.classList.toggle('hidden', !willOpen);
    attachmentMenuBtn.classList.toggle('is-open', willOpen);
    attachmentMenuBtn.setAttribute('aria-expanded', String(willOpen));
  });

  document.addEventListener('click', event => {
    if (attachmentMenu && attachmentMenuBtn && !attachmentMenu.contains(event.target) && !attachmentMenuBtn.contains(event.target)) {
      closeAttachmentMenu();
    }
  });

  document.getElementById('foodPromptInput')?.addEventListener('input', updateComposerActions);
  updateComposerActions();

  document.getElementById('micBtn')?.addEventListener('click', () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const banner = document.getElementById('voiceBanner');
    const input = document.getElementById('foodPromptInput');
    const mic = document.getElementById('micBtn');
    if (!SR) { showToast('Голос недоступний. Скористайся 🎤 на клавіатурі', '🎙'); input.focus(); return; }
    if (_rec) {
      const activeRec = _rec;
      try {
        activeRec.stop();
        scheduleVoiceCleanup(activeRec, 1800);
      } catch (_) {
        try { activeRec.abort(); } catch (ignored) {}
        resetVoiceRecognition(activeRec);
      }
      return;
    }
    let rec;
    try {
      rec = new SR();
      _rec = rec;
      rec.lang = 'uk-UA';
      rec.interimResults = true;
      rec.continuous = false;
      const base = input.value ? input.value.trim() + ' ' : '';
      rec.onstart = () => {
        if (_rec !== rec) return;
        if (_recCleanupTimer) { clearTimeout(_recCleanupTimer); _recCleanupTimer = null; }
        banner.classList.remove('hidden');
        mic.classList.add('is-recording');
        mic.setAttribute('aria-pressed', 'true');
      };
      rec.onresult = event => {
        if (_rec !== rec) return;
        input.value = base + Array.from(event.results).map(result => result[0].transcript).join(' ');
        updateComposerActions();
      };
      rec.onerror = event => {
        if (_rec !== rec) return;
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          showToast('Немає доступу до мікрофона. Перевір дозвіл для сайту в налаштуваннях iPhone.', '⚠️');
        } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
          showToast('Голосове введення перервано. Спробуй ще раз.', '⚠️');
        }
        scheduleVoiceCleanup(rec, 700);
      };
      rec.onend = () => resetVoiceRecognition(rec);
      rec.start();
    } catch (_) {
      if (rec) {
        try { rec.abort(); } catch (ignored) {}
        resetVoiceRecognition(rec);
      } else {
        banner.classList.add('hidden');
        mic.classList.remove('is-recording');
        mic.setAttribute('aria-pressed', 'false');
      }
      showToast('Не вдалося запустити голосове введення. Спробуй ще раз.', '⚠️');
    }
  });

  document.getElementById('cameraPickBtn')?.addEventListener('click', () => {
    closeAttachmentMenu();
    const cameraInput = document.getElementById('foodCameraInput');
    if (cameraInput) { cameraInput.value = ''; cameraInput.click(); }
  });
  document.getElementById('galleryPickBtn')?.addEventListener('click', () => {
    closeAttachmentMenu();
    const galleryInput = document.getElementById('foodGalleryInput');
    if (galleryInput) { galleryInput.value = ''; galleryInput.click(); }
  });
  document.getElementById('foodCameraInput')?.addEventListener('change', handleFoodImageSelection);
  document.getElementById('foodGalleryInput')?.addEventListener('change', handleFoodImageSelection);
  document.getElementById('foodRequestGrams')?.addEventListener('input', updateFoodRequestWeightHint);
  document.getElementById('foodRequestPlateSelect')?.addEventListener('change', updateFoodRequestWeightHint);
  document.getElementById('foodInputForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    sendMessageHandler();
  });
}

window.KrykhtaFoodInput = { registerFoodInputCallbacks, quickAddItem, prefillMealHint, updateComposerActions, closeAttachmentMenu, cancelVoiceRecognitionForBackground, detectMealCategory, offlineSmartParse, parseWithGeminiIfAvailable, openFoodRequestSheet, closeFoodRequestSheet, selectFoodRequestMeal, confirmFoodRequest, imageFileToDataUrl, removeFoodImage, handleFoodImageSelection, initFoodInputEvents };
})();
