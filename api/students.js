// Cloud Students API Proxy (Supabase) + Anti-Spam Guardrails
const { checkRateLimit, isSafeId, getTableCount } = require("./_guard.js");
const MAX_STUDENTS_PER_PROJECT = 60;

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
      const projectId = String(req.query.project_id || "").trim();
      const filter = projectId ? `&project_id=eq.${encodeURIComponent(projectId)}` : "";
      const r = await fetch(
        `${cfg.url}/rest/v1/blessing_students?select=id,project_id,name,avatar,created_at${filter}&order=created_at.asc`,
        { method: "GET", headers }
      );
      if (!r.ok) {
        return res.status(200).json({ mode: "cloud", needsUpgrade: true, rows: [] });
      }
      const rows = await r.json();
      return res.status(200).json({ mode: "cloud", rows: Array.isArray(rows) ? rows : [] });
    }

    if (req.method === "POST") {
      if (!checkRateLimit(req, "stu_post", 10, 60_000)) {
        return res.status(429).json({ ok: false, error: "เพิ่มชื่อถี่เกินไป กรุณารอสักครู่ครับ" });
      }

      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
      const id = String(body.id || `stu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).trim().slice(0, 60);
      const project_id = String(body.project_id || "proj-default").trim().slice(0, 60);
      const name = String(body.name || "").trim().slice(0, 60);
      const avatar = String(body.avatar || "🎓").trim().slice(0, 8);

      if (!name || !isSafeId(id) || !isSafeId(project_id)) {
        return res.status(400).json({ ok: false, error: "กรุณากรอกชื่อนักเรียนให้ถูกต้อง" });
      }

      // Check student quota per project
      const currentCount = await getTableCount(
        cfg.url,
        headers,
        `blessing_students?project_id=eq.${encodeURIComponent(project_id)}&select=id`
      );
      if (currentCount >= MAX_STUDENTS_PER_PROJECT) {
        return res.status(429).json({ ok: false, error: `โปรเจกต์นี้ครบจำนวนนักเรียนสูงสุด (${MAX_STUDENTS_PER_PROJECT} คน) แล้วครับ` });
      }

      // Prevent duplicate exact name in same project
      try {
        const dupRes = await fetch(
          `${cfg.url}/rest/v1/blessing_students?project_id=eq.${encodeURIComponent(project_id)}&name=eq.${encodeURIComponent(name)}&select=id`,
          { method: "GET", headers }
        );
        if (dupRes.ok) {
          const dups = await dupRes.json();
          if (Array.isArray(dups) && dups.length > 0) {
            return res.status(409).json({ ok: false, error: `มีชื่อ "${name}" อยู่ในโปรเจกต์นี้แล้ว กรุณากดเลือกชื่อเดิมได้เลยครับ` });
          }
        }
      } catch {}

      const payload = { id, project_id, name, avatar, created_at: new Date().toISOString() };
      const r = await fetch(`${cfg.url}/rest/v1/blessing_students`, {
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
      if (!id) return res.status(400).json({ ok: false, error: "Missing student id" });
      await fetch(`${cfg.url}/rest/v1/blessing_voice_recordings?student_id=eq.${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers,
      }).catch(() => {});
      await fetch(`${cfg.url}/rest/v1/blessing_students?id=eq.${encodeURIComponent(id)}`, {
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
