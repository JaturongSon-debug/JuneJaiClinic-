/**
 * Supabase PostgREST client (zero-dependency, Node 22+ native fetch)
 * Includes resilient Phase 3 metadata fallback if optional columns (ai_summary, rescheduled_from)
 * have not yet been migrated on the Postgres instance.
 */

export function isSupabaseConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function supabaseFetch(path, options = {}) {
  const baseUrl = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!baseUrl || !serviceKey) {
    throw new Error('Supabase environment variables are not configured');
  }

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...options.headers
  };

  const res = await fetch(`${baseUrl}/rest/v1/${path}`, {
    ...options,
    headers
  });

  if (!res.ok) {
    const errText = await res.text();
    const err = new Error(`Supabase API error (${res.status}): ${errText}`);
    err.status = res.status;
    err.details = errText;
    throw err;
  }

  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export function mapAppointmentRow(row, extraMeta = {}) {
  const meta = extraMeta[row.id] || {};
  return {
    id: row.id,
    code: row.code,
    date: row.date,
    time: row.time,
    endTime: row.end_time,
    serviceType: row.service_type || 'in_clinic',
    durationMinutes: row.duration_minutes ?? 45,
    priceThb: row.price_thb ?? 0,
    paymentStatus: row.payment_status || 'not_required',
    clientType: row.client_type || 'new',
    name: row.name,
    phone: row.phone,
    lineId: row.line_id,
    lineUserId: row.line_user_id || null,
    notes: row.notes || '',
    aiSummary: row.ai_summary || meta.aiSummary || '',
    rescheduledFrom: row.rescheduled_from || meta.rescheduledFrom || null,
    rescheduleCount: row.reschedule_count ?? meta.rescheduleCount ?? 0,
    status: row.status || 'pending',
    source: row.source || 'web',
    createdAt: row.created_at
  };
}

export async function getSetting(key) {
  if (!isSupabaseConfigured()) return null;
  const rows = await supabaseFetch(`clinic_settings?key=eq.${encodeURIComponent(key)}&select=value`);
  return rows?.[0]?.value ?? null;
}

export async function setSetting(key, value) {
  await supabaseFetch('clinic_settings?on_conflict=key', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ key, value: String(value ?? ''), updated_at: new Date().toISOString() })
  });
}

async function getAppointmentExtraMetaMap() {
  const raw = await getSetting('appointments_phase3_meta');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function saveAppointmentExtraMeta(id, patch) {
  const map = await getAppointmentExtraMetaMap();
  map[id] = { ...(map[id] || {}), ...patch };
  await setSetting('appointments_phase3_meta', JSON.stringify(map));
}

export async function getClinicState() {
  const [appointments, blockedSlots, customHolidays, settings] = await Promise.all([
    supabaseFetch('appointments?select=*&order=date.desc,time.desc'),
    supabaseFetch('blocked_slots?select=date,time&order=date.asc,time.asc'),
    supabaseFetch('custom_holidays?select=date,reason&order=date.asc'),
    supabaseFetch('clinic_settings?select=key,value')
  ]);

  const settingsList = settings || [];
  const pinSetting = settingsList.find((s) => s.key === 'admin_pin');
  const metaRaw = settingsList.find((s) => s.key === 'appointments_phase3_meta')?.value;
  let extraMeta = {};
  if (metaRaw) {
    try {
      extraMeta = JSON.parse(metaRaw);
    } catch {}
  }

  return {
    appointments: (appointments || []).map((r) => mapAppointmentRow(r, extraMeta)),
    blockedSlots: blockedSlots || [],
    customHolidays: customHolidays || [],
    adminPin: pinSetting?.value || process.env.ADMIN_PIN || '1234',
    sheetsWebhookUrl: settingsList.find((s) => s.key === 'google_sheets_webhook_url')?.value || process.env.GOOGLE_SHEETS_WEBHOOK_URL || '',
    customGeminiKey: settingsList.find((s) => s.key === 'gemini_api_key')?.value || ''
  };
}

export async function getAdminPin() {
  if (!isSupabaseConfigured()) {
    return process.env.ADMIN_PIN || '1234';
  }
  const val = await getSetting('admin_pin');
  return val || process.env.ADMIN_PIN || '1234';
}

export async function updateAdminPin(newPin) {
  await setSetting('admin_pin', newPin);
}

export async function createAppointment(record) {
  const baseBody = {
    id: record.id,
    code: record.code,
    date: record.date,
    time: record.time,
    end_time: record.endTime,
    service_type: record.serviceType || 'in_clinic',
    duration_minutes: record.durationMinutes ?? 45,
    price_thb: record.priceThb ?? 0,
    payment_status: record.paymentStatus || 'not_required',
    client_type: record.clientType || 'new',
    name: record.name,
    phone: record.phone,
    line_id: record.lineId,
    line_user_id: record.lineUserId || null,
    notes: record.notes || '',
    status: record.status || 'pending',
    source: record.source || 'web'
  };

  const fullBody = {
    ...baseBody,
    ...(record.aiSummary !== undefined ? { ai_summary: record.aiSummary } : {}),
    ...(record.rescheduledFrom !== undefined ? { rescheduled_from: record.rescheduledFrom } : {}),
    ...(record.rescheduleCount !== undefined ? { reschedule_count: record.rescheduleCount } : {})
  };

  try {
    const rows = await supabaseFetch('appointments', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(fullBody)
    });
    return mapAppointmentRow(rows[0]);
  } catch (err) {
    // Fallback if optional Phase 3 columns haven't been altered on DB yet
    if (String(err.details || '').includes('PGRST204') || String(err.details || '').includes('column')) {
      const rows = await supabaseFetch('appointments', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(baseBody)
      });
      if (record.aiSummary || record.rescheduledFrom || record.rescheduleCount) {
        await saveAppointmentExtraMeta(record.id, {
          aiSummary: record.aiSummary || '',
          rescheduledFrom: record.rescheduledFrom || null,
          rescheduleCount: record.rescheduleCount || 0
        });
      }
      return mapAppointmentRow(rows[0], {
        [record.id]: {
          aiSummary: record.aiSummary || '',
          rescheduledFrom: record.rescheduledFrom || null,
          rescheduleCount: record.rescheduleCount || 0
        }
      });
    }
    throw err;
  }
}

export async function updateAppointment(id, patch) {
  const basePatch = { updated_at: new Date().toISOString() };
  if (patch.status !== undefined) basePatch.status = patch.status;
  if (patch.paymentStatus !== undefined) basePatch.payment_status = patch.paymentStatus;
  if (patch.notes !== undefined) basePatch.notes = patch.notes;
  if (patch.date !== undefined) basePatch.date = patch.date;
  if (patch.time !== undefined) basePatch.time = patch.time;
  if (patch.endTime !== undefined) basePatch.end_time = patch.endTime;

  const fullPatch = {
    ...basePatch,
    ...(patch.aiSummary !== undefined ? { ai_summary: patch.aiSummary } : {}),
    ...(patch.rescheduledFrom !== undefined ? { rescheduled_from: patch.rescheduledFrom } : {}),
    ...(patch.rescheduleCount !== undefined ? { reschedule_count: patch.rescheduleCount } : {})
  };

  try {
    const rows = await supabaseFetch(`appointments?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(fullPatch)
    });
    const extraMeta = await getAppointmentExtraMetaMap();
    return rows?.[0] ? mapAppointmentRow(rows[0], extraMeta) : null;
  } catch (err) {
    if (String(err.details || '').includes('PGRST204') || String(err.details || '').includes('column')) {
      const rows = await supabaseFetch(`appointments?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(basePatch)
      });
      const metaPatch = {};
      if (patch.aiSummary !== undefined) metaPatch.aiSummary = patch.aiSummary;
      if (patch.rescheduledFrom !== undefined) metaPatch.rescheduledFrom = patch.rescheduledFrom;
      if (patch.rescheduleCount !== undefined) metaPatch.rescheduleCount = patch.rescheduleCount;
      if (Object.keys(metaPatch).length > 0) {
        await saveAppointmentExtraMeta(id, metaPatch);
      }
      const extraMeta = await getAppointmentExtraMetaMap();
      return rows?.[0] ? mapAppointmentRow(rows[0], extraMeta) : null;
    }
    throw err;
  }
}

export async function deleteAppointment(id) {
  await supabaseFetch(`appointments?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Prefer: 'return=minimal' }
  });
}

export async function getAppointmentByCode(code) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return null;
  const [rows, extraMeta] = await Promise.all([
    supabaseFetch(`appointments?code=eq.${encodeURIComponent(cleanCode)}&select=*`),
    getAppointmentExtraMetaMap()
  ]);
  return rows?.[0] ? mapAppointmentRow(rows[0], extraMeta) : null;
}

export async function addCustomHoliday(date, reason) {
  await supabaseFetch('custom_holidays?on_conflict=date', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ date, reason })
  });
}

export async function removeCustomHoliday(date) {
  await supabaseFetch(`custom_holidays?date=eq.${encodeURIComponent(date)}`, {
    method: 'DELETE',
    headers: { Prefer: 'return=minimal' }
  });
}

export async function addBlockedSlot(date, time) {
  await supabaseFetch('blocked_slots?on_conflict=date,time', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ date, time })
  });
}

export async function removeBlockedSlot(date, time) {
  await supabaseFetch(
    `blocked_slots?date=eq.${encodeURIComponent(date)}&time=eq.${encodeURIComponent(time)}`,
    {
      method: 'DELETE',
      headers: { Prefer: 'return=minimal' }
    }
  );
}

// --- LINE & Web Chat Session Persistence ---

export async function getLineSession(lineUserId) {
  const rows = await supabaseFetch(`line_sessions?line_user_id=eq.${encodeURIComponent(lineUserId)}&select=*`);
  return rows?.[0] || null;
}

export async function upsertLineSession(session) {
  const rows = await supabaseFetch('line_sessions?on_conflict=line_user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({
      ...session,
      updated_at: new Date().toISOString()
    })
  });
  return rows?.[0] || null;
}

export async function activateOnlineCounselingSession(sessionKey, appointmentId, displayName = null, durationMinutes = 60) {
  const existing = await getLineSession(sessionKey);
  if (existing?.session_status === 'active' && existing?.expires_at && new Date(existing.expires_at) > new Date()) {
    return existing;
  }
  const now = new Date();
  const durMin = Number(durationMinutes) > 0 ? Number(durationMinutes) : 60;
  const expiresAt = new Date(now.getTime() + durMin * 60 * 1000);
  return upsertLineSession({
    line_user_id: sessionKey,
    display_name: displayName || existing?.display_name || 'ผู้รับบริการออนไลน์',
    mode: 'online_counseling',
    appointment_id: appointmentId,
    session_status: 'active',
    started_at: now.toISOString(),
    expires_at: expiresAt.toISOString(),
    conversation_history: Array.isArray(existing?.conversation_history) ? existing.conversation_history : []
  });
}
