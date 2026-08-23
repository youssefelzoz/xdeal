const fs = require('fs');
const files = fs.readdirSync('.').filter(f => f.endsWith('.html'));
function scan(file) {
  let h = fs.readFileSync(file, 'utf8');
  h = h.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
  const out = [];
  // match a tag open and its following text up to next '<'
  const re = /<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>([^<]*)/g;
  let m;
  while ((m = re.exec(h))) {
    const attrs = m[2] || '';
    const text = (m[3] || '').trim();
    if (attrs.includes('data-i18n')) continue;
    if (!text) continue;
    if (!/[A-Za-z]{3}/.test(text)) continue;            // need real words
    if (/^(X Deal|XDEAL|EGP|QR|WhatsApp|ID:|http|www\.)/i.test(text)) continue; // brand/urls
    out.push(text.slice(0, 70));
  }
  return out;
}
for (const f of files) {
  const c = scan(f);
  if (c.length) {
    console.log('\n=== ' + f + ' (' + c.length + ' candidate strings) ===');
    c.slice(0, 25).forEach(s => console.log('  - ' + s));
  }
}
