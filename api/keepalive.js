/**
 * Private Vercel Schedule Function: Supabase Free-Tier Keep-Alive
 * Runs automatically every 3 days (09:00 Asia/Bangkok) via Vercel Schedules (FREE on Hobby).
 * Prevents Supabase project `JuneJai` from auto-pausing after 7 days of inactivity.
 */

import { isSupabaseConfigured, getClinicState } from '../lib/supabase.js';

export async function POST() {
  if (!isSupabaseConfigured()) {
    return Response.json({ ok: false, reason: 'supabase_not_configured' }, { status: 200 });
  }

  try {
    const state = await getClinicState();
    return Response.json({
      ok: true,
      pingedAt: new Date().toISOString(),
      appointmentsCount: Array.isArray(state.appointments) ? state.appointments.length : 0
    });
  } catch (err) {
    console.error('[Schedule keepalive] Error:', err);
    return Response.json({ ok: false, error: err.message }, { status: 500 });
  }
}
