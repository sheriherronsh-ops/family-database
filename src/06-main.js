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

function welcome(problem = '') {
  $('#top').hidden = true;
  view.innerHTML = `<form class="start"><h1>Family Database</h1><p>Paste your Baserow key to open your records. You only do this once on each computer.</p>
    <div class="field"><label for="key">Baserow key</label><input id="key" type="password" autocomplete="off" spellcheck="false" autofocus></div>
    <p class="problem" role="alert" ${problem ? '' : 'hidden'}>${esc(problem)}</p><button class="btn primary">Open my records</button>
    <h2>How to make a key</h2><ol><li>Sign in at <a href="https://baserow.io/login" target="_blank" rel="noopener noreferrer">baserow.io</a> and open My settings, then Database tokens.</li><li>Create a new token named Family app, for the workspace that holds your records.</li><li>Copy it before you close that window. Baserow shows it only once.</li></ol><p class="hint">Leave your older tokens alone. Generating a new one in their place would disconnect whatever uses them.</p>
    <p class="hint">The key stays in this browser. It is sent only to Baserow. Anyone who can use this browser can open your records.</p></form>`;
  $('#key').focus();
  view.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const key = $('#key').value.trim().replace(/^Token\s+/i, '');
    if (!key) return;
    if (!/^[\x21-\x7e]+$/.test(key)) return welcome('That does not look like a Baserow key. It is one long word of letters and numbers.');
    await open(key);
  };
}

async function open(key) {
  api.key = key;
  view.innerHTML = '<div class="start" role="status"><h1>Opening your records</h1><p id="n">Connecting to Baserow…</p></div>';
  try {
    await api.findTables();
    await loadAll(n => { const el = $('#n'); if (el) el.textContent = `${n.toLocaleString()} records read`; });
  } catch (e) {
    if (e.status === 401) localStorage.removeItem(KEY);
    if (!(e instanceof ApiError)) console.error(e);
    return welcome(e instanceof ApiError ? e.message : 'The records could not be read. Reload the page to try again.');
  }
  localStorage.setItem(KEY, key);
  const home = +localStorage.getItem(HOME);
  if (!person(home)) return pickHome();
  setHome(home);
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
      $('#forget').onclick = () => { localStorage.removeItem(KEY); location.reload(); };
    },
    body: peopleField('Home person', 'home', [person(db.homeId)].filter(Boolean), { single: true, hint: 'Relationships are worked out from this person.' })
      + `<p class="wide">${rows.toLocaleString()} rows in Baserow. The free plan allows 3,000.</p>
      <p class="wide">Records read at ${db.loadedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. If you changed something in Baserow since then, <button type="button" class="link" id="refresh">Refresh</button></p>
      <p class="wide"><button type="button" class="link bad" id="forget">Remove my key from this browser</button></p>`,
    onSave: async (_, { form }) => { const id = chosen(form, 'home')[0]; if (!id) throw new Notice('Choose a home person.'); setHome(id); },
  });
}

// The tree fills the space below the bar, whose height changes with the screen.
new ResizeObserver(() => document.documentElement.style.setProperty('--top-height', `${$('#top').offsetHeight}px`)).observe($('#top'));
finder($('#q'), $('#hits'), p => { if (document.body.classList.contains('on-tree')) familyTree.find(p.id); else location.hash = `#/person/${p.id}`; });
$('#add-person').onclick = () => newPerson();
$('#settings').onclick = settings;
const savedKey = localStorage.getItem(KEY);
savedKey ? open(savedKey) : welcome();
