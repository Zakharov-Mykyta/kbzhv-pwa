(() => {
const { state, persistState, showToast, getCurrentTimeStr } = window.KrykhtaCore;
const { requestNutritionLabelOcr } = window.KrykhtaGemini;
const { renderDiary } = window.KrykhtaDiary;
const { closeAttachmentMenu, cancelVoiceRecognitionForBackground, detectMealCategory, imageFileToDataUrl } = window.KrykhtaFoodInput;
let barcodeScannerInstance = null;
let barcodeScannerStarting = false;
let barcodeStartPromise = null;
let barcodeStopPromise = null;
let barcodeActiveStream = null;
let barcodeSessionId = 0;
let barcodeResumePending = false;
let barcodeResultHandled = false;
let scannedProduct = null;
let barcodeLibraryPromise = null;
let nativeDetectorRaf = null;

function setBarcodeStatus(message, kind = '') {
  const el = document.getElementById('barcodeStatus');
  if (!el) return;
  el.textContent = message;
  el.className = `barcode-status mb-3${kind ? ' ' + kind : ''}`;
}

function loadBarcodeLibrary() {
  if (window.Html5Qrcode) return Promise.resolve(window.Html5Qrcode);
  if (barcodeLibraryPromise) return barcodeLibraryPromise;
  barcodeLibraryPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
    script.async = true;
    script.onload = () => {
      if (window.Html5Qrcode) resolve(window.Html5Qrcode);
      else { barcodeLibraryPromise = null; reject(new Error('Бібліотека сканера не завантажилася.')); }
    };
    script.onerror = () => {
      barcodeLibraryPromise = null;
      script.remove();
      reject(new Error('Не вдалося завантажити сканер. Перевір підключення до інтернету.'));
    };
    document.head.appendChild(script);
  });
  return barcodeLibraryPromise;
}

function releaseBarcodeVideoTracks() {
  if (nativeDetectorRaf) {
    cancelAnimationFrame(nativeDetectorRaf);
    nativeDetectorRaf = null;
  }
  const reader = document.getElementById('barcodeReader');
  const streams = new Set();
  if (barcodeActiveStream) streams.add(barcodeActiveStream);
  reader?.querySelectorAll('video').forEach(video => {
    if (video.srcObject && typeof video.srcObject.getTracks === 'function') streams.add(video.srcObject);
    try { video.pause(); } catch (_) {}
  });
  streams.forEach(stream => {
    if (!stream || typeof stream.getTracks !== 'function') return;
    stream.getTracks().forEach(track => {
      try { track.stop(); } catch (_) {}
    });
  });
  reader?.querySelectorAll('video').forEach(video => {
    try { video.srcObject = null; } catch (_) {}
  });
  barcodeActiveStream = null;
}

async function disposeBarcodeScanner(scanner) {
  const reader = document.getElementById('barcodeReader');
  const video = reader?.querySelector('video');
  if (video?.srcObject) barcodeActiveStream = video.srcObject;
  if (scanner && typeof scanner.stop === 'function') {
    try { if (scanner.isScanning) await scanner.stop(); } catch (_) {}
  }
  releaseBarcodeVideoTracks();
  if (scanner && typeof scanner.clear === 'function') {
    try { scanner.clear(); } catch (_) {}
  }
  releaseBarcodeVideoTracks();
}

async function tryStartNativeBarcodeDetector(session) {
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) return false;
  let formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'itf'];
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    formats = formats.filter(f => supported.includes(f));
    if (!formats.length) return false;
  } catch (_) {
    return false;
  }

  const reader = document.getElementById('barcodeReader');
  const sheet = document.getElementById('barcodeSheet');
  if (!reader || session !== barcodeSessionId || !sheet?.classList.contains('visible') || document.hidden) return true;

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' } },
    audio: false
  });
  barcodeActiveStream = stream;
  if (session !== barcodeSessionId || !sheet.classList.contains('visible') || document.hidden) {
    releaseBarcodeVideoTracks();
    return true;
  }

  reader.innerHTML = '';
  const video = document.createElement('video');
  video.setAttribute('playsinline', '');
  video.muted = true;
  video.srcObject = stream;
  reader.appendChild(video);
  await video.play();

  const detector = new window.BarcodeDetector({ formats });
  barcodeScannerInstance = { isNative: true };
  barcodeScannerStarting = false;
  setBarcodeStatus('Наведи штрихкод у рамку.');

  const scanFrame = async () => {
    if (session !== barcodeSessionId || barcodeResultHandled || !barcodeScannerInstance?.isNative) return;
    if (video.readyState >= 2) {
      try {
        const codes = await detector.detect(video);
        const match = codes.find(c => /^\d{8,14}$/.test(String(c.rawValue || '').replace(/\s+/g, '')));
        if (match) {
          handleBarcodeDetected(match.rawValue);
          return;
        }
      } catch (_) {}
    }
    nativeDetectorRaf = requestAnimationFrame(scanFrame);
  };
  nativeDetectorRaf = requestAnimationFrame(scanFrame);
  return true;
}

async function startBarcodeScanner(session) {
  let scanner = null;
  let startPromise = null;
  try {
    barcodeScannerStarting = true;
    // Prefer zero-dependency native BarcodeDetector when available
    try {
      const startedNative = await tryStartNativeBarcodeDetector(session);
      if (startedNative) return;
    } catch (_) {
      releaseBarcodeVideoTracks();
    }

    const Scanner = await loadBarcodeLibrary();
    const sheet = document.getElementById('barcodeSheet');
    if (session !== barcodeSessionId || !sheet?.classList.contains('visible') || document.hidden) return;
    const reader = document.getElementById('barcodeReader');
    if (reader) reader.innerHTML = '';
    const formats = window.Html5QrcodeSupportedFormats;
    const supported = formats ? [formats.EAN_13, formats.EAN_8, formats.UPC_A, formats.UPC_E, formats.CODE_128, formats.ITF].filter(v => v !== undefined) : undefined;

    scanner = new Scanner('barcodeReader', { formatsToSupport: supported, verbose: false });
    barcodeScannerInstance = scanner;
    startPromise = scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 270, height: 140 }, aspectRatio: 1.7, rememberLastUsedCamera: false },
      code => handleBarcodeDetected(code),
      () => {}
    );
    barcodeStartPromise = startPromise;
    await startPromise;

    if (barcodeStartPromise === startPromise) barcodeStartPromise = null;
    const video = reader?.querySelector('video');
    if (video?.srcObject) barcodeActiveStream = video.srcObject;
    if (session !== barcodeSessionId || !sheet.classList.contains('visible') || document.hidden) {
      if (barcodeScannerInstance === scanner) await stopBarcodeScanner();
      else if (barcodeStopPromise) await barcodeStopPromise;
      return;
    }
    barcodeScannerStarting = false;
    setBarcodeStatus('Наведи штрихкод у рамку.');
  } catch (error) {
    if (barcodeStartPromise === startPromise) barcodeStartPromise = null;
    if (barcodeScannerInstance === scanner && scanner) await stopBarcodeScanner();
    else if (barcodeStopPromise) await barcodeStopPromise;
    else if (scanner) await disposeBarcodeScanner(scanner);
    if (session !== barcodeSessionId || document.hidden) return;
    barcodeScannerStarting = false;
    setBarcodeStatus(`${error.message || 'Не вдалося запустити камеру.'} Перевір HTTPS або введи код вручну.`, 'error');
  }
}

async function stopBarcodeScanner() {
  if (barcodeStopPromise) return barcodeStopPromise;
  const scanner = barcodeScannerInstance;
  const pendingStart = barcodeStartPromise;
  barcodeScannerInstance = null;
  barcodeStartPromise = null;
  barcodeScannerStarting = false;
  barcodeStopPromise = (async () => {
    if (pendingStart) {
      try { await pendingStart; } catch (_) {}
    }
    await disposeBarcodeScanner(scanner);
    const reader = document.getElementById('barcodeReader');
    if (reader) reader.innerHTML = '';
  })().finally(() => { barcodeStopPromise = null; });
  return barcodeStopPromise;
}

async function openBarcodeSheet() {
  const sheet = document.getElementById('barcodeSheet');
  if (sheet.classList.contains('open') && (barcodeScannerStarting || barcodeScannerInstance)) return;
  const session = ++barcodeSessionId;
  barcodeResumePending = false;
  barcodeResultHandled = false;
  scannedProduct = null;
  document.getElementById('barcodeProductPanel').classList.add('hidden');
  document.getElementById('barcodeManualInput').value = '';
  document.getElementById('barcodeServingGrams').value = 100;
  document.getElementById('barcodeTime').value = getCurrentTimeStr();
  document.documentElement.classList.add('barcode-scanner-open');
  setBarcodeStatus('Підключаю камеру…');
  document.getElementById('barcodeBackdrop').classList.add('visible');
  sheet.classList.add('visible');
  requestAnimationFrame(() => {
    if (session !== barcodeSessionId) return;
    document.getElementById('barcodeBackdrop').classList.add('open');
    sheet.classList.add('open');
  });

  await stopBarcodeScanner();
  if (session !== barcodeSessionId || !sheet.classList.contains('visible')) return;
  await startBarcodeScanner(session);
}

async function closeBarcodeSheet() {
  const closingSession = ++barcodeSessionId;
  barcodeResumePending = false;
  document.getElementById('barcodeBackdrop').classList.remove('open');
  document.getElementById('barcodeSheet').classList.remove('open');
  await stopBarcodeScanner();
  setTimeout(() => {
    if (closingSession !== barcodeSessionId || document.getElementById('barcodeSheet').classList.contains('open')) return;
    document.getElementById('barcodeBackdrop').classList.remove('visible');
    document.getElementById('barcodeSheet').classList.remove('visible');
    document.documentElement.classList.remove('barcode-scanner-open');
  }, 340);
}

async function handleBarcodeDetected(code) {
  if (barcodeScannerStarting || !barcodeScannerInstance || barcodeResultHandled) return;
  const normalized = String(code || '').replace(/\s+/g, '');
  if (!/^\d{8,14}$/.test(normalized)) return;
  barcodeResultHandled = true;
  barcodeScannerStarting = false;
  await stopBarcodeScanner();
  const reader = document.getElementById('barcodeReader');
  if (reader) reader.innerHTML = '';
  await lookupOpenFoodFacts(normalized);
}

function suspendMediaForBackground() {
  cancelVoiceRecognitionForBackground();
  const sheet = document.getElementById('barcodeSheet');
  const scannerWasActive = Boolean(barcodeScannerStarting || barcodeScannerInstance || barcodeStartPromise);
  if (sheet?.classList.contains('open') && scannerWasActive) {
    barcodeResumePending = true;
    ++barcodeSessionId;
    stopBarcodeScanner();
  }
}

async function resumeBarcodeScannerAfterForeground() {
  if (!barcodeResumePending || document.hidden) return;
  barcodeResumePending = false;
  const sheet = document.getElementById('barcodeSheet');
  if (!sheet?.classList.contains('open')) return;
  const session = ++barcodeSessionId;
  setBarcodeStatus('Повторно підключаю камеру…');
  await stopBarcodeScanner();
  if (session !== barcodeSessionId || document.hidden || !sheet.classList.contains('open')) return;
  await startBarcodeScanner(session);
}

async function lookupBarcodeManually() {
  const code = document.getElementById('barcodeManualInput').value.trim().replace(/\s+/g, '');
  if (!/^\d{8,14}$/.test(code)) {
    setBarcodeStatus('Введи коректний штрихкод довжиною 8–14 цифр.', 'error');
    return;
  }
  await lookupOpenFoodFacts(code);
}

function populateScannedProductPanel(product) {
  scannedProduct = product;
  document.getElementById('barcodeProductName').textContent = scannedProduct.name;
  document.getElementById('barcodeProductBrand').textContent = scannedProduct.brand;
  document.getElementById('barcodeProductCode').textContent = scannedProduct.code === 'ocr-label'
    ? 'Розпізнано з фото етикетки'
    : `Штрихкод · ${scannedProduct.code}`;
  const image = document.getElementById('barcodeProductImage');
  if (scannedProduct.image) image.src = scannedProduct.image; else image.removeAttribute('src');
  document.getElementById('barcodeKcal100').textContent = Math.round(scannedProduct.kcal);
  document.getElementById('barcodeProtein100').textContent = `${scannedProduct.protein.toFixed(1)} г`;
  document.getElementById('barcodeFat100').textContent = `${scannedProduct.fat.toFixed(1)} г`;
  document.getElementById('barcodeCarb100').textContent = `${scannedProduct.carb.toFixed(1)} г`;
  document.getElementById('barcodeMeal').value = detectMealCategory('');
  document.getElementById('barcodeTime').value = getCurrentTimeStr();
  document.getElementById('barcodeProductPanel').classList.remove('hidden');
  updateBarcodeServingPreview();
  setBarcodeStatus('Перевір дані та порцію.', 'success');
}

async function fetchOpenFoodFactsProduct(code) {
  const url = `https://world.openfoodfacts.org/api/v3/product/${encodeURIComponent(code)}?fields=code,status,product_name,product_name_uk,product_name_en,brands,quantity,image_front_small_url,nutriments&lc=uk&cc=ua`;
  const response = await fetch(url, { headers: { 'Accept': 'application/json' } });
  if (!response.ok) throw new Error(`Сервіс продуктів відповів HTTP ${response.status}.`);
  const data = await response.json();
  if (!['success', 'success_with_warnings'].includes(data.status) || !data.product) {
    throw new Error('Продукт не знайдений у базі. Спробуй сфотографувати етикетку КБЖВ.');
  }
  const product = data.product;
  const n = product.nutriments || {};
  const kcal = Number(n['energy-kcal_100g'] ?? (Number(n['energy-kj_100g']) / 4.184));
  const protein = Number(n.proteins_100g);
  const fat = Number(n.fat_100g);
  const carb = Number(n.carbohydrates_100g);
  if (![kcal, protein, fat, carb].every(v => Number.isFinite(v) && v >= 0)) {
    throw new Error('У картці продукту немає повних даних КБЖВ на 100 г. Спробуй фото етикетки.');
  }
  return {
    code,
    name: String(product.product_name_uk || product.product_name || product.product_name_en || '').trim() || `Продукт ${code}`,
    brand: String(product.brands || '').trim(),
    image: String(product.image_front_small_url || ''),
    kcal, protein, fat, carb
  };
}

async function lookupOpenFoodFacts(code) {
  if (!navigator.onLine) {
    if (!Array.isArray(state.appState.offlineQueue)) state.appState.offlineQueue = [];
    state.appState.offlineQueue.push({
      id: `off_bc_${Date.now()}`,
      type: 'barcode',
      code,
      dateKey: state.selectedDateKey,
      meal: detectMealCategory(''),
      time: getCurrentTimeStr(),
      grams: 100
    });
    persistState(true);
    setBarcodeStatus(`Немає інтернету — штрихкод ${code} збережено в чергу (додасться по 100 г після появи мережі).`, 'success');
    showToast('Штрихкод додано в офлайн-чергу', '📥');
    return;
  }

  setBarcodeStatus('Шукаю продукт…');
  document.getElementById('barcodeProductPanel').classList.add('hidden');
  try {
    const product = await fetchOpenFoodFactsProduct(code);
    populateScannedProductPanel(product);
  } catch (error) {
    setBarcodeStatus(error.message || 'Не вдалося отримати дані продукту.', 'error');
  }
}

async function handleBarcodeLabelPhoto(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  const key = (state.appState.apiKey || '').trim();
  const model = (state.appState.geminiModel || '').trim();
  if (!key || !model) {
    setBarcodeStatus('Для OCR етикетки додай API-ключ і модель Gemini в Налаштуваннях.', 'error');
    return;
  }
  setBarcodeStatus('Зчитую табличку КБЖВ з фото…');
  try {
    const imageDataUrl = await imageFileToDataUrl(file, 1400, 0.85);
    const product = await requestNutritionLabelOcr(model, key, imageDataUrl);
    populateScannedProductPanel({
      code: 'ocr-label',
      name: product.name,
      brand: product.brand,
      image: imageDataUrl,
      kcal: product.kcal,
      protein: product.protein,
      fat: product.fat,
      carb: product.carb
    });
  } catch (error) {
    setBarcodeStatus(error.message || 'Не вдалося розпізнати етикетку.', 'error');
  }
}

function updateBarcodeServingPreview() {
  if (!scannedProduct) return;
  const grams = Math.max(1, Number(document.getElementById('barcodeServingGrams').value) || 1);
  document.getElementById('barcodeServingKcal').textContent = `${Math.round(scannedProduct.kcal * grams / 100)} ккал`;
}

function addScannedProduct() {
  if (!scannedProduct) return;
  const grams = Math.max(1, Math.min(5000, Number(document.getElementById('barcodeServingGrams').value) || 100));
  const time = document.getElementById('barcodeTime').value || getCurrentTimeStr();
  const meal = document.getElementById('barcodeMeal').value;
  if (!state.appState.logs[state.selectedDateKey]) state.appState.logs[state.selectedDateKey] = [];
  state.appState.logs[state.selectedDateKey].push({
    id: 'barcode_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    mod: Date.now(), meal, time, name: scannedProduct.name, grams,
    kcal: Math.round(scannedProduct.kcal * grams / 100),
    protein: Math.round(scannedProduct.protein * grams / 100 * 10) / 10,
    fat: Math.round(scannedProduct.fat * grams / 100 * 10) / 10,
    carb: Math.round(scannedProduct.carb * grams / 100 * 10) / 10,
    source: scannedProduct.code === 'ocr-label' ? 'ocr-label' : 'barcode',
    barcode: scannedProduct.code
  });
  persistState();
  renderDiary();
  closeBarcodeSheet();
  showToast(scannedProduct.code === 'ocr-label' ? 'Продукт додано з етикетки' : 'Продукт додано зі штрихкоду', '✅');
}

function initBarcodeEvents() {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspendMediaForBackground();
    else resumeBarcodeScannerAfterForeground();
  });
  window.addEventListener('pagehide', suspendMediaForBackground);
  window.addEventListener('pageshow', () => {
    if (!document.hidden) resumeBarcodeScannerAfterForeground();
  });
  document.getElementById('barcodeOpenBtn')?.addEventListener('click', () => {
    closeAttachmentMenu();
    openBarcodeSheet();
  });
  document.getElementById('barcodeServingGrams')?.addEventListener('input', updateBarcodeServingPreview);
}

window.KrykhtaBarcode = { openBarcodeSheet, closeBarcodeSheet, lookupBarcodeManually, fetchOpenFoodFactsProduct, handleBarcodeLabelPhoto, updateBarcodeServingPreview, addScannedProduct, initBarcodeEvents };
})();
