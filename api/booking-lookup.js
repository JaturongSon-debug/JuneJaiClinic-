/**
 * /api/booking-lookup (Phase 3)
 * Customer Self-Service Booking Status Lookup & Reschedule Request
 *
 * STRICT BUSINESS RULE:
 * - Customers can ONLY view their booking status (verified by Booking Code + Phone) and request a reschedule.
 * - Customers are STRICTLY FORBIDDEN from confirming their own booking!
 * - Any rescheduled booking is ALWAYS set to `status: 'pending'` (รอเจ้าหน้าที่คลินิกยืนยันการลงนัดเท่านั้น).
 */

import {
  isSupabaseConfigured,
  getClinicState,
  getAppointmentByCode,
  updateAppointment
} from '../lib/supabase.js';
import {
  getOperatingRules,
  resolveEndTime,
  getUpcomingAvailabilitySummary,
  formatThaiDate
} from '../lib/schedule.js';
import { syncBookingsAndRevenueToSheets } from '../lib/sheets.js';

function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '');
}

export async function GET(request) {
  if (!isSupabaseConfigured()) {
    return Response.json({ error: 'ยังไม่ได้เชื่อมต่อฐานข้อมูลคลาวด์ Supabase' }, { status: 503 });
  }

  try {
    const url = new URL(request.url);
    const code = (url.searchParams.get('code') || '').trim().toUpperCase();
    const phone = normalizePhone(url.searchParams.get('phone') || '');

    if (!code || phone.length < 4) {
      return Response.json(
        { error: 'กรุณากรอกรหัสคิว (เช่น JJ-20261217-01) และเบอร์โทรศัพท์ที่ใช้จอง' },
        { status: 400 }
      );
    }

    const appointment = await getAppointmentByCode(code);
    if (!appointment) {
      return Response.json({ found: false, error: 'ไม่พบรหัสคิวนี้ในระบบ กรุณาตรวจสอบรหัสคิวอีกครั้ง' }, { status: 404 });
    }

    const storedPhone = normalizePhone(appointment.phone);
    if (storedPhone !== phone && !storedPhone.endsWith(phone)) {
      return Response.json(
        { found: false, error: 'เบอร์โทรศัพท์ไม่ตรงกับรหัสคิวนี้ กรุณาตรวจสอบอีกครั้ง' },
        { status: 403 }
      );
    }

    const state = await getClinicState();
    const upcomingAvailability = getUpcomingAvailabilitySummary(
      state.appointments.filter((a) => a.id !== appointment.id),
      state.blockedSlots,
      state.customHolidays,
      14
    ).filter((d) => !d.isClosed && d.availableTimes.length > 0);

    return Response.json(
      {
        found: true,
        appointment: {
          code: appointment.code,
          date: appointment.date,
          thaiDate: formatThaiDate(appointment.date),
          time: appointment.time,
          endTime: appointment.endTime,
          serviceType: appointment.serviceType,
          priceThb: appointment.priceThb,
          paymentStatus: appointment.paymentStatus,
          name: appointment.name,
          status: appointment.status,
          rescheduledFrom: appointment.rescheduledFrom || null,
          rescheduleCount: appointment.rescheduleCount || 0
        },
        upcomingAvailability
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    console.error('[GET /api/booking-lookup] Error:', err);
    return Response.json({ error: 'ไม่สามารถตรวจสอบข้อมูลคิวได้ในขณะนี้' }, { status: 500 });
  }
}

export async function POST(request) {
  if (!isSupabaseConfigured()) {
    return Response.json({ error: 'ยังไม่ได้เชื่อมต่อฐานข้อมูลคลาวด์ Supabase' }, { status: 503 });
  }

  try {
    const body = await request.json();
    const { action, code, phone, newDate, newTime, reason = '' } = body || {};

    // Strictly forbid customer self-confirmation!
    if (action === 'confirm' || body?.status === 'confirmed') {
      return Response.json(
        {
          error: 'ไม่อนุญาตให้ผู้รับบริการกดยืนยันนัดหมายด้วยตนเอง การยืนยันนัดดำเนินการโดยเจ้าหน้าที่คลินิกเท่านั้น'
        },
        { status: 403 }
      );
    }

    const cleanCode = String(code || '').trim().toUpperCase();
    const cleanPhone = normalizePhone(phone);

    if (!cleanCode || cleanPhone.length < 4 || !newDate || !newTime) {
      return Response.json(
        { error: 'กรุณาระบุรหัสคิว เบอร์โทรศัพท์ และวัน-เวลาใหม่ที่ต้องการขอเลื่อนนัดให้ครบถ้วน' },
        { status: 400 }
      );
    }

    const appointment = await getAppointmentByCode(cleanCode);
    if (!appointment) {
      return Response.json({ error: 'ไม่พบรหัสคิวนี้ในระบบ' }, { status: 404 });
    }

    const storedPhone = normalizePhone(appointment.phone);
    if (storedPhone !== cleanPhone && !storedPhone.endsWith(cleanPhone)) {
      return Response.json({ error: 'เบอร์โทรศัพท์ไม่ตรงกับข้อมูลผู้จอง' }, { status: 403 });
    }

    if (appointment.status === 'cancelled') {
      return Response.json({ error: 'รหัสคิวนี้ถูกยกเลิกไปแล้ว กรุณาทำการจองคิวใหม่' }, { status: 409 });
    }

    if (appointment.date === newDate && appointment.time === newTime) {
      return Response.json({ error: 'วันและเวลาที่เลือกตรงกับคิวเดิมของคุณอยู่แล้ว' }, { status: 400 });
    }

    const state = await getClinicState();
    const rules = getOperatingRules(newDate, state.customHolidays);
    if (rules.isClosed) {
      return Response.json({ error: `วันที่เลือกปิดทำการ (${rules.reason})` }, { status: 409 });
    }

    const validSlot = rules.slots.some((s) => s.time === newTime);
    if (!validSlot) {
      return Response.json({ error: 'รอบเวลาที่เลือกไม่อยู่ในเวลาทำการของวันดังกล่าว' }, { status: 400 });
    }

    const isTaken = state.appointments.some(
      (a) => a.id !== appointment.id && a.date === newDate && a.time === newTime && a.status !== 'cancelled'
    );
    const isBlocked = state.blockedSlots.some((b) => b.date === newDate && b.time === newTime);
    if (isTaken || isBlocked) {
      return Response.json({ error: 'ขออภัย รอบเวลาใหม่ที่เลือกมีผู้จองหรือถูกล็อกไปแล้ว' }, { status: 409 });
    }

    const previousSlotStr = `${appointment.date} (${appointment.time} น.)`;
    const newEndTime = resolveEndTime(newTime, appointment.serviceType);
    const updatedNotes = reason
      ? `${appointment.notes} [ขอเลื่อนจาก ${previousSlotStr}: ${String(reason).trim()}]`
      : `${appointment.notes} [ขอเลื่อนจาก ${previousSlotStr}]`;

    // CRITICAL: Force status back to 'pending' so ONLY clinic staff can confirm the rescheduled slot!
    const updated = await updateAppointment(appointment.id, {
      date: newDate,
      time: newTime,
      endTime: newEndTime,
      status: 'pending',
      notes: updatedNotes,
      rescheduledFrom: previousSlotStr,
      rescheduleCount: (appointment.rescheduleCount || 0) + 1
    });

    // Background sync to Google Sheets if configured
    try {
      const freshState = await getClinicState();
      if (freshState.sheetsWebhookUrl) {
        await syncBookingsAndRevenueToSheets(freshState.appointments, freshState.sheetsWebhookUrl);
      }
    } catch (syncErr) {
      console.error('[POST /api/booking-lookup] Sheets sync warning:', syncErr);
    }

    return Response.json({
      ok: true,
      message: 'บันทึกคำขอเลื่อนนัดหมายเรียบร้อยแล้ว สถานะปัจจุบันคือ "รอเจ้าหน้าที่คลินิกยืนยันการลงนัด"',
      appointment: {
        ...updated,
        thaiDate: formatThaiDate(updated.date)
      }
    });
  } catch (err) {
    console.error('[POST /api/booking-lookup] Error:', err);
    return Response.json({ error: 'ไม่สามารถดำเนินการเลื่อนนัดหมายได้' }, { status: 500 });
  }
}
