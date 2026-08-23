/* Zero-dependency node test for cashier scanned-customer card builder (design change).
   Run: node tests/cashier-scan.test.js
   Loads core.js (defines X) then cashier.js (guarded boot) and exercises buildScanCardHtml. */
'use strict';

const fs = require('fs');
const path = require('path');

let failures = 0;
function ok(cond, label) {
  if (cond) { console.log('  ok  - ' + label); }
  else { failures++; console.error('  FAIL- ' + label); }
}

eval(fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8'));
const cashierSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'cashier.js'), 'utf8');
eval(cashierSrc);
const buildScanCardHtml = module.exports.buildScanCardHtml;
ok(typeof buildScanCardHtml === 'function', 'builder exported from cashier.js');

const active = {
  customerName: 'أحمد علي',
  memberId: 'XD-2024-001',
  subscriptionActive: true,
  hasOffer: true,
  offerTitle: 'خصم الصيف',
  discountPct: 25
};
const html = buildScanCardHtml(active);
ok(html.indexOf('cpos-customer-card') !== -1, 'renders customer card wrapper');
ok(html.indexOf('cpos-customer-status-dot--active') !== -1, 'active status dot class');
ok(html.indexOf('cpos-sub-badge--active') !== -1, 'active subscription badge class');
ok(html.indexOf('>أحمد علي<') !== -1, 'customer name present');
ok(html.indexOf('XD-2024-001') !== -1, 'member id present');
ok(html.indexOf('عرض: خصم الصيف · 25%') !== -1, 'offer line present');

const expired = { customerName: 'سامي', memberId: 'XD-9', subscriptionActive: false, hasOffer: false };
const html2 = buildScanCardHtml(expired);
ok(html2.indexOf('cpos-customer-status-dot--expired') !== -1, 'expired status dot class');
ok(html2.indexOf('cpos-sub-badge--expired') !== -1, 'expired subscription badge class');
ok(html2.indexOf('اشتراك منتهٍ') !== -1, 'expired badge text');

const evil = { customerName: '<img src=x onerror=alert(1)>', memberId: 'X', subscriptionActive: true, hasOffer: false };
const html3 = buildScanCardHtml(evil);
ok(html3.indexOf('<img src=x') === -1, 'customer name is escaped (no raw tag)');

// --- missing-method fix: _resolveEmailById / _resolveNameById (LS_USERS_DATA keyed by email) ---
// Store is a global provided by app.js at runtime; stub it for the node harness.
const seeded = {
  'amr@example.com': { id: 'XD-2024-001', email: 'amr@example.com', name: 'عمرو خالد' },
  'lara@example.com': { id: 'XD-2024-002', email: 'lara@example.com', name: 'لارا سمير' }
};
global.Store = {
  get: function (k) { return k === 'xdeal_users_data' ? seeded : null; }
};
ok(module.exports._resolveEmailById('XD-2024-001') === 'amr@example.com', 'resolve email by member id');
ok(module.exports._resolveNameById('XD-2024-002') === 'لارا سمير', 'resolve name by member id');
ok(module.exports._resolveEmailById('XD-UNKNOWN') === null, 'unknown member id -> null (no throw)');
ok(module.exports._resolveEmailById('') === null, 'empty member id -> null (no throw)');

console.log(failures ? ('\nFAIL (' + failures + ')') : '\nALL PASS');
process.exit(failures ? 1 : 0);
