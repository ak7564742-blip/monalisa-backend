const MODEL = "@cf/meta/llama-3.1-8b-instruct";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/api/health") {
      return json({ ok: true, service: "monalisa-backend", aiConfigured: Boolean(env.AI) });
    }

    if (request.method === "POST" && url.pathname === "/api/chat") {
      if (!env.AI) {
        return json({
          ok: false,
          error: "AI binding is not configured yet. Add the Workers AI binding named AI before using chat."
        }, 503);
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return json({ ok: false, error: "Request body must be valid JSON." }, 400);
      }

      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!message) return json({ ok: false, error: "Message is required." }, 400);
      if (message.length > 4000) return json({ ok: false, error: "Message is too long (max 4000 characters)." }, 413);

      try {
        const result = await env.AI.run(MODEL, {
          messages: [
            {
              role: "system",
              content: "You are MONALISA, a friendly, helpful AI companion. Be honest, warm, concise, and never claim to have performed actions you have not performed."
            },
            { role: "user", content: message }
          ],
          max_tokens: 700
        });

        const reply = result?.response || result?.result?.response || "";
        if (!reply) return json({ ok: false, error: "The AI model returned an empty response." }, 502);
        return json({ ok: true, reply });
      } catch (error) {
        return json({ ok: false, error: "AI request failed. Check the Workers AI binding and model availability." }, 502);
      }
    }

    return json({ ok: false, error: "Not found." }, 404);
  }
};