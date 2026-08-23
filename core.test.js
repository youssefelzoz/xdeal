/* Zero-dependency node test harness for js/core.js (M0). Run: node tests/core.test.js */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let failures = 0;
function assert(cond, label) {
  if (cond) { console.log('  ok  - ' + label); }
  else { failures++; console.error('  FAIL- ' + label); }
}

// Load core.js into global scope (it attaches X to globalThis in Node).
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8');
eval(src);
const X = globalThis.X;

console.log('[core.test] X.hash vs node:crypto SHA-256');
const ref = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const cases = ['abc', '', 'كلمة_مرور_عربية_123', 's3cure!Pass#2026', 'x'.repeat(1000)];
cases.forEach((c, i) => {
  const got = X.hash(c, 'salt' + i);
  const exp = ref('salt' + i + c);
  assert(got === exp, 'hash(' + JSON.stringify(c.slice(0, 12)) + ') matches node');
});

console.log('[core.test] X.token');
const t1 = X.token('XDX-', 8);
assert(/^XDX-[0-9a-f]{16}$/.test(t1), 'token format + length');
assert(X.token('', 4) !== X.token('', 4), 'token uniqueness');

console.log('[core.test] X.val.luhn');
assert(X.val.luhn('4111111111111111'), 'luhn accepts valid Visa');
assert(!X.val.luhn('4111111111111112'), 'luhn rejects bad checksum');
assert(!X.val.luhn('123'), 'luhn rejects short');

console.log('[core.test] X.val.email / phone / expiry / cvv / tax');
assert(X.val.email('user@example.com') && !X.val.email('bad'), 'email validator');
assert(X.val.phone('01012345678') && !X.val.phone('02012345678'), 'phone validator (EG mobile)');
assert(X.val.expiry('12/99') && !X.val.expiry('01/20'), 'expiry validator (future vs past)');
assert(X.val.cvv('123') && !X.val.cvv('12a'), 'cvv validator');
assert(X.val.egyptTaxId('123456789') && !X.val.egyptTaxId('12345'), 'egypt tax id validator');

console.log('[core.test] X.cred (password hashing)');
const rec = { password: 'cashier123' };
X.cred.migrate(rec);
assert(typeof rec.password === 'undefined', 'migrate removes plaintext password');
assert(/^[0-9a-f]{16}$/.test(rec.salt || ''), 'migrate adds random 8-byte salt');
assert(/^[0-9a-f]{64}$/.test(rec.passwordHash || ''), 'migrate adds 64-hex passwordHash');
assert(X.cred.verify(rec, 'cashier123'), 'verify matches migrated password');
assert(!X.cred.verify(rec, 'cashier124'), 'verify rejects wrong password');
const rec2 = { password: 'cashier123' };
X.cred.migrate(rec2);
assert(rec.salt !== rec2.salt, 'salts are unique per record');
assert(X.cred.hash('pass', 's') === X.hash('pass', 's'), 'cred.hash delegates to X.hash');
assert(!X.cred.verify({}, 'anything'), 'verify false for empty record');

console.log('[core.test] X.esc');
assert(X.esc('<img onerror=x>') === '&lt;img onerror=x&gt;', 'esc angle brackets');
assert(X.esc('&"\'') === '&amp;&quot;&#39;', 'esc amp/quote/apos');
assert(X.esc(null) === '' && X.esc(undefined) === '', 'esc null/undefined');

console.log('[core.test] X.log does not throw');
try { X.log('error', 'test', 'hello world'); assert(true, 'log called'); }
catch (e) { assert(false, 'log threw: ' + e.message); }

console.log('');
if (failures) { console.error('FAILED: ' + failures + ' assertion(s)'); process.exit(1); }
console.log('ALL PASS');
