// Two devices, one account: a word added on "the desktop" shows on "the phone" when the phone's Vocabulary page
// comes back into view, without a reload. A flashcard round in progress is not disturbed. Fake Firebase. Usage: node sync.mjs
import { launch } from './lib.mjs';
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
// the "cloud" lives in the test (window.__cloud is refreshed from it before every read)
const FS = `
export const getFirestore = () => ({}); export const doc = (fs, c, id) => ({ c, id });
export const getDoc = async (r) => { if (r.c === 'teachers') return { exists: () => false, data: () => ({}) };
  const d = JSON.parse(await window.__getCloud()); return { exists: () => true, data: () => d }; };
export const setDoc = async (r, data) => { await window.__putCloud(JSON.stringify(data)); };
export const serverTimestamp = () => 0; export const getDocs = async () => ({ docs: [] }); export const collection = () => ({});`;

const word = (es, en) => ({ es, en, added: '2026-12-06' });
let cloud = { name: 'Test', words: [], days: {}, vocab: { words: {}, mine: [word('journey', 'a trip'), word('island', 'land in water')], sents: [], days: {} } };

const b = await launch();
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.exposeFunction('__getCloud', () => JSON.stringify(cloud));
await p.exposeFunction('__putCloud', (s) => { const d = JSON.parse(s); if (d.vocab) cloud.vocab = d.vocab; return true; });
await p.setRequestInterception(true);
p.on('request', (r) => {
  const u = r.url();
  const body = /firebase-app\.js/.test(u) ? APP : /firebase-auth\.js/.test(u) ? AUTH : /firebase-firestore\.js/.test(u) ? FS : null;
  if (body) return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body });
  if (u.includes('languagetool.org')) return r.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"matches":[]}' });
  if (u.includes('dictionaryapi.dev')) return r.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify([{ meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'land with water all around' }] }] }]) });
  if (/firebase-config\.js/.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', body: 'export const firebaseConfig = { apiKey: "test" };' });
  r.continue();
});
await p.evaluateOnNewDocument(() => { if (!sessionStorage.getItem('t')) { sessionStorage.setItem('t', '1'); localStorage.clear(); } localStorage.setItem('pewe-lang', 'en'); speechSynthesis.speak = (u) => setTimeout(() => u.onend && u.onend(), 20); });
await p.goto('http://localhost:8000/vocabulary/', { waitUntil: 'networkidle0' });
await wait(800);
const lib = () => p.evaluate(() => window.__peweVocabTest.db().mine.map((m) => m.es));
await p.click('.tab[data-tab="library"]');
let l = await lib();
check('Phone opens with the account\'s 2 words', l.join(',') === 'journey,island', l.join(','));

// the desktop adds a word
cloud.vocab.mine.push(word('borrow', 'take for a while'));
// the phone comes back into view (switching back to Safari)
await p.evaluate(() => { window.__peweVocabTest.pullSoon(); window.dispatchEvent(new Event('focus')); });
await wait(600);
l = await lib();
const shown = await p.evaluate(() => document.getElementById('tab-library').innerText);
check('Back on the phone: "borrow" from the desktop is in the library, without a reload', l.includes('borrow') && /borrow/.test(shown), l.join(','));
check('Nothing lost: the cloud still has all 3 words', cloud.vocab.mine.length === 3, cloud.vocab.mine.map((m) => m.es).join(','));

// a word added on the phone and one on the desktop at the same time: both kept
await p.evaluate(() => { const d = window.__peweVocabTest.db(); d.mine.push({ es: 'weather', en: 'rain or sun', added: '2026-12-06' }); });
cloud.vocab.mine.push(word('beautiful', 'pretty'));
await p.evaluate(() => { window.__peweVocabTest.pullSoon(); document.dispatchEvent(new Event('visibilitychange')); });
await wait(2200); // the combined copy is sent back after 1.5 s
l = await lib();
check('Words added on both devices at once: both kept on the phone', ['weather', 'beautiful'].every((w) => l.includes(w)), l.join(','));
check('...and both sent back to the account', ['weather', 'beautiful'].every((w) => cloud.vocab.mine.some((m) => m.es === w)), cloud.vocab.mine.map((m) => m.es).join(','));

// no new words: nothing re-drawn, no save
const saves0 = JSON.stringify(cloud.vocab);
await p.evaluate(() => { window.__peweVocabTest.pullSoon(); window.dispatchEvent(new Event('focus')); });
await wait(2000);
check('No new words: nothing changes', JSON.stringify(cloud.vocab) === saves0);

// at most every 15 seconds
cloud.vocab.mine.push(word('river', 'water that flows'));
await p.evaluate(() => window.dispatchEvent(new Event('focus')));
await wait(500);
check('Not fetched again within 15 seconds', !(await lib()).includes('river'));

// deleting on the phone stays deleted, even though the desktop's older copy still has the word
p.on('dialog', (d) => d.accept());
await p.evaluate(() => { document.querySelector('.tab[data-tab="mine"]').click(); document.querySelector('.tab[data-tab="library"]').click(); });
await p.evaluate(() => document.querySelector('.wcard[data-es="island"] [data-act="del"]').click());
await wait(2500);
check('Delete "island" on the phone: gone from the account too', !cloud.vocab.mine.some((m) => m.es === 'island') && cloud.vocab.words.island && cloud.vocab.words.island.gone, cloud.vocab.mine.map((m) => m.es).join(','));
// the desktop (which still had island) saves its old list: the account combines, island stays deleted
const desktopOld = JSON.parse(JSON.stringify(cloud.vocab));
desktopOld.mine.push(word('island', 'land in water')); delete desktopOld.words.island;
cloud.vocab.mine = desktopOld.mine; // like a desktop that never heard of the deletion... but the mark stays in words (Firestore merges maps)
await p.evaluate(() => { window.__peweVocabTest.pullSoon(); window.dispatchEvent(new Event('focus')); });
await wait(2500);
check('An older copy that still has "island" does not bring it back', !(await lib()).includes('island') && !cloud.vocab.mine.some((m) => m.es === 'island'), (await lib()).join(','));
// adding it again works, and reaches the account
await p.evaluate(() => document.querySelector('.tab[data-tab="mine"]').click());
await p.click('#mWriteBtn');
await p.evaluate(() => { const i = document.getElementById('mEs'); i.value = 'island'; i.dispatchEvent(new Event('input')); document.getElementById('mForm').requestSubmit(); });
await p.waitForFunction(() => !document.getElementById('mPreview').classList.contains('hidden') && document.getElementById('mEn').value, { timeout: 8000 });
await p.click('#mAdd');
await wait(2500);
check('Adding "island" again: back on the phone and in the account', (await lib()).includes('island') && cloud.vocab.mine.some((m) => m.es === 'island') && !cloud.vocab.words.island.gone, JSON.stringify(cloud.vocab.words.island));
check('No page errors', errs.length === 0, errs.join(' | '));
await b.close();
console.log(fails ? `\n${fails} check(s) failed` : '\nAll checks passed');
process.exit(fails ? 1 : 0);
