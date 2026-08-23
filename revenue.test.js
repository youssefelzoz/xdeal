/* Zero-dependency node test for the revenue plan subscription price.
   Goal: customer pays 250 EGP/month (same plan: 1 EGP fee + 4% commission unchanged).
   Run: node tests/revenue.test.js */
'use strict';

const fs = require('fs');
const path = require('path');

let failures = 0;
function ok(cond, label) {
  if (cond) { console.log('  ok  - ' + label); }
  else { failures++; console.error('  FAIL- ' + label); }
}

const appSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');

const sub = appSrc.match(/const\s+SUBSCRIPTION_PRICE\s*=\s*(\d+)\s*;/);
const ref = appSrc.match(/const\s+REFERRAL_BONUS\s*=\s*(\d+)\s*;/);

ok(!!sub, 'SUBSCRIPTION_PRICE constant present');
ok(sub && Number(sub[1]) === 250, 'SUBSCRIPTION_PRICE is 250 (customer pays 250 EGP/month)');
ok(!!ref && Number(ref[1]) === 100, 'REFERRAL_BONUS unchanged at 100 (only subscription changed)');
ok(appSrc.includes('activeSubscriptionCount() * SUBSCRIPTION_PRICE'), 'revenue calc is wired to SUBSCRIPTION_PRICE');

// Guard: no subscription price of 100 EGP left in any HTML (catches missed display strings).
const htmlFiles = fs.readdirSync(path.join(__dirname, '..')).filter(function (f) { return f.endsWith('.html'); });
const stalePatterns = [
  /promo-price-amount">\s*100\s*</,
  /checkout-price-amount">\s*100\s*</,
  /100 Egyptian Pounds/,
  /Price:\s*100 Egyptian Pounds/
];
let stale = 0;
htmlFiles.forEach(function (f) {
  const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  stalePatterns.forEach(function (p) {
    if (p.test(src)) { stale++; console.error('  STALE- ' + f + ' still shows subscription 100 EGP'); }
  });
});
ok(stale === 0, 'no subscription 100 EGP left in HTML displays');

console.log(failures ? ('\nFAIL (' + failures + ')') : '\nALL PASS');
process.exit(failures ? 1 : 0);
