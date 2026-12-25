// Cloud Custom Blessing Cards API Proxy (Supabase) + Anti-Spam Guardrails
const { checkRateLimit, isSafeId, getTableCount } = require("./_guard.js");
const MAX_CUSTOM_CARDS = 50;

function getSupabaseConfig() {
  const url = String(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "")
    .trim()
    .replace(/\/+$/, "");
  const key = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      ""
  ).trim();
  return { url, key, enabled: Boolean(url && key && url.startsWith("https://")) };
}

module.exports = async function handler(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");

  const cfg = getSupabaseConfig();
  if (!cfg.enabled) {
    if (req.method === "GET") return res.status(200).json({ mode: "local", rows: [] });
    return res.status(200).json({ ok: false, mode: "local" });
  }

  const headers = {
    apikey: cfg.key,
    Authorization: `Bearer ${cfg.key}`,
    "Content-Type": "application/json",
  };

  try {
    if (req.method === "GET") {
      const r = await fetch(
        `${cfg.url}/rest/v1/blessing_custom_cards?select=id,icon,th,mm,pron_th,pron_mm,note,created_at&order=created_at.asc`,
        { method: "GET", headers }
      );
      if (!r.ok) return res.status(200).json({ mode: "local", rows: [] });
      const rows = await r.json();
      return res.status(200).json({ mode: "cloud", rows: Array.isArray(rows) ? rows : [] });
    }

    if (req.method === "POST") {
      if (!checkRateLimit(req, "card_post", 10, 60_000)) {
        return res.status(429).json({ ok: false, error: "เพิ่มการ์ดถี่เกินไป กรุณารอสักครู่ครับ" });
      }
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
      const id = String(body.id || `custom-${Date.now()}`).trim().slice(0, 80);
      const icon = String(body.icon || "🎁").trim().slice(0, 8);
      const th = String(body.th || "").trim().slice(0, 240);
      const mm = String(body.mm || "").trim().slice(0, 240);
      const pron_th = String(body.pron_th || "").trim().slice(0, 240);
      const pron_mm = String(body.pron_mm || "").trim().slice(0, 240);
      const note = String(body.note || "").trim().slice(0, 300);

      if (!th || !mm || !isSafeId(id)) {
        return res.status(400).json({ ok: false, error: "กรุณากรอกข้อความทั้งภาษาไทยและภาษาพม่า" });
      }

      const currentCards = await getTableCount(cfg.url, headers, `blessing_custom_cards?select=id`);
      if (currentCards >= MAX_CUSTOM_CARDS) {
        return res.status(429).json({ ok: false, error: `เพิ่มการ์ดใหม่ครบโควต้าสูงสุด (${MAX_CUSTOM_CARDS} ใบ) แล้วครับ` });
      }

      const payload = { id, icon, th, mm, pron_th, pron_mm, note, created_at: new Date().toISOString() };
      const r = await fetch(`${cfg.url}/rest/v1/blessing_custom_cards`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const err = await r.text().catch(() => "");
        return res.status(502).json({ ok: false, error: err.slice(0, 160) });
      }
      const saved = await r.json();
      return res.status(200).json({ ok: true, mode: "cloud", row: Array.isArray(saved) ? saved[0] : payload });
    }

    if (req.method === "DELETE") {
      const id = String(req.query.id || "").trim();
      if (!id) return res.status(400).json({ ok: false, error: "Missing id" });
      await fetch(`${cfg.url}/rest/v1/blessing_custom_cards?id=eq.${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers,
      });
      return res.status(200).json({ ok: true, mode: "cloud" });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method Not Allowed" });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Server error" });
  }
};
