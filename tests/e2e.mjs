// End-to-end test against the Firebase Emulator Suite (auth + firestore + storage).
// Run: npm run build:emu && npm run test:e2e
// Uses the Playwright that is installed on the machine (require('playwright')); set PW_MODULE to override.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PW_MODULE || 'playwright');
const P = 'demo-plantcheck', FS = `http://127.0.0.1:8080/v1/projects/${P}/databases/(default)/documents`;
const OWNER = { Authorization: 'Bearer owner' };
const SHOTS = 'tests/screenshots'; mkdirSync(SHOTS, { recursive: true });
const results = [], pages = {};
const step = async (name, fn) => {
  try { await fn(); results.push(['PASS', name]); console.log('PASS', name); }
  catch (e) { results.push(['FAIL', name, e.message]); console.log('FAIL', name, '\n  ', e.message.split('\n')[0]); for (const [t, pg] of Object.entries(pages)) await pg.screenshot({ path: `${SHOTS}/fail-${results.length}-${t}.png` }).catch(() => { }); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function fsList(col) { const r = await fetch(`${FS}/${col}?pageSize=300`, { headers: OWNER }); const j = await r.json(); return j.documents || []; }
const val = (d, k) => { const f = d.fields?.[k]; return f && (f.stringValue ?? f.integerValue ?? f.booleanValue ?? f.timestampValue); };
async function waitFor(fn, ms = 10000) { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await sleep(250); } throw new Error('timeout waiting'); }

const server = spawn('npx', ['vite', 'preview', '--outDir', 'dist-emu', '--port', '4173', '--strictPort'], { stdio: 'ignore' });
const URL = 'http://127.0.0.1:4173/';
await waitFor(async () => { try { return (await fetch(URL)).ok; } catch { return false; } }, 20000);

const browser = await chromium.launch();
const errors = [];
const watch = (pg, tag) => { pg.on('pageerror', e => errors.push(tag + ': ' + e.message)); pg.on('console', m => { if (m.type() === 'error') console.log('  [console ' + tag + ']', m.text().slice(0, 300)); }); };

async function register(pg, name, email, pw = 'test1234') {
  await pg.goto(URL); await pg.waitForSelector('#lform');
  await pg.click('[data-act=authmode]');
  await pg.fill('#rname', name); await pg.fill('#remp', 'EMP-' + name.length); await pg.fill('#email', email); await pg.fill('#pw', pw);
  await pg.click('#lbtn');
  await pg.waitForSelector('.top h2', { timeout: 15000 });
}
async function login(pg, email, pw = 'test1234') {
  await pg.goto(URL); await pg.waitForSelector('#lform');
  await pg.fill('#email', email); await pg.fill('#pw', pw); await pg.click('#lbtn');
  await pg.waitForSelector('.top h2', { timeout: 15000 });
}

// Supervisor on a desktop browser
const supCtx = await browser.newContext({ viewport: { width: 1200, height: 920 } });
const sup = await supCtx.newPage(); watch(sup, 'sup'); pages.sup = sup;
// Inspector on an iPhone
const insCtx = await browser.newContext({ ...devices['iPhone 13'] });
const ins = await insCtx.newPage(); watch(ins, 'ins'); pages.ins = ins;

await step('login: wrong password is rejected with a message', async () => {
  await sup.goto(URL); await sup.waitForSelector('#lform');
  await sup.fill('#email', 'nobody@test.com'); await sup.fill('#pw', 'wrongpass'); await sup.click('#lbtn');
  await sup.waitForSelector('.toast.show'); const t = await sup.textContent('.toast');
  assert.match(t, /ไม่ถูกต้อง|ไม่พบ/);
});

await step('register supervisor account (Firebase Auth) and create profile in Firestore', async () => {
  await register(sup, 'Sara Supervisor', 'sara@test.com');
  const users = await waitFor(async () => (await fsList('users')).find(d => val(d, 'email') === 'sara@test.com'));
  assert.equal(val(users, 'role'), 'inspector');
});

await step('promote to supervisor (as an admin would in Firebase Console) and seed 8 areas', async () => {
  const u = (await fsList('users')).find(d => val(d, 'email') === 'sara@test.com');
  const r = await fetch(`http://127.0.0.1:8080/v1/${u.name}?updateMask.fieldPaths=role`, { method: 'PATCH', headers: { ...OWNER, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { role: { stringValue: 'supervisor' } } }) });
  assert.ok(r.ok, 'promote failed ' + r.status);
  await sup.waitForSelector('[data-act=seed]', { timeout: 10000 });
  await sup.click('[data-act=seed]');
  await sup.waitForSelector('.list .card[data-act=start]', { timeout: 10000 });
  await waitFor(async () => (await fsList('areas')).length === 8);
  await sup.screenshot({ path: `${SHOTS}/01-supervisor-home-desktop.png` });
});

await step('inspector registers on a phone and sees the 8 areas from Firestore', async () => {
  await register(ins, 'Ann Inspector', 'ann@test.com');
  await ins.waitForSelector('.list .card[data-act=start]');
  assert.equal(await ins.locator('.list .card[data-act=start]').count(), 8);
  await ins.screenshot({ path: `${SHOTS}/02-inspector-home-iphone.png` });
});

await step(`checklist: answers, defect note, photo upload (${process.env.PHOTO_BACKEND || 'storage'}), submit`, async () => {
  await ins.click('.list .card[data-arg=mix]');
  await ins.waitForSelector('#it0');
  await ins.click('[data-act=cmenu]'); await ins.click('[data-act=allpass]');
  await ins.click('#it1 .fail'); await ins.fill('#n1', 'ตาชั่ง SC-02 ใบสอบเทียบหมดอายุ');
  await ins.setInputFiles('#it1 input[type=file]', 'tests/fixtures/defect.jpg');
  await ins.waitForSelector('#it1 .thumb img:not([data-p])', { timeout: 15000 });
  const nat = await ins.$eval('#it1 .thumb img', i => i.complete && i.naturalWidth);
  assert.ok(nat > 0, 'uploaded thumbnail not rendered');
  await ins.screenshot({ path: `${SHOTS}/03-checklist-with-photo.png` });
  await ins.click('#sbtn');
  await ins.waitForSelector('.res h2', { timeout: 15000 });
  await ins.waitForFunction(() => document.querySelector('#syncpill')?.textContent.includes('แล้ว'), null, { timeout: 15000 });
  await ins.screenshot({ path: `${SHOTS}/04-result.png` });
});

await step('Firestore contains the inspection, the open issue and the photo object', async () => {
  const ins_ = await waitFor(async () => (await fsList('inspections'))[0]);
  assert.equal(val(ins_, 'areaId'), 'mix'); assert.equal(val(ins_, 'fail'), '1'); assert.equal(val(ins_, 'inspectorName'), 'Ann Inspector');
  const issues = await fsList('issues'); assert.equal(issues.length, 1); assert.equal(val(issues[0], 'status'), 'open');
  if (process.env.PHOTO_BACKEND === 'firestore') {
    assert.ok((await fsList('photos')).length >= 1, 'no photo document in Firestore');
  } else {
    const st = await fetch(`http://127.0.0.1:9199/v0/b/${P}.appspot.com/o?prefix=photos/`, { headers: OWNER }).then(r => r.json());
    assert.ok((st.items || []).length >= 1, 'no photo in Storage');
  }
  const drafts = await fsList('drafts'); assert.ok(!drafts.some(d => d.fields?.mix), 'draft not cleared');
});

await step('dashboard updates live on the supervisor screen (1/8, 1 defect)', async () => {
  await sup.click('[data-act=tab][data-arg=home]');
  await sup.waitForFunction(() => document.querySelector('.sum .ringwrap')?.textContent.includes('1/8'), null, { timeout: 10000 });
  const k = await sup.textContent('.kv'); assert.match(k, /ข้อบกพร่องวันนี้\s*1/);
});

await step('draft follows the user to another device', async () => {
  await ins.click('[data-act=tab][data-arg=home]');
  await ins.click('.list .card[data-arg=pack]'); await ins.waitForSelector('#it0');
  await ins.click('#it0 .pass'); await ins.click('#it2 .na');
  await sleep(1500); // debounce + sync
  await ins.click('[data-act=back]');
});

// A brand-new browser profile = another device with empty local storage/cache
const dev2Ctx = await browser.newContext({ ...devices['Pixel 7'] });
const dev2 = await dev2Ctx.newPage(); watch(dev2, 'dev2'); pages.dev2 = dev2;
await step('data persists after closing the app and logging in on a different device', async () => {
  await insCtx.close(); delete pages.ins;
  await login(dev2, 'ann@test.com');
  await dev2.waitForFunction(() => document.querySelector('.sum .ringwrap')?.textContent.includes('1/8'), null, { timeout: 10000 });
  await dev2.click('.list .card[data-arg=pack]'); await dev2.waitForSelector('#it0.pass');
  assert.ok(await dev2.$('#it2.na'), 'draft answer missing on second device');
  await dev2.click('[data-act=back]');
});

await step('history lists the inspection and the detail shows the defect photo', async () => {
  await dev2.click('[data-act=tab][data-arg=history]');
  await dev2.waitForSelector('#hlist .card');
  await dev2.click('#hlist .card');
  await dev2.waitForSelector('.dl .thumb img');
  await dev2.waitForFunction(() => { const i = document.querySelector('.dl .thumb img'); return i && !i.dataset.p && i.complete && i.naturalWidth > 100; }, null, { timeout: 10000 });
  await dev2.waitForSelector('.ist .pill');
  assert.match(await dev2.textContent('.ist'), /รอแก้ไข/);
  await dev2.screenshot({ path: `${SHOTS}/05-history-detail-other-device.png` });
  await dev2.click('#pn [data-act=close]');
});

await step('inspector cannot close issues (no button; rules also block it)', async () => {
  await dev2.click('[data-act=tab][data-arg=alerts]');
  await dev2.click('.al[data-arg^="is-"]');
  await dev2.waitForSelector('.sheet.show');
  assert.equal(await dev2.$('[data-act=resolve]'), null);
  await dev2.click('#pn [data-act=close]');
});

await step('supervisor resolves the issue; status is saved in Firestore', async () => {
  await sup.click('[data-act=tab][data-arg=alerts]');
  await sup.click('.al[data-arg^="is-"]');
  await sup.fill('#resnote', 'ต่ออายุใบสอบเทียบแล้ว');
  await sup.click('[data-act=resolve]');
  await waitFor(async () => val((await fsList('issues'))[0], 'status') === 'resolved');
  await sup.screenshot({ path: `${SHOTS}/06-supervisor-after-resolve.png` });
});

await step('profile picture upload', async () => {
  await dev2.click('[data-act=tab][data-arg=profile]');
  await dev2.click('[data-act=avatar]');
  await dev2.setInputFiles('#avfile', 'tests/fixtures/defect.jpg');
  await dev2.waitForSelector('.avb img', { timeout: 15000 });
  await dev2.waitForFunction(() => { const i = document.querySelector('.avb img'); return i.complete && i.naturalWidth > 0; });
});

await step('logout returns to the login screen', async () => {
  await dev2.click('[data-act=logout]'); await dev2.click('[data-act=dologout]');
  await dev2.waitForSelector('#lform');
});

await step('desktop shows a centered phone-sized frame; phone is full-screen', async () => {
  const box = await sup.$eval('#phone', e => { const r = e.getBoundingClientRect(); return { w: r.width, x: r.x, vw: innerWidth }; });
  assert.ok(box.w <= 400 && Math.abs(box.x + box.w / 2 - box.vw / 2) < 4, JSON.stringify(box));
  const m = await dev2.$eval('#phone', e => [e.getBoundingClientRect().width, innerWidth]);
  assert.equal(Math.round(m[0]), m[1]);
});

await step('no uncaught page errors', async () => { assert.deepEqual(errors, []); });

await browser.close(); server.kill();
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
