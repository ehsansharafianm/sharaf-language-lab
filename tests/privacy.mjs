// Privacy page and "Delete my data". Fake Firebase: records what the site deletes. Usage: node privacy.mjs <folder for screenshots>
import { launch } from './lib.mjs';
const OUT = process.argv[2] || '.';
let fails = 0;
const check = (n, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info ? '  — ' + info : ''}`); if (!ok) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const APP = `export const initializeApp = () => ({});`;
// window.__fake: { user: {...} | null, wrongPassword }   window.__did: list of what happened
const AUTH = `
const auth = { currentUser: null }; let cb;
const did = (x) => { const L = JSON.parse(sessionStorage.getItem('did') || '[]'); L.push(x); sessionStorage.setItem('did', JSON.stringify(L)); };
export const getAuth = () => auth;
export const onAuthStateChanged = (a, f) => { cb = f; setTimeout(() => { const u = JSON.parse(sessionStorage.getItem('user') || 'null'); auth.currentUser = u; f(u); }, 100); };
export const signOut = async () => { auth.currentUser = null; cb(null); };
export class GoogleAuthProvider {}
export const EmailAuthProvider = { credential: (email, pass) => ({ email, pass }) };
export const reauthenticateWithCredential = async (u, c) => { if (c.pass !== 'right-pass') { const e = new Error('wrong'); e.code = 'auth/wrong-password'; throw e; } did('reauth-password'); };
export const reauthenticateWithPopup = async () => { did('reauth-google'); };
export const deleteUser = async (u) => { did('delete-user'); sessionStorage.setItem('user', 'null'); auth.currentUser = null; cb(null); };`;
const FS = `
export const getFirestore = () => ({}); export const doc = (fs, c, id) => ({ c, id });
export const getDoc = async (r) => ({ exists: () => r.c !== 'teachers', data: () => ({ name: 'Test', words: [], days: {} }) });
export const setDoc = async (r) => { const L = JSON.parse(sessionStorage.getItem('did') || '[]'); L.push('save ' + r.c); sessionStorage.setItem('did', JSON.stringify(L)); };
export const deleteDoc = async (r) => { const L = JSON.parse(sessionStorage.getItem('did') || '[]'); L.push('delete-doc ' + r.c + '/' + r.id); sessionStorage.setItem('did', JSON.stringify(L)); };
export const serverTimestamp = () => 0; export const getDocs = async () => ({ docs: [] }); export const collection = () => ({});`;

const b = await launch();
async function open(user, path = 'privacy/') {
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.setRequestInterception(true);
  p.on('request', (r) => {
    const u = r.url();
    const body = /firebase-app\.js/.test(u) ? APP : /firebase-auth\.js/.test(u) ? AUTH : /firebase-firestore\.js/.test(u) ? FS : null;
    if (body) return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body });
    if (/firebase-config\.js/.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', body: 'export const firebaseConfig = { apiKey: "test" };' });
    r.continue();
  });
  await p.evaluateOnNewDocument((user) => {
    if (sessionStorage.getItem('t')) return;
    sessionStorage.setItem('t', '1'); sessionStorage.setItem('user', JSON.stringify(user)); sessionStorage.setItem('did', '[]');
    localStorage.clear();
    localStorage.setItem('pewe-lang', 'en');
    localStorage.setItem('vocab-v1:u1', '{"mine":[{"es":"journey","en":"a trip"}]}');
    localStorage.setItem('vocab-v1-es:u1', '{"mine":[{"es":"hola","en":"hello"}]}');
    localStorage.setItem('shadowing-v1:u1', '{}');
    localStorage.setItem('vocab-v1:someone-else', '{}');
    localStorage.setItem('pewe-acct', '{"name":"Test"}');
  }, user);
  await p.goto('http://localhost:8000/' + path, { waitUntil: 'networkidle0' });
  await wait(500);
  return p;
}
const did = (p) => p.evaluate(() => JSON.parse(sessionStorage.getItem('did') || '[]'));
const keys = (p) => p.evaluate(() => Object.keys(localStorage).sort());

// ---------- the page, as a guest ----------
{
  const p = await open(null);
  const t = await p.evaluate(() => document.querySelector('main').textContent);
  check('Privacy page: says no ads, no tracking, no analytics', /no ads/i.test(t) && /no tracking/i.test(t) && /no analytics/i.test(t));
  check('Privacy page: lists what is saved and the outside services', /What is saved/.test(t) && /LanguageTool/.test(t) && /Cloudflare/.test(t) && /YouTube/.test(t));
  check('Guest: no "Delete my data" button, says to sign in first', await p.evaluate(() => document.getElementById('pvDelete').hidden && !document.getElementById('pvGuest').hidden));
  check('Top bar is there', !!(await p.$('.site-tabs')));
  const fit = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  check('Phone: no sideways scrolling', fit);
  await p.screenshot({ path: OUT + '/privacy-guest.png', fullPage: true });
  await p.click('#pvForget');
  await wait(200);
  const k = await keys(p);
  check('"Delete what is saved in this browser" removes the practice and settings', !k.some((x) => /^(vocab|shadowing|pewe-)/.test(x)), k.join(', '));
  check('Guest page: no errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close();
}

// ---------- every page's footer links to Privacy ----------
{
  const p = await open(null, '');
  for (const path of ['', 'vocabulary/', 'pronunciation/', 'shadowing/', 'dictation/']) {
    await p.goto('http://localhost:8000/' + path, { waitUntil: 'domcontentloaded' });
    const ok = await p.evaluate(() => [...document.querySelectorAll('footer a')].some((a) => /privacy\/$/.test(a.href)));
    check(`Footer of /${path} links to Privacy`, ok);
  }
  await p.close();
}

// ---------- signed in with a password: wrong password, then the right one ----------
{
  const p = await open({ uid: 'u1', email: 'a@b.c', displayName: 'Test', providerData: [{ providerId: 'password' }] });
  check('Signed in: shows who, and the "Delete my data" button', await p.evaluate(() => !document.getElementById('pvDelete').hidden && /a@b\.c/.test(document.getElementById('pvWho').textContent)));
  // also in the account menu
  await p.click('.acct .me');
  const menu = await p.evaluate(() => document.querySelector('.acct-menu').innerText);
  check('Account menu has "Privacy and your data" and "Delete my data"', /Privacy and your data/.test(menu) && /Delete my data/.test(menu));
  await p.click('.acct-del');
  await wait(200);
  const dlg = await p.evaluate(() => { const d = [...document.querySelectorAll('dialog')].find((x) => x.open); return d ? d.innerText : ''; });
  check('Delete dialog: warns it cannot be undone and lists what goes', /cannot be undone/.test(dlg) && /English and in Spanish/.test(dlg), dlg.slice(0, 80));
  await p.screenshot({ path: OUT + '/privacy-delete-dialog.png' });
  const form = 'dialog[open] .x-form';
  // without ticking the box
  await p.type(form + ' input[name=pass]', 'right-pass');
  await p.click(form + ' .d-submit');
  await wait(200);
  check('Not ticked: nothing deleted', !(await did(p)).some((x) => /delete/.test(x)) && /tick the box/.test(await p.$eval('dialog[open] .d-msg', (e) => e.textContent)));
  // wrong password
  await p.click(form + ' input[name=sure]');
  await p.$eval(form + ' input[name=pass]', (i) => { i.value = 'wrong'; });
  await p.click(form + ' .d-submit');
  await wait(300);
  let d = await did(p);
  check('Wrong password: nothing deleted, says why', !d.some((x) => /delete/.test(x)) && (await p.$eval('dialog[open] .d-msg', (e) => e.textContent)).length > 0, d.join(', '));
  // right password
  await p.$eval(form + ' input[name=pass]', (i) => { i.value = 'right-pass'; });
  await p.click(form + ' .d-submit');
  await wait(500);
  d = await did(p);
  check('Right password: confirms, deletes the saved data, then the account, in that order', d.join(',') === ['reauth-password', 'delete-doc users/u1', 'delete-user'].filter((x) => d.includes(x)).join(',') && ['reauth-password', 'delete-doc users/u1', 'delete-user'].every((x) => d.includes(x)), d.join(', '));
  const k = await keys(p);
  check("This browser's copy of the account is gone (both languages); other accounts' data is left", !k.some((x) => x.endsWith(':u1')) && k.includes('vocab-v1:someone-else') && !k.includes('pewe-acct'), k.join(', '));
  check('Says it is done', /are deleted/.test(await p.evaluate(() => document.querySelector('dialog[open]').innerText)));
  await p.click('dialog[open] .x-ok');
  await p.waitForNavigation({ waitUntil: 'networkidle0' }).catch(() => {});
  await wait(400);
  check('After Done: page starts again as a guest', await p.evaluate(() => !document.getElementById('pvGuest').hidden && !!document.querySelector('.acct .signin')));
  check('No save after the deletion', !(await did(p)).slice((await did(p)).indexOf('delete-doc users/u1')).some((x) => /^save/.test(x)), (await did(p)).join(', '));
  check('Password account: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close();
}

// ---------- signed in with Google only ----------
{
  const p = await open({ uid: 'u1', email: 'g@b.c', displayName: 'G', providerData: [{ providerId: 'google.com' }] });
  await p.click('#pvDelete');
  await wait(200);
  check('Google only: no password box', await p.$eval('dialog[open] .x-pass', (e) => e.hidden));
  await p.click('dialog[open] input[name=sure]');
  await p.click('dialog[open] .x-form .d-submit');
  await wait(500);
  const d = await did(p);
  check('Google only: confirms with Google, then deletes data and account', ['reauth-google', 'delete-doc users/u1', 'delete-user'].every((x) => d.includes(x)), d.join(', '));
  check('Google account: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close();
}
await b.close();
console.log(fails ? `\n${fails} check(s) failed` : '\nAll checks passed');
process.exit(fails ? 1 : 0);
