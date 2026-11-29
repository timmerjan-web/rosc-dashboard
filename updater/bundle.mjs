// Voegt dashboard/index.html, data.js, history.js en logo.png samen tot één bestand (voor versleuteling met staticrypt).
// Gebruik:  node updater/bundle.mjs [dashboardmap] [uitvoerbestand]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const dir = process.argv[2] || 'dashboard';
const out = process.argv[3] || 'site/index.html';

let html = await readFile(join(dir, 'index.html'), 'utf8');
const logo = (await readFile(join(dir, 'logo.png'))).toString('base64');

// data.js is verplicht; history.js (archief vorige seizoenen) is optioneel.
const inline = async (file, required) => {
  const tag = `<script src="${file}"></script>`;
  if (!html.includes(tag)) { if (required) throw new Error(`${tag} niet gevonden in index.html`); return; }
  let js;
  try { js = await readFile(join(dir, file), 'utf8'); }
  catch (e) { if (required) throw e; console.log(`Let op: ${file} ontbreekt, dashboard werkt zonder.`); js = ''; }
  html = html.replace(tag, () => '<script>\n' + js.replace(/<\/script/gi, '<\\/script') + '\n</script>');
};
await inline('data.js', true);
await inline('history.js', false);

const n = html.split('src="logo.png"').length - 1;
if (!n) throw new Error('logo.png niet gevonden in index.html');
html = html.split('src="logo.png"').join(`src="data:image/png;base64,${logo}"`);

await mkdir(dirname(out), { recursive: true });
await writeFile(out, html, 'utf8');
console.log(`Bundel geschreven: ${out} (${(html.length / 1024).toFixed(1)} kB, logo ${n}x)`);
