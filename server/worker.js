// The small server behind the app: it signs people in and passes their requests on to Baserow.
// The Baserow key stays here. It is never sent to a browser.
const DAY = 86400e3, SESSION = 30 * DAY, INVITE = 7 * DAY, WINDOW = 15 * 60e3;
const COOKIE = '__Host-family';
const ROLES = ['editor', 'viewer'];

class Refused extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const hash = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1)); return d === 0; };

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, role TEXT NOT NULL, salt TEXT, proof TEXT, invite TEXT, invite_until INTEGER)',
  'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user TEXT NOT NULL, until INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS tries (who TEXT NOT NULL, at INTEGER NOT NULL)',
];
const ready = new WeakSet();
const run = (env, sql, ...v) => env.DB.prepare(sql).bind(...v).run();
const one = (env, sql, ...v) => env.DB.prepare(sql).bind(...v).first();

const cleanName = s => {
  const name = String(s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!name || name.length > 60) throw new Refused(400, 'NAME', 'Enter a name.');
  return name;
};
// The browser stretches the password (PBKDF2) and sends the result, so the password itself never arrives here.
const cleanProof = s => { if (!/^[0-9a-f]{64}$/.test(s || '')) throw new Refused(400, 'PROOF', 'Enter a password.'); return s; };
const cleanKey = s => { if (typeof s !== 'string' || !/^[\x21-\x7e]{8,200}$/.test(s)) throw new Refused(400, 'KEY', 'That does not look like a Baserow key. It is one long word of letters and numbers.'); return s; };

// Slows down guessing, both from one place and against one name.
async function limit(env, ...whos) {
  const now = Date.now();
  await run(env, 'DELETE FROM tries WHERE at < ?', now - WINDOW);
  for (const [who, max] of whos) {
    const { n } = await one(env, 'SELECT COUNT(*) AS n FROM tries WHERE who = ?', who);
    if (n >= max) throw new Refused(429, 'TOO_MANY', 'Too many tries. Wait 15 minutes, then try again.');
  }
  await env.DB.batch(whos.map(([who]) => env.DB.prepare('INSERT INTO tries (who, at) VALUES (?, ?)').bind(who, now)));
}
const forgetTries = (env, who) => run(env, 'DELETE FROM tries WHERE who = ?', who);

async function setPassword(env, id, proof) {
  const salt = random(16);
  await run(env, 'UPDATE users SET salt = ?, proof = ?, invite = NULL, invite_until = NULL WHERE id = ?', salt, await hash(salt + proof), id);
}
async function startSession(env, user) {
  const token = random(32), now = Date.now();
  await run(env, 'DELETE FROM sessions WHERE until < ?', now);
  await run(env, 'INSERT INTO sessions (id, user, until) VALUES (?, ?, ?)', await hash(token), user.id, now + SESSION);
  return json({ user: { name: user.name, role: user.role } }, 200, { 'Set-Cookie': `${COOKIE}=${token}; Path=/; Max-Age=${SESSION / 1000}; HttpOnly; Secure; SameSite=Strict` });
}
const tokenOf = req => new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})(?:;|$)`).exec(req.headers.get('Cookie') || '')?.[1];
async function whoIs(req, env) {
  const token = tokenOf(req);
  return token ? one(env, 'SELECT users.id, users.name, users.role, users.salt, users.proof, sessions.id AS session FROM sessions JOIN users ON users.id = sessions.user WHERE sessions.id = ? AND sessions.until > ?', await hash(token), Date.now()) : null;
}

const baserow = (env, path, key, init = {}) => fetch(env.BASEROW + path, { ...init, headers: { ...init.headers, Authorization: `Token ${key}` } });
// Finds the two tables, and refuses a key that cannot see this family's own database. That also proves who the owner is.
async function tablesFor(env, key) {
  const res = await baserow(env, '/database/tables/all-tables/', key).catch(() => ({ ok: false, status: 0 }));
  if (res.status === 401 || res.status === 403) throw new Refused(400, 'KEY', 'Baserow did not accept that key. Check that all of it was copied.');
  if (!res.ok) throw new Refused(502, 'BASEROW', 'Baserow is having trouble right now. Try again in a minute.');
  const all = await res.json(), people = all.find(t => t.id === +env.PEOPLE_TABLE);
  const census = people && all.find(t => t.name === 'Census Records' && t.database_id === people.database_id);
  if (!census) throw new Refused(400, 'KEY', 'That key works, but it cannot see this family’s "People" and "Census Records" tables. Check that it belongs to the right workspace.');
  return { people: people.id, census: census.id, database: people.database_id };
}
const saveKey = async (env, key, tables) => env.DB.batch([['key', key], ['tables', JSON.stringify(tables)]].map(([n, v]) => env.DB.prepare('INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value').bind(n, v)));
const setting = async (env, name) => (await one(env, 'SELECT value FROM settings WHERE name = ?', name))?.value;

async function invite(env, id) {
  const code = random(16);
  await run(env, 'UPDATE users SET invite = ?, invite_until = ? WHERE id = ?', await hash(code), Date.now() + INVITE, id);
  return code;
}

// Only these Baserow requests are passed on, and only for the family's own two tables.
function allowed(method, path, tables) {
  if (method === 'POST' && path === '/user-files/upload-file/') return true;
  const m = /^\/database\/rows\/table\/(\d+)\/(?:(\d+)\/|(batch\/))?$/.exec(path);
  if (!m || ![tables.people, tables.census].includes(+m[1])) return false;
  const [, , row, batch] = m;
  return batch ? method === 'PATCH' : row ? method === 'GET' || method === 'DELETE' : method === 'GET' || method === 'POST';
}
async function passOn(req, env, user, url) {
  const path = url.pathname.slice('/api/baserow'.length);
  if (req.method !== 'GET' && user.role === 'viewer') throw new Refused(403, 'VIEWER', 'You can look at the records but not change them.');
  const key = await setting(env, 'key'), tables = JSON.parse(await setting(env, 'tables') || 'null');
  if (!key || !tables) throw new Refused(409, 'NO_KEY', 'The Baserow key has not been added yet.');
  if (!allowed(req.method, path, tables)) throw new Refused(404, 'PATH', 'Not found.');
  const type = req.headers.get('Content-Type');
  const res = await baserow(env, path + url.search, key, { method: req.method, headers: type ? { 'Content-Type': type } : {}, body: req.method === 'GET' ? undefined : await req.arrayBuffer() }).catch(() => {
    // A write may have arrived before the connection dropped, so it is never repeated here.
    throw new Refused(502, 'DROPPED', req.method === 'GET' ? 'Baserow could not be reached. Try again in a minute.' : 'The connection dropped while saving. Press Refresh in Settings to see whether the change went through before trying again.');
  });
  const headers = { 'Cache-Control': 'no-store' };
  for (const h of ['Content-Type', 'Retry-After']) if (res.headers.get(h)) headers[h] = res.headers.get(h);
  return new Response(res.status === 204 ? null : res.body, { status: res.status, headers });
}

async function answer(req, env) {
  const url = new URL(req.url), route = `${req.method} ${url.pathname}`;
  // Another website cannot use a signed-in person's browser to make changes.
  if (req.method !== 'GET' && req.headers.get('Origin') !== url.origin) throw new Refused(403, 'ORIGIN', 'Not allowed.');
  if (!ready.has(env.DB)) { await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s))); ready.add(env.DB); }
  const user = await whoIs(req, env), place = `ip:${req.headers.get('CF-Connecting-IP') || 'local'}`;
  if (url.pathname.startsWith('/api/baserow/')) {
    if (!user) throw new Refused(401, 'SIGNED_OUT', 'You have been signed out. Sign in again.');
    return passOn(req, env, user, url);
  }
  const body = req.method === 'GET' ? {} : await req.json().catch(() => ({})) || {};

  if (route === 'GET /api/me') {
    const owner = await one(env, "SELECT id FROM users WHERE role = 'owner' AND proof IS NOT NULL");
    if (!user) return json({ setUp: !!owner });
    return json({ setUp: true, user: { name: user.name, role: user.role }, tables: JSON.parse(await setting(env, 'tables') || 'null') });
  }
  if (route === 'POST /api/sign-in') {
    const name = cleanName(body.name), proof = cleanProof(body.proof);
    await limit(env, [place, 20], [`name:${name}`, 40]);
    const u = await one(env, 'SELECT * FROM users WHERE name = ?', name);
    if (!u?.proof || !same(u.proof, await hash(u.salt + proof))) throw new Refused(400, 'WRONG', 'That name or password is not right.');
    await forgetTries(env, `name:${name}`);
    return startSession(env, u);
  }
  if (route === 'POST /api/owner') { // first set-up, and the way back in after a forgotten password
    const name = cleanName(body.name), proof = cleanProof(body.proof), key = cleanKey(body.key);
    await limit(env, [place, 20]);
    const tables = await tablesFor(env, key);
    const old = await one(env, "SELECT id FROM users WHERE role = 'owner'"), taken = await one(env, 'SELECT id FROM users WHERE name = ?', name);
    if (taken && taken.id !== old?.id) throw new Refused(400, 'TAKEN', 'Someone else already uses that name.');
    const id = old?.id || random(8);
    if (old) await env.DB.batch([env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, id), env.DB.prepare('DELETE FROM sessions WHERE user = ?').bind(id)]);
    else await run(env, "INSERT INTO users (id, name, role) VALUES (?, ?, 'owner')", id, name);
    await setPassword(env, id, proof); await saveKey(env, key, tables);
    return startSession(env, { id, name, role: 'owner' });
  }
  if (route === 'POST /api/invited' || route === 'POST /api/join') {
    await limit(env, [place, 40]);
    const u = await one(env, 'SELECT * FROM users WHERE invite = ? AND invite_until > ?', await hash(String(body.code)), Date.now());
    if (!u) throw new Refused(400, 'INVITE', 'This invitation has been used or has run out. Ask for a new link.');
    if (route === 'POST /api/invited') return json({ name: u.name });
    await setPassword(env, u.id, cleanProof(body.proof));
    return startSession(env, u);
  }

  if (!user) throw new Refused(401, 'SIGNED_OUT', 'You have been signed out. Sign in again.');
  if (route === 'POST /api/sign-out') {
    await run(env, 'DELETE FROM sessions WHERE id = ?', user.session);
    return json({}, 200, { 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` });
  }
  if (route === 'POST /api/password') {
    await limit(env, [`change:${user.id}`, 10]);
    if (!same(user.proof, await hash(user.salt + cleanProof(body.old)))) throw new Refused(400, 'WRONG', 'The current password is not right.');
    await setPassword(env, user.id, cleanProof(body.proof));
    await run(env, 'DELETE FROM sessions WHERE user = ? AND id <> ?', user.id, user.session);
    return json({});
  }

  if (user.role !== 'owner') throw new Refused(403, 'OWNER', 'Only the owner can do that.');
  if (route === 'POST /api/key') {
    const key = cleanKey(body.key), tables = await tablesFor(env, key);
    await saveKey(env, key, tables);
    return json({ tables });
  }
  if (route === 'GET /api/people') {
    const { results } = await env.DB.prepare('SELECT id, name, role, proof IS NOT NULL AS joined, invite_until AS until FROM users ORDER BY role = \'owner\' DESC, name').all();
    return json({ people: results.map(u => ({ ...u, joined: !!u.joined })), key: (await setting(env, 'key') || '').slice(-4) });
  }
  if (route === 'POST /api/people') {
    const name = cleanName(body.name);
    if (!ROLES.includes(body.role)) throw new Refused(400, 'ROLE', 'Choose what they can do.');
    if (await one(env, 'SELECT id FROM users WHERE name = ?', name)) throw new Refused(400, 'TAKEN', 'Someone already uses that name.');
    const id = random(8);
    await run(env, 'INSERT INTO users (id, name, role) VALUES (?, ?, ?)', id, name, body.role);
    return json({ name, code: await invite(env, id) });
  }
  const [, id, act] = /^\/api\/people\/([0-9a-f]{16})\/(role|invite|remove)$/.exec(url.pathname) || [];
  const them = id && req.method === 'POST' && await one(env, 'SELECT * FROM users WHERE id = ?', id);
  if (!them || them.role === 'owner') throw new Refused(404, 'PATH', 'Not found.');
  if (act === 'role') {
    if (!ROLES.includes(body.role)) throw new Refused(400, 'ROLE', 'Choose what they can do.');
    await run(env, 'UPDATE users SET role = ? WHERE id = ?', body.role, id);
    return json({});
  }
  if (act === 'invite') return json({ name: them.name, code: await invite(env, id) }); // the old password works until the link is used
  await env.DB.batch([env.DB.prepare('DELETE FROM sessions WHERE user = ?').bind(id), env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id)]);
  return json({});
}

export default {
  async fetch(req, env) {
    if (!new URL(req.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try { return await answer(req, env); }
    catch (e) {
      if (e instanceof Refused) return json({ error: e.code, message: e.message }, e.status);
      console.error(e);
      return json({ error: 'SERVER', message: 'Something went wrong. Try again in a minute.' }, 500);
    }
  },
};
