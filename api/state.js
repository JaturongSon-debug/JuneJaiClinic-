/**
 * GET /api/state
 * Returns live clinic appointments, blocked slots, and custom holidays from Supabase.
 * Gracefully falls back to { cloudEnabled: false } when Supabase env vars are not set.
 */

import { isSupabaseConfigured, getClinicState } from '../lib/supabase.js';
import { ONLINE_COUNSELING_PRICE_THB, ONLINE_COUNSELING_DURATION_MIN } from '../lib/schedule.js';
import { isLineConfigured } from '../lib/line.js';

export async function GET() {
  if (!isSupabaseConfigured()) {
    return Response.json({
      cloudEnabled: false,
      lineEnabled: isLineConfigured(),
      onlinePriceThb: ONLINE_COUNSELING_PRICE_THB,
      onlineDurationMin: ONLINE_COUNSELING_DURATION_MIN
    });
  }

  try {
    const state = await getClinicState();
    return Response.json(
      {
        cloudEnabled: true,
        lineEnabled: isLineConfigured(),
        onlinePriceThb: ONLINE_COUNSELING_PRICE_THB,
        onlineDurationMin: ONLINE_COUNSELING_DURATION_MIN,
        appointments: state.appointments,
        blockedSlots: state.blockedSlots,
        customHolidays: state.customHolidays
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0'
        }
      }
    );
  } catch (err) {
    console.error('[GET /api/state] Error:', err);
    return Response.json(
      {
        cloudEnabled: false,
        error: 'ไม่สามารถเชื่อมต่อฐานข้อมูลคลาวด์ได้ชั่วคราว'
      },
      { status: 500 }
    );
  }
}
