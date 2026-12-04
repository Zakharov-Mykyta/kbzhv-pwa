(() => {
// Dedicated Gemini API client for food parsing, assistant chat, and nutrition label OCR.

function buildGeminiSystemInstruction(defaultPrompt, customPrompt, activeDishware = null, extraInstruction = '') {
  const base = (customPrompt || defaultPrompt).trim();
  const tareInfo = activeDishware
    ? `\nКористувач може зважувати страву разом із посудом "${activeDishware.name}" (вага тари ${activeDishware.weight} г). Якщо явно вказано, що вага з посудом, врахуй це; якщо ні — рахуй чисту вагу їжі.`
    : '';
  const extra = extraInstruction ? `\nДодаткова умова: ${extraInstruction}` : '';
  return `${base}${tareInfo}${extra}`;
}

async function geminiRequest(model, key, systemInstruction, userText, imageDataUrl = null) {
  const parts = [{ text: userText }];
  if (imageDataUrl) {
    const match = String(imageDataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) throw new Error('Не вдалося підготувати зображення для запиту.');
    parts.unshift({ inlineData: { mimeType: match[1], data: match[2] } });
  }
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: 0.25, responseMimeType: 'application/json' }
    })
  });
  if (!response.ok) {
    let message = '';
    try { message = (await response.json()).error?.message || ''; } catch (_) {}
    throw new Error(message || `Gemini API · HTTP ${response.status}`);
  }
  const data = await response.json();
  const text = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').filter(Boolean).join('\n').trim();
  if (!text) {
    const reason = data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason || 'порожня відповідь';
    throw new Error(`Gemini не повернув відповідь (${reason}).`);
  }
  return text;
}

async function requestNutritionLabelOcr(model, key, imageDataUrl) {
  const systemInstruction = `Ти — точний OCR-аналізатор етикеток харчування. Прочитай табличку харчової цінності на фото та поверни дані на 100 г (або 100 мл) продукту.
Відповідай ВИКЛЮЧНО одним коректним JSON-об'єктом без Markdown:
{"name":"назва продукту з етикетки або 'Продукт з етикетки'","brand":"виробник або порожній рядок","kcal":0,"protein":0,"fat":0,"carb":0}
Усі числові значення мають бути невід'ємними числами на 100 г. Якщо на фото вказано кДж без ккал, поділи кДж на 4.184.`;
  const raw = await geminiRequest(model, key, systemInstruction, 'Зчитай КБЖВ на 100 г з цієї етикетки.', imageDataUrl);
  const parsed = JSON.parse(raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim());
  const kcal = Math.round(Number(parsed.kcal));
  const protein = Math.round(Number(parsed.protein) * 10) / 10;
  const fat = Math.round(Number(parsed.fat) * 10) / 10;
  const carb = Math.round(Number(parsed.carb) * 10) / 10;
  if (![kcal, protein, fat, carb].every(v => Number.isFinite(v) && v >= 0)) {
    throw new Error('Не вдалося розпізнати КБЖВ на етикетці.');
  }
  return {
    name: String(parsed.name || '').trim() || 'Продукт з етикетки',
    brand: String(parsed.brand || '').trim(),
    kcal,
    protein,
    fat,
    carb
  };
}

async function requestAssistantTurn({ key, model, contents, systemInstruction }) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig: { temperature: 0.35, responseMimeType: 'application/json' }
    })
  });
  if (!response.ok) {
    let message = '';
    try { message = (await response.json()).error?.message || ''; } catch (_) {}
    throw new Error(message || `Gemini API · HTTP ${response.status}`);
  }
  const data = await response.json();
  const output = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').filter(Boolean).join('\n').trim();
  if (!output) {
    throw new Error(`Gemini не повернув відповідь (${data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason || 'порожня відповідь'}).`);
  }
  let parsed;
  try {
    parsed = JSON.parse(output.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim());
  } catch (_) {
    throw new Error('Gemini повернув некоректний формат відповіді. Спробуй переформулювати запит.');
  }
  if (!parsed || !['answer', 'add_food'].includes(parsed.type) || typeof parsed.reply !== 'string') {
    throw new Error('Gemini повернув відповідь неочікуваного формату.');
  }
  return parsed;
}

globalThis.KrykhtaGemini = {
  buildGeminiSystemInstruction, geminiRequest, requestNutritionLabelOcr, requestAssistantTurn
};
})();
