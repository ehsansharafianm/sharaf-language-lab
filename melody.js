// The melody of a sentence: the learner's voice next to the speaker's. Used by Shadowing and Vocabulary.
//   const M = window.PEWE_MELODY;
//   const a = await M.analyse(url);                       // the learner's recording
//   const ear = await M.listen({ video: true, key });     // open an ear for the speaker, before the sentence plays
//   ear.begin(); ...the sentence plays...; ear.end();     // begin() again = start over (after an ad)
//   const sp = await ear.result();                        // the speaker's melody, or null
//   M.chart(a, sp, 'fall')                                // both lines, in two colors
//
// Where the speaker's melody comes from: a page cannot read the sound of a YouTube video or of the computer voice.
// So the microphone listens while the speaker's sentence comes out of the loudspeaker, before the learner's turn.
// With headphones the microphone hears nothing: then the learner can share this tab's sound (Chrome and Edge).
// The recording is measured in the browser and thrown away. Computers only: on a phone an open microphone makes
// the sound quiet (see HANDOFF).
(() => {
  'use strict';
  // ---------- voice analysis: melody (pitch), liveliness, speed ----------
  async function decode(url) {
    const buf = await (await fetch(url)).arrayBuffer();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    try { return await ctx.decodeAudioData(buf); } finally { if (ctx.close) ctx.close(); }
  }
  function toMono16k(ab) {
    const step = Math.max(1, Math.round(ab.sampleRate / 16000)), sr = ab.sampleRate / step;
    const n = Math.floor(ab.length / step), x = new Float32Array(n), ch = ab.numberOfChannels;
    for (let c = 0; c < ch; c++) { const d = ab.getChannelData(c); for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < step; k++) s += d[i * step + k] || 0; x[i] += s / step / ch; } }
    return { x, sr };
  }
  function pitchOf(x, start, len, sr) {
    const minLag = Math.floor(sr / 400), maxLag = Math.floor(sr / 70);
    if (start + len + maxLag >= x.length) return 0;
    let e0 = 0; for (let i = 0; i < len; i++) e0 += x[start + i] * x[start + i];
    if (e0 <= 1e-9) return 0;
    let best = 0, bestLag = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let c = 0, e1 = 0;
      for (let i = 0; i < len; i++) { const b = x[start + i + lag]; c += x[start + i] * b; e1 += b * b; }
      const r = c / Math.sqrt(e0 * e1 || 1);
      if (r > best) { best = r; bestLag = lag; }
    }
    return best > 0.5 ? sr / bestLag : 0;
  }
  function analyseSignal(x, sr) {
    const hop = Math.round(sr * 0.02), win = Math.round(sr * 0.04);
    const F = Math.max(0, Math.floor((x.length - win - Math.floor(sr / 70)) / hop));
    const rms = new Float32Array(F);
    for (let f = 0; f < F; f++) { let s = 0; for (let i = 0; i < win; i++) { const t = x[f * hop + i]; s += t * t; } rms[f] = Math.sqrt(s / win); }
    let max = 0; rms.forEach((t) => { if (t > max) max = t; });
    if (max < 0.003) return { quiet: true };
    let a = 0, b = F - 1;
    while (a < F && rms[a] < max * 0.08) a++;
    while (b > a && rms[b] < max * 0.08) b--;
    if (b - a < 10) return { quiet: true };
    const pts = [];
    for (let f = a; f <= b; f++) if (rms[f] > max * 0.12) { const p = pitchOf(x, f * hop, win, sr); if (p) pts.push({ t: (f - a) * hop / sr, hz: p }); }
    if (pts.length < 8) return { quiet: false, seconds: (b - a) * hop / sr, pts: [], noPitch: true };
    const hz = pts.map((p) => p.hz).sort((u, v) => u - v), med = hz[Math.floor(hz.length / 2)];
    let st = pts.map((p) => ({ t: p.t, s: 12 * Math.log2(p.hz / med) })).filter((p) => Math.abs(p.s) < 9); // drop octave errors
    st = st.map((p, i) => { const w = st.slice(Math.max(0, i - 2), i + 3).map((q) => q.s).sort((u, v) => u - v); return { t: p.t, s: w[Math.floor(w.length / 2)] }; });
    const mean = st.reduce((p, q) => p + q.s, 0) / st.length;
    const range = Math.sqrt(st.reduce((p, q) => p + (q.s - mean) * (q.s - mean), 0) / st.length);
    // melody at the end: the last voiced stretch (about the last word), and the step into it
    const runs = [];
    st.forEach((p, i) => { if (!i || p.t - st[i - 1].t > 0.07) runs.push([]); runs[runs.length - 1].push(p); });
    let last = runs.pop() || [];
    let prev = runs.pop() || [];
    if (last.length < 5 && prev.length) { last = prev.concat(last); prev = runs.pop() || []; }
    const avg = (arr) => arr.reduce((p, q) => p + q.s, 0) / arr.length;
    const n3 = Math.max(2, Math.min(4, Math.floor(last.length / 3)));
    const inside = avg(last.slice(-n3)) - avg(last.slice(0, n3));
    const step = prev.length >= 2 ? avg(last.slice(0, n3)) - avg(prev.slice(-n3)) : 0;
    const endMove = inside + 0.5 * step;
    const end = inside > 1 ? 'rise' : inside < -1 ? 'fall' : endMove > 1.5 ? 'rise' : endMove < -1.5 ? 'fall' : 'level';
    return { seconds: (b - a) * hop / sr, pts: st, range, endMove, end, heardPart: pts.length / (b - a + 1), sound: soundOf(x, a * hop, b * hop, sr) };
  }
  async function analyse(url) { const { x, sr } = toMono16k(await decode(url)); return analyseSignal(x, sr); }

  // ---------- lining up two people who say the same sentence ----------
  // The sound of each 20 ms as 12 numbers (mel cepstrum): the same speech sounds give about the same numbers in two voices.
  const FFT = 512, BANDS = 22, CEPS = 12;
  const COS = new Float32Array(FFT), SIN = new Float32Array(FFT), HANN = new Float32Array(FFT);
  for (let i = 0; i < FFT; i++) { COS[i] = Math.cos(2 * Math.PI * i / FFT); SIN[i] = Math.sin(2 * Math.PI * i / FFT); HANN[i] = 0.5 - 0.5 * COS[i]; }
  function fft(re, im) {
    for (let i = 1, j = 0; i < FFT; i++) { let bit = FFT >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const r = re[i]; re[i] = re[j]; re[j] = r; } }
    for (let len = 2; len <= FFT; len <<= 1) {
      const h = len >> 1, st = FFT / len;
      for (let i = 0; i < FFT; i += len) for (let k = 0; k < h; k++) {
        const c = COS[k * st], s = -SIN[k * st], p = i + k, q = p + h, r = re[q] * c - im[q] * s, m = re[q] * s + im[q] * c;
        re[q] = re[p] - r; im[q] = im[p] - m; re[p] += r; im[p] += m;
      }
    }
  }
  function soundOf(x, from, to, sr) {
    const hop = Math.round(sr * 0.02), mel = (f) => 2595 * Math.log10(1 + f / 700), lo = mel(150), hi = mel(Math.min(6500, sr / 2));
    const edge = Array.from({ length: BANDS + 2 }, (_, i) => 700 * (10 ** ((lo + (hi - lo) * i / (BANDS + 1)) / 2595) - 1) * FFT / sr);
    const out = [], re = new Float32Array(FFT), im = new Float32Array(FFT);
    for (let p = from; p <= to; p += hop) {
      for (let i = 0; i < FFT; i++) { re[i] = (x[p + i] || 0) * HANN[i]; im[i] = 0; }
      fft(re, im);
      const e = new Float32Array(BANDS);
      let all = 0;
      for (let b = 0; b < BANDS; b++) {
        let v = 0;
        for (let k = Math.ceil(edge[b]); k < edge[b + 2] && k < FFT / 2; k++) { const w = k < edge[b + 1] ? (k - edge[b]) / (edge[b + 1] - edge[b]) : (edge[b + 2] - k) / (edge[b + 2] - edge[b + 1]); v += w * (re[k] * re[k] + im[k] * im[k]); }
        e[b] = v; all += v;
      }
      out.push({ e, all });
    }
    const top = Math.max(...out.map((o) => o.all), 1e-12), floor = top * 1e-5 / BANDS;
    const V = out.map(({ e, all }) => {
      const l = Array.from(e, (v) => Math.log(v + floor)), c = new Float32Array(CEPS + 1);
      for (let n = 1; n <= CEPS; n++) { let s = 0; for (let b = 0; b < BANDS; b++) s += l[b] * Math.cos(Math.PI * n * (b + 0.5) / BANDS); c[n - 1] = s; }
      c[CEPS] = Math.log(all / top + 1e-4);
      return c;
    });
    for (let n = 0; n <= CEPS; n++) { // remove what belongs to the voice, the room and the microphone
      let m = 0, d = 0; V.forEach((v) => { m += v[n]; }); m /= V.length; V.forEach((v) => { d += (v[n] - m) ** 2; }); d = Math.sqrt(d / V.length) || 1;
      V.forEach((v) => { v[n] = (v[n] - m) / d * (n === CEPS ? 1.6 : 1); });
    }
    return V;
  }
  // The learner's time -> the speaker's time, so the same word stands at the same place in both lines.
  function align(me, sp) {
    const A = me.sound, B = sp.sound, n = A.length, m = B.length;
    const straight = (t) => t / me.seconds * sp.seconds;
    if (n < 10 || m < 10 || n * m > 2e6) return straight;
    const D = Array.from({ length: n }, () => new Float32Array(m).fill(Infinity)), P = Array.from({ length: n }, () => new Uint8Array(m));
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      if (Math.abs(i / n - j / m) > 0.35) continue;
      let d = 0; for (let k = 0; k <= CEPS; k++) { const v = A[i][k] - B[j][k]; d += v * v; } d = Math.sqrt(d);
      if (!i && !j) { D[0][0] = d; continue; }
      const x = i && j ? D[i - 1][j - 1] + 1.6 * d : Infinity, y = i ? D[i - 1][j] + d + 0.35 : Infinity, z = j ? D[i][j - 1] + d + 0.35 : Infinity;
      if (x <= y && x <= z) { D[i][j] = x; P[i][j] = 0; } else if (y <= z) { D[i][j] = y; P[i][j] = 1; } else { D[i][j] = z; P[i][j] = 2; }
    }
    if (!Number.isFinite(D[n - 1][m - 1])) return straight;
    const sum = new Float32Array(n), cnt = new Float32Array(n);
    for (let i = n - 1, j = m - 1; ;) { sum[i] += j; cnt[i]++; if (!i && !j) break; const p = P[i][j]; if (p !== 2) i--; if (p !== 1) j--; }
    const map = sum.map((v, i) => v / cnt[i]);
    const soft = map.map((_, i) => { let s = 0, k = 0; for (let q = Math.max(0, i - 3); q <= Math.min(n - 1, i + 3); q++) { s += map[q]; k++; } return s / k; });
    return (t) => { const f = Math.max(0, Math.min(n - 1, t / 0.02)), i = Math.floor(f), g = f - i; return (soft[i] * (1 - g) + soft[Math.min(n - 1, i + 1)] * g) * 0.02; };
  }

  // ---------- hearing the speaker ----------
  const ua = navigator.userAgent;
  const phone = /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const canListen = !phone && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  const canShare = !phone && !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && window.MediaRecorder);
  const known = new Map(); // sentence -> the speaker's melody, for the next tries
  let tab = null;          // this tab's sound, when the learner shared it
  const live = (st) => !!st && st.getAudioTracks().some((t) => t.readyState === 'live');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function headphones() { // the names of the devices are known only after the microphone was allowed
    try {
      const out = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
      const d = out.find((x) => x.deviceId === 'default') || (out.length === 1 ? out[0] : null);
      return !!d && /bluetooth|airpods|buds|headphone|headset|earphone/i.test(d.label);
    } catch (e) { return false; }
  }
  // Speech, or only the noise of the room? Loud parts must stand out, and enough of them must have a voice's pitch.
  function speakerFrom(x, sr) {
    const n = Math.round(sr * 0.03), e = [];
    let top = 0;
    for (let i = 0; i + n <= x.length; i += n) { let v = 0; for (let k = i; k < i + n; k++) v += x[k] * x[k]; e.push(Math.sqrt(v / n)); }
    for (let i = 0; i < x.length; i++) top = Math.max(top, Math.abs(x[i]));
    if (e.length < 15 || top < 0.0008) return null;
    e.sort((a, b) => a - b);
    if (e[Math.floor(e.length * 0.9)] < 2.5 * e[Math.floor(e.length * 0.05)]) return null;
    const a = analyseSignal(x.map((v) => v * 0.5 / top), sr);
    return a.quiet || a.noPitch || a.heardPart < 0.2 || a.range < 0.2 || a.seconds < 0.4 ? null : a;
  }
  // An ear for the speaker. Never throws and never holds up the practice for long: without a microphone it hears nothing.
  async function listen({ video = false, key = '' } = {}) {
    let stream = null, own = false, why = '', rec = null, chunks = [], stopped = null, over = false;
    const close = () => { if (own && stream) stream.getTracks().forEach((t) => t.stop()); stream = null; };
    if (video && live(tab)) stream = new MediaStream(tab.getAudioTracks());
    else if (!canListen) why = phone ? 'phone' : 'none';
    else if (await headphones()) why = 'headphones'; // useless, and it would make Bluetooth headphones sound like a telephone
    else {
      let asked = false;
      try { asked = (await navigator.permissions.query({ name: 'microphone' })).state === 'prompt'; } catch (e) { /* ignore */ }
      const open = navigator.mediaDevices.getUserMedia({ audio: { autoGainControl: false, noiseSuppression: false, echoCancellation: false } })
        .then((st) => { if (over) st.getTracks().forEach((t) => t.stop()); return st; }, () => null);
      const got = await Promise.race([open, wait(asked ? 20000 : 1500)]); // the first time the browser asks for permission
      if (got) { stream = got; own = true; if (asked && await headphones()) { close(); why = 'headphones'; } } else { over = true; why = 'none'; }
    }
    const drop = () => { if (rec && rec.state !== 'inactive') { rec.ondataavailable = null; try { rec.stop(); } catch (e) { /* ignore */ } } rec = null; chunks = []; };
    return {
      begin() {
        drop(); stopped = null;
        if (!stream) return;
        try {
          const mine = [], r = new MediaRecorder(stream);
          chunks = mine; rec = r;
          stopped = new Promise((ok) => { r.onstop = ok; });
          r.ondataavailable = (e) => { if (e.data.size) mine.push(e.data); };
          r.start();
        } catch (e) { rec = null; }
      },
      end() { try { if (rec && rec.state !== 'inactive') rec.stop(); } catch (e) { /* ignore */ } close(); },
      async result() {
        let sp = null;
        if (rec && stopped) {
          await Promise.race([stopped, wait(1500)]);
          if (chunks.length) {
            const url = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
            try { const { x, sr } = toMono16k(await decode(url)); sp = speakerFrom(x, sr); } catch (e) { console.warn('The speaker could not be measured', e); }
            URL.revokeObjectURL(url);
          }
          chunks = [];
        }
        if (sp && key) known.set(key, sp);
        return { sp: sp || known.get(key) || null, why: why || 'silent', video };
      }
    };
  }
  async function shareTab() {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true, audio: { suppressLocalAudioPlayback: false },
      preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude', systemAudio: 'exclude'
    });
    stream.getVideoTracks().forEach((t) => t.stop()); // only the sound is needed
    if (!stream.getAudioTracks().length) return false;
    tab = stream;
    return true;
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest && e.target.closest('[data-melody="share"]');
    if (!b) return;
    const box = b.closest('.mel-note');
    let ok = false;
    try { ok = await shareTab(); } catch (err) { return; } // cancelled
    box.textContent = ok ? '✓ Ready. Practise the sentence again to see the speaker\'s line.' : 'The sound was not shared. Practise again, press the button, and turn on “Also share tab audio”.';
  });

  // ---------- the drawing: up = higher, left to right = the sentence ----------
  // Both lines are drawn around the middle of the own voice, so a high and a low voice can be compared.
  function chart(a, heard, want) {
    const sp = heard && heard.sp, W = 600, H = 150, P = 12, right = sp ? P : P + 40;
    const map = sp ? align(a, sp) : (t) => t, total = sp ? sp.seconds : a.seconds;
    const all = a.pts.concat(sp ? sp.pts : []).map((p) => Math.abs(p.s)), lim = Math.max(5, Math.max(...all) + 0.5);
    const x = (t) => P + (W - P - right) * Math.max(0, Math.min(1, t / (total || 1))), y = (s) => H / 2 - s * (H / 2 - P) / lim;
    const lines = (pts, at, cls) => {
      const segs = [];
      pts.forEach((p, i) => { if (!i || p.t - pts[i - 1].t > 0.12) segs.push([]); segs[segs.length - 1].push(`${x(at(p.t)).toFixed(1)},${y(p.s).toFixed(1)}`); });
      return segs.filter((g) => g.length > 1).map((g) => `<polyline points="${g.join(' ')}" class="${cls}"/>`).join('');
    };
    let arrow = '';
    if (!sp) { // no speaker to compare with: an arrow shows how the end should go
      const ex = W - 28, d = want === 'rise' ? 1 : -1, tip = H / 2 - 18 * d;
      arrow = `<path d="M${ex - 14},${H / 2 + 18 * d} L${ex + 10},${tip} M${ex - 1},${tip} L${ex + 10},${tip} L${ex + 10},${tip + 12 * d}" class="c-want"/>`;
    }
    const why = heard && heard.why;
    const note = sp || !heard ? '' : why === 'phone' ? 'The speaker\'s line works on a computer.'
      : why === 'none' ? '' : heard.video && canShare
        ? 'The page could not hear the speaker. Are you wearing headphones? <button type="button" class="btn ghost small" data-melody="share">Use this tab\'s sound</button>'
        : 'The page could not hear the speaker. Use the loudspeaker, not headphones.';
    return `<div class="contour-wrap">
      <svg class="contour" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${sp ? 'The melody of the speaker and of your voice' : 'The melody of your voice'}, from start to end">
        <line x1="${P}" x2="${W - right}" y1="${H / 2}" y2="${H / 2}" class="c-mid"/>
        ${sp ? lines(sp.pts, (t) => t, 'c-sp') : ''}${lines(a.pts, map, 'c-me')}${arrow}
      </svg>
      <div class="mel-key">${sp ? '<span class="k-sp">Speaker</span>' : ''}<span class="k-me">You</span></div>
      ${note ? `<div class="mel-note">${note}</div>` : ''}</div>`;
  }

  window.PEWE_MELODY = { analyse, analyseSignal, speakerFrom, align, listen, chart };
})();
