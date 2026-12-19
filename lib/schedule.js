/**
 * Shared clinic operating rules, Thai holidays (2025-2027), and service pricing definitions
 */

export const ONLINE_COUNSELING_PRICE_THB = 450; // Chat via LINE (450 THB / 1 hr)
export const ONLINE_30_PRICE_THB = 500;         // Online Counseling 30 mins (500 THB)
export const ONLINE_60_PRICE_THB = 900;         // Online Counseling 60 mins (900 THB)

export const ONLINE_COUNSELING_DURATION_MIN = 60;
export const IN_CLINIC_DURATION_MIN = 45;

export const SERVICE_CATALOG = {
  in_clinic: {
    key: 'in_clinic',
    label: '🏥 ปรึกษาที่คลินิก (45 นาที)',
    shortLabel: '🏥 คลินิก (45 น.)',
    durationMinutes: 45,
    priceThb: 0,
    isPaidOnline: false,
    isChatRoomEligible: false
  },
  online_30: {
    key: 'online_30',
    label: '💻 ปรึกษาออนไลน์ 30 นาที (500 บาท)',
    shortLabel: '💻 ออนไลน์ 30 น. (500฿)',
    durationMinutes: 30,
    priceThb: 500,
    isPaidOnline: true,
    isChatRoomEligible: false
  },
  online_60: {
    key: 'online_60',
    label: '💻 ปรึกษาออนไลน์ 60 นาที (900 บาท)',
    shortLabel: '💻 ออนไลน์ 60 น. (900฿)',
    durationMinutes: 60,
    priceThb: 900,
    isPaidOnline: true,
    isChatRoomEligible: false
  },
  online_chat: {
    key: 'online_chat',
    label: '💬 พิมพ์แชท พูดคุยทางไลน์ (450 บาท / 1 ชั่วโมง)',
    shortLabel: '💬 พิมพ์แชท LINE (450฿ / 1 ชม.)',
    durationMinutes: 60,
    priceThb: 450,
    isPaidOnline: true,
    isChatRoomEligible: true
  },
  // Backward compatibility alias
  online_line: {
    key: 'online_chat',
    label: '💬 พิมพ์แชท พูดคุยทางไลน์ (450 บาท / 1 ชั่วโมง)',
    shortLabel: '💬 พิมพ์แชท LINE (450฿ / 1 ชม.)',
    durationMinutes: 60,
    priceThb: 450,
    isPaidOnline: true,
    isChatRoomEligible: true
  }
};

export function getServiceInfo(serviceType) {
  return SERVICE_CATALOG[serviceType] || SERVICE_CATALOG.in_clinic;
}

export function isOnlinePaidService(serviceType) {
  return Boolean(getServiceInfo(serviceType).isPaidOnline);
}

export const WEEKDAY_SLOTS = [
  { time: '18:00', endTime: '18:45', onlineEndTime: '19:00', label: '18:00 - 18:45 น. (รอบเย็น 1)' },
  { time: '19:00', endTime: '19:45', onlineEndTime: '20:00', label: '19:00 - 19:45 น. (รอบเย็น 2)' }
];

export const SATURDAY_SLOTS = [
  { time: '09:00', endTime: '09:45', onlineEndTime: '10:00', label: '09:00 - 09:45 น. (รอบเช้า 1)' },
  { time: '10:00', endTime: '10:45', onlineEndTime: '11:00', label: '10:00 - 10:45 น. (รอบเช้า 2)' },
  { time: '11:00', endTime: '11:45', onlineEndTime: '12:00', label: '11:00 - 11:45 น. (รอบเช้า 3)' },
  { time: '13:00', endTime: '13:45', onlineEndTime: '14:00', label: '13:00 - 13:45 น. (รอบบ่าย 1)' },
  { time: '14:00', endTime: '14:45', onlineEndTime: '15:00', label: '14:00 - 14:45 น. (รอบบ่าย 2)' },
  { time: '15:00', endTime: '15:45', onlineEndTime: '16:00', label: '15:00 - 15:45 น. (รอบบ่าย 3)' }
];

export const THAI_PUBLIC_HOLIDAYS = {
  // 2025
  '2025-01-01': 'วันขึ้นปีใหม่',
  '2025-02-12': 'วันมาฆบูชา',
  '2025-04-06': 'วันจักรี',
  '2025-04-07': 'วันชดเชยวันจักรี',
  '2025-04-13': 'วันสงกรานต์',
  '2025-04-14': 'วันสงกรานต์',
  '2025-04-15': 'วันสงกรานต์',
  '2025-04-16': 'วันชดเชยวันสงกรานต์',
  '2025-05-01': 'วันแรงงานแห่งชาติ',
  '2025-05-04': 'วันฉัตรมงคล',
  '2025-05-05': 'วันชดเชยวันฉัตรมงคล',
  '2025-05-11': 'วันวิสาขบูชา',
  '2025-05-12': 'วันชดเชยวันวิสาขบูชา',
  '2025-06-03': 'วันเฉลิมพระชนมพรรษาสมเด็จพระบรมราชินี',
  '2025-07-10': 'วันอาสาฬหบูชา',
  '2025-07-11': 'วันเข้าพรรษา',
  '2025-07-28': 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว',
  '2025-08-12': 'วันแม่แห่งชาติ',
  '2025-10-13': 'วันนวมินทรมหาราช',
  '2025-10-23': 'วันปิยมหาราช',
  '2025-12-05': 'วันพ่อแห่งชาติ / วันชาติ',
  '2025-12-10': 'วันรัฐธรรมนูญ',
  '2025-12-31': 'วันสิ้นปี',

  // 2026
  '2026-01-01': 'วันขึ้นปีใหม่',
  '2026-01-02': 'วันหยุดพิเศษเทศกาลปีใหม่',
  '2026-03-03': 'วันมาฆบูชา',
  '2026-04-06': 'วันจักรี',
  '2026-04-13': 'วันสงกรานต์',
  '2026-04-14': 'วันสงกรานต์',
  '2026-04-15': 'วันสงกรานต์',
  '2026-05-01': 'วันแรงงานแห่งชาติ',
  '2026-05-04': 'วันฉัตรมงคล',
  '2026-05-31': 'วันวิสาขบูชา',
  '2026-06-01': 'วันชดเชยวันวิสาขบูชา',
  '2026-06-03': 'วันเฉลิมพระชนมพรรษาสมเด็จพระบรมราชินี',
  '2026-07-28': 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว',
  '2026-07-29': 'วันอาสาฬหบูชา',
  '2026-07-30': 'วันเข้าพรรษา',
  '2026-08-12': 'วันแม่แห่งชาติ',
  '2026-10-13': 'วันนวมินทรมหาราช',
  '2026-10-23': 'วันปิยมหาราช',
  '2026-12-05': 'วันพ่อแห่งชาติ / วันชาติ',
  '2026-12-07': 'วันชดเชยวันพ่อแห่งชาติ',
  '2026-12-10': 'วันรัฐธรรมนูญ',
  '2026-12-31': 'วันสิ้นปี',

  // 2027
  '2027-01-01': 'วันขึ้นปีใหม่',
  '2027-02-21': 'วันมาฆบูชา',
  '2027-02-22': 'วันชดเชยวันมาฆบูชา',
  '2027-04-06': 'วันจักรี',
  '2027-04-13': 'วันสงกรานต์',
  '2027-04-14': 'วันสงกรานต์',
  '2027-04-15': 'วันสงกรานต์',
  '2027-05-01': 'วันแรงงานแห่งชาติ',
  '2027-05-03': 'วันชดเชยวันแรงงาน',
  '2027-05-04': 'วันฉัตรมงคล',
  '2027-05-20': 'วันวิสาขบูชา',
  '2027-06-03': 'วันเฉลิมพระชนมพรรษาสมเด็จพระบรมราชินี',
  '2027-07-18': 'วันอาสาฬหบูชา',
  '2027-07-19': 'วันเข้าพรรษา / ชดเชยวันอาสาฬหบูชา',
  '2027-07-28': 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว',
  '2027-08-12': 'วันแม่แห่งชาติ',
  '2027-10-13': 'วันนวมินทรมหาราช',
  '2027-10-23': 'วันปิยมหาราช',
  '2027-10-25': 'วันชดเชยวันปิยมหาราช',
  '2027-12-05': 'วันพ่อแห่งชาติ / วันชาติ',
  '2027-12-06': 'วันชดเชยวันพ่อแห่งชาติ',
  '2027-12-10': 'วันรัฐธรรมนูญ',
  '2027-12-31': 'วันสิ้นปี'
};

const THAI_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

const THAI_DAYS = [
  'วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'
];

export function getBangkokDateStr(offsetDays = 0) {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000 + offsetDays * 86400000);
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateParts(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return { y, m, d, dayOfWeek: dt.getUTCDay() };
}

export function formatThaiDate(dateStr) {
  const { y, m, d, dayOfWeek } = parseDateParts(dateStr);
  return `${THAI_DAYS[dayOfWeek]}ที่ ${d} ${THAI_MONTHS[m - 1]} ${y + 543}`;
}

export function getOperatingRules(dateStr, customHolidays = []) {
  const { dayOfWeek } = parseDateParts(dateStr);

  if (dayOfWeek === 0) {
    return { isClosed: true, reason: 'วันอาทิตย์ (ปิดทำการ)', slots: [] };
  }

  const publicHoliday = THAI_PUBLIC_HOLIDAYS[dateStr];
  if (publicHoliday) {
    return { isClosed: true, reason: `วันหยุดนักขัตฤกษ์: ${publicHoliday}`, slots: [] };
  }

  const custom = customHolidays.find((h) => h.date === dateStr);
  if (custom) {
    return { isClosed: true, reason: `วันหยุดพิเศษ: ${custom.reason}`, slots: [] };
  }

  if (dayOfWeek === 6) {
    return { isClosed: false, reason: 'วันเสาร์ (09:00 - 16:00 น.)', slots: SATURDAY_SLOTS };
  }

  return { isClosed: false, reason: 'วันทำการปกติ (รอบเย็น 18:00 - 20:00 น.)', slots: WEEKDAY_SLOTS };
}

export function resolveEndTime(time, serviceType = 'in_clinic') {
  const info = getServiceInfo(serviceType);
  const [hh, mm] = time.split(':').map(Number);
  const totalMin = hh * 60 + mm + info.durationMinutes;
  const endH = String(Math.floor(totalMin / 60) % 24).padStart(2, '0');
  const endM = String(totalMin % 60).padStart(2, '0');
  return `${endH}:${endM}`;
}

export function getUpcomingAvailabilitySummary(appointments = [], blockedSlots = [], customHolidays = [], days = 7) {
  const result = [];
  for (let i = 0; i < days; i++) {
    const dateStr = getBangkokDateStr(i);
    const rules = getOperatingRules(dateStr, customHolidays);
    if (rules.isClosed) {
      result.push({ date: dateStr, thaiDate: formatThaiDate(dateStr), isClosed: true, reason: rules.reason, availableTimes: [] });
      continue;
    }

    const availableTimes = rules.slots
      .filter((slot) => {
        const booked = appointments.some(
          (a) => a.date === dateStr && a.time === slot.time && a.status !== 'cancelled'
        );
        const blocked = blockedSlots.some((b) => b.date === dateStr && b.time === slot.time);
        return !booked && !blocked;
      })
      .map((s) => s.time);

    result.push({
      date: dateStr,
      thaiDate: formatThaiDate(dateStr),
      isClosed: false,
      availableTimes
    });
  }
  return result;
}

export function generateBookingCode(dateStr, existingAppointments = []) {
  const cleanDate = dateStr.replace(/-/g, '');
  const countOnDate = existingAppointments.filter((a) => a.date === dateStr).length;
  const seq = String(countOnDate + 1).padStart(2, '0');
  const rand = Math.floor(10 + Math.random() * 89);
  return `JJ-${cleanDate}-${seq}${rand}`;
}
