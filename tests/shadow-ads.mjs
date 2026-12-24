// Shadowing · ads in the YouTube player, with a pretend player that shows ads (no network needed).
// The rule: an ad may play, but it never counts as the sentence and is never playing while the learner is recorded.
// The ads come in every disguise: own length, own video ID, no running clock, or looking exactly like the video.
// Also: a video that may not be played on other sites, and the computer voice.
// Usage: node shadow-ads.mjs [folder for screenshots]      APP_JS=<file>: test another version of shadowing/app.js
import { launch } from './lib.mjs';
import { readFileSync } from 'node:fs';
const OUT = process.argv[2] || '.';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = []; let fails = 0;
const check = (n, ok, info = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${info ? '  — ' + info : ''}`); if (!ok) fails++; };

// Two clocks: the video's and the ad's. Like the real player, a jump during an ad is kept for the video; the ad ignores it.
const FAKE_YT = `
window.YT = { Player: class {
  constructor(el, opts) {
    this.o = window.__ads; this.c = 0; this.state = 5; this.muted = false; this.rate = 1; this.log = []; this.ev = opts.events; window.__yt = this;
    this.queue = (this.o.list || []).map((a) => ({ ...a })); this.ad = null; this.last = performance.now();
    setInterval(() => this.run(), 10);
    setTimeout(() => this.ev.onReady({ target: this }), 10);
  }
  run() {
    const now = performance.now(), dt = (now - this.last) / 1000; this.last = now;
    if (this.state !== 1) return;
    if (!this.ad) { const k = this.queue.findIndex((a) => this.c >= a.at); if (k >= 0) { this.ad = this.queue.splice(k, 1)[0]; this.ad.t = 0; } }
    if (this.ad) { this.ad.t += dt; this.log.push({ at: now, ad: true, muted: this.muted, t: this.ad.t }); if (this.ad.t >= this.ad.len) this.ad = null; return; }
    this.c += dt * this.rate;
    this.log.push({ at: now, ad: false, muted: this.muted, t: this.c });
  }
  // o.stall: YouTube stops sending the video after a jump past 15 s; loading it again helps the second time ('once') or never
  seekTo(x) { this.c = Math.max(0, x - 0.4); if (this.o.stall && x > 15 && !this.ok) { this.state = 3; if (this.o.stall !== 'silent') setTimeout(() => { this.state = -1; this.ev.onError({ data: 5 }); }, 1000); } }
  loadVideoById(v) { this.loads = (this.loads || 0) + 1; this.ok = this.o.stall !== 'always' && this.loads >= 2; this.last = performance.now(); this.state = 1; this.seekTo(v.startSeconds); }
  playVideo() { if (this.o.error) { setTimeout(() => this.ev.onError && this.ev.onError({ data: this.o.error }), 50); return; } if (this.state !== 1) this.last = performance.now(); if (this.state !== 3) this.state = 1; }
  pauseVideo() { this.state = 2; }
  getCurrentTime() { return this.ad ? (this.ad.look === 'frozen' ? 0 : this.ad.t) : this.c; }
  getPlayerState() { return this.ad && this.ad.look === 'frozen' && this.state === 1 ? -1 : this.state; }
  getDuration() { return this.ad && this.ad.look === 'length' ? this.ad.len : 60; }
  getVideoData() { return { title: 'Pretend video', video_id: this.ad && this.ad.look === 'id' ? 'someAdVideo' : 'abcdefghijk' }; }
  mute() { this.muted = true; } unMute() { this.muted = false; } isMuted() { return this.muted; }
  setPlaybackRate(r) { this.rate = r; } cueVideoById() {}
} };
if (window.onYouTubeIframeAPIReady) window.onYouTubeIframeAPIReady();`;

const SAY = [[1.0, 'Hello there, my good friend.'], [4.0, 'This is the second sentence here.'], [8.0, 'And here comes the third one.'], [20.0, 'The fourth is the last one.']];
const words = SAY.flatMap(([t0, s]) => s.split(' ').map((w, i) => ({ t: Math.round((t0 + i * 0.3) * 100) / 100, d: 0.25, w })));
const CAP = { id: 'abcdefghijk', title: 'Pretend video', lang: 'en', auto: false, timing: 'speech', matched: 0.95, duration: 60, total: words.length, from: 0, to: 60, words };

const browser = await launch();
async function open(ads) {
  const p = await (await browser.createBrowserContext()).newPage();
  await p.setViewport({ width: 1000, height: 1100 });
  p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  await p.evaluateOnNewDocument((ads) => {
    window.__ads = ads; window.__mic = []; window.__spoken = [];
    localStorage.setItem('pewe-lang', 'en');
    speechSynthesis.speak = (u) => { window.__spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 600); };
    // recording: write down when it starts and ends
    window.MediaRecorder = undefined; // recognition only: a headless browser has no microphone
    class SR { start() { this.m = { a: performance.now(), b: null, state: window.__yt && window.__yt.state }; window.__mic.push(this.m); this.h = setTimeout(() => { if (this.onresult) this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'hello there my good friend', confidence: 0.9 }], { isFinal: true })] }); this.fin(); }, 1500); }
      fin() { clearTimeout(this.h); if (this.m.b) return; this.m.b = performance.now(); setTimeout(() => this.onend && this.onend(), 10); } stop() { this.fin(); } abort() { this.fin(); } }
    window.SpeechRecognition = SR; window.webkitSpeechRecognition = SR;
  }, ads);
  await p.setRequestInterception(true);
  const lost = []; p.on('requestfailed', (r) => { if (r.url().startsWith('http://localhost')) lost.push(`${r.url()} ${r.failure() && r.failure().errorText}`); });
  p.on('request', (r) => {
    const u = r.url();
    if (u.startsWith('https://www.youtube.com/iframe_api')) return r.respond({ status: 200, contentType: 'text/javascript', body: FAKE_YT });
    if (/^https:\/\/i\.ytimg\.com\//.test(u)) return r.respond({ status: 200, contentType: 'image/png', body: '' });
    if (u.startsWith('http://127.0.0.1:8787/captions')) return r.respond({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(CAP) });
    // fonts and sign-in come from other sites: not needed here
    if (/^https:\/\/fonts\.googleapis\.com\//.test(u)) return r.respond({ status: 200, contentType: 'text/css', body: '' });
    if (!u.startsWith('http://localhost:8000/') && !u.startsWith('data:') && !u.startsWith('blob:')) return r.abort();
    if (process.env.APP_JS && /\/shadowing\/app\.js/.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', body: readFileSync(process.env.APP_JS, 'utf8') });
    r.continue();
  });
  await p.goto('http://localhost:8000/shadowing/', { waitUntil: 'networkidle0' });
  await p.waitForFunction(() => window.__peweShadowTest && document.readyState === 'complete', { timeout: 20000, polling: 50 }).catch((e) => { throw new Error(`page not ready: ${e.message}; files that did not load: ${lost.join(', ')}`); }); // the page's script is ready
  await p.evaluate(() => { document.getElementById('vLink').value = 'https://www.youtube.com/watch?v=abcdefghijk'; document.getElementById('vForm').requestSubmit(); });
  await p.waitForFunction(() => !document.getElementById('vRun').classList.contains('hidden') && window.__yt, { timeout: 20000, polling: 50 });
  // when does the page listen to the speaker (for the speaker's line in the melody chart)?
  await p.evaluate(() => { window.__ear = {}; if (window.PEWE_MELODY) window.PEWE_MELODY.listen = async () => ({ begin() { window.__ear = { a: performance.now() }; }, end() { if (!window.__ear.b) window.__ear.b = performance.now(); }, result: async () => null }); });
  await wait(200);
  return p;
}
const note = (p) => p.evaluate(() => { const e = document.getElementById('vWait'); return e && !e.classList.contains('hidden') ? e.textContent : ''; });
const micCount = (p, n, ms) => p.waitForFunction((n) => window.__mic.length >= n && window.__mic[n - 1].b, { timeout: ms, polling: 50 }, n).then(() => true, () => false);

// Presses "Play, then repeat" on a sentence and checks what was heard before the recording, and during it
async function practise(name, ads, { sentence = 0, limit = 30000, shot = '', stall = '' } = {}) {
  const p = await open({ list: ads, stall });
  const s = await p.evaluate((k) => ({ ...window.__peweShadowTest.video().sents[k] }), sentence);
  if (sentence) await p.evaluate((k) => document.querySelector(`#vTable tr[data-k="${k}"] .s-text`).click(), sentence);
  const t0 = Date.now();
  await p.click('#vGo');
  let said = '';
  const watch = (async () => { while (Date.now() - t0 < limit && !(await p.evaluate(() => window.__mic.length).catch(() => 1))) { const n = await note(p).catch(() => ''); if (n && !said.includes(n)) { said = `${said} ${n}`.trim(); if (shot) await p.screenshot({ path: `${OUT}/${shot}` }); } await wait(150); } })();
  const recorded = await micCount(p, 1, limit); await watch;
  const r = await p.evaluate(() => ({ log: window.__yt.log, mic: window.__mic, ear: window.__ear, left: window.__yt.queue.length }));
  if (!recorded) check(`${name}: the sentence plays and the learner is recorded`, false, await p.$eval('#vStatus', (e) => e.textContent));
  else {
    const m = r.mic[0], before = r.log.filter((x) => x.at < m.a), during = r.log.filter((x) => x.at > m.a + 60 && x.at < m.b);
    // the last unbroken run of the video before the recording: it must hold the whole sentence
    let i = before.length - 1; const run = []; while (i >= 0 && !before[i].ad && (!run.length || before[i].t <= run[0].t)) run.unshift(before[i--]);
    const heard = run.filter((x) => !x.muted && x.t >= s.start - 0.1);
    check(`${name}: the whole sentence is heard, from its start, just before the recording`, heard.length > 0 && heard[0].t < s.start + 0.15 && heard.at(-1).t > s.end - 0.3, heard.length ? `heard ${heard[0].t.toFixed(2)}–${heard.at(-1).t.toFixed(2)}, sentence ${s.start.toFixed(2)}–${s.end.toFixed(2)}; ${((Date.now() - t0) / 1000).toFixed(1)} s in all` : 'nothing heard');
    check(`${name}: nothing plays while the learner speaks`, during.length === 0, `${during.length} moments`);
    const ear = r.log.filter((x) => x.at >= r.ear.a && x.at <= r.ear.b);
    check(`${name}: the speaker's melody is taken from this sentence only`, ear.length > 0 && !ear.some((x) => x.ad) && ear[0].t < s.start + 0.2 && ear.at(-1).t > s.end - 0.3 && r.ear.b <= m.a + 5, ear.length ? `${ear[0].t.toFixed(2)}–${ear.at(-1).t.toFixed(2)}` : 'nothing');
    if (ads.length) {
      const adLog = before.filter((x) => x.ad), loud = adLog.filter((x) => !x.muted).length;
      check(`${name}: the ad ran to its end, with its sound`, r.left === 0 && adLog.length > 0 && loud / adLog.length > 0.6, `${Math.round(100 * loud / Math.max(1, adLog.length))}% of the ad with sound`);
      if (ads.some((a) => a.len > 5 && a.at < 1)) check(`${name}: the page says what it is waiting for`, /\bad is playing/.test(said), said);
    } else if (stall) check(`${name}: the page says it is starting the video again`, /Starting it again/.test(said), said);
    else check(`${name}: no message about ads`, !said, said);
  }
  check(`${name}: no page errors`, !p.errors.length, p.errors.join(' | '));
  return p;
}
const close = (p) => p.browserContext().close();
const ad = (look, len, at = 0) => ({ look, len, at });

// longest first, 5 pages at a time (more would overload a small machine and spoil the timing)
const jobs = [
  () => practise('Long ad (16 s) that looks exactly like the video', [ad('same', 16)], { limit: 40000, shot: 'shadow-ad.png' }).then(close),
  () => practise('Long ad with its own length', [ad('length', 16)], { limit: 40000 }).then(close),
  () => practise('Long ad without a running clock', [ad('frozen', 16)], { limit: 40000 }).then(close),
  () => practise('No ads', []).then(close),
  () => practise('Short ad that looks exactly like the video', [ad('same', 6)]).then(close),
  () => practise('Ad with its own video ID', [ad('id', 8)]).then(close),
  () => practise('Two ads in a row', [ad('same', 5), ad('same', 6)]).then(close),
  () => practise('Ad in the middle of a sentence', [ad('same', 6, 8.9)], { sentence: 2 }).then(close),
  () => practise('Ad while the clock passes the sentence', [ad('same', 9, 3.5)], { sentence: 1 }).then(close),
  // an ad that starts at the very moment the sentence ends
  () => practise('Ad right at the end of the sentence', [ad('length', 5, 2.2)]).then(close),
  () => practise('YouTube stops sending the video (error 5)', [], { sentence: 3, stall: 'once' }).then(close),
  () => practise('YouTube loads for ever, without an error', [], { sentence: 3, stall: 'silent' }).then(close),
  async () => {
    const p = await open({ stall: 'always' });
    await p.evaluate(() => { document.querySelector('#vTable tr[data-k="3"] .s-text').click(); document.getElementById('vGo').click(); });
    const ok = await p.waitForFunction(() => /stopped sending/.test(document.getElementById('vBlocked').textContent), { timeout: 15000, polling: 50 }).then(() => true, () => false);
    const r = await p.evaluate(() => ({ loads: window.__yt.loads, mic: window.__mic.length, go: document.getElementById('vGo').textContent }));
    check('YouTube never sends the video: 3 tries, then says so; no recording', ok && r.loads === 3 && !r.mic && /Play, then repeat/.test(r.go), JSON.stringify(r));
    await close(p);
  },
  // Stop during an ad
  async () => {
    const p = await open({ list: [ad('same', 12)] });
    await p.click('#vGo'); await wait(3500);
    await p.click('#vGo'); await wait(400);
    const r = await p.evaluate(() => ({ st: window.__yt.state, mic: window.__mic.length, go: document.getElementById('vGo').textContent, status: document.getElementById('vStatus').textContent }));
    check('Stop during an ad: everything stops, no recording, no message left', r.st === 2 && !r.mic && /Play, then repeat/.test(r.go) && !(await note(p)), JSON.stringify(r));
    await close(p);
  },
  // A video its owner does not allow on other sites, then the computer voice
  async () => {
    const p = await open({ error: 150 });
    const t0 = Date.now();
    await p.click('#vGo');
    const ok = await p.waitForFunction(() => { const e = document.getElementById('vBlocked'); return e && !e.classList.contains('hidden'); }, { timeout: 15000, polling: 50 }).then(() => true, () => false);
    const text = ok ? await p.$eval('#vBlocked', (e) => e.textContent.replace(/\s+/g, ' ')) : '';
    check('Video not allowed on other sites: says so within 2 s', ok && Date.now() - t0 < 2000 && /owner of this video does not allow/.test(text), text.slice(0, 90));
    if (!ok) return close(p);
    await wait(200); await p.screenshot({ path: `${OUT}/shadow-blocked.png` });
    await p.click('#vUseVoice');
    await p.click('#vGo');
    const rec = await micCount(p, 1, 10000);
    const r = await p.evaluate(() => ({ spoken: window.__spoken, hidden: getComputedStyle(document.querySelector('#vRun .video-wrap')).display === 'none', st: window.__yt.log.length }));
    check('Computer voice: reads the sentence, then records; no video', rec && r.spoken.includes('Hello there, my good friend.') && r.hidden && r.st === 0, JSON.stringify({ rec, ...r, status: await p.$eval('#vStatus', (e) => e.textContent), go: await p.$eval('#vGo', (e) => e.textContent), mic: await p.evaluate(() => window.__mic) }));
    await wait(300); await p.screenshot({ path: `${OUT}/shadow-voice.png` });
    await p.click('#vVoice'); await wait(100);
    check('Unticked: the video is back', await p.evaluate(() => getComputedStyle(document.querySelector('#vRun .video-wrap')).display !== 'none'));
    check('Blocked video and computer voice: no page errors', !p.errors.length, p.errors.join(' | '));
    await close(p);
  }
];
await Promise.all(Array.from({ length: 5 }, async () => { while (jobs.length) await jobs.shift()().catch((e) => check('The test ran to the end', false, e.message)); }));
await browser.close();
console.log(lines.sort((a, b) => a.slice(4).localeCompare(b.slice(4))).join('\n'));
console.log(fails ? `\n${fails} check(s) failed` : '\nAll checks passed');
process.exit(fails ? 1 : 0);
