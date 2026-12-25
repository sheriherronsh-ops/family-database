// Small building blocks shared by every page.
const $ = s => document.querySelector(s);
const view = $('#view'), dlg = $('#dlg');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const linkify = s => esc(s).replace(/https?:\/\/[^\s<&]+(?:&#38;[^\s<&]+)*/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
const safeUrl = u => /^https:\/\//.test(u || '') ? esc(u) : '';
const images = l => (l || []).filter(f => f.is_image && safeUrl(f.url));
const sex = p => p.Gender === 'Male' ? 'm' : p.Gender === 'Female' ? 'f' : 'u';

function face(p, big = '') {
  const pic = images(p.Photos)[0];
  const letters = [p['First Name'], p['Last Name']].map(s => (s || '').replace(/[^\p{L}]/gu, '')[0] || '').join('') || '?';
  return `<span class="face ${sex(p)} ${big}">${pic ? `<img src="${safeUrl(pic.url)}" alt="" loading="lazy">` : esc(letters)}</span>`;
}
function card(p, extra = '') {
  return `<a class="card" href="#/person/${p.id}">${face(p)}<span><b>${esc(plainName(p))}</b><small>${esc(lifespan(p))}</small>${extra ? `<small class="kin">${esc(extra)}</small>` : ''}</span></a>`;
}

let toastTimer;
function toast(text, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(text)}</span>${undo ? '<button>Undo</button>' : ''}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, undo ? 12000 : 5000);
  if (undo) t.querySelector('button').onclick = async e => {
    e.target.disabled = true;
    try { await commit(undo); render(); toast('Change undone'); }
    catch (x) { toast(x instanceof Conflict ? 'This was changed again since, so it was not undone.' : x.message); }
  };
}
const done = (undo, text = 'Saved to Baserow') => { render(); toast(undo.length ? text : 'Nothing had changed', undo.length ? undo : null); };

// Opens a form. onSave gets the form's values and returns when saved; an error keeps the form open with its text.
function openForm({ title, body, save = 'Save', danger = false, onSave, setup }) {
  if (dlg.open) dlg.close();
  dlg.innerHTML = `<form method="dialog" novalidate><header><h2>${esc(title)}</h2><button type="button" class="icon" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>
    <div class="fields">${body}</div>
    <footer><p class="problem" role="alert" hidden></p><button type="button" class="btn" data-close>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-save>${esc(save)}</button></footer></form>`;
  const form = dlg.querySelector('form'), problem = dlg.querySelector('.problem'), button = dlg.querySelector('[data-save]');
  let dirty = false, busy = false, force = false, asked = false;
  const say = t => { problem.textContent = t; problem.hidden = !t; };
  form.addEventListener('input', () => { dirty = true; asked = false; });
  const leave = () => {
    if (busy) return;
    if (dirty && !asked && !danger) { asked = true; say('Your changes are not saved. Press Cancel again to discard them.'); return; }
    dlg.close();
  };
  dlg.oncancel = e => { e.preventDefault(); leave(); };
  dlg.querySelectorAll('[data-close]').forEach(b => { b.onclick = leave; });
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    busy = true; button.disabled = true; button.textContent = danger ? 'Working…' : 'Saving…'; say('');
    try { await onSave(Object.fromEntries(new FormData(form)), { force, form }); dlg.close(); }
    catch (x) {
      if (x instanceof Conflict) { force = true; save = 'Save mine anyway'; say(`${x.fields.join(', ')} changed in Baserow since you opened this. Cancel to see the newer version, or save yours over it.`); dirty = false; }
      else { say(x.message); if (!(x instanceof ApiError || x instanceof Notice)) console.error(x); }
    } finally { busy = false; button.disabled = false; button.textContent = save; }
  };
  setup?.(form);
  dlg.showModal();
  form.querySelector('[autofocus]')?.focus();
}
class Notice extends Error {}

let fieldId = 0;
const field = (label, name, value = '', { wide = false, list, hint, type = 'text', focus = false } = {}) => {
  const id = `f${++fieldId}`;
  return `<div class="field ${wide ? 'wide' : ''}"><label for="${id}">${esc(label)}</label><input id="${id}" name="${esc(name)}" type="${type}" value="${esc(value)}" autocomplete="off" ${focus ? 'autofocus' : ''} ${list ? `list="${id}l"` : ''} ${hint ? `aria-describedby="${id}h"` : ''}>${list ? `<datalist id="${id}l">${list.map(v => `<option value="${esc(v)}">`).join('')}</datalist>` : ''}${hint ? `<small id="${id}h">${esc(hint)}</small>` : ''}</div>`;
};
const area = (label, name, value = '', rows = 3) => `<div class="field wide"><label for="f${++fieldId}">${esc(label)}</label><textarea id="f${fieldId}" name="${esc(name)}" rows="${rows}">${esc(value)}</textarea></div>`;
const choose = (label, name, value = '', options) => {
  const all = options.some(o => o[0] === value) ? options : [...options, [value, value]];
  return `<div class="field"><label for="f${++fieldId}">${esc(label)}</label><select id="f${fieldId}" name="${esc(name)}">${all.map(([v, t]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
};
const known = (table, f) => [...new Set([...db[table].values()].map(r => r[f]).filter(Boolean))].sort();

function search(text, limit = 30, skip = new Set()) {
  const words = fold(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return [...db.people.values()].filter(p => !skip.has(p.id) && words.every(w => p._key.includes(w)))
    .sort((a, b) => !kinOf(a) - !kinOf(b) || a.Name.localeCompare(b.Name)).slice(0, limit);
}

// Turns an input and a list box into a person finder with arrow keys.
function finder(input, box, onPick, { skip = () => new Set(), extra = () => '' } = {}) {
  let hits = [], at = 0;
  const shut = () => { box.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  const paint = () => {
    box.innerHTML = (hits.length ? hits.map((p, i) => `<button type="button" role="option" aria-selected="${i === at}" class="hit" data-id="${p.id}">${face(p)}<span><b>${esc(plainName(p))}</b><small>${esc([lifespan(p), kinOf(p)].filter(Boolean).join(', '))}</small></span></button>`).join('') : '<p>No one by that name. Try fewer letters.</p>') + extra(input.value);
    box.hidden = false; input.setAttribute('aria-expanded', 'true');
  };
  const pick = id => { shut(); input.value = ''; onPick(person(id)); };
  input.addEventListener('input', () => { if (!input.value.trim()) return shut(); hits = search(input.value, 30, skip()); at = 0; paint(); });
  input.addEventListener('keydown', e => {
    if (box.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (hits[at]) pick(hits[at].id); }
    else if (hits.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; paint(); box.children[at].scrollIntoView({ block: 'nearest' }); }
  });
  box.addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) pick(+b.dataset.id); });
  document.addEventListener('pointerdown', e => { if (!box.contains(e.target) && e.target !== input) shut(); });
}

// A field holding one or more people, shown as removable chips.
function peopleField(label, name, people, { single = false, hint = '' } = {}) {
  const id = `f${++fieldId}`;
  return `<div class="field wide people" data-people="${esc(name)}" data-single="${single ? 1 : ''}"><label for="${id}">${esc(label)}</label><div class="chips">${people.map(chip).join('')}</div>
    <div class="finder"><input id="${id}" type="search" placeholder="Type a name" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="${id}b"><div id="${id}b" class="hits" role="listbox" hidden></div></div>${hint ? `<small>${esc(hint)}</small>` : ''}</div>`;
}
const chip = p => `<span class="chip" data-id="${p.id}">${esc(p.Name)}<button type="button" aria-label="Remove ${esc(p.Name)}">×</button></span>`;
function wirePeople(form) {
  form.querySelectorAll('[data-people]').forEach(el => {
    const chips = el.querySelector('.chips'), changed = () => el.dispatchEvent(new Event('input', { bubbles: true }));
    finder(el.querySelector('input'), el.querySelector('.hits'), p => {
      if (el.dataset.single) chips.innerHTML = '';
      chips.insertAdjacentHTML('beforeend', chip(p)); changed();
    }, { skip: () => new Set(el.dataset.single ? [] : chosen(form, el.dataset.people)) });
    chips.addEventListener('click', e => { if (e.target.matches('button')) { e.target.parentNode.remove(); changed(); } });
  });
}
const chosen = (form, name) => [...form.querySelectorAll(`[data-people="${name}"] .chip`)].map(c => +c.dataset.id);
