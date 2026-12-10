const MODEL = "@cf/black-forest-labs/flux-1-schnell";
const WINDOW_MS = 60_000;
const REQUEST_LIMIT = 3;
const requestWindows = new Map();
const allowedOrigins = new Set(["https://max-power-ai.pages.dev", "http://localhost:5173", "http://127.0.0.1:5173"]);
function isAllowedOrigin(origin) {
  return allowedOrigins.has(origin) || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
}
function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), { status, headers: {
    "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin", "Cache-Control": "no-store",
  }});
}
function isRateLimited(ip) {
  const now = Date.now();
  const current = requestWindows.get(ip);
  if (!current || now - current.startedAt >= WINDOW_MS) { requestWindows.set(ip, { startedAt: now, count: 1 }); return false; }
  current.count += 1;
  return current.count > REQUEST_LIMIT;
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (!isAllowedOrigin(origin)) return Response.json({ error: "Origin not allowed." }, { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", "Vary": "Origin",
    }});
    if (request.method !== "POST") return jsonResponse({ error: "Use POST to generate an image." }, 405, origin);
    if (isRateLimited(request.headers.get("CF-Connecting-IP") || "unknown")) return jsonResponse({ error: "Image generation is limited to 3 requests per minute. Please wait and try again." }, 429, origin);
    let body;
    try { body = await request.json(); } catch { return jsonResponse({ error: "Request body must be valid JSON." }, 400, origin); }
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) return jsonResponse({ error: "Describe the image you want to create." }, 400, origin);
    if (prompt.length > 2048) return jsonResponse({ error: "Image prompts must be 2,048 characters or fewer." }, 413, origin);
    try {
      const result = await env.AI.run(MODEL, { prompt, steps: 4 });
      if (!result || typeof result.image !== "string" || !result.image) return jsonResponse({ error: "The image model returned no image." }, 502, origin);
      return jsonResponse({ image: result.image, mime_type: "image/jpeg" }, 200, origin);
    } catch {
      return jsonResponse({ error: "Image generation is temporarily unavailable or the free daily allowance has been reached. Try again later." }, 503, origin);
    }
  },
};
