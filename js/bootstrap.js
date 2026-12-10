(() => {
const { APP_VERSION, state, initCoreState, persistState, showToast, registerOverlayCloser, toDateKey } = window.KrykhtaCore;
const { renderDiary, initDiaryEvents, registerDiaryCallbacks, openCalendarSheet, closeCalendarSheet, shiftCalendarMonth, jumpToToday, togglePlateDropdown, selectPlate, goToPlatesSettings, addNewPlate, deletePlate, toggleCalorieDisplayMode, adjustWater, saveTodayWeight, copyYesterdayToSelectedDay, openQuickLogSheet, closeQuickLogSheet, renderQuickLogList } = window.KrykhtaDiary;
const { switchTab, registerDashboardCallbacks, togglePeriodDropdown, selectStatPeriod, setStatMacro, renderStats } = window.KrykhtaDashboard;
const { openEditSheet, closeEditSheet, selectEditMeal, handleEditPlateChange, handleEditGrossInput, setDishTotalGrams, setDishIngredientName, setDishIngredientGrams, setDishIngredientShare, selectDishIngredient, focusDishIngredient, removeDishIngredient, assistantActionTotalGramsChanged, saveEditingItem, deleteEditingItem, saveEditingToFavorites, duplicateEditingToToday } = window.KrykhtaDishEditor;
const { initFoodInputEvents, registerFoodInputCallbacks, openFoodRequestSheet, closeFoodRequestSheet, selectFoodRequestMeal, confirmFoodRequest, removeFoodImage, quickAddItem, prefillMealHint } = window.KrykhtaFoodInput;
const { initAssistantEvents, renderAssistantChat, scrollAssistantToBottom, sendAssistantQuickPrompt, sendAssistantMessage, clearAssistantChat, openAssistantActionModal, closeAssistantActionModal, confirmAssistantFood, discardAssistantAction, assistantGoToDiary, updateAssistantActionModalViewport, updateAssistantDateTimeDisplay, saveAssistantActionDraft, addAssistantMessage, requestAssistantResponse } = window.KrykhtaAssistant;
const { initBarcodeEvents, openBarcodeSheet, closeBarcodeSheet, lookupBarcodeManually, addScannedProduct, handleBarcodeLabelPhoto, fetchOpenFoodFactsProduct } = window.KrykhtaBarcode;
const { registerGdriveRenderCallback, syncGdrive, scheduleSync, connectGdrive, disconnectGdrive, toggleGdriveAutoSync } = window.KrykhtaGdrive;
const { populateSettingsInputs, saveSettings, toggleTrackersEnabled, loadGeminiModels, saveGeminiSettings, testGeminiConnection, toggleApiKeyVisibility, exportDataJson, importDataJson, clearAllData, shareBackup, pickAutoBackupFile, toggleAutoBackup, runDailyAutoBackup } = window.KrykhtaSettings;
const { initializePwaUpdates, updatePwaApp } = window.KrykhtaPwa;
// Wire cross-module callbacks
registerOverlayCloser(() => {
  const periodMenu = document.getElementById('periodDropdownMenu');
  if (periodMenu) periodMenu.classList.add('hidden');
  closeAssistantActionModal();
  closeFoodRequestSheet();
  closeEditSheet();
  closeCalendarSheet();
  closeQuickLogSheet();
  if (document.getElementById('barcodeSheet')?.classList.contains('open')) closeBarcodeSheet();
});

registerGdriveRenderCallback(renderDiary);

registerDiaryCallbacks({
  onOpenEditSheet: openEditSheet,
  onSwitchTab: switchTab
});

registerDashboardCallbacks({
  onAssistant: () => {
    renderAssistantChat();
    requestAnimationFrame(scrollAssistantToBottom);
  },
  onSettings: populateSettingsInputs
});

registerFoodInputCallbacks({
  onCloseEditSheet: closeEditSheet,
  onSendMessage: sendAssistantMessage
});

// Expose handlers for HTML inline attributes
Object.assign(window, {
  switchTab,
  openCalendarSheet,
  closeCalendarSheet,
  shiftCalendarMonth,
  jumpToToday,
  togglePlateDropdown,
  selectPlate,
  goToPlatesSettings,
  addNewPlate,
  deletePlate,
  toggleCalorieDisplayMode,
  adjustWater,
  saveTodayWeight,
  copyYesterdayToSelectedDay,
  openQuickLogSheet,
  closeQuickLogSheet,
  renderQuickLogList,
  togglePeriodDropdown,
  selectStatPeriod,
  setStatMacro,
  renderStats,
  openEditSheet,
  closeEditSheet,
  selectEditMeal,
  handleEditPlateChange,
  handleEditGrossInput,
  setDishTotalGrams,
  setDishIngredientName,
  setDishIngredientGrams,
  setDishIngredientShare,
  selectDishIngredient,
  focusDishIngredient,
  removeDishIngredient,
  assistantActionTotalGramsChanged,
  saveEditingItem,
  deleteEditingItem,
  saveEditingToFavorites,
  duplicateEditingToToday,
  openFoodRequestSheet,
  closeFoodRequestSheet,
  selectFoodRequestMeal,
  confirmFoodRequest,
  removeFoodImage,
  quickAddItem,
  prefillMealHint,
  sendAssistantQuickPrompt,
  sendAssistantMessage,
  clearAssistantChat,
  openAssistantActionModal,
  closeAssistantActionModal,
  confirmAssistantFood,
  updateAssistantDateTimeDisplay,
  saveAssistantActionDraft,
  discardAssistantAction,
  assistantGoToDiary,
  openBarcodeSheet,
  closeBarcodeSheet,
  lookupBarcodeManually,
  addScannedProduct,
  handleBarcodeLabelPhoto,
  syncGdrive,
  connectGdrive,
  disconnectGdrive,
  toggleGdriveAutoSync,
  saveSettings,
  toggleTrackersEnabled,
  loadGeminiModels,
  saveGeminiSettings,
  testGeminiConnection,
  toggleApiKeyVisibility,
  exportDataJson,
  importDataJson,
  clearAllData,
  shareBackup,
  pickAutoBackupFile,
  toggleAutoBackup,
  runDailyAutoBackup,
  updatePwaApp
});

let processingQueue = false;
async function processOfflineQueue() {
  if (processingQueue || !navigator.onLine) return;
  const queue = state.appState.offlineQueue;
  if (!Array.isArray(queue) || !queue.length) return;
  processingQueue = true;
  const remaining = [];
  let processedCount = 0;

  for (const job of queue) {
    try {
      if (job.type === 'barcode') {
        const p = await fetchOpenFoodFactsProduct(job.code);
        const targetDate = job.dateKey || state.TODAY_KEY;
        const grams = Number(job.grams) || 100;
        if (!state.appState.logs[targetDate]) state.appState.logs[targetDate] = [];
        state.appState.logs[targetDate].push({
          id: `barcode_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          mod: Date.now(),
          meal: job.meal || 'snack',
          time: job.time || '12:00',
          name: p.name,
          grams,
          kcal: Math.round(p.kcal * grams / 100),
          protein: Math.round(p.protein * grams / 100 * 10) / 10,
          fat: Math.round(p.fat * grams / 100 * 10) / 10,
          carb: Math.round(p.carb * grams / 100 * 10) / 10,
          source: 'barcode',
          barcode: p.code
        });
        processedCount += 1;
      } else if (job.type === 'assistant') {
        const res = await requestAssistantResponse(job.text, job.imageDataUrl || null);
        if (res.type === 'add_food') {
          const id = `action_${Date.now()}_${++state.assistantPendingCounter}`;
          const action = {
            items: res.items.map(item => ({ ...item })),
            grossItems: res.items.map(item => ({ ...item })),
            originalNames: res.items.map(item => String(item.name || '')),
            grossGrams: res.items.reduce((sum, item) => sum + Number(item.grams || 0), 0),
            sourceGrossGrams: null,
            tareEligible: true,
            meal: res.meal,
            time: res.time,
            date: res.date || job.dateKey || state.selectedDateKey,
            status: 'pending'
          };
          addAssistantMessage('assistant', res.reply || 'Офлайн-запит оброблено. Перевір позиції.', { action, id });
        } else {
          addAssistantMessage('assistant', res.reply, { showSummary: res.showSummary || 'none' });
        }
        processedCount += 1;
      }
    } catch (_) {
      remaining.push(job);
    }
  }

  state.appState.offlineQueue = remaining;
  if (processedCount > 0) {
    persistState();
    renderDiary();
    renderAssistantChat();
    showToast(`Оброблено ${processedCount} офлайн-зап.`, '☁️');
  } else {
    persistState(true);
  }
  processingQueue = false;
}

window.addEventListener('DOMContentLoaded', async () => {
  await initCoreState();

  ['settingKcal', 'settingProtein', 'settingFat', 'settingCarb'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => { state.targetsInputsDirty = true; });
  });
  ['apiKeyInput', 'geminiPromptInput'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => { state.geminiInputsDirty = true; });
  });
  document.getElementById('geminiModelSelect')?.addEventListener('change', () => { state.geminiInputsDirty = true; });

  document.addEventListener('click', (e) => {
    const plateWrap = document.getElementById('plateSelectorWrapper');
    if (plateWrap && !plateWrap.contains(e.target)) {
      document.getElementById('plateDropdownMenu')?.classList.add('hidden');
    }
    const periodWrap = document.getElementById('periodDropdownWrapper');
    if (periodWrap && !periodWrap.contains(e.target)) {
      document.getElementById('periodDropdownMenu')?.classList.add('hidden');
    }
  });

  initDiaryEvents();
  initFoodInputEvents();
  initBarcodeEvents();
  initAssistantEvents();

  [
    { sheetId: 'calendarSheet', backdropId: 'calendarBackdrop', onClose: closeCalendarSheet },
    { sheetId: 'foodRequestSheet', backdropId: 'foodRequestBackdrop', onClose: closeFoodRequestSheet },
    { sheetId: 'editSheet', backdropId: 'editBackdrop', onClose: closeEditSheet },
    { sheetId: 'quickLogSheet', backdropId: 'quickLogBackdrop', onClose: closeQuickLogSheet },
    { sheetId: 'barcodeSheet', backdropId: 'barcodeBackdrop', onClose: closeBarcodeSheet },
    { sheetId: 'assistantActionSheet', backdropId: 'assistantActionBackdrop', scrollSelector: '#assistantActionModalBody', onClose: closeAssistantActionModal }
  ].forEach(initSheetGrabber);

  renderDiary();
  renderAssistantChat();

  const versionLabel = document.getElementById('appVersionLabel');
  if (versionLabel) versionLabel.textContent = `Версія ${APP_VERSION}`;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  const standaloneMode = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  if (standaloneMode) document.documentElement.classList.add('pwa-standalone');

  initializePwaUpdates();
  if (state.appState.gdrive.connected) syncGdrive('', true);
  processOfflineQueue();
  runDailyAutoBackup(false);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.assistantActionActiveMessageId) closeAssistantActionModal();
});

// Prevent pinch-to-zoom and trackpad/Ctrl+wheel zoom (iOS Safari ignores user-scalable=no)
['gesturestart', 'gesturechange', 'gestureend'].forEach(type => {
  document.addEventListener(type, (event) => {
    event.preventDefault();
  }, { passive: false });
});

document.addEventListener('touchstart', (event) => {
  if (event.touches.length > 1) event.preventDefault();
}, { passive: false });

document.addEventListener('touchmove', (event) => {
  if (event.touches.length > 1 || (typeof event.scale === 'number' && event.scale !== 1)) {
    event.preventDefault();
  }
}, { passive: false });

document.addEventListener('wheel', (event) => {
  if (event.ctrlKey) event.preventDefault();
}, { passive: false });

if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', updateAssistantActionModalViewport);
  window.visualViewport.addEventListener('scroll', updateAssistantActionModalViewport);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const nk = toDateKey(new Date());
  if (nk !== state.TODAY_KEY) {
    if (state.selectedDateKey === state.TODAY_KEY) state.selectedDateKey = nk;
    state.TODAY_KEY = nk;
    renderDiary();
  }
  if (state.appState.gdrive.connected && state.appState.gdrive.autoSync) syncGdrive('', true);
  runDailyAutoBackup(false);
});

window.addEventListener('online', () => {
  scheduleSync();
  processOfflineQueue();
  runDailyAutoBackup(false);
});

function initSheetGrabber({ sheetId, backdropId, scrollSelector, onClose }) {
  const sheet = document.getElementById(sheetId);
  const backdrop = document.getElementById(backdropId);
  const grabber = sheet?.querySelector('.sheet-grabber');
  const scrollContainer = scrollSelector ? document.querySelector(scrollSelector) : sheet;
  if (!sheet || !grabber || typeof onClose !== 'function') return;

  let activePointerId = null;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let currentDy = 0;
  let moved = false;
  let suppressClickUntil = 0;

  // Touch overscroll-to-close state when swiping down on sheet content at scrollTop === 0
  let touchId = null;
  let touchStartX = 0;
  let touchStartY = 0;
  let touchPrevX = 0;
  let touchPrevY = 0;
  let accumulatedDownAtTop = 0;
  let dragStartY = 0;
  let dragStartTime = 0;
  let isBodyDragging = false;
  let bodyDragDy = 0;
  let lockedAsHorizontal = false;

  const resetDragStyles = () => {
    sheet.classList.remove('is-dragging');
    backdrop?.classList.remove('is-dragging');
    sheet.style.removeProperty('--sheet-drag-y');
    backdrop?.style.removeProperty('opacity');
  };

  const applyDragProgress = (dy) => {
    sheet.style.setProperty('--sheet-drag-y', `${dy}px`);
    if (backdrop) {
      const ratio = Math.min(1, dy / Math.max(220, sheet.offsetHeight || 360));
      backdrop.style.opacity = String(Math.max(0.12, 1 - ratio * 0.85));
    }
  };

  const commitDragEnd = (dy, elapsedMs, cancelled) => {
    const velocity = dy / Math.max(1, elapsedMs);
    const threshold = Math.min(120, Math.max(64, (sheet.offsetHeight || 360) * 0.22));
    const shouldClose = !cancelled && (dy >= threshold || (dy >= 24 && velocity >= 0.45));

    sheet.classList.remove('is-dragging');
    backdrop?.classList.remove('is-dragging');
    void sheet.offsetWidth;
    sheet.style.removeProperty('--sheet-drag-y');
    backdrop?.style.removeProperty('opacity');

    if (shouldClose) onClose();
  };

  const hasScrolledInnerAncestor = (target) => {
    let el = target instanceof Element ? target : null;
    while (el && el !== scrollContainer && el !== sheet) {
      if (el.scrollHeight > el.clientHeight && el.scrollTop > 0) return true;
      el = el.parentElement;
    }
    return false;
  };

  grabber.addEventListener('pointerdown', (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    if (!sheet.classList.contains('open')) return;
    activePointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    startTime = Date.now();
    currentDy = 0;
    moved = false;
    sheet.classList.add('is-dragging');
    backdrop?.classList.add('is-dragging');
    try { grabber.setPointerCapture(event.pointerId); } catch (_) {}
  });

  grabber.addEventListener('pointermove', (event) => {
    if (event.pointerId !== activePointerId) return;
    const dx = event.clientX - startX;
    const rawDy = event.clientY - startY;
    if (!moved && (Math.abs(dx) > 6 || Math.abs(rawDy) > 6)) moved = true;
    currentDy = Math.max(0, rawDy);
    applyDragProgress(currentDy);
  });

  const finishGrabberDrag = (event, cancelled = false) => {
    if (event.pointerId !== activePointerId) return;
    activePointerId = null;
    try {
      if (grabber.hasPointerCapture?.(event.pointerId)) grabber.releasePointerCapture(event.pointerId);
    } catch (_) {}
    if (moved) suppressClickUntil = Date.now() + 350;
    commitDragEnd(moved ? currentDy : 0, Date.now() - startTime, cancelled || !moved);
  };

  grabber.addEventListener('pointerup', (event) => finishGrabberDrag(event, false));
  grabber.addEventListener('pointercancel', (event) => finishGrabberDrag(event, true));
  grabber.addEventListener('click', (event) => {
    if (Date.now() < suppressClickUntil) {
      event.preventDefault();
      return;
    }
    resetDragStyles();
    onClose();
  });

  sheet.addEventListener('touchstart', (event) => {
    if (!sheet.classList.contains('open') || event.touches.length !== 1) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('.sheet-grabber, input, textarea, select, option')) return;
    const touch = event.touches[0];
    touchId = touch.identifier;
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    touchPrevX = touch.clientX;
    touchPrevY = touch.clientY;
    accumulatedDownAtTop = 0;
    dragStartY = touch.clientY;
    dragStartTime = Date.now();
    isBodyDragging = false;
    bodyDragDy = 0;
    lockedAsHorizontal = false;
  }, { passive: true });

  sheet.addEventListener('touchmove', (event) => {
    if (touchId === null || event.touches.length !== 1) return;
    const touch = Array.from(event.touches).find(t => t.identifier === touchId);
    if (!touch) return;

    const totalDx = touch.clientX - touchStartX;
    const totalDy = touch.clientY - touchStartY;
    const stepDx = touch.clientX - touchPrevX;
    const stepDy = touch.clientY - touchPrevY;
    touchPrevX = touch.clientX;
    touchPrevY = touch.clientY;

    if (!isBodyDragging) {
      if (lockedAsHorizontal) return;
      if (Math.abs(totalDx) > 10 && Math.abs(totalDx) > Math.abs(totalDy)) {
        lockedAsHorizontal = true;
        return;
      }
      const atTop = (scrollContainer?.scrollTop || 0) <= 0 && !hasScrolledInnerAncestor(event.target);
      if (atTop && stepDy > 0 && Math.abs(stepDy) >= Math.abs(stepDx)) {
        accumulatedDownAtTop += stepDy;
        if (accumulatedDownAtTop > 6) {
          isBodyDragging = true;
          dragStartY = touch.clientY;
          dragStartTime = Date.now();
          bodyDragDy = 0;
          sheet.classList.add('is-dragging');
          backdrop?.classList.add('is-dragging');
          if (event.cancelable) event.preventDefault();
        }
      } else {
        accumulatedDownAtTop = 0;
      }
      return;
    }

    if (event.cancelable) event.preventDefault();
    bodyDragDy = Math.max(0, touch.clientY - dragStartY);
    applyDragProgress(bodyDragDy);
  }, { passive: false });

  const finishBodyTouch = (cancelled = false) => {
    if (touchId === null) return;
    touchId = null;
    if (!isBodyDragging) return;
    const dy = bodyDragDy;
    const elapsed = Date.now() - dragStartTime;
    isBodyDragging = false;
    bodyDragDy = 0;
    commitDragEnd(dy, elapsed, cancelled);
  };

  sheet.addEventListener('touchend', () => finishBodyTouch(false), { passive: true });
  sheet.addEventListener('touchcancel', () => finishBodyTouch(true), { passive: true });
}

window.KrykhtaApp = {  };
})();
