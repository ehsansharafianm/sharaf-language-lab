/* Shadowing engine — Sharaf Language Lab
 * Shared by the Shadowing page logic and the Vocabulary page's ⭐ Sentences: stress and the expected melody,
 * recording + speech recognition, word comparison, voice melody analysis, and the score with tips.
 * Copied from shadowing/app.js so that both pages score a try in exactly the same way.
 *   const SC = window.SHADOW_CORE(window.PEWE_L);
 *   SC.sentenceHtml(text), SC.expectedTune(text).why, await SC.speak(text, { box, voice, rate }),
 *   const r = await SC.listenOnce(maxSec); SC.stopMic(); const a = r.audio && await SC.analyse(r.audio);
 *   const { pct, html } = await SC.scoreTry({ text }, r.heard, a, SC.hasSR, 10);
 */
(function () {
  'use strict';
  const BASE = (document.currentScript && document.currentScript.src || '').replace(/shadow-core\.js(\?.*)?$/, '');
  window.SHADOW_CORE = function (L) {
  L = L || { code: 'en', name: 'English', bcp: 'en-US' };
  const ES = L.code === 'es';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clean = (s) => String(s || '').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();

  // ---------- words, stress and the expected melody ----------
  const FUNCTION_EN = new Set(('a an the and or but if so as at by for from in into of off on onto out over to up with about than then that this these those ' +
    'there here is are was were be been being am do does did have has had will would shall should can could may might must ' +
    'i you he she it we they me him her us them my your his its our their it\'s i\'m you\'re he\'s she\'s we\'re they\'re ' +
    'i\'ll you\'ll we\'ll i\'ve you\'ve we\'ve i\'d you\'d a.m. p.m. just').split(' '));
  // Spanish words that are normally unstressed in a sentence (articles, short prepositions, pronouns, que, y…)
  const FUNCTION_ES = new Set(('el la los las lo un una unos unas al del a de en con por para sin sobre entre hasta desde hacia ' +
    'y e o u ni que pero si se me te le les nos os mi mis tu tus su sus nuestro nuestra como cuando donde porque aunque mientras ' +
    'es son era fue soy eres ha he has han tan').split(' '));
  const FUNCTION = ES ? FUNCTION_ES : FUNCTION_EN;
  const WH = new Set(ES ? ['qué', 'quién', 'quiénes', 'cuál', 'cuáles', 'cómo', 'dónde', 'adónde', 'cuándo', 'cuánto', 'cuánta', 'cuántos', 'cuántas', 'por qué']
    : ['what', 'where', 'when', 'why', 'who', 'whom', 'whose', 'which', 'how']);
  const AUX = new Set(ES ? [] : ['do', 'does', 'did', 'is', 'are', 'was', 'were', 'am', 'can', 'could', 'will', 'would', 'should', 'shall', 'have', 'has', 'had', 'may', 'might', 'must',
    "don't", "doesn't", "didn't", "isn't", "aren't", "wasn't", "weren't", "can't", "couldn't", "won't", "wouldn't", "shouldn't", "haven't", "hasn't"]);
  const core = (w) => w.toLowerCase().replace(/[‘’]/g, "'").replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '');
  const wordsOf = (t) => clean(t).split(' ').filter((w) => core(w));
  // Does the sentence start with a question word (what, where… / qué, dónde, por qué…)?
  function startsWh(t) {
    const ws = clean(t).split(' ').map(core);
    return WH.has(ws[0]) || (ES && WH.has(ws[0] + ' ' + (ws[1] || '')));
  }
  function expectedTune(text) {
    const t = clean(text), first = core(t.split(' ')[0] || '');
    if (/\?\s*$/.test(t)) {
      if (startsWh(t)) return { end: 'fall', why: ES ? 'This is a <b>question with a question word</b> (qué, dónde, cómo…): the voice <b>falls</b> at the end ↘.' : 'This is a <b>wh- question</b> (what, where, how…): the voice <b>falls</b> at the end ↘.' };
      if (ES) return { end: 'rise', why: 'This is a <b>yes/no question</b> (¿…?): the voice <b>rises</b> at the end ↗. In Spanish only the melody turns a sentence into a question.' };
      return { end: 'rise', why: AUX.has(first) ? 'This is a <b>yes/no question</b>: the voice <b>rises</b> at the end ↗.' : 'This is a question: the voice <b>rises</b> at the end ↗.' };
    }
    if (/[,;:]\s*$/.test(t) || !/[.!?]["'”’)\]]*\s*$/.test(t)) return { end: 'rise', soft: true, why: 'This part continues the sentence: keep your voice <b>up</b> (or a small rise ↗). Don\'t let it fall yet.' };
    if (/!\s*$/.test(t)) return { end: 'fall', why: 'This is an exclamation: strong stress, and the voice <b>falls</b> at the end ↘.' };
    return { end: 'fall', why: 'This is a <b>statement</b>: the voice <b>falls</b> at the end ↘.' };
  }
  function sentenceHtml(text) {
    const tune = expectedTune(text);
    const toks = clean(text).split(' ');
    let pos = 0;
    const src = clean(text);
    return toks.map((w, i) => {
      const start = src.indexOf(w, pos); pos = start + w.length;
      const c = core(w);
      const content = c && !FUNCTION.has(c);
      const comma = /,$/.test(w) && i < toks.length - 1 ? '<span class="tune-arrow small" title="Small rise: the sentence goes on">↗</span>' : '';
      const end = i === toks.length - 1 ? `<span class="tune-arrow" title="${tune.end === 'rise' ? 'Rise' : 'Fall'} at the end">${tune.end === 'rise' ? '↗' : '↘'}</span>` : '';
      return `<span class="sw${content ? ' content' : ''}" data-s="${start}" data-e="${start + w.length}">${esc(w)}</span>${comma}${end}`;
    }).join(' ');
  }

  // Reads the text aloud, lighting up each word (spans .sw inside box). Resolves with the seconds it took.
  const canSpeak = 'speechSynthesis' in window;
  function speak(text, { box = null, voice = null, rate = 0.95, onstart = null } = {}) {
    return new Promise((resolve) => {
      if (!canSpeak || !text) return resolve(0);
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean(text).replace(/[¿¡]/g, ''));
      if (voice) u.voice = voice;
      u.lang = L.bcp;
      u.rate = rate;
      const spans = box ? [...box.querySelectorAll('.sw')] : [];
      const lead = (clean(text).match(/^[¿¡]*/) || [''])[0].length; // ¿ ¡ are not read
      const mark = (i) => spans.forEach((s) => s.classList.toggle('now', +s.dataset.s <= i + lead && i + lead < +s.dataset.e));
      u.onboundary = (e) => { if (e.name === 'word' || e.name === undefined) mark(e.charIndex); };
      if (onstart) u.onstart = onstart;
      const t0 = performance.now();
      let done = false;
      const end = () => { if (done) return; done = true; spans.forEach((s) => s.classList.remove('now')); resolve((performance.now() - t0) / 1000); };
      u.onend = end; u.onerror = end;
      speechSynthesis.speak(u);
      setTimeout(end, 30000);
    });
  }

  // ---------- microphone: recognition + recording ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  let mic = null;
  function micMessage(error) {
    return (window.PEWE_MIC_HELP && window.PEWE_MIC_HELP(error)) || {
      'not-allowed': 'Please allow the microphone for this site (click the lock icon in the address bar), then try again.',
      'service-not-allowed': 'Please allow the microphone for this site, then try again.',
      'no-speech': 'I did not hear anything. Try again and speak clearly.',
      'audio-capture': 'No microphone found.',
      network: 'Checking your speech needs an internet connection.'
    }[error] || '';
  }
  // Records once (and recognises, when the browser can). maxSec stops it in any case.
  function listenOnce(maxSec, { record = true } = {}) {
    return new Promise(async (resolve) => {
      let stream = null, rec = null, chunks = [], heard = '', error = '', audio = null;
      let recDone = !(record && canRecord), recogDone = !SR, finished = false, recog = null, timer = null;
      const finish = () => {
        if (finished || !recDone || !recogDone) return;
        finished = true; mic = null; clearTimeout(timer);
        if (stream) stream.getTracks().forEach((t) => t.stop());
        // let go of the recognizer completely: an iPhone still holding it hears nothing next time and keeps the speaker quiet
        if (recog) { recog.onend = recog.onerror = recog.onresult = null; try { recog.abort(); } catch (e) { /* ignore */ } }
        window.PEWE_MIC_FREE_AT = Date.now();
        resolve({ heard, audio, error });
      };
      const stopAll = () => {
        try { if (recog) recog.stop(); } catch (e) { /* ignore */ }
        // an iPhone may never say it has stopped: go on after a second anyway
        setTimeout(() => { if (!recogDone) { recogDone = true; finish(); } }, 1000);
        try { if (rec && rec.state !== 'inactive') rec.stop(); } catch (e) { recDone = true; }
        finish();
      };
      if (record && canRecord) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: { autoGainControl: false, noiseSuppression: true, echoCancellation: true } });
          rec = new MediaRecorder(stream);
          rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
          rec.onstop = () => { if (chunks.length) { audio = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })); if (window.PEWE_LOUD) window.PEWE_LOUD.prepare(audio); } recDone = true; finish(); };
          rec.start();
        } catch (e) { return resolve({ heard: '', audio: null, error: 'not-allowed' }); }
      }
      if (SR) {
        recog = new SR();
        recog.lang = L.bcp; recog.interimResults = true; recog.continuous = false; recog.maxAlternatives = 1; // partial results: phones may end without a final one
        recog.onresult = (e) => { heard = Array.from(e.results).map((r) => r[0].transcript).join(' '); };
        recog.onerror = (e) => { error = e.error; };
        recog.onend = () => { recogDone = true; try { if (rec && rec.state !== 'inactive') rec.stop(); } catch (e) { recDone = true; } finish(); };
        try { recog.start(); } catch (e) { recogDone = true; }
      }
      timer = setTimeout(stopAll, maxSec * 1000);
      mic = { stop: stopAll };
    });
  }
  const stopMic = () => { if (mic) mic.stop(); };
  const micBusy = () => !!mic;

  // ---------- comparing the words ----------
  const NUM = ES ? ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce']
    : ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const plain = (w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); // Spanish: está = esta when comparing words
  const EXPAND = ES ? {} : { "i'm": 'i am', "you're": 'you are', "we're": 'we are', "they're": 'they are', "it's": 'it is', "that's": 'that is', "he's": 'he is', "she's": 'she is',
    "don't": 'do not', "doesn't": 'does not', "didn't": 'did not', "can't": 'can not', 'cannot': 'can not', "won't": 'will not', "isn't": 'is not', "aren't": 'are not',
    "i'll": 'i will', "you'll": 'you will', "we'll": 'we will', "i've": 'i have', "you've": 'you have', "we've": 'we have', "i'd": 'i would', "let's": 'let us', "what's": 'what is', "where's": 'where is' };
  // each target word -> list of comparable tokens
  function normToks(text) {
    return wordsOf(text).map((w) => {
      let c = core(w);
      if (/^\d+$/.test(c) && +c < NUM.length) c = NUM[+c];
      if (ES) c = plain(c);
      return (EXPAND[c] || c).split(' ');
    });
  }
  function compareWords(target, heard) {
    const T = normToks(target), H = normToks(heard).flat();
    const flat = [], owner = [];
    T.forEach((parts, i) => parts.forEach((p) => { flat.push(p); owner.push(i); }));
    // longest common subsequence
    const n = flat.length, m = H.length, L = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = flat[i] === H[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const hit = new Array(n).fill(false);
    let i = 0, j = 0;
    while (i < n && j < m) { if (flat[i] === H[j]) { hit[i] = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
    const ok = T.map(() => true);
    hit.forEach((h, k) => { if (!h) ok[owner[k]] = false; });
    const used = new Array(m).fill(false);
    { let a = 0, b = 0; while (a < n && b < m) { if (flat[a] === H[b]) { used[b] = true; a++; b++; } else if (L[a + 1][b] >= L[a][b + 1]) a++; else b++; } }
    return { ok, extra: Math.max(0, m - L[0][0]), unused: H.filter((h, k) => !used[k]) };
  }
  // Words that sound the same count as right ("sea" heard as "see"), using the Pronunciation page's US dictionary.
  const shards = {};
  async function sounds(word) {
    if (ES) return window.ES_PRON ? [window.ES_PRON.key(word)] : [];
    const w = word.toLowerCase(), k = w[0] >= 'a' && w[0] <= 'z' ? w[0] : '0';
    if (!shards[k]) shards[k] = fetch(BASE + 'pronunciation/data/' + k + '.txt').then((r) => (r.ok ? r.text() : '')).catch(() => '').then((t) => {
      const m = new Map(); t.split(String.fromCharCode(10)).forEach((line) => { const i = line.indexOf(String.fromCharCode(9)); if (i > 0) m.set(line.slice(0, i), line.slice(i + 1).split(';').map((v) => v.replace(/[.\d]/g, '').replace(/ +/g, ' ').trim())); });
      return m;
    });
    return (await shards[k]).get(w) || [];
  }
  async function fixHomophones(target, cmp) {
    const toks = wordsOf(target);
    for (let i = 0; i < toks.length; i++) {
      if (cmp.ok[i] || !cmp.unused.length) continue;
      const a = await sounds(core(toks[i]));
      if (!a.length) continue;
      for (let j = 0; j < cmp.unused.length; j++) {
        const b = await sounds(cmp.unused[j]);
        if (b.some((x) => a.includes(x))) { cmp.ok[i] = true; cmp.unused.splice(j, 1); cmp.extra = Math.max(0, cmp.extra - 1); break; }
      }
    }
    return cmp;
  }

  // ---------- voice analysis and the melody of both voices: melody.js ----------
  const MEL = window.PEWE_MELODY, analyse = MEL.analyse;

  // Score of one try, with the words and the melody chart (speaker: what hearSpeaker's result() gave, for the speaker's line).
  // points: shown when the score is 80% or more.
  async function scoreTry(s, heard, a, haveSR, points = 0, speaker = null) { // s = { text }; returns { pct, html } and saves nothing
    const tune = expectedTune(s.text);
    const toks = wordsOf(s.text);
    let score = 0, parts = 0;
    let wordsHtml = '';
    if (haveSR) {
      const cmp = await fixHomophones(s.text, compareWords(s.text, heard || ''));
      const got = cmp.ok.filter(Boolean).length;
      parts += 5; score += 5 * (got / toks.length) * (cmp.extra > 2 ? 0.9 : 1);
      wordsHtml = `<div class="s-show small">${toks.map((w, i) => `<span class="sw ${cmp.ok[i] ? 'hit' : 'miss'}">${esc(w)}</span>`).join(' ')}</div>
        <p class="hint">I heard: “${esc(heard || '…')}”</p>`;
    }
    let chart = '', problem = '';
    if (a && a.quiet) problem = 'Your recording was very quiet. Move closer to the microphone and speak up.';
    else if (a && a.noPitch) problem = 'I could not follow your voice melody. Speak a bit louder, in a quiet place.';
    else if (a) {
      parts += 3;
      const endOk = a.end === tune.end || (tune.soft && a.end === 'level');
      score += 3 * (endOk ? 1 : a.end === 'level' ? 0.4 : 0);
      parts += 2;
      const wps = toks.length / Math.max(0.5, a.seconds);
      score += wps < 1.5 || wps > 5 ? 1 : 2; // very slow or very fast
      chart = MEL.chart(a, speaker, tune.end);
    }
    const pct = parts ? Math.round((score / parts) * 100) : null;
    const cls = pct >= 80 ? 'good' : pct >= 50 ? 'mid' : 'low';
    return { pct, html: `
      ${pct !== null ? `<div class="pscore ${cls}"><span class="pscore-num">${pct}%</span><span class="pscore-lbl">match with the model${pct >= 80 && points ? ` · +${points} points` : ''}</span></div>` : ''}
      ${wordsHtml}${chart}
      ${problem ? `<p class="hint">${problem}</p>` : ''}
      ${!haveSR ? '<p class="hint">Word checking works in Chrome and Edge. Here you can still compare your melody and play back your voice.</p>' : ''}` };
  }

  return { core, wordsOf, FUNCTION, expectedTune, sentenceHtml, speak, listenOnce, stopMic, micBusy, micMessage, analyse, scoreTry, hearSpeaker: MEL.listen,
    hasSR: !!SR, canRecord, canSpeak };
  };
})();
