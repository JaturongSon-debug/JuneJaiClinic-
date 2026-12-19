/**
 * /api/appointments
 * POST   — Create a new appointment (Customer bookings are ALWAYS 'pending' waiting for Staff confirmation!)
 * PATCH  — Admin ONLY (x-admin-pin required): Confirm booking, cancel, confirm online payment & open room, or generate AI Case Summary
 * DELETE — Admin ONLY: Delete appointment
 */

import {
  isSupabaseConfigured,
  getClinicState,
  getAdminPin,
  createAppointment,
  updateAppointment,
  deleteAppointment,
  getLineSession,
  upsertLineSession,
  activateOnlineCounselingSession
} from '../lib/supabase.js';
import {
  getServiceInfo,
  getOperatingRules,
  resolveEndTime,
  generateBookingCode,
  formatThaiDate
} from '../lib/schedule.js';
import { notifyStaffNewBooking, pushLineText } from '../lib/line.js';
import { buildDeterministicCaseSummary, generateCaseSummary } from '../lib/ai.js';
import { syncBookingsAndRevenueToSheets } from '../lib/sheets.js';

async function verifyAdmin(request) {
  const providedPin = request.headers.get('x-admin-pin') || '';
  const actualPin = await getAdminPin();
  return providedPin === actualPin;
}

async function tryAutoSyncSheets() {
  try {
    const fresh = await getClinicState();
    if (fresh.sheetsWebhookUrl) {
      await syncBookingsAndRevenueToSheets(fresh.appointments, fresh.sheetsWebhookUrl);
    }
  } catch (err) {
    console.error('[Auto Sheets Sync] Warning:', err);
  }
}

export async function POST(request) {
  if (!isSupabaseConfigured()) {
    return Response.json(
      { error: 'ยังไม่ได้ตั้งค่า Supabase Environment Variables บน Vercel' },
      { status: 503 }
    );
  }

  try {
    const body = await request.json();
    const {
      date,
      time,
      serviceType = 'in_clinic',
      clientType = 'new',
      name,
      phone,
      lineId,
      notes = '',
      source = 'web',
      status
    } = body || {};

    const resolvedLineId = String(lineId || (source === 'phone' ? '-' : '')).trim();

    if (!date || !time || !name || !phone || !resolvedLineId) {
      return Response.json(
        { error: 'กรุณากรอกข้อมูลการจองให้ครบถ้วน (วันที่, เวลา, ชื่อ, เบอร์โทร)' },
        { status: 400 }
      );
    }

    const hasAdminPinHeader = Boolean(request.headers.get('x-admin-pin'));
    const isAdminSource = source === 'admin' || (source === 'phone' && hasAdminPinHeader);
    if (isAdminSource) {
      const ok = await verifyAdmin(request);
      if (!ok) {
        return Response.json({ error: 'รหัส PIN เจ้าหน้าที่ไม่ถูกต้อง' }, { status: 401 });
      }
    }

    const state = await getClinicState();
    const rules = getOperatingRules(date, state.customHolidays);
    if (rules.isClosed && !isAdminSource) {
      return Response.json({ error: `วันที่เลือกปิดทำการ (${rules.reason})` }, { status: 409 });
    }

    const isTaken = state.appointments.some(
      (a) => a.date === date && a.time === time && a.status !== 'cancelled'
    );
    const isBlocked = state.blockedSlots.some((b) => b.date === date && b.time === time);
    if ((isTaken || isBlocked) && !isAdminSource) {
      return Response.json(
        { error: 'ขออภัย รอบเวลานี้มีผู้จองหรือถูกล็อกไปแล้ว กรุณาเลือกรอบเวลาอื่น' },
        { status: 409 }
      );
    }

    const svcInfo = getServiceInfo(serviceType);
    const normalizedService = svcInfo.key;
    const isOnline = svcInfo.isPaidOnline;
    const endTime = resolveEndTime(time, normalizedService);
    const code = generateBookingCode(date, state.appointments);
    const cleanNotes = String(notes).trim();

    const initialSummary = buildDeterministicCaseSummary(
      { name: String(name).trim(), clientType, serviceType: normalizedService, notes: cleanNotes },
      []
    );

    // STRICT RULE: Customer bookings (web or phone callback request) ALWAYS start as 'pending' (staff must confirm!)
    const initialStatus = isAdminSource ? status || 'confirmed' : 'pending';
    const resolvedSource = source === 'phone' ? 'phone' : isAdminSource ? 'admin' : 'web';

    const created = await createAppointment({
      id: `apt-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      code,
      date,
      time,
      endTime,
      serviceType: normalizedService,
      durationMinutes: svcInfo.durationMinutes,
      priceThb: svcInfo.priceThb,
      paymentStatus: isOnline ? 'unpaid' : 'not_required',
      clientType: clientType === 'returning' ? 'returning' : 'new',
      name: String(name).trim(),
      phone: String(phone).trim(),
      lineId: resolvedLineId,
      notes: cleanNotes,
      aiSummary: initialSummary,
      status: initialStatus,
      source: resolvedSource
    });

    if (isOnline) {
      try {
        await upsertLineSession({
          line_user_id: `web:${created.code}`,
          display_name: created.name,
          mode: 'online_counseling',
          appointment_id: created.id,
          session_status: 'awaiting_payment',
          conversation_history: []
        });
      } catch (sessErr) {
        console.error('[POST /api/appointments] Failed to init web session:', sessErr);
      }
    }

    let staffNotified = false;
    try {
      staffNotified = await notifyStaffNewBooking(created);
    } catch (notifyErr) {
      console.error('[POST /api/appointments] Staff LINE notify failed:', notifyErr);
    }

    await tryAutoSyncSheets();

    return Response.json(
      {
        appointment: created,
        staffNotified,
        promptpayInfo: process.env.PROMPTPAY_INFO || 'พร้อมเพย์ 080-479-5449 (จุนใจ คลินิก)'
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[POST /api/appointments] Error:', err);
    if (err.status === 409 || String(err.details || '').includes('duplicate')) {
      return Response.json(
        { error: 'รอบเวลานี้เพิ่งถูกจองไปแล้ว กรุณาเลือกรอบอื่น' },
        { status: 409 }
      );
    }
    return Response.json({ error: 'เกิดข้อผิดพลาดในการบันทึกการจอง' }, { status: 500 });
  }
}

export async function PATCH(request) {
  if (!isSupabaseConfigured()) {
    return Response.json({ error: 'Supabase not configured' }, { status: 503 });
  }

  try {
    if (!(await verifyAdmin(request))) {
      return Response.json({ error: 'รหัส PIN เจ้าหน้าที่ไม่ถูกต้อง (เฉพาะเจ้าหน้าที่เท่านั้นที่ยืนยัน/แก้ไขคิวได้)' }, { status: 401 });
    }

    const oidcToken = request.headers.get('x-vercel-oidc-token') || '';
    const body = await request.json();
    const { id, status, paymentStatus, activateOnlineSession, generateAiSummary } = body || {};
    if (!id) {
      return Response.json({ error: 'Missing appointment id' }, { status: 400 });
    }

    const state = await getClinicState();
    const currentApt = state.appointments.find((a) => a.id === id);
    if (!currentApt) {
      return Response.json({ error: 'ไม่พบรายการนัดหมาย' }, { status: 404 });
    }

    let aiSummaryPatch = undefined;
    if (generateAiSummary) {
      const webSess = await getLineSession(`web:${currentApt.code}`);
      const history = Array.isArray(webSess?.conversation_history) ? webSess.conversation_history : [];
      aiSummaryPatch = await generateCaseSummary({
        appointment: currentApt,
        chatHistory: history,
        oidcToken,
        customGeminiKey: state.customGeminiKey
      });
    }

    const updated = await updateAppointment(id, {
      status,
      paymentStatus,
      ...(aiSummaryPatch !== undefined ? { aiSummary: aiSummaryPatch } : {})
    });

    let sessionActivated = false;
    if (activateOnlineSession) {
      const svc = getServiceInfo(updated.serviceType);
      const durMin = updated.durationMinutes || svc.durationMinutes || 60;
      await activateOnlineCounselingSession(`web:${updated.code}`, updated.id, updated.name, durMin);
      sessionActivated = true;

      if (updated.lineUserId) {
        await activateOnlineCounselingSession(updated.lineUserId, updated.id, updated.name, durMin);
        await pushLineText(
          updated.lineUserId,
          `✅ ยืนยันการชำระค่าบริการ ${updated.priceThb || svc.priceThb} บาทเรียบร้อยแล้วครับ!\n` +
            `รหัสคิว: ${updated.code}\n` +
            `🌸 ${svc.label} เริ่มต้นแล้วครับ`
        );
      }
    } else if (status === 'confirmed' && updated.lineUserId && !activateOnlineSession) {
      await pushLineText(
        updated.lineUserId,
        `✅ เจ้าหน้าที่คลินิกยืนยันคิวนัดหมายของคุณเรียบร้อยแล้วครับ\n` +
          `📌 รหัสคิว: ${updated.code}\n` +
          `🗓️ ${formatThaiDate(updated.date)} เวลา ${updated.time} - ${updated.endTime} น.\n` +
          `แล้วพบกันที่ จุนใจ คลินิก นะครับ 🌸`
      );
    }

    await tryAutoSyncSheets();

    return Response.json({ appointment: updated, sessionActivated });
  } catch (err) {
    console.error('[PATCH /api/appointments] Error:', err);
    return Response.json({ error: 'ไม่สามารถอัปเดตรายการนัดหมายได้' }, { status: 500 });
  }
}

export async function DELETE(request) {
  if (!isSupabaseConfigured()) {
    return Response.json({ error: 'Supabase not configured' }, { status: 503 });
  }

  try {
    if (!(await verifyAdmin(request))) {
      return Response.json({ error: 'รหัส PIN เจ้าหน้าที่ไม่ถูกต้อง' }, { status: 401 });
    }

    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!id) {
      return Response.json({ error: 'Missing appointment id' }, { status: 400 });
    }

    await deleteAppointment(id);
    await tryAutoSyncSheets();

    return Response.json({ deleted: true, id });
  } catch (err) {
    console.error('[DELETE /api/appointments] Error:', err);
    return Response.json({ error: 'ไม่สามารถลบรายการนัดหมายได้' }, { status: 500 });
  }
}
