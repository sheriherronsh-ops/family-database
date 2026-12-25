// The records in memory, how people are related, and how changes are saved.
const db = { people: new Map(), census: new Map(), byPerson: new Map(), homeId: 0, kin: new Map(), doubts: new Map(), version: 0, loadedAt: null };
const LINKS = {
  people: new Set(['Parents', 'Children', 'Spouses', 'Other Relatives']),
  census: new Set(['Person', 'Head of Household', 'Cohabitators']),
};
const OPPOSITE = { Parents: 'Children', Children: 'Parents', Spouses: 'Spouses', 'Other Relatives': 'Other Relatives' };
const FILES = new Set(['Photos', 'Census Image']);

const fold = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const yearIn = s => (/\b(\d{4})\b/.exec(s || '') || [])[1] || '';
const person = id => db.people.get(+id);
const ids = links => (links || []).map(x => x.id);
const linked = (p, field) => ids(p?.[field]).map(person).filter(Boolean);
const bornYear = p => +(p['Birth Year'] || yearIn(p['Date Born'])) || 0;
const diedYear = p => +yearIn(p['Date Died']) || 0;
const byBirth = (a, b) => (bornYear(a) || 9999) - (bornYear(b) || 9999) || a.Name.localeCompare(b.Name);
const recordsOf = p => db.byPerson.get(p.id) || [];
const place = c => [c['Town/City'], c.County && `${c.County} County`.replace(/ County County$/, ' County'), c.State].filter(Boolean).join(', ');

// The name as people say it, without the birth year Baserow keeps in the unique name.
function plainName(p) {
  const n = [p['First Name'], p['Last Name'], p.Suffix].filter(Boolean).join(' ');
  return p['First Name'] ? n : `Unknown ${n}`.trim();
}
function lifespan(p) {
  const b = bornYear(p), d = diedYear(p);
  if (b && d) return `${b} – ${d}`;
  if (b) return `Born ${/about/i.test(p['Date Born']) ? 'about ' : ''}${b}`;
  if (d) return `Died ${d}`;
  return 'Dates not known';
}

function index() {
  db.byPerson = new Map();
  for (const c of db.census.values()) for (const id of ids(c.Person)) {
    if (!db.byPerson.has(id)) db.byPerson.set(id, []);
    db.byPerson.get(id).push(c);
  }
  for (const l of db.byPerson.values()) l.sort((a, b) => a['Census Year'] - b['Census Year']);
  for (const p of db.people.values()) p._key = fold([p.Name, p.Nickname, p['Name in Original Tree']].join(' '));
  db.doubts = new Map();
  for (const p of db.people.values()) { const d = findDoubts(p); if (d.size) db.doubts.set(p.id, d); }
  db.kin = kinship(db.homeId);
  db.version++;
}

async function loadAll(onProgress) {
  let n = 0;
  const tick = k => onProgress(n += k);
  const [people, census] = await Promise.all([api.all('people', tick), api.all('census', tick)]);
  db.people = new Map(people.map(r => [r.id, r]));
  db.census = new Map(census.map(r => [r.id, r]));
  db.loadedAt = new Date();
  index();
}

function siblings(p) {
  const s = new Map();
  for (const par of linked(p, 'Parents')) for (const c of linked(par, 'Children')) if (c.id !== p.id) s.set(c.id, c);
  return [...s.values()].sort(byBirth);
}
// Everyone in Other Relatives who is not already shown as a brother or sister.
function otherRelatives(p) {
  const sib = new Set(siblings(p).map(s => s.id));
  return linked(p, 'Other Relatives').filter(o => !sib.has(o.id)).sort(byBirth);
}

// --- How each person is related to the home person ---
const word = (p, m, f, n) => p.Gender === 'Male' ? m : p.Gender === 'Female' ? f : n;
const greats = n => n <= 0 ? '' : n === 1 ? 'great-' : `${n}× great-`;
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

// up: generations from the home person to the shared ancestor. down: from there to p.
function kinLabel(p, up, down) {
  if (!up && !down) return '';
  if (!down) return up === 1 ? word(p, 'father', 'mother', 'parent') : greats(up - 2) + word(p, 'grandfather', 'grandmother', 'grandparent');
  if (!up) return down === 1 ? word(p, 'son', 'daughter', 'child') : greats(down - 2) + word(p, 'grandson', 'granddaughter', 'grandchild');
  if (up === 1 && down === 1) return word(p, 'brother', 'sister', 'sibling');
  if (down === 1) return greats(up - 2) + word(p, 'uncle', 'aunt', 'aunt or uncle');
  if (up === 1) return greats(down - 2) + word(p, 'nephew', 'niece', 'niece or nephew');
  const gap = Math.abs(up - down);
  return `${nth(Math.min(up, down) - 1)} cousin${gap ? `, ${gap === 1 ? 'once' : gap === 2 ? 'twice' : `${gap} times`} removed` : ''}`;
}
// Blood relatives of one person as id -> [generations up, generations down]. Links in doubt are followed only if asked.
function bloodOf(root, doubtful) {
  const sure = (child, parent) => doubtful || !doubtsOf(child).has(parent.id);
  const up = new Map([[root.id, 0]]), queue = [root], best = new Map();
  for (const p of queue) for (const q of linked(p, 'Parents')) if (!up.has(q.id) && sure(p, q)) { up.set(q.id, up.get(p.id) + 1); queue.push(q); }
  for (const [aid, u] of up) {
    const seen = new Set([aid]);
    let level = [person(aid)];
    for (let d = 0; level.length; d++) {
      const next = [];
      for (const p of level) {
        const old = best.get(p.id);
        if (!old || u + d < old[0] + old[1]) best.set(p.id, [u, d]);
        for (const c of linked(p, 'Children')) if (!seen.has(c.id) && sure(c, p)) { seen.add(c.id); next.push(c); }
      }
      level = next;
    }
  }
  return best;
}
function kinship(rootId) {
  const kin = new Map(), root = person(rootId);
  if (!root) return kin;
  const own = possessive(root['First Name'].split(' ')[0] || 'Home person');
  const blood = bloodOf(root, false), name = (base, note = '') => ([id, [u, d]]) => { if (id !== root.id && !kin.has(id)) kin.set(id, `${base} ${kinLabel(person(id), u, d)}${note}`); };
  [...blood].forEach(name(own));
  [...bloodOf(root, true)].forEach(name(own, ' (link not certain)'));
  const near = [...kin.keys()];
  for (const s of linked(root, 'Spouses')) if (!kin.has(s.id)) kin.set(s.id, `${own} ${word(s, 'husband', 'wife', 'spouse')}`);
  for (const id of near) for (const s of linked(person(id), 'Spouses')) if (s.id !== root.id && !kin.has(s.id)) kin.set(s.id, `Married to ${plainName(person(id))}`);
  // Then the home person's in-laws.
  for (const s of linked(root, 'Spouses')) for (const [id, [u, d]] of bloodOf(s, true)) if (id !== s.id && id !== root.id && !kin.has(id)) kin.set(id, `${word(s, 'Husband’s', 'Wife’s', 'Spouse’s')} ${kinLabel(person(id), u, d)}`);
  return kin;
}
const kinOf = p => p.id === db.homeId ? 'Home person' : db.kin.get(p.id) || '';

// --- Names and titles that follow the pattern already used in Baserow ---
function uniqueName(v, exceptId = 0) {
  const year = v['Birth Year'] || yearIn(v['Date Born']);
  const base = plainName(v) + (year ? ` (b. ${year})` : '');
  const taken = new Set([...db.people.values()].filter(p => p.id !== exceptId).map(p => p.Name));
  if (!taken.has(base)) return base;
  let n = 2; while (taken.has(`${base} #${n}`)) n++;
  return `${base} #${n}`;
}
const censusTitle = (year, p) => `${year} - ${p.Name}`;
const CALCULATED = 'Calculated from birth year';

// --- Saving ---
// A change is { table, id, set: {field: value}, add: {field: [ids]}, drop: {field: [ids]} }.
// Links are changed one at a time on a fresh copy of the row, so edits made in Baserow meanwhile survive.
class Conflict extends Error {
  constructor(fields) { super('changed elsewhere'); this.fields = fields; }
}
const same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
const fileList = v => (v || []).map(f => ({ name: f.name, visible_name: f.visible_name }));
const comparable = (field, v) => FILES.has(field) ? fileList(v) : (v ?? '');

async function commit(changes, { force = false } = {}) {
  const merged = new Map();
  for (const c of changes) {
    const k = `${c.table}/${c.id}`;
    if (!merged.has(k)) merged.set(k, { table: c.table, id: c.id, set: {}, add: {}, drop: {} });
    const m = merged.get(k);
    Object.assign(m.set, c.set);
    for (const op of ['add', 'drop']) for (const [f, l] of Object.entries(c[op] || {})) (m[op][f] ||= []).push(...l);
  }
  const list = [...merged.values()], fresh = [];
  for (let i = 0; i < list.length; i += 4) fresh.push(...await Promise.all(list.slice(i, i + 4).map(m => api.row(m.table, m.id))));

  const clashes = [], undo = [], items = { people: [], census: [] };
  list.forEach((m, i) => {
    const now = fresh[i], had = db[m.table].get(m.id), out = { id: m.id }, back = { table: m.table, id: m.id, set: {}, add: {}, drop: {} };
    for (const [f, v] of Object.entries(m.set)) {
      const cur = comparable(f, now[f]), want = comparable(f, v);
      if (same(cur, want)) continue;
      if (had && !same(cur, comparable(f, had[f]))) clashes.push(f);
      out[f] = want; back.set[f] = cur;
    }
    for (const f of new Set([...Object.keys(m.add), ...Object.keys(m.drop)])) {
      const cur = ids(now[f]), drop = new Set(m.drop[f]), add = (m.add[f] || []).filter(x => !cur.includes(x));
      const gone = cur.filter(x => drop.has(x));
      if (!add.length && !gone.length) continue;
      out[f] = [...cur.filter(x => !drop.has(x)), ...add];
      back.drop[f] = add; back.add[f] = gone;
    }
    if (Object.keys(out).length > 1) { items[m.table].push(out); undo.push(back); }
  });
  if (clashes.length && !force) {
    list.forEach((m, i) => db[m.table].set(m.id, fresh[i])); index();
    throw new Conflict([...new Set(clashes)]);
  }
  let saved = false;
  for (const t of ['people', 'census']) if (items[t].length) {
    try { for (const r of await api.patch(t, items[t])) db[t].set(r.id, r); saved = true; }
    catch (e) {
      index();
      if (saved) e.message = `The person was saved, but the titles and ages on their census records were not updated. ${e.message}`;
      throw e;
    }
  }
  index();
  return undo;
}

const linkPeople = (a, field, b, op = 'add') => [
  { table: 'people', id: a, [op]: { [field]: [b] } },
  { table: 'people', id: b, [op]: { [OPPOSITE[field]]: [a] } },
];

// Changes that keep the unique name, census titles and calculated ages in step with an edited person.
function personChanges(p, values) {
  const v = { ...values };
  if ('Date Born' in v) v['Birth Year'] = yearIn(v['Date Born']);
  const next = { ...p, ...v }, changes = [];
  const renamed = ['First Name', 'Last Name', 'Suffix', 'Birth Year'].some(f => !same(p[f], next[f]));
  if (renamed) next.Name = v.Name = uniqueName(next, p.id);
  changes.push({ table: 'people', id: p.id, set: v });
  // Doubt notes on the children name this parent, so they follow the new name.
  if (renamed) for (const kid of linked(p, 'Children')) if (doubtsOf(kid).has(p.id) && kid['Needs Checking']?.includes(`: ${p.Name}`)) changes.push({ table: 'people', id: kid.id, set: { 'Needs Checking': kid['Needs Checking'].replace(`: ${p.Name}`, `: ${next.Name}`) } });
  if (renamed) for (const c of recordsOf(p)) {
    const set = {};
    if (c['Census Record'] === censusTitle(c['Census Year'], p)) set['Census Record'] = censusTitle(c['Census Year'], next);
    if (c['Age Is'] === CALCULATED && next['Birth Year'] && !same(p['Birth Year'], next['Birth Year'])) set['Age at Census'] = String(Math.max(0, c['Census Year'] - next['Birth Year']));
    if (Object.keys(set).length) changes.push({ table: 'census', id: c.id, set });
  }
  return changes;
}

// --- Things worth looking at ---
const DECADES = [1850, 1860, 1870, 1880, 1890, 1900, 1910, 1920, 1930, 1940, 1950];
// Census years in someone's lifetime, and which of them have a record. Nothing is shown when a birth or an end is unknown.
function censusYears(p) {
  const b = bornYear(p), d = diedYear(p), recs = recordsOf(p);
  if (!b) return [];
  const last = d || Math.max(...recs.map(r => +r['Census Year']), p['Possibly Living'] === 'Yes' ? 1950 : 0);
  return DECADES.filter(y => y >= b && y <= last).map(y => ({ year: y, record: recs.find(r => +r['Census Year'] === y) }));
}
const papers = p => (p.Documents || []).filter(f => /^https:\/\//.test(f.url || ''));
const isDuplicate = p => /possible duplicate/i.test(p['Needs Checking'] || '');
const CHECKS = [
  { id: 'notes', title: 'Has a note to check', about: 'Dates that disagree and other questions noted on the record.', test: p => !isDuplicate(p) && (doubtsOf(p).size || notesOf(p['Needs Checking']).some(n => markIn(n)?.[0] !== 'sure')) },
  { id: 'duplicates', title: 'Possible duplicates', about: 'Two entries that may be the same person.', test: isDuplicate },
  { id: 'born', title: 'No birth date', about: 'Not even a year is recorded.', test: p => !bornYear(p) },
  { id: 'parents', title: 'No parents linked', about: 'Where a family line stops.', test: p => !ids(p.Parents).length },
  { id: 'alone', title: 'Not linked to anyone', about: 'No parents, spouses, children or other relatives.', test: p => !['Parents', 'Children', 'Spouses', 'Other Relatives'].some(f => ids(p[f]).length) },
];
