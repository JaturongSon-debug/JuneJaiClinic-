-- ============================================================================
-- JuneJai Clinic (จุนใจ คลินิก) - Phase 2 Supabase (PostgreSQL) Schema
-- Run this SQL once in Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Appointments Table (รองรับทั้งจองเข้าคลินิก 45 นาที, ออนไลน์ 30/60 นาที และพิมพ์แชททางไลน์ 450 บาท / 1 ชม.)
CREATE TABLE IF NOT EXISTS public.appointments (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  date TEXT NOT NULL,                      -- Format: YYYY-MM-DD
  time TEXT NOT NULL,                      -- Format: HH:MM
  end_time TEXT NOT NULL,                  -- Format: HH:MM
  service_type TEXT NOT NULL DEFAULT 'in_clinic'
    CHECK (service_type IN ('in_clinic', 'online_30', 'online_60', 'online_chat', 'online_line')),
  duration_minutes INTEGER NOT NULL DEFAULT 45,
  price_thb INTEGER NOT NULL DEFAULT 0,    -- 0 (ตามตกลงที่คลินิก) / 450 (พิมพ์แชทไลน์ 1 ชม.) / 500 (ออนไลน์ 30 น.) / 900 (ออนไลน์ 60 น.)
  payment_status TEXT NOT NULL DEFAULT 'not_required'
    CHECK (payment_status IN ('not_required', 'unpaid', 'pending_verify', 'paid')),
  client_type TEXT NOT NULL DEFAULT 'new'
    CHECK (client_type IN ('new', 'returning')),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  line_id TEXT NOT NULL,
  line_user_id TEXT,                       -- LINE OA userId (มีค่าเมื่อจองผ่าน LINE OA)
  notes TEXT NOT NULL DEFAULT '',
  ai_summary TEXT NOT NULL DEFAULT '',     -- Phase 3: บทสรุปประเด็นสำคัญจาก AI สำหรับคุณหมอ/เจ้าหน้าที่
  rescheduled_from TEXT,                   -- Phase 3: วัน-เวลาเดิมก่อนลูกค้าขอเลื่อนนัด
  reschedule_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed')),
  source TEXT NOT NULL DEFAULT 'web'
    CHECK (source IN ('web', 'web_ai', 'line_ai', 'phone', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ป้องกันการจองซ้ำในวันและเวลาเดียวกัน (เฉพาะรายการที่ยังไม่ถูกยกเลิก)
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_unique_active_slot
  ON public.appointments (date, time)
  WHERE status <> 'cancelled';

CREATE INDEX IF NOT EXISTS idx_appointments_date ON public.appointments (date);
CREATE INDEX IF NOT EXISTS idx_appointments_line_user ON public.appointments (line_user_id);

-- 2. Blocked Slots Table (รอบเวลาที่เจ้าหน้าที่ล็อกไว้)
CREATE TABLE IF NOT EXISTS public.blocked_slots (
  id BIGSERIAL PRIMARY KEY,
  date TEXT NOT NULL,                      -- YYYY-MM-DD
  time TEXT NOT NULL,                      -- HH:MM
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (date, time)
);

-- 3. Custom Holidays Table (วันหยุดพิเศษเพิ่มเติมจากวันหยุดนักขัตฤกษ์อัตโนมัติ)
CREATE TABLE IF NOT EXISTS public.custom_holidays (
  id BIGSERIAL PRIMARY KEY,
  date TEXT UNIQUE NOT NULL,               -- YYYY-MM-DD
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Clinic Settings Table (เก็บการตั้งค่า เช่น Admin PIN)
CREATE TABLE IF NOT EXISTS public.clinic_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.clinic_settings (key, value)
VALUES ('admin_pin', '1234')
ON CONFLICT (key) DO NOTHING;

-- 5. LINE OA Sessions Table (เก็บสถานะแชท AI จองคิว และจับเวลาพิมพ์แชททางไลน์ 1 ชม. / 450 บาท)
CREATE TABLE IF NOT EXISTS public.line_sessions (
  line_user_id TEXT PRIMARY KEY,
  display_name TEXT,
  mode TEXT NOT NULL DEFAULT 'booking_assistant'
    CHECK (mode IN ('booking_assistant', 'online_counseling')),
  appointment_id TEXT REFERENCES public.appointments(id) ON DELETE SET NULL,
  session_status TEXT NOT NULL DEFAULT 'idle'
    CHECK (session_status IN ('idle', 'awaiting_payment', 'active', 'expired')),
  started_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,                  -- started_at + 60 minutes
  conversation_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_line_sessions_appointment_id ON public.line_sessions (appointment_id);

-- เปิด Row Level Security (เข้าถึงผ่าน Vercel API ด้วย Service Role Key เท่านั้น)
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.line_sessions ENABLE ROW LEVEL SECURITY;

-- มอบสิทธิ์ให้ service_role (สำหรับเข้าถึงผ่าน Supabase Data API จาก Vercel Serverless Functions)
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL PRIVILEGES ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL PRIVILEGES ON SEQUENCES TO service_role;
