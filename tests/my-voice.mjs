// "My voice" must sound about as loud as the speaker, however quietly it was recorded.
// 1) the louder copy itself, for loud, normal, quiet and noisy recordings  2) the whole way on the Shadowing page:
// Chrome's pretend microphone "hears" a quiet voice, the learner records it and presses My voice.
// Usage: node my-voice.mjs
import { launch } from './lib.mjs';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
let fails = 0;
const check = (n, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info ? '  — ' + info : ''}`); if (!ok) fails++; };

// A speech-like sound: syllables with overtones, and pauses. level = its loudness, noise = hiss under it.
const SR = 48000;
const voice = (secs, level, noise = 0) => {
  const x = new Float32Array(SR * secs); let sum = 0, k = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR, on = t % 1.6 < 1.2 ? Math.max(0, Math.sin(Math.PI * ((t * 4) % 1))) : 0;
    let v = 0; for (let h = 1; h <= 8; h++) v += Math.sin(2 * Math.PI * 140 * h * t + h) / h;
    x[i] = v * on; if (on > 0.2) { sum += x[i] * x[i]; k++; }
  }
  const g = level / Math.sqrt(sum / k);
  for (let i = 0; i < x.length; i++) x[i] = Math.max(-1, Math.min(1, x[i] * g + (Math.random() - 0.5) * 2 * noise));
  return x;
};
const wav = (x) => {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(v * 32767), 44 + i * 2)); return b;
};
const mic = join(mkdtempSync(join(tmpdir(), 'voice-')), 'quiet.wav');
writeFileSync(mic, wav(voice(8, 0.012)));
const browser = await launch(['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${mic}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio',
  '--disable-features=AudioServiceSandbox']); // without this, Chrome may not read the sound file and records silence
const p = await browser.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.evaluateOnNewDocument(() => {
  localStorage.setItem('pewe-lang', 'en');
  speechSynthesis.speak = (u) => setTimeout(() => u.onend && u.onend(), 30);
  window.__played = []; const A = window.Audio; window.Audio = function (u) { window.__played.push(u); return new A(u); };
  class SRec { start() { this.h = setTimeout(() => this.stop(), 3500); } stop() { clearTimeout(this.h); if (this.d) return; this.d = 1; if (this.onresult) this.onresult({ results: [[{ transcript: 'hello there my good friend' }]] }); setTimeout(() => this.onend && this.onend(), 10); } abort() {} }
  window.SpeechRecognition = SRec; window.webkitSpeechRecognition = SRec;
  window.__measure = async (url) => { const c = new OfflineAudioContext(1, 1, 24000), a = await c.decodeAudioData(await (await fetch(url)).arrayBuffer()), x = a.getChannelData(0); let top = 0; for (const v of x) top = Math.max(top, Math.abs(v)); return { level: window.PEWE_LOUD.levelOf(x, a.sampleRate), top, secs: a.duration }; };
});
await p.goto('http://localhost:8000/shadowing/', { waitUntil: 'load' });
await p.waitForFunction(() => window.__peweShadowTest, { polling: 50 });

const dB = (v) => 20 * Math.log10(v);
const run = (x) => p.evaluate(async (b64) => { const url = URL.createObjectURL(await (await fetch('data:audio/wav;base64,' + b64)).blob()); const before = await window.__measure(url); const l = await window.PEWE_LOUD.prepare(url); return { before, after: await window.__measure(l), same: l === url }; }, wav(x).toString('base64'));
for (const [name, level, noise] of [['Very quiet voice', 0.01, 0], ['Quiet voice', 0.03, 0], ['Normal voice', 0.1, 0], ['Loud voice', 0.3, 0], ['Quiet voice with background hiss', 0.03, 0.003]]) {
  const r = await run(voice(5, level, noise));
  check(`${name}: comes out at the same level as the others`, Math.abs(dB(r.after.level) - dB(0.16)) < 2.5, `${dB(r.before.level).toFixed(0)} dB → ${dB(r.after.level).toFixed(0)} dB`);
  check(`${name}: no crackling (peaks stay under the limit), same length`, r.after.top < 0.95 && Math.abs(r.after.secs - r.before.secs) < 0.05, `peak ${r.after.top.toFixed(2)}`);
}
const s = await run(new Float32Array(SR * 2));
check('Silence is left alone', s.same);

// The whole way: record a quiet voice, then press My voice
await p.evaluate(() => { document.querySelector('.tab[data-tab="sentence"], .tab[data-tab="shadow"], .tab[data-tab="add"]')?.click(); });
await p.evaluate(() => { const t = document.getElementById('sText'); t.value = 'Hello there my good friend.'; t.dispatchEvent(new Event('input')); document.getElementById('sForm').requestSubmit(); });
const got = await p.waitForFunction(() => { const b = document.getElementById('sMine'); return b && !b.classList.contains('hidden'); }, { timeout: 12000, polling: 50 }).then(() => true, async () => { await p.evaluate(() => document.getElementById('sGo')?.click()); return p.waitForFunction(() => !document.getElementById('sMine').classList.contains('hidden'), { timeout: 15000, polling: 50 }).then(() => true, () => false); });
check('Shadowing: the voice is recorded', got);
if (got) {
  await new Promise((r) => setTimeout(r, 700));
  await p.evaluate(() => document.getElementById('sMine').click());
  const m = await p.evaluate(() => window.__measure(window.__played.at(-1)));
  check('Shadowing: My voice plays at the speaker\'s level, though the microphone heard a quiet voice', Math.abs(dB(m.level) - dB(0.16)) < 3 && m.top < 0.95, `${dB(m.level).toFixed(0)} dB, ${m.secs.toFixed(1)} s`);
}
check('No page errors', !errs.length, errs.join(' | '));
await browser.close();
console.log(fails ? `\n${fails} check(s) failed` : '\nAll checks passed');
process.exit(fails ? 1 : 0);
