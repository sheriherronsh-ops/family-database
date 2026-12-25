// Joins src/ and fonts/ into one file that opens with a double-click: dist/Family Database.html
// It also writes docs/, the same app for a web address, with an icon for a phone's home screen.
import { readFileSync as read, readdirSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
const at = p => new URL(p, import.meta.url);
const css = read(at('src/styles.css'), 'utf8').replace(/\/\*FONT (\S+)\*\//g, (_, f) => `data:font/woff2;base64,${read(at(`fonts/${f}.woff2`)).toString('base64')}`);
const js = readdirSync(at('src/')).filter(f => f.endsWith('.js')).sort().map(f => read(at(`src/${f}`), 'utf8')).join('\n');
if (/<\/script/i.test(js)) throw new Error('A script contains a closing script tag');
const page = read(at('src/page.html'), 'utf8').replace('/*STYLES*/', () => css).replace('/*SCRIPT*/', () => `(() => {\n'use strict';\nconst TREE_STYLES = ${JSON.stringify(read(at('src/tree/tree.css'), 'utf8'))}, TREE_PAGE = ${JSON.stringify(read(at('src/tree/tree.html'), 'utf8'))};\n${js}\n})();`);
mkdirSync(at('dist/'), { recursive: true });
writeFileSync(at('dist/Family Database.html'), page.replace('<!--HOSTED-->\n', ''));
mkdirSync(at('docs/'), { recursive: true });
writeFileSync(at('docs/index.html'), page.replace('<!--HOSTED-->', '<link rel="icon" href="icon.png">\n<link rel="apple-touch-icon" href="icon.png">\n<link rel="manifest" href="app.webmanifest">'));
copyFileSync(at('src/icon.png'), at('docs/icon.png'));
writeFileSync(at('docs/app.webmanifest'), JSON.stringify({ name: 'Family Database', short_name: 'Family', start_url: './', scope: './', display: 'standalone', background_color: '#edf1ea', theme_color: '#1f4a2c', icons: [{ src: 'icon.png', sizes: '512x512', type: 'image/png' }] }, null, 2));
console.log(`Built dist/Family Database.html (${Math.round(page.length / 1024)} KB)`);
