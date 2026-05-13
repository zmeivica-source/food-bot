const TelegramBot = require("node-telegram-bot-api");
const https = require("https");

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

const FOOD_PROMPT = "Ты профессиональный диетолог. Проанализируй фото тарелки с едой. Определи все продукты, оцени вес каждого, рассчитай КБЖУ. Ответь в формате:\n\nСостав блюда:\n- продукт - вес г\n\nКБЖУна порцию:\nКалории: ккал\nБелки: г\nЖиры: г\nУглеводы: г\n\nКомментарий диетолога: (2-3 предложения)\n\nВсе значения приблизительные, погрешность 15-25%.";

const userDiary = {};

function addToDiary(userId, analysis) {
  if (!userDiary[userId] || userDiary[userId].date !== new Date().toDateString()) {
    userDiary[userId] = { meals: [], date: new Date().toDateString() };
  }
  userDiary[userId].meals.push({ time: new Date().toLocaleTimeString("ru-RU"), analysis });
}

async function downloadPhoto(fileId) {
  const fileInfo = await bot.getFile(fileId);
  const fileUrl = "https://api.telegram.org/file/bot" + TELEGRAM_TOKEN + "/" + fileInfo.file_path;
  return new Promise((resolve, reject) => {
    https.get(fileUrl, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve(Buffer.concat(chunks).toString("base64")));
      res.on("error", reject);
    });
  });
}

async function analyzeWithGemini(imageBase64) {
  const body = JSON.stringify({
    contents: [{ parts: [
      { text: FOOD_PROMPT },
      { inline_data: { mime_type: "image/jpeg", data: imageBase64 } }
    ]}]
  });

  return new Promise((resolve, reject) => {
    const options = {
      hostname: "generativelanguage.googleapis.com",
      path: "/v1beta/models/gemini-1.5-flash:generateContent?key=" + GEMINI_API_KEY,
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }
    };
    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          const text = parsed.candidates[0].content.parts[0].text;
          resolve(text);
        } catch (e) { reject(e); }
      });
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

bot.onText(/\/start/, (msg) => {
  const name = msg.from.first_name || "друг";
  bot.sendMessage(msg.chat.id, "Привет, " + name + "! Я FoodAI - твой нутрициолог.\n\nОтправь фото тарелки и я посчитаю КБЖУ!\n\nКоманды:\n/diary - дневник питания\n/clear - очистить дневник");
});

bot.onText(/\/diary/, (msg) => {
  const diary = userDiary[msg.from.id];
  if (!diary || diary.meals.length === 0) {
    return bot.sendMessage(msg.chat.id, "Дневник пуст. Отправь фото еды!");
  }
  let text = "Дневник питания за сегодня:\n\n";
  diary.meals.forEach((meal, i) => { text += "Приём " + (i+1) + " (" + meal.time + ")\n" + meal.analysis + "\n\n"; });
  bot.sendMessage(msg.chat.id, text);
});

bot.onText(/\/clear/, (msg) => {
  userDiary[msg.from.id] = { meals: [], date: new Date().toDateString() };
  bot.sendMessage(msg.chat.id, "Дневник очищен!");
});

bot.on("photo", async (msg) => {
  const chatId = msg.chat.id;
  const photo = msg.photo[msg.photo.length - 1];
  const waitMsg = await bot.sendMessage(chatId, "Анализирую тарелку... Подожди!");
  try {
    const imageBase64 = await downloadPhoto(photo.file_id);
    const analysis = await analyzeWithGemini(imageBase64);
    addToDiary(msg.from.id, analysis);
    await bot.deleteMessage(chatId, waitMsg.message_id);
    await bot.sendMessage(chatId, analysis);
  } catch (err) {
    console.error("Ошибка:", err);
    await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
    await bot.sendMessage(chatId, "Не удалось проанализировать фото. Попробуй ещё раз!");
  }
});

bot.on("message", (msg) => {
  if (msg.photo || msg.text?.startsWith("/")) return;

  bot.sendMessage(msg.chat.id, "Отправь фото тарелки с едой, и я посчитаю КБЖУ!");
});

console.log("FoodAI Gemini бот запущен!");
