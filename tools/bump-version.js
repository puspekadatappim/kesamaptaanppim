// Tandai versi baru sebelum commit: memperbarui ?v= pada aset di index.html dan version.json.
// Layar TV dan HP testor membaca version.json tiap menit lalu memuat ulang bila versinya berubah.
// Jalankan: npm run bump
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const version = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const indexPath = path.join(root, 'index.html');
const html = fs.readFileSync(indexPath, 'utf8')
  .replace(/(<meta name="app-version" content=")[^"]*(")/, `$1${version}$2`)
  .replace(/((?:src|href)="(?:styles\.css|config\.js|api\.js|scoring\.js|app\.js))(?:\?v=[^"]*)?"/g, `$1?v=${version}"`);
fs.writeFileSync(indexPath, html);
fs.writeFileSync(path.join(root, 'version.json'), JSON.stringify({ version }) + '\n');
console.log('versi', version);
