// Cloud Projects API Proxy (Supabase) + Anti-Spam Guardrails
const { checkRateLimit, isSafeId, getTableCount } = require("./_guard.js");
const MAX_PROJECTS = 30;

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
    return res.status(200).json({ mode: "local", rows: [] });
  }

  const headers = {
    apikey: cfg.key,
    Authorization: `Bearer ${cfg.key}`,
    "Content-Type": "application/json",
  };

  try {
    if (req.method === "GET") {
      const r = await fetch(
        `${cfg.url}/rest/v1/blessing_projects?select=id,name,status,created_at,saved_at&order=created_at.desc`,
        { method: "GET", headers }
      );
      if (!r.ok) {
        return res.status(200).json({ mode: "cloud", needsUpgrade: true, rows: [] });
      }
      const rows = await r.json();
      return res.status(200).json({ mode: "cloud", rows: Array.isArray(rows) ? rows : [] });
    }

    if (req.method === "POST") {
      if (!checkRateLimit(req, "proj_post", 5, 60_000)) {
        return res.status(429).json({ ok: false, error: "สร้างโปรเจกต์ถี่เกินไป กรุณารอสักครู่ครับ" });
      }
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
      const action = body.action || "create";

      if (action === "save_and_new" || action === "create") {
        const projCount = await getTableCount(cfg.url, headers, `blessing_projects?select=id`);
        if (projCount >= MAX_PROJECTS) {
          return res.status(429).json({ ok: false, error: `สร้างโปรเจกต์ครบโควต้าสูงสุด (${MAX_PROJECTS} โปรเจกต์) แล้วครับ` });
        }
      }

      // Archive current project and create a brand new project
      if (action === "save_and_new") {
        const archiveId = String(body.archive_project_id || "").trim();
        const newName = String(body.new_name || "").trim().slice(0, 120) || `โปรเจกต์ใหม่ (${new Date().toLocaleDateString("th-TH")})`;
        const newId = String(body.new_id || `proj-${Date.now()}`).trim().slice(0, 60);

        if (archiveId) {
          await fetch(`${cfg.url}/rest/v1/blessing_projects?id=eq.${encodeURIComponent(archiveId)}`, {
            method: "PATCH",
            headers,
            body: JSON.stringify({ status: "saved", saved_at: new Date().toISOString() }),
          }).catch(() => {});
        }

        const payload = { id: newId, name: newName, status: "active", created_at: new Date().toISOString() };
        const r = await fetch(`${cfg.url}/rest/v1/blessing_projects`, {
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

      // Rename project
      if (action === "rename") {
        const id = String(body.id || "").trim();
        const name = String(body.name || "").trim().slice(0, 120);
        if (!id || !name) return res.status(400).json({ ok: false, error: "ข้อมูลไม่ครบ" });
        const r = await fetch(`${cfg.url}/rest/v1/blessing_projects?id=eq.${encodeURIComponent(id)}`, {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify({ name }),
        });
        if (!r.ok) return res.status(502).json({ ok: false, error: "แก้ชื่อโปรเจกต์ไม่สำเร็จ" });
        const rows = await r.json();
        return res.status(200).json({ ok: true, mode: "cloud", row: rows[0] });
      }

      // Create new project directly
      const id = String(body.id || `proj-${Date.now()}`).trim().slice(0, 60);
      const name = String(body.name || "โปรเจกต์ใหม่").trim().slice(0, 120);
      const payload = { id, name, status: "active", created_at: new Date().toISOString() };
      const r = await fetch(`${cfg.url}/rest/v1/blessing_projects`, {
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

    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method Not Allowed" });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Server error" });
  }
};
