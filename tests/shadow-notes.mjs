// Shadowing · sentence notes (meaning / why added): add form, practice card auto-save,
// My sentences & Favorites display/search/edit, and Shadow a video note persistence across sentences and reload.
// Usage: node shadow-notes.mjs
import { launch } from './lib.mjs';
const BASE = 'http://localhost:8000/';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (n, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info ? '  — ' + info : ''}`); if (!ok) fails++; };
const until = async (p, fn, ms = 8000) => p.waitForFunction(fn, { timeout: ms, polling: 50 }).then(() => true, () => false);
async function replaceText(p, sel, text) {
  await p.$eval(sel, (el) => { el.focus(); el.select(); });
  await p.keyboard.press('Backspace');
  if (text) await p.type(sel, text);
}

const FAKE_YT = `
window.YT = { Player: class {
  constructor(el, opts) { this.t = 0; this.state = -1; this.muted = false; this.rate = 1; window.__yt = this; setTimeout(() => opts.events.onReady({ target: this }), 10); }
  seekTo(x) { this.t = x; } playVideo() { this.state = 1; } pauseVideo() { this.state = 2; }
  getCurrentTime() { return this.t; } getPlayerState() { return this.state; }
  mute() { this.muted = true; } unMute() { this.muted = false; } isMuted() { return this.muted; }
  setPlaybackRate(r) { this.rate = r; } cueVideoById() {} getVideoData() { return { title: 'Pretend video' }; }
} };
if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady();`;

const captions = () => {
  const words = [];
  [[1.0, 'First video sentence here.'], [4.0, 'Second video sentence here.']].forEach(([t0, s]) =>
    s.split(' ').forEach((w, i) => words.push({ t: Math.round((t0 + i * 0.3) * 100) / 100, d: 0.25, w })));
  return { id: 'abcdefghijk', title: 'Pretend video', lang: 'en', auto: false, timing: 'speech', matched: 1, duration: 60, total: words.length, from: 0, to: 60, words };
};

const browser = await launch();
const ctx = await browser.createBrowserContext();
const p = await ctx.newPage();
await p.setViewport({ width: 1100, height: 1000 });
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.evaluateOnNewDocument(() => {
  if (!sessionStorage.getItem('seeded')) {
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('pewe-lang', 'en');
  }
  window.speechSynthesis.speak = (u) => setTimeout(() => u.onend && u.onend(), 20);
});
await p.setRequestInterception(true);
p.on('request', (r) => {
  const u = r.url();
  if (u.startsWith('https://www.youtube.com/iframe_api')) return r.respond({ status: 200, contentType: 'text/javascript', body: FAKE_YT });
  if (/^https:\/\/i\.ytimg\.com\//.test(u)) return r.respond({ status: 200, contentType: 'image/png', body: '' });
  if (u.startsWith('http://127.0.0.1:8787/captions')) {
    return r.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(captions()) });
  }
  r.continue();
});

await p.goto(BASE + 'shadowing/', { waitUntil: 'networkidle0' });

// 1. Add a sentence with a note in "Shadow a sentence"
await p.click('.tab[data-tab="practise"]');
await p.type('#sText', 'I could really use a hand right now');
await p.type('#sNote', 'Polite way to ask for help');
await p.click('#sAdd');
await until(p, () => !document.getElementById('shadow').classList.contains('hidden'));
check('Form shows confirmation after adding sentence',
  await p.$eval('#sAddedMsg', (el) => !el.classList.contains('hidden') && el.textContent.includes('Added to My sentences')));
check('Practice card shows confirmation banner after adding sentence',
  await p.$eval('#sOpenNotice', (el) => !el.classList.contains('hidden') && el.textContent.includes('Added to My sentences')));
check('Practice card shows the note entered in Add a sentence',
  await p.$eval('#sCurNote', (el) => el.value) === 'Polite way to ask for help');

// 2. Edit the note directly on the practice card and press Enter
await replaceText(p, '#sCurNote', 'Daily phrase for asking someone to help');
await p.keyboard.press('Enter');
await wait(100);
check('Practice card saves edited note ("Saved ✓")',
  await p.$eval('#sNoteSaved', (el) => el.textContent) === 'Saved ✓');
check('Add form note input stays in sync',
  await p.$eval('#sNote', (el) => el.value) === 'Daily phrase for asking someone to help');

// 3. Star the sentence, check "My sentences" shows it and searches by note
await p.click('#sFav');
await p.click('.tab[data-tab="list"]');
check('My sentences renders note below sentence',
  await p.$eval('#lTable tbody tr td:first-child .n', (el) => el.textContent) === 'Daily phrase for asking someone to help');
await p.type('#lSearch', 'asking someone');
check('My sentences search matches note text',
  await p.$$eval('#lTable tbody tr', (rows) => rows.length) === 1);
await replaceText(p, '#lSearch', '');

// 4. Inline edit in My sentences updates the note
await p.click('#lTable [data-editid]');
await replaceText(p, '#lTable .f-edit-note', 'Ask a coworker for help');
await p.click('#lTable [data-save]');
check('My sentences inline edit updates the note',
  await p.$eval('#lTable tbody tr td:first-child .n', (el) => el.textContent) === 'Ask a coworker for help');

// 5. Check Favorites shows, searches, and edits the note
await p.click('.tab[data-tab="fav"]');
check('Favorites shows the note',
  await p.$eval('#fTable tbody tr td:first-child .n', (el) => el.textContent).catch(() => '') === 'Ask a coworker for help');
await p.type('#fSearch', 'coworker');
check('Favorites search matches note text',
  await p.$$eval('#fTable tbody tr', (rows) => rows.length) === 1);
await p.click('#fTable [data-editid]');
await replaceText(p, '#fTable .f-edit-note', 'Saved for work meetings');
await p.click('#fTable [data-save]');
await replaceText(p, '#fSearch', '');
check('Favorites inline edit updates the note',
  await p.$eval('#fTable tbody tr td:first-child .n', (el) => el.textContent) === 'Saved for work meetings');

// 6. Click row to practise -> note is loaded on both form and practice card (no "Added" banner)
await p.click('#fTable tbody tr[data-id]');
check('Clicking Favorites row opens practice card with saved note',
  await p.$eval('#sCurNote', (el) => el.value) === 'Saved for work meetings');
check('Opening an existing sentence from Favorites hides the Added banner',
  await p.$eval('#sOpenNotice', (el) => el.classList.contains('hidden')));

// 7. Shadow a video: add a note to sentence 1, immediately click Next without blurring first
await p.click('.tab[data-tab="video"]');
await p.evaluate(() => { document.getElementById('vLink').value = 'https://www.youtube.com/watch?v=abcdefghijk'; document.getElementById('vForm').requestSubmit(); });
await until(p, () => !document.getElementById('vRun').classList.contains('hidden') && window.__yt);
await p.type('#vSentNote', 'Heard in video intro');
await p.click('#vNext');
await wait(100);
check('Video sentence 2 starts with empty note (not leaked from sentence 1)',
  await p.$eval('#vSentNote', (el) => el.value) === '');
await p.click('#vPrev');
await wait(100);
check('Video sentence 1 kept its note when moving away without blur',
  await p.$eval('#vSentNote', (el) => el.value) === 'Heard in video intro');

// 8. Reload and verify persistence
await p.reload({ waitUntil: 'networkidle0' });
await p.click('.tab[data-tab="list"]');
const savedNotes = await p.$$eval('#lTable tbody tr td:first-child .n', (els) => els.map((e) => e.textContent).sort());
check('Notes persist across page reload',
  savedNotes.includes('Heard in video intro') && savedNotes.includes('Saved for work meetings'), savedNotes.join(' | '));
check('No page errors', !errors.length, errors.join(' | '));

await browser.close();
process.exit(fails ? 1 : 0);
