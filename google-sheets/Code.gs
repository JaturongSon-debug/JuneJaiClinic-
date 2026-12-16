/**
 * Google Apps Script สำหรับ จุนใจ คลินิก (JuneJai Clinic) — Phase 3
 * ผูกกับ Google Sheets ID: 1FLsvfKrEVdvS5o17601aVxXsV6dPxXbrqpdz7s3NThY
 *
 * วิธีติดตั้ง (ทำครั้งเดียว 1 นาที):
 * 1. เปิดไฟล์ Google Sheets: https://docs.google.com/spreadsheets/d/1FLsvfKrEVdvS5o17601aVxXsV6dPxXbrqpdz7s3NThY/edit
 * 2. ไปที่เมนู Extensions (ส่วนขยาย) -> Apps Script
 * 3. ลบโค้ดเดิมออกทั้งหมด แล้ววางโค้ดไฟล์นี้ลงไป กด Save
 * 4. กดปุ่ม Deploy (ทำให้ใช้งานได้) -> New deployment (การทำให้ใช้งานได้รายการใหม่)
 *    - Select type: Web app (เว็บแอป)
 *    - Execute as: Me (ฉัน)
 *    - Who has access: Anyone (ทุกคน)
 * 5. คัดลอก Web App URL (https://script.google.com/macros/s/.../exec)
 *    นำไปวางในหน้า Admin Portal -> แท็บ "💰 รายได้ & Google Sheets" ของเว็บไซต์คลินิกได้เลย!
 */

const SPREADSHEET_ID = '1FLsvfKrEVdvS5o17601aVxXsV6dPxXbrqpdz7s3NThY';

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.openById(data.spreadsheetId || SPREADSHEET_ID);

    // 1. แท็บ "รายการจองคิว"
    let bookingSheet = ss.getSheetByName('รายการจองคิว');
    if (!bookingSheet) {
      bookingSheet = ss.insertSheet('รายการจองคิว');
    }
    bookingSheet.clearContents();

    const bookingHeaders = [
      'รหัสคิว',
      'วันที่นัด',
      'รอบเวลา',
      'ประเภทบริการ',
      'สถานะคิว',
      'ค่าบริการ (บาท)',
      'สถานะชำระเงิน',
      'ประเภทลูกค้า',
      'ชื่อผู้รับบริการ',
      'เบอร์โทรศัพท์',
      'LINE ID',
      'เลื่อนนัดมาจาก',
      'ประเด็นที่ปรึกษา',
      'AI สรุปประเด็นเคส',
      'ช่องทางจอง',
      'วันที่สร้างรายการ'
    ];
    const rows = [bookingHeaders];

    const list = Array.isArray(data.appointments) ? data.appointments : [];
    list.forEach(function (a) {
      rows.push([
        a.code,
        a.date,
        a.time,
        a.serviceType,
        a.status,
        a.priceThb,
        a.paymentStatus,
        a.clientType,
        a.name,
        "'" + a.phone,
        a.lineId,
        a.rescheduledFrom,
        a.notes,
        a.aiSummary,
        a.source,
        a.createdAt
      ]);
    });

    bookingSheet.getRange(1, 1, rows.length, bookingHeaders.length).setValues(rows);
    bookingSheet.getRange(1, 1, 1, bookingHeaders.length).setFontWeight('bold').setBackground('#E8F3EC');

    // 2. แท็บ "สรุปรายได้"
    let revSheet = ss.getSheetByName('สรุปรายได้');
    if (!revSheet) {
      revSheet = ss.insertSheet('สรุปรายได้');
    }
    revSheet.clearContents();

    const revHeaders = [
      'เดือน (YYYY-MM)',
      'จำนวนคิวทั้งหมด',
      'คิวเข้าคลินิก',
      'คิวออนไลน์ (350฿)',
      'คิวยกเลิก',
      'รายได้ชำระแล้ว (บาท)',
      'รายได้รอตรวจสลิป (บาท)',
      'อัปเดตล่าสุด'
    ];
    const revRows = [revHeaders];
    const byMonth = (data.summary && Array.isArray(data.summary.byMonth)) ? data.summary.byMonth : [];
    byMonth.forEach(function (m) {
      revRows.push([
        m.month,
        m.totalBookings,
        m.inClinicCount,
        m.onlineCount,
        m.cancelledCount,
        m.paidRevenueThb,
        m.pendingRevenueThb,
        data.syncedAt
      ]);
    });

    revSheet.getRange(1, 1, revRows.length, revHeaders.length).setValues(revRows);
    revSheet.getRange(1, 1, 1, revHeaders.length).setFontWeight('bold').setBackground('#FCE7EB');

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, syncedBookings: list.length, syncedMonths: byMonth.length })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
