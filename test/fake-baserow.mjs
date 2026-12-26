// A stand-in for Baserow holding an invented family, so tests never touch real records.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const KEY = 'practicekey123';
export const P = 10; const C = 20;
const PEOPLE = ['Name', 'First Name', 'Last Name', 'Date Born', 'Birth Year', 'Birthplace', 'Gender', 'Race', 'Vocation', 'Parents', 'Spouses', 'Other Relatives', 'Biography', 'Date Died', 'Place Died', 'Suffix', 'Nickname', 'Possibly Living', 'Needs Checking', 'Name Notes', 'Name in Original Tree', 'Tree ID', 'Children', 'Census Records', 'Photos'];
const CENSUS = ['Census Record', 'Person', 'Head of Household', 'Cohabitators', 'Census Year', 'Age at Census', 'Age Is', 'Relation to Head', 'Marital Status', 'State', 'County', 'District', 'Town/City', 'Vocation', 'Race', 'Source', 'Needs Checking', 'Census Image'];
const LINK = { Parents: P, Spouses: P, 'Other Relatives': P, Children: P, 'Census Records': C, Person: P, 'Head of Household': P, Cohabitators: P };
const LIST = new Set([...Object.keys(LINK), 'Photos', 'Census Image']);

export function fakeBaserow() {
  const t = { [P]: new Map(), [C]: new Map() }, log = [];
  let next = 1, failNext = null;
  const put = (table, id, values) => {
    const row = t[table].get(id) || Object.fromEntries((table === P ? PEOPLE : CENSUS).map(f => [f, LIST.has(f) ? [] : '']));
    for (const [k, v] of Object.entries(values)) {
      if (!(k in row)) throw new Error(`Unknown field ${k}`);
      if (k in LINK && v.some(x => !Number.isInteger(x))) throw new Error(`Bad link in ${k}`);
      if (!LIST.has(k) && typeof v !== 'string') throw new Error(`Not text: ${k}`);
      row[k] = v;
    }
    t[table].set(id, row);
    return id;
  };
  const out = (table, id) => {
    const r = { id, order: `${id}.0`, ...t[table].get(id) };
    for (const f of Object.keys(LINK)) if (f in r) r[f] = r[f].filter(x => t[LINK[f]].has(x)).map(x => ({ id: x, value: t[LINK[f]].get(x)[LINK[f] === P ? 'Name' : 'Census Record'] }));
    if (table === P) r['Census Records'] = [...t[C]].filter(([, c]) => c.Person.includes(id)).map(([i, c]) => ({ id: i, value: c['Census Record'] }));
    for (const f of ['Photos', 'Census Image']) if (f in r) r[f] = r[f].map(x => ({ ...x, url: `https://files.example/${x.name}`, is_image: true }));
    return r;
  };
  const person = (first, last, born, died, gender, more = {}) => put(P, next++, { Name: `${first} ${last} (b. ${born})`, 'First Name': first, 'Last Name': last, 'Date Born': String(born), 'Birth Year': String(born), 'Date Died': died ? String(died) : '', Gender: gender, ...more });
  const join = (kid, ...parents) => { put(P, kid, { Parents: parents }); for (const p of parents) put(P, p, { Children: [...t[P].get(p).Children, kid] }); };
  const wed = (a, b) => { put(P, a, { Spouses: [b] }); put(P, b, { Spouses: [a] }); };
  const id = {};
  id.ada = person('Ada', 'Marsh', 1950, 0, 'Female', { 'Possibly Living': 'Yes' });
  id.tom = person('Tom', 'Marsh', 1920, 1990, 'Male', { Biography: 'Kept bees. <img src=x onerror=window.hacked=1> See https://example.org/bees', Birthplace: 'Alder, Ohio' });
  id.ivy = person('Ivy', 'Cole', 1922, 1999, 'Female');
  id.gus = person('Gus', 'Marsh', 1890, 1960, 'Male', { 'Needs Checking': 'Other birth dates in tree: 1889' });
  id.may = person('May', 'Finch', 1893, 1970, 'Female');
  id.ned = person('Ned', 'Marsh', 1925, 1980, 'Male');
  id.kit = person('Kit', 'Marsh', 1952, 0, 'Female');
  join(id.ada, id.tom, id.ivy); join(id.tom, id.gus, id.may); join(id.ned, id.gus, id.may); join(id.kit, id.ned);
  wed(id.tom, id.ivy); wed(id.gus, id.may);
  const count = (year, p, head, role) => put(C, next++, { 'Census Record': `${year} - ${t[P].get(p).Name}`, Person: [p], 'Head of Household': head === p ? [] : [head], 'Census Year': String(year), 'Age at Census': String(year - t[P].get(p)['Birth Year']), 'Age Is': 'Calculated from birth year', 'Relation to Head': role, State: 'Ohio', County: 'Alder' });
  id.c1 = count(1930, id.gus, id.gus, 'Head'); id.c2 = count(1930, id.tom, id.gus, 'Son'); id.c3 = count(1940, id.tom, id.gus, 'Son');

  const reply = (route, status, body) => route.fulfill({ status, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });
  const handle = async route => {
    const q = route.request(), u = new URL(q.url()), m = q.method(), path = u.pathname.replace('/api', '');
    if (m === 'OPTIONS') return reply(route, 200);
    if (q.headers().authorization === 'Token strangerkey1') return reply(route, 200, [{ id: 99, name: 'People', database_id: 9 }, { id: 98, name: 'Census Records', database_id: 9 }]);
    if (q.headers().authorization !== `Token ${KEY}`) return reply(route, 401, { error: 'ERROR_TOKEN_DOES_NOT_EXIST' });
    if (failNext && m !== 'GET') { const f = failNext; failNext = null; return f === 'drop' ? route.abort() : reply(route, f.status, { error: f.error }); }
    if (path === '/database/tables/all-tables/') return reply(route, 200, [{ id: 1, name: 'People', database_id: 1 }, { id: P, name: 'People', database_id: 2 }, { id: C, name: 'Census Records', database_id: 2 }]);
    if (path === '/user-files/upload-file/') { log.push('UPLOAD'); return reply(route, 200, { name: `up${next++}.png` }); }
    const [, table, rest] = /^\/database\/rows\/table\/(\d+)\/(.*)$/.exec(path) || [];
    if (!t[table]) return reply(route, 404, { error: 'ERROR_TABLE_DOES_NOT_EXIST' });
    const rowId = parseInt(rest, 10), body = m === 'POST' || m === 'PATCH' ? q.postDataJSON() : null;
    if (m !== 'GET') log.push([m, +table, rest, body]);
    try {
      if (m === 'GET' && !rest) {
        const size = +u.searchParams.get('size'), page = +u.searchParams.get('page'), all = [...t[table].keys()];
        return reply(route, 200, { count: all.length, results: all.slice((page - 1) * size, page * size).map(i => out(+table, i)) });
      }
      if (rest === 'batch/') return reply(route, 200, { items: body.items.map(({ id, ...v }) => out(+table, put(+table, id, v))) });
      if (m === 'POST') return reply(route, 200, out(+table, put(+table, next++, body)));
      if (!t[table].has(rowId)) return reply(route, 404, { error: 'ERROR_ROW_DOES_NOT_EXIST' });
      if (m === 'GET') return reply(route, 200, out(+table, rowId));
      if (m === 'DELETE') { t[table].delete(rowId); return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }); }
    } catch (e) { return reply(route, 400, { error: String(e) }); }
  };
  return { id, log, people: t[P], census: t[C], put, P, C, fail: f => { failNext = f; }, handle, attach: async page => { await page.route('https://files.example/**', r => r.fulfill({ contentType: 'image/png', body: PIXEL })); } };
}
