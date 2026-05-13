const TelegramBot = require("node-telegram-bot-api");
const https = require("https");
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });
const PROMPT = "Ты диетолог. Проанализируй фото еды. Напиши состав блюда с весом каждого продукта в граммах, затем КБЖУ: калории, белки, жиры, углеводы. Затем короткий совет.";
const diary = {};
async function getPhoto(fileId) {
  const info = await bot.getFile(fileId);
  const url = "https://api.telegram.org/file/bot" + TELEGRAM_TOKEN + "/" + info.file_path;
  return new Promise(function(resolve, reject) {
    https.get(url, function(res) {
      const parts = [];
      res.on("data", function(d) { parts.push(d); });
      res.on("end", function() { resolve(Buffer.concat(parts).toString("base64")); });
      res.on("error", reject);
    });
  });
}
async function gemini(img) {
  const body = JSON.stringify({ contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: "image/jpeg", data: img } }] }] });
  return new Promise(function(resolve, reject) {
    const req = https.request({ hostname: "generativelanguage.googleapis.com", path: "/v1beta/models/gemini-2.0-flash:generateContent?key=" + GEMINI_API_KEY, method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } }, function(res) {
      let d = "";
      res.on("data", function(c) { d += c; });
      res.on("end", function() {
        try { resolve(JSON.parse(d).candidates[0].content.parts[0].text); }
        catch(e) { reject(new Error(d)); }
      });
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}
bot.onText(/\/start/, function(msg) {
  bot.sendMessage(msg.chat.id, "Привет! Отправь фото тарелки — посчитаю КБЖУ!\n\n/diary — дневник\n/clear — очистить");
});
bot.onText(/\/diary/, function(msg) {
  const d = diary[msg.from​​​​​​​​​​​​​​​​
