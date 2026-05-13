const TelegramBot = require(“node-telegram-bot-api”);
const https = require(“https”);

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

const FOOD_PROMPT = `Ты профессиональный диетолог и нутрициолог. Проанализируй фото тарелки с едой.

Твоя задача:

1. Определи все блюда и продукты на тарелке
1. Оцени примерный вес/объём каждого компонента
1. Рассчитай КБЖУ для каждого компонента и итого

Ответь СТРОГО в следующем формате:

🍽️ Состав блюда:

- [продукт 1] — примерно [вес]г
- [продукт 2] — примерно [вес]г

📊 КБЖУ на порцию:
🔥 Калории: [число] ккал
💪 Белки: [число] г
🧈 Жиры: [число] г
🍞 Углеводы: [число] г

📋 Разбивка по компонентам:
[продукт 1]: [ккал] ккал | Б:[г] Ж:[г] У:[г]
[продукт 2]: [ккал] ккал | Б:[г] Ж:[г] У:[г]

💡 Комментарий диетолога:
[2-3 предложения о блюде]

⚠️ Все значения приблизительные, погрешность 15-25%.`;

// Дневник питания
const userDiary = {};

function addToDiary(userId, analysis) {
if (!userDiary[userId] || userDiary[userId].date !== new Date().toDateString()) {
userDiary[userId] = { meals: [], date: new Date().toDateString() };
}
userDiary[userId].meals.push({
time: new Date().toLocaleTimeString(“ru-RU”),
analysis,
});
}

// Скачать фото из Telegram
async function downloadPhoto(fileId) {
const fileInfo = await bot.getFile(fileId);
const fileUrl = `https://api.telegram.org/file/bot${TELEGRAM_TOKEN}/${fileInfo.file_path}`;

return new Promise((resolve, reject) => {
https.get(fileUrl, (res) => {
const chunks = [];
res.on(“data”, (chunk) => chunks.push(chunk));
res.on(“end”, () => resolve(Buffer.concat(chunks).toString(“base64”)));
res.on(“error”, reject);
});
});
}

// Запрос к Gemini
async function analyzeWithGemini(imageBase64, extraText = “”) {
const body = JSON.stringify({
contents: [
{
parts: [
{ text: FOOD_PROMPT + (extraText ? `\nДополнительно: ${extraText}` : “”) },
{
inline_data: {
mime_type: “image/jpeg”,
data: imageBase64,
},
},
],
},
],
});

return new Promise((resolve, reject) => {
const options = {
hostname: “generativelanguage.googleapis.com”,
path: `/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`,
method: “POST”,
headers: {
“Content-Type”: “application/json”,
“Content-Length”: Buffer.byteLength(body),
},
};

```
const req = https.request(options, (res) => {
  let data = "";
  res.on("data", (chunk) => (data += chunk));
  res.on("end", () => {
    try {
      const parsed = JSON.parse(data);
      const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) resolve(text);
      else reject(new Error("Пустой ответ от Gemini: " + data));
    } catch (e) {
      reject(e);
    }
  });
});

req.on("error", reject);
req.write(body);
req.end();
```

});
}

// ==============================
// КОМАНДЫ
// ==============================

bot.onText(//start/, (msg) => {
const name = msg.from.first_name || “друг”;
bot.sendMessage(
msg.chat.id,
`👋 Привет, ${name}!\n\nЯ FoodAI — твой персональный нутрициолог.\n\n📸 Отправь мне фото тарелки, и я:\n• Определю что на ней\n• Оценю вес порций\n• Посчитаю КБЖУ\n• Дам совет диетолога\n\n📌 Команды:\n/diary — дневник питания за сегодня\n/clear — очистить дневник\n/help — помощь`
);
});

bot.onText(//help/, (msg) => {
bot.sendMessage(
msg.chat.id,
`📖 Как пользоваться:\n\n1. Сфотографируй тарелку с едой\n2. Отправь фото в этот чат\n3. Получи анализ КБЖУ\n\nСоветы для точного результата:\n• Фотографируй сверху или под углом 45°\n• Вся еда должна быть в кадре\n• Хорошее освещение улучшает точность\n• Можно написать вес порции в подписи к фото\n\n⚠️ Погрешность расчётов 15-25%`
);
});

bot.onText(//diary/, (msg) => {
const diary = userDiary[msg.from.id];
if (!diary || diary.meals.length === 0) {
return bot.sendMessage(msg.chat.id, “📔 Дневник пуст. Отправь фото еды, чтобы начать!”);
}
let text = “📔 Дневник питания за сегодня:\n\n”;
diary.meals.forEach((meal, i) => {
text += `Приём пищи ${i + 1} (${meal.time})\n${meal.analysis}\n\n`;
});
bot.sendMessage(msg.chat.id, text);
});

bot.onText(//clear/, (msg) => {
userDiary[msg.from.id] = { meals: [], date: new Date().toDateString() };
bot.sendMessage(msg.chat.id, “🗑️ Дневник очищен!”);
});

// ==============================
// ОБРАБОТКА ФОТО
// ==============================

bot.on(“photo”, async (msg) => {
const chatId = msg.chat.id;
const photo = msg.photo[msg.photo.length - 1];

const waitMsg = await bot.sendMessage(chatId, “🔍 Анализирую тарелку… Подожди несколько секунд!”);
bot.sendChatAction(chatId, “typing”);

try {
const imageBase64 = await downloadPhoto(photo.file_id);
const analysis = await analyzeWithGemini(imageBase64, msg.caption || “”);

```
addToDiary(msg.from.id, analysis);
await bot.deleteMessage(chatId, waitMsg.message_id);
await bot.sendMessage(chatId, analysis);

const mealCount = userDiary[msg.from.id]?.meals?.length || 0;
if (mealCount > 1) {
  await bot.sendMessage(chatId, `📔 Приём пищи ${mealCount} за сегодня. Напиши /diary чтобы посмотреть итог дня.`);
}
```

} catch (err) {
console.error(“Ошибка:”, err);
await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
await bot.sendMessage(chatId, “⚠️ Не удалось проанализировать фото. Попробуй ещё раз!”);
}
});

bot.on(“message”, (msg) => {
if (msg.photo || msg.text?.startsWith(”/”)) return;
bot.sendMessage(msg.chat.id, “📸 Отправь мне фото тарелки с едой, и я посчитаю КБЖУ!”);
});

console.log(“🥗 FoodAI (Gemini) бот запущен!”);
