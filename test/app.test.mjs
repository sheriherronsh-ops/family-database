import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fakeBaserow, KEY } from './fake-baserow.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
import { serve } from './serve.mjs';
let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser.close());
const PASS = 'three odd words';

async function visit(site, hash = '') {
  const page = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
  page.setDefaultTimeout(5000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await site.db.attach(page); await page.goto(site.url + hash);
  return { page, errors };
}
const enter = async (page, name = 'Ada', pass = PASS) => { await page.fill('#name', name); await page.fill('#pass', pass); await page.click('.start .btn'); };
const fresh = async (page, pass = PASS) => { await page.fill('#new1', pass); await page.fill('#new2', pass); };
const reload = page => page.reload();
async function start({ home = true } = {}) {
  const site = await serve(), { db } = site, { page, errors } = await visit(site);
  if (home) {
    await page.fill('#name', 'Ada'); await fresh(page); await page.fill('#key', KEY); await page.click('text=Set up and open');
    await page.fill('#me', 'ada'); await page.keyboard.press('Enter');
    await page.waitForSelector('.hello');
  }
  const go = async h => { await page.evaluate(h => { location.hash = h; }, h); await page.waitForTimeout(50); };
  return { site, db, page, go, errors, toast: () => page.textContent('#toast span'), saved: () => page.waitForFunction(() => !document.querySelector('#dlg').open) };
}
async function invited(o, name, role) {
  const { page } = o;
  await page.click('#settings'); await page.click('#who'); await page.fill('[name=who]', name); await page.selectOption('[name=role]', role); await page.click('[data-save]');
  const link = await page.inputValue('#invite'); await page.click('footer [data-close]');
  const v = await visit({ url: link, db: o.db }); await fresh(v.page, name + ' long password'); await v.page.click('.start .btn'); await v.page.click('text=Skip this'); await v.page.waitForSelector('.hello');
  return { ...v, link };
}
const call = (page, method, path, body) => page.evaluate(async ([method, path, body]) => { const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); return [r.status, await r.text()]; }, [method, path, body]);

test('the owner sets up once, then signs in anywhere; the key never reaches the browser', async () => {
  const { page, site } = await start({ home: false });
  await page.fill('#name', 'Ada'); await fresh(page, 'short'); await page.fill('#key', KEY); await page.click('.start .btn'); await page.waitForSelector('text=at least 10');
  await fresh(page); await page.fill('#key', 'not-the-key'); await page.click('.start .btn'); await page.waitForSelector('text=did not accept that key');
  await page.fill('#key', KEY); await page.click('.start .btn'); await page.waitForSelector('text=Who are you?');
  assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }) + document.cookie), '{}');
  assert.ok(!site.sent.some(s => s.includes(KEY))); assert.ok(site.sent.length > 5);
  const { page: phone } = await visit(site);
  await enter(phone, 'Ada', 'wrong password'); await phone.waitForSelector('text=not right');
  await enter(phone, ' ADA '); await phone.waitForSelector('text=Who are you?');
  assert.ok(!JSON.stringify(site.all('SELECT * FROM users')).includes(PASS));
});

test('someone who may only look cannot change anything, even by hand', async () => {
  const o = await start(), { page, link, errors } = await invited(o, 'cousin kit', 'viewer');
  await page.evaluate(h => { location.hash = h; }, `#/person/${o.db.id.tom}`); await page.waitForSelector('.person');
  for (const s of ['#add-person', '[data-act=edit]', '[data-act=relative]', 'section.quiet']) assert.equal(await page.locator(s).first().isVisible(), false, s);
  assert.equal((await call(page, 'PATCH', `/api/baserow/database/rows/table/10/batch/`, { items: [] }))[0], 403);
  assert.equal((await call(page, 'DELETE', `/api/baserow/database/rows/table/10/${o.db.id.tom}/`))[0], 403);
  for (const [m, p] of [['GET', '/api/people'], ['POST', '/api/key'], ['POST', '/api/people']]) assert.equal((await call(page, m, p, m === 'POST' ? {} : undefined))[0], 403, p);
  await page.click('#settings'); assert.equal(await page.locator('#dlg #newkey, #dlg #who').count(), 0);
  assert.equal(o.db.log.length, 0);
  const again = await visit({ url: link, db: o.db }); await again.page.waitForSelector('text=This link does not work');
  assert.deepEqual(errors, []);
});

test('an editor can save; removing them signs them out', async () => {
  const o = await start(), { page } = await invited(o, 'Ned', 'editor');
  await page.evaluate(h => { location.hash = h; }, `#/person/${o.db.id.tom}`); await page.click('[data-act=edit]'); await page.fill('[name=Vocation]', 'Miller'); await page.click('[data-save]'); await page.waitForFunction(() => !document.querySelector('#dlg').open);
  assert.equal(o.db.people.get(o.db.id.tom).Vocation, 'Miller');
  await o.page.click('#settings'); await o.page.click('#who'); await o.page.click('.logins [data-remove]'); await o.page.click('[data-save]'); await o.page.waitForSelector('text=Ned was removed');
  assert.equal((await call(page, 'GET', '/api/baserow/database/rows/table/10/'))[0], 401);
  await page.reload(); await enter(page, 'Ned', 'Ned long password'); await page.waitForSelector('text=not right');
});

test('only the family tables and known requests are passed on', async () => {
  const { page, site } = await start();
  for (const p of ['/api/baserow/database/rows/table/1/', '/api/baserow/database/tables/all-tables/', '/api/baserow/database/fields/table/10/', '/api/baserow/database/rows/table/10/..%2f1/', '/api/nothing']) assert.equal((await call(page, 'GET', p))[0], 404, p);
  const { page: stranger } = await visit(site);
  assert.equal((await call(stranger, 'GET', '/api/baserow/database/rows/table/10/'))[0], 401);
  assert.equal((await fetch(`${site.url}/api/sign-out`, { method: 'POST', headers: { Origin: 'https://elsewhere.example' } })).status, 403);
  const codes = []; for (let i = 0; i < 21; i++) codes.push((await call(stranger, 'POST', '/api/sign-in', { name: 'Ada', proof: 'a'.repeat(64) }))[0]);
  assert.equal(codes.at(0), 400); assert.equal(codes.at(-1), 429);
});

test('a stranger with their own Baserow key cannot take over; the owner can get back in', async () => {
  const { page, site } = await start(), { page: other } = await visit(site);
  await other.click('#forgot'); await other.fill('#name', 'Mallory'); await fresh(other); await other.fill('#key', 'strangerkey1'); await other.click('.start .btn'); await other.waitForSelector('text=cannot see this family');
  await other.fill('#name', 'Ada'); await fresh(other, 'a brand new one'); await other.fill('#key', KEY); await other.click('.start .btn'); await other.waitForSelector('text=Who are you?');
  assert.equal((await call(page, 'GET', '/api/people'))[0], 401);
  assert.equal(site.all('SELECT * FROM users').length, 1);
});

test('settings replace the key, change the password and sign out', async () => {
  const { page, site, saved } = await start(), key = () => site.all("SELECT value FROM settings WHERE name = 'key'")[0].value;
  await page.click('#settings'); await page.click('#newkey'); await page.fill('#dlg #key', 'bad-key-here'); await page.click('[data-save]'); await page.waitForSelector('#dlg >> text=did not accept'); assert.equal(key(), KEY);
  await page.fill('#dlg #key', KEY); await page.click('[data-save]'); await saved();
  await page.click('#settings'); await page.click('#newpass'); await page.fill('#dlg #pass', 'nope'); await fresh(page, 'another long one'); await page.click('[data-save]'); await page.waitForSelector('#dlg >> text=current password is not right');
  await page.fill('#dlg #pass', PASS); await page.click('[data-save]'); await saved();
  await page.click('#settings'); await page.click('#out'); await page.waitForSelector('#pass'); await enter(page); await page.waitForSelector('text=not right');
  await enter(page, 'Ada', 'another long one'); await page.waitForSelector('text=Who are you?');
});

test('relationships are named from the home person', async () => {
  const { page, go, db, errors } = await start();
  const want = { tom: 'Ada’s father', may: 'Ada’s grandmother', ned: 'Ada’s uncle', kit: 'Ada’s 1st cousin' };
  for (const [k, v] of Object.entries(want)) { await go(`#/person/${db.id[k]}`); assert.equal(await page.textContent('.tags span'), v); }
  assert.deepEqual(errors, []);
});

test('text from the database cannot run as code', async () => {
  const { page, go, db } = await start();
  await go(`#/person/${db.id.tom}`);
  assert.match(await page.textContent('.story'), /<img src=x/);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  assert.equal(await page.getAttribute('.story a', 'href'), 'https://example.org/bees');
});

test('editing sends only what changed, keeps names, titles and ages in step, and can be undone', async () => {
  const { page, go, db, saved } = await start();
  await go(`#/person/${db.id.tom}`); await page.click('[data-act=edit]');
  await page.fill('[name="Date Born"]', '4 May 1919'); await page.click('[data-save]'); await saved();
  const tom = db.people.get(db.id.tom);
  assert.equal(tom.Name, 'Tom Marsh (b. 1919)'); assert.equal(tom['Birth Year'], '1919');
  assert.equal(db.census.get(db.id.c2)['Census Record'], '1930 - Tom Marsh (b. 1919)'); assert.equal(db.census.get(db.id.c2)['Age at Census'], '11');
  assert.deepEqual(Object.keys(db.log[0][3].items[0]).sort(), ['Birth Year', 'Date Born', 'Name', 'id']);
  await page.click('#toast button'); await page.waitForSelector('text=Change undone');
  assert.equal(tom.Name, 'Tom Marsh (b. 1920)'); assert.equal(db.census.get(db.id.c2)['Age at Census'], '10');
});

test('a change made in Baserow meanwhile is not silently overwritten', async () => {
  const { page, go, db, saved } = await start();
  await go(`#/person/${db.id.tom}`); await page.click('[data-act=edit]');
  db.put(db.P, db.id.tom, { Vocation: 'Beekeeper', Nickname: 'Tommy' });
  await page.fill('[name=Vocation]', 'Farmer'); await page.click('[data-save]');
  await page.waitForSelector('.problem:not([hidden])');
  assert.equal(db.people.get(db.id.tom).Vocation, 'Beekeeper');
  await page.click('text=Save mine anyway'); await saved();
  assert.equal(db.people.get(db.id.tom).Vocation, 'Farmer'); assert.equal(db.people.get(db.id.tom).Nickname, 'Tommy');
});

test('linking and unlinking write both people', async () => {
  const { page, go, db, saved } = await start();
  await go(`#/person/${db.id.ned}`); await page.click('.tier [data-field=Spouses]');
  await page.fill('#dlg input[type=search]', 'ivy'); await page.keyboard.press('Enter'); await page.click('[data-save]'); await saved();
  assert.deepEqual(db.people.get(db.id.ned).Spouses, [db.id.ivy]); assert.deepEqual(db.people.get(db.id.ivy).Spouses, [db.id.tom, db.id.ned]);
  await page.click('[data-act=unlink]'); await page.click('#dlg label:has-text("Ivy")'); await page.click('[data-save]'); await saved();
  assert.deepEqual(db.people.get(db.id.ned).Spouses, []); assert.deepEqual(db.people.get(db.id.ivy).Spouses, [db.id.tom]);
});

test('a link that would make someone their own ancestor is refused', async () => {
  const { page, go, db } = await start();
  await go(`#/person/${db.id.gus}`); await page.click('[data-field=Parents]');
  await page.fill('#dlg input[type=search]', 'ada'); await page.keyboard.press('Enter'); await page.click('[data-save]');
  await page.waitForSelector('.problem:not([hidden])');
  assert.match(await page.textContent('.problem'), /loop/); assert.equal(db.log.length, 0);
});

test('a new child is added to both parents, with tidy capitals', async () => {
  const { page, go, db, saved } = await start();
  await go(`#/person/${db.id.tom}`); await page.click('[data-field=Children]'); await page.click('#fresh');
  await page.fill('[name="First Name"]', 'ROSE ANN'); await page.fill('[name="Last Name"]', 'marsh'); await page.fill('[name="Date Born"]', 'About 1948');
  await page.click('[data-save]'); await saved();
  const [id, rose] = [...db.people].at(-1);
  assert.equal(rose.Name, 'Rose Ann Marsh (b. 1948)'); assert.deepEqual(rose.Parents, [db.id.tom, db.id.ivy]);
  assert.ok(db.people.get(db.id.tom).Children.includes(id) && db.people.get(db.id.ivy).Children.includes(id));
});

test('someone who looks like an existing person needs a second press', async () => {
  const { page, db, saved } = await start();
  await page.click('#add-person'); await page.fill('[name="First Name"]', 'Tom'); await page.fill('[name="Last Name"]', 'Marsh'); await page.fill('[name="Date Born"]', '1920');
  await page.click('[data-save]'); await page.waitForSelector('.problem:not([hidden])'); assert.equal(db.log.length, 0);
  await page.click('[data-save]'); await saved();
  assert.equal([...db.people.values()].at(-1).Name, 'Tom Marsh (b. 1920) #2');
});

test('census records can be added and edited', async () => {
  const { page, go, db, saved } = await start();
  await go(`#/person/${db.id.gus}`); await page.click('.strip button[data-year="1920"]');
  await page.fill('[name=State]', 'Ohio'); await page.click('[data-save]'); await saved();
  const [id, c] = [...db.census].at(-1);
  assert.equal(c['Census Record'], '1920 - Gus Marsh (b. 1890)'); assert.equal(c['Age at Census'], '30'); assert.equal(c['Age Is'], 'Calculated from birth year');
  assert.match(page.url(), new RegExp(`record/${id}$`));
  await page.click('[data-act=edit]'); await page.fill('[name="Age at Census"]', '29'); await page.fill('[data-people=Cohabitators] input', 'may'); await page.keyboard.press('Enter'); await page.click('[data-save]'); await saved();
  assert.equal(c['Age Is'], 'Recorded in census'); assert.deepEqual(c.Cohabitators, [db.id.may]);
});

test('photos are added beside existing ones and can be removed', async () => {
  const { page, go, db } = await start();
  await go(`#/person/${db.id.tom}`);
  db.put(db.P, db.id.tom, { Photos: [{ name: 'old.png', visible_name: 'Old' }] });
  const [pick] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-act=upload]')]);
  await pick.setFiles({ name: 'new.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  await page.waitForSelector('text=1 picture added');
  assert.deepEqual(db.people.get(db.id.tom).Photos.map(f => f.visible_name), ['Old', 'new.png']);
  await page.click('[data-act=photo][data-i="1"]'); await page.click('[data-remove]'); await page.waitForSelector('text=Picture removed');
  assert.deepEqual(db.people.get(db.id.tom).Photos.map(f => f.visible_name), ['Old']);
});

test('people with census records cannot be deleted by accident', async () => {
  const { page, go, db, saved } = await start();
  await go(`#/person/${db.id.tom}`); await page.click('[data-act=delete]');
  await page.waitForSelector('text=census records first'); assert.ok(db.people.has(db.id.tom));
  await go(`#/person/${db.id.kit}`); await page.click('[data-act=delete]'); await page.click('[data-save]'); await saved();
  assert.ok(!db.people.has(db.id.kit));
});

test('failed saves say so and keep what was typed', async () => {
  const { page, go, db } = await start();
  await go(`#/person/${db.id.tom}`); await page.click('[data-act=edit]'); await page.fill('[name=Vocation]', 'Farmer');
  for (const [f, text] of [['drop', /connection dropped/], [{ status: 401, error: 'ERROR_NO_PERMISSION_TO_TABLE' }, /not allowed to change/], [{ status: 500 }, /having trouble/]]) {
    db.fail(f); await page.click('[data-save]'); await page.waitForSelector('.problem:not([hidden])');
    assert.match(await page.textContent('.problem'), text); assert.equal(await page.inputValue('[name=Vocation]'), 'Farmer');
  }
  await page.keyboard.press('Escape'); assert.ok(await page.evaluate(() => document.querySelector('#dlg').open), 'asks before discarding');
  await page.keyboard.press('Escape'); assert.ok(!await page.evaluate(() => document.querySelector('#dlg').open));
});

test('a stepchild in the census is pointed out beside the parents', async () => {
  const { page, go, db } = await start();
  db.put(db.C, db.id.c2, { 'Relation to Head': 'Stepson' });
  await page.reload(); await page.waitForSelector('.hello'); await go(`#/person/${db.id.tom}`);
  assert.match(await page.textContent('.tier .hint'), /1930 census lists Tom as a stepson/);
});

const inTree = (page, f, arg) => page.evaluate(`(${f})(document.querySelector('#tree').shadowRoot, ${JSON.stringify(arg)})`);
test('the tree opens from the menu, follows edits and leaves cleanly', async () => {
  const { page, db, errors, saved } = await start();
  await page.click('#top nav >> text=Tree'); await page.waitForSelector('#tree .card');
  assert.match(await inTree(page, r => r.querySelector('.card.me b').textContent), /Ada Marsh/);
  await page.click(`#tree .card[data-id="${db.id.tom}"]`);
  assert.match(await inTree(page, r => r.querySelector('#side').textContent), /Ada’s father/);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  await page.click('#tree [data-edit]'); await page.fill('[name="Last Name"]', 'Marshall'); await page.click('[data-save]'); await saved();
  assert.match(await inTree(page, (r, id) => r.querySelector(`.card[data-id="${id}"] b`).textContent, db.id.tom), /Tom Marshall/);
  for (const m of ['family', 'fan']) { await page.click(`#tree [data-mode=${m}]`); assert.ok(await inTree(page, r => r.querySelectorAll('[data-id]').length > 3)); }
  await page.click('#tree #facts'); assert.match(await inTree(page, r => r.querySelector('#side').textContent), /4 recorded ancestors of Ada/);
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#tree #save')]); assert.match(file.suggestedFilename(), /Ada Marsh family tree\.png/);
  await page.fill('#q', 'gus'); await page.keyboard.press('Enter'); assert.match(await inTree(page, r => r.querySelector('#side h2').textContent), /Gus/);
  await page.click('#top nav >> text=People'); await page.waitForSelector('#list'); assert.ok(!await page.isVisible('#tree'));
  await page.goBack(); await page.waitForSelector('#tree', { state: 'visible' }); assert.equal(await page.locator('#list').count(), 0); assert.deepEqual(errors, []);
});

test('an uncertain parent is dashed in the tree, noted in Baserow, and can be confirmed', async () => {
  const { page, go, db, saved } = await start();
  const mark = async v => { await go(`#/person/${db.id.tom}`); await page.click('[data-act=doubt]'); await page.selectOption(`[name=p${db.id.gus}]`, v); await page.click('[data-save]'); await saved(); };
  await mark('unproven'); assert.equal(db.people.get(db.id.tom)['Needs Checking'], 'Unproven parent: Gus Marsh (b. 1890)');
  await go(`#/person/${db.id.gus}`); assert.match(await page.textContent('.tags span'), /not certain/);
  await go('#/tree'); assert.equal(await inTree(page, r => r.querySelectorAll('#lines path.q').length), 1);
  await mark(''); assert.equal(db.people.get(db.id.tom)['Needs Checking'], '');
  db.put(db.C, db.id.c2, { 'Relation to Head': 'Stepson' }); await page.reload(); await page.waitForSelector('.person');
  await go(`#/person/${db.id.tom}`); assert.match(await page.textContent('.tier .kin'), /May be a step-parent/);
  await mark(''); assert.equal(db.people.get(db.id.tom)['Needs Checking'], 'Confirmed parent: Gus Marsh (b. 1890)');
  assert.equal(await page.locator('.tier .hint').count(), 0);
});

test('the table shows both tables, and searches, filters and sorts them', async () => {
  const { page, go, db, errors } = await start();
  await page.click('[data-nav=table]'); await page.waitForSelector('.sheet');
  const names = () => page.locator('.sheet tbody th').allTextContents(), count = () => page.textContent('#count');
  assert.equal(await count(), '7 people');
  await page.fill('#tq', 'alder'); assert.deepEqual(await names(), ['Tom Marsh (b. 1920)']);
  await page.fill('#tq', ''); await page.click('#addrule'); await page.fill('.rule input', 'marsh'); assert.equal(await count(), '5 of 7 people');
  await page.click('#addrule'); await page.selectOption('.rule:last-child [data-k=field]', 'Birth Year'); await page.selectOption('.rule:last-child [data-k=test]', 'from'); await page.fill('.rule:last-child input', '1925');
  await page.click('[data-sort="Date Born"]'); assert.deepEqual(await names(), ['Ned Marsh (b. 1925)', 'Ada Marsh (b. 1950)', 'Kit Marsh (b. 1952)']);
  await page.click('[data-sort="Date Born"]'); assert.equal((await names())[0], 'Kit Marsh (b. 1952)');
  await page.selectOption('.rule:last-child [data-k=field]', 'Date Died'); await page.selectOption('.rule:last-child [data-k=test]', 'empty'); assert.equal(await count(), '2 of 7 people');
  await page.click('.sheet tbody a'); await page.waitForSelector('.person'); await page.goBack(); await page.waitForSelector('.sheet'); assert.equal(await count(), '2 of 7 people');
  await page.click('#clear'); assert.equal(await count(), '7 people'); assert.equal(await page.locator('.rule').count(), 0);
  await page.click('.pickcols summary'); await page.check('.pickcols [value=Biography]'); assert.ok((await page.textContent('.sheet tbody')).includes('<img src=x')); assert.equal(await page.evaluate(() => window.hacked), undefined);
  await go('#/table/census'); assert.equal(await count(), '3 census records'); await page.click('#addrule'); await page.fill('.rule input', '1940'); assert.equal((await names()).length, 1);
  await page.click('.sheet tbody a'); await page.waitForSelector(`text=1940`); assert.equal(db.log.length, 0); assert.deepEqual(errors, []);
});
