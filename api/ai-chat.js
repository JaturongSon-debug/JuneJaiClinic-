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
  getServiceInfo,
  getOperatingRules,
  resolveEndTime,
  generateBookingCode,
  getUpcomingAvailabilitySummary,
  getBangkokDateStr,
  formatThaiDate
} from '../lib/schedule.js';
import {
  runBookingAssistant,
  runOnlineCounseling,
  buildDeterministicCaseSummary,
  stripChatMarkdown
} from '../lib/ai.js';
import { notifyStaffNewBooking } from '../lib/line.js';
import { syncBookingsAndRevenueToSheets } from '../lib/sheets.js';

function buildPersonalLineUrl(appointment) {
  const svc = getServiceInfo(appointment.serviceType);
  const price = appointment.priceThb || svc.priceThb;

  const msg = encodeURIComponent(
    `🌸 แจ้งคำขอจองคิวใหม่ (รอเจ้าหน้าที่ยืนยัน) - จุนใจ คลินิก\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `📌 รหัสคิว: ${appointment.code}\n` +
      `🛎️ บริการ: ${svc.label}\n` +
      `🗓️ วันที่: ${formatThaiDate(appointment.date)}\n` +
      `⏱️ เวลา: ${appointment.time} - ${appointment.endTime} น.\n` +
      `👤 ชื่อ: ${appointment.name}\n` +
      `📞 โทร: ${appointment.phone}\n` +
      `💬 LINE ID: ${appointment.lineId}\n` +
      `📝 ประเด็น: ${appointment.notes || '-'}\n` +
      (svc.isPaidOnline
        ? `💳 ขอส่งสลิปโอนค่าบริการ ${price} บาท เพื่อรอเจ้าหน้าที่ยืนยันคิวนัดหมายครับ/ค่ะ`
        : `*(จองผ่านผู้ช่วย AI หน้าเว็บไซต์ — รอเจ้าหน้าที่คอนเฟิร์มนัดหมาย)*`)
  );
  return `https://line.me/R/ti/p/~junejaiclinic?text=${msg}`;
}

function isValidBookingDateStr(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (y < 2024 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
}

function isValidBookingTimeStr(timeStr) {
  if (typeof timeStr !== 'string' || !/^\d{2}:\d{2}$/.test(timeStr)) return false;
  const [hh, mm] = timeStr.split(':').map(Number);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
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
    // MODE 2: 1-Hour Online Counseling Room (450 THB / 1 Hour) + Auto Case Summary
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

      const svc = getServiceInfo(appointment.serviceType);
      if (!svc.isPaidOnline) {
        return Response.json(
          { error: 'รหัสคิวนี้เป็นการนัดหมายเข้าพบที่คลินิก ไม่ใช่บริการปรึกษาออนไลน์/แชท' },
          { status: 400 }
        );
      }

      const sessionKey = `web:${appointment.code}`;
      const session = await getLineSession(sessionKey);

      if (appointment.paymentStatus !== 'paid' || session?.session_status !== 'active') {
        return Response.json(
          {
            error: `รหัสคิวนี้ยังรอเจ้าหน้าที่คลินิกยืนยันการชำระเงิน ${appointment.priceThb || svc.priceThb} บาท กรุณาส่งสลิปทาง LINE: junejaiclinic เพื่อให้เจ้าหน้าที่กดยืนยันเปิดสิทธิ์`,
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
          'เริ่มบทสนทนาใหม่เรียบร้อยครับ 🌸 ต้องการให้ช่วยตอบคำถาม เช็ครอบว่าง จองคิวเข้าคลินิก ออนไลน์ (500฿ / 900฿) หรือจองพิมพ์แชท พูดคุยทางไลน์ (450 บาท / 1 ชั่วโมง) พิมพ์บอกได้เลยครับ',
        bookingCreated: null,
        engine: 'builtin_thai',
        intent: 'reset'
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
    const engineUsed = aiResult.engine || 'builtin_thai';
    const intentUsed = aiResult.intent || null;
    const promptpayInfo = process.env.PROMPTPAY_INFO || 'พร้อมเพย์ 080-479-5449 (จุนใจ คลินิก)';

    const availFallbackLines = availability
      .filter((d) => !d.isClosed && d.availableTimes.length > 0)
      .slice(0, 5)
      .map((d) => `• ${d.thaiDate} (${d.date}): ว่างเวลา ${d.availableTimes.join(', ')} น.`)
      .join('\n');

    if (aiResult.action === 'create_booking' && aiResult.booking) {
      const b = aiResult.booking;
      const todayStr = getBangkokDateStr(0);
      const cleanName = String(b.name || prevDraft.name || '').trim();
      const cleanPhoneDigits = String(b.phone || prevDraft.phone || '').replace(/\D/g, '');
      const hasValidName = cleanName.length >= 2 && cleanName !== 'ผู้รับบริการ';
      const hasValidPhone = /^0\d{8,9}$/.test(cleanPhoneDigits);

      const buildRecoveredDraft = (overrides = {}) => {
        const base = {
          ...prevDraft,
          ...(b.serviceType ? { serviceType: getServiceInfo(b.serviceType).key } : {}),
          ...(hasValidName ? { name: cleanName } : {}),
          ...(hasValidPhone ? { phone: cleanPhoneDigits } : {}),
          ...(b.lineId ? { lineId: String(b.lineId).trim() } : {}),
          ...(b.clientType ? { clientType: b.clientType === 'returning' ? 'returning' : 'new' } : {}),
          ...(b.notes ? { notes: String(b.notes).trim() } : {}),
          awaitingConfirm: false,
          ...overrides
        };
        if (base.date === null) delete base.date;
        if (base.time === null) delete base.time;
        return base;
      };

      if (!isValidBookingDateStr(b.date) || !isValidBookingTimeStr(b.time)) {
        const validDate = isValidBookingDateStr(b.date) && b.date >= todayStr ? b.date : null;
        const validTime = isValidBookingTimeStr(b.time) ? b.time : null;
        nextDraft = buildRecoveredDraft({
          date: validDate,
          time: validTime,
          expectedField: !validDate ? 'date' : 'time'
        });
        finalReply =
          `ขออภัยครับ รูปแบบวันที่หรือเวลาที่ระบุยังไม่ตรงกับตารางเปิดทำการของคลินิก 🙏\n` +
          `กรุณาเลือกวันและเวลาจากรอบที่ยังว่างด้านล่างนี้อีกครั้งนะครับ:\n` +
          `${availFallbackLines || '• กรุณาระบุวันที่รูปแบบ YYYY-MM-DD และเวลารอบทำการ (จ.-ศ. 18:00, 19:00 / เสาร์ 09:00-15:00 น.)'}`;
      } else {
        const isPast = b.date < todayStr;
        const rules = getOperatingRules(b.date, state.customHolidays);
        const isValidSlot = Array.isArray(rules.slots) && rules.slots.some((s) => s.time === b.time);
        const isTaken = state.appointments.some(
          (a) => a.date === b.date && a.time === b.time && a.status !== 'cancelled'
        );
        const isBlocked = state.blockedSlots.some((s) => s.date === b.date && s.time === b.time);

        if (isPast || rules.isClosed) {
          nextDraft = buildRecoveredDraft({
            date: null,
            time: null,
            expectedField: 'date'
          });
          finalReply = isPast
            ? `ขออภัยครับ วันที่ ${formatThaiDate(b.date)} เป็นวันที่ผ่านมาแล้วครับ 🙏\nกรุณาเลือกวันนัดหมายตั้งแต่วันนี้เป็นต้นไปจากตารางว่างอีกครั้งนะครับ:\n${availFallbackLines}`
            : `ขออภัยครับ วันที่ ${formatThaiDate(b.date)} คลินิกปิดทำการ (${rules.reason}) 🙏\nรบกวนเลือกวันอื่นจากตารางว่างด้านล่างนี้ครับ (ข้อมูลชื่อและบริการของคุณยังเก็บไว้ให้ครับ):\n${availFallbackLines}`;
        } else if (!isValidSlot || isTaken || isBlocked) {
          nextDraft = buildRecoveredDraft({
            date: b.date,
            time: null,
            expectedField: 'time'
          });
          const openSlotsOnDate = (rules.slots || [])
            .map((s) => s.time)
            .filter(
              (t) =>
                !state.appointments.some((a) => a.date === b.date && a.time === t && a.status !== 'cancelled') &&
                !state.blockedSlots.some((s) => s.date === b.date && s.time === t)
            );
          finalReply =
            `ขออภัยครับ รอบวันที่ ${formatThaiDate(b.date)} เวลา ${b.time} น. ไม่ว่างหรืออยู่นอกรอบเวลาทำการครับ\n` +
            (openSlotsOnDate.length > 0
              ? `รอบเวลาที่ยังว่างในวันที่ ${formatThaiDate(b.date)} คือ: ${openSlotsOnDate.join(', ')} น. เลือกรอบไหนดีครับ?`
              : `วันนี้คิวเต็มแล้วครับ รบกวนเลือกวันหรือรอบเวลาอื่นจากตารางว่างอีกครั้งนะครับ:\n${availFallbackLines || '• สามารถดูวันว่างเพิ่มเติมบนปฏิทินหน้าเว็บไซต์ได้ครับ'}`);
        } else if (!hasValidName || !hasValidPhone) {
          nextDraft = buildRecoveredDraft({
            date: b.date,
            time: b.time,
            expectedField: !hasValidName ? 'name' : 'phone'
          });
          finalReply = !hasValidName
            ? `ได้รอบ ${formatThaiDate(b.date)} เวลา ${b.time} น. ครับ\n👤 รบกวนแจ้งชื่อ หรือชื่อเล่นที่สะดวกให้คลินิกเรียกก่อนบันทึกคิวครับ?`
            : `ขอบคุณครับคุณ${cleanName.replace(/^คุณ/, '')} 📞 รบกวนแจ้งเบอร์โทรศัพท์ติดต่อ (ตัวเลข 9-10 หลัก) ให้ครบถ้วนก่อนบันทึกคิวครับ?`;
        } else {
          const svcInfo = getServiceInfo(b.serviceType);
          const normalizedService = svcInfo.key;
          const isOnline = svcInfo.isPaidOnline;
          const endTime = resolveEndTime(b.time, normalizedService);
          const code = generateBookingCode(b.date, state.appointments);
          const cleanNotes = String(b.notes || prevDraft.notes || '').trim();

          const initialSummary = buildDeterministicCaseSummary(
            {
              name: cleanName,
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
            durationMinutes: svcInfo.durationMinutes,
            priceThb: svcInfo.priceThb,
            paymentStatus: isOnline ? 'unpaid' : 'not_required',
            clientType: b.clientType === 'returning' ? 'returning' : 'new',
            name: cleanName,
            phone: cleanPhoneDigits,
            lineId: String(b.lineId || prevDraft.lineId || '-').trim(),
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
          const serviceText = svcInfo.label;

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
              ? `\n💳 ชำระค่าบริการ ${svcInfo.priceThb} บาท ได้ที่:\n${promptpayInfo}\n\n👉 กดปุ่มสีเขียวด้านล่างเพื่อส่งสรุปคิว + ส่งสลิปเข้า LINE คลินิก (junejaiclinic) เพื่อให้เจ้าหน้าที่ยืนยันการลงนัดได้เลยครับ`
              : `\n👉 กดปุ่มสีเขียวด้านล่างเพื่อส่งรหัสคิวเข้า LINE คลินิก (junejaiclinic) เพื่อให้เจ้าหน้าที่ยืนยันการลงนัดได้เลยครับ (ตรวจสอบสถานะหรือขอเลื่อนนัดภายหลังได้ที่ปุ่ม "🔍 ตรวจสอบ/เลื่อนคิว" บนหน้าเว็บ)`
          ].join('\n');
        }
      }
    }

    finalReply = stripChatMarkdown(finalReply);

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
      promptpayInfo,
      engine: engineUsed,
      intent: intentUsed
    });
  } catch (err) {
    console.error('[POST /api/ai-chat] Error:', err);
    return Response.json({ error: 'ระบบแชท AI ขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
