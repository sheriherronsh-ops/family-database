// Joins src/ and fonts/ into one file that opens with a double-click: dist/Family Database.html
import { readFileSync as read, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
const at = p => new URL(p, import.meta.url);
const css = read(at('src/styles.css'), 'utf8').replace(/\/\*FONT (\S+)\*\//g, (_, f) => `data:font/woff2;base64,${read(at(`fonts/${f}.woff2`)).toString('base64')}`);
const js = readdirSync(at('src/')).filter(f => f.endsWith('.js')).sort().map(f => read(at(`src/${f}`), 'utf8')).join('\n');
if (/<\/script/i.test(js)) throw new Error('A script contains a closing script tag');
const page = read(at('src/page.html'), 'utf8').replace('/*STYLES*/', () => css).replace('/*SCRIPT*/', () => `(() => {\n'use strict';\n${js}\n})();`);
mkdirSync(at('dist/'), { recursive: true });
writeFileSync(at('dist/Family Database.html'), page);
console.log(`Built dist/Family Database.html (${Math.round(page.length / 1024)} KB)`);
