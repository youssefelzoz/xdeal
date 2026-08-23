const fs = require('fs');
const dir = 'assets/images/categories';
const cats = [
  ['supermarkets', '#e6f4ea', '#2e7d52',
    '<rect x="118" y="150" width="164" height="92" rx="10" fill="none" stroke="#2e7d52" stroke-width="10"/>' +
    '<path d="M118 150 L150 108 L250 108 L282 150 Z" fill="none" stroke="#2e7d52" stroke-width="10" stroke-linejoin="round"/>' +
    '<line x1="150" y1="108" x2="150" y2="88" stroke="#2e7d52" stroke-width="10" stroke-linecap="round"/>' +
    '<circle cx="162" cy="258" r="14" fill="#2e7d52"/><circle cx="258" cy="258" r="14" fill="#2e7d52"/>'],
  ['cafes', '#f3e8e0', '#8d5a3c',
    '<path d="M150 135 H250 V198 Q250 238 212 238 H188 Q150 238 150 198 Z" fill="none" stroke="#8d5a3c" stroke-width="10"/>' +
    '<path d="M250 152 H282 Q302 152 302 176 Q302 200 272 200 H250" fill="none" stroke="#8d5a3c" stroke-width="10"/>' +
    '<line x1="178" y1="100" x2="178" y2="125" stroke="#8d5a3c" stroke-width="6" stroke-linecap="round"/>' +
    '<line x1="208" y1="100" x2="208" y2="125" stroke="#8d5a3c" stroke-width="6" stroke-linecap="round"/>' +
    '<line x1="238" y1="100" x2="238" y2="125" stroke="#8d5a3c" stroke-width="6" stroke-linecap="round"/>' +
    '<line x1="165" y1="262" x2="262" y2="262" stroke="#8d5a3c" stroke-width="10" stroke-linecap="round"/>'],
  ['restaurants', '#fdeaea', '#c0392b',
    '<circle cx="200" cy="168" r="72" fill="none" stroke="#c0392b" stroke-width="10"/>' +
    '<circle cx="200" cy="168" r="46" fill="none" stroke="#c0392b" stroke-width="6"/>' +
    '<line x1="118" y1="120" x2="118" y2="216" stroke="#c0392b" stroke-width="8" stroke-linecap="round"/>' +
    '<path d="M110 118 Q118 132 126 118" fill="none" stroke="#c0392b" stroke-width="8"/>' +
    '<line x1="282" y1="120" x2="282" y2="216" stroke="#c0392b" stroke-width="8" stroke-linecap="round"/>' +
    '<path d="M274 118 Q282 132 290 118" fill="none" stroke="#c0392b" stroke-width="8"/>'],
  ['services', '#eaf0fb', '#2f6fb0',
    '<circle cx="162" cy="218" r="22" fill="none" stroke="#2f6fb0" stroke-width="9"/>' +
    '<circle cx="238" cy="218" r="22" fill="none" stroke="#2f6fb0" stroke-width="9"/>' +
    '<line x1="172" y1="208" x2="282" y2="120" stroke="#2f6fb0" stroke-width="9" stroke-linecap="round"/>' +
    '<line x1="228" y1="208" x2="118" y2="120" stroke="#2f6fb0" stroke-width="9" stroke-linecap="round"/>'],
  ['fashion', '#f6e9f3', '#b5418f',
    '<path d="M152 122 L122 110 L102 140 L122 166 L136 156 V240 H264 V156 L278 166 L298 140 L278 110 L248 122 Q200 152 152 122 Z" fill="none" stroke="#b5418f" stroke-width="9" stroke-linejoin="round"/>'],
  ['electronics', '#e7eefb', '#3a55c4',
    '<rect x="118" y="120" width="164" height="104" rx="10" fill="none" stroke="#3a55c4" stroke-width="9"/>' +
    '<line x1="108" y1="234" x2="292" y2="234" stroke="#3a55c4" stroke-width="13" stroke-linecap="round"/>'],
  ['health', '#eafaf3', '#1c9c7a',
    '<path d="M200 232 C150 192 140 152 176 142 C196 136 200 156 200 162 C200 156 204 136 224 142 C260 152 250 192 200 232 Z" fill="none" stroke="#1c9c7a" stroke-width="9" stroke-linejoin="round"/>' +
    '<path d="M150 184 H182 L198 162 L214 202 L230 184 H268" fill="none" stroke="#1c9c7a" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>'],
  ['sports', '#eaf3e6', '#4a8c2a',
    '<rect x="118" y="158" width="22" height="44" rx="5" fill="#4a8c2a"/>' +
    '<rect x="260" y="158" width="22" height="44" rx="5" fill="#4a8c2a"/>' +
    '<rect x="140" y="166" width="18" height="28" rx="4" fill="#4a8c2a"/>' +
    '<rect x="242" y="166" width="18" height="28" rx="4" fill="#4a8c2a"/>' +
    '<rect x="158" y="172" width="84" height="16" rx="8" fill="#4a8c2a"/>'],
  ['travel', '#e9f1fb', '#2f7fd0',
    '<path d="M118 198 L250 150 L286 150 L274 176 L208 204 L274 232 L286 258 L250 258 L118 210 Z" fill="none" stroke="#2f7fd0" stroke-width="8" stroke-linejoin="round"/>'],
  ['education', '#fbf3e6', '#b8860b',
    '<path d="M200 128 C172 114 142 114 112 128 V228 C142 214 172 214 200 228 C228 214 258 214 288 228 V128 C258 114 228 114 200 128 Z" fill="none" stroke="#b8860b" stroke-width="9" stroke-linejoin="round"/>' +
    '<line x1="200" y1="128" x2="200" y2="228" stroke="#b8860b" stroke-width="6"/>']
];
for (const [slug, bg, color, inner] of cats) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300" role="img">\n` +
    `  <rect width="400" height="300" rx="18" fill="${bg}"/>\n` +
    `  <g>${inner}</g>\n` +
    `</svg>\n`;
  fs.writeFileSync(dir + '/' + slug + '.svg', svg, 'utf8');
}
console.log('regenerated', cats.length, 'category illustrations');
