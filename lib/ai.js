/**
 * AI Assistant & Case Summary Engine for JuneJai Clinic (Phase 2 & Phase 3)
 *
 * Features:
 * 1. Full LLM support via GEMINI_API_KEY (Env or Admin Settings) and Vercel AI Gateway (OIDC)
 * 2. Built-in Stateful Multi-Turn Thai Conversational NLU Engine so AI ALWAYS answers questions
 *    and ALWAYS books queues step-by-step into the system even before an external LLM key is added!
 * 3. AI Case Summary Generator (generateCaseSummary) for Doctor/Staff review in Admin Portal
 */

import {
  ONLINE_COUNSELING_PRICE_THB,
  ONLINE_30_PRICE_THB,
  ONLINE_60_PRICE_THB,
  getServiceInfo,
  getBangkokDateStr,
  formatThaiDate
} from './schedule.js';

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_GATEWAY_MODEL = 'google/gemini-2.5-flash';

export function isGeminiConfigured(oidcToken = '', customGeminiKey = '') {
  return Boolean(
    customGeminiKey ||
      process.env.GEMINI_API_KEY ||
      process.env.AI_GATEWAY_API_KEY ||
      process.env.VERCEL_OIDC_TOKEN ||
      oidcToken
  );
}

async function callGeminiDirect({ systemInstruction, history = [], userMessage, jsonMode = false, customGeminiKey = '' }) {
  const apiKey = customGeminiKey || process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const rawModel = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
  const model = rawModel.replace(/^google\//, '');

  const contents = [
    ...history.slice(-12).map((item) => ({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: item.text }]
    })),
    {
      role: 'user',
      parts: [{ text: userMessage }]
    }
  ];

  const payload = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents,
    generationConfig: {
      temperature: jsonMode ? 0.25 : 0.7,
      maxOutputTokens: 1024,
      ...(jsonMode ? { responseMimeType: 'application/json' } : {})
    }
  };

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error(`[Gemini Direct] API Error (${res.status}):`, errText);
      return null;
    }

    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
  } catch (err) {
    console.error('[Gemini Direct] Network error:', err);
    return null;
  }
}

async function callVercelAiGateway({ systemInstruction, history = [], userMessage, jsonMode = false, oidcToken = '' }) {
  const token = process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || oidcToken;
  if (!token) return null;

  const model = process.env.AI_GATEWAY_MODEL || DEFAULT_GATEWAY_MODEL;
  const messages = [
    { role: 'system', content: systemInstruction },
    ...history.slice(-12).map((item) => ({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      content: item.text
    })),
    { role: 'user', content: userMessage }
  ];

  const payload = {
    model,
    messages,
    temperature: jsonMode ? 0.25 : 0.7,
    max_tokens: 1024,
    ...(jsonMode ? { response_format: { type: 'json_object' } } : {})
  };

  try {
    const res = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error(`[Vercel AI Gateway] Error (${res.status}):`, errText);
      return null;
    }

    const data = await res.json();
    return data?.choices?.[0]?.message?.content || null;
  } catch (err) {
    console.error('[Vercel AI Gateway] Network error:', err);
    return null;
  }
}

async function callAiModel(opts) {
  if (opts.customGeminiKey || process.env.GEMINI_API_KEY) {
    const direct = await callGeminiDirect(opts);
    if (direct) return direct;
  }
  return callVercelAiGateway(opts);
}

// ============================================================================
// Built-in Stateful Multi-Turn Thai Conversational Booking Engine
// Guarantees AI can converse naturally and create bookings 100% reliably!
// ============================================================================

const THAI_MONTH_MAP = {
  'ม.ค.': 1, 'มกรา': 1, 'มกราคม': 1,
  'ก.พ.': 2, 'กุมภา': 2, 'กุมภาพันธ์': 2,
  'มี.ค.': 3, 'มีนา': 3, 'มีนาคม': 3,
  'เม.ย.': 4, 'เมษา': 4, 'เมษายน': 4,
  'พ.ค.': 5, 'พฤษภา': 5, 'พฤษภาคม': 5,
  'มิ.ย.': 6, 'มิถุนา': 6, 'มิถุนายน': 6,
  'ก.ค.': 7, 'กรกฎา': 7, 'กรกฎาคม': 7,
  'ส.ค.': 8, 'สิงหา': 8, 'สิงหาคม': 8,
  'ก.ย.': 9, 'กันยา': 9, 'กันยายน': 9,
  'ต.ค.': 10, 'ตุลา': 10, 'ตุลาคม': 10,
  'พ.ย.': 11, 'พฤศจิกา': 11, 'พฤศจิกายน': 11,
  'ธ.ค.': 12, 'ธันวา': 12, 'ธันวาคม': 12
};

function parseThaiTimeFromText(text) {
  const clean = text.replace(/\s+/g, ' ');
  // Explicit HH:MM or HH.MM
  const explicit = clean.match(/\b(0?[9]|1[0-9]|20)[:.](00|30|45)\b/);
  if (explicit) {
    const hh = String(Number(explicit[1])).padStart(2, '0');
    return `${hh}:00`;
  }
  if (/6\s*โมงเย็น|หกโมงเย็น|18\s*น|18\s*โมง/.test(clean)) return '18:00';
  if (/1\s*ทุ่ม|หนึ่งทุ่ม|ทุ่มนึง|ทุ่มครึ่ง|19\s*น|19\s*โมง/.test(clean)) return '19:00';
  if (/9\s*โมง|เก้าโมง/.test(clean)) return '09:00';
  if (/10\s*โมง|สิบโมง/.test(clean)) return '10:00';
  if (/11\s*โมง|สิบเอ็ดโมง/.test(clean)) return '11:00';
  if (/บ่ายโมง|13\s*น|13\s*โมง/.test(clean)) return '13:00';
  if (/บ่าย\s*2|บ่ายสอง|14\s*น|14\s*โมง/.test(clean)) return '14:00';
  if (/บ่าย\s*3|บ่ายสาม|15\s*น|15\s*โมง/.test(clean)) return '15:00';
  return null;
}

function parseThaiDateFromText(text, availability = []) {
  const iso = text.match(/\b(202\d-\d{2}-\d{2})\b/);
  if (iso) return iso[1];

  if (text.includes('วันนี้') && availability[0]) return availability[0].date;
  if (text.includes('พรุ่งนี้') && availability[1]) return availability[1].date;
  if (text.includes('มะรืน') && availability[2]) return availability[2].date;

  // Match day + Thai month (e.g. "17 ธ.ค." or "วันที่ 20 ธันวาคม")
  for (const [mKey, mNum] of Object.entries(THAI_MONTH_MAP)) {
    const escaped = mKey.replace(/\./g, '\\.');
    const re = new RegExp(`(\\d{1,2})\\s*${escaped}`);
    const m = text.match(re);
    if (m) {
      const day = String(Number(m[1])).padStart(2, '0');
      const mm = String(mNum).padStart(2, '0');
      const baseYear = availability[0] ? Number(availability[0].date.slice(0, 4)) : new Date().getFullYear();
      return `${baseYear}-${mm}-${day}`;
    }
  }

  // Match day of week name against upcoming 7 days
  const dayNames = ['วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันพฤหัส', 'วันศุกร์', 'วันเสาร์', 'วันอาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัส', 'ศุกร์', 'เสาร์'];
  for (const dn of dayNames) {
    if (text.includes(dn)) {
      const norm = dn.startsWith('วัน') ? dn : `วัน${dn}`;
      const matched = availability.find((a) => a.thaiDate.includes(norm));
      if (matched) return matched.date;
    }
  }

  return null;
}

export function runSmartThaiBookingEngine({ userMessage, draft = {}, availability = [] }) {
  const msg = String(userMessage || '').trim();
  const lower = msg.toLowerCase();
  const nextDraft = { ...draft };

  const openDays = availability.filter((d) => !d.isClosed && d.availableTimes.length > 0);
  const availLines = openDays
    .slice(0, 5)
    .map((d) => `• ${d.thaiDate} (${d.date}): ว่างเวลา ${d.availableTimes.join(', ')} น.`)
    .join('\n');

  // 1. Check if user is asking general FAQ / availability without booking details yet
  const isPureAvailabilityQuery =
    /เช็ก.*ว่าง|วัน.*ว่าง|รอบ.*ว่าง|ว่างวันไหน|เวลาทำการ|เปิดกี่โมง/.test(msg) &&
    !/จอง|นัด/.test(msg) &&
    !nextDraft.expectedField;

  if (isPureAvailabilityQuery) {
    return {
      action: 'none',
      draft: nextDraft,
      replyText:
        `🗓️ ตารางวันและเวลาว่างล่าสุดของ จุนใจ คลินิก (7 วันข้างหน้า):\n` +
        `${availLines || '• ขณะนี้รอบใน 7 วันข้างหน้าเต็มแล้ว สามารถแจ้งวันที่ต้องการในสัปดาห์ถัดไปได้ครับ'}\n\n` +
        `คลินิกมีรูปแบบบริการดังนี้ครับ:\n` +
        `1. 🏥 ปรึกษาที่คลินิก (45 นาที)\n` +
        `2. 💻 ปรึกษาออนไลน์ 30 นาที — ราคา ${ONLINE_30_PRICE_THB} บาท\n` +
        `3. 💻 ปรึกษาออนไลน์ 60 นาที — ราคา ${ONLINE_60_PRICE_THB} บาท\n` +
        `4. 💬 พิมพ์แชท พูดคุยทางไลน์ (1 ชั่วโมง) — ราคา ${ONLINE_COUNSELING_PRICE_THB} บาท\n\n` +
        `สนใจจองแบบไหน พิมพ์บอกได้เลยครับ (เช่น "ออนไลน์ 30 นาที", "ออนไลน์ 60 นาที", "พิมพ์แชทไลน์ 450" หรือ "เข้าคลินิก")`
    };
  }

  // 2. If awaiting final confirmation
  if (nextDraft.awaitingConfirm) {
    if (/^(ยืนยัน|ตกลง|โอเค|ok|ใช่|ถูกต้อง|ครับ|ค่ะ|จองเลย)/i.test(msg) || msg.includes('ยืนยัน')) {
      return {
        action: 'create_booking',
        draft: {},
        replyText: 'กำลังบันทึกข้อมูลคิวเข้าสู่ระบบตารางนัดหมาย (สถานะรอเจ้าหน้าที่ยืนยัน)...',
        booking: {
          serviceType: nextDraft.serviceType,
          date: nextDraft.date,
          time: nextDraft.time,
          name: nextDraft.name,
          phone: nextDraft.phone,
          lineId: nextDraft.lineId || '-',
          clientType: nextDraft.clientType || 'new',
          notes: nextDraft.notes
        }
      };
    }
    if (/ยกเลิก|ไม่เอา|เปลี่ยนใหม่|เริ่มใหม่/.test(msg)) {
      return {
        action: 'none',
        draft: {},
        replyText: 'ยกเลิกร่างการจองเดิมเรียบร้อยครับ 🌸 หากต้องการเริ่มจองใหม่ พิมพ์รูปแบบบริการหรือวัน-เวลาที่สะดวกได้เลยครับ'
      };
    }
    nextDraft.awaitingConfirm = false;
  }

  // 3. Extract entities from message
  if (/30\s*นาที|500|ครึ่งชั่วโมง/.test(msg)) nextDraft.serviceType = 'online_30';
  else if (/60\s*นาที|900/.test(msg)) nextDraft.serviceType = 'online_60';
  else if (/พิมพ์แชท|พิมแชท|แชท|450|ทางไลน์|คุยไลน์/.test(msg)) nextDraft.serviceType = 'online_chat';
  else if (/คลินิก|เข้าพบ|ตัวต่อตัว|พบหมอ/.test(msg)) nextDraft.serviceType = 'in_clinic';

  if (/รายเก่า|เคยมา/.test(msg)) nextDraft.clientType = 'returning';
  else if (/รายใหม่|ครั้งแรก/.test(msg)) nextDraft.clientType = 'new';

  const parsedDate = parseThaiDateFromText(msg, availability);
  if (parsedDate) {
    const dayObj = availability.find((a) => a.date === parsedDate);
    if (dayObj && dayObj.isClosed) {
      return {
        action: 'none',
        draft: nextDraft,
        replyText: `ขออภัยครับ วันที่ ${dayObj.thaiDate} คลินิกปิดทำการ (${dayObj.reason}) 🙏\n\nวันว่างที่เปิดรับจองใกล้ที่สุด:\n${availLines}\n\nสนใจเลือกเป็นวันไหนดีครับ?`
      };
    }
    nextDraft.date = parsedDate;
  }

  const parsedTime = parseThaiTimeFromText(msg);
  if (parsedTime) {
    if (nextDraft.date) {
      const dayObj = availability.find((a) => a.date === nextDraft.date);
      if (dayObj && !dayObj.availableTimes.includes(parsedTime)) {
        return {
          action: 'none',
          draft: nextDraft,
          replyText:
            `ขออภัยครับ วันที่ ${dayObj.thaiDate} รอบเวลา ${parsedTime} น. ไม่ว่างหรือไม่มีในตารางครับ\n` +
            (dayObj.availableTimes.length > 0
              ? `รอบที่ยังว่างในวันนี้คือ: ${dayObj.availableTimes.join(', ')} น. เลือกรอบไหนดีครับ?`
              : `วันนี้คิวเต็มแล้วครับ วันอื่นที่ยังว่าง:\n${availLines}`)
        };
      }
    }
    nextDraft.time = parsedTime;
  }

  const phoneMatch = msg.match(/(0\d{1,2})[-\s]?(\d{3})[-\s]?(\d{3,4})/);
  if (phoneMatch) {
    nextDraft.phone = `${phoneMatch[1]}${phoneMatch[2]}${phoneMatch[3]}`;
  }

  const lineMatch = msg.match(/(?<!ออน)(?:line\s*(?:id)?|ไอดีไลน์|ไลน์\s*(?:id|ไอดี)?)\s*[:=]?\s*([a-zA-Z0-9._@-]{2,32})/i);
  if (lineMatch && !/^(450|500|900|30|45|60)$/.test(lineMatch[1])) {
    nextDraft.lineId = lineMatch[1];
  } else if (nextDraft.expectedField === 'lineId') {
    if (/ไม่มี|-/.test(msg)) nextDraft.lineId = '-';
    else if (/^[a-zA-Z0-9._@-]{2,32}$/.test(msg)) nextDraft.lineId = msg;
  }

  const nameMatch = msg.match(/(?:ผมชื่อ|หนูชื่อ|ดิฉันชื่อ|ชื่อเล่น|ชื่อ)\s*([ก-๙a-zA-Z]+(?:\s+[ก-๙a-zA-Z]+)?)/);
  if (nameMatch && !/ชื่ออะไร/.test(msg)) {
    nextDraft.name = nameMatch[1].trim();
  } else if (nextDraft.expectedField === 'name' && msg.length >= 2 && msg.length <= 45 && !/\d{4}/.test(msg)) {
    nextDraft.name = msg.replace(/^คุณ\s*/, 'คุณ').trim();
  }

  const notesMatch = msg.match(/(?:เรื่อง|ประเด็น|อาการ|ปรึกษาเรื่อง)\s*[:=]?\s*(.{3,})/);
  if (notesMatch) {
    nextDraft.notes = notesMatch[1].trim();
  } else if (nextDraft.expectedField === 'notes' && msg.length >= 3) {
    nextDraft.notes = msg;
  } else if (!nextDraft.notes && /เครียด|นอนไม่หลับ|ซึมเศร้า|กังวล|เหนื่อย|ความสัมพันธ์|ครอบครัว|อกหัก|ท้อ/.test(msg) && msg.length >= 6) {
    nextDraft.notes = msg;
  }

  // 4. Ask for the next missing required field one by one
  if (!nextDraft.serviceType) {
    nextDraft.expectedField = 'serviceType';
    return {
      action: 'none',
      draft: nextDraft,
      replyText:
        `ยินดีช่วยลงคิวนัดหมายให้ครับ 🌸 กรุณาเลือกรูปแบบบริการที่ต้องการก่อนนะครับ:\n` +
        `1️⃣ พิมพ์ "เข้าคลินิก" — พบพูดคุยที่คลินิก (45 นาที)\n` +
        `2️⃣ พิมพ์ "ออนไลน์ 30 นาที" — ปรึกษาออนไลน์ 30 นาที (${ONLINE_30_PRICE_THB} บาท)\n` +
        `3️⃣ พิมพ์ "ออนไลน์ 60 นาที" — ปรึกษาออนไลน์ 60 นาที (${ONLINE_60_PRICE_THB} บาท)\n` +
        `4️⃣ พิมพ์ "พิมพ์แชทไลน์ 450" — พิมพ์แชท พูดคุยทางไลน์ (${ONLINE_COUNSELING_PRICE_THB} บาท / 1 ชั่วโมง)`
    };
  }

  if (!nextDraft.date) {
    nextDraft.expectedField = 'date';
    const svcText = getServiceInfo(nextDraft.serviceType).label;
    return {
      action: 'none',
      draft: nextDraft,
      replyText:
        `เลือกรูปแบบ: ${svcText} เรียบร้อยครับ\n\n` +
        `🗓️ กรุณาเลือกวันที่สะดวกจากตารางว่างด้านล่างนี้ครับ:\n${availLines || '• แจ้งวันที่รูปแบบ YYYY-MM-DD ได้เลยครับ'}\n\n` +
        `(พิมพ์เช่น "พรุ่งนี้ 18:00" หรือ "วันเสาร์ 09:00")`
    };
  }

  if (!nextDraft.time) {
    nextDraft.expectedField = 'time';
    const dayObj = availability.find((a) => a.date === nextDraft.date);
    const timesHint = dayObj?.availableTimes?.length
      ? `รอบเวลาที่ว่างคือ: ${dayObj.availableTimes.join(', ')} น.`
      : 'รอบเย็น จ.-ศ. (18:00, 19:00 น.) หรือวันเสาร์ (09:00-15:00 น.)';
    return {
      action: 'none',
      draft: nextDraft,
      replyText: `วันที่เลือก: ${formatThaiDate(nextDraft.date)}\n⏱️ สะดวกเป็นรอบเวลาไหนดีครับ? (${timesHint})`
    };
  }

  if (!nextDraft.name) {
    nextDraft.expectedField = 'name';
    return {
      action: 'none',
      draft: nextDraft,
      replyText: `ได้รอบ ${formatThaiDate(nextDraft.date)} เวลา ${nextDraft.time} น. ครับ\n👤 ขอทราบชื่อ หรือชื่อเล่นที่สะดวกให้คลินิกเรียกครับ?`
    };
  }

  if (!nextDraft.phone) {
    nextDraft.expectedField = 'phone';
    return {
      action: 'none',
      draft: nextDraft,
      replyText: `ขอบคุณครับคุณ${nextDraft.name.replace(/^คุณ/, '')} 📞 ขอทราบเบอร์โทรศัพท์ติดต่อ (9-10 หลัก) ครับ?`
    };
  }

  if (!nextDraft.lineId) {
    nextDraft.expectedField = 'lineId';
    return {
      action: 'none',
      draft: nextDraft,
      replyText: `💬 ขอทราบ LINE ID ของคุณสำหรับให้เจ้าหน้าที่ติดต่อยืนยันคิวครับ (หากไม่มี พิมพ์ "ไม่มี" ได้ครับ)`
    };
  }

  if (!nextDraft.notes) {
    nextDraft.expectedField = 'notes';
    return {
      action: 'none',
      draft: nextDraft,
      replyText: `📝 สุดท้ายครับ พอจะแจ้งประเด็นหรือเรื่องที่ต้องการปรึกษาเบื้องต้นสั้นๆ ได้ไหมครับ (เช่น ความเครียดงาน, การนอนหลับ, ความสัมพันธ์)?`
    };
  }

  // If user already included explicit confirmation keyword along with complete details
  if (/ยืนยันจอง|จองเลยครับ|จองเลยค่ะ/.test(msg)) {
    return {
      action: 'create_booking',
      draft: {},
      replyText: 'ข้อมูลครบถ้วน กำลังบันทึกคิวลงระบบ...',
      booking: {
        serviceType: nextDraft.serviceType,
        date: nextDraft.date,
        time: nextDraft.time,
        name: nextDraft.name,
        phone: nextDraft.phone,
        lineId: nextDraft.lineId,
        clientType: nextDraft.clientType || 'new',
        notes: nextDraft.notes
      }
    };
  }

  // Ask user to confirm before writing to database
  nextDraft.expectedField = null;
  nextDraft.awaitingConfirm = true;
  const svcName = getServiceInfo(nextDraft.serviceType).label;

  return {
    action: 'none',
    draft: nextDraft,
    replyText:
      `📋 กรุณาตรวจสอบข้อมูลก่อนบันทึกคิวครับ:\n` +
      `• บริการ: ${svcName}\n` +
      `• วันที่: ${formatThaiDate(nextDraft.date)}\n` +
      `• เวลา: ${nextDraft.time} น.\n` +
      `• ชื่อ: ${nextDraft.name}\n` +
      `• โทร: ${nextDraft.phone} | LINE: ${nextDraft.lineId}\n` +
      `• ประเด็น: ${nextDraft.notes}\n\n` +
      `👉 พิมพ์ **"ยืนยัน"** เพื่อให้ AI ส่งคำขอจองลงตารางเว็บไซต์ (รอเจ้าหน้าที่คลินิกกดยืนยันนัดหมาย) หรือพิมพ์ **"เริ่มใหม่"** เพื่อแก้ไขครับ`
  };
}

/**
 * Mode 1: AI Booking Assistant (LLM first -> Seamless Built-in Thai NLU Engine fallback)
 */
export async function runBookingAssistant({
  userMessage,
  history = [],
  draft = {},
  availability = [],
  displayName,
  oidcToken = '',
  customGeminiKey = ''
}) {
  const todayStr = getBangkokDateStr(0);
  const promptpay = process.env.PROMPTPAY_INFO || 'พร้อมเพย์ 080-479-5449 (จุนใจ คลินิก)';

  if (isGeminiConfigured(oidcToken, customGeminiKey)) {
    const systemInstruction = `คุณคือผู้ช่วยแอดมิน AI ที่อบอุ่น สุภาพ ของ "จุนใจ คลินิก (JuneJai Clinic)" จ.อุตรดิตถ์
วันนี้คือวันที่ ${todayStr}
ผู้รับบริการ: ${displayName || 'ผู้รับบริการ'}

บริการมี 4 รูปแบบ:
1. "in_clinic" — ปรึกษาที่คลินิก (45 นาที) ที่อยู่ 141/1 ม.1 ซ.ประภัสสร ถ.บรมอาสน์ ต.ท่าเสา อ.เมือง จ.อุตรดิตถ์
2. "online_30" — ปรึกษาออนไลน์ 30 นาที ราคา ${ONLINE_30_PRICE_THB} บาท (ชำระผ่าน ${promptpay})
3. "online_60" — ปรึกษาออนไลน์ 60 นาที ราคา ${ONLINE_60_PRICE_THB} บาท (ชำระผ่าน ${promptpay})
4. "online_chat" — พิมพ์แชท พูดคุยทางไลน์ ราคา ${ONLINE_COUNSELING_PRICE_THB} บาท / 1 ชั่วโมง (ชำระผ่าน ${promptpay})

ตารางวันเวลาว่าง 7 วันข้างหน้า (ข้อมูลจริงจากฐานข้อมูล):
${JSON.stringify(availability, null, 2)}

กฎสำคัญ:
1. ช่วยลูกค้าคุยตกลงจองคิว ต้องเก็บข้อมูลให้ครบ: รูปแบบบริการ ("in_clinic", "online_30", "online_60" หรือ "online_chat"), วันที่ว่าง (YYYY-MM-DD), เวลาที่ว่าง (HH:MM), ชื่อลูกค้า, เบอร์โทร (9-10 หลัก), LINE ID, และประเด็นที่ต้องการปรึกษา
2. แจ้งให้ลูกค้าทราบเสมอว่า หลัง AI ลงคิวในระบบแล้ว "เจ้าหน้าที่จะเป็นผู้ตรวจสอบและกดยืนยันนัดหมาย (Confirm) ให้อีกครั้ง"
3. เมื่อข้อมูลครบและลูกค้าตกลงยืนยันแล้ว ให้ส่ง action = "create_booking"

ตอบกลับเป็น JSON เท่านั้น:
{
  "replyText": "ข้อความตอบกลับภาษาไทย",
  "action": "none" หรือ "create_booking",
  "booking": {
    "serviceType": "in_clinic" หรือ "online_30" หรือ "online_60" หรือ "online_chat",
    "date": "YYYY-MM-DD",
    "time": "HH:MM",
    "name": "ชื่อลูกค้า",
    "phone": "เบอร์โทร",
    "lineId": "LINE ID",
    "clientType": "new" หรือ "returning",
    "notes": "ประเด็นที่ปรึกษา"
  }
}`;

    const raw = await callAiModel({
      systemInstruction,
      history,
      userMessage,
      jsonMode: true,
      oidcToken,
      customGeminiKey
    });

    if (raw) {
      try {
        const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
        const parsed = JSON.parse(cleaned);
        return {
          action: parsed.action === 'create_booking' ? 'create_booking' : 'none',
          replyText: parsed.replyText || 'ยินดีให้บริการครับ',
          booking: parsed.booking || null,
          draft: {}
        };
      } catch (err) {
        console.error('[AI] JSON parse fallback to built-in Thai engine:', err);
      }
    }
  }

  // Built-in Stateful Multi-Turn Thai Conversational Booking Engine (100% functional without external keys!)
  return runSmartThaiBookingEngine({ userMessage, draft, availability });
}

// ============================================================================
// Built-in Empathetic Thai Counseling Engine (Zero-Key Fallback)
// ============================================================================

function buildEmpatheticThaiReply(userMessage, history = [], remainingMinutes = 60, displayName = 'คุณ') {
  const nameClean = displayName ? `คุณ${String(displayName).replace(/^คุณ/, '')}` : 'คุณ';
  const turnCount = Math.floor(history.length / 2);

  if (/งาน|เหนื่อย|หัวหน้า|ออฟฟิศ|ภาระ|กดดัน|burnout/i.test(userMessage)) {
    const variants = [
      `รับรู้ได้ถึงความเหนื่อยล้าที่${nameClean}ต้องแบกรับจากเรื่องงานเลยนะครับ 🌸 การต้องเผชิญแรงกดดันต่อเนื่องคงทำให้สูญเสียพลังใจไปไม่น้อย ช่วงนี้เรื่องไหนในงานที่ทำให้รู้สึกหนักอึ้งที่สุดเมื่อคิดถึงครับ?`,
      `เข้าใจเลยครับว่าเวลาภาระงานถาโถมเข้ามา มันทำให้เราแทบไม่มีพื้นที่พักหายใจเลย ${nameClean}ได้มีช่วงเวลาสั้นๆ ในแต่ละวันที่ได้วางเรื่องงานลงบ้างไหมครับ หรือมันยังวนเข้ามาในความคิดตลอด?`
    ];
    return variants[turnCount % variants.length];
  }

  if (/นอนไม่หลับ|หลับยาก|ตื่นกลางดึก|เพลีย|พักผ่อน/.test(userMessage)) {
    return `การนอนไม่หลับต่อเนื่องส่งผลทั้งร่างกายและอารมณ์มากเลยนะครับ 🌸 ปกติช่วงก่อนนอนที่${nameClean}ข่มตาหลับได้ยาก มักจะมีเรื่องกังวลใจเรื่องไหนผุดขึ้นมาบ่อยๆ หรือมีอาการตึงเครียดทางร่างกายร่วมด้วยไหมครับ?`;
  }

  if (/แฟน|ครอบครัว|พ่อ|แม่|เพื่อน|ทะเลาะ|ความสัมพันธ์|เหงา|โดดเดี่ยว/.test(userMessage)) {
    return `เรื่องความสัมพันธ์กับคนใกล้ชิดมักกระทบความรู้สึกของเราได้ลึกซึ้งมากนะครับ 🌸 ขอบคุณที่ไว้ใจเล่าให้ฟังนะ ในเหตุการณ์นั้น อะไรคือสิ่งที่${nameClean}อยากให้อีกฝ่ายเข้าใจคุณมากที่สุดครับ?`;
  }

  if (/เศร้า|ร้องไห้|ท้อ|หมดหวัง|ดิ่ง|เสียใจ/.test(userMessage)) {
    return `ไม่เป็นไรเลยนะครับถ้าตอนนี้จะรู้สึกท้อหรืออยากร้องไห้ออกมา พื้นที่ตรงนี้ปลอดภัยสำหรับความรู้สึกของ${nameClean}เสมอนะครับ 🌸 ความรู้สึกเศร้านี้เกิดขึ้นมานานแค่ไหนแล้ว พอจะเล่าจุดเริ่มต้นให้ผมรับฟังได้ไหมครับ?`;
  }

  const generalReplies = [
    `ขอบคุณที่แบ่งปันเรื่องนี้ให้ผมฟังนะครับ${nameClean} 🌸 ผมรับฟังอยู่อย่างตั้งใจเลย พอจะขยายความเพิ่มเติมอีกนิดได้ไหมครับว่าเหตุการณ์นี้ส่งผลกับความรู้สึกของคุณในแต่ละวันอย่างไรบ้าง?`,
    `เข้าใจความรู้สึกของ${nameClean}เลยครับ การได้ค่อยๆ พิมพ์ระบายสิ่งที่อัดอั้นอยู่ในใจออกมาจะช่วยให้เราเห็นภาพความคิดชัดขึ้นนะครับ ตอนนี้ความกังวลข้อไหนที่คุณอยากคลี่คลายเป็นอันดับแรกครับ?`,
    `สิ่งที่${nameClean}เผชิญอยู่ไม่ง่ายเลยนะครับ ขอบคุณที่อดทนและพาตัวเองมาพูดคุยในวันนี้ (เหลือเวลาในรอบปรึกษาประมาณ ${remainingMinutes} นาที) มีมุมไหนที่ยังไม่เคยได้เล่าให้ใครฟังและอยากระบายออกมาไหมครับ?`
  ];
  return generalReplies[turnCount % generalReplies.length];
}

/**
 * Mode 2: Active 1-Hour Online Counseling Session (450 THB / 1 hr)
 */
export async function runOnlineCounseling({
  userMessage,
  history = [],
  remainingMinutes = 60,
  displayName,
  oidcToken = '',
  customGeminiKey = ''
}) {
  const crisisKeywords = ['ฆ่าตัวตาย', 'ไม่อยากอยู่แล้ว', 'อยากตาย', 'ทำร้ายตัวเอง', 'กรีดแขน', 'จบชีวิต'];
  const isCrisis = crisisKeywords.some((kw) => userMessage.includes(kw));

  if (isCrisis) {
    return (
      `ผมรับรู้ได้ว่าตอนนี้คุณกำลังแบกรับความเจ็บปวดอย่างมากนะครับ และความปลอดภัยของคุณสำคัญที่สุด 🌸\n\n` +
      `หากตอนนี้รู้สึกไม่ปลอดภัยหรือกำลังคิดทำร้ายตัวเอง ขอให้ติดต่อผู้เชี่ยวชาญเร่งด่วนทันทีครับ:\n` +
      `• สายด่วนสุขภาพจิต กรมสุขภาพจิต: โทร 1323 (ฟรี 24 ชม.)\n` +
      `• สมาคมสะมาริตันส์แห่งประเทศไทย: โทร 02-113-6789\n` +
      `• หรือโทรสายตรง จุนใจ คลินิก: 080-479-5449\n\n` +
      `คุณไม่ได้อยู่คนเดียวนะครับ หากสะดวกสามารถบอกผมได้เลยว่าตอนนี้มีคนใกล้ชิดอยู่ด้วยไหมครับ`
    );
  }

  if (isGeminiConfigured(oidcToken, customGeminiKey)) {
    const timeNote =
      remainingMinutes <= 10
        ? `หมายเหตุ: เหลือเวลาในรอบปรึกษา 1 ชม. อีกประมาณ ${remainingMinutes} นาที ให้ค่อยๆ สรุปประเด็นและให้กำลังใจอย่างนุ่มนวล`
        : `เวลาที่เหลือในรอบปรึกษา 1 ชม.: ประมาณ ${remainingMinutes} นาที`;

    const systemInstruction = `คุณคือผู้ช่วยรับฟังและให้คำปรึกษาสุขภาพใจออนไลน์ของ "จุนใจ คลินิก (JuneJai Clinic)"
ผู้รับบริการชื่อ: ${displayName || 'คุณ'}
${timeNote}

แนวทางการสนทนา:
1. รับฟังด้วยความเข้าอกเข้าใจ ไม่ตัดสิน สะท้อนความรู้สึกของผู้พูดอย่างอบอุ่น
2. ตอบด้วยภาษาไทยที่นุ่มนวล กระชับ อ่านง่าย
3. ให้คำแนะนำเชิงจิตวิทยาที่ปฏิบัติได้จริงทีละขั้น หรือถามคำถามปลายเปิดเพื่อช่วยคลี่คลายความกังวล
4. ห้ามวินิจฉัยโรคทางจิตเวช และห้ามสั่งจ่ายยา`;

    const llmReply = await callAiModel({
      systemInstruction,
      history,
      userMessage,
      jsonMode: false,
      oidcToken,
      customGeminiKey
    });
    if (llmReply) return llmReply;
  }

  return buildEmpatheticThaiReply(userMessage, history, remainingMinutes, displayName);
}

// ============================================================================
// Phase 3: AI Case Summary Generator for Doctor / Staff in Admin Portal
// ============================================================================

export function buildDeterministicCaseSummary(appointment, chatHistory = []) {
  const userMsgs = chatHistory.filter((m) => m.role === 'user').map((m) => m.text);
  const combinedText = `${appointment.notes || ''} ${userMsgs.join(' ')}`;

  const categories = [];
  if (/งาน|หัวหน้า|ออฟฟิศ|เหนื่อย|กดดัน|burnout|เรียน/i.test(combinedText)) {
    categories.push('ความเครียดจากภาระงาน/การเรียน (Work & Burnout)');
  }
  if (/นอนไม่หลับ|หลับยาก|ตื่น|เพลีย|ฝันร้าย/.test(combinedText)) {
    categories.push('ปัญหาสุขอนามัยการนอนหลับ (Sleep Disturbance)');
  }
  if (/แฟน|ครอบครัว|พ่อ|แม่|สามี|ภรรยา|เพื่อน|ความสัมพันธ์|ทะเลาะ/.test(combinedText)) {
    categories.push('ความสัมพันธ์และครอบครัว (Interpersonal / Family)');
  }
  if (/เศร้า|ซึม|ร้องไห้|ท้อ|หมดหวัง|ดิ่ง|สูญเสีย/.test(combinedText)) {
    categories.push('ภาวะอารมณ์เศร้า/ความสูญเสีย (Mood & Grief)');
  }
  if (/กังวล|กลัว|แพนิก|ใจสั่น|คิดมาก/.test(combinedText)) {
    categories.push('ความวิตกกังวลและคิดวนซ้ำ (Anxiety)');
  }
  if (categories.length === 0) {
    categories.push('ปรึกษาสุขภาพใจและการปรับตัวทั่วไป (General Counseling)');
  }

  const crisisKeywords = ['ฆ่าตัวตาย', 'ไม่อยากอยู่แล้ว', 'อยากตาย', 'ทำร้ายตัวเอง', 'กรีดแขน', 'จบชีวิต'];
  const hasCrisis = crisisKeywords.some((kw) => combinedText.includes(kw));

  const riskLevel = hasCrisis
    ? '🔴 เฝ้าระวังสูง (พบข้อความเสี่ยงต่อการทำร้ายตนเอง — ควรให้ผู้เชี่ยวชาญติดต่อกลับโดยเร็ว)'
    : userMsgs.length >= 4
    ? '🟡 ปานกลาง (ผู้รับบริการต้องการพื้นที่ระบายและแนวทางจัดการอารมณ์ต่อเนื่อง)'
    : '🟢 ปกติ / เบื้องต้น (ติดตามตามเวลานัดหมาย)';

  const keyPoints = [
    `• หมวดหมู่ประเด็นหลัก: ${categories.join(', ')}`,
    `• ระดับความเร่งด่วน: ${riskLevel}`,
    `• ประเด็นที่แจ้งตอนจอง: "${appointment.notes || '-'}"`
  ];

  if (userMsgs.length > 0) {
    const snippets = userMsgs.slice(-3).map((t) => `"${t.slice(0, 90)}${t.length > 90 ? '...' : ''}"`);
    keyPoints.push(`• ข้อความสำคัญจากการสนทนา (${userMsgs.length} ข้อความ): ${snippets.join(' / ')}`);
  }

  keyPoints.push(
    `• ข้อเสนอแนะสำหรับเจ้าหน้าที่/คุณหมอ: ${
      hasCrisis
        ? 'ประเมินความปลอดภัยเป็นลำดับแรกและประสานนัดพบโดยเร็ว'
        : 'เปิดบทสนทนาด้วยการรับฟังประเด็นข้างต้น สำรวจปัจจัยกระตุ้น และร่วมวางแผนดูแลใจระยะสั้น'
    }`
  );

  return keyPoints.join('\n');
}

export async function generateCaseSummary({ appointment, chatHistory = [], oidcToken = '', customGeminiKey = '' }) {
  if (isGeminiConfigured(oidcToken, customGeminiKey)) {
    const systemInstruction = `คุณคือผู้ช่วยสรุปเคสทางจิตวิทยาสำหรับคุณหมอและเจ้าหน้าที่ของ "จุนใจ คลินิก"
จงสรุปประเด็นสำคัญของผู้รับบริการแบบกระชับ เป็นหัวข้อย่อย 4 ข้อ (ภาษาไทย):
1. หมวดหมู่ปัญหาหลัก
2. สรุปอาการ/ความกังวลสำคัญจากข้อมูลจองและบทสนทนา
3. ระดับความเร่งด่วน/สัญญาณเฝ้าระวัง
4. แนวทางเตรียมตัวก่อนให้คำปรึกษาสำหรับคุณหมอ
(ห้ามวินิจฉัยโรคฟันธง และไม่เขียนยาวเกิน 12 บรรทัด)`;

    const userTranscript = chatHistory
      .map((m) => `${m.role === 'user' ? 'ผู้รับบริการ' : 'ผู้ช่วยรับฟัง'}: ${m.text}`)
      .join('\n');

    const prompt =
      `ข้อมูลนัดหมาย: ${appointment.name} (${appointment.clientType === 'new' ? 'รายใหม่' : 'รายเก่า'})\n` +
      `บริการ: ${getServiceInfo(appointment.serviceType).label}\n` +
      `ประเด็นตอนจอง: ${appointment.notes || '-'}\n` +
      (userTranscript ? `บทสนทนาในห้องปรึกษา:\n${userTranscript}` : '');

    const llmSummary = await callAiModel({
      systemInstruction,
      history: [],
      userMessage: prompt,
      jsonMode: false,
      oidcToken,
      customGeminiKey
    });

    if (llmSummary) return llmSummary.trim();
  }

  return buildDeterministicCaseSummary(appointment, chatHistory);
}
