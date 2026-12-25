// Cloud Voice Recordings API Proxy (Supabase) — V2 Multi-Project + Multi-Student + Anti-Spam Guardrails
const { checkRateLimit, isSafeId, getTableCount } = require("./_guard.js");

const MAX_AUDIO_DATA_CHARS = 820_000; // ~600KB binary (~60+ sec compressed voice)
const MAX_RECORDINGS_PER_PROJECT = 1200;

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
    return res.status(200).json({ ok: false, mode: "local", error: "Cloud not configured" });
  }

  const baseHeaders = {
    apikey: cfg.key,
    Authorization: `Bearer ${cfg.key}`,
    "Content-Type": "application/json",
  };

  try {
    if (req.method === "GET") {
      const projectId = String(req.query.project_id || "").trim();
      const projFilter = projectId ? `&project_id=eq.${encodeURIComponent(projectId)}` : "";
      let supaRes = await fetch(
        `${cfg.url}/rest/v1/blessing_voice_recordings?select=id,project_id,student_id,card_id,lang,speaker_name,mime_type,audio_data,duration_sec,take_count,updated_at${projFilter}&order=updated_at.desc`,
        { method: "GET", headers: baseHeaders }
      );

      // Graceful fallback if v2 columns aren't migrated yet
      if (!supaRes.ok) {
        supaRes = await fetch(
          `${cfg.url}/rest/v1/blessing_voice_recordings?select=id,card_id,lang,speaker_name,mime_type,audio_data,duration_sec,take_count,updated_at&order=updated_at.desc`,
          { method: "GET", headers: baseHeaders }
        );
        if (!supaRes.ok) return res.status(200).json({ mode: "local", rows: [] });
        const legacyRows = (await supaRes.json()) || [];
        return res.status(200).json({
          mode: "cloud",
          needsUpgrade: true,
          rows: legacyRows.map((r) => ({ ...r, project_id: "proj-default", student_id: "default" })),
        });
      }

      const rows = await supaRes.json();
      return res.status(200).json({ mode: "cloud", rows: Array.isArray(rows) ? rows : [] });
    }

    if (req.method === "POST") {
      if (!checkRateLimit(req, "rec_post", 25, 60_000)) {
        return res.status(429).json({ ok: false, error: "ส่งคำขอถี่เกินไป กรุณารอสักครู่แล้วลองใหม่ครับ" });
      }

      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
      const projectId = String(body.project_id || "proj-default").trim().slice(0, 60);
      const studentId = String(body.student_id || "default").trim().slice(0, 60);
      const cardId = String(body.card_id || "").trim().slice(0, 80);
      const lang = body.lang === "mm" ? "mm" : body.lang === "th" ? "th" : "";
      const speakerName = String(body.speaker_name || (lang === "mm" ? "ผู้บันทึกพม่า" : "ผู้บันทึกไทย"))
        .trim()
        .slice(0, 60);
      const mimeType = String(body.mime_type || "audio/webm").trim().slice(0, 60);
      const audioData = String(body.audio_data || "").trim();
      const durationSec = Math.max(0, Math.min(60, Number(body.duration_sec) || 0));

      if (!isSafeId(projectId) || !isSafeId(studentId) || !isSafeId(cardId) || !lang || !audioData.startsWith("data:audio/")) {
        return res.status(400).json({ ok: false, error: "ข้อมูลเสียงไม่ถูกต้องหรือไม่ครบถ้วน" });
      }
      if (audioData.length > MAX_AUDIO_DATA_CHARS) {
        return res.status(413).json({ ok: false, error: "ไฟล์เสียงใหญ่เกิน 800 KB (กรุณาอัดไม่เกิน 45 วินาที)" });
      }

      // Check existing take_count (if overwrite, allow without hitting new-row cap)
      let prevTake = 0;
      try {
        const prevRes = await fetch(
          `${cfg.url}/rest/v1/blessing_voice_recordings?project_id=eq.${encodeURIComponent(projectId)}&student_id=eq.${encodeURIComponent(studentId)}&card_id=eq.${encodeURIComponent(cardId)}&lang=eq.${lang}&select=take_count`,
          { method: "GET", headers: baseHeaders }
        );
        if (prevRes.ok) {
          const prevRows = await prevRes.json();
          if (Array.isArray(prevRows) && prevRows[0]) prevTake = Number(prevRows[0].take_count) || 0;
        }
      } catch {}

      if (prevTake === 0) {
        const currentCount = await getTableCount(
          cfg.url,
          baseHeaders,
          `blessing_voice_recordings?project_id=eq.${encodeURIComponent(projectId)}&select=id`
        );
        if (currentCount >= MAX_RECORDINGS_PER_PROJECT) {
          return res.status(429).json({ ok: false, error: `โปรเจกต์นี้เต็มโควต้าแล้ว (${MAX_RECORDINGS_PER_PROJECT} ไฟล์) กรุณาขึ้นโปรเจกต์ใหม่ครับ` });
        }
      }

      const payload = {
        project_id: projectId,
        student_id: studentId,
        card_id: cardId,
        lang,
        speaker_name: speakerName,
        mime_type: mimeType,
        audio_data: audioData,
        duration_sec: durationSec,
        take_count: prevTake + 1,
        updated_at: new Date().toISOString(),
      };

      const upsertRes = await fetch(
        `${cfg.url}/rest/v1/blessing_voice_recordings?on_conflict=project_id,student_id,card_id,lang`,
        {
          method: "POST",
          headers: {
            ...baseHeaders,
            Prefer: "resolution=merge-duplicates,return=representation",
          },
          body: JSON.stringify(payload),
        }
      );

      if (!upsertRes.ok) {
        const errText = await upsertRes.text().catch(() => "");
        return res.status(502).json({ ok: false, error: `บันทึกไม่สำเร็จ (หากเพิ่งอัปเดต กรุณารัน SQL V2 ใน Supabase): ${errText.slice(0, 140)}` });
      }

      const saved = await upsertRes.json();
      return res.status(200).json({ ok: true, mode: "cloud", row: Array.isArray(saved) ? saved[0] : payload });
    }

    if (req.method === "DELETE") {
      const projectId = String(req.query.project_id || "proj-default").trim();
      const studentId = String(req.query.student_id || "default").trim();
      const cardId = String(req.query.card_id || "").trim();
      const lang = req.query.lang === "mm" ? "mm" : req.query.lang === "th" ? "th" : "";
      if (!cardId || !lang) return res.status(400).json({ ok: false, error: "Missing card_id or lang" });
      await fetch(
        `${cfg.url}/rest/v1/blessing_voice_recordings?project_id=eq.${encodeURIComponent(projectId)}&student_id=eq.${encodeURIComponent(studentId)}&card_id=eq.${encodeURIComponent(cardId)}&lang=eq.${lang}`,
        { method: "DELETE", headers: baseHeaders }
      );
      return res.status(200).json({ ok: true, mode: "cloud" });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method Not Allowed" });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Server error" });
  }
};
