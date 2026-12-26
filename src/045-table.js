// The table page: every column of both Baserow tables, with search, filters and sorting.
const TABLES = {
  people: { label: 'People', one: 'person', many: 'people', name: 'Name', link: r => `#/person/${r.id}`,
    show: ['Name', 'Date Born', 'Birthplace', 'Date Died', 'Place Died', 'Vocation', 'Parents', 'Spouses', 'Children', 'Needs Checking'],
    all: ['Name', 'First Name', 'Last Name', 'Suffix', 'Nickname', 'Gender', 'Race', 'Date Born', 'Birth Year', 'Birthplace', 'Date Died', 'Place Died', 'Possibly Living', 'Vocation', 'Biography', 'Parents', 'Spouses', 'Children', 'Other Relatives', 'Census Records', 'Photos', 'Documents', 'Needs Checking', 'Name Notes', 'Name in Original Tree', 'Tree ID'] },
  census: { label: 'Census Records', one: 'census record', many: 'census records', name: 'Census Record', link: r => `#/record/${r.id}`,
    show: ['Census Record', 'Census Year', 'Age at Census', 'Relation to Head', 'State', 'County', 'Town/City', 'Vocation', 'Head of Household'],
    all: ['Census Record', 'Person', 'Census Year', 'Age at Census', 'Age Is', 'Relation to Head', 'Marital Status', 'State', 'County', 'District', 'Town/City', 'Vocation', 'Race', 'Head of Household', 'Cohabitators', 'Source', 'Census Image', 'Needs Checking'] },
};
const NUMBERS = new Set(['Birth Year', 'Census Year', 'Age at Census']);
const TESTS = {
  has: ['contains', (v, x) => fold(v).includes(fold(x))], is: ['is exactly', (v, x) => fold(v) === fold(x)], not: ['is not', (v, x) => fold(v) !== fold(x)],
  from: ['is at least', (v, x) => v !== '' && parseFloat(v) >= parseFloat(x)], to: ['is at most', (v, x) => v !== '' && parseFloat(v) <= parseFloat(x)],
  empty: ['is empty', v => !v], filled: ['is not empty', v => !!v],
};
const NO_VALUE = new Set(['empty', 'filled']);
const grid = { at: 'people', people: { text: '', rules: [], sort: 'Name', down: false }, census: { text: '', rules: [], sort: 'Census Record', down: false } };
const cellText = (r, f) => { const v = r[f]; return Array.isArray(v) ? v.map(x => x.visible_name || x.value || '').filter(Boolean).join('; ') : String(v ?? '').trim(); };

pages.table = which => {
  if (Object.hasOwn(TABLES, which)) grid.at = which;
  const at = grid.at, T = TABLES[at], f = grid[at];
  const rows = [...db[at].values()], has = new Set(Object.keys(rows[0] || {})), all = T.all.filter(c => has.has(c));
  let saved = null; try { saved = JSON.parse(localStorage.getItem(`table-${at}`)); } catch { /* use the usual columns */ }
  let show = all.filter(c => c === T.name || (Array.isArray(saved) ? saved : T.show).includes(c));
  // Search looks in every column, shown or not.
  const everything = new Map(rows.map(r => [r.id, fold(all.map(c => cellText(r, c)).join(' '))]));

  view.innerHTML = `<div class="bar"><h1>Table</h1><div class="tabs">${Object.entries(TABLES).map(([k, t]) => `<a href="#/table/${k}" ${k === at ? 'aria-current="page"' : ''}>${t.label} <small>${db[k].size.toLocaleString()}</small></a>`).join('')}</div></div>
    <div class="tools"><input id="tq" type="search" value="${esc(f.text)}" placeholder="Search every column" aria-label="Search every column" autocomplete="off"><button class="btn" id="addrule">Add filter</button>
      <details class="pickcols"><summary class="btn">Columns</summary><div>${all.filter(c => c !== T.name).map(c => `<label class="tick"><input type="checkbox" value="${esc(c)}" ${show.includes(c) ? 'checked' : ''}>${esc(c)}</label>`).join('')}<button class="link" id="usual">Show the usual columns</button></div></details></div>
    <div id="rules"></div><p class="found"><span id="count" aria-live="polite"></span> <button class="link" id="clear" hidden>Clear search and filters</button></p>
    <div class="sheet" id="sheet" tabindex="0" role="region" aria-label="${T.label} table"><table><thead></thead><tbody></tbody></table></div>`;
  const sheet = $('#sheet'), body = sheet.querySelector('tbody'), top = sheet.querySelector('thead');
  let list = [], n = 0;

  const cell = (r, c) => {
    const t = cellText(r, c);
    if (c === T.name) return `<th scope="row"><a href="${T.link(r)}">${esc(t || 'No name')}</a></th>`;
    const pics = Array.isArray(r[c]) && r[c][0]?.url !== undefined ? images(r[c]) : null;
    if (pics) return `<td>${r[c].length ? `<span class="pics">${pics.slice(0, 3).map(p => `<img src="${safeUrl(p.url)}" alt="${esc(p.visible_name)}" loading="lazy">`).join('')}${esc(plural(r[c].length, 'file'))}</span>` : ''}</td>`;
    return `<td ${t.length > 34 ? `title="${esc(t.slice(0, 600))}"` : ''}>${esc(t.length > 200 ? t.slice(0, 200) + '…' : t)}</td>`;
  };
  const more = () => { body.insertAdjacentHTML('beforeend', list.slice(n, n + 80).map(r => `<tr>${show.map(c => cell(r, c)).join('')}</tr>`).join('')); n += 80; };
  sheet.onscroll = () => { if (n < list.length && sheet.scrollTop + sheet.clientHeight > sheet.scrollHeight - 800) more(); };
  const live = () => f.rules.filter(r => NO_VALUE.has(r.test) || r.value.trim());

  const draw = () => {
    const words = fold(f.text).split(/\s+/).filter(Boolean), rules = live();
    list = rows.filter(r => words.every(w => everything.get(r.id).includes(w)) && rules.every(u => TESTS[u.test][1](cellText(r, u.field), u.value.trim())));
    const way = f.down ? -1 : 1, by = new Map(list.map(r => [r.id, cellText(r, f.sort)])), order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    list.sort((a, b) => { const x = by.get(a.id), y = by.get(b.id); return !x - !y || way * order.compare(x, y); }); // blanks stay at the end
    top.innerHTML = `<tr>${show.map(c => `<th scope="col" ${c === f.sort ? `aria-sort="${f.down ? 'descending' : 'ascending'}"` : ''}><button data-sort="${esc(c)}">${esc(c)}<i aria-hidden="true">${c === f.sort ? (f.down ? '▼' : '▲') : ''}</i></button></th>`).join('')}</tr>`;
    body.innerHTML = ''; n = 0; sheet.scrollTop = 0;
    if (list.length) more(); else body.innerHTML = `<tr><td class="none" colspan="${show.length}">Nothing matches. Try fewer letters, or remove a filter.</td></tr>`;
    $('#count').textContent = list.length === rows.length ? `${plural(rows.length, T.one, T.many)}` : `${list.length.toLocaleString()} of ${plural(rows.length, T.one, T.many)}`;
    $('#clear').hidden = !words.length && !f.rules.length;
  };
  const drawRules = focus => {
    $('#rules').innerHTML = f.rules.map((u, i) => {
      const values = [...new Set(rows.map(r => cellText(r, u.field)))].filter(v => v && v.length < 60).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), tests = Object.entries(TESTS).filter(([k]) => NUMBERS.has(u.field) || (k !== 'from' && k !== 'to'));
      return `<div class="rule" data-i="${i}"><select data-k="field" aria-label="Column">${all.map(c => `<option ${c === u.field ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <select data-k="test" aria-label="Condition">${tests.map(([k, [t]]) => `<option value="${k}" ${k === u.test ? 'selected' : ''}>${t}</option>`).join('')}</select>
        ${NO_VALUE.has(u.test) ? '<span></span>' : `<input data-k="value" aria-label="Value" value="${esc(u.value)}" placeholder="Type or choose" list="rv${i}" autocomplete="off"><datalist id="rv${i}">${values.length <= 400 ? values.map(v => `<option value="${esc(v)}">`).join('') : ''}</datalist>`}
        <button class="icon" data-drop aria-label="Remove this filter"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
    }).join('');
    if (focus) $('#rules .rule:last-child select')?.focus();
  };
  $('#rules').oninput = e => {
    const u = f.rules[e.target.closest('.rule').dataset.i], k = e.target.dataset.k;
    u[k] = e.target.value;
    if (k === 'field') { u.value = ''; u.test = NUMBERS.has(u.field) ? 'is' : 'has'; }
    if (k !== 'value') drawRules();
    draw();
  };
  $('#rules').onclick = e => { const b = e.target.closest('[data-drop]'); if (b) { f.rules.splice(b.closest('.rule').dataset.i, 1); drawRules(); draw(); } };
  $('#addrule').onclick = () => { f.rules.push(at === 'people' ? { field: 'Last Name', test: 'has', value: '' } : { field: 'Census Year', test: 'is', value: '' }); drawRules(true); draw(); };
  $('#clear').onclick = () => { f.text = ''; f.rules = []; $('#tq').value = ''; drawRules(); draw(); $('#tq').focus(); };
  $('#tq').oninput = e => { f.text = e.target.value; draw(); };
  top.onclick = e => {
    const c = e.target.closest('[data-sort]')?.dataset.sort;
    if (!c) return;
    f.down = f.sort === c && !f.down; f.sort = c; draw();
    [...top.querySelectorAll('button')].find(b => b.dataset.sort === c).focus();
  };
  const setColumns = l => { show = all.filter(c => c === T.name || l.includes(c)); const x = sheet.scrollLeft; draw(); sheet.scrollLeft = x; };
  const boxes = [...view.querySelectorAll('.pickcols input')];
  view.querySelector('.pickcols').onchange = () => { const l = boxes.filter(b => b.checked).map(b => b.value); localStorage.setItem(`table-${at}`, JSON.stringify(l)); setColumns(l); };
  $('#usual').onclick = () => { localStorage.removeItem(`table-${at}`); boxes.forEach(b => { b.checked = T.show.includes(b.value); }); setColumns(T.show); };
  drawRules(); draw();
};
document.addEventListener('pointerdown', e => { const d = $('.pickcols[open]'); if (d && !d.contains(e.target)) d.open = false; });
document.addEventListener('keydown', e => { const d = e.key === 'Escape' && $('.pickcols[open]'); if (d) { d.open = false; d.querySelector('summary').focus(); } });
