/**
 * LINE Official Account (Messaging API) Helper
 * Supports Webhook Signature Verification, Reply, Push Notification to Staff & Clients
 */

import crypto from 'node:crypto';
import { formatThaiDate } from './schedule.js';

const LINE_API_BASE = 'https://api.line.me/v2/bot';

export function isLineConfigured() {
  return Boolean(process.env.LINE_CHANNEL_ACCESS_TOKEN && process.env.LINE_CHANNEL_SECRET);
}

export function verifyLineSignature(rawBody, signatureHeader) {
  const secret = process.env.LINE_CHANNEL_SECRET;
  if (!secret || !signatureHeader) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('base64');

  const expectedBuf = Buffer.from(expected);
  const actualBuf = Buffer.from(signatureHeader);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

async function lineRequest(path, body) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) {
    console.warn('[LINE] LINE_CHANNEL_ACCESS_TOKEN is not set; skipping API call');
    return null;
  }

  const res = await fetch(`${LINE_API_BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error(`[LINE] API Error (${res.status}) on ${path}:`, errText);
    return null;
  }
  return res.json().catch(() => ({ ok: true }));
}

export async function replyLineText(replyToken, text) {
  return lineRequest('/message/reply', {
    replyToken,
    messages: [{ type: 'text', text: text.slice(0, 4900) }]
  });
}

export async function pushLineText(to, text) {
  if (!to) return null;
  return lineRequest('/message/push', {
    to,
    messages: [{ type: 'text', text: text.slice(0, 4900) }]
  });
}

export async function getLineUserProfile(userId) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token || !userId) return null;

  try {
    const res = await fetch(`${LINE_API_BASE}/profile/${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.error('[LINE] Failed to fetch profile:', err);
    return null;
  }
}

export async function notifyStaffNewBooking(appointment) {
  const staffTarget = process.env.LINE_STAFF_TARGET_ID;
  if (!staffTarget || !process.env.LINE_CHANNEL_ACCESS_TOKEN) {
    return false;
  }

  const serviceLabel =
    appointment.serviceType === 'online_line'
      ? `💬 ปรึกษาออนไลน์ผ่าน LINE (1 ชม. • ${appointment.priceThb || 350} บาท)`
      : '🏥 ปรึกษาที่คลินิก (45 นาที)';

  const sourceLabel =
    appointment.source === 'line_ai'
      ? 'LINE OA (AI ลงคิวอัตโนมัติ)'
      : appointment.source === 'admin'
      ? 'เจ้าหน้าที่บันทึก (Admin)'
      : 'หน้าเว็บไซต์คลินิก';

  const msg = [
    '🌸 แจ้งเตือนการจองคิวใหม่ — จุนใจ คลินิก',
    '━━━━━━━━━━━━━━━━━━',
    `📌 รหัสคิว: ${appointment.code}`,
    `🛎️ บริการ: ${serviceLabel}`,
    `🗓️ วันที่: ${formatThaiDate(appointment.date)}`,
    `⏱️ เวลา: ${appointment.time} - ${appointment.endTime} น.`,
    `👤 ชื่อผู้รับบริการ: ${appointment.name} (${appointment.clientType === 'new' ? 'รายใหม่' : 'รายเก่า'})`,
    `📞 โทร: ${appointment.phone}`,
    `💬 LINE ID: ${appointment.lineId}`,
    `📝 ประเด็น: ${appointment.notes || '-'}`,
    `📡 ช่องทาง: ${sourceLabel}`,
    appointment.serviceType === 'online_line'
      ? `💳 สถานะชำระเงิน (350฿): รอตรวจสอบสลิป / เปิดสิทธิ์ 1 ชม. ใน Admin Portal`
      : ''
  ]
    .filter(Boolean)
    .join('\n');

  await pushLineText(staffTarget, msg);
  return true;
}
