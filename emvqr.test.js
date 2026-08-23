/* Zero-dependency node test harness for js/emvqr.js (M1). Run: node tests/emvqr.test.js */
'use strict';

const fs = require('fs');
const path = require('path');

let failures = 0;
function assert(cond, label) {
  if (cond) { console.log('  ok  - ' + label); }
  else { failures++; console.error('  FAIL- ' + label); }
}

// Load core.js (for X.log) then emvqr.js into global scope.
eval(fs.readFileSync(path.join(__dirname, '..', 'js', 'core.js'), 'utf8'));
eval(fs.readFileSync(path.join(__dirname, '..', 'js', 'emvqr.js'), 'utf8'));
const EMVQR = globalThis.EMVQR;

/* Independent reference: table-based CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF),
   separate code path from the implementation. */
const CRC_TABLE = (function () {
  const table = new Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 8;
    for (let k = 0; k < 8; k++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
    table[i] = c;
  }
  return table;
})();
function refCrc(data) {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc = ((crc << 8) & 0xffff) ^ CRC_TABLE[((crc >> 8) ^ data[i]) & 0xff];
  }
  return crc;
}
function utf8(s) { return Buffer.from(s, 'utf8'); }
function hexBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

console.log('[emvqr] CRC-16/CCITT-FALSE primitives');
// ASCII '123456789' bytes = 31 32 33 34 35 36 37 38 39
const ascii123456789 = '313233343536373839';
assert(EMVQR.crc16xmodem(hexBytes(ascii123456789)) === 0x29b1, 'CCITT-FALSE(FFFF) check value 0x29B1');
assert(EMVQR.crc16xmodem(hexBytes(ascii123456789), 0x0000) === 0x31c3, 'XMODEM(0000) check value 0x31C3');
const randInputs = ['abcdef', '0002010102116304', 'A0'.repeat(33)];
randInputs.forEach((h, i) => {
  assert(EMVQR.crc16xmodem(hexBytes(h)) === refCrc(hexBytes(h)), 'crc matches reference #' + i);
});

console.log('[emvqr] TLV semantics: decimal length, raw byte values');
// tlv() must emit tag + 2-digit DECIMAL byte length + raw value (Go reference:
// fmt.Sprintf("%s%02d%s", id, len(value), value)).
assert(EMVQR.tlv('59', 'ABC Hammers') === '5911ABC Hammers', 'ascii: decimal length 11, raw value');
// 'مطعم الأصيل' = 11 chars = 21 UTF-8 bytes (2-byte letters + 1-byte space)
const NAME_BYTES = Buffer.byteLength('مطعم الأصيل', 'utf8');
assert(EMVQR.tlv('59', 'مطعم الأصيل') === '59' + String(NAME_BYTES).padStart(2, '0') + 'مطعم الأصيل',
  'arabic: decimal length = byte count (21)');
let threw = false;
try { EMVQR.tlv('59', 'x'.repeat(100)); } catch (_) { threw = true; }
assert(threw, 'value over 99 bytes rejected on encode');
const parsed = EMVQR.parseTlv('000201' + '59' + String(NAME_BYTES).padStart(2, '0') + 'مطعم الأصيل' + '5406150.00');
assert(parsed.length === 3 && parsed[0].tag === '00' && parsed[0].value === '01', 'parseTlv: pfi');
assert(parsed[1].value === 'مطعم الأصيل' && parsed[1].tag === '59', 'parseTlv: arabic value round-trips');
assert(parsed[2].value === '150.00', 'parseTlv: amount value');
let badLen = false;
try { EMVQR.parseTlv('5911abc'); } catch (e) { badLen = e.message === 'declared-length-exceeds-data'; }
assert(badLen, 'parseTlv: declared length exceeding data rejected');
let badNum = false;
try { EMVQR.parseTlv('59xyabc'); } catch (e) { badNum = e.message === 'non-numeric-length'; }
assert(badNum, 'parseTlv: non-numeric length rejected');

console.log('[emvqr] External canonical vector (structure derived from reference lib, CRC independent)');
// Tag sequence mirrors the reference encode() order with raw ASCII values:
// PFI 01 | POI 12 | MAI 02=4000123456789012 | MCC 5251 | CUR 840 | AMT 10 | CO US | NAME | CITY
const vector = [
  '000201',              // 00 02 01
  '010212',              // 01 02 12 (dynamic)
  '02164000123456789012',// 02 16 4000123456789012
  '52045251',            // 52 04 5251
  '5303840',             // 53 03 840
  '540210',              // 54 02 10
  '5802US',              // 58 02 US
  '5911ABC Hammers',     // 59 11 ABC Hammers
  '6008New York',        // 60 08 New York
].join('');
const vectorCrc = refCrc(utf8(vector + '6304'));
const vectorFull = vector + '6304' + vectorCrc.toString(16).padStart(4, '0').toUpperCase();
const rv = EMVQR.parse(vectorFull);
assert(rv.valid && rv.crcOk && rv.error === null, 'canonical vector valid + CRC ok');
assert(rv.fields.name === 'ABC Hammers' && rv.fields.city === 'New York', 'vector name/city extracted');
assert(rv.fields.amount === 10 && rv.fields.currency === '840', 'vector amount/currency extracted');
assert(rv.fields.mcc === '5251' && rv.fields.country === 'US', 'vector mcc/country extracted');
assert(rv.fields.poi === '12' && rv.fields.pfi === '01', 'vector poi/pfi extracted');
assert(EMVQR.parse(vectorFull.slice(0, -4) + 'FFFF').crcOk === false, 'tampered CRC (FFFF) rejected');

console.log('[emvqr] build -> parse round-trip (Arabic, XDX scheme)');
const opts = {
  merchantId: 'mv001',
  merchantName: 'مطعم الأصيل',
  city: 'القاهرة',
  amount: 150.0,
  txnRef: 'TX-12345',
  currency: '818',
  country: 'EG',
  mcc: '5812',
  expiryEpoch: Date.now() + 300000,
  storeLabel: 'فرع وسط البلد',
};
const payload = EMVQR.build(opts);
assert(!!payload, 'build returns a payload');
assert(payload.indexOf('010212') === 6, 'POI dynamic (12) present at offset 6');
assert(payload.indexOf('5406150.00') !== -1, 'amount TLV uses decimal length + raw value');
assert(payload.indexOf('0003XDX0105mv001') !== -1, 'MAI: GUID template + decimal lengths (00 03 XDX, 01 05 mv001)');
assert(payload.indexOf('59' + String(NAME_BYTES).padStart(2, '0') + 'مطعم الأصيل') !== -1,
  'name TLV: decimal length = byte count (' + NAME_BYTES + ')');
assert(payload.indexOf('6014' + 'القاهرة') !== -1, 'city TLV: byte length 14 for 7 Arabic chars');
assert(payload.indexOf('6240' + '0108TX-12345') !== -1, 'tag 62: bill number sub-TLV raw');
const builtCrc = parseInt(payload.slice(-4), 16);
assert(refCrc(utf8(payload.slice(0, -4))) === builtCrc, 'embedded CRC matches independent refCrc');
const r = EMVQR.parse(payload);
assert(r.valid && r.crcOk && r.error === null, 'parsed payload valid + CRC ok');
assert(r.fields.amount === 150, 'amount round-trips (150)');
assert(r.fields.merchantId === 'mv001', 'merchantId round-trips');
assert(r.fields.txnRef === 'TX-12345', 'txnRef round-trips');
assert(r.fields.name === 'مطعم الأصيل', 'UTF-8 merchant name round-trips');
assert(r.fields.city === 'القاهرة', 'UTF-8 city round-trips');
assert(r.fields.currency === '818' && r.fields.country === 'EG', 'currency/country round-trip');
assert(r.fields.storeLabel === 'فرع وسط البلد', 'storeLabel round-trips (UTF-8)');
assert(r.fields.guid === 'XDX', 'GUID = XDX');
assert(typeof r.fields.expiryEpoch === 'number' && r.fields.expiryEpoch > 0, 'expiryEpoch round-trips');
assert(r.fields.poi === '12' && r.fields.mcc === '5812', 'poi/mcc round-trip');

console.log('[emvqr] clipping');
assert(EMVQR.clip('A'.repeat(30), 25) === 'A'.repeat(25), 'ascii clipped to 25');
const longArabic = 'محل للمواد الغذائية والبيع بالتجزئة';
assert(EMVQR.clip(longArabic, 25).length < longArabic.length && Buffer.byteLength(EMVQR.clip(longArabic, 25), 'utf8') <= 25, 'arabic clipped to 25 bytes max');

console.log('[emvqr] optional amount (request-to-pay QR)');
const noAmt = EMVQR.build({ merchantId: 'mv001', merchantName: 'مطعم الأصيل', city: 'القاهرة', txnRef: 'QR-ABC123' });
assert(!!noAmt, 'build without amount returns payload');
assert(noAmt.indexOf('5406') === -1 && noAmt.indexOf('540') === -1, 'tag 54 omitted when amount not passed');
const rNoAmt = EMVQR.parse(noAmt);
assert(rNoAmt.valid && rNoAmt.crcOk, 'amount-less payload valid + CRC ok');
assert(rNoAmt.fields.amount === null && rNoAmt.fields.merchantId === 'mv001', 'amount null, merchantId present');

console.log('[emvqr] rejection paths');
assert(EMVQR.build({ merchantName: 'X', amount: 'abc', merchantId: 'm' }) === null, 'invalid amount rejected when provided');
assert(EMVQR.build({ merchantName: 'X', amount: 'Infinity' }) === null, 'infinite amount rejected');
assert(EMVQR.build({ merchantName: '', amount: 10, merchantId: 'm' }) === null, 'missing merchant name rejected');
assert(EMVQR.build({ merchantName: 'X', amount: 10 }) === null, 'missing merchantId rejected');
assert(EMVQR.parse('').valid === false, 'empty rejected');
assert(EMVQR.parse('123').valid === false, 'too short rejected');
assert(EMVQR.parse(12345).valid === false, 'non-string rejected');
const pfiBad = payload.slice(0, 0) + '000202' + payload.slice(6, -4) + 'FFFF';
assert(EMVQR.parse(pfiBad).valid === false, 'unsupported PFI rejected');
const tampered = payload.slice(0, 4) + '03' + payload.slice(6, -4) + 'ABCD';
assert(EMVQR.parse(tampered).crcOk === false, 'tampered payload fails CRC');

console.log('');
if (failures) { console.error('FAILED: ' + failures + ' assertion(s)'); process.exit(1); }
console.log('ALL PASS');
