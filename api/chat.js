// Gondal Zenvora AI - secure AI server (runs free on Vercel). 
const hits = new Map();

module.exports = async function handler(req, res) {
  try {
    const origin = req.headers.origin || "";
    if (/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(github\.io|vercel\.app)$/i.test(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") return res.status(204).end();

    const key = (process.env.GEMINI_API_KEY || "").trim();
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent";

    // Health check: open /api/chat?test=1 (shows no secrets)
    if (req.method === "GET" && String(req.url || "").indexOf("test=1") !== -1) {
      const info = { keyFound: key.length > 0, keyLooksRight: /^AIza/.test(key), keyLength: key.length };
      if (key) {
        try {
          const r = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Say OK" }] }] })
          });
          info.googleStatus = r.status;
          if (!r.ok) info.googleMessage = (await r.text()).slice(0, 200);
        } catch (e) { info.googleStatus = "network error: " + String(e.message || e); }
      }
      return res.status(200).json(info);
    }

    if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
    if (!key) return res.status(500).json({ error: "Server key not set" });

    const ip = String(req.headers["x-forwarded-for"] || "x").split(",")[0].trim();
    const now = Date.now();
    const list = (hits.get(ip) || []).filter(t => now - t < 60000);
    if (list.length >= 20) return res.status(429).json({ error: "Too many requests" });
    list.push(now); hits.set(ip, list);

    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
    const prompt = String((body && body.prompt) || "").slice(0, 4000);
    if (!prompt.trim()) return res.status(400).json({ error: "Empty prompt" });

    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }] })
    });
    if (!r.ok) return res.status(502).json({ error: "AI error " + r.status });
    const j = await r.json();
    const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
    const text = parts.map(p => p.text || "").join("").trim();
    if (!text) return res.status(502).json({ error: "Empty answer" });
    return res.status(200).json({ text });
  } catch (e) {
    return res.status(500).json({ error: "Server crashed", detail: String((e && e.message) || e).slice(0, 200) });
  }
};
