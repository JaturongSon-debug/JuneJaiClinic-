/**
 * /api/sheets-sync (Phase 3)
 * Admin-authenticated Revenue Summary & Google Sheets Sync Controller
 * Target Google Sheet ID: 1FLsvfKrEVdvS5o17601aVxXsV6dPxXbrqpdz7s3NThY
 */

import {
  isSupabaseConfigured,
  getClinicState,
  getAdminPin,
  setSetting
} from '../lib/supabase.js';
import {
  calculateRevenueSummary,
  syncBookingsAndRevenueToSheets
} from '../lib/sheets.js';

async function verifyAdmin(request) {
  const providedPin = request.headers.get('x-admin-pin') || '';
  const actualPin = await getAdminPin();
  return providedPin === actualPin;
}

export async function GET(request) {
  if (!isSupabaseConfigured()) {
    return Response.json({ error: 'Supabase not configured' }, { status: 503 });
  }

  try {
    if (!(await verifyAdmin(request))) {
      return Response.json({ error: 'รหัส PIN เจ้าหน้าที่ไม่ถูกต้อง' }, { status: 401 });
    }

    const state = await getClinicState();
    const summary = calculateRevenueSummary(state.appointments);

    return Response.json({
      summary,
      sheetsWebhookConfigured: Boolean(state.sheetsWebhookUrl),
      sheetsWebhookUrl: state.sheetsWebhookUrl || '',
      geminiKeyConfigured: Boolean(state.customGeminiKey || process.env.GEMINI_API_KEY)
    });
  } catch (err) {
    console.error('[GET /api/sheets-sync] Error:', err);
    return Response.json({ error: 'ไม่สามารถดึงข้อมูลสรุปรายได้ได้' }, { status: 500 });
  }
}

export async function POST(request) {
  if (!isSupabaseConfigured()) {
    return Response.json({ error: 'Supabase not configured' }, { status: 503 });
  }

  try {
    if (!(await verifyAdmin(request))) {
      return Response.json({ error: 'รหัส PIN เจ้าหน้าที่ไม่ถูกต้อง' }, { status: 401 });
    }

    const body = await request.json();
    const { action } = body || {};

    if (action === 'save_config') {
      if (body.sheetsWebhookUrl !== undefined) {
        await setSetting('google_sheets_webhook_url', String(body.sheetsWebhookUrl).trim());
      }
      if (body.geminiApiKey !== undefined && String(body.geminiApiKey).trim() !== '') {
        await setSetting('gemini_api_key', String(body.geminiApiKey).trim());
      }
      const state = await getClinicState();
      return Response.json({
        ok: true,
        sheetsWebhookConfigured: Boolean(state.sheetsWebhookUrl),
        geminiKeyConfigured: Boolean(state.customGeminiKey || process.env.GEMINI_API_KEY)
      });
    }

    if (action === 'sync_now') {
      const state = await getClinicState();
      const result = await syncBookingsAndRevenueToSheets(
        state.appointments,
        body.sheetsWebhookUrl || state.sheetsWebhookUrl
      );
      return Response.json(result);
    }

    return Response.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    console.error('[POST /api/sheets-sync] Error:', err);
    return Response.json({ error: 'เกิดข้อผิดพลาดในการซิงค์ข้อมูลรายได้' }, { status: 500 });
  }
}
