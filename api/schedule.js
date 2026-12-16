/**
 * /api/schedule
 * Admin-authenticated management for custom holidays, blocked slots, and Admin PIN in Supabase
 */

import {
  isSupabaseConfigured,
  getAdminPin,
  updateAdminPin,
  addCustomHoliday,
  removeCustomHoliday,
  addBlockedSlot,
  removeBlockedSlot
} from '../lib/supabase.js';

export async function POST(request) {
  if (!isSupabaseConfigured()) {
    return Response.json({ error: 'Supabase not configured' }, { status: 503 });
  }

  try {
    const body = await request.json();
    const { action } = body || {};

    const providedPin = request.headers.get('x-admin-pin') || body?.pin || '';
    const actualPin = await getAdminPin();

    if (action === 'verify_pin') {
      return Response.json({ valid: providedPin === actualPin });
    }

    if (providedPin !== actualPin) {
      return Response.json({ error: 'รหัส PIN เจ้าหน้าที่ไม่ถูกต้อง' }, { status: 401 });
    }

    if (action === 'add_holiday') {
      if (!body.date || !body.reason) {
        return Response.json({ error: 'กรุณาระบุวันที่และเหตุผลวันหยุด' }, { status: 400 });
      }
      await addCustomHoliday(body.date, String(body.reason).trim());
      return Response.json({ ok: true });
    }

    if (action === 'remove_holiday') {
      if (!body.date) {
        return Response.json({ error: 'Missing date' }, { status: 400 });
      }
      await removeCustomHoliday(body.date);
      return Response.json({ ok: true });
    }

    if (action === 'block_slot') {
      if (!body.date || !body.time) {
        return Response.json({ error: 'Missing date or time' }, { status: 400 });
      }
      await addBlockedSlot(body.date, body.time);
      return Response.json({ ok: true });
    }

    if (action === 'unblock_slot') {
      if (!body.date || !body.time) {
        return Response.json({ error: 'Missing date or time' }, { status: 400 });
      }
      await removeBlockedSlot(body.date, body.time);
      return Response.json({ ok: true });
    }

    if (action === 'update_pin') {
      const newPin = String(body.newPin || '').trim();
      if (!/^\d{4,6}$/.test(newPin)) {
        return Response.json({ error: 'รหัส PIN ต้องเป็นตัวเลข 4-6 หลัก' }, { status: 400 });
      }
      await updateAdminPin(newPin);
      return Response.json({ ok: true });
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    console.error('[POST /api/schedule] Error:', err);
    return Response.json({ error: 'ไม่สามารถบันทึกการตั้งค่าตารางได้' }, { status: 500 });
  }
}
