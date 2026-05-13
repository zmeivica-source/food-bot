const TelegramBot = require("node-telegram-bot-api");
const Anthropic = require("@anthropic-ai/sdk");
const https = require("https");

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN || "ВАШ_TELEGRAM_TOKEN";
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || "ВАШ_ANTHROPIC_API_KEY";

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });
const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

const FOOD_ANALYSIS_PROMPT = `Ты профессиональный диетолог и нутрициолог. Проанализируй фото тарелки с едой.

Твоя задача:
1. Определи все блюда и продукты на тарелке
2. Оцени примерный вес/объём каждого компонента
3. Рассчитай КБЖУ для каждого компонента и итого

Ответь СТРОГО в следующем формате (без отклонений):

🍽️ *Состав блюда:*
- [продукт 1] — примерно [вес]г
- [продукт 2] — примерно [вес]г

📊 *КБЖУ на порцию:*
🔥 Калории: [число] ккал
💪 Белки: [число] г
🧈 Жиры: [число] г
🍞 Углеводы: [число] г

📋 *Разбивка по компонентам:*
[продукт 1]: [ккал] ккал | Б:[г] Ж:[г] У:[г]
[продукт 2]: [ккал] ккал | Б:[г] Ж:[г] У:[г]

💡 *Комментарий диетолога:*
[2-3 предложения о блюде: полезность, советы, на что обратить внимание]

⚠️ Важно: все значения приблизительные, погрешность может составлять 15-25%.`;

const userDiary = {};

function addToDiary(userId, analysis) {
  if (!userDiary[userId]) {
    userDiary[userId] = { meals: [], date: new Date().toDateString() };
  }
  if (userDiary[userId].date !== new Date().toDateString()) {
    userDiary[userId] = { meals: [], date: new Date().toDateString() };
  }
  userDiary[userId].meals.push({ time: new Date().toLocaleTimeString("ru-RU"), analysis });
}

async function downloadPhotoAsBase64(fileId) {
  const fileInfo = await bot.getFile(fileId);
  const fileUrl = `https://api.telegram.org/file/bot${TELEGRAM_TOKEN}/${fileInfo.file_path}`;
  return new Promise((resolve, reject) => {
    https.get(fileUrl, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve(Buffer.concat(chunks).toString("base64")));
      response.on("error", reject);
    });
  });
}

bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  const name = msg.from.first_name || "друг";
  bot.sendMessage(chatId,
    `👋 Привет, ${name}!\n\nЯ *FoodAI* — твой персональный нутрициолог.\n\n📸 Просто отправь мне *фото своей тарелки*, и я:\n• Определю что на ней\n• Оценю вес порций\n• Посчитаю КБЖУ\n• Дам совет диетолога\n\n📌 *Команды:*\n/diary — дневник питания за сегодня\n/clear — очистить дневник\n/help — помощь`,
    { parse_mode: "Markdown" }
  );
});

bot.onText(/\/help/, (msg) => {
  bot.sendMessage(msg.chat.id,
    `📖 *Как пользоваться:*\n\n1. Сфотографируй тарелку с едой\n2. Отправь фото в этот чат\n3. Получи анализ КБЖУ\n\n*Советы для точного результата:*\n• Фотографируй сверху или под углом 45°\n• Старайся, чтобы вся еда была в кадре\n• Хорошее освещение улучшает точность\n• Можно написать вес порции в подписи к фото\n\n⚠️ Все расчёты приблизительные (погрешность 15-25%)`,
    { parse_mode: "Markdown" }
  );
});

bot.onText(/\/diary/, (msg) => {
  const chatId = msg.chat.id;
  const diary = userDiary[msg.from.id];
  if (!diary || diary.meals.length === 0) {
    return bot.sendMessage(chatId, "📔 Дневник питания пуст. Отправь фото еды, чтобы начать отслеживать!");
  }
  let text = `📔 *Дневник питания за сегодня:*\n\n`;
  diary.meals.forEach((meal, i) => {
    text += `*Приём пищи ${i + 1}* (${meal.time})\n${meal.analysis}\n\n`;
  });
  bot.sendMessage(chatId, text, { parse_mode: "Markdown" });
});

bot.onText(/\/clear/, (msg) => {
  userDiary[msg.from.id] = { meals: [], date: new Date().toDateString() };
  bot.sendMessage(msg.chat.id, "🗑️ Дневник питания очищен!");
});

bot.on("photo", async (msg) => {
  const chatId = msg.chat.id;
  const photo = msg.photo[msg.photo.length - 1];
  const waitMsg = await bot.sendMessage(chatId, "🔍 Анализирую твою тарелку... Это займёт несколько секунд!");
  bot.sendChatAction(chatId, "typing");

  try {
    const imageBase64 = await downloadPhotoAsBase64(photo.file_id);
    const caption = msg.caption ? `\nДополнительная информация: ${msg.caption}` : "";

    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1024,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: imageBase64 } },
          { type: "text", text: FOOD_ANALYSIS_PROMPT + caption }
        ]
      }]
    });

    const analysis = response.content[0].text;
    addToDiary(msg.from.id, analysis);
    await bot.deleteMessage(chatId, waitMsg.message_id);
    await bot.sendMessage(chatId, analysis, { parse_mode: "Markdown" });

    const mealCount = userDiary[msg.from.id]?.meals?.length || 0;
    if (mealCount > 1) {
      await bot.sendMessage(chatId,
        `📔 Это уже *${mealCount}-й приём пищи* сегодня. Напиши /diary чтобы посмотреть итог за день.`,
        { parse_mode: "Markdown" }
      );
    }
  } catch (error) {
    console.error("Ошибка анализа:", error);
    await bot.deleteMessage(chatId, waitMsg.message_id).catch(() => {});
    await bot.sendMessage(chatId, "⚠️ Не удалось проанализировать фото. Попробуй ещё раз или отправь более чёткое изображение.");
  }
});

bot.on("message", (msg) => {
  if (msg.photo || msg.text?.startsWith("/")) return;
  bot.sendMessage(msg.chat.id,
    "📸 Отправь мне *фото тарелки* с едой, и я посчитаю КБЖУ!\n\nМожешь добавить подпись к фото с весом порции для более точного расчёта.",
    { parse_mode: "Markdown" }
  );
});

console.log("🥗 FoodAI бот запущен!");