/**
 * /api/ai-chat (Phase 2 & Phase 3)
 * Website AI Chat Assistant (Multi-turn Thai Booking Engine + LLM) & 1-Hour Online Counseling Room
 *
 * - Persists multi-turn draft booking state across messages so AI reliably collects details & books into DB!
 * - Enforces `status: 'pending'` on all AI-created bookings (Staff must confirm in Admin Portal!)
 * - Auto-updates `aiSummary` on the appointment for Doctor/Staff review
 * - Auto-syncs new AI bookings to Google Sheets if configured
 */

import {
  isSupabaseConfigured,
  getClinicState,
  getAppointmentByCode,
  createAppointment,
  updateAppointment,
  getLineSession,
  upsertLineSession
} from '../lib/supabase.js';
import {
  ONLINE_COUNSELING_PRICE_THB,
  ONLINE_COUNSELING_DURATION_MIN,
  IN_CLINIC_DURATION_MIN,
  getOperatingRules,
  resolveEndTime,
  generateBookingCode,
  getUpcomingAvailabilitySummary,
  formatThaiDate
} from '../lib/schedule.js';
import {
  runBookingAssistant,
  runOnlineCounseling,
  buildDeterministicCaseSummary
} from '../lib/ai.js';
import { notifyStaffNewBooking } from '../lib/line.js';
import { syncBookingsAndRevenueToSheets } from '../lib/sheets.js';

function buildPersonalLineUrl(appointment) {
  const isOnline = appointment.serviceType === 'online_line';
  const serviceLabel = isOnline
    ? `💬 ปรึกษาออนไลน์ 1 ชม. (${appointment.priceThb || ONLINE_COUNSELING_PRICE_THB} บาท)`
    : '🏥 ปรึกษาที่คลินิก (45 นาที)';

  const msg = encodeURIComponent(
    `🌸 แจ้งคำขอจองคิวใหม่ (รอเจ้าหน้าที่ยืนยัน) - จุนใจ คลินิก\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `📌 รหัสคิว: ${appointment.code}\n` +
      `🛎️ บริการ: ${serviceLabel}\n` +
      `🗓️ วันที่: ${formatThaiDate(appointment.date)}\n` +
      `⏱️ เวลา: ${appointment.time} - ${appointment.endTime} น.\n` +
      `👤 ชื่อ: ${appointment.name}\n` +
      `📞 โทร: ${appointment.phone}\n` +
      `💬 LINE ID: ${appointment.lineId}\n` +
      `📝 ประเด็น: ${appointment.notes || '-'}\n` +
      (isOnline
        ? `💳 ขอส่งสลิปโอนค่าบริการ ${ONLINE_COUNSELING_PRICE_THB} บาท เพื่อรอเจ้าหน้าที่ยืนยันและเปิดรอบปรึกษาออนไลน์ 1 ชม. ครับ/ค่ะ`
        : `*(จองผ่านผู้ช่วย AI หน้าเว็บไซต์ — รอเจ้าหน้าที่คอนเฟิร์มนัดหมาย)*`)
  );
  return `https://line.me/R/ti/p/~junejaiclinic?text=${msg}`;
}

function unpackSessionHistoryAndDraft(rawHistory) {
  if (!Array.isArray(rawHistory)) return { messages: [], draft: {} };
  const draftEntry = rawHistory.find((item) => item && item.role === '__draft__');
  const messages = rawHistory.filter((item) => item && item.role !== '__draft__');
  return {
    messages,
    draft: draftEntry?.draft || {}
  };
}

function packSessionHistoryAndDraft(messages, draft) {
  const cleanMsgs = messages.filter((m) => m && m.role !== '__draft__').slice(-14);
  if (draft && Object.keys(draft).length > 0) {
    return [{ role: '__draft__', draft }, ...cleanMsgs];
  }
  return cleanMsgs;
}

export async function GET(request) {
  if (!isSupabaseConfigured()) {
    return Response.json({ error: 'ยังไม่ได้เชื่อมต่อฐานข้อมูลคลาวด์ Supabase' }, { status: 503 });
  }

  try {
    const url = new URL(request.url);
    const code = (url.searchParams.get('code') || '').trim().toUpperCase();
    if (!code) {
      return Response.json({ error: 'กรุณาระบุรหัสคิว (เช่น JJ-20261217-01)' }, { status: 400 });
    }

    const appointment = await getAppointmentByCode(code);
    if (!appointment) {
      return Response.json({ found: false, error: 'ไม่พบรหัสคิวนี้ในระบบ กรุณาตรวจสอบรหัสคิวอีกครั้ง' }, { status: 404 });
    }

    const promptpayInfo = process.env.PROMPTPAY_INFO || 'พร้อมเพย์ 080-479-5449 (จุนใจ คลินิก)';
    const sessionKey = `web:${appointment.code}`;
    let session = await getLineSession(sessionKey);

    let sessionStatus = session?.session_status || (appointment.paymentStatus === 'paid' ? 'active' : 'awaiting_payment');
    let remainingSeconds = 0;

    if (session?.session_status === 'active' && session?.expires_at) {
      const diffMs = new Date(session.expires_at).getTime() - Date.now();
      if (diffMs <= 0) {
        sessionStatus = 'expired';
        session = await upsertLineSession({
          line_user_id: sessionKey,
          display_name: appointment.name,
          mode: 'online_counseling',
          appointment_id: appointment.id,
          session_status: 'expired',
          started_at: session.started_at,
          expires_at: session.expires_at,
          conversation_history: session.conversation_history || []
        });
      } else {
        remainingSeconds = Math.ceil(diffMs / 1000);
      }
    }

    const { messages } = unpackSessionHistoryAndDraft(session?.conversation_history);

    return Response.json(
      {
        found: true,
        appointment: {
          id: appointment.id,
          code: appointment.code,
          date: appointment.date,
          thaiDate: formatThaiDate(appointment.date),
          time: appointment.time,
          endTime: appointment.endTime,
          name: appointment.name,
          serviceType: appointment.serviceType,
          priceThb: appointment.priceThb,
          paymentStatus: appointment.paymentStatus,
          status: appointment.status
        },
        sessionStatus,
        startedAt: session?.started_at || null,
        expiresAt: session?.expires_at || null,
        remainingSeconds,
        history: messages,
        promptpayInfo,
        lineShareUrl: buildPersonalLineUrl(appointment)
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    console.error('[GET /api/ai-chat] Error:', err);
    return Response.json({ error: 'ไม่สามารถตรวจสอบสถานะรหัสคิวได้' }, { status: 500 });
  }
}

export async function POST(request) {
  if (!isSupabaseConfigured()) {
    return Response.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล Supabase บนเซิร์ฟเวอร์' }, { status: 503 });
  }

  try {
    const oidcToken = request.headers.get('x-vercel-oidc-token') || '';
    const body = await request.json();
    const { mode = 'booking', sessionId, bookingCode, message } = body || {};
    const userText = String(message || '').trim();

    if (!userText) {
      return Response.json({ error: 'กรุณาพิมพ์ข้อความ' }, { status: 400 });
    }

    const state = await getClinicState();

    // =========================================================================
    // MODE 2: 1-Hour Online Counseling Room (350 THB / 1 Hour) + Auto Case Summary
    // =========================================================================
    if (mode === 'counseling') {
      const code = String(bookingCode || '').trim().toUpperCase();
      if (!code) {
        return Response.json({ error: 'กรุณาระบุรหัสคิวของคุณก่อนเริ่มสนทนา' }, { status: 400 });
      }

      const appointment = await getAppointmentByCode(code);
      if (!appointment) {
        return Response.json({ error: 'ไม่พบรหัสคิวนี้ในระบบ' }, { status: 404 });
      }

      if (appointment.serviceType !== 'online_line') {
        return Response.json(
          { error: 'รหัสคิวนี้เป็นการนัดหมายเข้าพบที่คลินิก ไม่ใช่รอบปรึกษาออนไลน์ 350 บาท' },
          { status: 400 }
        );
      }

      const sessionKey = `web:${appointment.code}`;
      const session = await getLineSession(sessionKey);

      if (appointment.paymentStatus !== 'paid' || session?.session_status !== 'active') {
        return Response.json(
          {
            error: 'รหัสคิวนี้ยังรอเจ้าหน้าที่คลินิกยืนยันการชำระเงิน 350 บาท กรุณาส่งสลิปทาง LINE: junejaiclinic เพื่อให้เจ้าหน้าที่กดเปิดสิทธิ์ 1 ชม.',
            sessionStatus: session?.session_status || 'awaiting_payment'
          },
          { status: 403 }
        );
      }

      const { messages: history } = unpackSessionHistoryAndDraft(session.conversation_history);
      const remainingMs = session.expires_at ? new Date(session.expires_at).getTime() - Date.now() : 0;

      if (remainingMs <= 0) {
        await upsertLineSession({
          line_user_id: sessionKey,
          display_name: appointment.name,
          mode: 'online_counseling',
          appointment_id: appointment.id,
          session_status: 'expired',
          started_at: session.started_at,
          expires_at: session.expires_at,
          conversation_history: history
        });

        // Auto-save final AI Case Summary for Doctor/Staff upon session completion!
        const finalSummary = buildDeterministicCaseSummary(appointment, history);
        await updateAppointment(appointment.id, { aiSummary: finalSummary });

        return Response.json({
          replyText:
            'ครบกำหนดเวลา 1 ชั่วโมงสำหรับรอบให้คำปรึกษาออนไลน์แล้วนะครับ 🌸 ระบบได้สรุปประเด็นสำคัญส่งให้เจ้าหน้าที่/คุณหมอดูแลต่อเนื่องเรียบร้อยแล้ว ขอบคุณที่ไว้วางใจ จุนใจ คลินิก ครับ',
          sessionStatus: 'expired',
          remainingSeconds: 0
        });
      }

      const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
      const replyText = await runOnlineCounseling({
        userMessage: userText,
        history,
        remainingMinutes,
        displayName: appointment.name,
        oidcToken,
        customGeminiKey: state.customGeminiKey
      });

      const nextHistory = [
        ...history.slice(-20),
        { role: 'user', text: userText },
        { role: 'assistant', text: replyText }
      ];

      await upsertLineSession({
        line_user_id: sessionKey,
        display_name: appointment.name,
        mode: 'online_counseling',
        appointment_id: appointment.id,
        session_status: 'active',
        started_at: session.started_at,
        expires_at: session.expires_at,
        conversation_history: nextHistory
      });

      // Continuously keep AI Case Summary updated on the appointment record for Doctor/Staff!
      const liveSummary = buildDeterministicCaseSummary(appointment, nextHistory);
      await updateAppointment(appointment.id, { aiSummary: liveSummary });

      return Response.json({
        replyText,
        sessionStatus: 'active',
        expiresAt: session.expires_at,
        remainingSeconds: Math.max(0, Math.ceil((new Date(session.expires_at).getTime() - Date.now()) / 1000))
      });
    }

    // =========================================================================
    // MODE 1: AI Booking Assistant (Negotiate & Auto-Save as 'pending' in DB)
    // =========================================================================
    const cleanSessionId = `webchat:${String(sessionId || 'guest').slice(0, 64)}`;
    const existingSession = await getLineSession(cleanSessionId);
    const { messages: history, draft: prevDraft } = unpackSessionHistoryAndDraft(
      existingSession?.conversation_history
    );

    if (userText === 'รีเซ็ต' || userText === 'เริ่มใหม่') {
      await upsertLineSession({
        line_user_id: cleanSessionId,
        display_name: 'Web Visitor',
        mode: 'booking_assistant',
        session_status: 'idle',
        conversation_history: []
      });
      return Response.json({
        replyText:
          'เริ่มบทสนทนาใหม่เรียบร้อยครับ 🌸 ต้องการให้ช่วยเช็ครอบว่าง จองคิวเข้าคลินิก หรือจองปรึกษาออนไลน์ 350 บาท / 1 ชม. พิมพ์บอกได้เลยครับ',
        bookingCreated: null
      });
    }

    const availability = getUpcomingAvailabilitySummary(
      state.appointments,
      state.blockedSlots,
      state.customHolidays,
      7
    );

    const aiResult = await runBookingAssistant({
      userMessage: userText,
      history,
      draft: prevDraft,
      availability,
      displayName: 'ผู้รับบริการหน้าเว็บ',
      oidcToken,
      customGeminiKey: state.customGeminiKey
    });

    let finalReply = aiResult.replyText;
    let createdBooking = null;
    let lineShareUrl = null;
    let nextDraft = aiResult.draft || {};
    const promptpayInfo = process.env.PROMPTPAY_INFO || 'พร้อมเพย์ 080-479-5449 (จุนใจ คลินิก)';

    if (aiResult.action === 'create_booking' && aiResult.booking) {
      const b = aiResult.booking;
      const rules = getOperatingRules(b.date, state.customHolidays);
      const isTaken = state.appointments.some(
        (a) => a.date === b.date && a.time === b.time && a.status !== 'cancelled'
      );
      const isBlocked = state.blockedSlots.some((s) => s.date === b.date && s.time === b.time);

      if (rules.isClosed || isTaken || isBlocked) {
        finalReply =
          `ขออภัยครับ รอบวันที่ ${formatThaiDate(b.date)} เวลา ${b.time} น. ไม่ว่างแล้วครับ\n` +
          `รบกวนเลือกวันหรือรอบเวลาอื่นจากตารางว่างอีกครั้งนะครับ`;
      } else {
        const normalizedService = b.serviceType === 'online_line' ? 'online_line' : 'in_clinic';
        const isOnline = normalizedService === 'online_line';
        const endTime = resolveEndTime(b.time, normalizedService);
        const code = generateBookingCode(b.date, state.appointments);
        const cleanNotes = String(b.notes || '').trim();

        const initialSummary = buildDeterministicCaseSummary(
          {
            name: String(b.name || 'ผู้รับบริการ').trim(),
            clientType: b.clientType,
            serviceType: normalizedService,
            notes: cleanNotes
          },
          []
        );

        // STRICT RULE: AI-created booking ALWAYS enters DB with status = 'pending' (Staff must confirm!)
        createdBooking = await createAppointment({
          id: `apt-ai-${Date.now()}`,
          code,
          date: b.date,
          time: b.time,
          endTime,
          serviceType: normalizedService,
          durationMinutes: isOnline ? ONLINE_COUNSELING_DURATION_MIN : IN_CLINIC_DURATION_MIN,
          priceThb: isOnline ? ONLINE_COUNSELING_PRICE_THB : 0,
          paymentStatus: isOnline ? 'unpaid' : 'not_required',
          clientType: b.clientType === 'returning' ? 'returning' : 'new',
          name: String(b.name || 'ผู้รับบริการ').trim(),
          phone: String(b.phone || '-').trim(),
          lineId: String(b.lineId || '-').trim(),
          notes: cleanNotes,
          aiSummary: initialSummary,
          status: 'pending',
          source: 'web_ai'
        });

        nextDraft = {};

        if (isOnline) {
          await upsertLineSession({
            line_user_id: `web:${createdBooking.code}`,
            display_name: createdBooking.name,
            mode: 'online_counseling',
            appointment_id: createdBooking.id,
            session_status: 'awaiting_payment',
            conversation_history: []
          });
        }

        try {
          await notifyStaffNewBooking(createdBooking);
        } catch {}

        try {
          const freshState = await getClinicState();
          if (freshState.sheetsWebhookUrl) {
            await syncBookingsAndRevenueToSheets(freshState.appointments, freshState.sheetsWebhookUrl);
          }
        } catch {}

        lineShareUrl = buildPersonalLineUrl(createdBooking);
        const serviceText = isOnline
          ? `💬 ปรึกษาออนไลน์ 1 ชม. (${ONLINE_COUNSELING_PRICE_THB} บาท)`
          : '🏥 ปรึกษาที่คลินิก (45 นาที)';

        finalReply = [
          `✅ AI บันทึกคำขอจองคิวลงในตารางเว็บไซต์เรียบร้อยแล้วครับ! 🌸`,
          `━━━━━━━━━━━━━━━━━━`,
          `📌 รหัสคิวของคุณ: ${createdBooking.code}`,
          `⏳ สถานะคิว: รอเจ้าหน้าที่คลินิกยืนยันการลงนัด`,
          `🛎️ บริการ: ${serviceText}`,
          `🗓️ วันที่: ${formatThaiDate(createdBooking.date)}`,
          `⏱️ เวลา: ${createdBooking.time} - ${createdBooking.endTime} น.`,
          `👤 ชื่อ: ${createdBooking.name} (${createdBooking.phone})`,
          isOnline
            ? `\n💳 ชำระค่าบริการ 350 บาท ได้ที่:\n${promptpayInfo}\n\n👉 กดปุ่มสีเขียวด้านล่างเพื่อส่งสรุปคิว + ส่งสลิปเข้า LINE คลินิก (junejaiclinic) เพื่อให้เจ้าหน้าที่ยืนยันคิวและเปิดห้องปรึกษา 1 ชม. ครับ`
            : `\n👉 กดปุ่มสีเขียวด้านล่างเพื่อส่งรหัสคิวเข้า LINE คลินิก (junejaiclinic) เพื่อให้เจ้าหน้าที่ยืนยันการลงนัดได้เลยครับ (ตรวจสอบสถานะหรือขอเลื่อนนัดภายหลังได้ที่ปุ่ม "🔍 ตรวจสอบ/เลื่อนคิว" บนหน้าเว็บ)`
        ].join('\n');
      }
    }

    const nextMessages = createdBooking
      ? []
      : [
          ...history.slice(-12),
          { role: 'user', text: userText },
          { role: 'assistant', text: finalReply }
        ];

    await upsertLineSession({
      line_user_id: cleanSessionId,
      display_name: 'Web Visitor',
      mode: 'booking_assistant',
      session_status: 'idle',
      conversation_history: packSessionHistoryAndDraft(nextMessages, nextDraft)
    });

    return Response.json({
      replyText: finalReply,
      bookingCreated: createdBooking,
      lineShareUrl,
      promptpayInfo
    });
  } catch (err) {
    console.error('[POST /api/ai-chat] Error:', err);
    return Response.json({ error: 'ระบบแชท AI ขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
