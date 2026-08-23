/* ============================================================
   EMVQR – EMVCo Merchant-Presented QR (dynamic) encode/decode.
   Pure TLV logic, no DOM. Spec: EMVCo Merchant-Presented QR v1.1.
   Load after js/core.js (uses X.log). Exposes global EMVQR.

   TLV semantics (confirmed against reference implementations):
   - Values are RAW character data (UTF-8 byte stream), NOT hex.
   - Length field = 2-digit DECIMAL byte count (max 99).
   - CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) over the whole
     payload INCLUDING the "6304" prefix, excluding the 4 CRC chars.
   ============================================================ */
(function (global) {
  'use strict';

  const te = new TextEncoder();
  const td = new TextDecoder('utf-8');

  const log = function (msg) {
    if (global.X && typeof global.X.log === 'function') global.X.log('error', 'emvqr', msg);
  };

  function bytes(str) { return te.encode(str); }          // UTF-8 byte array
  function text(buf) { return td.decode(buf); }           // bytes -> string

  /* UTF-8-safe clipping: truncate so the byte length stays <= max. */
  function clip(str, max) {
    if (bytes(str).length <= max) return str;
    let out = '';
    for (const ch of str) {
      if (bytes(out + ch).length > max) break;
      out += ch;
    }
    return out;
  }

  /* TLV encode: tag(2) + decimal byte-length(2) + raw value. */
  function tlv(tag, value) {
    const b = bytes(value);
    if (b.length > 99) throw new Error('emvqr: value for ' + tag + ' exceeds 99 bytes');
    return tag + String(b.length).padStart(2, '0') + value;
  }

  /* TLV decode: [{ tag, value }]. Byte-based, 2-digit decimal lengths. */
  function parseTlv(str) {
    const b = bytes(str);
    const out = [];
    let i = 0;
    while (i < b.length) {
      if (i + 4 > b.length) throw new Error('truncated-tlv');
      const tag = text(b.subarray(i, i + 2));
      const lenChars = text(b.subarray(i + 2, i + 4));
      if (!/^\d{2}$/.test(lenChars)) throw new Error('non-numeric-length');
      const len = parseInt(lenChars, 10);
      if (i + 4 + len > b.length) throw new Error('declared-length-exceeds-data');
      out.push({ tag: tag, value: text(b.subarray(i + 4, i + 4 + len)) });
      i += 4 + len;
    }
    return out;
  }

  function toMap(list) {
    const map = {};
    for (let i = 0; i < list.length; i++) map[list[i].tag] = list[i].value;
    return map;
  }

  /* CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF, no reflection, no xor-out. */
  function crc16(arr, initial) {
    let crc = (initial === undefined ? 0xffff : initial) & 0xffff;
    for (let i = 0; i < arr.length; i++) {
      crc ^= arr[i] << 8;
      for (let j = 0; j < 8; j++) {
        crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
      }
    }
    return crc;
  }

  function crcString(v) { return v.toString(16).padStart(4, '0').toUpperCase(); }

  /* Merchant Account Information (tags 02–51): prefer the sub-template whose
     GUID (tag 00) is our scheme (XDX); otherwise take the first. */
  function findMerchantAccount(map) {
    let fallback = null;
    for (let t = 2; t <= 51; t++) {
      const tag = String(t).padStart(2, '0');
      if (!map[tag]) continue;
      let sub;
      try { sub = toMap(parseTlv(map[tag])); } catch (_) { continue; }
      if (sub['00'] === 'XDX') return sub;
      if (!fallback) fallback = sub;
    }
    return fallback || {};
  }

  const DEFAULT_MCC = '5812';

  /**
   * Build an EMVCo Merchant-Presented QR payload (dynamic).
   * Tag 54 (amount) is optional: pass it for a fixed charge, omit for a
   * request-to-pay code whose amount is confirmed later.
   * @param {Object} o { merchantId, merchantName, city, amount, txnRef,
   *                    currency='818', country='EG', mcc='5812',
   *                    expiryEpoch(ms), storeLabel, mode }
   * @returns {string|null} full payload string (incl. CRC), or null on invalid input
   */
  function build(o) {
    const opts = o || {};
    const merchantId = String(opts.merchantId || '').trim();
    const merchantName = String(opts.merchantName || '').trim();
    const txnRef = String(opts.txnRef || '').trim();
    const amountNum = Number(opts.amount);
    if (!merchantName) { log('build: merchantName required'); return null; }
    if (!merchantId) { log('build: merchantId required'); return null; }
    // Tag 54 is optional per EMVCo: a request-to-pay QR may omit the amount.
    // If provided it must be a finite, non-negative value.
    const hasAmount = opts.amount !== undefined && opts.amount !== null && opts.amount !== '';
    if (hasAmount && (!(amountNum >= 0) || !Number.isFinite(amountNum))) {
      log('build: invalid amount'); return null;
    }
    const amountFixed = hasAmount ? amountNum.toFixed(2) : null;
    const currency = String(opts.currency || '818');
    const country = String(opts.country || 'EG');
    const mcc = String(opts.mcc || DEFAULT_MCC);
    const city = clip(String(opts.city || '').trim() || merchantName, 15);
    const expiryEpoch = opts.expiryEpoch ? String(Math.floor(Number(opts.expiryEpoch))) : '';
    const storeLabel = String(opts.storeLabel || '').trim();

    let ma = tlv('00', 'XDX');                            // globally unique identifier
    ma += tlv('01', merchantId);
    if (txnRef) ma += tlv('02', txnRef);
    if (expiryEpoch) ma += tlv('04', expiryEpoch);

    let p = '';
    p += tlv('00', '01');                                 // payload format indicator
    p += tlv('01', opts.mode === 'static' ? '11' : '12'); // point of initiation
    p += tlv('04', ma);                                   // merchant account information
    p += tlv('52', mcc);
    p += tlv('53', currency);
    if (amountFixed !== null) p += tlv('54', amountFixed);
    p += tlv('58', country);
    p += tlv('59', clip(merchantName, 25));
    p += tlv('60', city);

    let ad = '';
    if (txnRef) ad += tlv('01', txnRef);                  // bill number
    if (storeLabel) ad += tlv('09', storeLabel);          // store label
    if (ad) p += tlv('62', ad);

    p += '6304' + crcString(crc16(bytes(p + '6304')));
    return p;
  }

  /**
   * Decode + verify an EMVCo payload.
   * @returns {Object} { valid, crcOk, error, fields }
   */
  function parse(payload) {
    const result = { valid: false, crcOk: false, error: null, fields: {} };
    if (typeof payload !== 'string' || payload.length < 8) {
      result.error = 'payload-too-short';
      return result;
    }

    const crcChars = payload.slice(-4);
    result.crcOk = /^[0-9A-F]{4}$/i.test(crcChars) &&
      crc16(bytes(payload.slice(0, -4))) === parseInt(crcChars, 16);

    let list;
    try { list = parseTlv(payload); }
    catch (e) { result.error = e.message; return result; }
    const map = toMap(list);

    if (map['00'] !== '01') { result.error = 'unsupported-pfi'; return result; }
    result.valid = true;

    const f = result.fields;
    f.pfi = map['00'];
    f.poi = map['01'] || null;
    f.mcc = map['52'] || null;
    f.currency = map['53'] || null;
    f.amount = map['54'] ? Number(map['54']) : null;
    f.country = map['58'] || null;
    f.name = map['59'] || null;
    f.city = map['60'] || null;

    const ma = findMerchantAccount(map);
    f.guid = ma['00'] || null;
    f.merchantId = ma['01'] || null;
    f.txnRef = ma['02'] || null;
    f.expiryEpoch = ma['04'] ? parseInt(ma['04'], 10) : null;

    const ad = map['62'] ? toMap(parseTlv(map['62'])) : {};
    f.billNumber = ad['01'] || null;
    f.storeLabel = ad['09'] || null;

    return result;
  }

  global.EMVQR = {
    build: build,
    parse: parse,
    crc16xmodem: crc16,
    tlv: tlv,
    parseTlv: parseTlv,
    clip: clip,
  };
})(typeof window !== 'undefined' ? window : globalThis);
