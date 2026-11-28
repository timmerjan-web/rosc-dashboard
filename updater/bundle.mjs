// Voegt dashboard/index.html, data.js en logo.png samen tot één bestand (voor versleuteling met staticrypt).
// Gebruik:  node updater/bundle.mjs [dashboardmap] [uitvoerbestand]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const dir = process.argv[2] || 'dashboard';
const out = process.argv[3] || 'site/index.html';

let html = await readFile(join(dir, 'index.html'), 'utf8');
const data = await readFile(join(dir, 'data.js'), 'utf8');
const logo = (await readFile(join(dir, 'logo.png'))).toString('base64');

const before = html;
html = html.replace('<script src="data.js"></script>', () => '<script>\n' + data.replace(/<\/script/gi, '<\\/script') + '\n</script>');
if (html === before) throw new Error('<script src="data.js"> niet gevonden in index.html');
const n = html.split('src="logo.png"').length - 1;
if (!n) throw new Error('logo.png niet gevonden in index.html');
html = html.split('src="logo.png"').join(`src="data:image/png;base64,${logo}"`);

await mkdir(dirname(out), { recursive: true });
await writeFile(out, html, 'utf8');
console.log(`Bundel geschreven: ${out} (${(html.length / 1024).toFixed(1)} kB, logo ${n}x)`);
