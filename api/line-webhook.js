/**
 * /api/line-webhook
 * LINE Official Account Messaging API Webhook
 * 1. AI Booking Assistant: chats with client, checks live Supabase availability, and auto-inserts confirmed booking into Website DB
 * 2. Online Counseling (450 THB / 1 hr): tracks 1-hour session countdown and provides empathetic AI listening/guidance in LINE chat
 */

import {
  isSupabaseConfigured,
  getClinicState,
  createAppointment,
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
  isLineConfigured,
  verifyLineSignature,
  replyLineText,
  pushLineText,
  getLineUserProfile,
  notifyStaffNewBooking
} from '../lib/line.js';
import { runBookingAssistant, runOnlineCounseling, isGeminiConfigured } from '../lib/ai.js';

export async function GET() {
  return Response.json({
    service: 'JuneJai Clinic LINE OA Webhook',
    status: 'ready',
    supabaseConfigured: isSupabaseConfigured(),
    lineConfigured: isLineConfigured(),
    geminiConfigured: isGeminiConfigured()
  });
}

async function handleTextEvent(event) {
  const userId = event.source?.userId;
  const replyToken = event.replyToken;
  const userText = (event.message?.text || '').trim();

  if (!userId || !replyToken || !userText) return;

  if (!isSupabaseConfigured()) {
    await replyLineText(
      replyToken,
      'สวัสดีครับ จุนใจ คลินิก 🌸 ขณะนี้ระบบกำลังเชื่อมต่อฐานข้อมูล สามารถจองคิวได้ที่ https://junejai-clinic.vercel.app หรือโทร 080-479-5449 ครับ'
    );
    return;
  }

  let session = await getLineSession(userId);
  let displayName = session?.display_name || null;
  if (!displayName) {
    const profile = await getLineUserProfile(userId);
    displayName = profile?.displayName || 'ผู้รับบริการ';
  }

  const history = Array.isArray(session?.conversation_history) ? session.conversation_history : [];

  // Special command: user wants to reset or check remaining time
  if (userText === 'รีเซ็ต' || userText === 'เริ่มใหม่') {
    await upsertLineSession({
      line_user_id: userId,
      display_name: displayName,
      mode: 'booking_assistant',
      session_status: 'idle',
      conversation_history: []
    });
    await replyLineText(
      replyToken,
      'เริ่มการสนทนาใหม่เรียบร้อยครับ 🌸 ต้องการจองคิวเข้าคลินิก หรือพิมพ์แชท พูดคุยทางไลน์ (450 บาท / 1 ชั่วโมง) แจ้งได้เลยนะครับ'
    );
    return;
  }

  // --- MODE 2: Active 1-Hour Online Counseling Session ---
  if (session?.mode === 'online_counseling' && session?.session_status === 'active') {
    const expiresAt = session.expires_at ? new Date(session.expires_at) : null;
    const now = new Date();
    const remainingMs = expiresAt ? expiresAt.getTime() - now.getTime() : 0;

    if (remainingMs <= 0) {
      await upsertLineSession({
        line_user_id: userId,
        display_name: displayName,
        mode: 'booking_assistant',
        appointment_id: session.appointment_id,
        session_status: 'expired',
        started_at: session.started_at,
        expires_at: session.expires_at,
        conversation_history: []
      });

      await replyLineText(
        replyToken,
        `ครบกำหนดเวลา 1 ชั่วโมงสำหรับรอบให้คำปรึกษาออนไลน์แล้วนะครับ 🌸\n\n` +
          `ขอบคุณที่ไว้วางใจให้ จุนใจ คลินิก ได้รับฟังและอยู่เคียงข้างในวันนี้ครับ\n` +
          `หากต้องการต่อรอบพิมพ์แชท พูดคุยทางไลน์ (450 บาท / 1 ชั่วโมง) หรือนัดหมายเข้ามาพูดคุยที่คลินิก สามารถพิมพ์แจ้งได้เลยนะครับ`
      );
      return;
    }

    const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
    const counselingReply = await runOnlineCounseling({
      userMessage: userText,
      history,
      remainingMinutes,
      displayName
    });

    const nextHistory = [
      ...history.slice(-14),
      { role: 'user', text: userText },
      { role: 'assistant', text: counselingReply }
    ];

    await upsertLineSession({
      line_user_id: userId,
      display_name: displayName,
      mode: 'online_counseling',
      appointment_id: session.appointment_id,
      session_status: 'active',
      started_at: session.started_at,
      expires_at: session.expires_at,
      conversation_history: nextHistory
    });

    await replyLineText(replyToken, counselingReply);
    return;
  }

  // --- MODE 1: AI Booking Assistant (Negotiate & Sync to Website DB) ---
  const state = await getClinicState();
  const availability = getUpcomingAvailabilitySummary(
    state.appointments,
    state.blockedSlots,
    state.customHolidays,
    7
  );

  const aiResult = await runBookingAssistant({
    userMessage: userText,
    history,
    availability,
    displayName
  });

  let finalReply = aiResult.replyText;
  let nextMode = session?.mode || 'booking_assistant';
  let nextStatus = session?.session_status || 'idle';
  let nextAppointmentId = session?.appointment_id || null;
  let nextHistory = [
    ...history.slice(-12),
    { role: 'user', text: userText },
    { role: 'assistant', text: finalReply }
  ];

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
        `รบกวนเลือกวันหรือเวลาอื่นที่สะดวกอีกครั้งนะครับ (สามารถดูตารางล่าสุดได้ที่ https://junejai-clinic.vercel.app)`;
    } else {
      const normalizedService = b.serviceType === 'online_line' ? 'online_line' : 'in_clinic';
      const isOnline = normalizedService === 'online_line';
      const endTime = resolveEndTime(b.time, normalizedService);
      const code = generateBookingCode(b.date, state.appointments);

      const created = await createAppointment({
        id: `apt-line-${Date.now()}`,
        code,
        date: b.date,
        time: b.time,
        endTime,
        serviceType: normalizedService,
        durationMinutes: isOnline ? ONLINE_COUNSELING_DURATION_MIN : IN_CLINIC_DURATION_MIN,
        priceThb: isOnline ? ONLINE_COUNSELING_PRICE_THB : 0,
        paymentStatus: isOnline ? 'unpaid' : 'not_required',
        clientType: b.clientType === 'returning' ? 'returning' : 'new',
        name: b.name || displayName,
        phone: b.phone || '-',
        lineId: displayName,
        lineUserId: userId,
        notes: b.notes || '',
        status: 'pending',
        source: 'line_ai'
      });

      await notifyStaffNewBooking(created);

      const promptpay = process.env.PROMPTPAY_INFO || 'พร้อมเพย์ 080-479-5449 (จุนใจ คลินิก)';
      const serviceText = isOnline
        ? `💬 ปรึกษาออนไลน์ผ่านแชท LINE (1 ชม. • ${ONLINE_COUNSELING_PRICE_THB} บาท)`
        : '🏥 ปรึกษาที่คลินิก (45 นาที)';

      finalReply = [
        `✅ บันทึกคิวลงระบบเว็บไซต์ จุนใจ คลินิก เรียบร้อยแล้วครับ! 🌸`,
        `━━━━━━━━━━━━━━━━━━`,
        `📌 รหัสคิว: ${created.code}`,
        `🛎️ บริการ: ${serviceText}`,
        `🗓️ วันที่: ${formatThaiDate(created.date)}`,
        `⏱️ เวลา: ${created.time} - ${created.endTime} น.`,
        `👤 ชื่อ: ${created.name}`,
        `📞 โทร: ${created.phone}`,
        isOnline
          ? `\n💳 ขั้นตอนเปิดรอบพิมพ์แชท พูดคุยทางไลน์ (450 บาท / 1 ชั่วโมง):\nโอนชำระที่ ${promptpay}\nจากนั้นส่งภาพสลิปในแชทนี้ได้เลยครับ เมื่อเจ้าหน้าที่ยืนยัน ระบบจะเปิดรอบสนทนา 1 ชั่วโมงทันทีครับ`
          : `\n📍 สถานที่: 141/1 ม.1 ซอย ประภัสสร ถ.บรมอาสน์ ต.ท่าเสา อ.เมือง จ.อุตรดิตถ์\nเจ้าหน้าที่จะตรวจสอบและยืนยันคิวให้อีกครั้งครับ`
      ].join('\n');

      nextAppointmentId = created.id;
      nextMode = isOnline ? 'online_counseling' : 'booking_assistant';
      nextStatus = isOnline ? 'awaiting_payment' : 'idle';
      nextHistory = [];
    }
  }

  await upsertLineSession({
    line_user_id: userId,
    display_name: displayName,
    mode: nextMode,
    appointment_id: nextAppointmentId,
    session_status: nextStatus,
    conversation_history: nextHistory
  });

  await replyLineText(replyToken, finalReply);
}

async function handleImageEvent(event) {
  const userId = event.source?.userId;
  const replyToken = event.replyToken;
  if (!userId || !replyToken || !isSupabaseConfigured()) return;

  const session = await getLineSession(userId);
  if (session?.session_status === 'awaiting_payment') {
    const staffTarget = process.env.LINE_STAFF_TARGET_ID;
    if (staffTarget) {
      await pushLineText(
        staffTarget,
        `💳 ลูกค้า "${session.display_name || userId}" ส่งภาพสลิปชำระเงิน 450 บาท (พิมพ์แชท พูดคุยทางไลน์ 1 ชม.) เข้ามาใน LINE OA แล้วครับ\n` +
          `กรุณาตรวจสอบสลิปและกดปุ่ม "ยืนยันชำระ 450฿ / เปิดสิทธิ์ 1 ชม." ในหน้า Admin Portal ของเว็บไซต์ได้เลยครับ`
      );
    }

    await replyLineText(
      replyToken,
      `ได้รับภาพสลิปเรียบร้อยแล้วครับ 🙏\n` +
        `ระบบได้แจ้งเตือนเจ้าหน้าที่ให้ตรวจสอบแล้ว เมื่อเจ้าหน้าที่กดยืนยัน ระบบจะส่งข้อความเปิดรอบให้คำปรึกษาออนไลน์ 1 ชั่วโมงเต็มให้ทันทีครับ 🌸`
    );
  }
}

export async function POST(request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get('x-line-signature') || '';

    if (isLineConfigured() && !verifyLineSignature(rawBody, signature)) {
      console.error('[POST /api/line-webhook] Invalid LINE signature');
      return Response.json({ error: 'Invalid signature' }, { status: 401 });
    }

    const body = rawBody ? JSON.parse(rawBody) : {};
    const events = Array.isArray(body.events) ? body.events : [];

    for (const event of events) {
      if (event.type === 'message' && event.message?.type === 'text') {
        await handleTextEvent(event);
      } else if (event.type === 'message' && event.message?.type === 'image') {
        await handleImageEvent(event);
      }
    }

    return Response.json({ ok: true });
  } catch (err) {
    console.error('[POST /api/line-webhook] Error:', err);
    return Response.json({ error: 'Webhook processing error' }, { status: 500 });
  }
}
