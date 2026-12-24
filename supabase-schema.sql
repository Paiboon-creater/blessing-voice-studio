-- ============================================================
-- Blessing Voice Studio (สตูดิโออัดเสียงการ์ดคำอวยพร ไทย-พม่า)
-- รัน SQL นี้ 1 ครั้งใน Supabase Dashboard -> SQL Editor
-- ============================================================

-- 1. ตารางเก็บเสียงบันทึก (แยก 1 แถวต่อ การ์ด x ภาษา -> เซฟทับได้อัตโนมัติ)
CREATE TABLE IF NOT EXISTS public.blessing_voice_recordings (
  id BIGSERIAL PRIMARY KEY,
  card_id TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('th', 'mm')),
  speaker_name TEXT NOT NULL DEFAULT 'ผู้บันทึก',
  mime_type TEXT NOT NULL DEFAULT 'audio/webm',
  audio_data TEXT NOT NULL,
  duration_sec NUMERIC(6,2) DEFAULT 0,
  take_count INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_blessing_card_lang UNIQUE (card_id, lang)
);

CREATE INDEX IF NOT EXISTS idx_blessing_rec_updated
  ON public.blessing_voice_recordings (updated_at DESC);

-- 2. ตารางเก็บการ์ดคำอวยพรที่ผู้ใช้เพิ่มเอง (แชร์ข้ามเครื่อง)
CREATE TABLE IF NOT EXISTS public.blessing_custom_cards (
  id TEXT PRIMARY KEY,
  icon TEXT NOT NULL DEFAULT '🎁',
  th TEXT NOT NULL,
  mm TEXT NOT NULL,
  pron_th TEXT DEFAULT '',
  pron_mm TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. เปิด RLS พร้อม Policy ให้ API Proxy ใช้งานได้สะดวก
ALTER TABLE public.blessing_voice_recordings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blessing_custom_cards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_all_blessing_recordings" ON public.blessing_voice_recordings;
CREATE POLICY "allow_all_blessing_recordings"
  ON public.blessing_voice_recordings
  FOR ALL
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "allow_all_blessing_custom_cards" ON public.blessing_custom_cards;
CREATE POLICY "allow_all_blessing_custom_cards"
  ON public.blessing_custom_cards
  FOR ALL
  USING (true)
  WITH CHECK (true);
