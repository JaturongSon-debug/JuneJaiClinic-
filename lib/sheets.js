/**
 * Phase 3: Bookings & Revenue Calculation + Google Sheets Sync Helper
 * Target Google Sheet ID: 1FLsvfKrEVdvS5o17601aVxXsV6dPxXbrqpdz7s3NThY
 */

import { getServiceInfo, isOnlinePaidService } from './schedule.js';

export const DEFAULT_GOOGLE_SHEET_ID = '1FLsvfKrEVdvS5o17601aVxXsV6dPxXbrqpdz7s3NThY';
export const DEFAULT_GOOGLE_SHEET_URL = `https://docs.google.com/spreadsheets/d/${DEFAULT_GOOGLE_SHEET_ID}/edit`;

export function calculateRevenueSummary(appointments = []) {
  const active = appointments.filter((a) => a.status !== 'cancelled');
  const pendingConfirmCount = appointments.filter((a) => a.status === 'pending').length;
  const confirmedCount = appointments.filter((a) => a.status === 'confirmed' || a.status === 'completed').length;
  const cancelledCount = appointments.filter((a) => a.status === 'cancelled').length;

  const onlineBookings = active.filter((a) => isOnlinePaidService(a.serviceType));
  const inClinicBookings = active.filter((a) => !isOnlinePaidService(a.serviceType));

  const paidRevenueThb = active
    .filter((a) => a.paymentStatus === 'paid')
    .reduce((sum, a) => sum + (Number(a.priceThb) || getServiceInfo(a.serviceType).priceThb || 0), 0);

  const pendingRevenueThb = onlineBookings
    .filter((a) => a.paymentStatus !== 'paid')
    .reduce((sum, a) => sum + (Number(a.priceThb) || getServiceInfo(a.serviceType).priceThb || 0), 0);

  const monthlyMap = {};
  for (const apt of appointments) {
    const monthKey = String(apt.date || '').slice(0, 7) || 'ไม่ระบุ';
    if (!monthlyMap[monthKey]) {
      monthlyMap[monthKey] = {
        month: monthKey,
        totalBookings: 0,
        inClinicCount: 0,
        onlineCount: 0,
        cancelledCount: 0,
        paidRevenueThb: 0,
        pendingRevenueThb: 0
      };
    }
    const m = monthlyMap[monthKey];
    m.totalBookings += 1;
    if (apt.status === 'cancelled') {
      m.cancelledCount += 1;
      continue;
    }
    const svc = getServiceInfo(apt.serviceType);
    if (svc.isPaidOnline) {
      m.onlineCount += 1;
      const amt = Number(apt.priceThb) || svc.priceThb;
      if (apt.paymentStatus === 'paid') m.paidRevenueThb += amt;
      else m.pendingRevenueThb += amt;
    } else {
      m.inClinicCount += 1;
    }
  }

  const byMonth = Object.values(monthlyMap).sort((a, b) => b.month.localeCompare(a.month));

  return {
    spreadsheetId: process.env.GOOGLE_SHEET_ID || DEFAULT_GOOGLE_SHEET_ID,
    spreadsheetUrl: DEFAULT_GOOGLE_SHEET_URL,
    totalAppointments: appointments.length,
    pendingConfirmCount,
    confirmedCount,
    cancelledCount,
    inClinicCount: inClinicBookings.length,
    onlineCount: onlineBookings.length,
    paidRevenueThb,
    pendingRevenueThb,
    totalExpectedRevenueThb: paidRevenueThb + pendingRevenueThb,
    byMonth
  };
}

export async function syncBookingsAndRevenueToSheets(appointments = [], webhookUrlOverride = '') {
  const webhookUrl = (webhookUrlOverride || process.env.GOOGLE_SHEETS_WEBHOOK_URL || '').trim();
  const summary = calculateRevenueSummary(appointments);

  if (!webhookUrl) {
    return {
      synced: false,
      configured: false,
      reason: 'ยังไม่ได้ใส่ลิงก์ Google Apps Script Web App URL (สามารถตั้งค่าได้ในแท็บ รายได้ & Google Sheets ของหน้าแอดมิน)',
      summary
    };
  }

  try {
    const payload = {
      spreadsheetId: summary.spreadsheetId,
      syncedAt: new Date().toISOString(),
      summary,
      appointments: appointments.map((a) => {
        const svc = getServiceInfo(a.serviceType);
        return {
          code: a.code,
          date: a.date,
          time: `${a.time} - ${a.endTime}`,
          serviceType: svc.label,
          status:
            a.status === 'confirmed'
              ? 'ยืนยันแล้ว (โดยเจ้าหน้าที่)'
              : a.status === 'cancelled'
              ? 'ยกเลิกแล้ว'
              : 'รอเจ้าหน้าที่ยืนยัน',
          priceThb: Number(a.priceThb) || svc.priceThb || 0,
          paymentStatus:
            a.paymentStatus === 'paid'
              ? 'ชำระแล้ว'
              : svc.isPaidOnline
              ? 'รอชำระ/ตรวจสลิป'
              : '-',
          clientType: a.clientType === 'returning' ? 'รายเก่า' : 'รายใหม่',
          name: a.name,
          phone: a.phone,
          lineId: a.lineId || '-',
          rescheduledFrom: a.rescheduledFrom || '-',
          notes: a.notes || '',
          aiSummary: a.aiSummary || '',
          source: a.source || 'web',
          createdAt: a.createdAt || ''
        };
      })
    };

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errText = await res.text();
      return {
        synced: false,
        configured: true,
        reason: `Google Sheets Webhook ตอบกลับสถานะ ${res.status}: ${errText.slice(0, 120)}`,
        summary
      };
    }

    return {
      synced: true,
      configured: true,
      syncedCount: appointments.length,
      summary
    };
  } catch (err) {
    console.error('[Google Sheets Sync] Error:', err);
    return {
      synced: false,
      configured: true,
      reason: `เชื่อมต่อ Google Sheets Webhook ไม่สำเร็จ: ${err.message}`,
      summary
    };
  }
}
