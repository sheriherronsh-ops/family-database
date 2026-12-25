// The pages: home, people, person, tree, census and things to check.
const pages = {};
const filters = { people: { text: '', last: '', show: '', sort: 'name' }, census: { text: '', year: '', state: '' } };

// Shows a long list a screenful at a time.
let watcher;
function flow(el, items, draw, size = 60) {
  watcher?.disconnect();
  el.innerHTML = '';
  let n = 0;
  const end = document.createElement('div'); end.className = 'end'; el.after(end);
  const more = () => { el.insertAdjacentHTML('beforeend', items.slice(n, n + size).map(draw).join('')); n += size; if (n >= items.length) { watcher.disconnect(); end.remove(); } };
  watcher = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) more(); }, { rootMargin: '600px' });
  watcher.observe(end); more();
}

pages[''] = () => {
  const all = [...db.people.values()], home = person(db.homeId);
  const names = new Map();
  for (const p of all) if (p['Last Name']) names.set(p['Last Name'], (names.get(p['Last Name']) || 0) + 1);
  const top = [...names].sort((a, b) => b[1] - a[1]).slice(0, 18);
  const pictured = all.filter(p => images(p.Photos).length);
  const years = all.map(bornYear).filter(Boolean);
  const parents = home ? linked(home, 'Parents') : [], grand = parents.flatMap(p => linked(p, 'Parents'));
  view.innerHTML = `<section class="hello"><h1>${home ? `${esc(home['First Name'].split(' ')[0])}’s family` : 'Your family'}</h1>
      <p>${plural(all.length, 'person', 'people')} born from ${Math.min(...years)} to ${Math.max(...years)}, with ${plural(db.census.size, 'census record')}.</p></section>
    ${home ? `<section><h2>Start close to home</h2><div class="cards">${[home, ...linked(home, 'Spouses'), ...linked(home, 'Children'), ...parents, ...grand].map(p => card(p, kinOf(p))).join('')}</div></section>` : ''}
    ${pictured.length ? `<section><h2>Faces</h2><div class="faces">${pictured.map(p => `<a href="#/person/${p.id}"><img src="${safeUrl(images(p.Photos)[0].url)}" alt="" loading="lazy"><b>${esc(plainName(p))}</b><small>${esc(lifespan(p))}</small></a>`).join('')}</div></section>` : ''}
    <section><h2>Family names</h2><div class="names">${top.map(([n, c]) => `<a href="#/people?last=${encodeURIComponent(n)}">${esc(n)} <small>${c}</small></a>`).join('')}<a href="#/people">All people</a></div></section>`;
};

pages.people = (_, query) => {
  const f = filters.people;
  if (query.has('last')) Object.assign(f, { text: '', show: '', last: query.get('last') });
  const names = known('people', 'Last Name');
  view.innerHTML = `<div class="bar"><h1>People</h1><p id="count" aria-live="polite"></p></div>
    <div class="filters"><div class="field"><label for="pt">Name or place</label><input id="pt" type="search" value="${esc(f.text)}" autocomplete="off"></div>
    ${choose('Last name', 'last', f.last, [['', 'Any'], ...names.map(n => [n, n])])}
    ${choose('Show', 'show', f.show, [['', 'Everyone'], ['photo', 'With photos'], ['census', 'With census records'], ['living', 'May be living'], ['kin', 'Blood relatives and spouses']])}
    ${choose('Sort by', 'sort', f.sort, [['name', 'Name'], ['old', 'Oldest first'], ['new', 'Youngest first']])}</div><div class="cards" id="list"></div>`;
  const tests = { photo: p => images(p.Photos).length, census: p => recordsOf(p).length, living: p => p['Possibly Living'] === 'Yes', kin: p => kinOf(p) };
  const draw = () => {
    const words = fold(f.text).split(/\s+/).filter(Boolean);
    const l = [...db.people.values()].filter(p => (!f.last || p['Last Name'] === f.last) && (!f.show || tests[f.show](p)) && words.every(w => p._key.includes(w) || fold(`${p.Birthplace} ${p['Place Died']}`).includes(w)));
    const name = (a, b) => `${a['Last Name'] || 'ZZ'} ${a['First Name']}`.localeCompare(`${b['Last Name'] || 'ZZ'} ${b['First Name']}`);
    l.sort(f.sort === 'name' ? name : f.sort === 'old' ? byBirth : (a, b) => bornYear(b) - bornYear(a) || name(a, b));
    $('#count').textContent = l.length === db.people.size ? plural(l.length, 'person', 'people') : `${l.length.toLocaleString()} of ${db.people.size.toLocaleString()} people`;
    if (l.length) flow($('#list'), l, p => card(p, kinOf(p)));
    else { watcher?.disconnect(); $('#list').innerHTML = '<p class="empty">No one matches. Try clearing the name or choosing “Everyone”.</p>'; }
  };
  $('#pt').oninput = e => { f.text = e.target.value; draw(); };
  view.querySelectorAll('.filters select').forEach(s => { s.onchange = () => { f[s.name] = s.value; draw(); }; });
  draw();
};

const facts = rows => { const l = rows.filter(r => r[1]); return l.length ? `<dl>${l.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''; };
const addButton = (what, label) => `<button class="add" data-act="relative" data-field="${what}">${esc(label)}</button>`;

pages.person = id => {
  const p = person(id);
  if (!p) return missing('person');
  const parents = linked(p, 'Parents').sort((a, b) => sex(b).localeCompare(sex(a))), spouses = linked(p, 'Spouses'), kids = linked(p, 'Children').sort(byBirth);
  const sibs = siblings(p), others = otherRelatives(p), recs = recordsOf(p), pics = images(p.Photos), kin = kinOf(p), years = censusYears(p);
  const short = p['First Name'].split(' ')[0] || 'this person', step = recs.find(c => /^step-?\s?(son|daughter|child)/i.test(c['Relation to Head'] || ''));
  view.innerHTML = `<article class="person">
    <header class="who">${face(p, 'big')}<div><h1>${esc(plainName(p))}</h1><p>${esc(lifespan(p))}${p.Nickname ? `, known as ${esc(p.Nickname)}` : ''}</p>
      <p class="tags">${kin ? `<span>${esc(kin)}</span>` : ''}${p['Possibly Living'] === 'Yes' ? '<span class="living">May be living</span>' : ''}</p></div>
      <div class="acts"><button class="btn primary" data-act="edit">Edit</button><a class="btn" href="#/tree/${p.id}">See in tree</a></div></header>
    ${p['Needs Checking'] ? `<aside class="flag"><b>To check</b><p>${esc(p['Needs Checking'])}</p></aside>` : ''}
    <section class="family" aria-label="Family">
      <div class="tier"><h2>Parents</h2><div class="cards">${parents.map(x => card(x)).join('')}${parents.length < 2 ? addButton('Parents', 'Add a parent') : ''}</div>${step && parents.length ? `<p class="hint">The ${esc(step['Census Year'])} census lists ${esc(short)} as a ${esc(step['Relation to Head'].toLowerCase())}, so one of these may be a step-parent.</p>` : ''}</div>
      <div class="tier now"><h2>${esc(short)}${spouses.length ? ' and spouse' + (spouses.length > 1 ? 's' : '') : ''}</h2><div class="cards"><div class="card self">${face(p)}<span><b>${esc(plainName(p))}</b><small>${esc(lifespan(p))}</small></span></div>${spouses.map(x => card(x)).join('')}${addButton('Spouses', 'Add a spouse')}</div></div>
      <div class="tier"><h2>Children</h2><div class="cards">${kids.map(x => card(x)).join('')}${addButton('Children', 'Add a child')}</div></div>
    </section>
    <div class="cols"><div>
      <section><h2>Life</h2>${facts([['Born', [p['Date Born'], p.Birthplace].filter(Boolean).join(', ')], ['Died', [p['Date Died'], p['Place Died']].filter(Boolean).join(', ')], ['Occupation', p.Vocation], ['Race', p.Race], ['Gender', p.Gender], ['Name notes', p['Name Notes']]]) || '<p class="empty">No dates or places yet.</p>'}</section>
      <section><h2>Story</h2>${p.Biography ? `<div class="story ${p.Biography.length > 900 ? 'long' : ''}">${linkify(p.Biography)}</div>${p.Biography.length > 900 ? '<button class="link" data-act="more">Read all of it</button>' : ''}` : '<p class="empty">Nothing written yet. Press Edit to add what you know.</p>'}</section>
      <section><h2>Photos</h2><div class="photos">${pics.map((f, i) => `<button data-act="photo" data-i="${i}"><img src="${safeUrl(f.url)}" alt="${esc(f.visible_name)}" loading="lazy"></button>`).join('')}<button class="add" data-act="upload" data-field="Photos">Add photos</button></div></section>
    </div><div>
      <section><h2>Census</h2>${years.length ? `<ol class="strip" aria-label="Census years in ${esc(short)}’s lifetime">${years.map(y => y.record ? `<li><a href="#/record/${y.record.id}" title="See the ${y.year} record">${y.year}</a></li>` : `<li class="gap"><button data-act="census" data-year="${y.year}" title="Add a ${y.year} record">${y.year}</button></li>`).join('')}</ol>${years.some(y => !y.record) ? `<p class="hint">Dashed years have no record yet${years.some(y => y.year === 1890 && !y.record) ? '. Most of the 1890 census was destroyed' : ''}.</p>` : ''}` : ''}
        ${recs.length ? `<ul class="recs">${recs.map(c => `<li><a href="#/record/${c.id}"><b>${esc(c['Census Year'])}</b><span>${esc(place(c) || 'Place not recorded')}<small>${esc([c['Age at Census'] && `Age ${c['Age at Census']}`, c['Relation to Head'], c.Vocation, images(c['Census Image']).length ? 'has page image' : ''].filter(Boolean).join(', '))}</small></span></a></li>`).join('')}</ul>` : '<p class="empty">No census records yet.</p>'}
        <button class="btn" data-act="census">Add census record</button></section>
      ${sibs.length ? `<section><h2>Brothers and sisters</h2><div class="cards one">${sibs.map(x => card(x)).join('')}</div></section>` : ''}
      <section><h2>Other relatives</h2><div class="cards one">${others.map(x => card(x)).join('')}${addButton('Other Relatives', 'Add a relative')}</div></section>
      <section class="quiet"><button class="link" data-act="unlink">Remove a family link</button><a href="https://baserow.io/database/${api.tables.database}/table/${api.tables.people}/row/${p.id}" target="_blank" rel="noopener noreferrer">Open in Baserow</a><button class="link bad" data-act="delete">Delete this person</button></section>
    </div></div></article>`;
  const act = {
    edit: () => editPerson(p),
    relative: b => addRelative(p, b.dataset.field),
    unlink: () => unlinkRelative(p),
    census: b => editCensus(null, p, b.dataset.year),
    upload: b => uploadTo('people', p.id, b.dataset.field),
    photo: b => showPhoto('people', p.id, 'Photos', pics[b.dataset.i]),
    more: b => { view.querySelector('.story').classList.remove('long'); b.remove(); },
    delete: () => deletePerson(p),
  };
  view.querySelector('.person').onclick = e => { const b = e.target.closest('[data-act]'); if (b) act[b.dataset.act](b); };
};

pages.tree = (id, query) => {
  const p = person(id) || person(db.homeId) || [...db.people.values()][0];
  if (!p) return missing('person');
  const gens = Math.min(6, Math.max(3, +query.get('g') || 4));
  const pair = q => {
    const l = linked(q, 'Parents'), dad = l.find(x => x.Gender === 'Male') || l.find(x => x.Gender !== 'Female'), mum = l.find(x => x !== dad && x.Gender !== 'Male') || l.find(x => x !== dad);
    return { dad, mum, more: l.length - !!dad - !!mum };
  };
  const cell = (q, child, g) => {
    if (!q) return `<div class="node none"><button class="add" data-child="${child.id}">Add a parent</button></div>`;
    const up = linked(q, 'Parents').length;
    return `<div class="node">${card(q, g ? '' : kinOf(q))}${g && g === gens - 1 && up ? `<a class="on" href="#/tree/${q.id}?g=${gens}" aria-label="Continue the tree from ${esc(plainName(q))}" title="Continue from here"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></a>` : ''}</div>`;
  };
  const branch = (q, child, g) => {
    if (!q || g === gens - 1) return `<div class="branch">${cell(q, child, g)}</div>`;
    const { dad, mum, more } = pair(q);
    const known = dad || mum;
    return `<div class="branch">${cell(q, child, g)}${known || g < 1 ? `<div class="ups">${branch(dad, q, g + 1)}${branch(mum, q, g + 1)}${more > 0 ? `<a class="extra" href="#/person/${q.id}">${plural(more, 'more parent')} listed</a>` : ''}</div>` : `<div class="ups only">${branch(null, q, gens - 1)}</div>`}</div>`;
  };
  const kids = linked(p, 'Children').sort(byBirth);
  view.innerHTML = `<div class="bar"><h1>${esc(plainName(p))}’s ancestors</h1><div class="acts"><label for="g">Generations</label><select id="g">${[3, 4, 5, 6].map(n => `<option ${n === gens ? 'selected' : ''}>${n}</option>`).join('')}</select>${p.id !== db.homeId && person(db.homeId) ? `<a class="btn" href="#/tree/${db.homeId}?g=${gens}">Back to ${esc(person(db.homeId)['First Name'].split(' ')[0])}</a>` : ''}</div></div>
    ${kids.length ? `<nav class="down" aria-label="Children"><span>Go down to</span>${kids.map(k => `<a href="#/tree/${k.id}?g=${gens}">${esc(plainName(k))}</a>`).join('')}</nav>` : ''}
    <div class="tree" tabindex="0" role="region" aria-label="Family tree, scrolls sideways">${branch(p, null, 0)}</div>`;
  $('#g').onchange = e => { location.hash = `#/tree/${p.id}?g=${e.target.value}`; };
  view.querySelector('.tree').onclick = e => { const b = e.target.closest('[data-child]'); if (b) addRelative(person(b.dataset.child), 'Parents'); };
};

pages.census = () => {
  const f = filters.census;
  view.innerHTML = `<div class="bar"><h1>Census records</h1><p id="count" aria-live="polite"></p><button class="btn" id="newc">Add census record</button></div>
    <div class="filters"><div class="field"><label for="ct">Name, town, county or occupation</label><input id="ct" type="search" value="${esc(f.text)}" autocomplete="off"></div>
    ${choose('Year', 'year', f.year, [['', 'Any'], ...known('census', 'Census Year').map(y => [y, y])])}
    ${choose('State', 'state', f.state, [['', 'Any'], ...known('census', 'State').map(y => [y, y])])}</div><div class="homes" id="list"></div>`;
  const draw = () => {
    const words = fold(f.text).split(/\s+/).filter(Boolean);
    const l = [...db.census.values()].filter(c => (!f.year || c['Census Year'] === f.year) && (!f.state || c.State === f.state)
      && words.every(w => fold([c['Census Record'], place(c), c.District, c.Vocation].join(' ')).includes(w)));
    // People counted in one home appear together: same year, same head of household.
    const homes = new Map();
    for (const c of l) {
      const head = ids(c['Head of Household'])[0], who = ids(c.Person)[0];
      const key = `${c['Census Year']}/${head || (/^head$/i.test(c['Relation to Head'] || '') ? who : `r${c.id}`)}`;
      if (!homes.has(key)) homes.set(key, []);
      homes.get(key).push(c);
    }
    const rank = c => /^head$/i.test(c['Relation to Head'] || '') ? 0 : /^wife$/i.test(c['Relation to Head'] || '') ? 1 : 2;
    const list = [...homes.values()].map(h => h.sort((a, b) => rank(a) - rank(b) || b['Age at Census'] - a['Age at Census'])).sort((a, b) => a[0]['Census Year'] - b[0]['Census Year'] || place(a[0]).localeCompare(place(b[0])));
    $('#count').textContent = plural(l.length, 'record');
    if (list.length) flow($('#list'), list, h => `<section class="home"><h2>${esc(h[0]['Census Year'])}</h2><p>${esc(place(h[0]) || 'Place not recorded')}</p><ul>${h.map(c => { const p = linkedIn(c, 'Person')[0]; return `<li><a href="#/record/${c.id}"><b>${esc(p ? plainName(p) : c['Census Record'])}</b><small>${esc([c['Relation to Head'], c['Age at Census'] && `age ${c['Age at Census']}`].filter(Boolean).join(', '))}</small></a></li>`; }).join('')}</ul></section>`, 40);
    else { watcher?.disconnect(); $('#list').innerHTML = '<p class="empty">No records match. Try another year or fewer letters.</p>'; }
  };
  $('#ct').oninput = e => { f.text = e.target.value; draw(); };
  view.querySelectorAll('.filters select').forEach(s => { s.onchange = () => { f[s.name] = s.value; draw(); }; });
  $('#newc').onclick = () => editCensus(null);
  draw();
};
const linkedIn = (c, f) => ids(c[f]).map(person).filter(Boolean);

pages.record = id => {
  const c = db.census.get(+id);
  if (!c) return missing('census record');
  const p = linkedIn(c, 'Person')[0], head = linkedIn(c, 'Head of Household')[0], house = linkedIn(c, 'Cohabitators'), pics = images(c['Census Image']);
  view.innerHTML = `<article class="record"><div class="bar"><h1>${esc(c['Census Year'])} census${p ? `: ${esc(plainName(p))}` : ''}</h1><div class="acts"><button class="btn primary" data-act="edit">Edit</button></div></div>
    ${c['Needs Checking'] ? `<aside class="flag"><b>To check</b><p>${esc(c['Needs Checking'])}</p></aside>` : ''}
    <div class="cols"><div><section><h2>What it says</h2>${facts([['Age', c['Age at Census'] && `${c['Age at Census']}${c['Age Is'] === CALCULATED ? ' (worked out from the birth year)' : ''}`], ['In the home as', c['Relation to Head']], ['Marital status', c['Marital Status']], ['Occupation', c.Vocation], ['Race', c.Race], ['Town or city', c['Town/City']], ['District', c.District], ['County', c.County], ['State', c.State], ['Source', c.Source]])}</section></div>
    <div><section><h2>Who was in the home</h2><div class="cards one">${[p, head, ...house].filter((x, i, l) => x && l.indexOf(x) === i).map(x => card(x, x === head ? 'Head of household' : '')).join('')}</div></section></div></div>
    <section><h2>Census page</h2><div class="sheets">${pics.map((f, i) => `<button data-act="photo" data-i="${i}"><img src="${safeUrl(f.url)}" alt="${esc(f.visible_name)}" loading="lazy"></button>`).join('')}<button class="add" data-act="upload">Add a page image</button></div></section>
    <section class="quiet"><a href="https://baserow.io/database/${api.tables.database}/table/${api.tables.census}/row/${c.id}" target="_blank" rel="noopener noreferrer">Open in Baserow</a><button class="link bad" data-act="delete">Delete this record</button></section></article>`;
  const act = { edit: () => editCensus(c), upload: () => uploadTo('census', c.id, 'Census Image'), photo: b => showPhoto('census', c.id, 'Census Image', pics[b.dataset.i]), delete: () => deleteCensus(c) };
  view.querySelector('.record').onclick = e => { const b = e.target.closest('[data-act]'); if (b) act[b.dataset.act](b); };
};

pages.check = which => {
  const lists = CHECKS.map(k => ({ ...k, people: [...db.people.values()].filter(k.test) })), now = lists.find(l => l.id === which) || lists[0];
  const l = now.people.sort((a, b) => !kinOf(a) - !kinOf(b) || a.Name.localeCompare(b.Name));
  view.innerHTML = `<div class="bar"><h1>To check</h1></div><nav class="tabs" aria-label="Lists">${lists.map(x => `<a href="#/check/${x.id}" ${x === now ? 'aria-current="page"' : ''}>${esc(x.title)} <small>${x.people.length}</small></a>`).join('')}</nav><p class="hint">${esc(now.about)} Your relatives come first.</p><div class="cards" id="list"></div>`;
  if (l.length) flow($('#list'), l, p => card(p, /notes|duplicates/.test(now.id) ? p['Needs Checking'] : kinOf(p)));
  else $('#list').innerHTML = '<p class="empty">Nothing here. All clear.</p>';
};

const missing = what => { view.innerHTML = `<p class="empty">That ${what} is not in the database. It may have been deleted. <a href="#/">Go home</a></p>`; };
