// Runs the real server code on this computer, with a database in memory and the invented family behind it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker from '../server/worker.js';
import { fakeBaserow, P } from './fake-baserow.mjs';

const families = new Map();
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const db = families.get(/^https:\/\/(\d+)\.baserow\.test/.exec(String(url))?.[1]);
  if (!db) return realFetch(url, init);
  const headers = Object.fromEntries(new Headers(init.headers)), body = init.body && Buffer.from(init.body).toString();
  return new Promise((yes, no) => db.handle({
    request: () => ({ url: () => String(url), method: () => init.method || 'GET', headers: () => headers, postDataJSON: () => JSON.parse(body) }),
    fulfill: r => yes(new Response(r.status === 204 ? null : r.body, { status: r.status, headers: { 'Content-Type': 'application/json' } })), abort: () => no(new Error('dropped')),
  }));
};
function d1(sql) {
  const prepare = (q, v = []) => ({ q, v, bind: (...x) => prepare(q, x), run: async () => sql.prepare(q).run(...v), first: async () => sql.prepare(q).get(...v) ?? null, all: async () => ({ results: sql.prepare(q).all(...v) }) });
  return { prepare, batch: async l => { for (const s of l) await s.run(); } };
}
export async function serve() {
  const db = fakeBaserow(), sql = new DatabaseSync(':memory:'), sent = [];
  const env = { DB: d1(sql), PEOPLE_TABLE: String(P), ASSETS: { fetch: async r => { const p = new URL(r.url).pathname; try { return new Response(await readFile(new URL(`../public${p === '/' ? '/index.html' : p}`, import.meta.url)), { headers: { 'Content-Type': p === '/' ? 'text/html' : 'application/octet-stream' } }); } catch { return new Response('', { status: 404 }); } } } };
  const server = createServer(async (q, s) => {
    const chunks = []; for await (const c of q) chunks.push(c);
    const r = await worker.fetch(new Request(`http://${q.headers.host}${q.url}`, { method: q.method, headers: q.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), env);
    const out = Buffer.from(await r.arrayBuffer()); if (q.url.startsWith('/api')) sent.push(out.toString() + JSON.stringify([...r.headers]));
    s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(out);
  });
  await new Promise(r => server.listen(0, r)); server.unref();
  const { port } = server.address();
  env.BASEROW = `https://${port}.baserow.test/api`; families.set(String(port), db);
  return { url: `http://localhost:${port}`, db, sent, all: q => sql.prepare(q).all() };
}
