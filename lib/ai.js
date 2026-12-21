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
  getOperatingRules,
  getBangkokDateStr,
  formatThaiDate
} from './schedule.js';

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-2.5-flash', 'gemini-3.8-flash'];
const DEFAULT_GATEWAY_MODEL = 'google/gemini-2.5-flash';

const CLINIC_PHONE_DISPLAY = '080-479-5449';
const CLINIC_LINE_ID = 'junejaiclinic';
const CLINIC_LINE_URL = 'https://line.me/R/ti/p/~junejaiclinic';
const CLINIC_ADDRESS =
  '141/1 ม.1 ซอย ประภัสสร ถ.บรมอาสน์ ต.ท่าเสา อ.เมือง จ.อุตรดิตถ์ 53000';
const CLINIC_GOOGLE_MAPS_URL =
  'https://www.google.com/maps/place/%E0%B8%88%E0%B8%B8%E0%B8%99%E0%B9%83%E0%B8%88+%E0%B8%84%E0%B8%A5%E0%B8%B4%E0%B8%99%E0%B8%B4%E0%B8%81+-+JuneJai+Clinic/@17.6072577,100.0721507,18.28z/data=!4m6!3m5!1s0x30df2f00252bc4fb:0xa65bf06faf611ae!8m2!3d17.6072954!4d100.0730054!16s%2Fg%2F11ydqsk42b?authuser=0&entry=ttu&g_ep=EgoyMDI2MTAyMC4wIKXMDSoASAFQAw%3D%3D';

const CRISIS_KEYWORDS = [
  'ฆ่าตัวตาย',
  'ไม่อยากอยู่แล้ว',
  'ไม่อยากมีชีวิต',
  'อยากตาย',
  'ทำร้ายตัวเอง',
  'กรีดแขน',
  'จบชีวิต'
];

export function isCrisisText(text = '') {
  const s = String(text || '');
  return CRISIS_KEYWORDS.some((kw) => s.includes(kw));
}

export function buildCrisisSafetyReply() {
  return (
    `ผมรับรู้ได้ว่าตอนนี้คุณกำลังแบกรับความเจ็บปวดอย่างมากนะครับ และความปลอดภัยของคุณสำคัญที่สุด 🌸\n\n` +
    `หากตอนนี้รู้สึกไม่ปลอดภัยหรือมีความคิดอยากทำร้ายตัวเอง ขอให้ติดต่อผู้เชี่ยวชาญเร่งด่วนทันทีครับ:\n` +
    `• 🆘 สายด่วนสุขภาพจิต กรมสุขภาพจิต: โทร 1323 (ฟรี ตลอด 24 ชั่วโมง)\n` +
    `• 💬 สมาคมสะมาริตันส์แห่งประเทศไทย: โทร 02-113-6789\n` +
    `• 📞 โทรสายตรง จุนใจ คลินิก: ${CLINIC_PHONE_DISPLAY}\n\n` +
    `คุณไม่ได้อยู่ลำพังนะครับ หากมีคนใกล้ชิดอยู่ใกล้ๆ ขอให้อยู่ร่วมกับเขาก่อนในตอนนี้ครับ`
  );
}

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
  const preferredModel = rawModel.replace(/^google\//, '');
  const candidateModels = [...new Set([...GEMINI_FALLBACK_MODELS, preferredModel])];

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

  for (const model of candidateModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000)
      });

      if (!res.ok) {
        const errText = await res.text();
        console.error(`[Gemini Direct] API Error (${model} -> ${res.status}):`, errText);
        // Retry with next fallback model on high-demand / rate-limit / retired model
        if (res.status === 503 || res.status === 429 || res.status === 404 || res.status >= 500) {
          continue;
        }
        return null;
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
      if (text) return text;
    } catch (err) {
      console.error(`[Gemini Direct] Network error (${model}):`, err);
    }
  }
  return null;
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
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000)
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
  'มกราคม': 1, 'มกรา': 1, 'ม.ค.': 1, 'มค': 1,
  'กุมภาพันธ์': 2, 'กุมภา': 2, 'ก.พ.': 2, 'กพ': 2,
  'มีนาคม': 3, 'มีนา': 3, 'มี.ค.': 3, 'มีค': 3,
  'เมษายน': 4, 'เมษา': 4, 'เม.ย.': 4, 'เมย': 4,
  'พฤษภาคม': 5, 'พฤษภา': 5, 'พ.ค.': 5, 'พค': 5,
  'มิถุนายน': 6, 'มิถุนา': 6, 'มิ.ย.': 6, 'มิย': 6,
  'กรกฎาคม': 7, 'กรกฎา': 7, 'ก.ค.': 7, 'กค': 7,
  'สิงหาคม': 8, 'สิงหา': 8, 'ส.ค.': 8, 'สค': 8,
  'กันยายน': 9, 'กันยา': 9, 'ก.ย.': 9, 'กย': 9,
  'ตุลาคม': 10, 'ตุลา': 10, 'ต.ค.': 10, 'ตค': 10,
  'พฤศจิกายน': 11, 'พฤศจิกา': 11, 'พ.ย.': 11, 'พย': 11,
  'ธันวาคม': 12, 'ธันวา': 12, 'ธ.ค.': 12, 'ธค': 12
};

// Restrict optional year after Thai month so hours/durations (18:00, 30 นาที, 45 นาที) are NEVER swallowed as years
const THAI_YEAR_CAPTURE_SRC =
  '(?:\\s*(?:พ\\.?ศ\\.?\\s*|ค\\.?ศ\\.?\\s*)?(25\\d{2}|20\\d{2}|(?:6[7-9]|7\\d|2[4-9]))(?!\\s*(?:[:.]\\d|น\\.?|นาฬิกา|นาที|บาท|฿|โมง|ทุ่ม)))?';

export function stripChatMarkdown(text = '') {
  return String(text || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

function addDaysToIsoDate(isoDateStr, offsetDays = 0) {
  const [y, m, d] = isoDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const ry = dt.getUTCFullYear();
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

function isValidCalendarDate(y, m, d) {
  if (y < 2024 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
}

function normalizeYearNumber(rawYear, baseYear) {
  if (!rawYear) return baseYear;
  let y = Number(rawYear);
  if (!Number.isFinite(y)) return baseYear;
  if (y >= 2400) return y - 543;
  if (y < 100) return y >= 55 ? 2500 + y - 543 : 2000 + y;
  return y;
}

export function parseThaiTimeFromText(text) {
  let clean = String(text || '')
    .replace(/\s+/g, ' ')
    // Strip ISO & slash dates, phone numbers, durations, and prices so digits don't collide with hours
    .replace(/(?<!\d)2\d{3}-\d{1,2}-\d{1,2}(?!\d)/g, ' ')
    .replace(/(?<!\d)\d{1,2}\/\d{1,2}(?:\/(?:25\d{2}|20\d{2}|6[7-9]|7\d|2[4-9]))?(?!\d)/g, ' ')
    .replace(/0\d{1,2}[-\s]?\d{3}[-\s]?\d{3,4}/g, ' ')
    .replace(/(?<!\d)(?:30|45|60)\s*นาที/g, ' ')
    .replace(/(?<!\d)(?:450|500|900)\s*(?:บาท|฿)?/g, ' ')
    .replace(/1\s*(?:ชั่วโมง|ชม\.?)/g, ' ')
    .replace(/วันที่\s*\d{1,2}/g, ' ');

  const sortedMonthKeys = Object.keys(THAI_MONTH_MAP).sort((a, b) => b.length - a.length);
  for (const mKey of sortedMonthKeys) {
    const escaped = mKey.replace(/\./g, '\\.');
    clean = clean.replace(new RegExp(`(?<!\\d)\\d{1,2}\\s*${escaped}${THAI_YEAR_CAPTURE_SRC}`, 'g'), ' ');
  }

  // Explicit HH:MM or HH.MM (no \b so Thai characters directly adjacent to digits work 100%)
  const explicit = clean.match(/(?<!\d)(0?[89]|1[0-9]|20)[:.](00|30|45)(?!\d)/);
  if (explicit) {
    const hh = String(Number(explicit[1])).padStart(2, '0');
    const mm = explicit[2];
    return mm === '00' ? `${hh}:00` : `${hh}:${mm}`;
  }

  if (/(?<!\d)6\s*โมง(?:\s*เย็น)?|หกโมง(?:\s*เย็น)?|(?<!\d)18\s*(?:น\.?|นาฬิกา|โมง)(?!\d)/.test(clean)) return '18:00';
  if (/(?<!\d)1\s*ทุ่ม|หนึ่งทุ่ม|ทุ่มนึง|ทุ่มหนึ่ง|ทุ่มตรง|(?<!\d)19\s*(?:น\.?|นาฬิกา|โมง)(?!\d)|^\s*ทุ่ม(?:\s*(?:ครับ|ค่ะ|จ้า))?\s*$/.test(clean)) return '19:00';
  if (/(?<!\d)2\s*ทุ่ม|สองทุ่ม|(?<!\d)20\s*(?:น\.?|นาฬิกา|โมง)(?!\d)/.test(clean)) return '20:00';
  // Morning Thai idioms ("3 โมงเช้า" = 09:00, "4 โมงเช้า" = 10:00, "5 โมงเช้า" = 11:00) checked BEFORE afternoon!
  if (/(?<!\d)3\s*โมงเช้า|สามโมงเช้า|(?<!\d)0?9\s*(?:โมง(?:\s*เช้า)?|น\.?|นาฬิกา)(?!\d)|เก้าโมง(?:\s*เช้า)?/.test(clean)) return '09:00';
  if (/(?<!\d)4\s*โมงเช้า|สี่โมงเช้า|(?<!\d)10\s*(?:โมง(?:\s*เช้า)?|น\.?|นาฬิกา)(?!\d)|สิบโมง(?:\s*เช้า)?/.test(clean)) return '10:00';
  if (/(?<!\d)5\s*โมงเช้า|ห้าโมงเช้า|(?<!\d)11\s*(?:โมง(?:\s*เช้า)?|น\.?|นาฬิกา)(?!\d)|สิบเอ็ดโมง/.test(clean)) return '11:00';
  if (/เที่ยง|(?<!\d)12\s*(?:โมง|น\.?|นาฬิกา)(?!\d)/.test(clean)) return '12:00';
  if (/บ่ายโมง|บ่าย\s*1(?!\d)|บ่ายหนึ่ง|(?<!\d)13\s*(?:น\.?|นาฬิกา|โมง)(?!\d)/.test(clean)) return '13:00';
  if (/บ่าย\s*2(?!\d)|บ่ายสอง|(?<!\d)2\s*โมงเย็น|(?<!\d)14\s*(?:น\.?|นาฬิกา|โมง)(?!\d)/.test(clean)) return '14:00';
  if (/บ่าย\s*3(?!\d)|บ่ายสาม|(?<!\d)3\s*โมงเย็น|(?<!\d)15\s*(?:น\.?|นาฬิกา|โมง)(?!\d)/.test(clean)) return '15:00';
  if (/บ่าย\s*4(?!\d)|(?<!\d)4\s*โมงเย็น|สี่โมงเย็น|(?<!\d)16\s*(?:น\.?|นาฬิกา|โมง)(?!\d)/.test(clean)) return '16:00';
  if (/(?<!\d)5\s*โมงเย็น|ห้าโมงเย็น|(?<!\d)17\s*(?:น\.?|นาฬิกา|โมง)(?!\d)/.test(clean)) return '17:00';
  return null;
}

export function parseThaiDateFromText(text, availability = []) {
  const s = String(text || '');
  const baseDateStr = availability[0]?.date || getBangkokDateStr(0);
  const [baseYear, baseMonth, baseDay] = baseDateStr.split('-').map(Number);

  // 1. YYYY-MM-DD (supports CE 202x and BE 256x)
  const iso = s.match(/(?<!\d)(2\d{3})-(\d{1,2})-(\d{1,2})(?!\d)/);
  if (iso) {
    const yr = normalizeYearNumber(iso[1], baseYear);
    const mo = Number(iso[2]);
    const da = Number(iso[3]);
    if (isValidCalendarDate(yr, mo, da)) {
      return `${yr}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
    }
  }

  // 2. Relative Thai days: วันนี้ / พรุ่งนี้ / มะรืน
  if (s.includes('มะรืน')) return addDaysToIsoDate(baseDateStr, 2);
  if (s.includes('พรุ่งนี้')) return addDaysToIsoDate(baseDateStr, 1);
  if (s.includes('วันนี้')) return baseDateStr;

  // 3. DD/MM/YYYY or DD/MM
  const slash = s.match(/(?<!\d|[a-zA-Z:/])(\d{1,2})\/(\d{1,2})(?:\/(25\d{2}|20\d{2}|6[7-9]|7\d|2[4-9]))?(?!\d|\/)/);
  if (slash && !/(?:บ้านเลขที่|หมู่\s*\d|ม\.\d)/.test(s)) {
    const da = Number(slash[1]);
    const mo = Number(slash[2]);
    const yr = normalizeYearNumber(slash[3], baseYear);
    if (isValidCalendarDate(yr, mo, da)) {
      let candidate = `${yr}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
      // If year omitted and month is across New Year boundary (e.g. Jan/Feb typed in Nov/Dec), roll to next year
      if (!slash[3] && candidate < baseDateStr && baseMonth - mo >= 3 && isValidCalendarDate(yr + 1, mo, da)) {
        candidate = `${yr + 1}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
      }
      return candidate;
    }
  }

  // 4. Day + Thai month (+ strict optional year), e.g. "25 ธ.ค.", "25 ธ.ค. 18:00", "25 ธ.ค. 30 นาที", "20 ธันวาคม 2569"
  const sortedMonths = Object.entries(THAI_MONTH_MAP).sort((a, b) => b[0].length - a[0].length);
  for (const [mKey, mNum] of sortedMonths) {
    const escaped = mKey.replace(/\./g, '\\.');
    const re = new RegExp(`(?<!\\d)(\\d{1,2})\\s*${escaped}${THAI_YEAR_CAPTURE_SRC}`);
    const m = s.match(re);
    if (m) {
      const da = Number(m[1]);
      const yr = normalizeYearNumber(m[2], baseYear);
      if (isValidCalendarDate(yr, mNum, da)) {
        let candidate = `${yr}-${String(mNum).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
        if (!m[2] && candidate < baseDateStr && baseMonth - mNum >= 3 && isValidCalendarDate(yr + 1, mNum, da)) {
          candidate = `${yr + 1}-${String(mNum).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
        }
        return candidate;
      }
    }
  }

  // 5. "วันที่ 25" (day of current/next month without month name)
  const dayOnly = s.match(/วันที่\s*(\d{1,2})(?!\s*[\/.\d])/);
  if (dayOnly) {
    const da = Number(dayOnly[1]);
    let yr = baseYear;
    let mo = baseMonth;
    if (da < baseDay) {
      mo += 1;
      if (mo > 12) {
        mo = 1;
        yr += 1;
      }
    }
    if (isValidCalendarDate(yr, mo, da)) {
      return `${yr}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
    }
  }

  // 6. Day of week name against upcoming 7 days
  const weekdayPatterns = [
    { dow: 1, thaiLabel: 'วันจันทร์', re: /วันจันทร์|จันทร์/ },
    { dow: 2, thaiLabel: 'วันอังคาร', re: /วันอังคาร|อังคาร/ },
    { dow: 3, thaiLabel: 'วันพุธ', re: /วันพุธ|พุธ/ },
    { dow: 4, thaiLabel: 'วันพฤหัสบดี', re: /วันพฤหัสบดี|วันพฤหัส|พฤหัสบดี|พฤหัส/ },
    { dow: 5, thaiLabel: 'วันศุกร์', re: /วันศุกร์|ศุกร์/ },
    { dow: 6, thaiLabel: 'วันเสาร์', re: /วันเสาร์|เสาร์/ },
    // Guard bare "อาทิตย์" so "2 อาทิตย์" or "อาทิตย์หน้า" (weeks) isn't misread as Sunday
    { dow: 0, thaiLabel: 'วันอาทิตย์', re: /วันอาทิตย์|อาทิตย์นี้|^\s*อาทิตย์(?:\s*(?:ครับ|ค่ะ))?\s*$/ }
  ];

  for (const wp of weekdayPatterns) {
    if (wp.re.test(s)) {
      const matched = availability.find((a) => a.thaiDate && a.thaiDate.includes(wp.thaiLabel));
      if (matched) return matched.date;

      const [by, bm, bd] = baseDateStr.split('-').map(Number);
      const baseDow = new Date(Date.UTC(by, bm - 1, bd)).getUTCDay();
      const diff = (wp.dow - baseDow + 7) % 7;
      return addDaysToIsoDate(baseDateStr, diff);
    }
  }

  return null;
}

function buildDraftResumeHint(draft = {}) {
  if (!draft || (!draft.serviceType && !draft.date && !draft.expectedField && !draft.awaitingConfirm)) {
    return `\n\nสนใจจองคิวรูปแบบไหน หรือสอบถามเพิ่มเติม พิมพ์บอกได้เลยนะครับ 🌸`;
  }
  if (draft.awaitingConfirm) {
    return `\n\n💡 ข้อมูลคำขอจองของคุณยังอยู่ครบครับ หากพร้อมแล้วพิมพ์ "ยืนยัน" เพื่อบันทึกคิว (หรือพิมพ์ "เริ่มใหม่" เพื่อแก้ไข) ได้เลยครับ`;
  }
  const fieldPrompts = {
    serviceType: 'เลือกรูปแบบบริการ (เช่น "เข้าคลินิก", "ออนไลน์ 30 นาที", "ออนไลน์ 60 นาที" หรือ "พิมพ์แชทไลน์")',
    date: 'แจ้งวันที่สะดวกนัดหมาย',
    time: 'แจ้งรอบเวลาที่สะดวก',
    name: 'แจ้งชื่อหรือชื่อเล่นของคุณ',
    phone: 'แจ้งเบอร์โทรศัพท์ติดต่อ (9-10 หลัก)',
    lineId: 'แจ้ง LINE ID ของคุณ (หรือพิมพ์ "ไม่มี")',
    notes: 'แจ้งประเด็นที่ต้องการปรึกษาเบื้องต้น'
  };
  const nextStep = fieldPrompts[draft.expectedField] || 'พิมพ์ข้อมูลการจองต่อ';
  return `\n\n💡 หากต้องการจองคิวต่อจากเดิม สามารถ${nextStep}ได้เลยครับ (ข้อมูลเดิมยังเก็บไว้ให้ครับ)`;
}

function isValidLineIdCandidate(candidate) {
  if (!candidate || typeof candidate !== 'string') return false;
  if (!/^[a-zA-Z0-9._@-]{2,32}$/.test(candidate)) return false;
  if (/^(?:450|500|900|30|45|60|id|oa|official|junejaiclinic|none|null)$/i.test(candidate)) return false;
  // Reject 1-4 digit numbers (hours, durations, prices, years), times (18.00), and dates (2026-12-22)
  if (/^\d{1,4}$/.test(candidate)) return false;
  if (/^\d{1,2}[:.]\d{2}$/.test(candidate)) return false;
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(candidate) || /^\d{1,2}-\d{1,2}-\d{2,4}$/.test(candidate)) return false;
  return true;
}

export function detectCustomerLineId(msg) {
  const s = String(msg || '');
  // 1. Explicit "line id" / "ไอดีไลน์" / "ไลน์ id" (keeping (?<!ออน))
  const explicitMatch = s.match(
    /(?<!ออน|ขอ\s*|ถาม\s*)(?:line\s*id|id\s*line|ไอดีไลน์|ไลน์\s*(?:id|ไอดี))\s*[:=]?\s*([a-zA-Z0-9._@-]{2,32})/i
  );
  if (explicitMatch && isValidLineIdCandidate(explicitMatch[1])) {
    return explicitMatch[1];
  }

  // 2. Short "line <id>" or "ไลน์ <id>" — strictly exclude "พิมพ์แชทไลน์", "แชทไลน์", "คุยไลน์", "ทางไลน์", "ออนไลน์"
  const shortMatch = s.match(
    /(?<!ออน|พิมพ์แชท|พิมแชท|แชท|คุย|ทาง|แอด|ขอ|ทัก|ติดต่อ|ส่ง|เข้า)(?:(?<![a-zA-Z])line(?![a-zA-Z])|ไลน์)\s*[:=]?\s*([a-zA-Z0-9._@-]{2,32})/i
  );
  if (shortMatch && isValidLineIdCandidate(shortMatch[1])) {
    return shortMatch[1];
  }

  return null;
}

const NAME_STOP_PREFIX_RE =
  /^(?:เบอร์|โทร|ไลน์|line|ไอดี|id|เรื่อง|ประเด็น|อาการ|ปรึกษา|จอง|นัด|ต้องการ|อยาก|วัน|พรุ่งนี้|วันนี้|มะรืน|จันทร์|อังคาร|พุธ|พฤหัส|ศุกร์|เสาร์|อาทิตย์|เวลา|รอบ|ตอน|บ่าย|ทุ่ม|ออนไลน์|คลินิก|เข้าคลินิก|เข้าพบ|พิมพ์แชท|พิมแชท|แชท|รายใหม่|รายเก่า|ครับ|ค่ะ|คับ|คะ|จ้า|นะ)/i;

function cleanNameToken(tok = '') {
  let t = String(tok || '').trim();
  // Strip glued trailing field labels (e.g. "สมชายเบอร์", "สมชายโทร", "สมชายไลน์") or polite particles without \b
  const strippedField = t.replace(/(?:เบอร์โทร|เบอร์|โทรศัพท์|โทร|ไอดีไลน์|ไลน์)$/, '');
  if (strippedField.length >= 2) t = strippedField;
  const strippedPolite = t.replace(/(?:นะครับ|นะคะ|นะคับ|ครับ|ค่ะ|คับ|จ้า|นะ)$/, '');
  if (strippedPolite.length >= 2) t = strippedPolite;
  return t.trim();
}

export function extractCustomerName(msg, expectedField = null) {
  const s = String(msg || '').trim();
  if (!s || /ชื่ออะไร/.test(s)) return null;

  const prefixMatch = s.match(/(?:ผมชื่{1,2}อ|หนูชื่{1,2}อ|ดิฉันชื่{1,2}อ|ชื่{1,2}อเล่น|ชื่{1,2}อ)\s*(?:คุณ\s*)?([ก-๙a-zA-Z]{2,30})(?:\s+([ก-๙a-zA-Z]{2,30}))?/);
  if (prefixMatch) {
    const rawFirst = prefixMatch[1];
    if (NAME_STOP_PREFIX_RE.test(rawFirst) || /^(?:อะไร|ไร|คลินิก|หมอ)$/i.test(rawFirst)) {
      return null;
    }
    const first = cleanNameToken(rawFirst);
    if (!first || first.length < 2) return null;

    const rawSecond = prefixMatch[2];
    if (rawSecond && !NAME_STOP_PREFIX_RE.test(rawSecond)) {
      const second = cleanNameToken(rawSecond);
      if (second && second.length >= 2 && !NAME_STOP_PREFIX_RE.test(second)) {
        return `${first} ${second}`;
      }
    }
    return first;
  }

  if (expectedField === 'name' && s.length >= 2 && s.length <= 45 && !/\d{3}/.test(s)) {
    const tokens = s.replace(/^คุณ\s*/, 'คุณ').split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return null;
    const t1 = cleanNameToken(tokens[0]);
    if (!t1 || NAME_STOP_PREFIX_RE.test(t1.replace(/^คุณ/, ''))) return null;
    if (tokens[1] && !NAME_STOP_PREFIX_RE.test(tokens[1])) {
      const t2 = cleanNameToken(tokens[1]);
      if (t2 && !NAME_STOP_PREFIX_RE.test(t2)) return `${t1} ${t2}`;
    }
    return t1;
  }

  return null;
}

function detectCustomerPhone(msg) {
  const phoneMatch = msg.match(/(0\d{1,2})[-\s]?(\d{3})[-\s]?(\d{3,4})/);
  if (!phoneMatch) return null;
  const digits = `${phoneMatch[1]}${phoneMatch[2]}${phoneMatch[3]}`;
  if (digits === '0804795449' && /คลินิก|พร้อมเพย์|โอน/.test(msg)) return null;
  return digits;
}

function detectClinicFaqIntent({ msg, draft = {}, availLines = '' }) {
  const lower = msg.toLowerCase();
  const hasExplicitBookingVerb =
    !/โทรจองยังไง|จองยังไง|วิธีจอง|จองได้ไหม/.test(msg) &&
    (/ต้องการจอง|อยากจอง|ขอจอง|จองคิว|จองรอบ|จองออนไลน์|จองเข้า|จองคลินิก|จองพิมพ์แชท|จองพิมแชท|จองแชท|จองวัน|จองพรุ่งนี้|จองวันนี้|จองมะรืน|นัดคิว|นัดหมาย|ลงคิว|ทำนัด/.test(msg) ||
      /(?:^|\s|ครับ|ค่ะ|คับ|จ้า)จอง(?:\s|$|ออนไลน์|คลินิก|เข้า|แชท|พิม|วัน|พรุ่งนี้|วันนี้|เสาร์)/.test(msg));
  const hasCustomerPhone = Boolean(detectCustomerPhone(msg));
  const hasCustomerLine = Boolean(detectCustomerLineId(msg));
  const hasParsedTime = Boolean(parseThaiTimeFromText(msg));
  const isQuestionTone = /ไหม|มั้ย|หรือเปล่า|ยังไง|อย่างไร|เท่าไหร่|เท่าไร|กี่บาท|กี่โมง|วันไหน|ที่ไหน|อะไรบ้าง|ได้บ้าง|\?/.test(msg);
  const resumeHint = buildDraftResumeHint(draft);

  // Guard: When collecting `notes`, personal stories ("เครียดเรื่องบัตรเครดิต จ่ายเงินไม่ไหว", "ย้ายมาอยู่อุตรดิตถ์", "เครียดงานบัญชี")
  // must NOT be hijacked by FAQ unless the user is clearly asking the clinic a question!
  if (draft.expectedField === 'notes') {
    const isDirectClinicQuestion =
      isQuestionTone ||
      /^(?:ขอถาม|สอบถาม|ราคา|ค่าบริการ|เวลาทำการ|คลินิกอยู่|ที่อยู่คลินิก|ขอแผนที่|พร้อมเพย์|เลขบัญชีคลินิก|เบอร์คลินิก|ขอเบอร์|เลื่อนคิว|เช็กคิว|สายด่วน|1323)/.test(msg);
    if (!isDirectClinicQuestion) {
      return null;
    }
  }

  // 1. Pricing / Packages FAQ
  if (
    /ราคา|ค่าบริการ|ค่าใช้จ่าย|ค่ารักษา|ค่าปรึกษา|เท่าไหร่|เท่าไร|กี่บาท|แพ็กเกจ|แพ็คเกจ|มีแบบไหนบ้าง|มีบริการอะไรบ้าง|อัตราค่าบริการ|โปรโมชั่น|ฟรีไหม/.test(msg) &&
    !hasExplicitBookingVerb
  ) {
    return {
      intent: 'faq_pricing',
      replyText:
        `💰 อัตราค่าบริการ จุนใจ คลินิก (JuneJai Clinic) มี 4 รูปแบบดังนี้ครับ:\n` +
        `1️⃣ 🏥 ปรึกษาที่คลินิก (พบตัวต่อตัว 45 นาที) — ชำระค่าบริการที่คลินิก\n` +
        `2️⃣ 💻 ปรึกษาออนไลน์ 30 นาที — ราคา ${ONLINE_30_PRICE_THB} บาท\n` +
        `3️⃣ 🌸 ปรึกษาออนไลน์ 60 นาที — ราคา ${ONLINE_60_PRICE_THB} บาท\n` +
        `4️⃣ 💬 พิมพ์แชท พูดคุยทางไลน์ — ราคา ${ONLINE_COUNSELING_PRICE_THB} บาท / 1 ชั่วโมง\n\n` +
        `📌 บริการออนไลน์ชำระผ่านพร้อมเพย์ ${CLINIC_PHONE_DISPLAY} (จุนใจ คลินิก) และส่งสลิปทาง LINE: ${CLINIC_LINE_ID} เพื่อให้เจ้าหน้าที่กดยืนยันนัดหมายครับ` +
        resumeHint
    };
  }

  // 2. Payment / PromptPay / Slip FAQ
  if (
    /จ่ายเงิน|ชำระเงิน|ชำระค่า|วิธีชำระ|โอนเงิน|โอนค่า|โอนยังไง|จ่ายยังไง|ชำระยังไง|พร้อมเพย์|promptpay|เลขบัญชี|บัญชีธนาคาร|บัญชีอะไร|ส่งสลิป|แนบสลิป|สลิป|มัดจำ|บัตรเครดิต/i.test(msg)
  ) {
    return {
      intent: 'faq_payment',
      replyText:
        `💳 ช่องทางการชำระเงินและส่งสลิป จุนใจ คลินิก:\n` +
        `• พร้อมเพย์ (PromptPay): ${CLINIC_PHONE_DISPLAY} (จุนใจ คลินิก)\n` +
        `• อัตราค่าบริการออนไลน์: 30 นาที ${ONLINE_30_PRICE_THB} บาท | 60 นาที ${ONLINE_60_PRICE_THB} บาท | พิมพ์แชททางไลน์ ${ONLINE_COUNSELING_PRICE_THB} บาท / 1 ชั่วโมง\n` +
        `• การเข้าพบที่คลินิก (45 นาที): ชำระค่าบริการที่คลินิกในวันนัดหมาย\n\n` +
        `📲 หลังโอนชำระแล้ว ส่งภาพสลิปพร้อมรหัสคิวไปที่ LINE ID: ${CLINIC_LINE_ID} (${CLINIC_LINE_URL}) เพื่อให้เจ้าหน้าที่ตรวจสอบและกดยืนยันคิวครับ` +
        resumeHint
    };
  }

  // 3. Location / Address / Google Maps FAQ
  if (
    /อยู่ที่ไหน|อยู่ไหน|อยู่แถวไหน|ที่อยู่|สถานที่ตั้ง|ตั้งอยู่ที่|แผนที่|พิกัด|โลเคชั่น|location|google\s*maps?|เดินทางยังไง|ไปยังไง|ซอย|ถ\.?บรมอาสน์|ท่าเสา|อุตรดิตถ์|ที่จอดรถ|จอดรถ/i.test(msg)
  ) {
    return {
      intent: 'faq_location',
      replyText:
        `📍 ที่ตั้ง จุนใจ คลินิก (JuneJai Clinic):\n` +
        `${CLINIC_ADDRESS}\n\n` +
        `🗺️ แผนที่ Google Maps นำทาง:\n${CLINIC_GOOGLE_MAPS_URL}\n\n` +
        `📞 สอบถามเส้นทางเพิ่มเติม โทร: ${CLINIC_PHONE_DISPLAY}` +
        resumeHint
    };
  }

  // 4. Booking Status Lookup / Reschedule / Staff-Only Confirmation FAQ
  if (
    /เลื่อนคิว|เลื่อนนัด|ขอเลื่อน|เปลี่ยนวันนัด|เช็กคิว|เช็คคิว|ตรวจสอบคิว|เช็กสถานะ|เช็คสถานะ|สถานะคิว|ดูรหัสคิว|ยืนยันเอง|กดยืนยันนัด|ใครยืนยัน/.test(msg) ||
    (!draft.awaitingConfirm && /ยกเลิกคิว|ยกเลิกนัด/.test(msg))
  ) {
    return {
      intent: 'faq_reschedule_status',
      replyText:
        `🔍 การตรวจสอบสถานะคิว / ขอเลื่อนนัด / การยืนยันคิว:\n` +
        `• กดปุ่ม "🔍 ตรวจสอบ / เลื่อนคิว" บนแถบเมนูด้านบนของหน้าเว็บไซต์ แล้วกรอก รหัสคิว (เช่น JJ-...) คู่กับ เบอร์โทรศัพท์ เพื่อเช็กสถานะหรือส่งคำขอเปลี่ยนวัน-เวลาได้ทันทีครับ\n` +
        `• ⏳ การยืนยันนัดหมาย: คำขอจองและคำขอเลื่อนคิวทุกช่องทางจะมีสถานะรอตรวจสอบ (pending) โดย เฉพาะเจ้าหน้าที่คลินิกเท่านั้นที่เป็นผู้กดยืนยันนัดหมาย (ผู้รับบริการไม่สามารถกดยืนยันเองได้ครับ)\n` +
        `• หากต้องการยกเลิกหรือแก้ไขด่วน ติดต่อเจ้าหน้าที่ได้ที่ LINE: ${CLINIC_LINE_ID} หรือโทร ${CLINIC_PHONE_DISPLAY} ครับ` +
        resumeHint
    };
  }

  // 5. Operating Hours / Holidays / Open Slots Check FAQ
  const isHoursKeyword =
    /เวลาทำการ|เปิดกี่โมง|ปิดกี่โมง|เปิดวันไหน|ปิดวันไหน|เปิดทำการ|ปิดทำการ|เวลาเปิด|เวลาปิด|วันหยุด|หยุดวันไหน|นักขัตฤกษ์|เช็ก.*ว่าง|เช็ค.*ว่าง|รอบ.*ว่าง|คิว.*ว่าง|ว่างวันไหน|มีวันว่าง|ดูวันว่าง/.test(msg);
  // If user specifies a concrete time like "วันเสาร์ 10:00", treat as booking date+time, NOT hours FAQ!
  const isWeekendHoursAsk =
    /วันอาทิตย์|วันเสาร์/.test(msg) &&
    (isQuestionTone || (!hasExplicitBookingVerb && !hasParsedTime && draft.expectedField !== 'date'));

  if ((isHoursKeyword || isWeekendHoursAsk) && !hasExplicitBookingVerb) {
    return {
      intent: 'faq_hours',
      replyText:
        `⏰ เวลาทำการ จุนใจ คลินิก:\n` +
        `• จันทร์ – ศุกร์: 18:00 – 20:00 น. (รอบ 18:00, 19:00 น.)\n` +
        `• วันเสาร์: 09:00 – 16:00 น. (รอบ 09:00, 10:00, 11:00, 13:00, 14:00, 15:00 น.)\n` +
        `• วันอาทิตย์ และวันหยุดนักขัตฤกษ์ไทย: ปิดทำการอัตโนมัติ\n\n` +
        `🗓️ ตารางรอบว่างล่าสุด (7 วันข้างหน้า):\n` +
        `${availLines || '• ขณะนี้รอบใน 7 วันข้างหน้าเต็มแล้ว สามารถสอบถามรอบสัปดาห์ถัดไปได้ครับ'}` +
        resumeHint
    };
  }

  // 6. Contact Channels / Phone / LINE FAQ (carefully guarded so "line somying" or user phone during booking is NOT caught!)
  const isProvidingOwnContact =
    hasCustomerPhone ||
    hasCustomerLine ||
    (draft.expectedField === 'lineId' && !isQuestionTone && !/คลินิก|แอดยังไง/.test(msg)) ||
    (draft.expectedField === 'phone' && !isQuestionTone && !/คลินิก/.test(msg));

  if (
    !isProvidingOwnContact &&
    !hasExplicitBookingVerb &&
    (/เบอร์โทร|เบอร์คลินิก|ขอเบอร์|โทรจอง|โทรติดต่อ|ติดต่อคลินิก|ติดต่อยังไง|ช่องทางติดต่อ|ติดต่อเจ้าหน้าที่|แอดไลน์|ขอไลน์|ไลน์คลินิก|ไอดีไลน์คลินิก|เพจคลินิก|facebook|เฟซบุ๊ก/i.test(msg) ||
      (/(?:^|\s)(?:โทร|ติดต่อ|ไลน์|line\s*id)(?:\s|$|\?)/i.test(msg) &&
        !/พิมพ์แชท|คุยไลน์|450/.test(msg)))
  ) {
    return {
      intent: 'faq_contact',
      replyText:
        `📱 ช่องทางติดต่อ จุนใจ คลินิก (JuneJai Clinic):\n` +
        `• 📞 โทรสายตรง / โทรจองคิว: ${CLINIC_PHONE_DISPLAY} (หรือกดปุ่ม "📞 โทรจองคิว" บนหน้าเว็บเพื่อฝากเบอร์ให้เจ้าหน้าที่โทรกลับ)\n` +
        `• 💬 LINE คลินิก: ${CLINIC_LINE_ID} (${CLINIC_LINE_URL} หรือค้นหาด้วยเบอร์ 0804795449)\n` +
        `• 📍 ที่อยู่: ${CLINIC_ADDRESS}` +
        resumeHint
    };
  }

  // 7. Service Scope / Medication / Mental Health Topics / Hotline 1323 FAQ
  const isExplicitScopeOrMedQuery =
    /ปรึกษาอะไรได้บ้าง|ปรึกษาเรื่องอะไร|รับปรึกษาเรื่อง|ขอบเขตบริการ|จ่ายยาไหม|จ่ายยามั้ย|มียาไหม|สั่งยา|จ่ายยา|ใบรับรองแพทย์|สายด่วน|1323|ฉุกเฉิน/.test(msg);
  const hasBookingDetailsInMsg =
    hasCustomerPhone ||
    hasCustomerLine ||
    Boolean(parseThaiDateFromText(msg, [])) ||
    Boolean(parseThaiTimeFromText(msg));
  const isTopicInquiryOutsideNotes =
    /รับฟัง|ซึมเศร้า|เครียด|นอนไม่หลับ|วิตกกังวล|แพนิก|หมดไฟ|burnout|(?:^|\s)ยา(?:\s|ไหม|มั้ย|$)/i.test(msg) &&
    !hasExplicitBookingVerb &&
    !hasBookingDetailsInMsg &&
    draft.expectedField !== 'notes' &&
    (isQuestionTone || (!draft.serviceType && !draft.expectedField));

  if (isExplicitScopeOrMedQuery || isTopicInquiryOutsideNotes) {
    return {
      intent: 'faq_scope',
      replyText:
        `🌿 ขอบเขตการดูแลและให้คำปรึกษา จุนใจ คลินิก:\n` +
        `คลินิกเป็นพื้นที่ปลอดภัย รับฟังด้วยความเข้าใจโดยไม่ตัดสิน ให้คำปรึกษาและฟื้นฟูสุขภาพใจครอบคลุมเรื่อง:\n` +
        `• ความเครียดสะสม ภาวะหมดไฟจากการทำงาน/การเรียน (Burnout)\n` +
        `• ปัญหาการนอนไม่หลับ ความวิตกกังวล คิดวนซ้ำ\n` +
        `• ภาวะอารมณ์เศร้า ซึมเศร้า ความสูญเสีย ความสัมพันธ์และครอบครัว\n\n` +
        `💊 เรื่องยา/การรักษาเฉพาะทาง: บริการออนไลน์และแชทเน้นการรับฟังและให้คำปรึกษาเชิงจิตวิทยาโดยไม่สั่งจ่ายยาผ่านแชท หากต้องการสอบถามแนวทางการดูแลรักษาหรือพบแพทย์ที่คลินิก สามารถติดต่อเจ้าหน้าที่ได้ที่ ${CLINIC_PHONE_DISPLAY} หรือ LINE ${CLINIC_LINE_ID} ครับ\n` +
        `🆘 กรณีฉุกเฉินเร่งด่วน: ติดต่อสายด่วนสุขภาพจิต โทร 1323 (ฟรี 24 ชม.)` +
        resumeHint
    };
  }

  // 8. Thanks / Closing FAQ
  if (
    /^(ขอบคุณ|ขอบใจ|ขอบพระคุณ|thank\s*you|thanks|บ๊ายบาย|แค่นี้ก่อน)/i.test(msg) &&
    !msg.includes('ยืนยัน')
  ) {
    return {
      intent: 'faq_thanks',
      replyText:
        `ด้วยความยินดีครับ 🌸 ขอบคุณที่ไว้วางใจ จุนใจ คลินิก (JuneJai Clinic) นะครับ\n` +
        `หากต้องการสอบถามข้อมูลเพิ่มเติมหรือนัดหมายพูดคุย พิมพ์บอกได้เสมอนะครับ ขอให้เป็นวันที่ใจเบาและอบอุ่นครับ ♥`
    };
  }

  // 9. Greeting / General Inquiry Opener (NO \b after Thai characters!)
  if (
    /^(?:สวัสดี|หวัดดี|ดีครับ|ดีค่ะ|ดีคับ|ดีจ้า)/.test(msg) ||
    /^(?:hello|hi|hey)(?![a-z])/i.test(lower) ||
    /(?:ขอสอบถาม|สอบถามหน่อย|ถามหน่อย|รบกวนสอบถาม|มีใครอยู่ไหม|สอบถามครับ|สอบถามค่ะ)/.test(msg) ||
    (/แชทถาม|สอบถามทางไลน์|ทักถาม/.test(msg) && !hasExplicitBookingVerb)
  ) {
    if (!hasExplicitBookingVerb && !parseThaiDateFromText(msg, []) && !parseThaiTimeFromText(msg)) {
      return {
        intent: 'faq_greeting',
        replyText:
          `สวัสดีครับ ยินดีต้อนรับสู่ จุนใจ คลินิก (JuneJai Clinic) 🌸\n` +
          `ผมเป็นผู้ช่วย AI พร้อมตอบคำถามและช่วยลงคิวนัดหมายให้คุณครับ สามารถพิมพ์ถามหรือเลือกหัวข้อได้เลย เช่น:\n` +
          `• 💰 "ราคาเท่าไหร่" — ดูแพ็กเกจทั้ง 4 รูปแบบ (ที่คลินิก / ออนไลน์ 500฿, 900฿ / แชทไลน์ 450฿)\n` +
          `• ⏰ "เช็ครอบว่าง" หรือ "เวลาทำการ" — ดูวันและเวลาว่างจริง\n` +
          `• 📍 "คลินิกอยู่ที่ไหน" — ดูที่อยู่และพิกัด Google Maps\n` +
          `• 🗓️ หรือพิมพ์ "จองออนไลน์ 30 นาที", "จองออนไลน์ 60 นาที", "จองพิมพ์แชทไลน์" หรือ "จองเข้าคลินิก" เพื่อเริ่มนัดหมายได้เลยครับ`
      };
    }
  }

  return null;
}

export function runSmartThaiBookingEngine({ userMessage, draft = {}, availability = [] }) {
  const msg = String(userMessage || '').trim();
  const nextDraft = { ...draft };
  const baseDateStr = availability[0]?.date || getBangkokDateStr(0);

  // 0. Crisis Safety Guard ALWAYS takes top priority (even mid-booking!) without losing draft
  if (isCrisisText(msg)) {
    return {
      action: 'none',
      engine: 'builtin_thai',
      intent: 'crisis',
      draft: nextDraft,
      replyText: buildCrisisSafetyReply()
    };
  }

  const openDays = availability.filter((d) => !d.isClosed && d.availableTimes.length > 0);
  const availLines = openDays
    .slice(0, 5)
    .map((d) => `• ${d.thaiDate} (${d.date}): ว่างเวลา ${d.availableTimes.join(', ')} น.`)
    .join('\n');

  // Helper to inspect operating rules & available times even beyond the 7-day availability window
  const resolveDateSchedule = (dateStr) => {
    const inWindow = availability.find((a) => a.date === dateStr);
    if (inWindow) {
      return {
        thaiDate: inWindow.thaiDate,
        isClosed: Boolean(inWindow.isClosed),
        reason: inWindow.reason || '',
        availableTimes: inWindow.availableTimes || []
      };
    }
    const rules = getOperatingRules(dateStr);
    return {
      thaiDate: formatThaiDate(dateStr),
      isClosed: Boolean(rules.isClosed),
      reason: rules.reason || '',
      availableTimes: Array.isArray(rules.slots) ? rules.slots.map((s) => s.time) : []
    };
  };

  // 1. If awaiting final confirmation, check confirm/cancel first, or allow mid-confirm FAQ without losing awaitingConfirm!
  if (nextDraft.awaitingConfirm) {
    if (/^(ยืนยัน|ตกลง|โอเค|ok|ใช่|ถูกต้อง|ครับ|ค่ะ|จองเลย)/i.test(msg) || /ยืนยันการจอง|กดยืนยัน|ยืนยันครับ|ยืนยันค่ะ|^ยืนยัน$/.test(msg)) {
      return {
        action: 'create_booking',
        engine: 'builtin_thai',
        intent: 'booking_created',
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
    if (/^(ยกเลิก|ไม่เอา|เปลี่ยนใหม่|เริ่มใหม่)/.test(msg) || /เริ่มใหม่|ล้างข้อมูล/.test(msg)) {
      return {
        action: 'none',
        engine: 'builtin_thai',
        intent: 'booking_cancel',
        draft: {},
        replyText: 'ยกเลิกร่างการจองเดิมเรียบร้อยครับ 🌸 หากต้องการเริ่มจองใหม่ พิมพ์รูปแบบบริการหรือวัน-เวลาที่สะดวกได้เลยครับ'
      };
    }
    const midConfirmFaq = detectClinicFaqIntent({ msg, draft: nextDraft, availLines });
    if (midConfirmFaq) {
      return {
        action: 'none',
        engine: 'builtin_thai',
        intent: midConfirmFaq.intent,
        draft: nextDraft,
        replyText: midConfirmFaq.replyText
      };
    }
    nextDraft.awaitingConfirm = false;
  }

  // 2. General FAQ / Q&A Intent Handler BEFORE booking form collection (never clears nextDraft!)
  const faqHit = detectClinicFaqIntent({ msg, draft: nextDraft, availLines });
  if (faqHit) {
    return {
      action: 'none',
      engine: 'builtin_thai',
      intent: faqHit.intent,
      draft: nextDraft,
      replyText: faqHit.replyText
    };
  }

  // 3. Extract entities from message with strict disambiguation
  const canUpdateService =
    !nextDraft.serviceType ||
    nextDraft.expectedField === 'serviceType' ||
    /เปลี่ยนบริการ|เปลี่ยนแบบ|เปลี่ยนเป็น|เอาแบบ|จองแบบ|ต้องการจอง/.test(msg);

  let askedAmbiguousOnline = false;
  if (canUpdateService) {
    const trimmedChoice = msg.trim();
    if (nextDraft.expectedField === 'serviceType' && !nextDraft.pendingOnlineChoice && /^[1-4]$/.test(trimmedChoice)) {
      const map = { '1': 'in_clinic', '2': 'online_30', '3': 'online_60', '4': 'online_chat' };
      nextDraft.serviceType = map[trimmedChoice];
      nextDraft.pendingOnlineChoice = false;
    } else if (nextDraft.expectedField === 'serviceType' && nextDraft.pendingOnlineChoice && /^[1-3]$/.test(trimmedChoice)) {
      const map = { '1': 'online_30', '2': 'online_60', '3': 'online_chat' };
      nextDraft.serviceType = map[trimmedChoice];
      nextDraft.pendingOnlineChoice = false;
    } else if (/30\s*นาที|(?<!\d)500(?!\d)|ครึ่งชั่วโมง/.test(msg)) {
      nextDraft.serviceType = 'online_30';
      nextDraft.pendingOnlineChoice = false;
    } else if (/60\s*นาที|(?<!\d)900(?!\d)/.test(msg)) {
      nextDraft.serviceType = 'online_60';
      nextDraft.pendingOnlineChoice = false;
    } else if (
      !/แชทถาม|แชทสอบถาม|สอบถามทางไลน์|ทักทางไลน์|ติดต่อทางไลน์|ส่งสลิปทางไลน์/.test(msg) &&
      (/พิมพ์แชท|พิมแชท|แชทไลน์|คุยไลน์|พูดคุยทางไลน์|ปรึกษาทางไลน์|แบบแชท|จองแชท|(?<!\d)450(?!\d)/.test(msg) ||
        (nextDraft.expectedField === 'serviceType' && /^(?:แชท|ทางไลน์)$/.test(trimmedChoice)))
    ) {
      nextDraft.serviceType = 'online_chat';
      nextDraft.pendingOnlineChoice = false;
    } else if (
      /เข้าคลินิก|ที่คลินิก|ไปคลินิก|เข้าพบ|ตัวต่อตัว|พบหมอ/.test(msg) ||
      (nextDraft.expectedField === 'serviceType' && /^คลินิก(?:ครับ|ค่ะ)?$/.test(trimmedChoice))
    ) {
      nextDraft.serviceType = 'in_clinic';
      nextDraft.pendingOnlineChoice = false;
    } else if (/ออนไลน์/.test(msg)) {
      askedAmbiguousOnline = true;
      nextDraft.pendingOnlineChoice = true;
    }
  }

  if (/รายเก่า|เคยมา/.test(msg)) nextDraft.clientType = 'returning';
  else if (/รายใหม่|ครั้งแรก/.test(msg)) nextDraft.clientType = 'new';

  const canUpdateDate =
    !nextDraft.date ||
    nextDraft.expectedField === 'date' ||
    nextDraft.expectedField === 'serviceType' ||
    /เปลี่ยนวัน|แก้วัน|เลื่อนเป็น|จองวัน|นัดวัน/.test(msg);

  if (canUpdateDate) {
    const parsedDate = parseThaiDateFromText(msg, availability);
    if (parsedDate) {
      if (parsedDate < baseDateStr) {
        delete nextDraft.date;
        nextDraft.expectedField = 'date';
        return {
          action: 'none',
          engine: 'builtin_thai',
          intent: 'booking_past_date',
          draft: nextDraft,
          replyText:
            `ขออภัยครับ วันที่ ${formatThaiDate(parsedDate)} เป็นวันที่ผ่านมาแล้วครับ 🙏\n\n` +
            `กรุณาเลือกวันนัดหมายตั้งแต่วันนี้เป็นต้นไปจากตารางว่างครับ:\n${availLines}`
        };
      }

      const daySched = resolveDateSchedule(parsedDate);
      if (daySched.isClosed) {
        delete nextDraft.date;
        nextDraft.expectedField = 'date';
        return {
          action: 'none',
          engine: 'builtin_thai',
          intent: 'booking_closed_date',
          draft: nextDraft,
          replyText: `ขออภัยครับ วันที่ ${daySched.thaiDate} คลินิกปิดทำการ (${daySched.reason}) 🙏\n\nวันว่างที่เปิดรับจองใกล้ที่สุด:\n${availLines}\n\nสนใจเลือกเป็นวันไหนดีครับ?`
        };
      }
      nextDraft.date = parsedDate;
    }
  }

  const canUpdateTime =
    !nextDraft.time ||
    nextDraft.expectedField === 'time' ||
    nextDraft.expectedField === 'date' ||
    nextDraft.expectedField === 'serviceType' ||
    /เปลี่ยนเวลา|แก้เวลา|รอบเวลา/.test(msg);

  if (canUpdateTime) {
    const parsedTime = parseThaiTimeFromText(msg);
    if (parsedTime) {
      if (nextDraft.date) {
        const daySched = resolveDateSchedule(nextDraft.date);
        if (!daySched.availableTimes.includes(parsedTime)) {
          delete nextDraft.time;
          nextDraft.expectedField = 'time';
          return {
            action: 'none',
            engine: 'builtin_thai',
            intent: 'booking_unavailable_time',
            draft: nextDraft,
            replyText:
              `ขออภัยครับ วันที่ ${daySched.thaiDate} รอบเวลา ${parsedTime} น. ไม่ว่างหรือไม่มีในตารางครับ\n` +
              (daySched.availableTimes.length > 0
                ? `รอบที่เปิดรับในวันนี้คือ: ${daySched.availableTimes.join(', ')} น. เลือกรอบไหนดีครับ?`
                : `วันนี้คิวเต็มแล้วครับ วันอื่นที่ยังว่าง:\n${availLines}`)
          };
        }
      }
      nextDraft.time = parsedTime;
    }
  }

  const extractedPhone = detectCustomerPhone(msg);
  if (extractedPhone) {
    nextDraft.phone = extractedPhone;
  }

  const extractedLineId = detectCustomerLineId(msg);
  if (extractedLineId) {
    nextDraft.lineId = extractedLineId;
  } else if (nextDraft.expectedField === 'lineId') {
    if (/^(ไม่มี|-|ไม่ใช้|ไม่มีครับ|ไม่มีค่ะ)$/.test(msg)) nextDraft.lineId = '-';
    else if (isValidLineIdCandidate(msg)) {
      nextDraft.lineId = msg;
    }
  }

  const extractedName = extractCustomerName(msg, nextDraft.expectedField);
  if (extractedName) {
    nextDraft.name = extractedName;
  }

  if (nextDraft.expectedField === 'notes' && msg.length >= 3) {
    nextDraft.notes = msg.replace(/^(?:เรื่อง|ประเด็น|อาการ|ปรึกษาเรื่อง)\s*[:=]\s*/, '').trim();
  } else {
    const notesMatch = msg.match(/(?:เรื่อง|ประเด็น|อาการ|ปรึกษาเรื่อง)\s*[:=]?\s*(.{3,})/);
    if (notesMatch) {
      nextDraft.notes = notesMatch[1].trim();
    } else if (
      !nextDraft.notes &&
      nextDraft.serviceType &&
      /เครียด|นอนไม่หลับ|ซึมเศร้า|กังวล|เหนื่อย|ความสัมพันธ์|ครอบครัว|อกหัก|ท้อ/.test(msg) &&
      msg.length >= 6
    ) {
      nextDraft.notes = msg;
    }
  }

  // 4. Ask for the next missing required field one by one
  if (!nextDraft.serviceType) {
    nextDraft.expectedField = 'serviceType';
    if (askedAmbiguousOnline || nextDraft.pendingOnlineChoice) {
      return {
        action: 'none',
        engine: 'builtin_thai',
        intent: 'booking_disambiguate_online',
        draft: nextDraft,
        replyText:
          `สำหรับการปรึกษาออนไลน์ของ จุนใจ คลินิก มี 3 รูปแบบให้เลือกครับ 🌸 ต้องการจองแบบไหนดีครับ?\n` +
          `1️⃣ พิมพ์ "ออนไลน์ 30 นาที" — ราคา ${ONLINE_30_PRICE_THB} บาท\n` +
          `2️⃣ พิมพ์ "ออนไลน์ 60 นาที" — ราคา ${ONLINE_60_PRICE_THB} บาท\n` +
          `3️⃣ พิมพ์ "พิมพ์แชทไลน์" — พิมพ์แชท พูดคุยทางไลน์ (${ONLINE_COUNSELING_PRICE_THB} บาท / 1 ชั่วโมง)`
      };
    }

    return {
      action: 'none',
      engine: 'builtin_thai',
      intent: 'booking_collect',
      draft: nextDraft,
      replyText:
        `ยินดีช่วยลงคิวนัดหมายให้ครับ 🌸 กรุณาเลือกรูปแบบบริการที่ต้องการก่อนนะครับ:\n` +
        `1️⃣ พิมพ์ "เข้าคลินิก" — พบพูดคุยที่คลินิก (45 นาที ชำระที่คลินิก)\n` +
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
      engine: 'builtin_thai',
      intent: 'booking_collect',
      draft: nextDraft,
      replyText:
        `เลือกรูปแบบ: ${svcText} เรียบร้อยครับ\n\n` +
        `🗓️ กรุณาเลือกวันที่สะดวกจากตารางว่างด้านล่างนี้ครับ:\n${availLines || '• แจ้งวันที่รูปแบบ YYYY-MM-DD ได้เลยครับ'}\n\n` +
        `(พิมพ์เช่น "พรุ่งนี้ 18:00" หรือ "วันเสาร์ 09:00")`
    };
  }

  if (!nextDraft.time) {
    nextDraft.expectedField = 'time';
    const daySched = resolveDateSchedule(nextDraft.date);
    const timesHint = daySched.availableTimes.length
      ? `รอบเวลาที่ว่างคือ: ${daySched.availableTimes.join(', ')} น.`
      : 'รอบเย็น จ.-ศ. (18:00, 19:00 น.) หรือวันเสาร์ (09:00-15:00 น.)';
    return {
      action: 'none',
      engine: 'builtin_thai',
      intent: 'booking_collect',
      draft: nextDraft,
      replyText: `วันที่เลือก: ${formatThaiDate(nextDraft.date)}\n⏱️ สะดวกเป็นรอบเวลาไหนดีครับ? (${timesHint})`
    };
  }

  // Validate date+time together if time was provided BEFORE date (works for >7 days too)
  const chosenDaySched = resolveDateSchedule(nextDraft.date);
  if (!chosenDaySched.availableTimes.includes(nextDraft.time)) {
    const badTime = nextDraft.time;
    delete nextDraft.time;
    nextDraft.expectedField = 'time';
    return {
      action: 'none',
      engine: 'builtin_thai',
      intent: 'booking_unavailable_time',
      draft: nextDraft,
      replyText:
        `ขออภัยครับ วันที่ ${chosenDaySched.thaiDate} รอบเวลา ${badTime} น. ไม่ว่างหรือไม่มีในตารางครับ\n` +
        (chosenDaySched.availableTimes.length > 0
          ? `รอบที่เปิดรับในวันนี้คือ: ${chosenDaySched.availableTimes.join(', ')} น. เลือกรอบไหนดีครับ?`
          : `วันนี้คิวเต็มแล้วครับ วันอื่นที่ยังว่าง:\n${availLines}`)
    };
  }

  if (!nextDraft.name) {
    nextDraft.expectedField = 'name';
    return {
      action: 'none',
      engine: 'builtin_thai',
      intent: 'booking_collect',
      draft: nextDraft,
      replyText: `ได้รอบ ${formatThaiDate(nextDraft.date)} เวลา ${nextDraft.time} น. ครับ\n👤 ขอทราบชื่อ หรือชื่อเล่นที่สะดวกให้คลินิกเรียกครับ?`
    };
  }

  if (!nextDraft.phone) {
    nextDraft.expectedField = 'phone';
    return {
      action: 'none',
      engine: 'builtin_thai',
      intent: 'booking_collect',
      draft: nextDraft,
      replyText: `ขอบคุณครับคุณ${nextDraft.name.replace(/^คุณ/, '')} 📞 ขอทราบเบอร์โทรศัพท์ติดต่อ (9-10 หลัก) ครับ?`
    };
  }

  if (!nextDraft.lineId) {
    nextDraft.expectedField = 'lineId';
    return {
      action: 'none',
      engine: 'builtin_thai',
      intent: 'booking_collect',
      draft: nextDraft,
      replyText: `💬 ขอทราบ LINE ID ของคุณสำหรับให้เจ้าหน้าที่ติดต่อยืนยันคิวครับ (หากไม่มี พิมพ์ "ไม่มี" ได้ครับ)`
    };
  }

  if (!nextDraft.notes) {
    nextDraft.expectedField = 'notes';
    return {
      action: 'none',
      engine: 'builtin_thai',
      intent: 'booking_collect',
      draft: nextDraft,
      replyText: `📝 สุดท้ายครับ พอจะแจ้งประเด็นหรือเรื่องที่ต้องการปรึกษาเบื้องต้นสั้นๆ ได้ไหมครับ (เช่น ความเครียดงาน, การนอนหลับ, ความสัมพันธ์)?`
    };
  }

  // If user already included explicit confirmation keyword along with complete details
  if (/ยืนยันจอง|จองเลยครับ|จองเลยค่ะ/.test(msg)) {
    return {
      action: 'create_booking',
      engine: 'builtin_thai',
      intent: 'booking_created',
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
    engine: 'builtin_thai',
    intent: 'booking_confirm_prompt',
    draft: nextDraft,
    replyText:
      `📋 กรุณาตรวจสอบข้อมูลก่อนบันทึกคิวครับ:\n` +
      `• บริการ: ${svcName}\n` +
      `• วันที่: ${formatThaiDate(nextDraft.date)}\n` +
      `• เวลา: ${nextDraft.time} น.\n` +
      `• ชื่อ: ${nextDraft.name}\n` +
      `• โทร: ${nextDraft.phone} | LINE: ${nextDraft.lineId}\n` +
      `• ประเด็น: ${nextDraft.notes}\n\n` +
      `👉 พิมพ์ "ยืนยัน" เพื่อให้ AI ส่งคำขอจองลงตารางเว็บไซต์ (รอเจ้าหน้าที่คลินิกกดยืนยันนัดหมาย) หรือพิมพ์ "เริ่มใหม่" เพื่อแก้ไขครับ`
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
  // Immediate crisis guard across all engines
  if (isCrisisText(userMessage)) {
    return {
      action: 'none',
      engine: 'builtin_thai',
      intent: 'crisis',
      draft: { ...draft },
      replyText: buildCrisisSafetyReply(),
      booking: null
    };
  }

  const todayStr = getBangkokDateStr(0);
  const promptpay = process.env.PROMPTPAY_INFO || `พร้อมเพย์ ${CLINIC_PHONE_DISPLAY} (จุนใจ คลินิก)`;

  if (isGeminiConfigured(oidcToken, customGeminiKey)) {
    const systemInstruction = `คุณคือผู้ช่วยแอดมิน AI ที่อบอุ่น สุภาพ ของ "จุนใจ คลินิก (JuneJai Clinic)" จ.อุตรดิตถ์
วันนี้คือวันที่ ${todayStr}
ผู้รับบริการ: ${displayName || 'ผู้รับบริการ'}

ข้อมูลสำคัญของคลินิกสำหรับตอบคำถามทั่วไป (FAQ):
- ที่อยู่: ${CLINIC_ADDRESS}
- พิกัด Google Maps: ${CLINIC_GOOGLE_MAPS_URL}
- เวลาทำการ: จันทร์-ศุกร์ 18:00-20:00 น. (รอบ 18:00, 19:00 น.) | วันเสาร์ 09:00-16:00 น. (รอบ 09:00, 10:00, 11:00, 13:00, 14:00, 15:00 น.) | วันอาทิตย์และวันหยุดนักขัตฤกษ์ ปิดทำการ
- ช่องทางติดต่อ: โทร ${CLINIC_PHONE_DISPLAY} | LINE ID: ${CLINIC_LINE_ID} (${CLINIC_LINE_URL})
- การตรวจสอบ/เลื่อนคิว: กดปุ่ม "🔍 ตรวจสอบ / เลื่อนคิว" บนหน้าเว็บไซต์ (ทุกคำขอจองและเลื่อนนัดต้องรอเจ้าหน้าที่คลินิกเป็นผู้กดยืนยันเท่านั้น ลูกค้ากดยืนยันเองไม่ได้)
- กรณีฉุกเฉิน/เสี่ยงทำร้ายตัวเอง: แนะนำสายด่วนสุขภาพจิต 1323 (ฟรี 24 ชม.) และเบอร์คลินิก ${CLINIC_PHONE_DISPLAY} ทันที

บริการมี 4 รูปแบบ:
1. "in_clinic" — ปรึกษาที่คลินิก (45 นาที ชำระที่คลินิก)
2. "online_30" — ปรึกษาออนไลน์ 30 นาที ราคา ${ONLINE_30_PRICE_THB} บาท (ชำระผ่าน ${promptpay})
3. "online_60" — ปรึกษาออนไลน์ 60 นาที ราคา ${ONLINE_60_PRICE_THB} บาท (ชำระผ่าน ${promptpay})
4. "online_chat" — พิมพ์แชท พูดคุยทางไลน์ ราคา ${ONLINE_COUNSELING_PRICE_THB} บาท / 1 ชั่วโมง (ชำระผ่าน ${promptpay})

ตารางวันเวลาว่าง 7 วันข้างหน้า (ข้อมูลจริงจากฐานข้อมูล):
${JSON.stringify(availability, null, 2)}

กฎสำคัญ:
1. หากลูกค้าถามคำถามทั่วไป (ราคา เวลาทำการ แผนที่ ช่องทางโอนเงิน เลื่อนนัด ขอบเขตบริการ) ให้ตอบอย่างชัดเจน สุภาพ ครบถ้วนตามข้อมูลข้างต้นโดยไม่ต้องบังคับกรอกฟอร์มจองทันที
2. หากลูกค้าพิมพ์แค่ "ออนไลน์" โดยไม่ระบุเวลา/รูปแบบ ให้ถามยืนยันว่าต้องการ ออนไลน์ 30 นาที (500 บาท), ออนไลน์ 60 นาที (900 บาท) หรือ พิมพ์แชททางไลน์ (450 บาท / 1 ชั่วโมง)
3. ในการจองคิว ต้องเก็บข้อมูลให้ครบ: รูปแบบบริการ ("in_clinic", "online_30", "online_60" หรือ "online_chat"), วันที่ว่าง (YYYY-MM-DD), เวลาที่ว่าง (HH:MM), ชื่อลูกค้า, เบอร์โทร (9-10 หลัก), LINE ID, และประเด็นที่ต้องการปรึกษา
4. แจ้งให้ลูกค้าทราบเสมอว่า หลัง AI ลงคิวในระบบแล้ว "เจ้าหน้าที่จะเป็นผู้ตรวจสอบและกดยืนยันนัดหมาย (Confirm) ให้อีกครั้ง"
5. เมื่อข้อมูลครบและลูกค้าตกลงยืนยันแล้ว ให้ส่ง action = "create_booking"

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
          engine: 'llm',
          intent: parsed.action === 'create_booking' ? 'booking_created' : 'llm_reply',
          replyText: stripChatMarkdown(parsed.replyText || 'ยินดีให้บริการครับ'),
          booking: parsed.booking || null,
          draft: parsed.action === 'create_booking' ? {} : { ...draft }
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
