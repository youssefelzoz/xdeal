const fs = require('fs');
const vm = require('vm');
const ctx = { module: { exports: {} }, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('js/locales.js', 'utf8') + '\n;globalThis.__L = LOCALES;', ctx);
const LOCALES = ctx.__L;
const files = fs.readdirSync('.').filter(f => f.endsWith('.html'));
const re = /data-i18n="([^"]+)"/g;
let total = 0, missing = 0; const seen = new Set(); const ex = [];
for (const f of files) {
  const html = fs.readFileSync(f, 'utf8');
  let m;
  while ((m = re.exec(html))) {
    const k = m[1]; total++;
    if (seen.has(k)) continue;
    seen.add(k);
    if (!(LOCALES.en && LOCALES.en[k] != null) && !(LOCALES.ar && LOCALES.ar[k] != null)) {
      missing++; if (ex.length < 30) ex.push(f + ' :: ' + k);
    }
  }
}
console.log('unique data-i18n keys:', seen.size, '| occurrences:', total, '| missing (en&ar):', missing);
ex.forEach(e => console.log('  MISSING:', e));
console.log(missing === 0 ? 'AUDIT PASS' : 'AUDIT FAIL');
