/**
 * JuneJai Clinic (จุนใจ คลินิก) - Core Application Logic
 * Single Page Booking & Admin Schedule Management
 */

(function () {
  'use strict';

  // --- Constants & Config ---
  const STORAGE_KEY = 'junejai_clinic_state_v6';
  const ADMIN_SESSION_KEY = 'junejai_admin_authenticated';

  const THAI_MONTHS = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];

  const THAI_DAYS = [
    'วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'
  ];

  // Default Standard Operating Slots
  // Mon - Fri: 18:00 - 20:00 (2 sessions of 45 mins with 15 min rest)
  const WEEKDAY_SLOTS = [
    { time: '18:00', endTime: '18:45', label: '18:00 - 18:45 น. (รอบเย็น 1)' },
    { time: '19:00', endTime: '19:45', label: '19:00 - 19:45 น. (รอบเย็น 2)' }
  ];

  // Saturday: 09:00 - 16:00 (6 sessions of 45 mins with 15 min rest, lunch break 12:00 - 13:00)
  const SATURDAY_SLOTS = [
    { time: '09:00', endTime: '09:45', label: '09:00 - 09:45 น. (รอบเช้า 1)' },
    { time: '10:00', endTime: '10:45', label: '10:00 - 10:45 น. (รอบเช้า 2)' },
    { time: '11:00', endTime: '11:45', label: '11:00 - 11:45 น. (รอบเช้า 3)' },
    { time: '13:00', endTime: '13:45', label: '13:00 - 13:45 น. (รอบบ่าย 1)' },
    { time: '14:00', endTime: '14:45', label: '14:00 - 14:45 น. (รอบบ่าย 2)' },
    { time: '15:00', endTime: '15:45', label: '15:00 - 15:45 น. (รอบบ่าย 3)' }
  ];

  // --- State Initialization ---
  function getInitialState() {
    // Generate current year and month for demo data
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const tm = String(tomorrow.getMonth() + 1).padStart(2, '0');
    const td = String(tomorrow.getDate()).padStart(2, '0');

    return {
      adminPin: '1234',
      customHolidays: [
        { date: `${y}-${m}-31`, reason: 'วันหยุดพิเศษประจำสิ้นเดือน' }
      ],
      blockedSlots: [
        { date: `${y}-${m}-${d}`, time: '18:00' }
      ],
      appointments: [
        {
          id: 'JJ-' + Date.now().toString().slice(-6),
          code: `JJ-${y}${m}${d}-01`,
          date: `${y}-${m}-${d}`,
          time: '18:00',
          endTime: '18:45',
          clientType: 'new',
          name: 'คุณพัชรา กิจไพศาล',
          phone: '0812345678',
          lineId: 'patchara_k',
          notes: 'ต้องการคำปรึกษาเรื่องความเครียดสะสมจากการทำงานและนอนไม่หลับ',
          status: 'confirmed',
          createdAt: new Date().toISOString()
        },
        {
          id: 'JJ-' + (Date.now() - 1000).toString().slice(-6),
          code: `JJ-${y}${tm}${td}-02`,
          date: `${y}-${tm}-${td}`,
          time: '19:00',
          endTime: '19:45',
          clientType: 'returning',
          name: 'คุณธีรพงษ์ วิเศษสุข',
          phone: '0898765432',
          lineId: 'teerapong_w',
          notes: 'ติดตามผลการปรับพฤติกรรมการนอนและเทคนิคผ่อนคลาย',
          status: 'confirmed',
          createdAt: new Date().toISOString()
        }
      ]
    };
  }

  let state = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return JSON.parse(raw);
      }
    } catch (e) {
      console.warn('Could not parse localStorage, resetting state:', e);
    }
    const initial = getInitialState();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
    } catch (e) {
      console.error('Failed to save to localStorage:', e);
    }
    return initial;
  }

  function saveState(newState) {
    state = newState;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error('Failed to save to localStorage:', e);
    }
  }

  state = loadState();

  // --- Phase 2: Cloud Sync State (Supabase via Vercel API) ---
  let cloudEnabled = false;
  let lineEnabled = false;
  let preselectedServiceType = 'in_clinic';
  const ADMIN_PIN_SESSION_KEY = 'junejai_admin_pin_token';

  const CLIENT_SERVICE_CATALOG = {
    in_clinic: {
      code: 'in_clinic',
      label: '🏥 ปรึกษาที่คลินิก (45 นาที)',
      shortLabel: '🏥 คลินิก (45 น.)',
      durationMinutes: 45,
      priceThb: 0,
      isPaidOnline: false
    },
    online_30: {
      code: 'online_30',
      label: '💻 ปรึกษาออนไลน์ 30 นาที (500 บาท)',
      shortLabel: '💻 ออนไลน์ 30 น. (500฿)',
      durationMinutes: 30,
      priceThb: 500,
      isPaidOnline: true
    },
    online_60: {
      code: 'online_60',
      label: '🌸 ปรึกษาออนไลน์ 60 นาที (900 บาท)',
      shortLabel: '🌸 ออนไลน์ 60 น. (900฿)',
      durationMinutes: 60,
      priceThb: 900,
      isPaidOnline: true
    },
    online_chat: {
      code: 'online_chat',
      label: '💬 พิมพ์แชท พูดคุยทางไลน์ (450 บาท / 1 ชั่วโมง)',
      shortLabel: '💬 พิมพ์แชท LINE (450฿ / 1 ชม.)',
      durationMinutes: 60,
      priceThb: 450,
      isPaidOnline: true
    },
    online_line: {
      code: 'online_line',
      label: '💬 พิมพ์แชท พูดคุยทางไลน์ (450 บาท / 1 ชั่วโมง)',
      shortLabel: '💬 พิมพ์แชท LINE (450฿ / 1 ชม.)',
      durationMinutes: 60,
      priceThb: 450,
      isPaidOnline: true
    }
  };

  function getClientServiceInfo(serviceType) {
    return CLIENT_SERVICE_CATALOG[serviceType] || CLIENT_SERVICE_CATALOG.in_clinic;
  }

  function isClientOnlinePaidService(serviceType) {
    return Boolean(getClientServiceInfo(serviceType).isPaidOnline);
  }

  function getSessionAdminPin() {
    return sessionStorage.getItem(ADMIN_PIN_SESSION_KEY) || state.adminPin || '1234';
  }

  function updateCloudBadge(statusText, isOnline) {
    const badge = document.getElementById('cloudSyncBadge');
    if (!badge) return;
    badge.textContent = statusText;
    badge.classList.toggle('online', Boolean(isOnline));
  }

  function resolveServiceEndTime(slot, serviceType) {
    const svc = getClientServiceInfo(serviceType);
    if (svc.isPaidOnline) {
      const [hh, mm] = slot.time.split(':').map(Number);
      const total = hh * 60 + mm + svc.durationMinutes;
      const eh = String(Math.floor(total / 60) % 24).padStart(2, '0');
      const em = String(total % 60).padStart(2, '0');
      return `${eh}:${em}`;
    }
    return slot.endTime;
  }

  async function syncFromCloud() {
    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      if (!res.ok) throw new Error('API unavailable');
      const data = await res.json();
      if (data && data.cloudEnabled) {
        cloudEnabled = true;
        lineEnabled = Boolean(data.lineEnabled);
        state.appointments = Array.isArray(data.appointments) ? data.appointments : [];
        state.blockedSlots = Array.isArray(data.blockedSlots) ? data.blockedSlots : [];
        state.customHolidays = Array.isArray(data.customHolidays) ? data.customHolidays : [];
        saveState(state);
        updateCloudBadge(
          lineEnabled
            ? '🟢 เชื่อมต่อ Supabase Cloud + LINE OA อัตโนมัติแล้ว'
            : '🟢 เชื่อมต่อฐานข้อมูลคลาวด์ Supabase แล้ว (Real-time)',
          true
        );
        renderCalendar();
        renderSelectedDateSlots();
        if (isAdminLoggedIn()) renderAdminDashboard();
      } else {
        cloudEnabled = false;
        updateCloudBadge('💾 โหมดฐานข้อมูลในเครื่อง (พร้อมเชื่อมต่อ Supabase เมื่อใส่ Env)', false);
      }
    } catch (err) {
      cloudEnabled = false;
      updateCloudBadge('💾 โหมดฐานข้อมูลในเครื่อง (พร้อมเชื่อมต่อ Supabase เมื่อ Deploy)', false);
    }
  }

  // --- Date Utility Helpers ---
  function formatDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseDateKey(str) {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function formatThaiFullDate(date) {
    const dayName = THAI_DAYS[date.getDay()];
    const dayNum = date.getDate();
    const monthName = THAI_MONTHS[date.getMonth()];
    const thaiYear = date.getFullYear() + 543;
    return `${dayName}ที่ ${dayNum} ${monthName} ${thaiYear}`;
  }

  function formatThaiShortDate(date) {
    const dayNum = date.getDate();
    const monthName = THAI_MONTHS[date.getMonth()].slice(0, 3) + '.';
    const thaiYear = date.getFullYear() + 543;
    return `${dayNum} ${monthName} ${thaiYear}`;
  }

  // --- Calendar State ---
  let currentDate = new Date();
  let currentMonth = currentDate.getMonth();
  let currentYear = currentDate.getFullYear();
  let selectedDateStr = formatDateKey(currentDate);
  let selectedSlot = null;

  // DOM Elements
  const calendarMonthTitle = document.getElementById('calendarMonthTitle');
  const calendarDaysGrid = document.getElementById('calendarDaysGrid');
  const calPrevBtn = document.getElementById('calPrevBtn');
  const calNextBtn = document.getElementById('calNextBtn');
  const calTodayBtn = document.getElementById('calTodayBtn');

  const selectedDateDisplay = document.getElementById('selectedDateDisplay');
  const selectedDateTypeNote = document.getElementById('selectedDateTypeNote');
  const dateStatusPill = document.getElementById('dateStatusPill');
  const slotsContainer = document.getElementById('slotsContainer');
  const proceedBookingBtn = document.getElementById('proceedBookingBtn');

  // Modals
  const bookingModalOverlay = document.getElementById('bookingModalOverlay');
  const closeBookingModalBtn = document.getElementById('closeBookingModalBtn');
  const modalSelectedDateTime = document.getElementById('modalSelectedDateTime');
  const clientBookingForm = document.getElementById('clientBookingForm');

  const successModalOverlay = document.getElementById('successModalOverlay');
  const closeSuccessModalBtn = document.getElementById('closeSuccessModalBtn');
  const confirmedBookingCode = document.getElementById('confirmedBookingCode');
  const confirmedDateTimeText = document.getElementById('confirmedDateTimeText');
  const lineShareConfirmationBtn = document.getElementById('lineShareConfirmationBtn');

  const openAdminModalBtn = document.getElementById('openAdminModalBtn');
  const adminModalOverlay = document.getElementById('adminModalOverlay');
  const closeAdminModalBtn = document.getElementById('closeAdminModalBtn');
  const adminLoginSection = document.getElementById('adminLoginSection');
  const adminDashboardSection = document.getElementById('adminDashboardSection');
  const adminLoginForm = document.getElementById('adminLoginForm');
  const adminPinInput = document.getElementById('adminPinInput');
  const adminLogoutBtn = document.getElementById('adminLogoutBtn');

  // Admin Dashboard Tabs & Controls
  const adminTabBtns = document.querySelectorAll('.admin-tab-btn');
  const adminTabContents = document.querySelectorAll('.admin-tab-content');
  const adminAppointmentsTbody = document.getElementById('adminAppointmentsTbody');
  const statTotalCount = document.getElementById('statTotalCount');
  const statTodayCount = document.getElementById('statTodayCount');
  const statPendingCount = document.getElementById('statPendingCount');
  const statConfirmedCount = document.getElementById('statConfirmedCount');

  // --- Automated Thai Public Holidays (2025 - 2027) ---
  const THAI_PUBLIC_HOLIDAYS = {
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
    '2027-05-03': 'วันชดเชยวันแรงงานแห่งชาติ',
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

  // --- Calendar Business Logic ---
  function getOperatingRulesForDate(date) {
    const dayOfWeek = date.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
    const dateStr = formatDateKey(date);

    // 1. Sunday check
    if (dayOfWeek === 0) {
      return {
        isClosed: true,
        reason: 'วันอาทิตย์: ปิดทำการ (วันหยุดประจำสัปดาห์)',
        slots: []
      };
    }

    // 2. Automated Thai Public Holiday check
    if (THAI_PUBLIC_HOLIDAYS[dateStr]) {
      return {
        isClosed: true,
        reason: `วันหยุดนักขัตฤกษ์: ${THAI_PUBLIC_HOLIDAYS[dateStr]} (ปิดทำการ)`,
        slots: []
      };
    }

    // 3. Custom admin holiday check
    const customHoliday = state.customHolidays.find(h => h.date === dateStr);
    if (customHoliday) {
      return {
        isClosed: true,
        reason: `วันหยุดพิเศษ: ${customHoliday.reason}`,
        slots: []
      };
    }

    // 4. Saturday vs Weekday
    if (dayOfWeek === 6) {
      return {
        isClosed: false,
        reason: 'วันเสาร์ (เปิดทำการ 09:00 - 16:00 น.)',
        slots: SATURDAY_SLOTS
      };
    } else {
      return {
        isClosed: false,
        reason: 'วันทำการปกติ (เปิดทำการรอบเย็น 18:00 - 20:00 น.)',
        slots: WEEKDAY_SLOTS
      };
    }
  }

  function getSlotStatus(dateStr, time) {
    // Check if slot is booked
    const isBooked = state.appointments.some(
      a => a.date === dateStr && a.time === time && a.status !== 'cancelled'
    );
    if (isBooked) return 'booked';

    // Check if slot is blocked by admin
    const isBlocked = state.blockedSlots.some(
      b => b.date === dateStr && b.time === time
    );
    if (isBlocked) return 'blocked';

    return 'available';
  }

  // --- Render Calendar Grid ---
  function renderCalendar() {
    const thaiYear = currentYear + 543;
    calendarMonthTitle.textContent = `${THAI_MONTHS[currentMonth]} ${thaiYear}`;

    calendarDaysGrid.innerHTML = '';

    const firstDay = new Date(currentYear, currentMonth, 1).getDay();
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const todayStr = formatDateKey(new Date());

    // Empty cells for alignment
    for (let i = 0; i < firstDay; i++) {
      const emptyCell = document.createElement('div');
      emptyCell.className = 'calendar-day-cell day-empty';
      calendarDaysGrid.appendChild(emptyCell);
    }

    // Actual day cells
    for (let day = 1; day <= daysInMonth; day++) {
      const cellDate = new Date(currentYear, currentMonth, day);
      const dateStr = formatDateKey(cellDate);
      const rules = getOperatingRulesForDate(cellDate);

      const cell = document.createElement('div');
      cell.className = 'calendar-day-cell';
      cell.dataset.date = dateStr;

      if (dateStr === todayStr) {
        cell.classList.add('day-today');
      }
      if (dateStr === selectedDateStr) {
        cell.classList.add('day-selected');
      }

      // Check past date
      const isPast = dateStr < todayStr;
      if (isPast) {
        cell.classList.add('day-past');
      }

      // Day Header with day number
      const header = document.createElement('div');
      header.className = 'day-cell-header';

      const numSpan = document.createElement('span');
      numSpan.className = 'day-number';
      numSpan.textContent = day;
      header.appendChild(numSpan);

      // Closed vs Open Status Badge
      const badge = document.createElement('div');
      badge.className = 'day-slots-badge';

      if (rules.isClosed) {
        cell.classList.add('day-closed');
        badge.classList.add('badge-closed');
        badge.textContent = cellDate.getDay() === 0 ? 'ปิดทำการ' : 'วันหยุด';
      } else {
        // Calculate available slots
        let availCount = 0;
        let totalCount = rules.slots.length;
        rules.slots.forEach(s => {
          if (getSlotStatus(dateStr, s.time) === 'available') {
            availCount++;
          }
        });

        if (availCount > 0) {
          badge.classList.add('badge-available');
          badge.textContent = `ว่าง ${availCount}/${totalCount}`;
        } else {
          badge.classList.add('badge-booked-full');
          badge.textContent = 'คิวเต็ม';
        }
      }

      cell.appendChild(header);
      cell.appendChild(badge);

      // Cell Click Listener
      cell.addEventListener('click', () => {
        selectedDateStr = dateStr;
        selectedSlot = null;
        proceedBookingBtn.disabled = true;
        renderCalendar();
        renderSelectedDateSlots();
      });

      calendarDaysGrid.appendChild(cell);
    }
  }

  // --- Render Time Slots for Selected Date ---
  function renderSelectedDateSlots() {
    const selDate = parseDateKey(selectedDateStr);
    const rules = getOperatingRulesForDate(selDate);

    selectedDateDisplay.textContent = formatThaiFullDate(selDate);
    selectedDateTypeNote.textContent = rules.reason;

    slotsContainer.innerHTML = '';

    if (rules.isClosed) {
      dateStatusPill.textContent = 'ปิดทำการ';
      dateStatusPill.style.background = 'var(--color-slot-closed-bg)';
      dateStatusPill.style.color = 'var(--color-slot-closed)';

      const closedMsg = document.createElement('div');
      closedMsg.style.padding = '30px 16px';
      closedMsg.style.textAlign = 'center';
      closedMsg.style.color = 'var(--color-text-muted)';
      closedMsg.innerHTML = `
        <div style="font-size: 2rem; margin-bottom: 8px;">🛋️</div>
        <strong>วันนี้คลินิกปิดทำการ</strong>
        <p style="font-size: 0.85rem; margin-top: 4px;">${rules.reason}</p>
        <p style="font-size: 0.8rem; margin-top: 10px; color: var(--color-peony);">กรุณาเลือกวันอื่นที่มีสัญลักษณ์ "มีรอบว่าง" ในปฏิทิน</p>
      `;
      slotsContainer.appendChild(closedMsg);
      proceedBookingBtn.disabled = true;
      return;
    }

    dateStatusPill.textContent = 'เปิดรับจอง';
    dateStatusPill.style.background = 'var(--color-slot-available-bg)';
    dateStatusPill.style.color = 'var(--color-slot-available)';

    rules.slots.forEach(slot => {
      const status = getSlotStatus(selectedDateStr, slot.time);

      const item = document.createElement('div');
      item.className = 'slot-card-item';

      if (status === 'booked') {
        item.classList.add('slot-booked', 'slot-disabled');
      } else if (status === 'blocked') {
        item.classList.add('slot-blocked', 'slot-disabled');
      }

      if (selectedSlot && selectedSlot.time === slot.time) {
        item.classList.add('slot-selected');
      }

      let badgeHtml = '';
      if (status === 'available') {
        badgeHtml = '<span class="slot-status-badge avail">🟢 ว่าง</span>';
      } else if (status === 'booked') {
        badgeHtml = '<span class="slot-status-badge booked">🔴 มีผู้จองแล้ว</span>';
      } else {
        badgeHtml = '<span class="slot-status-badge blocked">🔒 เจ้าหน้าที่ปิดรอบ</span>';
      }

      item.innerHTML = `
        <div class="slot-card-left">
          <div class="slot-time-icon">⏰</div>
          <div>
            <div class="slot-time-text">${slot.time} - ${slot.endTime} น.</div>
            <div class="slot-duration-hint">${slot.label} (45 นาที)</div>
          </div>
        </div>
        <div>
          ${badgeHtml}
        </div>
      `;

      if (status === 'available') {
        item.addEventListener('click', () => {
          document.querySelectorAll('.slot-card-item').forEach(el => el.classList.remove('slot-selected'));
          item.classList.add('slot-selected');
          selectedSlot = slot;
          proceedBookingBtn.disabled = false;
        });
      }

      slotsContainer.appendChild(item);
    });
  }

  // --- Calendar Navigation Listeners ---
  calPrevBtn.addEventListener('click', () => {
    currentMonth--;
    if (currentMonth < 0) {
      currentMonth = 11;
      currentYear--;
    }
    renderCalendar();
  });

  calNextBtn.addEventListener('click', () => {
    currentMonth++;
    if (currentMonth > 11) {
      currentMonth = 0;
      currentYear++;
    }
    renderCalendar();
  });

  calTodayBtn.addEventListener('click', () => {
    const today = new Date();
    currentMonth = today.getMonth();
    currentYear = today.getFullYear();
    selectedDateStr = formatDateKey(today);
    selectedSlot = null;
    proceedBookingBtn.disabled = true;
    renderCalendar();
    renderSelectedDateSlots();
  });

  // --- Booking Modal Flow ---
  proceedBookingBtn.addEventListener('click', () => {
    if (!selectedSlot) return;

    const targetRadio = document.querySelector(`input[name="serviceType"][value="${preselectedServiceType}"]`);
    if (targetRadio) targetRadio.checked = true;
    updateServiceTypeUI();

    bookingModalOverlay.classList.add('active');
  });

  // Handle Booking Modal Open & Service Type Preselection
  const onlinePaymentNotice = document.getElementById('onlinePaymentNotice');
  const onlinePaymentNoticeTitle = document.getElementById('onlinePaymentNoticeTitle');
  const confirmedServiceLabel = document.getElementById('confirmedServiceLabel');
  const successPaymentNotice = document.getElementById('successPaymentNotice');
  const successPaymentTitle = document.getElementById('successPaymentTitle');
  const successPromptPayText = document.getElementById('successPromptPayText');

  function updateServiceTypeUI() {
    const selectedService = document.querySelector('input[name="serviceType"]:checked')?.value || 'in_clinic';
    const svc = getClientServiceInfo(selectedService);
    if (onlinePaymentNotice) {
      onlinePaymentNotice.style.display = svc.isPaidOnline ? 'block' : 'none';
    }
    if (onlinePaymentNoticeTitle && svc.isPaidOnline) {
      onlinePaymentNoticeTitle.textContent = `บริการ ${svc.label}:`;
    }
    if (selectedSlot && selectedDateStr) {
      const selDate = parseDateKey(selectedDateStr);
      const endT = resolveServiceEndTime(selectedSlot, selectedService);
      const suffix = svc.isPaidOnline ? ` (${svc.shortLabel})` : ' (ที่คลินิก 45 นาที)';
      modalSelectedDateTime.textContent = `${formatThaiFullDate(selDate)} เวลา ${selectedSlot.time} - ${endT} น.${suffix}`;
    }
  }

  document.querySelectorAll('input[name="serviceType"]').forEach(radio => {
    radio.addEventListener('change', updateServiceTypeUI);
  });

  document.querySelectorAll('.btn-select-service-tier').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetService = btn.dataset.selectService || 'online_30';
      preselectedServiceType = targetService;
      const radio = document.querySelector(`input[name="serviceType"][value="${targetService}"]`);
      if (radio) radio.checked = true;
      updateServiceTypeUI();
      const bookingSection = document.getElementById('booking');
      if (bookingSection) {
        bookingSection.scrollIntoView({ behavior: 'smooth' });
      }
    });
  });

  closeBookingModalBtn.addEventListener('click', () => {
    bookingModalOverlay.classList.remove('active');
  });

  bookingModalOverlay.addEventListener('click', (e) => {
    if (e.target === bookingModalOverlay) {
      bookingModalOverlay.classList.remove('active');
    }
  });

  // Handle Booking Form Submission (Cloud + Local Fallback)
  clientBookingForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    if (!selectedSlot) {
      alert('กรุณาเลือกรอบเวลาที่ต้องการจอง');
      return;
    }

    const serviceType = document.querySelector('input[name="serviceType"]:checked')?.value || 'in_clinic';
    const svc = getClientServiceInfo(serviceType);
    const isOnline = svc.isPaidOnline;
    const clientType = document.querySelector('input[name="clientType"]:checked').value;
    const fullName = document.getElementById('clientFullName').value.trim();
    const phone = document.getElementById('clientPhone').value.trim();
    const lineId = document.getElementById('clientLineId').value.trim();
    const notes = document.getElementById('clientNotes').value.trim();
    const acceptNonMed = document.getElementById('acceptNonMedication').checked;

    if (!lineId) {
      alert('กรุณากรอกข้อมูล LINE ID');
      document.getElementById('clientLineId').focus();
      return;
    }

    if (!notes) {
      alert('กรุณากรอกประเด็นที่สบายใจจะแจ้งเบื้องต้น');
      document.getElementById('clientNotes').focus();
      return;
    }

    if (!acceptNonMed) {
      alert('กรุณาทำเครื่องหมายยินยอมรับทราบเงื่อนไขการนัดหมายของคลินิก');
      return;
    }

    // Check again if slot was taken in the meantime
    if (getSlotStatus(selectedDateStr, selectedSlot.time) !== 'available') {
      alert('ขออภัย รอบเวลานี้เพิ่งมีผู้ทำการจองไปแล้ว กรุณาเลือกรอบเวลาอื่น');
      bookingModalOverlay.classList.remove('active');
      renderCalendar();
      renderSelectedDateSlots();
      return;
    }

    const endTime = resolveServiceEndTime(selectedSlot, serviceType);
    let createdAppointment = null;
    let promptpayInfo = 'พร้อมเพย์ 080-479-5449 (จุนใจ คลินิก)';

    if (cloudEnabled) {
      const submitBtn = clientBookingForm.querySelector('button[type="submit"]');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'กำลังบันทึกคิวลงฐานข้อมูลคลาวด์...';
      }
      try {
        const res = await fetch('/api/appointments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            date: selectedDateStr,
            time: selectedSlot.time,
            serviceType,
            clientType,
            name: fullName,
            phone,
            lineId,
            notes,
            source: 'web'
          })
        });
        const data = await res.json();
        if (!res.ok) {
          alert(data.error || 'ไม่สามารถจองคิวได้ กรุณาลองใหม่อีกครั้ง');
          await syncFromCloud();
          return;
        }
        createdAppointment = data.appointment;
        if (data.promptpayInfo) promptpayInfo = data.promptpayInfo;
        state.appointments.push(createdAppointment);
        saveState(state);
      } catch (err) {
        console.error('Cloud booking error:', err);
        alert('การเชื่อมต่อคลาวด์ขัดข้อง กรุณาลองใหม่อีกครั้ง');
        return;
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'ยืนยันการจองคิวรับคำปรึกษา';
        }
      }
    } else {
      const cleanDate = selectedDateStr.replace(/-/g, '');
      const randomSuffix = Math.floor(10 + Math.random() * 90);
      const bookingCode = `JJ-${cleanDate}-${randomSuffix}`;
      createdAppointment = {
        id: 'JJ-' + Date.now().toString(),
        code: bookingCode,
        date: selectedDateStr,
        time: selectedSlot.time,
        endTime: endTime,
        serviceType: serviceType,
        durationMinutes: svc.durationMinutes,
        priceThb: svc.priceThb,
        paymentStatus: isOnline ? 'unpaid' : 'not_required',
        clientType: clientType,
        name: fullName,
        phone: phone,
        lineId: lineId,
        notes: notes,
        aiSummary: buildLocalCaseSummary({ name: fullName, notes: notes }),
        status: 'pending', // STRICT RULE: Customer bookings ALWAYS wait for Staff confirmation!
        source: 'web',
        createdAt: new Date().toISOString()
      };
      state.appointments.push(createdAppointment);
      saveState(state);
    }

    const bookingCode = createdAppointment.code;

    // Close booking modal
    bookingModalOverlay.classList.remove('active');
    clientBookingForm.reset();
    preselectedServiceType = 'in_clinic';
    if (onlinePaymentNotice) onlinePaymentNotice.style.display = 'none';

    // Show Confirmation / Success Modal
    confirmedBookingCode.textContent = bookingCode;
    const selDate = parseDateKey(selectedDateStr);
    confirmedDateTimeText.textContent = `${formatThaiFullDate(selDate)} เวลา ${selectedSlot.time} - ${endTime} น.`;
    if (confirmedServiceLabel) {
      confirmedServiceLabel.textContent = svc.label;
    }
    if (successPaymentNotice) {
      successPaymentNotice.style.display = isOnline ? 'block' : 'none';
      if (successPaymentTitle && isOnline) {
        successPaymentTitle.textContent = `💳 ชำระค่าบริการ ${svc.priceThb} บาท (${svc.shortLabel}):`;
      }
      if (successPromptPayText) successPromptPayText.textContent = promptpayInfo;
    }
    const openCounselingFromSuccess = document.getElementById('openCounselingRoomFromSuccessBtn');
    if (openCounselingFromSuccess) {
      openCounselingFromSuccess.style.display = isOnline ? 'inline-flex' : 'none';
      openCounselingFromSuccess.dataset.code = bookingCode;
    }

    // Setup LINE notify URL with complete appointment payload
    const clientTypeLabel = clientType === 'new' ? '🌱 ผู้รับบริการรายใหม่' : '🌿 ผู้รับบริการรายเก่า';
    const serviceLabelText = svc.label;
    const lineMessage = encodeURIComponent(
      `🌸 นัดหมายคิวใหม่ - จุนใจ คลินิก (JuneJai Clinic)\n` +
      `━━━━━━━━━━━━━━━━━━\n` +
      `📌 รหัสคิว: ${bookingCode}\n` +
      `🛎️ บริการ: ${serviceLabelText}\n` +
      `👤 สถานะ: ${clientTypeLabel}\n` +
      `👤 ชื่อผู้รับบริการ: ${fullName}\n` +
      `📞 เบอร์โทรศัพท์: ${phone}\n` +
      `💬 LINE ID: ${lineId}\n` +
      `🗓️ วันที่นัดหมาย: ${formatThaiFullDate(selDate)}\n` +
      `⏱️ รอบเวลา: ${selectedSlot.time} - ${endTime} น.\n` +
      `📝 ประเด็นที่ปรึกษา: ${notes}\n` +
      (isOnline ? `💳 ค่าบริการรับคำปรึกษา: ${svc.priceThb} บาท (${svc.durationMinutes} นาที)\n` : '') +
      `━━━━━━━━━━━━━━━━━━\n` +
      `📍 ที่อยู่: 141/1 ม.1 ซอย ประภัสสร ถ.บรมอาสน์ ต.ท่าเสา อ.เมือง จ.อุตรดิตถ์ 53000\n` +
      `*(ส่งข้อมูลอัตโนมัติจากระบบจองคิวออนไลน์)*`
    );
    const lineTargetUrl = `https://line.me/R/ti/p/~junejaiclinic?text=${lineMessage}`;
    lineShareConfirmationBtn.href = lineTargetUrl;

    // Automatically trigger opening LINE when LINE OA Push is not yet active
    if (!lineEnabled) {
      try {
        window.open(lineTargetUrl, '_blank');
      } catch (err) {
        console.log('Auto open popup handled by browser', err);
      }
    }

    successModalOverlay.classList.add('active');

    // Refresh calendar & slots
    selectedSlot = null;
    proceedBookingBtn.disabled = true;
    renderCalendar();
    renderSelectedDateSlots();
  });

  closeSuccessModalBtn.addEventListener('click', () => {
    successModalOverlay.classList.remove('active');
  });

  successModalOverlay.addEventListener('click', (e) => {
    if (e.target === successModalOverlay) {
      successModalOverlay.classList.remove('active');
    }
  });

  // --- LINE QR Code Modal Handlers ---
  const qrCodeModalOverlay = document.getElementById('qrCodeModalOverlay');
  const openQrModalBtn = document.getElementById('openQrModalBtn');
  const openQrFromSuccessBtn = document.getElementById('openQrFromSuccessBtn');
  const closeQrModalBtn = document.getElementById('closeQrModalBtn');
  const dismissQrModalBtn = document.getElementById('dismissQrModalBtn');

  function openQrModal() {
    if (qrCodeModalOverlay) {
      qrCodeModalOverlay.classList.add('active');
    }
  }

  function closeQrModal() {
    if (qrCodeModalOverlay) {
      qrCodeModalOverlay.classList.remove('active');
    }
  }

  if (openQrModalBtn) openQrModalBtn.addEventListener('click', openQrModal);
  if (openQrFromSuccessBtn) openQrFromSuccessBtn.addEventListener('click', openQrModal);
  if (closeQrModalBtn) closeQrModalBtn.addEventListener('click', closeQrModal);
  if (dismissQrModalBtn) dismissQrModalBtn.addEventListener('click', closeQrModal);
  if (qrCodeModalOverlay) {
    qrCodeModalOverlay.addEventListener('click', (e) => {
      if (e.target === qrCodeModalOverlay) {
        closeQrModal();
      }
    });
  }

  // --- Website AI Chat Assistant & 1-Hour Online Counseling Room (Option A) ---
  const aiChatModalOverlay = document.getElementById('aiChatModalOverlay');
  const openAiChatFloatingBtn = document.getElementById('openAiChatFloatingBtn');
  const openAiChatBannerBtn = document.getElementById('openAiChatBannerBtn');
  const openCounselingRoomFromSuccessBtn = document.getElementById('openCounselingRoomFromSuccessBtn');
  const closeAiChatModalBtn = document.getElementById('closeAiChatModalBtn');
  const aiChatTabBtns = document.querySelectorAll('.ai-chat-tab-btn');
  const aiTabBooking = document.getElementById('aiTabBooking');
  const aiTabCounseling = document.getElementById('aiTabCounseling');

  // Booking Chat Elements
  const aiBookingMessages = document.getElementById('aiBookingMessages');
  const aiBookingChatForm = document.getElementById('aiBookingChatForm');
  const aiBookingInput = document.getElementById('aiBookingInput');
  const aiBookingSendBtn = document.getElementById('aiBookingSendBtn');
  const aiBookingCreatedCard = document.getElementById('aiBookingCreatedCard');
  const aiCreatedCodeText = document.getElementById('aiCreatedCodeText');
  const aiCreatedLineBtn = document.getElementById('aiCreatedLineBtn');

  // Counseling Room Elements
  const counselingCodeInput = document.getElementById('counselingCodeInput');
  const checkCounselingCodeBtn = document.getElementById('checkCounselingCodeBtn');
  const counselingStatusBox = document.getElementById('counselingStatusBox');
  const counselingStatusText = document.getElementById('counselingStatusText');
  const counselingTimerBadge = document.getElementById('counselingTimerBadge');
  const counselingPaymentActions = document.getElementById('counselingPaymentActions');
  const counselingPromptPaySpan = document.getElementById('counselingPromptPaySpan');
  const counselingSendSlipLineBtn = document.getElementById('counselingSendSlipLineBtn');
  const refreshCounselingStatusBtn = document.getElementById('refreshCounselingStatusBtn');
  const aiCounselingMessages = document.getElementById('aiCounselingMessages');
  const aiCounselingChatForm = document.getElementById('aiCounselingChatForm');
  const aiCounselingInput = document.getElementById('aiCounselingInput');
  const aiCounselingSendBtn = document.getElementById('aiCounselingSendBtn');

  let activeCounselingCode = '';
  let counselingExpiresAtMs = 0;
  let counselingTimerInterval = null;

  function getWebChatSessionId() {
    const key = 'junejai_webchat_session_id';
    let id = localStorage.getItem(key);
    if (!id) {
      id = 'wc-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      localStorage.setItem(key, id);
    }
    return id;
  }

  function switchAiTab(tabName) {
    aiChatTabBtns.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.aiTab === tabName);
    });
    if (aiTabBooking) aiTabBooking.style.display = tabName === 'booking' ? 'flex' : 'none';
    if (aiTabCounseling) aiTabCounseling.style.display = tabName === 'counseling' ? 'flex' : 'none';
  }

  function openAiChatModal(initialTab = 'booking', prefillCode = '') {
    if (!aiChatModalOverlay) return;
    switchAiTab(initialTab);
    aiChatModalOverlay.classList.add('active');
    if (prefillCode && counselingCodeInput) {
      counselingCodeInput.value = prefillCode;
      checkCounselingRoomStatus(prefillCode);
    }
  }

  function closeAiChatModal() {
    if (aiChatModalOverlay) aiChatModalOverlay.classList.remove('active');
  }

  if (openAiChatFloatingBtn) openAiChatFloatingBtn.addEventListener('click', () => openAiChatModal('booking'));
  if (openAiChatBannerBtn) openAiChatBannerBtn.addEventListener('click', () => openAiChatModal('booking'));
  if (closeAiChatModalBtn) closeAiChatModalBtn.addEventListener('click', closeAiChatModal);
  if (aiChatModalOverlay) {
    aiChatModalOverlay.addEventListener('click', (e) => {
      if (e.target === aiChatModalOverlay) closeAiChatModal();
    });
  }
  if (openCounselingRoomFromSuccessBtn) {
    openCounselingRoomFromSuccessBtn.addEventListener('click', () => {
      const code = openCounselingRoomFromSuccessBtn.dataset.code || '';
      successModalOverlay.classList.remove('active');
      openAiChatModal('counseling', code);
    });
  }

  aiChatTabBtns.forEach(btn => {
    btn.addEventListener('click', () => switchAiTab(btn.dataset.aiTab));
  });

  function appendChatBubble(container, role, text) {
    if (!container) return null;
    const div = document.createElement('div');
    div.className = `ai-msg-bubble ${role}`;
    div.textContent = text;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
    return div;
  }

  function buildLocalCaseSummary(apt, chatTexts = []) {
    const combined = `${apt.notes || ''} ${chatTexts.join(' ')}`;
    const cats = [];
    if (/งาน|เหนื่อย|กดดัน|ออฟฟิศ|เรียน|burnout/i.test(combined)) cats.push('ความเครียดภาระงาน/การเรียน');
    if (/นอนไม่หลับ|หลับยาก|เพลีย/.test(combined)) cats.push('ปัญหาการนอนหลับ');
    if (/แฟน|ครอบครัว|ความสัมพันธ์|ทะเลาะ/.test(combined)) cats.push('ความสัมพันธ์/ครอบครัว');
    if (/เศร้า|ซึม|ท้อ|ร้องไห้/.test(combined)) cats.push('อารมณ์เศร้า/ท้อแท้');
    if (/กังวล|คิดมาก|แพนิก/.test(combined)) cats.push('ความวิตกกังวล');
    if (cats.length === 0) cats.push('ปรึกษาสุขภาพใจทั่วไป');
    const isRisk = /ฆ่าตัวตาย|ไม่อยากอยู่แล้ว|อยากตาย|ทำร้ายตัวเอง/.test(combined);
    return [
      `• หมวดหมู่ประเด็นหลัก: ${cats.join(', ')}`,
      `• ระดับความเร่งด่วน: ${isRisk ? '🔴 เฝ้าระวังสูง (ควรติดต่อดูแลเร่งด่วน)' : '🟢 ปกติ (ติดตามตามเวลานัดหมาย)'}`,
      `• ประเด็นที่แจ้งตอนจอง: "${apt.notes || '-'}"`,
      chatTexts.length > 0 ? `• ข้อความสำคัญจากห้องแชท (${chatTexts.length} ข้อความ): "${chatTexts.slice(-2).join(' / ')}"` : '',
      `• ข้อเสนอแนะสำหรับเจ้าหน้าที่/คุณหมอ: เปิดบทสนทนารับฟังประเด็นข้างต้นอย่างไม่ตัดสิน และสำรวจปัจจัยกระตุ้นร่วมกับผู้รับบริการ`
    ].filter(Boolean).join('\n');
  }

  // Local Stateful Thai Booking Assistant Fallback (so AI ALWAYS answers & books even offline!)
  let localAiDraft = {};
  function getLocalOpenDays(daysCount = 7) {
    const list = [];
    const base = new Date();
    for (let i = 0; i < daysCount; i++) {
      const dt = new Date(base);
      dt.setDate(base.getDate() + i);
      const dStr = formatDateKey(dt);
      const rules = getOperatingRulesForDate(dt);
      if (rules.isClosed) continue;
      const availTimes = rules.slots
        .filter(s => getSlotStatus(dStr, s.time) === 'available')
        .map(s => s.time);
      if (availTimes.length > 0) {
        list.push({ date: dStr, thaiDate: formatThaiFullDate(dt), availableTimes: availTimes });
      }
    }
    return list;
  }

  function runLocalThaiBookingFallback(text) {
    const msg = text.trim();
    if (msg === 'รีเซ็ต' || msg === 'เริ่มใหม่') {
      localAiDraft = {};
      return {
        replyText:
          'เริ่มบทสนทนาใหม่เรียบร้อยครับ 🌸 เลือกรูปแบบบริการที่ต้องการจองได้เลยครับ:\n' +
          '• ปรึกษาออนไลน์ 30 นาที (500 บาท)\n' +
          '• ปรึกษาออนไลน์ 60 นาที (900 บาท)\n' +
          '• พิมพ์แชท พูดคุยทางไลน์ (450 บาท / 1 ชั่วโมง)\n' +
          '• เข้าพบที่คลินิก (45 นาที)'
      };
    }
    const openDays = getLocalOpenDays(10);
    const availStr = openDays.slice(0, 4).map(d => `• ${d.thaiDate} (${d.date}): ว่าง ${d.availableTimes.join(', ')} น.`).join('\n');

    if (/เช็ก.*ว่าง|วัน.*ว่าง|รอบ.*ว่าง/.test(msg) && !/จอง/.test(msg) && !localAiDraft.expected) {
      return {
        replyText:
          `🗓️ ตารางวันเวลาว่างล่าสุดของ จุนใจ คลินิก:\n${availStr || 'ไม่มีรอบว่างในช่วงนี้'}\n\n` +
          `💰 ค่าใช้จ่ายรับคำปรึกษาออนไลน์:\n• ออนไลน์ 30 นาที = 500 บาท\n• ออนไลน์ 60 นาที = 900 บาท\n• พิมพ์แชท พูดคุยทางไลน์ = 450 บาท / 1 ชั่วโมง\n• เข้าพบที่คลินิก = 45 นาที`
      };
    }

    if (localAiDraft.awaitingConfirm && /^(ยืนยัน|ตกลง|ใช่|ครับ|ค่ะ|ok)/i.test(msg)) {
      const svc = getClientServiceInfo(localAiDraft.serviceType);
      const [hh, mm] = localAiDraft.time.split(':').map(Number);
      const totalM = hh * 60 + mm + svc.durationMinutes;
      const endTime = `${String(Math.floor(totalM / 60) % 24).padStart(2, '0')}:${String(totalM % 60).padStart(2, '0')}`;
      const code = `JJ-${localAiDraft.date.replace(/-/g, '')}-${Math.floor(10 + Math.random() * 89)}`;
      const created = {
        id: 'JJ-AI-' + Date.now(),
        code,
        date: localAiDraft.date,
        time: localAiDraft.time,
        endTime,
        serviceType: svc.code,
        durationMinutes: svc.durationMinutes,
        priceThb: svc.priceThb,
        paymentStatus: svc.isPaidOnline ? 'unpaid' : 'not_required',
        clientType: 'new',
        name: localAiDraft.name,
        phone: localAiDraft.phone,
        lineId: localAiDraft.lineId || '-',
        notes: localAiDraft.notes,
        aiSummary: buildLocalCaseSummary({ notes: localAiDraft.notes }),
        status: 'pending',
        source: 'web_ai',
        createdAt: new Date().toISOString()
      };
      state.appointments.push(created);
      saveState(state);
      localAiDraft = {};
      renderCalendar();
      renderSelectedDateSlots();
      if (isAdminLoggedIn()) renderAdminDashboard();
      return {
        bookingCreated: created,
        lineShareUrl: `https://line.me/R/ti/p/~junejaiclinic?text=${encodeURIComponent(`แจ้งรหัสคิว ${created.code} (${created.name} • ${svc.shortLabel}) รอเจ้าหน้าที่ยืนยันครับ`)}`,
        replyText: `✅ AI บันทึกคำขอจองคิวลงตารางเว็บไซต์เรียบร้อยแล้วครับ!\n📌 รหัสคิว: ${created.code}\n🛎️ บริการ: ${svc.label}\n⏳ สถานะ: รอเจ้าหน้าที่คลินิกยืนยันการลงนัด\n🗓️ วันที่ ${created.date} เวลา ${created.time}-${created.endTime} น.`
      };
    }

    if (/ออนไลน์\s*30|30\s*นาที|500/.test(msg)) localAiDraft.serviceType = 'online_30';
    else if (/ออนไลน์\s*60|60\s*นาที|900/.test(msg)) localAiDraft.serviceType = 'online_60';
    else if (/พิม.*แชท|แชท.*ไลน์|พูดคุยทางไลน์|450|แชท/.test(msg)) localAiDraft.serviceType = 'online_chat';
    else if (/คลินิก|เข้าพบ/.test(msg)) localAiDraft.serviceType = 'in_clinic';

    const iso = msg.match(/\b(202\d-\d{2}-\d{2})\b/);
    if (iso) localAiDraft.date = iso[1];
    else if (msg.includes('วันนี้') && openDays[0]) localAiDraft.date = openDays[0].date;
    else if (msg.includes('พรุ่งนี้') && openDays[0]) localAiDraft.date = openDays[0].date;

    const tm = msg.match(/\b(0?[9]|1[0-9]):00\b/);
    if (tm) localAiDraft.time = `${String(Number(tm[1])).padStart(2, '0')}:00`;
    else if (/6\s*โมงเย็น/.test(msg)) localAiDraft.time = '18:00';
    else if (/ทุ่ม/.test(msg)) localAiDraft.time = '19:00';

    const ph = msg.match(/(0\d{8,9})/);
    if (ph) localAiDraft.phone = ph[1];

    const nm = msg.match(/(?:ชื่อ)\s*([ก-๙a-zA-Z]+(?:\s+[ก-๙a-zA-Z]+)?)/);
    if (nm) localAiDraft.name = nm[1];
    else if (localAiDraft.expected === 'name' && msg.length >= 2) localAiDraft.name = msg;
    else if (localAiDraft.expected === 'lineId') localAiDraft.lineId = msg;
    else if (localAiDraft.expected === 'notes') localAiDraft.notes = msg;

    if (!localAiDraft.serviceType) {
      localAiDraft.expected = 'serviceType';
      return {
        replyText:
          'ต้องการจองรับคำปรึกษารูปแบบไหนครับ?\n' +
          '1️⃣ พิมพ์ "ออนไลน์ 30 นาที" (ราคา 500 บาท)\n' +
          '2️⃣ พิมพ์ "ออนไลน์ 60 นาที" (ราคา 900 บาท)\n' +
          '3️⃣ พิมพ์ "พิมพ์แชทไลน์ 450" (ราคา 450 บาท / 1 ชั่วโมง)\n' +
          '4️⃣ พิมพ์ "เข้าคลินิก" (45 นาที ชำระที่คลินิก)'
      };
    }
    if (!localAiDraft.date) {
      localAiDraft.expected = 'date';
      return { replyText: `กรุณาเลือกวันที่สะดวกจากตารางว่างครับ:\n${availStr}\n(พิมพ์วันที่ เช่น "${openDays[0]?.date || '2026-12-18'} 18:00")` };
    }
    if (!localAiDraft.time) {
      localAiDraft.expected = 'time';
      const dObj = openDays.find(d => d.date === localAiDraft.date);
      return { replyText: `สะดวกเวลาไหนครับ? (ว่าง: ${dObj ? dObj.availableTimes.join(', ') : '18:00, 19:00'} น.)` };
    }
    if (!localAiDraft.name) {
      localAiDraft.expected = 'name';
      return { replyText: '👤 ขอทราบชื่อ หรือชื่อเล่นของคุณครับ?' };
    }
    if (!localAiDraft.phone) {
      localAiDraft.expected = 'phone';
      return { replyText: '📞 ขอทราบเบอร์โทรศัพท์ติดต่อ (9-10 หลัก) ครับ?' };
    }
    if (!localAiDraft.lineId) {
      localAiDraft.expected = 'lineId';
      return { replyText: '💬 ขอทราบ LINE ID ของคุณครับ (หากไม่มี พิมพ์ "-")' };
    }
    if (!localAiDraft.notes) {
      localAiDraft.expected = 'notes';
      return { replyText: '📝 แจ้งประเด็นที่ต้องการปรึกษาเบื้องต้นสั้นๆ ได้เลยครับ' };
    }

    localAiDraft.expected = null;
    localAiDraft.awaitingConfirm = true;
    const draftSvc = getClientServiceInfo(localAiDraft.serviceType);
    return {
      replyText: `📋 ตรวจสอบข้อมูลก่อนส่งคำขอจองครับ:\n• บริการ: ${draftSvc.label}\n• วัน-เวลา: ${localAiDraft.date} เวลา ${localAiDraft.time} น.\n• ชื่อ: ${localAiDraft.name} (${localAiDraft.phone})\n• ประเด็น: ${localAiDraft.notes}\n\n👉 พิมพ์ "ยืนยัน" เพื่อให้ AI ลงคิวเข้าระบบ (รอเจ้าหน้าที่กดยืนยันนัดหมาย) ครับ`
    };
  }

  async function sendBookingChatMessage(messageText) {
    const text = String(messageText || '').trim();
    if (!text) return;

    appendChatBubble(aiBookingMessages, 'user', text);
    if (aiBookingInput) aiBookingInput.value = '';
    if (aiBookingSendBtn) aiBookingSendBtn.disabled = true;
    const typingEl = appendChatBubble(aiBookingMessages, 'assistant', 'กำลังตรวจสอบข้อมูลตารางนัดหมาย...');

    try {
      const res = await fetch('/api/ai-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'booking',
          sessionId: getWebChatSessionId(),
          message: text
        })
      });
      const data = await res.json();
      if (!res.ok) {
        // Fallback to local stateful Thai booking engine if cloud API is not active yet
        const localRes = runLocalThaiBookingFallback(text);
        typingEl.textContent = localRes.replyText;
        if (localRes.bookingCreated && aiBookingCreatedCard && aiCreatedCodeText && aiCreatedLineBtn) {
          aiCreatedCodeText.textContent = `✅ บันทึกคิว ${localRes.bookingCreated.code} (รอเจ้าหน้าที่ยืนยัน)`;
          aiCreatedLineBtn.href = localRes.lineShareUrl;
          aiBookingCreatedCard.style.display = 'flex';
        }
        return;
      }

      typingEl.textContent = data.replyText || 'ยินดีให้บริการครับ';

      if (data.bookingCreated) {
        await syncFromCloud();
        if (aiBookingCreatedCard && aiCreatedCodeText && aiCreatedLineBtn) {
          aiCreatedCodeText.textContent = `✅ บันทึกคิว ${data.bookingCreated.code} (รอเจ้าหน้าที่ยืนยัน)`;
          if (data.lineShareUrl) aiCreatedLineBtn.href = data.lineShareUrl;
          aiBookingCreatedCard.style.display = 'flex';
        }
        if (isClientOnlinePaidService(data.bookingCreated.serviceType) && counselingCodeInput) {
          counselingCodeInput.value = data.bookingCreated.code;
        }
      }
    } catch (err) {
      const localRes = runLocalThaiBookingFallback(text);
      typingEl.textContent = localRes.replyText;
      if (localRes.bookingCreated && aiBookingCreatedCard && aiCreatedCodeText && aiCreatedLineBtn) {
        aiCreatedCodeText.textContent = `✅ บันทึกคิว ${localRes.bookingCreated.code} (รอเจ้าหน้าที่ยืนยัน)`;
        aiCreatedLineBtn.href = localRes.lineShareUrl;
        aiBookingCreatedCard.style.display = 'flex';
      }
    } finally {
      if (aiBookingSendBtn) aiBookingSendBtn.disabled = false;
    }
  }

  if (aiBookingChatForm) {
    aiBookingChatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      sendBookingChatMessage(aiBookingInput.value);
    });
  }

  document.querySelectorAll('.ai-chip-btn').forEach(chip => {
    chip.addEventListener('click', () => {
      sendBookingChatMessage(chip.dataset.prompt);
    });
  });

  function stopCounselingTimer() {
    if (counselingTimerInterval) {
      clearInterval(counselingTimerInterval);
      counselingTimerInterval = null;
    }
  }

  function startCounselingTimer(expiresAtIso) {
    stopCounselingTimer();
    counselingExpiresAtMs = new Date(expiresAtIso).getTime();

    const tick = () => {
      const remSec = Math.max(0, Math.ceil((counselingExpiresAtMs - Date.now()) / 1000));
      const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
      const ss = String(remSec % 60).padStart(2, '0');
      if (counselingTimerBadge) {
        counselingTimerBadge.style.display = 'inline-block';
        counselingTimerBadge.textContent = `⏱️ ${mm}:${ss}`;
      }
      if (remSec <= 0) {
        stopCounselingTimer();
        if (aiCounselingInput) {
          aiCounselingInput.disabled = true;
          aiCounselingInput.placeholder = 'ครบรอบเวลาให้คำปรึกษาออนไลน์แล้ว';
        }
        if (aiCounselingSendBtn) aiCounselingSendBtn.disabled = true;
        if (counselingStatusText) {
          counselingStatusText.innerHTML = '🌸 <strong>ครบรอบเวลาให้คำปรึกษาออนไลน์แล้ว</strong> ขอบคุณที่ไว้วางใจ จุนใจ คลินิก ครับ';
        }
      }
    };

    tick();
    counselingTimerInterval = setInterval(tick, 1000);
  }

  async function checkCounselingRoomStatus(codeArg) {
    const code = String(codeArg || counselingCodeInput?.value || '').trim().toUpperCase();
    if (!code) {
      alert('กรุณากรอกรหัสคิวของคุณ (เช่น JJ-20261212-01)');
      return;
    }

    try {
      const res = await fetch(`/api/ai-chat?code=${encodeURIComponent(code)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.found) {
        stopCounselingTimer();
        counselingStatusBox?.classList.remove('active');
        if (counselingTimerBadge) counselingTimerBadge.style.display = 'none';
        if (counselingPaymentActions) counselingPaymentActions.style.display = 'none';
        if (counselingStatusText) {
          counselingStatusText.textContent = data.error || 'ไม่พบรหัสคิวนี้ในระบบ กรุณาตรวจสอบอีกครั้ง';
        }
        return;
      }

      activeCounselingCode = data.appointment.code;
      if (data.promptpayInfo && counselingPromptPaySpan) {
        counselingPromptPaySpan.textContent = data.promptpayInfo;
      }
      if (data.lineShareUrl && counselingSendSlipLineBtn) {
        counselingSendSlipLineBtn.href = data.lineShareUrl;
      }

      const svc = getClientServiceInfo(data.appointment.serviceType);
      const reqPrice = data.appointment.priceThb || svc.priceThb;

      if (!svc.isPaidOnline) {
        stopCounselingTimer();
        counselingStatusBox?.classList.remove('active');
        if (counselingTimerBadge) counselingTimerBadge.style.display = 'none';
        if (counselingPaymentActions) counselingPaymentActions.style.display = 'none';
        counselingStatusText.innerHTML = `รหัส <strong>${data.appointment.code}</strong> เป็นคิวเข้าพบที่คลินิก (${data.appointment.thaiDate} ${data.appointment.time} น.)`;
        return;
      }

      // Populate saved history if any
      if (Array.isArray(data.history) && data.history.length > 0 && aiCounselingMessages) {
        aiCounselingMessages.innerHTML = '';
        data.history.forEach(m => appendChatBubble(aiCounselingMessages, m.role === 'assistant' ? 'assistant' : 'user', m.text));
      }

      if (data.sessionStatus === 'active' && data.expiresAt && data.remainingSeconds > 0) {
        counselingStatusBox?.classList.add('active');
        if (counselingPaymentActions) counselingPaymentActions.style.display = 'none';
        counselingStatusText.innerHTML = `🟢 <strong>เปิดรอบให้คำปรึกษาออนไลน์แล้ว</strong> (${data.appointment.name} • ${svc.shortLabel} • รหัส ${data.appointment.code})`;
        if (aiCounselingInput) {
          aiCounselingInput.disabled = false;
          aiCounselingInput.placeholder = 'พิมพ์เล่าเรื่องที่ต้องการระบายหรือขอคำแนะนำได้เลยครับ...';
          aiCounselingInput.focus();
        }
        if (aiCounselingSendBtn) aiCounselingSendBtn.disabled = false;
        startCounselingTimer(data.expiresAt);
      } else if (data.sessionStatus === 'expired') {
        stopCounselingTimer();
        counselingStatusBox?.classList.remove('active');
        if (counselingTimerBadge) counselingTimerBadge.style.display = 'none';
        if (counselingPaymentActions) counselingPaymentActions.style.display = 'none';
        if (aiCounselingInput) aiCounselingInput.disabled = true;
        if (aiCounselingSendBtn) aiCounselingSendBtn.disabled = true;
        counselingStatusText.innerHTML = `🌸 รหัส <strong>${data.appointment.code}</strong> ครบรอบเวลาให้คำปรึกษา (${svc.durationMinutes} นาที) แล้วครับ`;
      } else {
        stopCounselingTimer();
        counselingStatusBox?.classList.remove('active');
        if (counselingTimerBadge) counselingTimerBadge.style.display = 'none';
        if (counselingPaymentActions) counselingPaymentActions.style.display = 'block';
        if (aiCounselingInput) {
          aiCounselingInput.disabled = true;
          aiCounselingInput.placeholder = `รอเจ้าหน้าที่กดยืนยันชำระ ${reqPrice} บาท เพื่อเปิดห้องสนทนา (${svc.durationMinutes} นาที)`;
        }
        if (aiCounselingSendBtn) aiCounselingSendBtn.disabled = true;
        counselingStatusText.innerHTML = `⏳ รหัส <strong>${data.appointment.code}</strong> (${svc.shortLabel}) รอยืนยันการชำระค่าบริการ <strong>${reqPrice} บาท</strong>`;
      }
    } catch (err) {
      if (counselingStatusText) {
        counselingStatusText.textContent = 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ตรวจสอบรหัสคิวได้ในขณะนี้';
      }
    }
  }

  if (checkCounselingCodeBtn) {
    checkCounselingCodeBtn.addEventListener('click', () => checkCounselingRoomStatus());
  }
  if (refreshCounselingStatusBtn) {
    refreshCounselingStatusBtn.addEventListener('click', () => checkCounselingRoomStatus(activeCounselingCode));
  }

  if (aiCounselingChatForm) {
    aiCounselingChatForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = aiCounselingInput.value.trim();
      if (!text || !activeCounselingCode) return;

      appendChatBubble(aiCounselingMessages, 'user', text);
      aiCounselingInput.value = '';
      aiCounselingSendBtn.disabled = true;
      const typingEl = appendChatBubble(aiCounselingMessages, 'assistant', 'กำลังรับฟัง...');

      try {
        const res = await fetch('/api/ai-chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'counseling',
            bookingCode: activeCounselingCode,
            message: text
          })
        });
        const data = await res.json();
        if (!res.ok) {
          typingEl.textContent = data.error || 'ไม่สามารถส่งข้อความได้ กรุณาตรวจสอบสถานะรหัสคิวอีกครั้ง';
          return;
        }
        typingEl.textContent = data.replyText || 'ผมรับฟังอยู่นะครับ';
        if (data.sessionStatus === 'expired') {
          stopCounselingTimer();
          aiCounselingInput.disabled = true;
          aiCounselingSendBtn.disabled = true;
          return;
        }
      } catch (err) {
        typingEl.textContent = 'การเชื่อมต่อขัดข้องชั่วคราว กรุณาลองส่งข้อความอีกครั้งครับ';
      } finally {
        if (!aiCounselingInput.disabled) aiCounselingSendBtn.disabled = false;
      }
    });
  }

  // --- Admin Portal Flow ---
  function isAdminLoggedIn() {
    return sessionStorage.getItem(ADMIN_SESSION_KEY) === 'true';
  }

  function showAdminView() {
    if (isAdminLoggedIn()) {
      adminLoginSection.style.display = 'none';
      adminDashboardSection.style.display = 'block';
      renderAdminDashboard();
    } else {
      adminLoginSection.style.display = 'block';
      adminDashboardSection.style.display = 'none';
      adminPinInput.value = '';
      adminPinInput.focus();
    }
  }

  openAdminModalBtn.addEventListener('click', () => {
    showAdminView();
    adminModalOverlay.classList.add('active');
  });

  closeAdminModalBtn.addEventListener('click', () => {
    adminModalOverlay.classList.remove('active');
  });

  adminModalOverlay.addEventListener('click', (e) => {
    if (e.target === adminModalOverlay) {
      adminModalOverlay.classList.remove('active');
    }
  });

  // Admin PIN Login
  adminLoginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const enteredPin = adminPinInput.value.trim();

    if (cloudEnabled) {
      try {
        const res = await fetch('/api/schedule', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'verify_pin', pin: enteredPin })
        });
        const data = await res.json();
        if (data.valid) {
          sessionStorage.setItem(ADMIN_SESSION_KEY, 'true');
          sessionStorage.setItem(ADMIN_PIN_SESSION_KEY, enteredPin);
          showAdminView();
          return;
        }
      } catch (err) {
        console.error('Admin PIN verify error:', err);
      }
      alert('รหัส PIN ไม่ถูกต้อง (ค่าเริ่มต้นคือ 1234)');
      adminPinInput.value = '';
      adminPinInput.focus();
      return;
    }

    if (enteredPin === state.adminPin) {
      sessionStorage.setItem(ADMIN_SESSION_KEY, 'true');
      sessionStorage.setItem(ADMIN_PIN_SESSION_KEY, enteredPin);
      showAdminView();
    } else {
      alert('รหัส PIN ไม่ถูกต้อง (ค่าเริ่มต้นคือ 1234)');
      adminPinInput.value = '';
      adminPinInput.focus();
    }
  });

  // Admin Logout
  adminLogoutBtn.addEventListener('click', () => {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    sessionStorage.removeItem(ADMIN_PIN_SESSION_KEY);
    showAdminView();
  });

  // Admin Tab Navigation
  adminTabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      adminTabBtns.forEach(b => b.classList.remove('active'));
      adminTabContents.forEach(c => (c.style.display = 'none'));

      btn.classList.add('active');
      const targetId = btn.dataset.tab;
      const targetContent = document.getElementById(targetId);
      if (targetContent) {
        targetContent.style.display = 'block';
      }
    });
  });

  // --- Admin Dashboard Rendering ---
  function renderAdminDashboard() {
    const todayStr = formatDateKey(new Date());

    // Stats
    statTotalCount.textContent = state.appointments.length;
    statTodayCount.textContent = state.appointments.filter(a => a.date === todayStr && a.status !== 'cancelled').length;
    statPendingCount.textContent = state.appointments.filter(a => a.status === 'pending').length;
    statConfirmedCount.textContent = state.appointments.filter(a => a.status === 'confirmed').length;

    // Table & Phase 3 Revenue Dashboard
    renderAdminAppointmentsTable();
    renderHolidaysAndBlocksList();
    renderAdminRevenueDashboard();
  }

  function renderAdminAppointmentsTable() {
    adminAppointmentsTbody.innerHTML = '';

    if (state.appointments.length === 0) {
      adminAppointmentsTbody.innerHTML = `
        <tr>
          <td colspan="7" style="text-align: center; padding: 24px; color: var(--color-text-muted);">
            ยังไม่มีรายการนัดหมายในระบบ
          </td>
        </tr>
      `;
      return;
    }

    // Sort by date & time descending
    const sorted = [...state.appointments].sort((a, b) => {
      return (b.date + b.time).localeCompare(a.date + a.time);
    });

    sorted.forEach(item => {
      const tr = document.createElement('tr');
      const dateObj = parseDateKey(item.date);
      const thaiShort = formatThaiShortDate(dateObj);

      const statusBadge = item.status === 'confirmed'
        ? '<span class="slot-status-badge avail">ยืนยันแล้ว</span>'
        : item.status === 'cancelled'
        ? '<span class="slot-status-badge booked">ยกเลิกแล้ว</span>'
        : '<span class="slot-status-badge blocked">รอยืนยัน</span>';

      const typeBadge = item.clientType === 'new'
        ? '<span style="color: var(--color-pine); font-weight: 600;">🌱 รายใหม่</span>'
        : '<span style="color: var(--color-peony-dark); font-weight: 600;">🌿 รายเก่า</span>';

      const svc = getClientServiceInfo(item.serviceType);
      const itemPrice = Number(item.priceThb) || svc.priceThb;
      const serviceBadge = svc.isPaidOnline
        ? `<br><span style="font-size: 0.75rem; color: #05963f; font-weight: 600;">${svc.shortLabel}</span>`
        : '<br><span style="font-size: 0.75rem; color: var(--color-text-muted);">🏥 คลินิก (45 น.)</span>';

      const sourceTag = item.source === 'phone'
        ? '<br><small style="color: var(--color-peony-dark); font-weight: 600;">📞 โทรจอง</small>'
        : item.source === 'web_ai'
        ? '<br><small style="color: #05963f;">🤖 แชท AI</small>'
        : item.source === 'line_ai'
        ? '<br><small style="color: #05963f;">🤖 LINE AI</small>'
        : item.source === 'admin'
        ? '<br><small style="color: var(--color-text-light);">👤 แอดมิน</small>'
        : '';

      const rescheduleNote = item.rescheduledFrom
        ? `<br><small style="color: #B45309; font-weight: 600;">🔄 ขอเลื่อนจาก ${item.rescheduledFrom}</small>`
        : '';

      const isOnlineUnpaid = svc.isPaidOnline && item.paymentStatus !== 'paid' && item.status !== 'cancelled';

      tr.innerHTML = `
        <td><strong>${item.code}</strong>${sourceTag}</td>
        <td>${thaiShort} <br><small style="color: var(--color-text-muted);">${item.time} - ${item.endTime} น.</small>${rescheduleNote}</td>
        <td>${typeBadge}${serviceBadge}</td>
        <td>${item.name}</td>
        <td><a href="tel:${item.phone}" style="color: var(--color-lake); font-weight: 600;">${item.phone}</a></td>
        <td>${statusBadge}${svc.isPaidOnline ? `<br><small style="color:${item.paymentStatus === 'paid' ? '#15803D' : '#B45309'};">${item.paymentStatus === 'paid' ? `💳 ชำระ ${itemPrice}฿ แล้ว` : `⏳ รอชำระ ${itemPrice}฿`}</small>` : ''}</td>
        <td>
          <div class="admin-action-btn-group">
            <button class="btn-table-action" style="background: #E8F3EC; color: var(--color-pine);" data-action="view_summary" data-id="${item.id}" title="ดูบทสรุปประเด็นเคสโดย AI">
              📝 สรุป AI
            </button>
            ${isOnlineUnpaid ? `
              <button class="btn-table-action" style="background: #06C755; color: #FFF;" data-action="activate_online" data-id="${item.id}" title="ยืนยันชำระ ${itemPrice} บาท และเปิดสิทธิ์ปรึกษา ${svc.durationMinutes} นาที">
                เปิด ${svc.durationMinutes} น.
              </button>
            ` : ''}
            ${item.status === 'pending' && !isOnlineUnpaid ? `
              <button class="btn-table-action" style="background: var(--color-pine); color: #FFF;" data-action="confirm" data-id="${item.id}" title="เจ้าหน้าที่ยืนยันการลงนัดคิวนี้">
                ยืนยันนัด
              </button>
            ` : ''}
            ${item.status !== 'cancelled' ? `
              <button class="btn-table-action cancel" data-action="cancel" data-id="${item.id}" title="ยกเลิกคิวนี้">
                ยกเลิก
              </button>
            ` : ''}
            <button class="btn-table-action" style="background: #E5E1DB; color: #333;" data-action="delete" data-id="${item.id}" title="ลบคิวนี้ออกจากฐานข้อมูล">
              ลบ
            </button>
          </div>
        </td>
      `;

      adminAppointmentsTbody.appendChild(tr);
    });

    // Action buttons inside table
    adminAppointmentsTbody.querySelectorAll('.btn-table-action').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const action = e.target.dataset.action;
        const id = e.target.dataset.id;
        handleAppointmentAction(action, id);
      });
    });
  }

  let activeSummaryAptId = null;
  const adminAiSummaryBox = document.getElementById('adminAiSummaryBox');
  const adminAiSummaryTitle = document.getElementById('adminAiSummaryTitle');
  const adminAiSummaryContent = document.getElementById('adminAiSummaryContent');
  const adminRegenAiSummaryBtn = document.getElementById('adminRegenAiSummaryBtn');
  const adminCloseAiSummaryBtn = document.getElementById('adminCloseAiSummaryBtn');

  if (adminCloseAiSummaryBtn) {
    adminCloseAiSummaryBtn.addEventListener('click', () => {
      if (adminAiSummaryBox) adminAiSummaryBox.style.display = 'none';
      activeSummaryAptId = null;
    });
  }

  if (adminRegenAiSummaryBtn) {
    adminRegenAiSummaryBtn.addEventListener('click', async () => {
      if (!activeSummaryAptId) return;
      adminRegenAiSummaryBtn.disabled = true;
      adminRegenAiSummaryBtn.textContent = 'กำลังวิเคราะห์ด้วย AI...';
      try {
        if (cloudEnabled) {
          const res = await fetch('/api/appointments', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
            body: JSON.stringify({ id: activeSummaryAptId, generateAiSummary: true })
          });
          const data = await res.json();
          if (res.ok && data.appointment) {
            await syncFromCloud();
            adminAiSummaryContent.textContent = data.appointment.aiSummary || 'ไม่มีข้อมูลสรุป';
          }
        } else {
          const target = state.appointments.find(a => a.id === activeSummaryAptId);
          if (target) {
            target.aiSummary = buildLocalCaseSummary(target);
            saveState(state);
            adminAiSummaryContent.textContent = target.aiSummary;
          }
        }
      } finally {
        adminRegenAiSummaryBtn.disabled = false;
        adminRegenAiSummaryBtn.textContent = '🤖 วิเคราะห์สรุปใหม่ด้วย AI';
      }
    });
  }

  async function handleAppointmentAction(action, id) {
    if (action === 'view_summary') {
      const target = state.appointments.find(a => a.id === id);
      if (!target || !adminAiSummaryBox) return;
      activeSummaryAptId = id;
      adminAiSummaryTitle.textContent = `📝 บทสรุปประเด็นเคสโดย AI — ${target.code} (${target.name})`;
      adminAiSummaryContent.textContent = target.aiSummary || buildLocalCaseSummary(target);
      adminAiSummaryBox.style.display = 'block';
      adminAiSummaryBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    if (action === 'activate_online') {
      const target = state.appointments.find(a => a.id === id);
      const svc = getClientServiceInfo(target?.serviceType);
      const reqPrice = Number(target?.priceThb) || svc.priceThb || 450;
      const durMins = Number(target?.durationMinutes) || svc.durationMinutes || 60;
      if (!confirm(`ยืนยันว่าได้รับชำระเงิน ${reqPrice} บาทแล้ว และเปิดสิทธิ์ให้คำปรึกษาออนไลน์ (${durMins} นาที)?`)) return;
      if (cloudEnabled) {
        const res = await fetch('/api/appointments', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
          body: JSON.stringify({ id, status: 'confirmed', paymentStatus: 'paid', activateOnlineSession: true })
        });
        if (!res.ok) {
          alert('ไม่สามารถอัปเดตสถานะบนคลาวด์ได้');
          return;
        }
        await syncFromCloud();
        alert(`ยืนยันชำระ ${reqPrice} บาท และเปิดรอบปรึกษาออนไลน์ (${durMins} นาที) เรียบร้อยแล้ว`);
        return;
      }
      if (target) {
        target.status = 'confirmed';
        target.paymentStatus = 'paid';
        saveState(state);
        renderAdminDashboard();
        renderCalendar();
      }
      return;
    }

    if (action === 'confirm') {
      if (cloudEnabled) {
        await fetch('/api/appointments', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
          body: JSON.stringify({ id, status: 'confirmed' })
        });
        await syncFromCloud();
        return;
      }
      const target = state.appointments.find(a => a.id === id);
      if (target) {
        target.status = 'confirmed';
        saveState(state);
        renderAdminDashboard();
      }
      return;
    }

    if (action === 'cancel') {
      if (confirm('คุณต้องการยกเลิกการนัดหมายนี้หรือไม่?')) {
        if (cloudEnabled) {
          await fetch('/api/appointments', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
            body: JSON.stringify({ id, status: 'cancelled' })
          });
          await syncFromCloud();
          return;
        }
        const target = state.appointments.find(a => a.id === id);
        if (target) {
          target.status = 'cancelled';
          saveState(state);
          renderAdminDashboard();
          renderCalendar();
          renderSelectedDateSlots();
        }
      }
    } else if (action === 'delete') {
      if (confirm('คำเตือน: คุณต้องการลบข้อมูลการนัดหมายนี้อย่างถาวรหรือไม่?')) {
        if (cloudEnabled) {
          await fetch(`/api/appointments?id=${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: { 'x-admin-pin': getSessionAdminPin() }
          });
          await syncFromCloud();
          return;
        }
        state.appointments = state.appointments.filter(a => a.id !== id);
        saveState(state);
        renderAdminDashboard();
        renderCalendar();
        renderSelectedDateSlots();
      }
    }
  }

  // Render Custom Holidays & Blocked Slots lists
  function renderHolidaysAndBlocksList() {
    const holidaysContainer = document.getElementById('adminHolidaysList');
    holidaysContainer.innerHTML = '';
    state.customHolidays.forEach((h, index) => {
      const pill = document.createElement('div');
      pill.style.cssText = 'background: #FFF; border: 1px solid var(--color-surface-border); padding: 4px 10px; border-radius: 9999px; font-size: 0.8rem; display: flex; align-items: center; gap: 6px;';
      pill.innerHTML = `
        <span>🗓️ ${h.date} (${h.reason})</span>
        <button style="color: var(--color-peony); font-weight: bold;" data-idx="${index}">✕</button>
      `;
      pill.querySelector('button').addEventListener('click', async () => {
        if (cloudEnabled) {
          await fetch('/api/schedule', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
            body: JSON.stringify({ action: 'remove_holiday', date: h.date })
          });
          await syncFromCloud();
          return;
        }
        state.customHolidays.splice(index, 1);
        saveState(state);
        renderHolidaysAndBlocksList();
        renderCalendar();
      });
      holidaysContainer.appendChild(pill);
    });

    const blocksContainer = document.getElementById('adminBlockedSlotsList');
    blocksContainer.innerHTML = '';
    state.blockedSlots.forEach((b, index) => {
      const pill = document.createElement('div');
      pill.style.cssText = 'background: #FFF; border: 1px solid var(--color-surface-border); padding: 4px 10px; border-radius: 9999px; font-size: 0.8rem; display: flex; align-items: center; gap: 6px;';
      pill.innerHTML = `
        <span>🔒 ${b.date} เวลา ${b.time} น.</span>
        <button style="color: var(--color-peony); font-weight: bold;" data-idx="${index}">✕</button>
      `;
      pill.querySelector('button').addEventListener('click', async () => {
        if (cloudEnabled) {
          await fetch('/api/schedule', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
            body: JSON.stringify({ action: 'unblock_slot', date: b.date, time: b.time })
          });
          await syncFromCloud();
          return;
        }
        state.blockedSlots.splice(index, 1);
        saveState(state);
        renderHolidaysAndBlocksList();
        renderCalendar();
        renderSelectedDateSlots();
      });
      blocksContainer.appendChild(pill);
    });
  }

  // Add Special Holiday
  document.getElementById('adminAddHolidayBtn').addEventListener('click', async () => {
    const dateInput = document.getElementById('adminHolidayDateInput');
    const reasonInput = document.getElementById('adminHolidayReasonInput');
    if (!dateInput.value) {
      alert('กรุณาเลือกวันที่');
      return;
    }
    const reason = reasonInput.value.trim() || 'วันหยุดทำการพิเศษ';
    if (cloudEnabled) {
      await fetch('/api/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
        body: JSON.stringify({ action: 'add_holiday', date: dateInput.value, reason })
      });
      await syncFromCloud();
    } else {
      state.customHolidays.push({ date: dateInput.value, reason: reason });
      saveState(state);
      renderHolidaysAndBlocksList();
      renderCalendar();
    }
    dateInput.value = '';
    reasonInput.value = '';
    alert('บันทึกวันหยุดทำการพิเศษเรียบร้อยแล้ว');
  });

  // Block Slot
  document.getElementById('adminBlockSlotBtn').addEventListener('click', async () => {
    const dateInput = document.getElementById('adminBlockDateInput');
    const timeInput = document.getElementById('adminBlockTimeInput');
    if (!dateInput.value || !timeInput.value) {
      alert('กรุณาระบุทั้งวันที่และเวลาที่ต้องการล็อก');
      return;
    }
    if (cloudEnabled) {
      await fetch('/api/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
        body: JSON.stringify({ action: 'block_slot', date: dateInput.value, time: timeInput.value })
      });
      await syncFromCloud();
    } else {
      state.blockedSlots.push({ date: dateInput.value, time: timeInput.value });
      saveState(state);
      renderHolidaysAndBlocksList();
      renderCalendar();
      renderSelectedDateSlots();
    }
    alert(`ล็อกรอบเวลา ${timeInput.value} น. ของวันที่ ${dateInput.value} เรียบร้อยแล้ว`);
  });

  // Manual Phone-in Booking by Staff
  document.getElementById('adminManualBookingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const date = document.getElementById('manualDate').value;
    const time = document.getElementById('manualTime').value;
    const serviceType = document.getElementById('manualServiceType')?.value || 'in_clinic';
    const svc = getClientServiceInfo(serviceType);
    const clientType = document.getElementById('manualClientType').value;
    const name = document.getElementById('manualName').value.trim();
    const phone = document.getElementById('manualPhone').value.trim();
    const notes = document.getElementById('manualNotes').value.trim();

    if (cloudEnabled) {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
        body: JSON.stringify({
          date,
          time,
          serviceType,
          clientType,
          name,
          phone,
          lineId: '-',
          notes: notes ? `(โทรจองผ่านเจ้าหน้าที่) ${notes}` : '(โทรจองผ่านเจ้าหน้าที่)',
          status: 'confirmed',
          source: 'phone'
        })
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'ไม่สามารถลงบันทึกคิวได้');
        return;
      }
      alert(`ลงบันทึกการนัดหมายทางโทรศัพท์ รหัส ${data.appointment.code} สำเร็จ`);
      document.getElementById('adminManualBookingForm').reset();
      await syncFromCloud();
      return;
    }

    const cleanDate = date.replace(/-/g, '');
    const bookingCode = `JJ-${cleanDate}-P${Math.floor(10 + Math.random() * 90)}`;
    const [hh, mm] = time.split(':').map(Number);
    const totalM = hh * 60 + mm + svc.durationMinutes;
    const endTime = `${String(Math.floor(totalM / 60) % 24).padStart(2, '0')}:${String(totalM % 60).padStart(2, '0')}`;

    const newAppointment = {
      id: 'JJ-' + Date.now().toString(),
      code: bookingCode,
      date: date,
      time: time,
      endTime: endTime,
      serviceType: svc.code,
      durationMinutes: svc.durationMinutes,
      priceThb: svc.priceThb,
      paymentStatus: svc.isPaidOnline ? 'unpaid' : 'not_required',
      clientType: clientType,
      name: name,
      phone: phone,
      lineId: '-',
      notes: notes ? `(โทรจองผ่านเจ้าหน้าที่) ${notes}` : '(โทรจองผ่านเจ้าหน้าที่)',
      aiSummary: buildLocalCaseSummary({ name, notes }),
      status: 'confirmed',
      source: 'phone',
      createdAt: new Date().toISOString()
    };

    state.appointments.push(newAppointment);
    saveState(state);

    alert(`ลงบันทึกการนัดหมายทางโทรศัพท์ รหัส ${bookingCode} สำเร็จ`);
    document.getElementById('adminManualBookingForm').reset();
    renderAdminDashboard();
    renderCalendar();
    renderSelectedDateSlots();
  });

  // Change Admin PIN
  document.getElementById('changePinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPin = document.getElementById('newPinInput').value.trim();
    if (newPin.length < 4) {
      alert('รหัส PIN ต้องมีความยาวอย่างน้อย 4 หลัก');
      return;
    }
    if (cloudEnabled) {
      const res = await fetch('/api/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
        body: JSON.stringify({ action: 'update_pin', newPin })
      });
      if (!res.ok) {
        alert('ไม่สามารถเปลี่ยนรหัส PIN บนคลาวด์ได้');
        return;
      }
      sessionStorage.setItem(ADMIN_PIN_SESSION_KEY, newPin);
    }
    state.adminPin = newPin;
    saveState(state);
    alert('เปลี่ยนรหัสผ่าน PIN สำหรับเจ้าหน้าที่สำเร็จแล้ว');
    document.getElementById('newPinInput').value = '';
  });

  // Export CSV
  document.getElementById('adminExportCsvBtn').addEventListener('click', () => {
    if (state.appointments.length === 0) {
      alert('ไม่มีข้อมูลนัดหมายสำหรับส่งออก');
      return;
    }
    let csvContent = 'data:text/csv;charset=utf-8,\uFEFF';
    csvContent += 'BookingCode,Date,Time,ClientType,Name,Phone,LineID,Status,Notes\n';

    state.appointments.forEach(a => {
      const row = [
        `"${a.code}"`,
        `"${a.date}"`,
        `"${a.time}"`,
        `"${a.clientType}"`,
        `"${a.name}"`,
        `"${a.phone}"`,
        `"${a.lineId || '-'}"`,
        `"${a.status}"`,
        `"${(a.notes || '').replace(/"/g, '""')}"`
      ].join(',');
      csvContent += row + '\n';
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `JuneJai_Appointments_${formatDateKey(new Date())}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  });

  // Export JSON Backup
  document.getElementById('adminExportJsonBtn').addEventListener('click', () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(state, null, 2));
    const dlAnchorElem = document.createElement('a');
    dlAnchorElem.setAttribute('href', dataStr);
    dlAnchorElem.setAttribute('download', `JuneJai_Backup_${formatDateKey(new Date())}.json`);
    dlAnchorElem.click();
  });

  // Import JSON Backup
  document.getElementById('adminImportJsonInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function (event) {
      try {
        const imported = JSON.parse(event.target.result);
        if (imported && Array.isArray(imported.appointments)) {
          saveState(imported);
          alert('นำเข้าข้อมูลสำเร็จเรียบร้อยแล้ว');
          renderAdminDashboard();
          renderCalendar();
          renderSelectedDateSlots();
        } else {
          alert('รูปแบบไฟล์ JSON ไม่ถูกต้อง');
        }
      } catch (err) {
        alert('เกิดข้อผิดพลาดในการอ่านไฟล์ JSON: ' + err.message);
      }
    };
    reader.readAsText(file);
  });

  // Reset to initial
  document.getElementById('adminResetDataBtn').addEventListener('click', () => {
    if (confirm('คำเตือน: คุณต้องการรีเซ็ตข้อมูลทั้งหมดกลับเป็นค่าเริ่มต้นหรือไม่?')) {
      const initial = getInitialState();
      saveState(initial);
      alert('รีเซ็ตข้อมูลกลับเป็นค่าเริ่มต้นเรียบร้อยแล้ว');
      renderAdminDashboard();
      renderCalendar();
      renderSelectedDateSlots();
    }
  });

  document.getElementById('adminRefreshBtn').addEventListener('click', async () => {
    if (cloudEnabled) {
      await syncFromCloud();
    } else {
      renderAdminDashboard();
    }
  });

  // ==========================================================================
  // Phase 3A: Admin Revenue Dashboard & Google Sheets Sync
  // ==========================================================================
  const revPaidTotal = document.getElementById('revPaidTotal');
  const revPendingTotal = document.getElementById('revPendingTotal');
  const revOnlineCount = document.getElementById('revOnlineCount');
  const revClinicCount = document.getElementById('revClinicCount');
  const adminMonthlyRevenueTbody = document.getElementById('adminMonthlyRevenueTbody');
  const sheetsWebhookUrlInput = document.getElementById('sheetsWebhookUrlInput');
  const customGeminiKeyInput = document.getElementById('customGeminiKeyInput');
  const saveIntegrationConfigBtn = document.getElementById('saveIntegrationConfigBtn');
  const syncGoogleSheetsNowBtn = document.getElementById('syncGoogleSheetsNowBtn');
  const exportRevenueCsvBtn = document.getElementById('exportRevenueCsvBtn');
  const sheetsSyncStatusMsg = document.getElementById('sheetsSyncStatusMsg');

  function computeClientRevenueSummary(appointments = []) {
    const active = appointments.filter(a => a.status !== 'cancelled');
    const onlineList = active.filter(a => isClientOnlinePaidService(a.serviceType));
    const clinicList = active.filter(a => !isClientOnlinePaidService(a.serviceType));
    const paidThb = active
      .filter(a => a.paymentStatus === 'paid')
      .reduce((s, a) => s + (Number(a.priceThb) || getClientServiceInfo(a.serviceType).priceThb || 0), 0);
    const pendingThb = onlineList
      .filter(a => a.paymentStatus !== 'paid')
      .reduce((s, a) => s + (Number(a.priceThb) || getClientServiceInfo(a.serviceType).priceThb || 0), 0);

    const monthMap = {};
    appointments.forEach(a => {
      const mk = String(a.date || '').slice(0, 7) || 'ไม่ระบุ';
      if (!monthMap[mk]) {
        monthMap[mk] = { month: mk, total: 0, clinic: 0, online: 0, paidThb: 0, pendingThb: 0 };
      }
      monthMap[mk].total += 1;
      if (a.status === 'cancelled') return;
      const svc = getClientServiceInfo(a.serviceType);
      const itemPrice = Number(a.priceThb) || svc.priceThb || 0;
      if (svc.isPaidOnline) {
        monthMap[mk].online += 1;
        if (a.paymentStatus === 'paid') monthMap[mk].paidThb += itemPrice;
        else monthMap[mk].pendingThb += itemPrice;
      } else {
        monthMap[mk].clinic += 1;
      }
    });

    return {
      paidThb,
      pendingThb,
      onlineCount: onlineList.length,
      clinicCount: clinicList.length,
      byMonth: Object.values(monthMap).sort((a, b) => b.month.localeCompare(a.month))
    };
  }

  async function renderAdminRevenueDashboard() {
    const rev = computeClientRevenueSummary(state.appointments);
    if (revPaidTotal) revPaidTotal.textContent = `${rev.paidThb.toLocaleString()} ฿`;
    if (revPendingTotal) revPendingTotal.textContent = `${rev.pendingThb.toLocaleString()} ฿`;
    if (revOnlineCount) revOnlineCount.textContent = String(rev.onlineCount);
    if (revClinicCount) revClinicCount.textContent = String(rev.clinicCount);

    if (adminMonthlyRevenueTbody) {
      if (rev.byMonth.length === 0) {
        adminMonthlyRevenueTbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:16px;color:var(--color-text-muted);">ยังไม่มีข้อมูลรายเดือน</td></tr>';
      } else {
        adminMonthlyRevenueTbody.innerHTML = rev.byMonth.map(m => `
          <tr>
            <td><strong>${m.month}</strong></td>
            <td>${m.total}</td>
            <td>${m.clinic}</td>
            <td>${m.online}</td>
            <td style="color:#15803D;font-weight:700;">${m.paidThb.toLocaleString()} ฿</td>
            <td style="color:#B45309;">${m.pendingThb.toLocaleString()} ฿</td>
          </tr>
        `).join('');
      }
    }

    if (cloudEnabled && isAdminLoggedIn() && sheetsWebhookUrlInput && !sheetsWebhookUrlInput.dataset.loaded) {
      try {
        const res = await fetch('/api/sheets-sync', {
          headers: { 'x-admin-pin': getSessionAdminPin() }
        });
        if (res.ok) {
          const d = await res.json();
          if (d.sheetsWebhookUrl) sheetsWebhookUrlInput.value = d.sheetsWebhookUrl;
          sheetsWebhookUrlInput.dataset.loaded = 'true';
        }
      } catch {}
    } else if (!cloudEnabled && sheetsWebhookUrlInput) {
      const savedLocalUrl = localStorage.getItem('junejai_sheets_webhook_url') || '';
      if (savedLocalUrl && !sheetsWebhookUrlInput.value) sheetsWebhookUrlInput.value = savedLocalUrl;
    }
  }

  if (saveIntegrationConfigBtn) {
    saveIntegrationConfigBtn.addEventListener('click', async () => {
      const urlVal = (sheetsWebhookUrlInput?.value || '').trim();
      const keyVal = (customGeminiKeyInput?.value || '').trim();
      localStorage.setItem('junejai_sheets_webhook_url', urlVal);

      if (cloudEnabled) {
        const res = await fetch('/api/sheets-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
          body: JSON.stringify({ action: 'save_config', sheetsWebhookUrl: urlVal, geminiApiKey: keyVal })
        });
        if (res.ok) {
          if (customGeminiKeyInput) customGeminiKeyInput.value = '';
          if (sheetsSyncStatusMsg) sheetsSyncStatusMsg.innerHTML = '<span style="color:#15803D;font-weight:600;">✅ บันทึกค่าการเชื่อมต่อลงฐานข้อมูลคลาวด์เรียบร้อยแล้ว</span>';
          return;
        }
      }
      if (sheetsSyncStatusMsg) sheetsSyncStatusMsg.innerHTML = '<span style="color:#15803D;font-weight:600;">✅ บันทึกค่าการเชื่อมต่อเรียบร้อยแล้ว</span>';
    });
  }

  if (syncGoogleSheetsNowBtn) {
    syncGoogleSheetsNowBtn.addEventListener('click', async () => {
      const urlVal = (sheetsWebhookUrlInput?.value || '').trim();
      syncGoogleSheetsNowBtn.disabled = true;
      if (sheetsSyncStatusMsg) sheetsSyncStatusMsg.textContent = '⏳ กำลังส่งข้อมูลการจองและรายได้ไปยัง Google Sheets...';
      try {
        if (cloudEnabled) {
          const res = await fetch('/api/sheets-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-pin': getSessionAdminPin() },
            body: JSON.stringify({ action: 'sync_now', sheetsWebhookUrl: urlVal })
          });
          const data = await res.json();
          if (data.synced) {
            sheetsSyncStatusMsg.innerHTML = `<span style="color:#15803D;font-weight:600;">✅ ซิงค์ข้อมูล ${data.syncedCount} รายการเข้า Google Sheets เรียบร้อยแล้ว!</span>`;
          } else {
            sheetsSyncStatusMsg.innerHTML = `<span style="color:#B45309;">⚠️ ${data.reason || 'ยังไม่ได้ตั้งค่า Web App URL'}</span>`;
          }
        } else {
          sheetsSyncStatusMsg.innerHTML = '<span style="color:#B45309;">⚠️ เมื่อ Deploy บน Vercel และใส่ลิงก์ Apps Script URL ระบบจะซิงค์ขึ้น Google Sheets อัตโนมัติ (ระหว่างนี้กดปุ่มดาวน์โหลด CSV ด้านขวาได้ทันที)</span>';
        }
      } catch (err) {
        sheetsSyncStatusMsg.textContent = 'เกิดข้อผิดพลาดในการซิงค์ Google Sheets';
      } finally {
        syncGoogleSheetsNowBtn.disabled = false;
      }
    });
  }

  if (exportRevenueCsvBtn) {
    exportRevenueCsvBtn.addEventListener('click', () => {
      let csv = 'data:text/csv;charset=utf-8,\uFEFF';
      csv += 'BookingCode,Date,Time,ServiceType,Status,PriceTHB,PaymentStatus,Name,Phone,LineID,RescheduledFrom,Notes\n';
      state.appointments.forEach(a => {
        const svc = getClientServiceInfo(a.serviceType);
        csv += [
          `"${a.code}"`,
          `"${a.date}"`,
          `"${a.time}-${a.endTime}"`,
          `"${svc.label}"`,
          `"${a.status}"`,
          `"${Number(a.priceThb) || svc.priceThb || 0}"`,
          `"${a.paymentStatus || '-'}"`,
          `"${a.name}"`,
          `"${a.phone}"`,
          `"${a.lineId || '-'}"`,
          `"${a.rescheduledFrom || '-'}"`,
          `"${(a.notes || '').replace(/"/g, '""')}"`
        ].join(',') + '\n';
      });
      const link = document.createElement('a');
      link.setAttribute('href', encodeURI(csv));
      link.setAttribute('download', `JuneJai_Bookings_Revenue_${formatDateKey(new Date())}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    });
  }

  // ==========================================================================
  // Phase 3B: Customer Self-Service Booking Lookup & Reschedule Modal
  // (Strictly NO customer confirmation — always resets status to 'pending'!)
  // ==========================================================================
  const lookupModalOverlay = document.getElementById('lookupModalOverlay');
  const openLookupModalBtn = document.getElementById('openLookupModalBtn');
  const openLookupInlineBtn = document.getElementById('openLookupInlineBtn');
  const closeLookupModalBtn = document.getElementById('closeLookupModalBtn');
  const bookingLookupForm = document.getElementById('bookingLookupForm');
  const lookupCodeInput = document.getElementById('lookupCodeInput');
  const lookupPhoneInput = document.getElementById('lookupPhoneInput');
  const lookupErrorBox = document.getElementById('lookupErrorBox');
  const lookupResultBox = document.getElementById('lookupResultBox');
  const lookupResCode = document.getElementById('lookupResCode');
  const lookupResStatusBadge = document.getElementById('lookupResStatusBadge');
  const lookupResName = document.getElementById('lookupResName');
  const lookupResService = document.getElementById('lookupResService');
  const lookupResDateTime = document.getElementById('lookupResDateTime');
  const lookupResHistoryNote = document.getElementById('lookupResHistoryNote');
  const lookupRescheduleSection = document.getElementById('lookupRescheduleSection');
  const bookingRescheduleForm = document.getElementById('bookingRescheduleForm');
  const rescheduleDateSelect = document.getElementById('rescheduleDateSelect');
  const rescheduleTimeSelect = document.getElementById('rescheduleTimeSelect');
  const rescheduleReasonInput = document.getElementById('rescheduleReasonInput');

  let currentLookupApt = null;
  let currentLookupPhone = '';
  let lookupAvailableDays = [];

  function openLookupModal() {
    if (!lookupModalOverlay) return;
    lookupModalOverlay.classList.add('active');
    if (lookupCodeInput) lookupCodeInput.focus();
  }

  function closeLookupModal() {
    if (lookupModalOverlay) lookupModalOverlay.classList.remove('active');
  }

  if (openLookupModalBtn) openLookupModalBtn.addEventListener('click', openLookupModal);
  if (openLookupInlineBtn) openLookupInlineBtn.addEventListener('click', openLookupModal);
  if (closeLookupModalBtn) closeLookupModalBtn.addEventListener('click', closeLookupModal);
  if (lookupModalOverlay) {
    lookupModalOverlay.addEventListener('click', (e) => {
      if (e.target === lookupModalOverlay) closeLookupModal();
    });
  }

  function populateRescheduleSelectors(availDays) {
    lookupAvailableDays = availDays;
    if (!rescheduleDateSelect || !rescheduleTimeSelect) return;
    rescheduleDateSelect.innerHTML = '';
    availDays.forEach(d => {
      const opt = document.createElement('option');
      opt.value = d.date;
      opt.textContent = d.thaiDate;
      rescheduleDateSelect.appendChild(opt);
    });
    const updateTimes = () => {
      const chosen = lookupAvailableDays.find(d => d.date === rescheduleDateSelect.value);
      rescheduleTimeSelect.innerHTML = '';
      (chosen?.availableTimes || []).forEach(t => {
        const opt = document.createElement('option');
        opt.value = t;
        opt.textContent = `${t} น.`;
        rescheduleTimeSelect.appendChild(opt);
      });
    };
    rescheduleDateSelect.onchange = updateTimes;
    updateTimes();
  }

  function renderLookupAppointmentCard(apt, availDays) {
    currentLookupApt = apt;
    if (lookupErrorBox) lookupErrorBox.style.display = 'none';
    if (lookupResultBox) lookupResultBox.style.display = 'block';

    lookupResCode.textContent = apt.code;
    lookupResName.textContent = apt.name;
    const lookupSvc = getClientServiceInfo(apt.serviceType);
    lookupResService.textContent = lookupSvc.label;
    const dtText = apt.thaiDate || formatThaiFullDate(parseDateKey(apt.date));
    lookupResDateTime.textContent = `${dtText} เวลา ${apt.time} - ${apt.endTime} น.`;

    if (apt.status === 'confirmed') {
      lookupResStatusBadge.className = 'slot-status-badge avail';
      lookupResStatusBadge.textContent = '✅ เจ้าหน้าที่ยืนยันนัดแล้ว';
    } else if (apt.status === 'cancelled') {
      lookupResStatusBadge.className = 'slot-status-badge booked';
      lookupResStatusBadge.textContent = '❌ ยกเลิกแล้ว';
    } else {
      lookupResStatusBadge.className = 'slot-status-badge blocked';
      lookupResStatusBadge.textContent = '⏳ รอเจ้าหน้าที่ยืนยันการลงนัด';
    }

    if (lookupResHistoryNote) {
      lookupResHistoryNote.textContent = apt.rescheduledFrom
        ? `🔄 เคยขอเลื่อนมาจาก: ${apt.rescheduledFrom}`
        : '';
    }

    if (lookupRescheduleSection) {
      lookupRescheduleSection.style.display = apt.status === 'cancelled' ? 'none' : 'block';
    }
    populateRescheduleSelectors(availDays);
  }

  if (bookingLookupForm) {
    bookingLookupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = (lookupCodeInput.value || '').trim().toUpperCase();
      const phone = (lookupPhoneInput.value || '').replace(/\D/g, '');
      currentLookupPhone = phone;

      if (cloudEnabled) {
        try {
          const res = await fetch(`/api/booking-lookup?code=${encodeURIComponent(code)}&phone=${encodeURIComponent(phone)}`, { cache: 'no-store' });
          const data = await res.json();
          if (!res.ok || !data.found) {
            lookupResultBox.style.display = 'none';
            lookupErrorBox.textContent = data.error || 'ไม่พบข้อมูลคิว หรือเบอร์โทรไม่ตรงกัน';
            lookupErrorBox.style.display = 'block';
            return;
          }
          renderLookupAppointmentCard(data.appointment, data.upcomingAvailability || []);
          return;
        } catch (err) {
          console.error('Lookup cloud error:', err);
        }
      }

      // Local fallback lookup
      const found = state.appointments.find(a => a.code.toUpperCase() === code);
      if (!found || !String(found.phone).replace(/\D/g, '').endsWith(phone)) {
        lookupResultBox.style.display = 'none';
        lookupErrorBox.textContent = 'ไม่พบรหัสคิวนี้ หรือเบอร์โทรศัพท์ไม่ตรงกับที่ใช้จองครับ';
        lookupErrorBox.style.display = 'block';
        return;
      }
      renderLookupAppointmentCard(found, getLocalOpenDays(14));
    });
  }

  if (bookingRescheduleForm) {
    bookingRescheduleForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!currentLookupApt) return;
      const newDate = rescheduleDateSelect.value;
      const newTime = rescheduleTimeSelect.value;
      const reason = (rescheduleReasonInput.value || '').trim();

      if (!newDate || !newTime) {
        alert('กรุณาเลือกวันและเวลาใหม่ที่ต้องการเลื่อน');
        return;
      }

      if (cloudEnabled) {
        const res = await fetch('/api/booking-lookup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: currentLookupApt.code,
            phone: currentLookupPhone,
            newDate,
            newTime,
            reason
          })
        });
        const data = await res.json();
        if (!res.ok) {
          alert(data.error || 'ไม่สามารถเลื่อนนัดหมายได้');
          return;
        }
        await syncFromCloud();
        renderLookupAppointmentCard(data.appointment, getLocalOpenDays(14));
        rescheduleReasonInput.value = '';
        alert('✅ บันทึกคำขอเลื่อนนัดเรียบร้อยแล้ว!\nสถานะปัจจุบัน: รอเจ้าหน้าที่คลินิกตรวจสอบและกดยืนยันการลงนัด');
        return;
      }

      // Local fallback reschedule -> strictly force status = 'pending'!
      const target = state.appointments.find(a => a.code === currentLookupApt.code);
      if (target) {
        const prevStr = `${target.date} (${target.time} น.)`;
        const [hh] = newTime.split(':').map(Number);
        target.date = newDate;
        target.time = newTime;
        target.endTime = resolveServiceEndTime({ time: newTime, endTime: `${String(hh).padStart(2, '0')}:45` }, target.serviceType);
        target.rescheduledFrom = prevStr;
        target.rescheduleCount = (target.rescheduleCount || 0) + 1;
        target.status = 'pending'; // STRICT RULE: Reset to pending for staff confirmation!
        if (reason) target.notes = `${target.notes} [ขอเลื่อนจาก ${prevStr}: ${reason}]`;
        saveState(state);
        renderCalendar();
        renderSelectedDateSlots();
        renderLookupAppointmentCard(target, getLocalOpenDays(14));
        rescheduleReasonInput.value = '';
        alert('✅ บันทึกคำขอเลื่อนนัดเรียบร้อยแล้ว!\nสถานะปัจจุบัน: รอเจ้าหน้าที่คลินิกตรวจสอบและกดยืนยันการลงนัด');
      }
    });
  }

  // ==========================================================================
  // Phone Booking & Request Callback Modal (การโทรจองคิวภายในเว็บไซต์)
  // ==========================================================================
  const phoneBookingModalOverlay = document.getElementById('phoneBookingModalOverlay');
  const closePhoneBookingModalBtn = document.getElementById('closePhoneBookingModalBtn');
  const copyClinicPhoneBtn = document.getElementById('copyClinicPhoneBtn');
  const phoneAvailQuickList = document.getElementById('phoneAvailQuickList');
  const phoneCallbackBookingForm = document.getElementById('phoneCallbackBookingForm');
  const phoneBookNameInput = document.getElementById('phoneBookNameInput');
  const phoneBookTelInput = document.getElementById('phoneBookTelInput');
  const phoneBookServiceType = document.getElementById('phoneBookServiceType');
  const phoneBookDateSelect = document.getElementById('phoneBookDateSelect');
  const phoneBookTimeSelect = document.getElementById('phoneBookTimeSelect');
  const phoneBookNotesInput = document.getElementById('phoneBookNotesInput');
  const submitPhoneCallbackBtn = document.getElementById('submitPhoneCallbackBtn');

  function populatePhoneBookingAvailability() {
    const openDays = getLocalOpenDays(14);
    if (phoneAvailQuickList) {
      if (openDays.length === 0) {
        phoneAvailQuickList.textContent = 'ขณะนี้รอบใน 14 วันข้างหน้าเต็มแล้ว สามารถโทรสอบถามรอบเพิ่มเติมกับเจ้าหน้าที่ได้ครับ';
      } else {
        phoneAvailQuickList.innerHTML = openDays
          .slice(0, 4)
          .map(d => `<div>• <strong>${d.thaiDate}:</strong> ว่าง ${d.availableTimes.join(', ')} น.</div>`)
          .join('');
      }
    }

    if (phoneBookDateSelect && phoneBookTimeSelect) {
      phoneBookDateSelect.innerHTML = '';
      openDays.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d.date;
        opt.textContent = d.thaiDate;
        phoneBookDateSelect.appendChild(opt);
      });

      if (selectedDateStr && openDays.some(d => d.date === selectedDateStr)) {
        phoneBookDateSelect.value = selectedDateStr;
      }

      const syncPhoneTimes = () => {
        const chosen = openDays.find(d => d.date === phoneBookDateSelect.value);
        phoneBookTimeSelect.innerHTML = '';
        (chosen?.availableTimes || []).forEach(t => {
          const opt = document.createElement('option');
          opt.value = t;
          opt.textContent = `${t} น.`;
          phoneBookTimeSelect.appendChild(opt);
        });
        if (selectedSlot && (chosen?.availableTimes || []).includes(selectedSlot.time)) {
          phoneBookTimeSelect.value = selectedSlot.time;
        }
      };

      phoneBookDateSelect.onchange = syncPhoneTimes;
      syncPhoneTimes();
    }

    if (phoneBookServiceType && preselectedServiceType) {
      phoneBookServiceType.value = preselectedServiceType;
    }
  }

  function openPhoneBookingModal() {
    if (!phoneBookingModalOverlay) return;
    populatePhoneBookingAvailability();
    phoneBookingModalOverlay.classList.add('active');
  }

  function closePhoneBookingModal() {
    if (phoneBookingModalOverlay) phoneBookingModalOverlay.classList.remove('active');
  }

  [
    'openPhoneBookingHeaderBtn',
    'openPhoneBookingHeroBtn',
    'openPhoneBookingPaneBtn',
    'openPhoneBookingBannerBtn',
    'openPhoneFloatingBtn'
  ].forEach(btnId => {
    const el = document.getElementById(btnId);
    if (el) el.addEventListener('click', openPhoneBookingModal);
  });

  if (closePhoneBookingModalBtn) closePhoneBookingModalBtn.addEventListener('click', closePhoneBookingModal);
  if (phoneBookingModalOverlay) {
    phoneBookingModalOverlay.addEventListener('click', (e) => {
      if (e.target === phoneBookingModalOverlay) closePhoneBookingModal();
    });
  }

  if (copyClinicPhoneBtn) {
    copyClinicPhoneBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText('0804795449');
        copyClinicPhoneBtn.textContent = '✅ คัดลอก 080-479-5449 แล้ว';
        setTimeout(() => {
          copyClinicPhoneBtn.textContent = '📋 คัดลอกเบอร์';
        }, 2200);
      } catch {
        alert('เบอร์โทรคลินิก: 080-479-5449');
      }
    });
  }

  if (phoneCallbackBookingForm) {
    phoneCallbackBookingForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fullName = (phoneBookNameInput?.value || '').trim();
      const phone = (phoneBookTelInput?.value || '').trim();
      const serviceType = phoneBookServiceType?.value || 'in_clinic';
      const dateStr = phoneBookDateSelect?.value || '';
      const timeStr = phoneBookTimeSelect?.value || '';
      const rawNote = (phoneBookNotesInput?.value || '').trim();

      if (!fullName || !phone || !dateStr || !timeStr) {
        alert('กรุณากรอกชื่อ เบอร์โทรศัพท์ และเลือกวัน-เวลาที่ต้องการให้ครบถ้วน');
        return;
      }

      const svc = getClientServiceInfo(serviceType);
      const isOnline = svc.isPaidOnline;
      const notes = rawNote
        ? `[ขอโทรจอง / ให้เจ้าหน้าที่โทรกลับ] ${rawNote}`
        : '[ขอโทรจอง / ให้เจ้าหน้าที่โทรกลับเพื่อยืนยันนัด]';

      const [hh, mm] = timeStr.split(':').map(Number);
      const totalM = hh * 60 + mm + svc.durationMinutes;
      const endTime = `${String(Math.floor(totalM / 60) % 24).padStart(2, '0')}:${String(totalM % 60).padStart(2, '0')}`;

      let createdAppointment = null;
      let promptpayInfo = 'พร้อมเพย์ 080-479-5449 (จุนใจ คลินิก)';

      if (cloudEnabled) {
        if (submitPhoneCallbackBtn) {
          submitPhoneCallbackBtn.disabled = true;
          submitPhoneCallbackBtn.textContent = 'กำลังบันทึกคิวขอโทรจองลงระบบ...';
        }
        try {
          const res = await fetch('/api/appointments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              date: dateStr,
              time: timeStr,
              serviceType,
              clientType: 'new',
              name: fullName,
              phone,
              lineId: '-',
              notes,
              source: 'phone'
            })
          });
          const data = await res.json();
          if (!res.ok) {
            alert(data.error || 'ไม่สามารถบันทึกคิวโทรจองได้ กรุณาเลือกรอบเวลาอื่น');
            await syncFromCloud();
            populatePhoneBookingAvailability();
            return;
          }
          createdAppointment = data.appointment;
          if (data.promptpayInfo) promptpayInfo = data.promptpayInfo;
          state.appointments.push(createdAppointment);
          saveState(state);
        } catch (err) {
          alert('การเชื่อมต่อคลาวด์ขัดข้อง กรุณาโทร 080-479-5449 ได้โดยตรงครับ');
          return;
        } finally {
          if (submitPhoneCallbackBtn) {
            submitPhoneCallbackBtn.disabled = false;
            submitPhoneCallbackBtn.textContent = '📲 บันทึกคิวขอโทรจอง & ให้เจ้าหน้าที่โทรกลับยืนยันนัด';
          }
        }
      } else {
        const cleanDate = dateStr.replace(/-/g, '');
        const bookingCode = `JJ-${cleanDate}-P${Math.floor(10 + Math.random() * 90)}`;
        createdAppointment = {
          id: 'JJ-PH-' + Date.now(),
          code: bookingCode,
          date: dateStr,
          time: timeStr,
          endTime,
          serviceType,
          durationMinutes: svc.durationMinutes,
          priceThb: svc.priceThb,
          paymentStatus: isOnline ? 'unpaid' : 'not_required',
          clientType: 'new',
          name: fullName,
          phone,
          lineId: '-',
          notes,
          aiSummary: buildLocalCaseSummary({ name: fullName, notes }),
          status: 'pending', // STRICT RULE: Staff must call & confirm!
          source: 'phone',
          createdAt: new Date().toISOString()
        };
        state.appointments.push(createdAppointment);
        saveState(state);
      }

      closePhoneBookingModal();
      phoneCallbackBookingForm.reset();

      const selDate = parseDateKey(dateStr);
      confirmedBookingCode.textContent = createdAppointment.code;
      confirmedDateTimeText.textContent = `${formatThaiFullDate(selDate)} เวลา ${timeStr} - ${endTime} น. (รอเจ้าหน้าที่โทรยืนยัน)`;
      if (confirmedServiceLabel) confirmedServiceLabel.textContent = `📞 โทรจอง • ${svc.label}`;

      if (successPaymentNotice) {
        successPaymentNotice.style.display = isOnline ? 'block' : 'none';
        if (successPaymentTitle && isOnline) {
          successPaymentTitle.textContent = `💳 ชำระค่าบริการ ${svc.priceThb} บาท (${svc.shortLabel}):`;
        }
        if (successPromptPayText) successPromptPayText.textContent = promptpayInfo;
      }

      const openCounselingFromSuccess = document.getElementById('openCounselingRoomFromSuccessBtn');
      if (openCounselingFromSuccess) {
        openCounselingFromSuccess.style.display = isOnline ? 'inline-flex' : 'none';
        openCounselingFromSuccess.dataset.code = createdAppointment.code;
      }

      const lineMessage = encodeURIComponent(
        `📞 แจ้งรหัสคิวขอโทรจอง - จุนใจ คลินิก\n` +
        `📌 รหัสคิว: ${createdAppointment.code}\n` +
        `🛎️ บริการ: ${svc.label}\n` +
        `👤 ชื่อ: ${fullName} (โทร: ${phone})\n` +
        `🗓️ วันที่ต้องการนัด: ${formatThaiFullDate(selDate)} เวลา ${timeStr} - ${endTime} น.\n` +
        `📝 หมายเหตุ: ${notes}`
      );
      lineShareConfirmationBtn.href = `https://line.me/R/ti/p/~junejaiclinic?text=${lineMessage}`;

      successModalOverlay.classList.add('active');
      renderCalendar();
      renderSelectedDateSlots();
      if (isAdminLoggedIn()) renderAdminDashboard();
    });
  }

  // --- Initial Page Bootstrapping ---
  function init() {
    // Set default date picker values for admin
    const todayStr = formatDateKey(new Date());
    const holidayInput = document.getElementById('adminHolidayDateInput');
    const blockDateInput = document.getElementById('adminBlockDateInput');
    const manualDateInput = document.getElementById('manualDate');
    if (holidayInput) holidayInput.value = todayStr;
    if (blockDateInput) blockDateInput.value = todayStr;
    if (manualDateInput) manualDateInput.value = todayStr;

    // Render Calendar & Slots immediately, then sync live data from Supabase Cloud
    renderCalendar();
    renderSelectedDateSlots();
    syncFromCloud();

    // Auto-refresh when returning to browser tab
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && cloudEnabled) {
        syncFromCloud();
      }
    });
  }

  // Run init on DOM Ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
