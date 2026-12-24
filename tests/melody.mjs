// The melody chart: the speaker's line and the learner's line, in two colors, lined up word by word.
// 1) the measuring, with made-up voices (known melody, known word times), also through a pretend loudspeaker and room
// 2) the whole way in Shadowing and Vocabulary: Chrome's pretend microphone plays a voice while the "speaker" talks and
//    again when it is the learner's turn
// Usage: node melody.mjs [folder for screenshots]
import { launch } from './lib.mjs';
import { writeFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const OUT = process.argv[2] || new URL('./shots', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
let fails = 0;
const check = (n, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info ? '  — ' + info : ''}`); if (!ok) fails++; };

// ---- a small talking machine: "words" of vowels with their own sound, and a melody ----
const SR = 16000;
const VOWELS = [[730, 1090, 2440], [270, 2290, 3010], [300, 870, 2240], [530, 1840, 2480], [570, 840, 2410], [660, 1720, 2410], [440, 1020, 2240]];
// words: [vowel, start pitch, end pitch] in half tones around the voice's own height
const SAY = [[0, 0, 2], [1, 3, 1], [4, 0, 4], [3, 5, 2], [2, 1, 0], [5, 0, 3], [1, 4, 1], [6, 1, -4]];
function talk({ base = 120, size = 1, word = 0.3, pauseAfter = -1, pause = 0 }) {
  const out = [], marks = [];
  SAY.forEach(([v, a, b], w) => {
    const n = Math.round(word * SR), F = VOWELS[v].map((f) => f * size), st = F.map(() => [0, 0]); let ph = 0;
    marks.push(out.length / SR);
    for (let i = 0; i < n; i++) {
      const u = i / n, hz = base * 2 ** ((a + (b - a) * u) / 12); ph += hz / SR;
      let x = ph >= 1 ? 1 : 0; if (ph >= 1) ph -= 1; x -= 0.02;
      F.forEach((f, k) => { const r = Math.exp(-Math.PI * (60 + 40 * k) / SR), c = 2 * r * Math.cos(2 * Math.PI * f / SR), y = x * (1 - r) * 4 + c * st[k][0] - r * r * st[k][1]; st[k] = [y, st[k][0]]; x = y + x * 0.2; });
      out.push(x * Math.min(1, u * 12, (1 - u) * 12));
    }
    for (let i = 0; i < 0.03 * SR; i++) out.push(0);
    if (w === pauseAfter) for (let i = 0; i < pause * SR; i++) out.push(0);
  });
  let top = 0; out.forEach((v) => { top = Math.max(top, Math.abs(v)); });
  return { x: out.map((v) => v * 0.6 / top), marks };
}
// a small loudspeaker, a room and a microphone: no low sounds, quiet, echo, hiss
function room(x) {
  const y = new Array(x.length + 6000).fill(0), a = 1 - Math.exp(-2 * Math.PI * 300 / SR); let l1 = 0, l2 = 0;
  x.forEach((v, i) => { l1 += a * (v - l1); const h = v - l1; l2 += a * (h - l2); const q = (h - l2) * 0.05; [[0, 1], [230, 0.45], [610, 0.3], [1400, 0.18]].forEach(([d, g]) => { y[i + d] += q * g; }); });
  return y.map((v) => v + (Math.random() - 0.5) * 0.001);
}
const wav = (x) => {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2)); return b;
};
const mic = join(mkdtempSync(join(tmpdir(), 'melody-')), 'voice.wav');
writeFileSync(mic, wav(talk({ base: 130 }).x.map((v) => v * 0.3).concat(new Array(SR).fill(0))));
const browser = await launch(['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${mic}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio',
  '--disable-features=AudioServiceSandbox']); // without this, Chrome may not read the sound file and records silence
const open = async (path, ready, setup) => {
  const p = await (await browser.createBrowserContext()).newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  await p.setViewport({ width: 1000, height: 1100 });
  await p.evaluateOnNewDocument(() => {
    localStorage.setItem('pewe-lang', 'en'); window.__opened = 0;
    speechSynthesis.speak = (u) => { setTimeout(() => u.onstart && u.onstart(), 30); setTimeout(() => u.onend && u.onend(), 2700); };
    class Rec { start() { this.h = setTimeout(() => this.stop(), 2700); } stop() { clearTimeout(this.h); if (this.d) return; this.d = 1; if (this.onresult) this.onresult({ results: [[{ transcript: 'i have to tell you something' }]] }); setTimeout(() => this.onend && this.onend(), 10); } abort() {} }
    window.SpeechRecognition = Rec; window.webkitSpeechRecognition = Rec;
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); navigator.mediaDevices.getUserMedia = (c) => { window.__opened++; return real(c); };
  });
  if (setup) await p.evaluateOnNewDocument(setup);
  await p.goto('http://localhost:8000' + path, { waitUntil: 'load' });
  await p.waitForFunction(ready, { polling: 50, timeout: 20000 });
  return p;
};
const text = 'I have to tell you something, but water is better.';
const add = (p) => p.evaluate((t) => { document.querySelector('.tab[data-tab="practise"]').click(); document.getElementById('sText').value = t; document.getElementById('sForm').requestSubmit(); }, text);
const result = async (p, box, go) => { await p.evaluate((g) => document.querySelector(g).click(), go); await p.waitForFunction((b) => document.querySelector(b + ' .pscore, ' + b + ' .feedback'), { polling: 100, timeout: 20000 }, box); return p.$eval(box, (e) => ({ sp: e.querySelectorAll('.c-sp').length, me: e.querySelectorAll('.c-me').length, arrow: e.querySelectorAll('.c-want').length, key: [...e.querySelectorAll('.mel-key span')].map((x) => x.textContent).join(' + '), tips: e.querySelectorAll('.ptips').length, text: e.textContent.replace(/\s+/g, ' ').trim(), share: !!e.querySelector('[data-melody="share"]'),
  lines: ['.c-sp', '.c-me'].map((c) => [...e.querySelectorAll(c)].flatMap((l) => l.getAttribute('points').split(' ').map((q) => q.split(',').map(Number)))) })); };
const noTips = (n, r) => check(`${n}: no comments under the plot`, !r.tips && !/usually sound|as it should|You spoke|sounds quite|Small words|clear\./.test(r.text), r.text.slice(0, 130));
const SHADOW = () => window.__peweShadowTest && window.PEWE_MELODY;

await Promise.all([
  (async () => { // 1) the measuring
    const p = await open('/shadowing/', SHADOW);
    const measure = (me, sp, marksMe, marksSp) => p.evaluate((me, sp, a, b) => {
      const M = window.PEWE_MELODY, A = M.analyseSignal(Float32Array.from(me), 16000), B = M.speakerFrom(Float32Array.from(sp), 16000); if (!B) return null;
      const map = M.align(A, B), off = a.map((t, i) => Math.abs(map(t + 0.15 * (a[1] - a[0]) / 0.33) - (b[i] + 0.15 * (b[1] - b[0]) / 0.33)));
      const gap = A.pts.map((q) => { const t = map(q.t); const n = B.pts.reduce((x, y) => (Math.abs(y.t - t) < Math.abs(x.t - t) ? y : x)); return Math.abs(n.t - t) < 0.04 ? Math.abs(n.s - q.s) : null; }).filter((v) => v !== null).sort((x, y) => x - y);
      return { off: Math.max(...off), gap: gap[Math.floor(gap.length / 2)], straight: Math.max(...a.map((t, i) => Math.abs(t / A.seconds * B.seconds - b[i]))) };
    }, me, sp, marksMe, marksSp);
    const sp = talk({ base: 200, size: 1.12, word: 0.34 });
    for (const [name, o] of [['the same speed', { base: 110, word: 0.34 }], ['faster', { base: 110, word: 0.24 }], ['slower', { base: 110, word: 0.45 }], ['with a long stop in the middle', { base: 110, word: 0.3, pauseAfter: 3, pause: 0.9 }]]) {
      const me = talk(o), r = await measure(me.x, room(sp.x), me.marks, sp.marks);
      check(`Learner ${name}: every word stands at the same place as the speaker's`, r && r.off < 0.12, r ? `at most ${r.off.toFixed(2)} s off (${r.straight.toFixed(2)} s without lining up)` : 'speaker not measured');
      check(`Learner ${name}: the same melody gives the same line, though one voice is much higher`, r && r.gap < 1, r ? `${r.gap.toFixed(2)} half tones apart` : '');
    }
    const none = await p.evaluate((n) => { const f = (g) => window.PEWE_MELODY.speakerFrom(Float32Array.from({ length: 48000 }, (_, i) => g(i)), 16000);
      return [f(() => 0), f(() => (Math.random() - 0.5) * 0.004), f((i) => 0.01 * Math.sin(2 * Math.PI * 120 * i / 16000) + (Math.random() - 0.5) * 0.002)].map((v) => v === null); });
    check('Silence, hiss and a hum are not taken for the speaker', none.every(Boolean), none.join(', '));
    check('Measuring: no page errors', !p.errors.length, p.errors.join(' | '));
  })(),
  (async () => { // 2) Shadow a sentence
    const p = await open('/shadowing/', SHADOW); await add(p);
    const r = await result(p, '#sResult', '#sGo');
    check('Shadowing: both lines are drawn, with their names', r.sp > 0 && r.me > 0 && r.key === 'Speaker + You' && !r.arrow, r.key);
    const [a, b] = r.lines, d = b.map(([x, y]) => { const n = a.reduce((u, v) => (Math.abs(v[0] - x) < Math.abs(u[0] - x) ? v : u)); return Math.abs(n[1] - y); }).sort((x, y) => x - y);
    check('Shadowing: the same voice twice gives two lines on top of each other', d[Math.floor(d.length / 2)] < 8, `${d[Math.floor(d.length / 2)].toFixed(1)} of 150 apart`);
    noTips('Shadowing', r);
    await p.$eval('#sResult', (e) => e.scrollIntoView({ block: 'center' })); await p.screenshot({ path: `${OUT}/melody-both.png` });
    check('Shadowing: no page errors', !p.errors.length, p.errors.join(' | '));
  })(),
  (async () => { // 3) headphones
    const p = await open('/shadowing/', SHADOW, () => { navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'audiooutput', deviceId: 'default', label: 'Default - AirPods Pro (Bluetooth)' }]; });
    await add(p); const r = await result(p, '#sResult', '#sGo');
    check('Headphones: only the learner\'s line, and the page says why', !r.sp && r.me > 0 && r.arrow === 1 && /not headphones/.test(r.text));
    check('Headphones: the microphone is opened for the learner\'s turn only', await p.evaluate(() => window.__opened) === 1);
    const v = await p.evaluate(() => { const a = { pts: [{ t: 0, s: 0 }, { t: 0.02, s: 1 }], seconds: 1 }; return window.PEWE_MELODY.chart(a, { sp: null, why: 'headphones', video: true }, 'fall'); });
    check('Headphones with a video: a button offers the tab\'s sound', /data-melody="share"/.test(v));
  })(),
  (async () => { // 4) a phone: nothing may open the microphone while the speaker talks
    const p = await open('/shadowing/', SHADOW, () => { Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1' }); });
    await add(p); const r = await result(p, '#sResult', '#sGo');
    check('iPhone: the microphone is opened for the learner\'s turn only', await p.evaluate(() => window.__opened) === 1);
    check('iPhone: the learner\'s line is drawn', !r.sp && r.me > 0 && /works on a computer/.test(r.text));
  })(),
  (async () => { // 5) Vocabulary: a sentence, and the text tab in Shadowing
    const p = await open('/shadowing/', SHADOW);
    await p.evaluate((t) => { document.querySelector('.tab[data-tab="text"]').click(); document.getElementById('tText').value = t; }, text);
    const r = await result(p, '#tResult', '#tStart');
    check('Shadow a text: both lines are drawn', r.sp > 0 && r.me > 0); noTips('Shadow a text', r);
    const q = await open('/vocabulary/', () => window.SHADOW_CORE && window.PEWE_MELODY);
    const h = await q.evaluate(async (t) => { const SC = window.SHADOW_CORE(window.PEWE_L), ear = await SC.hearSpeaker({ key: t }); await SC.speak(t, { onstart: ear.begin }); ear.end(); const r = await SC.listenOnce(4); const a = await SC.analyse(r.audio); return (await SC.scoreTry({ text: t }, r.heard, a, true, 10, await ear.result())).html; }, text);
    check('Vocabulary: both lines are drawn, no comments', /c-sp/.test(h) && /c-me/.test(h) && !/ptips/.test(h));
    check('Vocabulary: no page errors', !q.errors.length && !p.errors.length, q.errors.concat(p.errors).join(' | '));
  })()
].map((j) => j.catch((e) => check('The test ran to the end', false, e.message))));
await browser.close();
console.log(fails ? `\n${fails} check(s) failed` : '\nAll checks passed');
process.exit(fails ? 1 : 0);
