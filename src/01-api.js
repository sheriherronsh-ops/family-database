// Talks to Baserow. The key lives only in this browser's storage, never in this file.
const API = 'https://api.baserow.io/api';
const KEY = 'family-app.key';
const HOME = 'family-app.home';

class ApiError extends Error {
  constructor(message, status = 0, code = '') { super(message); this.status = status; this.code = code; }
}

const api = {
  key: '',
  tables: null, // { people, census, database }

  async call(path, { method = 'GET', body, tries = 4 } = {}) {
    const headers = { Authorization: `Token ${this.key}` };
    const isForm = body instanceof FormData;
    if (body && !isForm) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(API + path, { method, headers, body: isForm ? body : body && JSON.stringify(body) });
    } catch {
      // A read can be repeated safely. A write may have arrived, so say so instead of repeating it.
      if (method === 'GET' && tries > 1) { await wait(800); return this.call(path, { method, body, tries: tries - 1 }); }
      throw new ApiError(method === 'GET'
        ? 'Baserow could not be reached. Check your internet connection and try again.'
        : 'The connection dropped while saving. Press Refresh in Settings to see whether the change went through before trying again.');
    }
    if (res.status === 429 && tries > 1) {
      await wait(1000 * Math.min(+res.headers.get('Retry-After') || 2, 20));
      return this.call(path, { method, body, tries: tries - 1 });
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw explain(res.status, data, method);
    return data;
  },

  async findTables() {
    const all = await this.call('/database/tables/all-tables/');
    for (const people of all.filter(t => t.name === 'People')) {
      const census = all.find(t => t.name === 'Census Records' && t.database_id === people.database_id);
      if (census) { this.tables = { people: people.id, census: census.id, database: people.database_id }; return; }
    }
    throw new ApiError('That key works, but it cannot see a database with "People" and "Census Records" tables. In Baserow, check that the key belongs to the right workspace.');
  },

  path(table, rest = '') { return `/database/rows/table/${this.tables[table]}/${rest}?user_field_names=true`; },

  async all(table, onProgress) {
    const size = 200;
    const first = await this.call(`${this.path(table)}&size=${size}&page=1`);
    const pages = Math.ceil(first.count / size), out = [first.results];
    onProgress(first.results.length);
    let next = 2;
    const worker = async () => {
      while (next <= pages) {
        const n = next++;
        const r = await this.call(`${this.path(table)}&size=${size}&page=${n}`);
        out[n - 1] = r.results; onProgress(r.results.length);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    return out.flat();
  },
  row(table, id) { return this.call(this.path(table, `${id}/`)); },
  create(table, values) { return this.call(this.path(table), { method: 'POST', body: values }); },
  async patch(table, items) {
    const out = [];
    for (let i = 0; i < items.length; i += 200) {
      const r = await this.call(this.path(table, 'batch/'), { method: 'PATCH', body: { items: items.slice(i, i + 200) } });
      out.push(...r.items);
    }
    return out;
  },
  remove(table, id) { return this.call(`/database/rows/table/${this.tables[table]}/${id}/`, { method: 'DELETE' }); },
  upload(file) {
    const f = new FormData(); f.append('file', file, file.name);
    return this.call('/user-files/upload-file/', { method: 'POST', body: f });
  },
};

const wait = ms => new Promise(r => setTimeout(r, ms));

function explain(status, data, method) {
  const code = data?.error || '';
  const verb = { POST: 'add', PATCH: 'change', DELETE: 'delete' }[method] || 'read';
  if (status === 401 && /PERMISSION/.test(code)) return new ApiError(`Your Baserow key is not allowed to ${verb} records. You can allow it in Baserow under Settings, Database tokens.`, status, code);
  if (status === 401) return new ApiError('Baserow did not accept that key. Check that all of it was copied.', status, code || 'KEY');
  if (status === 403) return new ApiError(`Your Baserow key is not allowed to ${verb} records.`, status, code);
  if (status === 404) return new ApiError('That record is no longer in Baserow. It may have been deleted there.', status, code);
  if (/LIMIT/.test(code)) return new ApiError('Baserow says a plan limit was reached, so this was not saved.', status, code);
  if (status === 413 || code === 'ERROR_FILE_SIZE_TOO_LARGE') return new ApiError('That file is too large for Baserow.', status, code);
  if (status >= 500) return new ApiError('Baserow is having trouble right now. Try again in a minute.', status, code);
  return new ApiError(`Baserow would not accept this${code ? ` (${code})` : ''}.`, status, code);
}
