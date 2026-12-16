/* Winter Windows music engine.
   Every note is synthesised live with the Web Audio API: gentle arrangements of
   public-domain carols plus original ambient pieces. No recordings are streamed,
   so there is nothing to license. Tracks are scheduled back to back on one clock,
   which makes playback gapless. */
(function () {
  'use strict';

  // ---------- helpers ----------
  const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function midi(s) { // "C#4", "Bb3"
    const m = /^([A-G])([#b]?)(-?\d)$/.exec(s);
    if (!m) throw new Error('bad note ' + s);
    return 12 * (+m[3] + 1) + NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  function parseMel(str, shift) { // "G4:1.5 A4:.5 r:1" -> [{m,b,d}]
    let b = 0; const out = [];
    str.replace(/\|/g, ' ').trim().split(/\s+/).forEach(tok => {
      const [n, d] = tok.split(':'); const dur = parseFloat(d);
      if (n !== 'r') out.push({ m: midi(n) + (shift || 0), b, d: dur });
      b += dur;
    });
    out.total = b;
    return out;
  }
  const QUAL = { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], sus4: [0, 5, 7], add9: [0, 4, 7, 14], m9: [0, 3, 7, 14] };
  function chord(sym) { // "Am", "G7", "Gm/F", "Eb"
    const [main, bass] = sym.split('/');
    const m = /^([A-G][#b]?)(.*)$/.exec(main);
    const root = midi(m[1] + '3');
    const iv = QUAL[m[2]] || QUAL[''];
    const b = bass ? midi(bass + '2') : root - 12;
    return { root, notes: iv.map(i => root + i), bass: b > root - 6 ? b - 12 : b };
  }
  function rng(seed) { // deterministic so a looped track sounds the same
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }

  // ---------- arrangement builder ----------
  // Produces a list of events {t (sec), d (sec), m, i (instrument), v (velocity), p (pan)}
  function arrange(def) {
    const spb = 60 / def.bpm, bpb = def.beats; // seconds per beat, beats per bar
    const ev = [];
    const mel = parseMel(def.melody, def.shift || 0);
    const bars = Math.round(mel.total / bpb);
    const chords = def.chords.trim().split(/\s+/);
    const R = rng(def.seed || 7);
    let t0 = 0;
    const introBars = def.intro == null ? 2 : def.intro;
    const pad = (b0, nb, sym, vel) => {
      const c = chord(sym);
      const t = t0 + b0 * spb, d = nb * spb;
      c.notes.forEach((m, k) => ev.push({ t, d, m: m + 12, i: 'pad', v: vel * (k ? 0.8 : 1), p: (k - 1) * 0.35 }));
      ev.push({ t, d, m: c.bass, i: 'bass', v: vel * 0.9, p: 0 });
    };
    // intro: tonic pad with a few falling bells
    for (let k = 0; k < introBars; k++) pad(k * bpb, bpb, chords[0], 0.9);
    if (introBars) {
      const c = chord(chords[0]).notes;
      for (let k = 0; k < introBars * 2; k++) ev.push({ t: t0 + (k * bpb / 2 + R() * 0.3) * spb, d: 3, m: c[k % c.length] + 24 + (k % 2 ? 12 : 0), i: 'bell', v: 0.35, p: R() - 0.5 });
      t0 += introBars * bpb * spb;
    }
    const passes = def.passes || 2;
    for (let pass = 0; pass < passes; pass++) {
      const lead = def.leads[pass % def.leads.length];
      const oct = (def.octaves || [0, 12])[pass % (def.octaves || [0, 12]).length];
      // chords
      for (let k = 0; k < bars; k++) pad(k * bpb, bpb, chords[k % chords.length], pass === 0 ? 0.8 : 1);
      // melody
      mel.forEach(n => ev.push({ t: t0 + n.b * spb, d: Math.max(n.d * spb, 0.35), m: n.m + oct, i: lead, v: 0.85 + R() * 0.1, p: 0 }));
      // counter-line: soft broken chords on later passes
      if (pass > 0 && def.arp !== false) {
        for (let k = 0; k < bars; k++) {
          const c = chord(chords[k % chords.length]).notes;
          const step = def.arpStep || (bpb === 3 ? 1 : 1);
          for (let s = 0; s < bpb; s += step) {
            ev.push({ t: t0 + (k * bpb + s + 0.5) * spb, d: 1.2, m: c[(s / step) % c.length] + 24, i: 'box', v: 0.28, p: ((s / step) % 2 ? 0.45 : -0.45) });
          }
        }
      }
      if (def.sleigh && pass > 0) {
        for (let k = 0; k < bars * bpb * 2; k++) ev.push({ t: t0 + k * spb / 2, d: 0.1, m: 0, i: 'sleigh', v: k % 2 ? 0.25 : 0.4, p: 0.3 });
      }
      t0 += mel.total * spb;
    }
    // outro: last chord held, one high bell
    const last = chords[(bars - 1) % chords.length];
    pad(0, bpb * 2, last, 0.8);
    ev.push({ t: t0 + 0.2, d: 4, m: chord(last).root + 36, i: 'bell', v: 0.35, p: 0.2 });
    t0 += bpb * 2 * spb + 2.5; // leave the reverb tail inside the track
    return { ev: ev.sort((a, b) => a.t - b.t), len: t0 };
  }

  // Original ambient pieces: slow chord loop with pentatonic bells drifting over it
  function ambient(def) {
    const R = rng(def.seed);
    const ev = []; let t = 0;
    const chordLen = def.chordLen;
    const scale = def.scale.split(' ').map(midi);
    for (let rep = 0; rep < def.reps; rep++) {
      def.chords.split(' ').forEach(sym => {
        const c = chord(sym);
        c.notes.forEach((m, k) => ev.push({ t, d: chordLen + 1.5, m: m + 12, i: 'pad', v: 0.95, p: (k - 1) * 0.4 }));
        ev.push({ t, d: chordLen + 1, m: c.bass, i: 'bass', v: 0.8, p: 0 });
        const n = 3 + Math.floor(R() * def.density);
        for (let k = 0; k < n; k++) {
          const nt = t + (k / n) * chordLen + R() * 0.6;
          const m = scale[Math.floor(R() * scale.length)];
          ev.push({ t: nt, d: 2.5, m, i: R() < 0.7 ? def.lead : 'bell', v: 0.45 + R() * 0.35, p: R() * 1.2 - 0.6 });
          if (R() < 0.25) ev.push({ t: nt + 0.32, d: 2, m: m + 12, i: 'box', v: 0.25, p: R() - 0.5 });
        }
        t += chordLen;
      });
    }
    ev.push({ t, d: chordLen, m: chord(def.chords.split(' ')[0]).notes[0] + 12, i: 'pad', v: 0.8, p: 0 });
    return { ev, len: t + chordLen + 2.5 };
  }

  const TRACKS = [
    { title: 'First snow on the square', by: 'Original ambient piece', build: () => ambient({ seed: 11, chords: 'Dmaj7 Bm7 Gmaj7 A', chordLen: 8, reps: 5, scale: 'D5 E5 F#5 A5 B5 D6 E6', density: 4, lead: 'celesta' }) },
    { title: 'Silent Night', by: 'Franz Xaver Gruber, 1818', build: () => arrange({ bpm: 56, beats: 3, seed: 3, leads: ['celesta', 'box'], octaves: [12, 12],
      melody: 'G4:1.5 A4:.5 G4:1 E4:3 G4:1.5 A4:.5 G4:1 E4:3 D5:2 D5:1 B4:3 C5:2 C5:1 G4:3 A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3 A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3 D5:2 D5:1 F5:1.5 D5:.5 B4:1 C5:3 E5:3 C5:1 G4:1 E4:1 G4:1.5 F4:.5 D4:1 C4:6',
      chords: 'C C C C G G7 C C F F C C F F C C G G7 C C C G7 C C' }) },
    { title: 'Carol of the Bells', by: 'Mykola Leontovych, Shchedryk, 1916', build: () => {
      const o = 'Bb4:1 A4:.5 Bb4:.5 G4:1 ';
      const hi = 'D5:1 C5:.5 D5:.5 Bb4:1 ';
      const hi2 = 'G5:1 F5:.5 G5:.5 D5:1 ';
      return arrange({ bpm: 120, beats: 3, seed: 5, leads: ['box', 'celesta', 'bell'], octaves: [0, 0, 0], passes: 3, arp: false,
        melody: o.repeat(8) + hi.repeat(4) + hi2.repeat(4),
        chords: 'Gm Gm/F Eb D' });
    } },
    { title: 'What Child Is This', by: 'Greensleeves, English traditional', build: () => arrange({ bpm: 76, beats: 3, seed: 9, leads: ['celesta', 'box'], octaves: [0, 12],
      melody: 'r:2 A4:1 C5:2 D5:1 E5:1.5 F5:.5 E5:1 D5:2 B4:1 G4:1.5 A4:.5 B4:1 C5:2 A4:1 A4:1.5 G#4:.5 A4:1 B4:2 G#4:1 E4:2 A4:1 C5:2 D5:1 E5:1.5 F5:.5 E5:1 D5:2 B4:1 G4:1.5 A4:.5 B4:1 C5:1.5 B4:.5 A4:1 G#4:1.5 F#4:.5 G#4:1 A4:3 G5:3 G5:1.5 F#5:.5 E5:1 D5:2 B4:1 G4:1.5 A4:.5 B4:1 C5:2 A4:1 A4:1.5 G#4:.5 A4:1 B4:2 G#4:1 E4:3 G5:3 G5:1.5 F#5:.5 E5:1 D5:2 B4:1 G4:1.5 A4:.5 B4:1 C5:1.5 B4:.5 A4:1 G#4:1.5 F#4:.5 G#4:1 A4:3 A4:3',
      chords: 'Am Am C G Em Am F E E Am C G Em Am E Am C C G Em Am F E E C C G Em Am E Am Am' }) },
    { title: 'Lanterns along the old street', by: 'Original ambient piece', build: () => ambient({ seed: 23, chords: 'Am7 Fmaj7 C G', chordLen: 7, reps: 5, scale: 'A4 C5 D5 E5 G5 A5 C6', density: 3, lead: 'box' }) },
    { title: 'Deck the Halls', by: 'Welsh traditional', build: () => arrange({ bpm: 84, beats: 4, seed: 13, leads: ['box', 'celesta', 'bell'], octaves: [12, 12, 12], passes: 3, arpStep: 1,
      melody: 'G4:1.5 F4:.5 E4:1 D4:1 C4:1 D4:1 E4:1 C4:1 D4:.5 E4:.5 F4:.5 D4:.5 E4:1.5 D4:.5 C4:1 B3:1 C4:2 G4:1.5 F4:.5 E4:1 D4:1 C4:1 D4:1 E4:1 C4:1 D4:.5 E4:.5 F4:.5 D4:.5 E4:1.5 D4:.5 C4:1 B3:1 C4:2 D4:1.5 E4:.5 F4:1 D4:1 E4:1.5 F4:.5 G4:1 D4:1 E4:.5 F#4:.5 G4:1 A4:.5 B4:.5 C5:1 B4:1 A4:1 G4:2 G4:1.5 F4:.5 E4:1 D4:1 C4:1 D4:1 E4:1 C4:1 A4:.5 A4:.5 A4:.5 A4:.5 G4:1.5 F4:.5 E4:1 D4:1 C4:2',
      chords: 'C C G C C C G C G C D G C C F C' }) },
    { title: 'Jingle Bells, slowly', by: 'James Lord Pierpont, 1857', build: () => arrange({ bpm: 76, beats: 4, seed: 17, leads: ['celesta', 'box', 'celesta'], octaves: [12, 12, 24], passes: 3, sleigh: true,
      melody: 'E4:1 E4:1 E4:2 E4:1 E4:1 E4:2 E4:1 G4:1 C4:1.5 D4:.5 E4:4 F4:1 F4:1 F4:1.5 F4:.5 F4:1 E4:1 E4:1 E4:.5 E4:.5 E4:1 D4:1 D4:1 E4:1 D4:2 G4:2 E4:1 E4:1 E4:2 E4:1 E4:1 E4:2 E4:1 G4:1 C4:1.5 D4:.5 E4:4 F4:1 F4:1 F4:1 F4:1 F4:1 E4:1 E4:1 E4:.5 E4:.5 G4:1 G4:1 F4:1 D4:1 C4:4',
      chords: 'C C C C F C D7 G7 C C C C F C G7 C' }) },
    { title: 'Northern lights', by: 'Original ambient piece', build: () => ambient({ seed: 31, chords: 'Em9 Cmaj7 G D', chordLen: 9, reps: 4, scale: 'E5 F#5 G5 B5 D6 E6', density: 3, lead: 'celesta' }) },
    { title: 'We Wish You a Merry Christmas', by: 'English traditional', build: () => arrange({ bpm: 96, beats: 3, seed: 19, leads: ['box', 'celesta', 'box'], octaves: [0, 12, 12], passes: 3,
      melody: 'r:2 G4:1 C5:1 C5:.5 D5:.5 C5:.5 B4:.5 A4:1 A4:1 A4:1 D5:1 D5:.5 E5:.5 D5:.5 C5:.5 B4:1 G4:1 G4:1 E5:1 E5:.5 F5:.5 E5:.5 D5:.5 C5:1 A4:1 G4:.5 G4:.5 A4:1 D5:1 B4:1 C5:2 G4:1 C5:1 C5:1 C5:1 B4:2 B4:1 C5:1 B4:1 A4:1 G4:2 D5:1 E5:1 D5:1 C5:1 G5:1 G4:1 G4:.5 G4:.5 A4:1 D5:1 B4:1 C5:3',
      chords: 'C C F D G E Am G7 C C G Am G C C G7 C' }) }
  ];

  // ---------- audio graph ----------
  let ctx = null, master, comp, verb, verbIn, dry, delay, noiseBuf, silentEl;
  function impulse(sec) {
    const len = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let lp = 0;
      for (let i = 0; i < len; i++) { lp = lp * 0.6 + (Math.random() * 2 - 1) * 0.4; d[i] = lp * Math.pow(1 - i / len, 3.2); }
    }
    return b;
  }
  function initAudio() {
    if (ctx) return;
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
    comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
    master = ctx.createGain(); master.gain.value = vol;
    comp.connect(master); master.connect(ctx.destination);
    dry = ctx.createGain(); dry.gain.value = 0.75; dry.connect(comp);
    verb = ctx.createConvolver(); verb.buffer = impulse(4.2);
    verbIn = ctx.createGain(); verbIn.gain.value = 0.55; verbIn.connect(verb);
    const wet = ctx.createGain(); wet.gain.value = 0.6; verb.connect(wet); wet.connect(comp);
    delay = ctx.createDelay(1); delay.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.28; const dl = ctx.createGain(); dl.gain.value = 0.18;
    delay.connect(fb); fb.connect(delay); delay.connect(dl); dl.connect(verbIn); dl.connect(dry);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    // iPhone: a looping silent <audio> moves the page to the media audio channel,
    // so the ring/silent switch does not mute the music.
    try {
      const sr = 8000, n = sr / 2, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
      w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
      silentEl = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
      silentEl.loop = true; silentEl.setAttribute('playsinline', ''); silentEl.play().catch(() => {});
    } catch (e) { /* not needed elsewhere */ }
  }
  function out(p) {
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (pan.pan) pan.pan.value = Math.max(-1, Math.min(1, p || 0));
    pan.connect(dry); pan.connect(verbIn);
    return pan;
  }
  function voice(e, at) {
    const f = hz(e.m), v = e.v;
    if (e.i === 'pad') {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.3;
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
      o1.type = 'sawtooth'; o2.type = 'triangle'; o1.frequency.value = f; o2.frequency.value = f; o1.detune.value = -7; o2.detune.value = 6;
      const a = Math.min(1.6, e.d * 0.4), end = at + e.d + 2;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.022 * v, at + a);
      g.gain.setValueAtTime(0.022 * v, at + e.d); g.gain.linearRampToValueAtTime(0, end);
      o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(out(e.p));
      o1.start(at); o2.start(at); o1.stop(end + 0.05); o2.stop(end + 0.05);
    } else if (e.i === 'bass') {
      const g = ctx.createGain(), o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const end = at + e.d + 1;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.09 * v, at + 0.4); g.gain.setTargetAtTime(0, at + e.d, 0.4);
      o.connect(g); g.connect(dry); o.start(at); o.stop(end + 1);
    } else if (e.i === 'sleigh') {
      const s = ctx.createBufferSource(), hp = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noiseBuf; hp.type = 'highpass'; hp.frequency.value = 7000;
      g.gain.setValueAtTime(0.05 * v, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
      s.connect(hp); hp.connect(g); g.connect(out(e.p)); s.start(at); s.stop(at + 0.15);
    } else { // FM bells: celesta, music box, tubular bell
      const P = { celesta: [4, 1.6, 2.4, 0.11], box: [7, 0.9, 1.6, 0.08], bell: [3.5, 2.5, 5, 0.07] }[e.i] || [4, 1.6, 2.4, 0.1];
      const car = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain();
      car.frequency.value = f; mod.frequency.value = f * P[0];
      mg.gain.setValueAtTime(f * P[1], at); mg.gain.exponentialRampToValueAtTime(f * 0.01, at + 0.6);
      mod.connect(mg); mg.connect(car.frequency);
      const dec = P[2] * Math.max(0.6, Math.min(1.4, 600 / f));
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(P[3] * v, at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dec);
      const o = out(e.p); car.connect(g); g.connect(o);
      if (e.i !== 'bell') g.connect(delay);
      car.start(at); mod.start(at); car.stop(at + dec + 0.05); mod.stop(at + dec + 0.05);
    }
  }

  // ---------- player ----------
  const cache = {};
  const get = i => cache[i] || (cache[i] = TRACKS[i].build());
  const store = (k, v) => { try { localStorage.setItem('ww.' + k, JSON.stringify(v)); } catch (e) {} };
  const load = (k, d) => { try { const v = localStorage.getItem('ww.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  let vol = load('vol', 0.7), loop = load('loop', 'all'), shuffle = load('shuffle', false);
  let cur = load('track', 0) % TRACKS.length, playing = false, started = false;
  let q = []; // scheduled tracks: {i, start (ctx time), idx (next event index)}
  let timer = null, listeners = [];
  const emit = () => listeners.forEach(f => f(state()));

  function nextIndex(i, manual) {
    if (loop === 'one' && !manual) return i;
    if (shuffle && TRACKS.length > 1) { let j; do { j = Math.floor(Math.random() * TRACKS.length); } while (j === i); return j; }
    const j = i + 1;
    if (j >= TRACKS.length) return loop === 'off' && !manual ? -1 : 0;
    return j;
  }
  function tick() {
    if (!ctx || !playing) return;
    const now = ctx.currentTime, horizon = now + 2.5;
    // queue the following track so it starts exactly when this one ends (gapless)
    const last = q[q.length - 1];
    if (last && last.start + get(last.i).len < horizon + 4) {
      const n = nextIndex(last.i, false);
      if (n >= 0) q.push({ i: n, start: last.start + get(last.i).len, idx: 0 });
    }
    q.forEach(s => {
      const ev = get(s.i).ev;
      while (s.idx < ev.length && s.start + ev[s.idx].t < horizon) {
        const at = s.start + ev[s.idx].t;
        if (at >= now - 0.05) voice(ev[s.idx], Math.max(at, now));
        s.idx++;
      }
    });
    // move the "current" pointer when a track boundary passes
    while (q.length > 1 && now >= q[1].start) { q.shift(); cur = q[0].i; store('track', cur); emit(); }
    if (q.length === 1 && now >= q[0].start + get(q[0].i).len) { // reached the end with loop off
      playing = false; q = []; cur = 0; emit();
    }
  }
  function startAt(i, offset) {
    cur = i; store('track', i);
    // silence what is already scheduled by swapping the output bus
    if (q.length) { const old = dry, oldV = verbIn; rebuildBus(); fade(old); fade(oldV); }
    const tr = get(i), now = ctx.currentTime + 0.08;
    const st = now - (offset || 0);
    let idx = 0; while (idx < tr.ev.length && st + tr.ev[idx].t < now - 0.01) idx++;
    q = [{ i, start: st, idx }];
    playing = true; tick(); emit();
  }
  function fade(node) { try { node.gain.setTargetAtTime(0, ctx.currentTime, 0.15); setTimeout(() => node.disconnect(), 1200); } catch (e) {} }
  function rebuildBus() {
    dry = ctx.createGain(); dry.gain.value = 0.75; dry.connect(comp);
    verbIn = ctx.createGain(); verbIn.gain.value = 0.55; verbIn.connect(verb);
  }
  function state() {
    const tr = TRACKS[cur];
    let pos = 0, len = 0;
    if (ctx && q.length) { len = get(q[0].i).len; pos = Math.max(0, Math.min(len, ctx.currentTime - q[0].start)); }
    else if (cache[cur]) len = cache[cur].len;
    return { i: cur, title: tr.title, by: tr.by, playing, pos, len, loop, shuffle, vol, started, list: TRACKS.map(t => ({ title: t.title, by: t.by })) };
  }

  const API = {
    tracks: TRACKS,
    state,
    on(f) { listeners.push(f); f(state()); },
    play() {
      initAudio(); started = true;
      if (silentEl) silentEl.play().catch(() => {});
      ctx.resume();
      if (!q.length) startAt(cur, 0);
      playing = true;
      if (!timer) timer = setInterval(tick, 200);
      emit();
    },
    pause() { if (!ctx) return; playing = false; ctx.suspend(); if (silentEl) silentEl.pause(); emit(); },
    toggle() { playing ? API.pause() : API.play(); },
    select(i) { initAudio(); started = true; ctx.resume(); if (silentEl) silentEl.play().catch(() => {}); if (!timer) timer = setInterval(tick, 200); startAt(i, 0); },
    next() { API.select(nextIndex(cur, true)); },
    prev() {
      if (ctx && q.length && ctx.currentTime - q[0].start > 4) return API.select(cur);
      API.select(shuffle ? nextIndex(cur, true) : (cur - 1 + TRACKS.length) % TRACKS.length);
    },
    seek(frac) { if (!ctx || !q.length) return; const len = get(cur).len; startAt(cur, frac * len); },
    setVolume(v) { vol = v; store('vol', v); if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05); emit(); },
    cycleLoop() { loop = loop === 'all' ? 'one' : loop === 'one' ? 'off' : 'all'; store('loop', loop); dropQueued(); emit(); },
    toggleShuffle() { shuffle = !shuffle; store('shuffle', shuffle); dropQueued(); emit(); }
  };
  // after a mode change, forget a queued-but-not-started next track so the new mode applies
  function dropQueued() {
    if (!ctx || q.length < 2) return;
    if (ctx.currentTime < q[1].start - 0.2) {
      // events of the queued track may already be scheduled in the next 2.5 s; restart the bus only if so
      if (q[1].idx > 0) { const old = dry, oldV = verbIn; rebuildBus(); fade(old); fade(oldV); const s = q[0]; const ev = get(s.i).ev; s.idx = 0; while (s.idx < ev.length && s.start + ev[s.idx].t < ctx.currentTime) s.idx++; }
      q.length = 1;
    }
  }
  setInterval(() => { if (playing) emit(); }, 1000);
  window.WinterMusic = API;
})();
