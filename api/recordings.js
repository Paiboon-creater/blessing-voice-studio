// Cloud Voice Recordings API Proxy (Supabase)
// Supports GET (list all), POST (save / overwrite by card_id + lang), DELETE (remove)
// Uses SUPABASE_URL & SUPABASE_KEY (or SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY)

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
    if (req.method === "GET") {
      return res.status(200).json({ mode: "local", rows: [] });
    }
    return res.status(200).json({ ok: false, mode: "local", error: "Cloud not configured" });
  }

  const baseHeaders = {
    apikey: cfg.key,
    Authorization: `Bearer ${cfg.key}`,
    "Content-Type": "application/json",
  };

  try {
    if (req.method === "GET") {
      const supaRes = await fetch(
        `${cfg.url}/rest/v1/blessing_voice_recordings?select=id,card_id,lang,speaker_name,mime_type,audio_data,duration_sec,take_count,updated_at&order=updated_at.desc`,
        { method: "GET", headers: baseHeaders }
      );
      if (!supaRes.ok) {
        const errText = await supaRes.text().catch(() => "");
        return res.status(200).json({ mode: "local", rows: [], warning: errText.slice(0, 180) });
      }
      const rows = await supaRes.json();
      return res.status(200).json({ mode: "cloud", rows: Array.isArray(rows) ? rows : [] });
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
      const cardId = String(body.card_id || "").trim().slice(0, 80);
      const lang = body.lang === "mm" ? "mm" : body.lang === "th" ? "th" : "";
      const speakerName = String(body.speaker_name || (lang === "mm" ? "ผู้บันทึกพม่า" : "ผู้บันทึกไทย"))
        .trim()
        .slice(0, 50);
      const mimeType = String(body.mime_type || "audio/webm").trim().slice(0, 60);
      const audioData = String(body.audio_data || "").trim();
      const durationSec = Math.max(0, Math.min(300, Number(body.duration_sec) || 0));

      if (!cardId || !lang || !audioData.startsWith("data:audio/")) {
        return res.status(400).json({ ok: false, error: "ข้อมูลเสียงไม่ครบถ้วน" });
      }
      if (audioData.length > 3_800_000) {
        return res.status(413).json({ ok: false, error: "ไฟล์เสียงใหญ่เกินไป (กรุณาอัดไม่เกิน 45 วินาที)" });
      }

      // Check existing take_count so we can increment cleanly on overwrite
      let prevTake = 0;
      try {
        const prevRes = await fetch(
          `${cfg.url}/rest/v1/blessing_voice_recordings?card_id=eq.${encodeURIComponent(cardId)}&lang=eq.${lang}&select=take_count`,
          { method: "GET", headers: baseHeaders }
        );
        if (prevRes.ok) {
          const prevRows = await prevRes.json();
          if (Array.isArray(prevRows) && prevRows[0]) {
            prevTake = Number(prevRows[0].take_count) || 0;
          }
        }
      } catch {}

      const payload = {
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
        `${cfg.url}/rest/v1/blessing_voice_recordings?on_conflict=card_id,lang`,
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
        return res.status(502).json({ ok: false, error: `บันทึกขึ้น Cloud ไม่สำเร็จ: ${errText.slice(0, 160)}` });
      }

      const saved = await upsertRes.json();
      return res.status(200).json({ ok: true, mode: "cloud", row: Array.isArray(saved) ? saved[0] : payload });
    }

    if (req.method === "DELETE") {
      const cardId = String(req.query.card_id || "").trim();
      const lang = req.query.lang === "mm" ? "mm" : req.query.lang === "th" ? "th" : "";
      if (!cardId || !lang) {
        return res.status(400).json({ ok: false, error: "Missing card_id or lang" });
      }
      const delRes = await fetch(
        `${cfg.url}/rest/v1/blessing_voice_recordings?card_id=eq.${encodeURIComponent(cardId)}&lang=eq.${lang}`,
        { method: "DELETE", headers: baseHeaders }
      );
      if (!delRes.ok) {
        return res.status(502).json({ ok: false, error: "ลบข้อมูลบน Cloud ไม่สำเร็จ" });
      }
      return res.status(200).json({ ok: true, mode: "cloud" });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method Not Allowed" });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "Server error" });
  }
};
