// Turns Baserow rows into the short records the family tree draws. Nothing here is specific to one family.
const possessive = n => `${n}’${/s$/i.test(n) ? '' : 's'}`;

// --- Parents who may not be birth parents ---
// These are written as "Step-parent: Name", kept in Needs Checking so they stay in Baserow.
const MARKS = { step: 'Likely step-parent', stepparent: 'Step-parent', unproven: 'Unproven parent', sure: 'Confirmed parent' };
const MARK_LABEL = { step: 'May be a step-parent', stepparent: 'Step-parent', unproven: 'Not proven' };
const notesOf = s => (s || '').split(/;\s+|\n+/).map(x => x.trim()).filter(Boolean);
const markIn = note => Object.entries(MARKS).map(([k, t]) => note.startsWith(`${t}: `) && [k, note.slice(t.length + 2).trim()]).find(Boolean);

// Which of someone's parents are in doubt: what was marked by hand, or else what a census says.
function findDoubts(p) {
  const out = new Map(), parents = linked(p, 'Parents');
  let marked = false;
  for (const [kind, name] of notesOf(p['Needs Checking']).map(markIn).filter(Boolean)) {
    const q = parents.find(x => x.Name === name);
    if (q) { marked = true; if (kind !== 'sure') out.set(q.id, kind); }
  }
  if (marked || parents.length < 2) return out;
  const c = stepRecord(p);
  if (!c) return out;
  // The step-parent is the head of that home. When no head is linked, it is the one parent not listed in the home.
  const head = ids(c['Head of Household']), there = new Set(ids(c.Cohabitators));
  const who = head.length ? parents.filter(q => head.includes(q.id)) : parents.filter(q => !there.has(q.id));
  if (who.length === 1) out.set(who[0].id, 'step');
  return out;
}
const stepRecord = p => recordsOf(p).find(c => /^step-?\s?(son|daughter|child)/i.test(c['Relation to Head'] || ''));
const doubtsOf = p => db.doubts.get(p.id) || new Map();

function markChange(p, parent, kind) {
  const rest = notesOf(p['Needs Checking']).filter(n => markIn(n)?.[1] !== parent.Name);
  // A census that says stepchild would raise the doubt again, so being sure is written down too.
  if (!kind && stepRecord(p)) kind = 'sure';
  if (kind) rest.unshift(`${MARKS[kind]}: ${parent.Name}`);
  return { table: 'people', id: p.id, set: { 'Needs Checking': rest.join('; ') } };
}

// --- Reading the life summary that starts many stories ---
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LONG_DATE = /^(January|February|March|April|May|June|July|August|September|October|November|December)[a-z]* +(\d{1,2}), ?(\d{4})$/;
const shortDate = s => (s || '').trim().replace(LONG_DATE, (_, m, d, y) => `${+d} ${m.slice(0, 3)} ${y}`);
function readStory(p) {
  const text = p.Biography || '', at = text.search(/Notes from family tree:/i), head = (at < 0 ? text : text.slice(0, at)).trim();
  const summary = /^\S.{0,80}? was born |^(Married|Died|Buried|Lived) /.test(head);
  const story = at < 0 ? (summary ? '' : head) : text.slice(at).replace(/^Notes from family tree:/i, '').trim();
  const weddings = [];
  for (const s of linked(p, 'Spouses')) {
    const re = new RegExp(`Married ${escapeRe(plainName(s))}(?: (.*?))?\\.(?= (?:Married|Died|Buried)|\\s*$|\\n)`, 'g'), done = new Set();
    for (const [, t = ''] of head.matchAll(re)) {
      if (!t.trim() || done.has(t)) continue;
      done.add(t);
      const [, date = '', where = ''] = /^(?:on )?((?:(?:about|before|after|in) )?(?:\d{1,2} )?(?:[A-Z][a-z]{2} )?\d{4})?(?: ?in )?(.*)$/.exec(t.trim()) || [];
      weddings.push([s.id, date.replace(/^in /, ''), where]);
    }
  }
  return { story, weddings, buried: /Buried in ([\s\S]*?)\.?$/.exec(head)?.[1] || '' };
}

function dateChecks(p) {
  const out = [], b = bornYear(p), d = diedYear(p);
  if (b && d && (d < b || d - b > 104)) out.push(`Check dates: born ${b}, died ${d}`);
  if (b) for (const q of linked(p, 'Parents')) {
    if (doubtsOf(p).get(q.id) === 'stepparent') continue;
    const man = q.Gender === 'Male', pb = bornYear(q), pd = diedYear(q);
    if (pd && b > pd + (man ? 1 : 0)) out.push(`Check: born ${b}, after ${plainName(q)} died in ${pd}`);
    if (pb && b - pb > (man ? 80 : 55)) out.push(`Check: ${plainName(q)} would have been about ${b - pb} at this birth`);
  }
  return out;
}

function treeRecords() {
  // A picture shared by several people is one file, so everyone who has it can be named under it.
  const shared = new Map();
  for (const p of db.people.values()) for (const f of images(p.Photos)) shared.set(f.name, [...(shared.get(f.name) || []), p['First Name'] || plainName(p)]);
  const SEX = { Male: 'm', Female: 'f' }, order = { m: 0, '': 1, f: 2 };
  const out = new Map();
  for (const p of db.people.values()) {
    const { story, weddings, buried } = readStory(p), pics = images(p.Photos), doubt = doubtsOf(p);
    const notes = notesOf(p['Needs Checking']).filter(n => !markIn(n)), sex = q => SEX[q.Gender] || '';
    const flags = [...[...doubt].map(([id, k]) => doubtText(p, person(id), k)), ...notes, ...dateChecks(p)];
    const parents = linked(p, 'Parents').sort((a, b) => order[sex(a)] - order[sex(b)]);
    // A wide group picture makes a poor portrait, so the outline is kept instead.
    const portrait = pics.find(f => !(f.image_width > f.image_height * 1.15) && (shared.get(f.name).length === 1));
    out.set(p.id, {
      id: p.id, n: plainName(p), s: sex(p), b: shortDate(p['Date Born'] || p['Birth Year']), bp: p.Birthplace, d: shortDate(p['Date Died']), dp: p['Place Died'], bu: buried, v: p.Vocation, k: p.Nickname,
      l: { Yes: 1, Unknown: 2 }[p['Possibly Living']] || 0, p: ids(parents), w: ids(linked(p, 'Spouses')), c: ids(linked(p, 'Children').sort(byBirth)), m: weddings,
      z: recordsOf(p).map(c => [c['Census Year'], place(c), c['Relation to Head'] || '']), t: story, f: flags.length ? flags : null, r: kinOf(p) || 'No known relation',
      a: portrait?.url, g: pics.length ? pics.map(f => [f.url, (f.visible_name || 'Photo').replace(/\.\w{3,4}$/, ''), f.size > 1.5e6 && f.thumbnails?.card_cover?.url || f.url, shared.get(f.name)]) : null,
      x: Object.fromEntries(doubt),
    });
  }
  return out;
}
function doubtText(p, parent, kind) {
  const who = plainName(parent), c = stepRecord(p);
  if (kind === 'stepparent') return `${who} is marked as a step-parent.`;
  if (kind === 'unproven') return `${who} is not proven as a parent.`;
  return c ? `The ${c['Census Year']} census lists ${p['First Name'] || 'this person'} as a ${c['Relation to Head'].toLowerCase()}, so ${who} may be a step-parent.` : `${who} may be a step-parent.`;
}
