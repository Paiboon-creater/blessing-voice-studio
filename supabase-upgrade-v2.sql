-- ============================================================
-- อัปเกรดฐานข้อมูล V2: รองรับ "หลายโปรเจกต์" + "เพิ่มชื่อนักเรียนได้ไม่จำกัด"
-- ก๊อปปี้ไปวางใน Supabase Dashboard -> SQL Editor แล้วกด Run 1 ครั้งครับ
-- ============================================================

-- 1. ตารางโปรเจกต์ (เก็บประวัติโปรเจกต์เดิม + ขึ้นโปรเจกต์ใหม่ได้ตลอด)
CREATE TABLE IF NOT EXISTS public.blessing_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'saved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  saved_at TIMESTAMPTZ
);

INSERT INTO public.blessing_projects (id, name, status)
VALUES ('proj-default', 'โปรเจกต์ที่ 1: การ์ดคำอวยพร 2027', 'active')
ON CONFLICT (id) DO NOTHING;

-- 2. ตารางรายชื่อนักเรียนในแต่ละโปรเจกต์
CREATE TABLE IF NOT EXISTS public.blessing_students (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL DEFAULT 'proj-default',
  name TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '🎓',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_blessing_students_proj
  ON public.blessing_students (project_id, created_at);

-- 3. อัปเกรดตารางเสียงบันทึกให้แยกตาม โปรเจกต์ + นักเรียน + การ์ด + ภาษา
ALTER TABLE public.blessing_voice_recordings
  ADD COLUMN IF NOT EXISTS project_id TEXT NOT NULL DEFAULT 'proj-default',
  ADD COLUMN IF NOT EXISTS student_id TEXT NOT NULL DEFAULT 'default';

ALTER TABLE public.blessing_voice_recordings
  DROP CONSTRAINT IF EXISTS uq_blessing_card_lang;

ALTER TABLE public.blessing_voice_recordings
  DROP CONSTRAINT IF EXISTS uq_blessing_proj_stu_card_lang;

ALTER TABLE public.blessing_voice_recordings
  ADD CONSTRAINT uq_blessing_proj_stu_card_lang UNIQUE (project_id, student_id, card_id, lang);

CREATE INDEX IF NOT EXISTS idx_blessing_rec_proj_stu
  ON public.blessing_voice_recordings (project_id, student_id);

-- 4. เปิด RLS และอนุญาตให้ API ใช้งานได้
ALTER TABLE public.blessing_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blessing_students ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_all_blessing_projects" ON public.blessing_projects;
CREATE POLICY "allow_all_blessing_projects"
  ON public.blessing_projects FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "allow_all_blessing_students" ON public.blessing_students;
CREATE POLICY "allow_all_blessing_students"
  ON public.blessing_students FOR ALL USING (true) WITH CHECK (true);
