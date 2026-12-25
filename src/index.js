const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const ALLOWED_ORIGINS = new Set([
  "https://monalisa-c78.pages.dev",
  "https://monalisa-chat-proxy.monalisa-c78.pages.dev",
  "https://monalisabd.com",
  "https://www.monalisabd.com"
]);

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(data, status = 200, request) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...(request ? corsHeaders(request) : {})
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    if (request.method === "GET" && url.pathname === "/api/health") {
      return json({ ok: true, service: "monalisa-backend", aiConfigured: Boolean(env.AI) }, 200, request);
    }

    if (request.method === "GET" && url.pathname === "/api/telegram/health") {
      return json({
        ok: true,
        telegram: {
          tokenConfigured: Boolean(env.TELEGRAM_BOT_TOKEN),
          secretConfigured: Boolean(env.TELEGRAM_WEBHOOK_SECRET),
          aiConfigured: Boolean(env.AI)
        }
      }, 200, request);
    }

    if (request.method === "POST" && url.pathname === "/api/telegram/webhook") {
      if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) {
        return json({ ok: false, error: "Telegram Preview secrets are not configured." }, 503, request);
      }
      const suppliedSecret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
      if (suppliedSecret !== env.TELEGRAM_WEBHOOK_SECRET) {
        return json({ ok: false, error: "Unauthorized." }, 401, request);
      }

      let update;
      try {
        update = await request.json();
      } catch {
        return json({ ok: false, error: "Invalid Telegram update JSON." }, 400, request);
      }

      const incoming = update?.message || update?.edited_message;
      const chatId = incoming?.chat?.id;
      const message = typeof incoming?.text === "string" ? incoming.text.trim() : "";
      if (!chatId || !message) return json({ ok: true, ignored: true }, 200, request);

      let reply;
      if (message === "/start" || message.startsWith("/start ")) {
        reply = "Hello! I’m MONALISA. You can message me here in English or Bengali.";
      } else {
        try {
          const result = await env.AI.run(MODEL, {
            messages: [
              { role: "system", content: "You are MONALISA, a friendly, helpful AI companion. The default interface and greeting language is English. Automatically detect the language of every user message: reply in English when the user writes in English; reply in natural Bengali script when the user writes in Bengali; reply in Banglish (Bengali written with Latin letters) when the user writes in Banglish; for mixed-language messages, reply in the language used most, naturally preserving common English words. Never force English on a Bengali-speaking user and never require a language setting. Be honest, warm, concise, and never claim to have performed actions you have not performed." },
              { role: "user", content: message }
            ],
            max_tokens: 700
          });
          reply = result?.response || result?.result?.response || "দুঃখিত, এখন উত্তর তৈরি করতে পারছি না।";
        } catch (error) {
          console.error("MONALISA Telegram AI error:", error);
          reply = "দুঃখিত, এই মুহূর্তে উত্তর দিতে সমস্যা হচ্ছে। একটু পরে আবার চেষ্টা করো।";
        }
      }

      try {
        const telegramResponse = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: reply })
        });
        if (!telegramResponse.ok) {
          console.error("Telegram sendMessage failed:", telegramResponse.status, (await telegramResponse.text()).slice(0, 300));
          return json({ ok: false, error: "Telegram could not deliver the reply." }, 502, request);
        }
        return json({ ok: true }, 200, request);
      } catch (error) {
        console.error("Telegram API request failed:", error);
        return json({ ok: false, error: "Telegram API is unreachable." }, 502, request);
      }
    }

    if (request.method === "POST" && url.pathname === "/api/chat") {
      if (!env.AI) {
        return json({ ok: false, error: "AI binding is not configured. Please check the Workers AI binding named AI." }, 503, request);
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return json({ ok: false, error: "Request body must be valid JSON." }, 400, request);
      }

      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!message) return json({ ok: false, error: "Message is required." }, 400, request);
      if (message.length > 4000) return json({ ok: false, error: "Message is too long (max 4000 characters)." }, 413, request);

      try {
        const result = await env.AI.run(MODEL, {
          messages: [
            { role: "system", content: "You are MONALISA, a friendly, helpful AI companion. The default interface and greeting language is English. Automatically detect the language of every user message: reply in English when the user writes in English; reply in natural Bengali script when the user writes in Bengali; reply in Banglish (Bengali written with Latin letters) when the user writes in Banglish; for mixed-language messages, reply in the language used most, naturally preserving common English words. Never force English on a Bengali-speaking user and never require a language setting. Be honest, warm, concise, and never claim to have performed actions you have not performed." },
            { role: "user", content: message }
          ],
          max_tokens: 700
        });
        const reply = result?.response || result?.result?.response || "";
        if (!reply) return json({ ok: false, error: "The AI model returned an empty response." }, 502, request);
        return json({ ok: true, reply }, 200, request);
      } catch (error) {
        console.error("MONALISA AI error:", error);
        return json({ ok: false, error: "AI request failed.", details: String(error?.message || error).slice(0, 500) }, 502, request);
      }
    }

    return json({ ok: false, error: "Not found." }, 404, request);
  }
};
