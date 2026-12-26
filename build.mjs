// Joins src/ and fonts/ into the one page in public/, which server/worker.js serves.
import { readFileSync as read, readdirSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
const at = p => new URL(p, import.meta.url);
const css = read(at('src/styles.css'), 'utf8').replace(/\/\*FONT (\S+)\*\//g, (_, f) => `data:font/woff2;base64,${read(at(`fonts/${f}.woff2`)).toString('base64')}`);
const js = readdirSync(at('src/')).filter(f => f.endsWith('.js')).sort().map(f => read(at(`src/${f}`), 'utf8')).join('\n');
if (/<\/script/i.test(js)) throw new Error('A script contains a closing script tag');
const page = read(at('src/page.html'), 'utf8').replace('/*STYLES*/', () => css).replace('/*SCRIPT*/', () => `(() => {\n'use strict';\nconst TREE_STYLES = ${JSON.stringify(read(at('src/tree/tree.css'), 'utf8'))}, TREE_PAGE = ${JSON.stringify(read(at('src/tree/tree.html'), 'utf8'))};\n${js}\n})();`);
const HEADERS = "/*\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Robots-Tag: noindex\n";
mkdirSync(at('public/'), { recursive: true });
writeFileSync(at('public/index.html'), page.replace('<!--HOSTED-->', '<link rel="icon" href="icon.png">\n<link rel="apple-touch-icon" href="icon.png">\n<link rel="manifest" href="app.webmanifest">'));
copyFileSync(at('src/icon.png'), at('public/icon.png'));
writeFileSync(at('public/_headers'), HEADERS);
writeFileSync(at('public/app.webmanifest'), JSON.stringify({ name: 'Family Database', short_name: 'Family', start_url: './', scope: './', display: 'standalone', background_color: '#edf1ea', theme_color: '#1f4a2c', icons: [{ src: 'icon.png', sizes: '512x512', type: 'image/png' }] }, null, 2));
console.log(`Built public/ (${Math.round(page.length / 1024)} KB)`);
