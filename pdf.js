/* ============================================================
   PdfCtrl – PDF invoice/receipt generation (M6)
   jsPDF 4.2.1 + html2canvas 1.4.1 (pinned) render an RTL/Arabic
   A4 invoice; qrcode-generator embeds the payment/verification QR.
   Load AFTER core.js on pages that offer downloads.
   Degrades gracefully (toast + console) when a dependency is absent.
   @API_HOOK – backend: GET /api/invoices/:id (server-rendered PDF)
   ============================================================ */
const PdfCtrl = (function () {
  'use strict';

  const VAT_RATE = 0.14; // Egypt VAT (14%)
  const WINDOW_WIDTH = 794; // CSS px for A4 @ 96dpi (210mm)

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function money(n) {
    return 'EGP ' + (Number(n) || 0).toFixed(2);
  }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /** Data-URL PNG for a QR payload (qrcode-generator global). */
  function qrDataUrl(text) {
    if (typeof qrcode !== 'function') return null;
    try {
      const q = qrcode(0, 'M');
      q.addData(String(text));
      q.make();
      return q.createDataURL(4, 12);
    } catch (e) {
      if (typeof X !== 'undefined') X.log('warn', 'pdf', 'QR render failed');
      return null;
    }
  }

  /**
   * Build the invoice HTML string.
   * data = { invoiceNo, date, vendorName, branchName, customerLine, methodLabel,
   *          cashierName, originalPrice, discountPct, savedAmount, offerTitle, qrText }
   */
  function buildHtml(data) {
    const originalPrice = Number(data.originalPrice) || 0;
    const savedAmount = Number(data.savedAmount) || 0;
    const net = round2(originalPrice - savedAmount);
    const vat = round2(net * VAT_RATE);
    const total = round2(net + vat);
    const qr = qrDataUrl(data.qrText || data.invoiceNo || 'XDeal');

    const row = (label, value, strong) => `
      <tr>
        <td>${label}</td>
        <td style="text-align:left">${strong ? '<strong>' + value + '</strong>' : value}</td>
      </tr>`;

    return `
    <div style="direction:rtl;text-align:right;font-family:Segoe UI,Tahoma,Arial,sans-serif;color:#1f2933;width:${WINDOW_WIDTH}px;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #6b21a8;padding-bottom:12px;">
        <div>
          <span style="font-size:30px;font-weight:800;color:#6b21a8;">X<span style="color:#0f172a;">Deal</span></span>
          <div style="font-size:12px;color:#64748b;">Discount Wallet</div>
        </div>
        <div style="text-align:left;">
          <div style="font-size:20px;font-weight:700;color:#0f172a;">فاتورة / INVOICE</div>
          <div style="font-size:12px;color:#64748b;">${esc(data.date || '')}</div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;gap:16px;padding:16px 0;font-size:13px;">
        <div>
          <div style="color:#64748b;font-size:11px;">التاجر</div>
          <div style="font-weight:700;">${esc(data.vendorName || '—')}</div>
          ${data.branchName ? '<div style="color:#64748b;">' + esc(data.branchName) + '</div>' : ''}
          <div style="color:#64748b;font-size:11px;margin-top:6px;">العميل</div>
          <div style="font-weight:700;">${esc(data.customerLine || '—')}</div>
        </div>
        <div style="text-align:left;">
          <div style="color:#64748b;font-size:11px;">رقم الفاتورة</div>
          <div style="font-weight:700;">${esc(data.invoiceNo || '—')}</div>
          <div style="color:#64748b;font-size:11px;margin-top:6px;">الطريقة</div>
          <div style="font-weight:700;">${esc(data.methodLabel || '—')}</div>
          <div style="color:#64748b;font-size:11px;margin-top:6px;">الكاشير</div>
          <div style="font-weight:700;">${esc(data.cashierName || '—')}</div>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        ${row('الإجمالي قبل الخصم', money(originalPrice))}
        ${row('قيمة الخصم (' + esc(data.discountPct) + '%)', '-' + money(savedAmount))}
        ${row('صافي المبلغ', money(net))}
        ${row('ضريبة القيمة المضافة 14%', money(vat))}
        ${row('الإجمالي المستحق', money(total), true)}
      </table>
      <div style="margin-top:12px;padding:10px 14px;border-radius:8px;background:#f5f3ff;color:#6b21a8;font-weight:700;text-align:center;">
        وفرت ${money(savedAmount)} بفضل XDeal
      </div>
      ${data.offerTitle ? '<div style="margin-top:8px;font-size:12px;color:#64748b;">العرض: ' + esc(data.offerTitle) + '</div>' : ''}

      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:18px;padding-top:12px;border-top:1px solid #e2e8f0;">
        <div style="font-size:12px;color:#64748b;max-width:430px;">
          <div style="font-weight:700;color:#0f172a;margin-bottom:4px;">شكراً لزيارتك!</div>
          امسح الرمز للتحقق من الفاتورة، أو استخدمه لدفع قيمة متكررة.
        </div>
        ${qr ? '<img src="' + qr + '" width="110" height="110" alt="QR">' : ''}
      </div>
    </div>`;
  }

  const JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@4.2.1/dist/jspdf.umd.min.js';
  const H2C_URL = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';

  /** Lazy-load jsPDF + html2canvas, then invoke cb once both are available. */
  function ensureDeps(cb) {
    if (typeof html2canvas === 'function' && window.jspdf && typeof window.jspdf.jsPDF === 'function') {
      cb(); return;
    }
    const urls = [];
    if (typeof html2canvas !== 'function') urls.push(H2C_URL);
    if (!window.jspdf) urls.push(JSPDF_URL);
    let pending = urls.length;
    urls.forEach(src => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => { if (--pending === 0) cb(); };
      s.onerror = () => { if (--pending === 0) cb(); };
      document.head.appendChild(s);
    });
  }

  /**
   * Render + download the invoice as a PDF.
   * @param {Object} data invoice payload (see buildHtml)
   * @returns {boolean} true if generation started
   */
  function invoice(data) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    ensureDeps(() => {
      if (typeof html2canvas !== 'function' || !window.jspdf || typeof window.jspdf.jsPDF !== 'function') {
        if (typeof X !== 'undefined') X.log('warn', 'pdf', 'jsPDF/html2canvas failed to load');
        return;
      }
      const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
      doc.html(buildHtml(data), {
        x: 0,
        y: 0,
        width: 210,
        windowWidth: WINDOW_WIDTH,
        margin: 10,
        autoPaging: 'text',
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
      }).then(() => {
        const name = (data.filename || 'XDeal-' + (data.invoiceNo || 'receipt')) + '.pdf';
        doc.save(name);
      }).catch((e) => {
        if (typeof X !== 'undefined') X.log('error', 'pdf', 'PDF generation failed: ' + (e && e.message));
      });
    });
    return true;
  }

  /**
   * Render + download a tabular report as a PDF.
   * data = { title, subtitle, head: [strings], rows: [[strings]], footer, filename }
   * @returns {boolean} true if generation started
   */
  function report(data) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    ensureDeps(() => {
      if (typeof html2canvas !== 'function' || !window.jspdf || typeof window.jspdf.jsPDF !== 'function') {
        if (typeof X !== 'undefined') X.log('warn', 'pdf', 'jsPDF/html2canvas failed to load');
        return;
      }
      const head = (data.head || []).map(c => '<th>' + esc(c) + '</th>').join('');
      const rows = (data.rows || []).map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('');
      const html = `
      <div style="direction:rtl;text-align:right;font-family:Segoe UI,Tahoma,Arial,sans-serif;color:#1f2933;width:${WINDOW_WIDTH}px;">
        <div style="border-bottom:3px solid #6b21a8;padding-bottom:10px;">
          <span style="font-size:28px;font-weight:800;color:#6b21a8;">X<span style="color:#0f172a;">Deal</span></span>
          <div style="font-size:18px;font-weight:700;color:#0f172a;margin-top:4px;">${esc(data.title || 'Report')}</div>
          ${data.subtitle ? '<div style="font-size:12px;color:#64748b;">' + esc(data.subtitle) + '</div>' : ''}
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:11px;margin-top:12px;">
          ${head ? '<thead><tr style="background:#6b21a8;color:#fff;">' + head + '</tr></thead>' : ''}
          <tbody>${rows}</tbody>
        </table>
        ${data.footer ? '<div style="margin-top:14px;font-size:12px;color:#64748b;">' + esc(data.footer) + '</div>' : ''}
      </div>`;
      const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
      doc.html(html, {
        x: 0, y: 0, width: 210, windowWidth: WINDOW_WIDTH, margin: 10,
        autoPaging: 'text',
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
      }).then(() => {
        doc.save((data.filename || 'XDeal-Report') + '.pdf');
      }).catch((e) => {
        if (typeof X !== 'undefined') X.log('error', 'pdf', 'Report PDF failed: ' + (e && e.message));
      });
    });
    return true;
  }

  return { invoice, report, qrDataUrl, round2, VAT_RATE, buildHtml };
})();

/* Expose for node tests (no DOM deps needed) */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = PdfCtrl;
}
