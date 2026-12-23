const MODEL = "@cf/meta/llama-3.1-8b-instruct-fast";
const ALLOWED_ORIGINS = new Set([
  "https://monalisa-c78.pages.dev",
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
            { role: "system", content: "You are MONALISA, a friendly, helpful AI companion. Reply in the language the user uses. Be honest, warm, concise, and never claim to have performed actions you have not performed." },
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
