/* ============================================================
   X CORE – shared utilities (logging, escaping, hashing, tokens, validation)
   Load BEFORE app.js on every page. Zero dependencies, no build step.
   ============================================================ */
(function (global) {
  'use strict';

  const X = global.X = global.X || {};

  /* ------------------------------------------------------------
     X.log – async, non-blocking logger.
     Levels: debug | info | warn | error. Batches writes to
     localStorage 'xdeal_logs' (cap 200) via requestIdleCallback.
     Never throws. Console mirror for warn/error.
     @API_HOOK – POST /api/logs   (backend: persist + aggregate)
     ------------------------------------------------------------ */
  X.log = (function () {
    const KEY = 'xdeal_logs';
    const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
    const CAP = 200;
    const SINK = { debug: 'debug', info: 'info', warn: 'warn', error: 'error' };
    let queue = [];
    let flushing = false;

    function persist() {
      if (queue.length === 0) { flushing = false; return; }
      const batch = queue;
      queue = [];
      try {
        let list = [];
        try { list = JSON.parse(global.localStorage.getItem(KEY) || '[]'); } catch (_) { list = []; }
        if (!Array.isArray(list)) list = [];
        list = batch.concat(list).slice(0, CAP);
        global.localStorage.setItem(KEY, JSON.stringify(list));
      } catch (_) { /* storage unavailable/full: drop batch silently */ }
      flushing = false;
    }

    function schedule() {
      if (flushing) return;
      flushing = true;
      if (typeof global.requestIdleCallback === 'function') {
        global.requestIdleCallback(persist, { timeout: 1200 });
      } else {
        global.setTimeout(persist, 0);
      }
    }

    return function (level, tag, message, data) {
      try {
        const lvl = Object.prototype.hasOwnProperty.call(LEVELS, level) ? LEVELS[level] : 1;
        if (lvl >= LEVELS.warn && SINK[level] && global.console && typeof global.console[SINK[level]] === 'function') {
          global.console[SINK[level]]('[X:' + tag + ']', message, data === undefined ? '' : data);
        }
        queue.push({
          ts: new Date().toISOString(),
          level: level,
          tag: String(tag),
          message: String(message),
        });
        schedule();
      } catch (_) { /* never let logging break the app */ }
    };
  })();

  /* ------------------------------------------------------------
     X.esc – HTML-escape for safe interpolation into innerHTML.
     ------------------------------------------------------------ */
  X.esc = function (value) {
    if (value === undefined || value === null) return '';
    return String(value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  /* ------------------------------------------------------------
     X.hash – SHA-256 (pure JS, sync). Input is UTF-8 encoded first,
     so Arabic/Unicode passwords hash correctly. Returns lowercase hex.
     ------------------------------------------------------------ */
  const sha256 = (function () {
    function rightRotate(value, amount) { return (value >>> amount) | (value << (32 - amount)); }

    function sha256(binStr) {
      const maxWord = Math.pow(2, 32);
      let result = '';
      const words = [];
      const asciiBitLength = binStr.length * 8;
      let hash = [];
      const k = [];
      let primeCounter = 0;
      const isComposite = {};

      for (let candidate = 2; primeCounter < 64; candidate++) {
        if (!isComposite[candidate]) {
          for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
          hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
          k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
        }
      }

      binStr += '\x80';
      while (binStr.length % 64 - 56) binStr += '\x00';
      for (let i = 0; i < binStr.length; i++) {
        const j = binStr.charCodeAt(i);
        words[i >> 2] |= j << ((3 - i) % 4) * 8;
      }
      words[words.length] = (asciiBitLength / maxWord) | 0;
      words[words.length] = asciiBitLength;

      for (let j = 0; j < words.length;) {
        const w = words.slice(j, j += 16);
        const oldHash = hash;
        hash = hash.slice(0, 8);

        for (let i = 0; i < 64; i++) {
          const w15 = w[i - 15];
          const w2 = w[i - 2];
          const a = hash[0];
          const e = hash[4];
          const temp1 = hash[7]
            + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
            + ((e & hash[5]) ^ ((~e) & hash[6]))
            + k[i]
            + (w[i] = (i < 16) ? w[i] : (
                w[i - 16]
                + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
                + w[i - 7]
                + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
              ) | 0);
          const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
            + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

          hash = [(temp1 + temp2) | 0].concat(hash);
          hash[4] = (hash[4] + temp1) | 0;
        }

        for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
      }

      for (let i = 0; i < 8; i++) {
        for (let j = 3; j + 1; j--) {
          const b = (hash[i] >> (j * 8)) & 255;
          result += ((b < 16) ? 0 : '') + b.toString(16);
        }
      }
      return result;
    }

    return sha256;
  })();

  function toBinaryString(str) {
    try {
      const bytes = new TextEncoder().encode(str);
      let out = '';
      for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
      return out;
    } catch (_) {
      return unescape(encodeURIComponent(str));
    }
  }

  X.hash = function (text, salt) {
    return sha256(toBinaryString(String(salt || '') + String(text)));
  };

  /* ------------------------------------------------------------
     X.cred – password credential helpers.
     Passwords are never stored plaintext. Records keep a random
     per-user `salt` and a `passwordHash = SHA-256(salt + password)`.
     Legacy plaintext `password` fields are migrated on first boot.
     @API_HOOK – replace with server-side scrypt/bcrypt on backend.
     ------------------------------------------------------------ */
  X.cred = {
    salt(byteLength) { return X.token('', byteLength || 8); },
    hash(password, salt) { return X.hash(password, salt); },

    /** Constant-ish compare; returns true if the plaintext matches the record. */
    verify(record, password) {
      if (!record || typeof password !== 'string' || !password) return false;
      if (record.passwordHash && record.salt) {
        return X.hash(password, record.salt) === record.passwordHash;
      }
      // Legacy plaintext record (pre-migration) – allow one-time match.
      return typeof record.password === 'string' && record.password === password;
    },

    /** Migrate a plaintext-password record to salt + passwordHash. Mutates and returns it. */
    migrate(record) {
      if (!record || typeof record.password !== 'string' || !record.password) return record;
      if (record.passwordHash && record.salt) {
        delete record.password;
        return record;
      }
      record.salt = X.token('', 8);
      record.passwordHash = X.hash(record.password, record.salt);
      delete record.password;
      return record;
    },
  };

  /* ------------------------------------------------------------
     X.token – cryptographically random hex token (demo-safe fallback).
     ------------------------------------------------------------ */
  X.token = function (prefix, byteLength) {
    const len = byteLength || 16;
    const bytes = new Uint8Array(len);
    try {
      if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
        global.crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
    } catch (_) {
      for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    let hex = '';
    for (let i = 0; i < len; i++) hex += bytes[i].toString(16).padStart(2, '0');
    return (prefix || '') + hex;
  };

  /* ------------------------------------------------------------
     X.val – validators (Egyptian context).
     ------------------------------------------------------------ */
  X.val = {
    email(value) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());
    },
    phone(value) {
      const digits = String(value || '').replace(/\D/g, '');
      return /^(01[0125][0-9]{8})$/.test(digits); // Egyptian mobile, 11 digits
    },
    luhn(value) {
      const digits = String(value || '').replace(/\D/g, '');
      if (digits.length < 13 || digits.length > 19) return false;
      let sum = 0;
      let alternate = false;
      for (let i = digits.length - 1; i >= 0; i--) {
        let n = +digits[i];
        if (alternate) { n *= 2; if (n > 9) n -= 9; }
        sum += n;
        alternate = !alternate;
      }
      return sum % 10 === 0;
    },
    expiry(value) { // MM/YY, valid through end of stated month
      const m = /^(0[1-9]|1[0-2])\s*[/\-.]\s*(\d{2})$/.exec(String(value || '').trim());
      if (!m) return false;
      const endOfMonth = new Date(2000 + +m[2], +m[1], 0, 23, 59, 59);
      return endOfMonth.getTime() >= Date.now();
    },
    cvv(value) {
      return /^\d{3,4}$/.test(String(value || '').trim());
    },
    egyptTaxId(value) {
      return /^[0-9]{9}$/.test(String(value || '').trim()); // commercial/tax registration
    },
  };

  global.X = X;
})(typeof window !== 'undefined' ? window : globalThis);
