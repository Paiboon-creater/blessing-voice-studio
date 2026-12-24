// Cached Burmese (Myanmar) & Thai Text-to-Speech API Proxy for Vercel
const MYANMAR_REGEX = /[\u1000-\u109F]/;
const THAI_REGEX = /[\u0E00-\u0E7F]/;

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method Not Allowed" });
  }

  const rawLang = typeof req.query.lang === "string" ? req.query.lang.trim().toLowerCase() : "my";
  const lang = rawLang === "th" ? "th" : "my";
  const rawText = typeof req.query.text === "string" ? req.query.text.trim() : "";

  if (lang === "th") {
    if (!rawText || rawText.length > 240 || !THAI_REGEX.test(rawText)) {
      return res.status(400).json({ error: "Invalid Thai text" });
    }
  } else {
    if (!rawText || rawText.length > 200 || !MYANMAR_REGEX.test(rawText)) {
      return res.status(400).json({ error: "Invalid Burmese text" });
    }
  }

  const endpoints = [
    `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${lang}&q=${encodeURIComponent(rawText)}`,
    `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(rawText)}`,
  ];

  for (const url of endpoints) {
    try {
      const upstream = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          Referer: "https://translate.google.com/",
        },
      });
      if (!upstream.ok) continue;
      const arrayBuf = await upstream.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      if (buf.length < 100) continue;

      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Content-Length", String(buf.length));
      res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=2592000, immutable");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(200).send(buf);
    } catch {
      // try fallback
    }
  }

  return res.status(502).json({ error: "TTS service temporarily unavailable" });
};
