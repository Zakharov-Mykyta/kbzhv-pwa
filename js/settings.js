(() => {
const { state, DEFAULT_DATA, DEFAULT_GEMINI_PROMPT, persistState, showToast, esc } = window.KrykhtaCore;
const { getStorageItem, setStorageItem } = window.KrykhtaStorage;
const { geminiRequest } = window.KrykhtaGemini;
const { renderDiary, renderPlatesSettingsList } = window.KrykhtaDiary;
const { gdLoadLib, updateGdriveUI } = window.KrykhtaGdrive;
function populateSettingsInputs() {
  if (!state.targetsInputsDirty) {
    document.getElementById('settingKcal').value = state.appState.targets.kcal;
    document.getElementById('settingProtein').value = state.appState.targets.protein;
    document.getElementById('settingFat').value = state.appState.targets.fat;
    document.getElementById('settingCarb').value = state.appState.targets.carb;
  }
  if (!state.geminiInputsDirty) {
    document.getElementById('apiKeyInput').value = state.appState.apiKey || '';
    document.getElementById('geminiPromptInput').value = state.appState.geminiPrompt || DEFAULT_GEMINI_PROMPT;
    renderGeminiModelsSelect(state.appState.geminiModel || '');
  }
  updateTrackersToggleUI();
  updateAutoBackupUI();
  renderPlatesSettingsList();
  document.getElementById('gdriveClientId').value = state.appState.gdrive.clientId || '';
  updateGdriveUI();
  if (state.appState.gdrive.connected) gdLoadLib().catch(() => {});
}

function updateTrackersToggleUI() {
  const b = document.getElementById('trackersEnabledToggle');
  if (!b) return;
  const enabled = state.appState.trackersEnabled !== false;
  b.className = enabled
    ? 'w-[46px] h-[28px] rounded-full bg-[#D8B98A] p-[2px] transition-colors flex items-center justify-end'
    : 'w-[46px] h-[28px] rounded-full bg-[#2C2C2E] p-[2px] transition-colors flex items-center justify-start';
}

function toggleTrackersEnabled() {
  state.appState.trackersEnabled = state.appState.trackersEnabled === false;
  persistState();
  updateTrackersToggleUI();
  updateAutoBackupUI();
  renderDiary();
  showToast(state.appState.trackersEnabled ? 'Трекер води та ваги увімкнено' : 'Трекер води та ваги приховано', '💧');
}

function saveSettings() {
  state.appState.targets.kcal = Math.max(1000, parseInt(document.getElementById('settingKcal').value, 10) || 1800);
  state.appState.targets.protein = Math.max(40, parseInt(document.getElementById('settingProtein').value, 10) || 115);
  state.appState.targets.fat = Math.max(20, parseInt(document.getElementById('settingFat').value, 10) || 65);
  state.appState.targets.carb = Math.max(30, parseInt(document.getElementById('settingCarb').value, 10) || 170);
  state.targetsInputsDirty = false;

  persistState();
  renderDiary();
  showToast('Денні цілі збережено');
}

function setGeminiStatus(message, isError = false) {
  const status = document.getElementById('geminiStatus');
  if (!status) return;
  status.textContent = message;
  status.className = `text-[11px] leading-relaxed ${isError ? 'text-[#FF9F0A]' : 'text-[#8E8E93]'}`;
}

function renderGeminiModelsSelect(preferred = '') {
  const select = document.getElementById('geminiModelSelect');
  if (!select) return;
  const current = preferred || select.value || state.appState.geminiModel || '';
  if (!state.geminiAvailableModels.length) {
    select.innerHTML = current
      ? `<option value="${esc(current)}">${esc(current)} · збережена модель</option>`
      : '<option value="">Завантаж моделі</option>';
    return;
  }
  select.innerHTML = state.geminiAvailableModels.map(model =>
    `<option value="${esc(model.id)}">${esc(model.label)} · ${esc(model.id)}</option>`
  ).join('');
  if (current && state.geminiAvailableModels.some(model => model.id === current)) select.value = current;
  else select.value = state.geminiAvailableModels[0].id;
}

function compareGeminiModels(a, b) {
  const aFlash = /flash/i.test(a.id) ? 1 : 0;
  const bFlash = /flash/i.test(b.id) ? 1 : 0;
  if (aFlash !== bFlash) return bFlash - aFlash;
  const aStable = !/(preview|experimental|exp)/i.test(a.id) ? 1 : 0;
  const bStable = !/(preview|experimental|exp)/i.test(b.id) ? 1 : 0;
  if (aStable !== bStable) return bStable - aStable;
  const aNums = (a.id.match(/\d+/g) || []).map(Number);
  const bNums = (b.id.match(/\d+/g) || []).map(Number);
  for (let i = 0; i < Math.max(aNums.length, bNums.length); i++) {
    const diff = (bNums[i] || 0) - (aNums[i] || 0);
    if (diff) return diff;
  }
  return a.id.localeCompare(b.id);
}

async function readGeminiApiError(response) {
  const raw = await response.text();
  try {
    const parsed = JSON.parse(raw);
    return parsed.error?.message || `HTTP ${response.status}`;
  } catch (_) {
    return raw.slice(0, 240) || `HTTP ${response.status}`;
  }
}

async function loadGeminiModels() {
  const key = document.getElementById('apiKeyInput').value.trim();
  const button = document.getElementById('loadGeminiModelsBtn');
  if (!key) {
    setGeminiStatus('Додай API-ключ.', true);
    showToast('Потрібен Gemini API-ключ', '⚠️');
    return;
  }

  button.disabled = true;
  button.textContent = 'Завантажую…';
  setGeminiStatus('Завантажую моделі…');

  try {
    const all = [];
    let pageToken = '';
    let pages = 0;
    do {
      const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
      url.searchParams.set('pageSize', '1000');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const response = await fetch(url.toString(), { headers: { 'x-goog-api-key': key } });
      if (!response.ok) throw new Error(await readGeminiApiError(response));
      const data = await response.json();
      all.push(...(data.models || []));
      pageToken = data.nextPageToken || '';
      pages++;
    } while (pageToken && pages < 20);

    const excluded = /(embedding|tts|transcribe|live|robotics|image|computer|deep-research|veo|lyria)/i;
    const byId = new Map();
    all.forEach(model => {
      const id = model.baseModelId || String(model.name || '').replace(/^models\//, '');
      if (!id.startsWith('gemini-') || excluded.test(id)) return;
      if (!(model.supportedGenerationMethods || []).includes('generateContent')) return;
      if (!byId.has(id)) {
        byId.set(id, {
          id,
          label: model.displayName || id,
          description: model.description || ''
        });
      }
    });
    state.geminiAvailableModels = [...byId.values()].sort(compareGeminiModels);
    if (!state.geminiAvailableModels.length) {
      throw new Error('Ключ прийнято, але Gemini-моделі недоступні для цього ключа. Перевір доступ у Google AI Studio.');
    }

    const savedChoice = document.getElementById('geminiModelSelect').value || state.appState.geminiModel;
    renderGeminiModelsSelect(savedChoice);
    setGeminiStatus(`Ключ працює · ${state.geminiAvailableModels.length} моделей доступно.`);
    showToast(`Знайдено моделей: ${state.geminiAvailableModels.length}`, '✅');
  } catch (error) {
    const message = String(error.message || 'Невідома помилка').replace(/\s+/g, ' ').slice(0, 220);
    setGeminiStatus(`Не вдалося завантажити моделі: ${message}`, true);
    showToast('Не вдалося перевірити Gemini', '⚠️');
  } finally {
    button.disabled = false;
    button.textContent = 'Завантажити моделі';
  }
}

function saveGeminiSettings() {
  const key = document.getElementById('apiKeyInput').value.trim();
  const model = document.getElementById('geminiModelSelect').value;
  const prompt = document.getElementById('geminiPromptInput').value.trim();
  if (key && !model) {
    showToast('Спочатку завантаж і вибери модель', '⚠️');
    return;
  }
  if (!prompt) {
    showToast('Інструкція для ШІ не може бути порожньою', '⚠️');
    return;
  }
  state.appState.apiKey = key;
  state.appState.geminiModel = model || '';
  state.appState.geminiPrompt = prompt;
  state.geminiInputsDirty = false;
  persistState(true);
  setGeminiStatus(key ? 'Збережено.' : 'Локальний режим.');
  showToast('Налаштування ШІ збережено', '✨');
}

async function testGeminiConnection() {
  const key = document.getElementById('apiKeyInput').value.trim();
  const model = document.getElementById('geminiModelSelect').value || state.appState.geminiModel;
  const button = document.getElementById('testGeminiBtn');
  if (!key || !model) {
    setGeminiStatus('Додай ключ і вибери модель.', true);
    showToast('Немає ключа або моделі', '⚠️');
    return;
  }
  button.disabled = true;
  button.textContent = 'Перевіряю…';
  setGeminiStatus('Перевіряю з’єднання…');
  try {
    const raw = await geminiRequest(model, key,
      'Ти перевіряєш з’єднання. Відповідай тільки коротким JSON-об’єктом.',
      'Поверни JSON: {"status":"ok"}');
    JSON.parse(raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim());
    setGeminiStatus('З’єднання працює.');
    showToast('Gemini працює', '✅');
  } catch (error) {
    const message = String(error.message || 'Невідома помилка').replace(/\s+/g, ' ').slice(0, 220);
    setGeminiStatus(`Тест не пройшов: ${message}`, true);
    showToast('Gemini не пройшов тест', '⚠️');
  } finally {
    button.disabled = false;
    button.textContent = "Перевірити з’єднання";
  }
}

function toggleApiKeyVisibility() {
  const inp = document.getElementById('apiKeyInput');
  inp.type = inp.type === 'password' ? 'text' : 'password';
}

function exportDataJson(useFixedName = false) {
  const filename = useFixedName ? 'krykhta-backup.json' : `kbzhv-backup-${state.TODAY_KEY}.json`;
  const blob = new Blob([buildBackupJson()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  if (useFixedName && state.appState.autoBackup) {
    state.appState.autoBackup.lastDate = state.TODAY_KEY;
    state.appState.autoBackup.fileName = filename;
    persistState(true);
    updateAutoBackupUI();
  }
  showToast('JSON-копію завантажено', '📤');
}

function clearAllData() {
  if (!confirm('Видалити всі записи та налаштування? Дію не можна скасувати.')) return;
  const tomb = { ...state.appState.tombstones }, g = state.appState.gdrive;
  Object.values(state.appState.logs).flat().forEach(i => { tomb[i.id] = Date.now(); });
  state.appState = JSON.parse(JSON.stringify(DEFAULT_DATA));
  state.appState.tombstones = tomb;
  state.appState.gdrive = g;
  state.targetsInputsDirty = false;
  state.geminiInputsDirty = false;
  state.selectedDateKey = state.TODAY_KEY;
  persistState();
  populateSettingsInputs();
  renderDiary();
  showToast('Дані видалено', '🗑️');
}

function importDataJson(ev) {
  const f = ev.target.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const p = JSON.parse(rd.result);
      if (!p || typeof p.logs !== 'object' || !p.targets) throw new Error('bad');
      if (!confirm('Замінити поточні дані даними з файлу?')) return;
      const { reminders: legacyReminders, ...backupData } = p;
      state.appState = { ...JSON.parse(JSON.stringify(DEFAULT_DATA)), ...backupData, apiKey: state.appState.apiKey, gdrive: state.appState.gdrive };
      state.targetsInputsDirty = false;
      state.geminiInputsDirty = false;
      persistState();
      populateSettingsInputs();
      renderDiary();
      showToast('Дані відновлено', '📥');
    } catch (_) {
      showToast('Невірний файл копії', '⚠️');
    }
  };
  rd.readAsText(f);
  ev.target.value = '';
}

async function shareBackup(useFixedName = false) {
  const filename = useFixedName ? 'krykhta-backup.json' : `kbzhv-backup-${state.TODAY_KEY}.json`;
  const file = new File([buildBackupJson()], filename, { type: 'application/json' });
  if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      if (useFixedName && state.appState.autoBackup) {
        state.appState.autoBackup.lastDate = state.TODAY_KEY;
        state.appState.autoBackup.fileName = filename;
        persistState(true);
        updateAutoBackupUI();
      }
    } catch (error) {
      if (error && error.name !== 'AbortError') showToast('Не вдалося відкрити меню збереження', '⚠️');
    }
  } else {
    exportDataJson(useFixedName);
  }
}


const AUTO_BACKUP_HANDLE_KEY = 'autoBackupFileHandle';

function buildBackupJson() {
  return JSON.stringify({ ...state.appState, apiKey: '', gdrive: undefined }, null, 2);
}

function updateAutoBackupUI() {
  const ab = state.appState.autoBackup || { enabled: false, lastDate: '', fileName: '' };
  const toggle = document.getElementById('autoBackupToggle');
  const status = document.getElementById('autoBackupStatus');
  const pickBtn = document.getElementById('pickAutoBackupBtn');
  const runBtn = document.getElementById('runAutoBackupNowBtn');
  const supported = 'showSaveFilePicker' in window;

  if (toggle) {
    toggle.className = ab.enabled
      ? 'w-[46px] h-[28px] rounded-full bg-[#D8B98A] p-[2px] transition-colors flex items-center justify-end shrink-0'
      : 'w-[46px] h-[28px] rounded-full bg-[#2C2C2E] p-[2px] transition-colors flex items-center justify-start shrink-0';
  }
  if (!supported) {
    if (pickBtn) pickBtn.classList.add('hidden');
    if (runBtn) {
      runBtn.disabled = false;
      runBtn.classList.add('col-span-2');
      runBtn.textContent = 'Зберегти krykhta-backup.json';
    }
    if (status) {
      status.textContent = ab.enabled
        ? `iPhone-режим · ${ab.lastDate ? 'оновлено ' + ab.lastDate : 'нагадування 1 раз/день'}`
        : 'Увімкни щоденне нагадування для збереження krykhta-backup.json';
    }
    return;
  }
  if (pickBtn) pickBtn.classList.remove('hidden');
  if (runBtn) {
    runBtn.classList.remove('col-span-2');
    runBtn.textContent = 'Оновити зараз';
  }
  if (status) {
    if (!ab.fileName) status.textContent = 'Файл не вибрано';
    else status.textContent = `${ab.fileName} · ${ab.lastDate ? 'оновлено ' + ab.lastDate : 'очікує запису'}`;
  }
}

async function writeToBackupHandle(handle, isUserGesture = false) {
  if (!handle) return false;
  let perm = await handle.queryPermission({ mode: 'readwrite' });
  if (perm !== 'granted' && isUserGesture) {
    perm = await handle.requestPermission({ mode: 'readwrite' });
  }
  if (perm !== 'granted') return false;
  const writable = await handle.createWritable();
  await writable.write(buildBackupJson());
  await writable.close();
  return true;
}

async function pickAutoBackupFile() {
  if (!('showSaveFilePicker' in window)) {
    showToast('Перезапис одного файлу не підтримується в цьому браузері', '⚠️');
    return;
  }
  try {
    const handle = await window.showSaveFilePicker({
      suggestedName: 'krykhta-backup.json',
      types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }]
    });
    await setStorageItem(AUTO_BACKUP_HANDLE_KEY, handle);
    const ok = await writeToBackupHandle(handle, true);
    state.appState.autoBackup = {
      enabled: true,
      lastDate: ok ? state.TODAY_KEY : '',
      fileName: handle.name || 'krykhta-backup.json'
    };
    persistState(true);
    updateAutoBackupUI();
    showToast(`Автокопію прив’язано до «${state.appState.autoBackup.fileName}»`, '💾');
  } catch (err) {
    if (err && err.name !== 'AbortError') showToast('Не вдалося вибрати файл для автокопії', '⚠️');
  }
}

async function toggleAutoBackup() {
  if (!state.appState.autoBackup) state.appState.autoBackup = { enabled: false, lastDate: '', fileName: '' };
  if ('showSaveFilePicker' in window && !state.appState.autoBackup.enabled && !state.appState.autoBackup.fileName) {
    await pickAutoBackupFile();
    return;
  }
  state.appState.autoBackup.enabled = !state.appState.autoBackup.enabled;
  persistState(true);
  updateAutoBackupUI();
  if (state.appState.autoBackup.enabled && !('showSaveFilePicker' in window)) {
    showToast('Щоденне нагадування увімкнено', '💾');
  }
}

let iosBackupPromptedToday = false;
async function runDailyAutoBackup(isUserGesture = false) {
  const ab = state.appState.autoBackup;
  if (!('showSaveFilePicker' in window)) {
    if (isUserGesture) {
      await shareBackup(true);
      return;
    }
    if (!ab?.enabled || ab.lastDate === state.TODAY_KEY || iosBackupPromptedToday) return;
    iosBackupPromptedToday = true;
    setTimeout(() => {
      showToast('Оновити резервну копію за сьогодні?', '💾', {
        actionLabel: 'Зберегти',
        onUndo: () => shareBackup(true)
      });
    }, 1200);
    return;
  }
  if (!ab?.enabled) return;
  if (!isUserGesture && ab.lastDate === state.TODAY_KEY) return;
  try {
    const handle = await getStorageItem(AUTO_BACKUP_HANDLE_KEY);
    if (!handle) {
      if (isUserGesture) await pickAutoBackupFile();
      return;
    }
    const ok = await writeToBackupHandle(handle, isUserGesture);
    if (ok) {
      ab.lastDate = state.TODAY_KEY;
      ab.fileName = handle.name || ab.fileName;
      persistState(true);
      updateAutoBackupUI();
      if (isUserGesture) showToast(`Копію «${ab.fileName}» оновлено`, '💾');
    } else if (isUserGesture) {
      showToast('Надай дозвіл на запис файлу', '⚠️');
    } else {
      const status = document.getElementById('autoBackupStatus');
      if (status && ab.fileName) status.textContent = `${ab.fileName} · натисни «Оновити зараз» для запису`;
    }
  } catch (_) {
    if (isUserGesture) showToast('Не вдалося оновити файл автокопії', '⚠️');
  }
}

window.KrykhtaSettings = { populateSettingsInputs, updateTrackersToggleUI, toggleTrackersEnabled, saveSettings, renderGeminiModelsSelect, loadGeminiModels, saveGeminiSettings, testGeminiConnection, toggleApiKeyVisibility, exportDataJson, clearAllData, importDataJson, shareBackup, pickAutoBackupFile, toggleAutoBackup, runDailyAutoBackup, updateAutoBackupUI };
})();
