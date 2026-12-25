// Every form that writes to Baserow.
const tidy = s => {
  s = s.trim().replace(/\s+/g, ' ');
  if (s.length < 3 || (s !== s.toUpperCase() && s !== s.toLowerCase())) return s;
  return s.toLowerCase().replace(/(^|[\s\-'’(])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
};
const trimAll = v => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? x.replace(/\r\n/g, '\n').trim() : x]));

function nameFields(p = {}) {
  return field('First and middle names', 'First Name', p['First Name'], { focus: true }) + field('Last name', 'Last Name', p['Last Name'], { list: known('people', 'Last Name') })
    + choose('Gender', 'Gender', p.Gender || '', [['', 'Not known'], ['Female', 'Female'], ['Male', 'Male']])
    + field('Suffix', 'Suffix', p.Suffix, { hint: 'Such as Jr. or III' });
}
const lifeFields = (p = {}) => field('Born', 'Date Born', p['Date Born'], { hint: 'Such as 6 Mar 1895, 1895 or About 1895' }) + field('Birthplace', 'Birthplace', p.Birthplace, { list: known('people', 'Birthplace') })
  + field('Died', 'Date Died', p['Date Died']) + field('Place died', 'Place Died', p['Place Died'], { list: known('people', 'Place Died') });
const wireNames = form => ['First Name', 'Last Name'].forEach(n => { const i = form.elements[n]; if (i) i.addEventListener('change', () => { i.value = tidy(i.value); }); });

function checkPerson(v) {
  v['First Name'] = tidy(v['First Name']); v['Last Name'] = tidy(v['Last Name']);
  if (!v['First Name'] && !v['Last Name']) throw new Notice('Enter a first or last name.');
  const b = +yearIn(v['Date Born']), d = +yearIn(v['Date Died']);
  if (v['Date Born'] && !b) throw new Notice('The birth date needs a four-digit year, such as 1895 or About 1895.');
  if (b && d && d < b) throw new Notice('The date died is before the birth date.');
}

function editPerson(p) {
  openForm({
    title: `Edit ${plainName(p)}`,
    body: nameFields(p) + lifeFields(p)
      + field('Nickname', 'Nickname', p.Nickname) + field('Occupation', 'Vocation', p.Vocation, { list: known('people', 'Vocation') })
      + field('Race', 'Race', p.Race, { list: known('people', 'Race') })
      + choose('May be living?', 'Possibly Living', p['Possibly Living'] || '', [['', 'No'], ['Yes', 'Yes'], ['Unknown', 'Not known']])
      + area('Story', 'Biography', p.Biography, 9) + field('Name notes', 'Name Notes', p['Name Notes'], { wide: true })
      + area('To check', 'Needs Checking', p['Needs Checking'], 2),
    setup: wireNames,
    onSave: async (raw, { force }) => {
      const v = trimAll(raw); checkPerson(v);
      // Only what was edited is sent, so untouched fields never overwrite Baserow.
      for (const k of Object.keys(v)) if (v[k] === (p[k] || '').replace(/\r\n/g, '\n').trim()) delete v[k];
      done(Object.keys(v).length ? await commit(personChanges(p, v), { force }) : []);
    },
  });
}

// Creates the row first, then its links. A failure in between leaves an unlinked person and says so.
async function createPerson(v, links = []) {
  v['Birth Year'] = yearIn(v['Date Born']);
  v.Name = uniqueName(v);
  const row = await api.create('people', v);
  db.people.set(row.id, row); index();
  if (links.length) try { await commit(links.flatMap(([field, other]) => linkPeople(row.id, field, other))); }
  catch (e) { throw new CreatedOnly(row, e); }
  return person(row.id);
}
class CreatedOnly extends ApiError {
  constructor(row, e) { super(`${plainName(row)} was added, but the family link was not saved. ${e.message}`); this.row = row; }
}
const twins = v => [...db.people.values()].filter(p => fold(plainName(p)) === fold(plainName(v)) && (!yearIn(v['Date Born']) || !bornYear(p) || Math.abs(bornYear(p) - yearIn(v['Date Born'])) <= 5));

function newPerson(links = [], title = 'Add a person', then) {
  let warned = '';
  openForm({
    title, save: 'Add person', body: nameFields() + lifeFields(), setup: wireNames,
    onSave: async raw => {
      const v = trimAll(raw); checkPerson(v);
      const twin = twins(v)[0], key = plainName(v) + v['Date Born'];
      if (twin && warned !== key) { warned = key; throw new Notice(`${twin.Name} is already in the database. Press Add person again if this is someone else.`); }
      let p;
      try { p = await createPerson(v, links); }
      catch (e) { if (!(e instanceof CreatedOnly)) throw e; dlg.close(); location.hash = `#/person/${e.row.id}`; render(); return toast(e.message); }
      if (then) then(p); else location.hash = `#/person/${p.id}`;
      render(); toast(`${plainName(p)} was added`);
    },
  });
}

const ROLE = { Parents: 'parent', Children: 'child', Spouses: 'spouse', 'Other Relatives': 'relative' };
function addRelative(p, fieldName) {
  const role = ROLE[fieldName], already = new Set([p.id, ...ids(p[fieldName])]);
  const partners = fieldName === 'Children' ? linked(p, 'Spouses') : [];
  openForm({
    title: `Add a ${role} for ${plainName(p)}`, save: `Add ${role}`,
    body: peopleField('Find someone already in the database', 'who', [], { single: true })
      + partners.map((s, i) => `<label class="tick wide"><input type="checkbox" name="with" value="${s.id}" ${partners.length === 1 ? 'checked' : ''}> ${esc(plainName(s))} is also a parent</label>`).join('')
      + `<p class="wide">Not in the database yet? <button type="button" class="link" id="fresh">Add someone new</button></p>`,
    setup: form => {
      wirePeople(form);
      const also = () => [...form.querySelectorAll('[name=with]:checked')].map(x => +x.value);
      $('#fresh').onclick = () => newPerson([[OPPOSITE[fieldName], p.id], ...also().map(s => ['Parents', s])], `Add a new ${role} for ${plainName(p)}`, () => {});
    },
    onSave: async (_, { form }) => {
      const who = person(chosen(form, 'who')[0]);
      if (!who) throw new Notice('Choose someone from the list first.');
      if (already.has(who.id)) throw new Notice(who.id === p.id ? 'That is the same person.' : `${plainName(who)} is already listed as a ${role}.`);
      const [par, kid] = fieldName === 'Parents' ? [who, p] : [p, who];
      if (/parent|child/.test(role)) {
        if (above(par).has(kid.id)) throw new Notice(`${plainName(kid)} is already an ancestor of ${plainName(par)}, so this link would make a loop.`);
        if (bornYear(par) && bornYear(kid) && bornYear(kid) - bornYear(par) < 12 && form.dataset.sure !== String(who.id)) {
          form.dataset.sure = who.id;
          throw new Notice(`${plainName(par)} was born in ${bornYear(par)} and ${plainName(kid)} in ${bornYear(kid)}. Press the button again if that is right.`);
        }
      }
      const changes = linkPeople(p.id, fieldName, who.id);
      for (const x of form.querySelectorAll('[name=with]:checked')) if (!ids(who.Parents).includes(+x.value)) changes.push(...linkPeople(+x.value, 'Children', who.id));
      done(await commit(changes), `${plainName(who)} is linked`);
    },
  });
}
function above(p) {
  const seen = new Set(), q = [p];
  for (const x of q) for (const y of linked(x, 'Parents')) if (!seen.has(y.id)) { seen.add(y.id); q.push(y); }
  return seen;
}

function unlinkRelative(p) {
  const links = Object.keys(ROLE).flatMap(f => linked(p, f).map(o => [f, o]));
  openForm({
    title: `Remove a link from ${plainName(p)}`, save: 'Remove link',
    body: links.length ? `<p class="wide">This only removes the connection. Both people stay in the database.</p><div class="picks wide">${links.map(([f, o], i) => `<label class="tick"><input type="radio" name="link" value="${i}"> <span>${esc(o.Name)} <small>${ROLE[f]}</small></span></label>`).join('')}</div>` : '<p class="wide">There are no family links to remove.</p>',
    onSave: async v => {
      if (!links[v.link]) throw new Notice('Choose a link to remove.');
      const [f, o] = links[v.link];
      done(await commit(linkPeople(p.id, f, o.id, 'drop')), `The link to ${plainName(o)} was removed`);
    },
  });
}

function doubtParent(p) {
  const parents = linked(p, 'Parents'), doubts = doubtsOf(p);
  openForm({
    title: `Parents of ${plainName(p)}`,
    body: `<p class="wide">An uncertain parent is joined with a dashed line in the tree.</p>${parents.map(q => choose(plainName(q), `p${q.id}`, doubts.get(q.id) || '', [['', 'Certain'], ['step', 'May be a step-parent'], ['stepparent', 'Is a step-parent'], ['unproven', 'Not proven']])).join('')}`,
    onSave: async (v, { force }) => {
      let row = p;
      for (const q of parents) if (v[`p${q.id}`] !== (doubts.get(q.id) || '')) row = { ...row, ...markChange(row, q, v[`p${q.id}`]).set };
      done(row === p ? [] : await commit([{ table: 'people', id: p.id, set: { 'Needs Checking': row['Needs Checking'] } }], { force }));
    },
  });
}

function editCensus(c, p, year = '') {
  const v = c || { 'Census Year': year }, who = c ? linkedIn(c, 'Person') : p ? [p] : [];
  let warned = '';
  openForm({
    title: c ? 'Edit census record' : 'Add census record', save: c ? 'Save' : 'Add record',
    body: peopleField('Person', 'Person', who, { single: true })
      + field('Census year', 'Census Year', v['Census Year'], { list: DECADES.map(String) }) + field('Age', 'Age at Census', v['Age at Census'], { hint: 'Leave blank to work it out from the birth year' })
      + field('Town or city', 'Town/City', v['Town/City'], { list: known('census', 'Town/City') }) + field('County', 'County', v.County, { list: known('census', 'County') })
      + field('State', 'State', v.State, { list: known('census', 'State') }) + field('District', 'District', v.District)
      + field('In the home as', 'Relation to Head', v['Relation to Head'], { list: known('census', 'Relation to Head') }) + field('Marital status', 'Marital Status', v['Marital Status'], { list: known('census', 'Marital Status') })
      + field('Occupation', 'Vocation', v.Vocation, { list: known('census', 'Vocation') }) + field('Race', 'Race', v.Race, { list: known('census', 'Race') })
      + peopleField('Head of household', 'Head of Household', c ? linkedIn(c, 'Head of Household') : [], { single: true })
      + peopleField('Others in the home', 'Cohabitators', c ? linkedIn(c, 'Cohabitators') : [])
      + area('Source', 'Source', v.Source, 2) + area('To check', 'Needs Checking', v['Needs Checking'], 2),
    setup: wirePeople,
    onSave: async (raw, { force, form }) => {
      const n = trimAll(raw), subject = person(chosen(form, 'Person')[0]);
      if (!subject) throw new Notice('Choose the person this record is about.');
      if (!/^\d{4}$/.test(n['Census Year'])) throw new Notice('Enter the census year as four digits, such as 1920.');
      const born = bornYear(subject), worked = born ? String(n['Census Year'] - born) : '';
      if (born && worked < 0) throw new Notice(`${plainName(subject)} was born in ${born}, after this census.`);
      const twin = recordsOf(subject).find(r => r !== c && r.id !== c?.id && r['Census Year'] === n['Census Year']), key = subject.id + n['Census Year'];
      if (twin && warned !== key) { warned = key; throw new Notice(`${plainName(subject)} already has a ${n['Census Year']} record. Press the button again to keep both.`); }
      const ageKept = c && n['Age at Census'] === (c['Age at Census'] || '') && n['Census Year'] === c['Census Year'] && subject.id === ids(c.Person)[0];
      if (!ageKept) {
        const stale = c && c['Age Is'] === CALCULATED && n['Age at Census'] === (c['Age at Census'] || '');
        if (!n['Age at Census'] || stale) { n['Age at Census'] = worked; n['Age Is'] = worked ? CALCULATED : ''; }
        else n['Age Is'] = 'Recorded in census';
      }
      n['Census Record'] = censusTitle(n['Census Year'], subject);
      const links = Object.fromEntries([...LINKS.census].map(f => [f, chosen(form, f)]));
      if (!c) {
        const row = await api.create('census', { ...n, ...links });
        db.census.set(row.id, row); index(); location.hash = `#/record/${row.id}`; render();
        return toast('Census record added');
      }
      for (const k of Object.keys(n)) if (n[k] === (c[k] || '').replace(/\r\n/g, '\n').trim()) delete n[k];
      const change = { table: 'census', id: c.id, set: n, add: {}, drop: {} };
      for (const [f, l] of Object.entries(links)) { const had = ids(c[f]); change.add[f] = l.filter(x => !had.includes(x)); change.drop[f] = had.filter(x => !l.includes(x)); }
      done(await commit([change], { force }));
    },
  });
}

function deletePerson(p) {
  const recs = recordsOf(p).length;
  if (recs) return toast(`Delete or reassign this person’s ${plural(recs, 'census record')} first.`);
  openForm({
    title: `Delete ${plainName(p)}?`, save: 'Delete person', danger: true,
    body: '<p class="wide">This removes the person and all their family links from Baserow. The app cannot undo it, but Baserow keeps deleted rows in its Trash for 3 days.</p>',
    onSave: async () => {
      await api.remove('people', p.id);
      db.people.delete(p.id);
      for (const o of db.people.values()) for (const f of LINKS.people) if (o[f]?.length) o[f] = o[f].filter(x => x.id !== p.id);
      index(); location.hash = '#/people'; render(); toast(`${plainName(p)} was deleted`);
    },
  });
}
function deleteCensus(c) {
  openForm({
    title: 'Delete this census record?', save: 'Delete record', danger: true,
    body: `<p class="wide">${esc(c['Census Record'])} will be removed from Baserow. The app cannot undo it, but Baserow keeps deleted rows in its Trash for 3 days.</p>`,
    onSave: async () => {
      const who = ids(c.Person)[0];
      await api.remove('census', c.id);
      db.census.delete(c.id); index(); location.hash = who ? `#/person/${who}` : '#/census'; render(); toast('Census record deleted');
    },
  });
}

// --- Pictures ---
// Reads the current list from Baserow first, so a picture added elsewhere is kept.
async function changeFiles(table, id, f, edit) {
  const now = await api.row(table, id);
  db[table].set(id, now); index();
  return commit([{ table, id, set: { [f]: edit(fileList(now[f])) } }]);
}
function uploadTo(table, id, f) {
  const pick = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true });
  pick.onchange = async () => {
    const files = [...pick.files], added = [];
    if (!files.length) return;
    try {
      for (const [i, file] of files.entries()) { toast(`Uploading ${i + 1} of ${files.length}…`); const u = await api.upload(file); added.push({ name: u.name, visible_name: file.name }); }
      done(await changeFiles(table, id, f, l => [...l, ...added]), plural(files.length, 'picture') + ' added');
    } catch (e) { toast(`The pictures were not added. ${e.message}`); }
  };
  pick.click();
}
function showPhoto(table, id, f, pic) {
  const main = images(db[table].get(id)[f])[0];
  dlg.oncancel = null;
  dlg.innerHTML = `<div class="photo"><header><h2>${esc(pic.visible_name)}</h2><button class="icon" data-x aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header><div class="stage"><img src="${safeUrl(pic.url)}" alt="${esc(pic.visible_name)}"></div>
    <footer><a class="btn" href="${safeUrl(pic.url)}" target="_blank" rel="noopener noreferrer">Open full size</a>${table === 'people' && pic.name !== main.name ? '<button class="btn" data-main>Use as main photo</button>' : ''}<button class="btn" data-remove>Remove</button></footer></div>`;
  const run = (b, text, edit) => b && (b.onclick = async () => {
    b.disabled = true;
    try { const undo = await changeFiles(table, id, f, edit); dlg.close(); done(undo, text); }
    catch (e) { dlg.close(); toast(e.message); }
  });
  dlg.querySelector('[data-x]').onclick = () => dlg.close();
  run(dlg.querySelector('[data-main]'), 'Main photo changed', l => [...l.filter(x => x.name === pic.name), ...l.filter(x => x.name !== pic.name)]);
  run(dlg.querySelector('[data-remove]'), 'Picture removed', l => l.filter(x => x.name !== pic.name));
  dlg.showModal();
}
