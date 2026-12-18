/**
 * ActionTrade — Twelve Data proxy (Cloudflare Worker)
 *
 * Purpose:
 *   - Keeps your Twelve Data API key on the server (never in the browser).
 *   - Adds CORS headers so your GitHub Pages site can call it directly.
 *   - Optionally caches responses in KV to protect your daily credit budget
 *     (weekly data changes rarely; daily data is fine cached for a few minutes).
 *
 * Routes:
 *   GET /daily?ticker=IONQ    -> Twelve Data time_series, interval=1day  (last 250 bars)
 *   GET /weekly?ticker=IONQ   -> Twelve Data time_series, interval=1week (last 60 bars)
 *
 * Bindings expected:
 *   env.TD_KEY  (secret, required)  -> your Twelve Data API key
 *   env.CACHE   (KV, optional)      -> caching namespace; omit to disable caching
 */

export default {
  async fetch(request, env, ctx) {
    // Only these origins may call the Worker from a browser.
    // Add "http://localhost:8000" (or your local test origin) here if you want to test the app locally.
    const ALLOWED_ORIGINS = [
      "https://hs-moonlight.github.io",
    ];
    const reqOrigin = request.headers.get("Origin") || "";
    const allowOrigin = ALLOWED_ORIGINS.includes(reqOrigin) ? reqOrigin : ALLOWED_ORIGINS[0];
    const cors = {
      "Access-Control-Allow-Origin": allowOrigin,
      "Vary": "Origin",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }
    if (request.method !== "GET") {
      return json({ error: "Only GET is supported." }, 405, cors);
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "");
    const ticker = (url.searchParams.get("ticker") || "").toUpperCase().trim();

    let interval, outputsize;
    if (path.endsWith("/daily")) { interval = "1day"; outputsize = "250"; }
    else if (path.endsWith("/weekly")) { interval = "1week"; outputsize = "60"; }
    else return json({ error: "Use /daily?ticker=SYM or /weekly?ticker=SYM" }, 404, cors);

    if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(ticker)) {
      return json({ error: "Invalid or missing ticker." }, 400, cors);
    }
    if (!env.TD_KEY) {
      return json({ error: "Server is missing the TD_KEY secret." }, 500, cors);
    }

    const cacheKey = interval + ":" + ticker;
    const ttl = interval === "1week" ? 43200 : 300; // 12h weekly, 5m daily

    // 1) Serve from cache if available.
    if (env.CACHE) {
      const hit = await env.CACHE.get(cacheKey);
      if (hit) {
        return new Response(hit, {
          headers: { ...cors, "Content-Type": "application/json", "X-Cache": "HIT" },
        });
      }
    }

    // 2) Fetch from Twelve Data with the server-side key.
    const params = new URLSearchParams({
      symbol: ticker,
      interval: interval,
      outputsize: outputsize,
      order: "ASC",
      apikey: env.TD_KEY,
    });
    const tdUrl = "https://api.twelvedata.com/time_series?" + params.toString();

    let body;
    try {
      const res = await fetch(tdUrl, { cf: { cacheTtl: 0 } });
      body = await res.text();
    } catch (e) {
      return json({ error: "Upstream fetch failed: " + e.message }, 502, cors);
    }

    // 3) Only cache genuine data payloads — never cache an error / rate-limit notice.
    const looksValid = body.indexOf('"status":"ok"') !== -1 && body.indexOf('"values"') !== -1;
    if (env.CACHE && looksValid) {
      ctx.waitUntil(env.CACHE.put(cacheKey, body, { expirationTtl: ttl }));
    }

    return new Response(body, {
      headers: { ...cors, "Content-Type": "application/json", "X-Cache": "MISS" },
    });
  },
};

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}
