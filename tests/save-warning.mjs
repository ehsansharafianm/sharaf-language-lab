// "Not saved to your account": when the account refuses a save (like the old Firebase rules did for Vocabulary),
// the page says so on screen; when saves work again, the notice goes away. Fake Firebase modules. Usage: node save-warning.mjs <folder>
import { launch } from './lib.mjs';
const OUT = process.argv[2] || '.';
let fails = 0;
const check = (n, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info ? '  — ' + info : ''}`); if (!ok) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const APP = `export const initializeApp = () => ({});`;
const AUTH = `
const auth = { currentUser: null };
export const getAuth = () => auth;
export const onAuthStateChanged = (a, f) => { setTimeout(() => { auth.currentUser = { uid: 'u1', email: 'a@b.c', displayName: 'Test', providerData: [] }; f(auth.currentUser); }, 100); };
export const signOut = async () => {};
export class GoogleAuthProvider {}
export const EmailAuthProvider = { credential: () => ({}) };`;
// setDoc refuses anything with "vocab" while window.__refuse is on, like the old rules
const FS = `
export const getFirestore = () => ({}); export const doc = (fs, c, id) => ({ c, id });
export const getDoc = async (r) => ({ exists: () => r.c !== 'teachers', data: () => ({ name: 'Test', words: [], days: {} }) });
export const setDoc = async (r, data) => { window.__saves = (window.__saves || 0) + 1;
  if (window.__refuse && ('vocab' in data || 'es' in data)) { const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; throw e; } };
export const serverTimestamp = () => 0; export const getDocs = async () => ({ docs: [] }); export const collection = () => ({});`;

const b = await launch();
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.setRequestInterception(true);
p.on('request', (r) => {
  const u = r.url();
  const body = /firebase-app\.js/.test(u) ? APP : /firebase-auth\.js/.test(u) ? AUTH : /firebase-firestore\.js/.test(u) ? FS : null;
  if (body) return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body });
  if (/firebase-config\.js/.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', body: 'export const firebaseConfig = { apiKey: "test" };' });
  r.continue();
});
await p.evaluateOnNewDocument(() => { window.__refuse = true; localStorage.setItem('pewe-lang', 'en'); speechSynthesis.speak = (u) => setTimeout(() => u.onend && u.onend(), 20); });
await p.goto('http://localhost:8000/vocabulary/', { waitUntil: 'networkidle0' });
await wait(800);
const warn = () => p.evaluate(() => { const w = document.querySelector('.save-warn'); return w ? w.innerText.replace(/\s+/g, ' ').trim() : ''; });
let w = await warn();
check('Account refuses Vocabulary: "Not saved to your account" shows on screen', /Not saved to your account/.test(w) && /this device only/.test(w) && /permission-denied/.test(w), w || 'no notice');
await p.screenshot({ path: OUT + '/save-warning.png' });
// it fits on a phone and the text is readable
const box = await p.$eval('.save-warn', (e) => { const r = e.getBoundingClientRect(); return { w: r.width, inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; });
check('The notice fits on a phone screen', box.inside, JSON.stringify(box));
// another failing save does not stack a second notice
await p.evaluate(() => window.PEWE.saveVocab({ words: {}, mine: [], sents: [], days: {} }).catch(() => {}));
await wait(200);
check('A second failed save does not add a second notice', (await p.$$('.save-warn')).length === 1);
// saves work again -> notice goes away
await p.evaluate(() => { window.__refuse = false; return window.PEWE.saveVocab({ words: {}, mine: [], sents: [], days: {} }); });
await wait(200);
check('When saving works again, the notice goes away', !(await warn()));
// close button
await p.evaluate(() => { window.__refuse = true; return window.PEWE.saveVocab({ words: {}, mine: [], sents: [], days: {} }).catch(() => {}); });
await wait(200);
await p.tap('.save-warn button');
check('The ✕ button closes it', !(await warn()));
// pronunciation (allowed) never shows it
await p.evaluate(() => window.PEWE.savePron({ words: [], days: {} }));
await wait(200);
check('Saves that work never show the notice', !(await warn()));
check('No page errors', errs.length === 0, errs.join(' | '));
await b.close();
console.log(fails ? `\n${fails} check(s) failed` : '\nAll checks passed');
process.exit(fails ? 1 : 0);
