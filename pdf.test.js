/* ============================================================
   PdfCtrl unit tests (M6) – VAT math + invoice HTML rendering.
   Pure node; no DOM/PDF deps required.
   ============================================================ */
'use strict';

const assert = require('assert');
const path = require('path');
const PdfCtrl = require(path.join(__dirname, '..', 'js', 'pdf.js'));

let passed = 0, failed = 0;
function ok(name, cond) {
  if (cond) { passed++; console.log('  ok  - ' + name); }
  else { failed++; console.log('  FAIL - ' + name); }
}

console.log('[pdf] VAT + totals math');
const originalPrice = 1000, savedAmount = 250;
const net = originalPrice - savedAmount; // 750
const vat = Math.round((net * 0.14 + Number.EPSILON) * 100) / 100; // 105
ok('round2(1000*0.07) = 70', PdfCtrl.round2(1000 * 0.07) === 70);
ok('net = original - saved = 750', net === 750);
ok('vat 14% of 750 = 105', vat === 105);
ok('total = 855', vat + net === 855);
ok('VAT_RATE is 0.14', PdfCtrl.VAT_RATE === 0.14);
ok('round2 to cents: 1.234 -> 1.23', PdfCtrl.round2(1.234) === 1.23);
ok('round2(10.005) = 10.01', PdfCtrl.round2(10.005) === 10.01);

console.log('[pdf] invoice HTML');
const html = PdfCtrl.buildHtml({
  invoiceNo: 'txn_123',
  date: '11 Aug 2026',
  vendorName: 'مطعم ABC',
  branchName: 'فرع وسط البلد',
  customerLine: 'Ahmed (ahmed@demo.com)',
  methodLabel: 'مسح QR',
  cashierName: 'Aya',
  originalPrice: 1000,
  discountPct: 25,
  savedAmount: 250,
  offerTitle: 'خصم 25%',
  qrText: 'XDX-TEST',
});
ok('contains invoice no', html.includes('txn_123'));
ok('contains vendor name', html.includes('مطعم ABC'));
ok('contains branch', html.includes('فرع وسط البلد'));
ok('contains net 750.00', html.includes('750.00'));
ok('contains vat 105.00', html.includes('105.00'));
ok('contains total 855.00', html.includes('855.00'));
ok('contains saved banner', html.includes('وفرت'));
ok('contains VAT label', html.includes('ضريبة القيمة المضافة 14%'));
ok('contains offer title', html.includes('خصم 25%'));

console.log('[pdf] escaping in HTML');
const evil = PdfCtrl.buildHtml({
  invoiceNo: 'a<b>c', vendorName: '<img src=x onerror=alert(1)>',
  originalPrice: 10, discountPct: 5, savedAmount: 1, qrText: 'x',
});
ok('invoice no escaped', !evil.includes('a<b>c') && evil.includes('a&lt;b&gt;c'));
ok('vendor name escaped', !evil.includes('<img') && evil.includes('&lt;img'));
ok('no raw script tag', !evil.includes('<script'));

console.log('[pdf] zero/edge inputs');
const zero = PdfCtrl.buildHtml({ originalPrice: 0, discountPct: 0, savedAmount: 0, qrText: '' });
ok('zero net renders', zero.includes('EGP 0.00'));
ok('zero invoice still has QR fallback text', zero.includes('XDeal'));

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
