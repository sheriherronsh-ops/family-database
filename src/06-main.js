// Start-up, settings and moving between pages.
let lastRoute = null;
function render() {
  if (!db.loadedAt) return;
  const [path, q] = location.hash.replace(/^#\/?/, '').split('?'), [name, id] = path.split('/');
  const page = Object.hasOwn(pages, name) ? name : '';
  watcher?.disconnect();
  const y = scrollY;
  if (page !== 'tree') familyTree.hide();
  document.body.classList.toggle('on-tree', page === 'tree');
  document.body.classList.toggle('on-table', page === 'table');
  pages[page](id, new URLSearchParams(q));
  document.querySelectorAll('[data-nav]').forEach(a => {
    const on = a.dataset.nav === page || (page === 'person' && a.dataset.nav === 'people') || (page === 'record' && a.dataset.nav === 'census');
    on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  });
  const h = view.querySelector('h1');
  document.title = page && h ? `${h.textContent} - Family Database` : 'Family Database';
  // A new page starts at the top; saving on the same page stays put.
  if (lastRoute !== location.hash) { scrollTo(0, 0); if (lastRoute !== null) view.focus({ preventScroll: true }); } else scrollTo(0, y);
  lastRoute = location.hash;
}
addEventListener('hashchange', () => { if (dlg.open) dlg.close(); render(); });

let me = null; // { name, role }: owner, editor or viewer
const titled = n => n.replace(/(^|[\s'-])(\p{L})/gu, (_, a, c) => a + c.toUpperCase());

async function ask(path, body) {
  let res;
  try { res = await fetch(`/api/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); }
  catch { throw new Notice('The app could not be reached. Check your internet connection and try again.'); }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Notice(data?.message || 'Something went wrong. Try again in a minute.');
  return data;
}
// Stretches the password so that the server only ever sees a value that is very slow to guess from.
async function proofOf(name, password) {
  const text = s => new TextEncoder().encode(s.normalize('NFC')), who = name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  const base = await crypto.subtle.importKey('raw', text(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text(`family-database:${who}`), iterations: 600000 }, base, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function newPassword(a, b) {
  if (a.length < 10) throw new Notice('Use at least 10 characters for the password. A few unrelated words work well.');
  if (a !== b) throw new Notice('The two passwords are not the same.');
}
const cleanKey = s => s.trim().replace(/^Token\s+/i, '');

const entry = (id, label, { type = 'password', auto = 'off', hint = '', value = '', fixed = false } = {}) => `<div class="field"><label for="${id}">${esc(label)}</label><input id="${id}" name="${id}" type="${type}" autocomplete="${auto}" autocapitalize="none" spellcheck="false" value="${esc(value)}" ${fixed ? 'readonly' : ''}>${hint ? `<small>${esc(hint)}</small>` : ''}</div>`;
const nameEntry = (o = {}) => entry('name', 'Your name', { type: 'text', auto: 'username', ...o });
const twoPasswords = () => entry('new1', 'New password', { auto: 'new-password', hint: 'At least 10 characters' }) + entry('new2', 'Type it again', { auto: 'new-password' });
const PROBLEM = '<p class="problem" role="alert" hidden></p>';
const HOW_TO = `<h2>How to make a key</h2><ol><li>Sign in at <a href="https://baserow.io/login" target="_blank" rel="noopener noreferrer">baserow.io</a> and open My settings, then Database tokens.</li><li>Create a new token named Family app, for the workspace that holds your records.</li><li>Copy it before you close that window. Baserow shows it only once.</li></ol><p class="hint">Leave your older tokens alone. Generating a new one in their place would disconnect whatever uses them.</p>`;

function startForm(html, onSubmit) {
  $('#top').hidden = true;
  view.innerHTML = `<form class="start">${html}</form>`;
  const form = view.querySelector('form'), problem = form.querySelector('.problem'), button = form.querySelector('.btn');
  const say = t => { problem.textContent = t; problem.hidden = !t; };
  form.querySelector('input:not([readonly])').focus();
  form.onsubmit = async e => {
    e.preventDefault();
    if (button.disabled) return;
    button.disabled = true; say('');
    try { await onSubmit(form); } catch (x) { say(x.message); if (!(x instanceof Notice)) console.error(x); }
    button.disabled = false;
  };
}
async function signIn() {
  startForm(`<h1>Family Database</h1><p>Sign in to open the family records.</p>${nameEntry()}${entry('pass', 'Password', { auto: 'current-password' })}${PROBLEM}
    <button class="btn primary">Sign in</button><p class="after"><button type="button" class="link" id="forgot">Forgot your password?</button></p>`,
  async f => { me = (await ask('sign-in', { name: f.elements.name.value, proof: await proofOf(f.elements.name.value, f.pass.value) })).user; await open(); });
  $('#forgot').onclick = () => {
    startForm(`<h1>Forgot your password?</h1><p><b>If you were invited,</b> ask the person who invited you for a new link.</p><p><b>If this is your database,</b> prove it with a Baserow key and choose a new password. If you no longer have the key, make a new one.</p>
      ${nameEntry()}${entry('key', 'Baserow key')}${twoPasswords()}${PROBLEM}<button class="btn primary">Save and sign in</button><p class="after"><button type="button" class="link" id="back">Back to sign in</button></p>${HOW_TO}`, claim);
    $('#back').onclick = signIn;
  };
}
async function claim(f) {
  const name = f.elements.name.value;
  if (!name.trim()) throw new Notice('Enter your name.');
  newPassword(f.new1.value, f.new2.value);
  me = (await ask('owner', { name, proof: await proofOf(name, f.new1.value), key: cleanKey(f.key.value) })).user;
  await open();
}
const setUp = () => startForm(`<h1>Set up your family database</h1><p>You do this once. After that you sign in with your name and password on any device.</p>
  ${nameEntry({ hint: 'You will sign in with this name.' })}${twoPasswords()}${entry('key', 'Baserow key', { hint: 'Kept on the server, and never shown to anyone you invite. You can replace it in Settings.' })}${PROBLEM}<button class="btn primary">Set up and open my records</button>${HOW_TO}`, claim);

async function join(code) {
  let name;
  try { ({ name } = await ask('invited', { code })); }
  catch (e) { view.innerHTML = `<div class="start"><h1>This link does not work</h1><p>${esc(e.message)}</p><p><a href="#/">Sign in</a></p></div>`; return; }
  startForm(`<h1>Welcome, ${esc(titled(name))}</h1><p>You have been invited to the family records. Choose a password to sign in with.</p>${nameEntry({ value: titled(name), fixed: true })}${twoPasswords()}${PROBLEM}<button class="btn primary">Open the records</button>`,
    async f => { newPassword(f.new1.value, f.new2.value); me = (await ask('join', { code, proof: await proofOf(name, f.new1.value) })).user; history.replaceState(null, '', '#/'); await open(); });
}

async function start() {
  const code = /^#\/join\/([0-9a-f]{32})$/.exec(location.hash)?.[1];
  if (code) return join(code);
  let now;
  try { now = await ask('me'); }
  catch (e) { view.innerHTML = `<div class="start"><h1>Family Database</h1><p>${esc(e.message)}</p><p><a href="">Try again</a></p></div>`; return; }
  me = now.user;
  me ? open(now.tables) : now.setUp ? signIn() : setUp();
}

async function open(tables) {
  document.body.classList.toggle('viewer', me.role === 'viewer');
  view.innerHTML = '<div class="start" role="status"><h1>Opening your records</h1><p id="n">Connecting to Baserow…</p></div>';
  try {
    api.tables = tables || (await ask('me')).tables;
    await loadAll(n => { const el = $('#n'); if (el) el.textContent = `${n.toLocaleString()} records read`; });
  } catch (e) {
    if (!(e instanceof ApiError || e instanceof Notice)) console.error(e);
    view.innerHTML = `<div class="start"><h1>The records could not be opened</h1><p>${esc(e.message)}</p><p>${me.role === 'owner' ? '<button class="btn primary" id="newkey">Replace the Baserow key</button> ' : ''}<button class="btn" id="again">Try again</button></p><p><button class="link" id="out">Sign out</button></p></div>`;
    $('#again').onclick = () => location.reload(); $('#out').onclick = signOut;
    if ($('#newkey')) $('#newkey').onclick = replaceKey;
    return;
  }
  const home = +localStorage.getItem(HOME);
  if (!person(home)) return pickHome();
  setHome(home);
}
async function signOut() {
  try { await ask('sign-out', {}); } catch (e) { return toast(e.message); }
  localStorage.removeItem(HOME); location.hash = ''; location.reload();
}
function setHome(id) { db.homeId = id; localStorage.setItem(HOME, id); index(); $('#top').hidden = false; render(); }

function pickHome() {
  $('#top').hidden = true;
  view.innerHTML = `<div class="start"><h1>Who are you?</h1><p>Find your own name. The app starts from you and shows how everyone else is related.</p><div class="field"><label for="me">Your name</label><div class="finder"><input id="me" type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="mehits"><div id="mehits" class="hits" role="listbox" hidden></div></div></div><button class="link" id="later">Skip this</button></div>`;
  finder($('#me'), $('#mehits'), p => setHome(p.id));
  $('#me').focus();
  $('#later').onclick = () => { $('#top').hidden = false; render(); };
}

// Coming back after a while reads Baserow again, so a phone and a computer stay in step.
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !db.loadedAt || dlg.open || Date.now() - db.loadedAt < 5 * 60e3) return;
  try { await loadAll(() => {}); if (!dlg.open && !/^(INPUT|SELECT)$/.test(document.activeElement?.tagName)) render(); } catch { /* Settings, Refresh reports problems */ }
});

function settings() {
  const rows = db.people.size + db.census.size;
  openForm({
    title: 'Settings', save: 'Save', setup: form => {
      wirePeople(form);
      $('#refresh').onclick = async e => { e.target.disabled = true; e.target.textContent = 'Reading…'; try { await loadAll(() => {}); dlg.close(); render(); toast('Up to date with Baserow'); } catch (x) { e.target.disabled = false; e.target.textContent = 'Refresh'; toast(x.message); } };
      $('#out').onclick = signOut; $('#newpass').onclick = changePassword;
      if (me.role === 'owner') { $('#newkey').onclick = replaceKey; $('#who').onclick = people; }
    },
    body: peopleField('Home person', 'home', [person(db.homeId)].filter(Boolean), { single: true, hint: 'Relationships are worked out from this person.' })
      + `<div class="field wide"><b>Signed in as ${esc(titled(me.name))}</b><p><button type="button" class="link" id="newpass">Change password</button> &nbsp; <button type="button" class="link" id="out">Sign out</button></p></div>`
      + (me.role === 'owner' ? `<div class="field wide"><b>People who can sign in</b><p><button type="button" class="link" id="who">Invite or manage people</button></p></div>
      <div class="field wide"><b>Baserow key</b><p>Saved. Only you can replace it. <button type="button" class="link" id="newkey">Replace key</button></p></div>` : '')
      + `<p class="wide">${rows.toLocaleString()} rows in Baserow. The free plan allows 3,000.</p>
      <p class="wide">Records read at ${db.loadedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. If you changed something in Baserow since then, <button type="button" class="link" id="refresh">Refresh</button></p>`,
    onSave: async (_, { form }) => { const id = chosen(form, 'home')[0]; if (!id) throw new Notice('Choose a home person.'); setHome(id); },
  });
}

function replaceKey() {
  openForm({
    title: 'Replace the Baserow key', save: 'Save key', body: `<div class="wide">${entry('key', 'New Baserow key')}${HOW_TO}</div>`,
    onSave: async v => { // the server tries the new key first, so a bad one never replaces a good one
      const { tables } = await ask('key', { key: cleanKey(v.key) });
      if (!db.loadedAt) return void setTimeout(() => location.reload());
      api.tables = tables; toast('Baserow key saved');
    },
  });
}
function changePassword() {
  openForm({
    title: 'Change password', save: 'Change password', body: `<div class="wide">${entry('pass', 'Current password', { auto: 'current-password' })}</div>${twoPasswords()}<p class="wide">Your other devices will be signed out.</p>`,
    onSave: async v => { newPassword(v.new1, v.new2); await ask('password', { old: await proofOf(me.name, v.pass), proof: await proofOf(me.name, v.new1) }); toast('Password changed'); },
  });
}

// --- People who can sign in (owner only) ---
const CAN = [['viewer', 'Look only'], ['editor', 'Look and edit']];
async function people() {
  let list;
  try { list = (await ask('people')).people; } catch (e) { return toast(e.message); }
  const state = u => u.role === 'owner' ? 'Owner' : u.joined ? 'Has signed in' : u.until > Date.now() ? 'Invited, not signed in yet' : 'Invitation ran out';
  openForm({
    title: 'People who can sign in', save: 'Create invitation',
    body: `<ul class="logins wide">${list.map(u => `<li data-id="${u.id}" data-name="${esc(titled(u.name))}"><span><b>${esc(titled(u.name))}</b><small>${state(u)}</small></span>${u.role === 'owner' ? '' : `<select aria-label="What ${esc(titled(u.name))} can do">${CAN.map(([v, t]) => `<option value="${v}" ${v === u.role ? 'selected' : ''}>${t}</option>`).join('')}</select><button type="button" class="link" data-invite>New link</button><button type="button" class="link bad" data-remove>Remove</button>`}</li>`).join('')}</ul>
      <h3 class="wide">Invite someone</h3>${field('Their name', 'who', '', { hint: 'They will sign in with this name.' })}${choose('They can', 'role', 'viewer', CAN)}`,
    setup: form => {
      const act = (b, path, body, then) => { b.disabled = true; ask(path, body).then(then).catch(e => { b.disabled = false; toast(e.message); }); };
      form.querySelectorAll('.logins [data-id]').forEach(li => {
        const { id, name } = li.dataset, pick = li.querySelector('select');
        if (!pick) return;
        pick.oninput = e => e.stopPropagation();
        pick.onchange = () => act(pick, `people/${id}/role`, { role: pick.value }, () => { pick.disabled = false; toast(`Changed for ${name}`); });
        li.querySelector('[data-invite]').onclick = e => act(e.target, `people/${id}/invite`, {}, showInvite);
        li.querySelector('[data-remove]').onclick = () => openForm({ title: `Remove ${name}?`, save: 'Remove', danger: true, body: `<p class="wide">${esc(name)} will be signed out everywhere and will not be able to sign in. The family records are not changed.</p>`, onSave: async () => { await ask(`people/${id}/remove`, {}); toast(`${name} was removed`); setTimeout(people); } });
      });
    },
    onSave: async v => { if (!v.who.trim()) throw new Notice('Enter their name.'); const made = await ask('people', { name: v.who, role: v.role }); setTimeout(() => showInvite(made)); },
  });
}
function showInvite({ name, code }) {
  const link = `${location.origin}/#/join/${code}`;
  openForm({
    title: `Invitation for ${titled(name)}`, save: 'Copy link',
    body: `<p class="wide">Send this link to ${esc(titled(name))} yourself, by text or email. It works once, for 7 days. Anyone who has the link can use it, so send it only to them.</p><div class="field wide"><label for="invite">Private link</label><input id="invite" readonly value="${esc(link)}"></div>`,
    onSave: async () => { try { await navigator.clipboard.writeText(link); } catch { $('#invite').select(); throw new Notice('Press Ctrl+C to copy the link.'); } toast('Link copied'); },
  });
}

// The tree fills the space below the bar, whose height changes with the screen.
new ResizeObserver(() => document.documentElement.style.setProperty('--top-height', `${$('#top').offsetHeight}px`)).observe($('#top'));
finder($('#q'), $('#hits'), p => { if (document.body.classList.contains('on-tree')) familyTree.find(p.id); else location.hash = `#/person/${p.id}`; });
$('#add-person').onclick = () => newPerson();
$('#settings').onclick = settings;
addEventListener('hashchange', () => { if (!db.loadedAt) start(); });
start();
