/* Code Tiles — accounts, friends, solo, multiplayer */
(() => {
const SUPABASE = { url: 'https://taugktxsoxjvospvugsz.supabase.co', key: 'sb_publishable__j-BvKxt03-gRKuMF0pcHg_hgRg4GxF' };
const EMAIL_DOMAIN = 'codetiles.local';

const $ = id => document.getElementById(id);
const cv = $('c'), ctx = cv.getContext('2d'), field = $('field'), msg = $('msg');
const LANES = 3;
// the lane colours are a set you pick, the same way the glyphs are
const PALETTES = [
  { id: 'classic', name: 'Classic', c: ['#5cc8ff', '#c084fc', '#ffa657'] },
  { id: 'neon', name: 'Neon', c: ['#2ff3d0', '#ff5fa2', '#ffe74c'] },
  { id: 'candy', name: 'Candy', c: ['#9bf6ff', '#ffadad', '#fdffb6'] },
  { id: 'forest', name: 'Forest', c: ['#7bdc8a', '#bde86b', '#4fc3a1'] },
  { id: 'sunset', name: 'Sunset', c: ['#ffd166', '#ff8c42', '#ef6f6c'] },
  { id: 'ice', name: 'Ice', c: ['#a8d8ff', '#cfd9e8', '#8fb8ff'] },
  { id: 'mono', name: 'Mono', c: ['#c6d2de', '#9aa8b8', '#78869a'] }
];
let COL = PALETTES[0].c.slice(), PALETTE = 'classic';
// a miss costs miss-rate x penalty, and the miss rate per second barely moves between
// modes, so the penalty alone sets the share of a round lost. 1.5s put 30s at 21.7%
// frozen against 13.5% for 20s; capping it at 1s brings the three into line.
const FREEZE_BY_MODE = { 10: .5, 20: 1, 30: 1 }, TILE_H = 100, SLIDE_SPEED = 1000;
const LOG_MIN = { 10: 1, 20: 1, 30: 1 };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

let sb = null, me = null, token = null;
function client() {
  if (!sb && window.supabase) {
    sb = window.supabase.createClient(SUPABASE.url, SUPABASE.key, { realtime: { params: { eventsPerSecond: 20 } } });
    // the library quietly refreshes the session about once an hour. without this the
    // token captured at load goes stale, and on a tab left open past that every
    // authenticated write - scores included - fails with nothing said
    try {
      sb.auth.onAuthStateChange((ev, session) => {
        token = session ? session.access_token : null;
        if (token) flushRuns();
      });
    } catch (e) {}
  }
  return sb;
}
// the session the library holds is the truth; ours can be an hour behind it
async function freshToken() {
  const c = client(); if (!c || !token) return token;
  try {
    const { data } = await c.auth.getSession();
    if (data && data.session) token = data.session.access_token;
  } catch (e) {}
  return token;
}
const headers = () => ({ apikey: SUPABASE.key, Authorization: 'Bearer ' + (token || SUPABASE.key) });
const jhead = () => ({ ...headers(), 'Content-Type': 'application/json' });

/* ---------- tile icons ---------- */
// themes swap the glyphs only: lane colours and the dark glyph fill stay as they are
// m:1 marks a picture glyph, which ignores fillStyle — MONO draws it dark instead
const MONO = 'grayscale(1) brightness(.5) contrast(1.6)';
const THEMES = [
  { id: 'brackets', name: 'Brackets', g: ['(', '[', '{'] },
  { id: 'tags', name: 'Tags', g: ['<', '/', '>'] },
  { id: 'arrows', name: 'Arrows', g: ['←', '↓', '→'] },
  { id: 'shell', name: 'Shell', g: ['$', '~', '>'] },
  { id: 'logic', name: 'Logic', g: ['∧', '∨', '¬'] },
  { id: 'math', name: 'Math', g: ['+', '−', '×'] },
  { id: 'dots', name: 'Punctuation', g: ['!', '?', '…'] },
  { id: 'greek', name: 'Greek', g: ['π', 'λ', 'Ω'] },
  { id: 'calc', name: 'Calculus', g: ['∫', '∑', '√'] },
  { id: 'sets', name: 'Sets', g: ['∈', '∪', '∅'] },
  { id: 'cards', name: 'Cards', g: ['♠', '♥', '♦'] },
  { id: 'chess', name: 'Chess', g: ['♞', '♜', '♛'] },
  { id: 'pets', name: 'Pets', m: 1, g: ['🐱', '🐶', '🐰'] },
  { id: 'farm', name: 'Farm', m: 1, g: ['🐮', '🐷', '🐔'] },
  { id: 'wild', name: 'Wild', m: 1, g: ['🦊', '🐼', '🐸'] },
  { id: 'space', name: 'Space', m: 1, g: ['🌙', '⭐', '🪐'] },
  { id: 'food', name: 'Food', m: 1, g: ['🍕', '🍔', '🍩'] }
];
let GLYPH = ['∫', '∑', '√'], THEME = 'calc', GMONO = false;
// a replay wears the other player's look without it becoming yours
let lookTmp = false;
function applyTheme(id) {
  const t = THEMES.find(x => x.id === id) || THEMES[0];
  THEME = t.id; GLYPH = t.g.slice(); GMONO = !!t.m;
  if (!lookTmp) ls.set('codeTilesTheme', THEME);
  const pad = $('pad'); if (pad) pad.classList.toggle('mono', GMONO);
  document.querySelectorAll('#pad button').forEach((b, i) => { if (b.firstChild) b.firstChild.nodeValue = GLYPH[i]; });
  if (!lookTmp) saveLook();
}
// your tiles and your hit sound ride along on your profile, so a friend looking at
// your card can see what you play with. fire and forget: it is decoration, not state.
function saveLook() {
  if (!me || !token) return;
  try {
    fetch(SUPABASE.url + '/rest/v1/profiles?id=eq.' + me.id, {
      method: 'PATCH', headers: { ...jhead(), Prefer: 'return=minimal' },
      body: JSON.stringify({ theme: THEME, sound: SOUND, palette: PALETTE })
    }).catch(() => {});
  } catch (e) {}
}
const themeName = id => (THEMES.find(t => t.id === id) || {}).name || 'Calculus';
const THEME_HTML = () => '<div id="thm" class="bnpicks">' + THEMES.map(t =>
  '<button class="thmpick' + (t.m ? ' mono' : '') + (THEME === t.id ? ' on' : '') + '" data-t="' + t.id + '">' +
  '<span class="thmg">' + t.g.map(g => '<i>' + esc(g) + '</i>').join('') + '</span>' +
  '<span class="thmn">' + t.name + '</span></button>').join('') + '</div>';
function bindTheme() {
  document.querySelectorAll('.thmpick').forEach(b => b.onclick = () => {
    applyTheme(b.dataset.t);
    document.querySelectorAll('.thmpick').forEach(x => x.classList.toggle('on', x === b));
    draw();
  });
}

/* ---------- keybinds ---------- */
const DEFAULT_BINDS = ['g', 'h', 'j'];
let BINDS = [...DEFAULT_BINDS];
try { const s = JSON.parse(ls.get('codeTilesBinds', 'null')); if (Array.isArray(s) && s.length === 3) BINDS = s; } catch (e) {}
let listening = -1, KEY = {};
const keyLabel = k => k === ' ' ? 'spc' : k.replace('arrow', '').slice(0, 5);
function rebuildKeys() {
  KEY = { arrowleft: 0, arrowdown: 1, arrowright: 2 };
  BINDS.forEach((k, i) => KEY[k] = i);
  document.querySelectorAll('#pad button').forEach((b, i) => b.querySelector('small').textContent = keyLabel(BINDS[i]).toUpperCase());
}
const KEYS_HTML = () => '<div id="keys">keys: ' + [0, 1, 2].map(i => '<button data-k="' + i + '" style="color:' + COL[i] + '">' + keyLabel(BINDS[i]) + '</button>').join('') + '<button class="reset">reset</button></div>';
function bindKeys() {
  document.querySelectorAll('#keys button[data-k]').forEach(b => b.addEventListener('click', () => {
    listening = +b.dataset.k;
    document.querySelectorAll('#keys button').forEach(x => x.classList.remove('listen'));
    b.classList.add('listen'); b.textContent = '...';
  }));
  const r = document.querySelector('#keys button.reset');
  if (r) r.addEventListener('click', () => { BINDS = [...DEFAULT_BINDS]; saveBinds(); });
}
function saveBinds() {
  ls.set('codeTilesBinds', JSON.stringify(BINDS)); rebuildKeys();
  const k = $('keys'); if (k) { k.outerHTML = KEYS_HTML(); bindKeys(); }
  listening = -1; field.focus();
}

/* ---------- helpers ---------- */
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
let AC = null;
let SFXON = ls.get('codeTilesSfx', '1') !== '0';
function beep(f, d = .08, type = 'square', g = .08) {
  if (!AC || !SFXON) return;
  try { const o = AC.createOscillator(), v = AC.createGain(); o.type = type; o.frequency.value = f; v.gain.setValueAtTime(g, AC.currentTime); v.gain.exponentialRampToValueAtTime(.0001, AC.currentTime + d); o.connect(v).connect(AC.destination); o.start(); o.stop(AC.currentTime + d); } catch (e) {}
}
function audioOn() { try { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); AC.resume(); } catch (e) {} }
// somebody turned up: two notes, so you hear it even if you looked away
function sfxFound() { beep(660, .1, 'triangle', .12); setTimeout(() => beep(990, .14, 'triangle', .12), 120); }
// someone dropped into your lobby: quieter than 'found', it is not your cue to do anything
function sfxJoin() { beep(520, .07, 'triangle', .09); setTimeout(() => beep(700, .1, 'triangle', .09), 90); }
// Original live-game Start sound.
function sfxStart() {
  if (!AC || !SFXON) return;
  try {
    const t = AC.currentTime, o = AC.createOscillator(), f = AC.createBiquadFilter(), v = AC.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(85, t); o.frequency.exponentialRampToValueAtTime(470, t + 0.26);
    f.type = 'lowpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(380, t); f.frequency.exponentialRampToValueAtTime(2800, t + 0.26);
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(0.21, t + 0.2);
    v.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    o.connect(f); f.connect(v); v.connect(AC.destination);
    o.start(t); o.stop(t + 0.44);
  } catch (e) {}
}
// Preserve the current matchmaking click pulse.
function sfxFindPulse() {
  if (!AC || !SFXON) return;
  try {
    const t = AC.currentTime;
    const o = AC.createOscillator(), f = AC.createBiquadFilter(), v = AC.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(238, t);
    o.frequency.exponentialRampToValueAtTime(153, t + .075);
    o.frequency.exponentialRampToValueAtTime(120, t + .30);
    f.type = 'lowpass'; f.Q.value = .85;
    f.frequency.setValueAtTime(1050, t);
    f.frequency.exponentialRampToValueAtTime(300, t + .22);
    v.gain.setValueAtTime(.0001, t);
    v.gain.exponentialRampToValueAtTime(.16, t + .028);
    v.gain.exponentialRampToValueAtTime(.042, t + .15);
    v.gain.exponentialRampToValueAtTime(.0001, t + .39);
    o.connect(f); f.connect(v); v.connect(AC.destination);
    o.start(t); o.stop(t + .40);
  } catch (e) {}
}
// backing out is not the same gesture as choosing something, so it does not get the same
// sound: shorter, quieter, falling away rather than landing
function sfxBack() {
  if (!AC || !SFXON) return;
  try {
    const t = AC.currentTime, o = AC.createOscillator(), v = AC.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(300, t); o.frequency.exponentialRampToValueAtTime(155, t + 0.04);
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(0.105, t + 0.005);
    v.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    o.connect(v); v.connect(AC.destination);
    o.start(t); o.stop(t + 0.06);
  } catch (e) {}
}
/* ---- the menu music ----
   a tactical loop rather than a tune: 32 bars at 112bpm built on a sixteenth-note
   ostinato that never stops, written out below and rendered once into a stereo
   buffer that then loops. the harmony barely moves; what changes across the 32
   bars is the filter, the percussion and the texture, which is what makes a pulse
   feel like an operation under way rather than a melody. rendering offline buys
   the delay bus and the compressor for no per-frame cost, and looping one buffer
   means moving between menus never restarts it. the render's tail is folded back
   over its own head, so the loop point has no seam. */
const MUSIC = { pcm: null, buf: null, src: null, g: null, on: false, busy: false };
let MUSICON = ls.get('codeTilesMusic', '1') !== '0';
const MUS_SR = 22050, MUS_BPM = 112;
const MUS_BEAT = 60 / MUS_BPM, MUS_BAR = MUS_BEAT * 4, MUS_16TH = MUS_BEAT / 4;
const MUS_BARS = 32, MUS_LOOP = MUS_BARS * MUS_BAR, MUS_TAIL = 3;
const D3 = 146.83, F3 = 174.61, G3 = 196.00, A3 = 220.00, C4 = 261.63;
// the whole piece stands on these two bars: sixteenths, 0 for a rest
const MUS_SEQ = [
  [D3, 0, D3, A3, 0, D3, C4, 0, D3, 0, A3, D3, 0, F3, 0, A3],
  [D3, 0, D3, A3, 0, D3, C4, 0, D3, 0, A3, D3, 0, G3, 0, C4]
];
// which sixteenths lean and which hold back. the accents are the whole difference
// between a sequence that drives and one that idles
const MUS_ACC = [0, 3, 6, 11, 13];
// the floor underneath. D for most of the loop, Bb and C passing through without
// the ostinato above ever moving off its own notes
const MUS_ROOT = { d: 73.42, bb: 58.27, c: 65.41 };
function musNoise(c, secs, decay) {
  const n = (c.sampleRate * secs) | 0, b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
  }
  return b;
}
// the pulse itself: one saw under a resonant lowpass, which is the whole of that
// rounded analogue sequencer sound, with the envelope the brief asks for - 5ms up,
// 140ms down to a hair of sustain, 60ms gone
function musPulse(c, dest, hz, t, amp, cut) {
  const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
  o.type = 'sawtooth'; o.frequency.value = hz;
  f.type = 'lowpass'; f.Q.value = 8;
  // a little movement inside every note, so the filter breathes with the rhythm
  f.frequency.setValueAtTime(cut, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(300, cut * 0.6), t + 0.16);
  const S = Math.max(amp * 0.05, 0.00001), dEnd = t + 0.145;
  g.gain.setValueAtTime(0.00001, t);
  g.gain.linearRampToValueAtTime(amp, t + 0.005);
  g.gain.exponentialRampToValueAtTime(S, dEnd);
  g.gain.exponentialRampToValueAtTime(0.00001, dEnd + 0.06);
  o.connect(f); f.connect(g); g.connect(dest);
  o.start(t); o.stop(dEnd + 0.08);
}
// the sub: deep, held down, and never allowed to bloom into anything warm
function musSub(c, dest, hz, t, len, amp) {
  const o = c.createOscillator(), o2 = c.createOscillator(), g2 = c.createGain();
  const f = c.createBiquadFilter(), g = c.createGain();
  o.type = 'sine'; o.frequency.value = hz;
  o2.type = 'sine'; o2.frequency.value = hz * 2; g2.gain.value = 0.3;
  f.type = 'lowpass'; f.frequency.value = 220; f.Q.value = 0.6;
  g.gain.setValueAtTime(0.00001, t);
  g.gain.linearRampToValueAtTime(amp, t + 0.03);
  g.gain.setValueAtTime(amp, t + len * 0.7);
  g.gain.exponentialRampToValueAtTime(0.00001, t + len);
  o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(dest);
  o.start(t); o2.start(t); o.stop(t + len + 0.02); o2.stop(t + len + 0.02);
}
// a muted kick, felt rather than heard, which is what keeps it under the pulse
function musKick(c, dest, t, amp) {
  const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
  o.type = 'sine';
  o.frequency.setValueAtTime(96, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.085);
  f.type = 'lowpass'; f.frequency.value = 180;
  g.gain.setValueAtTime(0.00001, t);
  g.gain.linearRampToValueAtTime(amp, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.00001, t + 0.2);
  o.connect(f); f.connect(g); g.connect(dest);
  o.start(t); o.stop(t + 0.22);
}
// metallic ticks: noise squeezed down to a sliver of spectrum, off to one side
function musTick(c, dest, nb, t, amp, pan, hz) {
  const s = c.createBufferSource(), f = c.createBiquadFilter();
  const g = c.createGain(), p = c.createStereoPanner();
  s.buffer = nb;
  f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = 14;
  g.gain.setValueAtTime(amp, t);
  g.gain.exponentialRampToValueAtTime(0.00001, t + 0.045);
  p.pan.value = pan;
  s.connect(f); f.connect(g); g.connect(p); p.connect(dest);
  s.start(t); s.stop(t + 0.05);
}
// the accent that reads as something having just happened: high, bright, brief
function musBlip(c, dest, hz, t, amp, pan) {
  const o = c.createOscillator(), g = c.createGain();
  const f = c.createBiquadFilter(), p = c.createStereoPanner();
  o.type = 'triangle'; o.frequency.value = hz;
  f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = 4;
  g.gain.setValueAtTime(0.00001, t);
  g.gain.linearRampToValueAtTime(amp, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.00001, t + 0.34);
  o.connect(f); f.connect(g); g.connect(p); p.connect(dest);
  p.pan.value = pan;
  o.start(t); o.stop(t + 0.36);
}
// the room the operation is happening in: a narrow band of noise, barely there
function musAir(c, dest, nb, t, len, amp, hz) {
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = nb; s.loop = true;
  f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = 1.6;
  g.gain.setValueAtTime(0.00001, t);
  g.gain.linearRampToValueAtTime(amp, t + len * 0.45);
  g.gain.linearRampToValueAtTime(0.00001, t + len);
  s.connect(f); f.connect(g); g.connect(dest);
  s.start(t); s.stop(t + len + 0.02);
}
// no AudioContext needed to render: this runs at load, while the page is still being
// read, so the piece is sitting ready by the time anything is clicked
function musRender() {
  if (MUSIC.pcm || MUSIC.busy) return;
  if (typeof OfflineAudioContext === 'undefined') return;
  MUSIC.busy = true;
  try {
    const c = new OfflineAudioContext(2, Math.ceil((MUS_LOOP + MUS_TAIL) * MUS_SR), MUS_SR);
    const dry = c.createGain(), comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 20; comp.ratio.value = 3.2;
    comp.attack.value = 0.006; comp.release.value = 0.18;
    dry.connect(comp); comp.connect(c.destination);
    // the ostinato gets a delay of its own: three sixteenths one way, five the
    // other, quiet enough to read as depth rather than as echoes
    const seqBus = c.createGain(), ds = c.createGain();
    ds.gain.value = 0.26; seqBus.connect(dry); seqBus.connect(ds);
    [[MUS_16TH * 3, -0.6, 0.26], [MUS_16TH * 5, 0.6, 0.2]].forEach(d => {
      const dl = c.createDelay(1.5), fb = c.createGain(), lp = c.createBiquadFilter();
      const lvl = c.createGain(), p = c.createStereoPanner();
      dl.delayTime.value = d[0]; fb.gain.value = 0.22; p.pan.value = d[1];
      lp.type = 'lowpass'; lp.frequency.value = 1600; lvl.gain.value = d[2];
      ds.connect(dl); dl.connect(fb); fb.connect(dl);
      dl.connect(lp); lp.connect(lvl); lvl.connect(p); p.connect(dry);
    });
    const nb = musNoise(c, 0.25, 1.1), air = musNoise(c, 2.0, 0);
    for (let bar = 0; bar < MUS_BARS; bar++) {
      const t0 = bar * MUS_BAR, seq = MUS_SEQ[bar % 2];
      // the arrangement. everything is a function of where we are in the 32, and
      // every curve meets itself at the seam, so the loop never lands on a step.
      // the pulse never drops below 60 per cent: it is the one thing always there
      const shape = 0.5 - 0.5 * Math.cos(Math.PI * 2 * bar / MUS_BARS);
      const body = 0.6 + 0.4 * shape;
      // two filter sweeps a loop, which is where most of the movement comes from
      const swept = 0.5 - 0.5 * Math.cos(Math.PI * 4 * bar / MUS_BARS);
      const cut = 900 + 620 * swept;
      const drums = bar >= 6 && bar < 30 ? Math.min(1, (bar - 5) / 3, (30 - bar) / 2) : 0;
      for (let st = 0; st < 16; st++) {
        const hz = seq[st];
        if (!hz) continue;
        const acc = MUS_ACC.indexOf(st) >= 0;
        musPulse(c, seqBus, hz, t0 + st * MUS_16TH,
          (acc ? 0.15 : 0.085) * body, acc ? Math.min(1800, cut * 1.3) : cut);
      }
      // the root moves three times in the whole loop and never takes the ostinato
      // with it, which is what keeps the harmony from turning into a progression
      const root = bar >= 16 && bar < 20 ? MUS_ROOT.bb : bar >= 24 && bar < 28 ? MUS_ROOT.c : MUS_ROOT.d;
      musSub(c, dry, root, t0, MUS_BEAT * 1.7, 0.2 * body);
      musSub(c, dry, root, t0 + MUS_BEAT * 2, MUS_BEAT * 1.7, 0.17 * body);
      if (drums > 0) {
        musKick(c, dry, t0, 0.17 * drums);
        musKick(c, dry, t0 + MUS_BEAT * 2, 0.15 * drums);
        [2, 6, 7, 10, 14].forEach((s2, k) =>
          musTick(c, dry, nb, t0 + s2 * MUS_16TH, 0.021 * drums,
            k % 2 ? 0.45 : -0.45, k % 2 ? 5200 : 3900));
      }
      // a mark at the top of every fourth bar, with a second answering it
      if (bar % 4 === 0 && bar >= 8 && bar < 30)
        musBlip(c, seqBus, bar % 8 === 0 ? 587.33 : 783.99, t0, 0.05 * body, bar % 8 === 0 ? -0.35 : 0.35);
      if (bar % 8 === 4) musAir(c, dry, air, t0, MUS_BAR * 4, 0.013 * body, bar % 16 === 4 ? 1400 : 2300);
    }
    c.startRendering().then(r => {
      // fold the tail back over the head: the delay and the last sub carry across
      // the loop point instead of being cut off at it
      const n = Math.round(MUS_LOOP * MUS_SR), pcm = [];
      for (let k = 0; k < 2; k++) {
        const src = r.getChannelData(k), dst = new Float32Array(n);
        dst.set(src.subarray(0, n));
        for (let i = n; i < src.length; i++) dst[i - n] += src[i];
        pcm.push(dst);
      }
      MUSIC.pcm = pcm; MUSIC.busy = false;
      musicStart();
    }).catch(() => { MUSIC.busy = false; });
  } catch (e) { MUSIC.busy = false; }
}
function musicStart() {
  if (!MUSICON || !AC) return;
  if (!MUSIC.buf) {
    if (!MUSIC.pcm) return musRender();
    MUSIC.buf = AC.createBuffer(2, MUSIC.pcm[0].length, MUS_SR);
    MUSIC.buf.getChannelData(0).set(MUSIC.pcm[0]);
    MUSIC.buf.getChannelData(1).set(MUSIC.pcm[1]);
  }
  const t = AC.currentTime;
  if (!MUSIC.src) {
    // one source for the whole session: stopping is a fade, never a restart, so coming
    // back from a run picks the piece up where it had got to
    const g = AC.createGain(), s = AC.createBufferSource();
    g.gain.setValueAtTime(0.00001, t);
    g.connect(AC.destination);
    s.buffer = MUSIC.buf; s.loop = true; s.connect(g); s.start(t);
    MUSIC.src = s; MUSIC.g = g;
  }
  if (MUSIC.on) return;
  MUSIC.on = true;
  MUSIC.g.gain.cancelScheduledValues(t);
  MUSIC.g.gain.setValueAtTime(Math.max(MUSIC.g.gain.value, 0.00001), t);
  MUSIC.g.gain.exponentialRampToValueAtTime(0.114, t + 0.9);
}
function musicStop(fade) {
  if (!MUSIC.on || !MUSIC.g) return;
  MUSIC.on = false;
  const t = AC.currentTime, d = fade === undefined ? 1.1 : fade;
  try {
    MUSIC.g.gain.cancelScheduledValues(t);
    MUSIC.g.gain.setValueAtTime(Math.max(MUSIC.g.gain.value, 0.00001), t);
    MUSIC.g.gain.exponentialRampToValueAtTime(0.00001, t + d);
  } catch (e) {}
}
const SFX_HTML = () => '<div class="bnpicks">' + [['1', '\ud83d\udd0a', 'On'], ['0', '\ud83d\udd07', 'Off']].map(o =>
  '<button class="thmpick sfxpick' + (SFXON === (o[0] === '1') ? ' on' : '') + '" data-s2="' + o[0] + '">' +
  '<span class="sndi">' + o[1] + '</span><span class="thmn">' + o[2] + '</span></button>').join('') + '</div>';
function bindSfxOn() {
  document.querySelectorAll('.sfxpick').forEach(b => b.onclick = () => {
    SFXON = b.dataset.s2 === '1';
    ls.set('codeTilesSfx', b.dataset.s2);
    document.querySelectorAll('.sfxpick').forEach(x => x.classList.toggle('on', x === b));
    if (SFXON) { audioOn(); sfxPress(); }
  });
}
const MUSIC_HTML = () => '<div class="bnpicks">' + [['1', '\ud83c\udfb5', 'On'], ['0', '\ud83d\udd07', 'Off']].map(o =>
  '<button class="thmpick muspick' + (MUSICON === (o[0] === '1') ? ' on' : '') + '" data-m="' + o[0] + '">' +
  '<span class="sndi">' + o[1] + '</span><span class="thmn">' + o[2] + '</span></button>').join('') + '</div>';
function bindMusic() {
  document.querySelectorAll('.muspick').forEach(b => b.onclick = () => {
    MUSICON = b.dataset.m === '1';
    ls.set('codeTilesMusic', b.dataset.m);
    document.querySelectorAll('.muspick').forEach(x => x.classList.toggle('on', x === b));
    if (MUSICON) audioOn(); else musicStop(0.35);
  });
}
// one tick decides it, so no screen has to remember to turn it off
setInterval(() => {
  if (!AC) return;
  // chrome can hand back a suspended context, which is why switching tabs and back
  // sometimes 'fixed' it. nudge it every tick instead of waiting for that.
  if (AC.state === 'suspended') { try { AC.resume(); } catch (e) {} }
  const quiet = !MUSICON || running || REPLAY || TUTOR || document.hidden ||
    MP.phase === 'countdown' || MP.phase === 'playing';
  if (quiet) musicStop(0.5); else musicStart();
}, 250);
// kick the render off now rather than on the first press
musRender();
// and open the audio context now rather than on the first press. a browser that has
// never played sound on this page hands back a suspended one, which the tick above
// resumes the moment anything is touched; one that has hands it back already running,
// and then the music is going before a single thing has been pressed.
audioOn();
// something heavy landing on loose rock: a sine falling through the floor with a
// short grinding tail over it, cut off rather than allowed to ring
function sfxCrash() {
  if (!AC || !SFXON) return;
  try {
    const t = AC.currentTime;
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(125, t); o.frequency.exponentialRampToValueAtTime(31, t + 0.3);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + 0.8);
    const len = 0.42, buf = AC.createBuffer(1, (AC.sampleRate * len) | 0, AC.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      const x = i / d.length;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - x, 1.7);
    }
    const src = AC.createBufferSource(); src.buffer = buf;
    const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 6;
    f.frequency.setValueAtTime(950, t); f.frequency.exponentialRampToValueAtTime(150, t + 0.35);
    const ng = AC.createGain(); ng.gain.value = 0.3;
    src.connect(f); f.connect(ng); ng.connect(AC.destination); src.start(t);
  } catch (e) {}
}
// winning something should sound like winning it: a rising major figure over a swell
function sfxWin() {
  if (!AC || !SFXON) return;
  try {
    const t = AC.currentTime;
    // a low hit first, so the figure lands on something rather than floating in
    const boom = AC.createOscillator(), bg = AC.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(130.81, t); boom.frequency.exponentialRampToValueAtTime(65.41, t + 0.5);
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.exponentialRampToValueAtTime(0.22, t + 0.015);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    boom.connect(bg); bg.connect(AC.destination); boom.start(t); boom.stop(t + 1.2);
    [[0, 392.00], [0.1, 523.25], [0.2, 659.25], [0.3, 783.99], [0.42, 1046.50]].forEach(n => {
      [['triangle', 0.1, 1.6], ['sine', 0.055, 2.3]].forEach(voice => {
        const o = AC.createOscillator(), v = AC.createGain(), st = t + n[0];
        o.type = voice[0]; o.frequency.value = n[1];
        v.gain.setValueAtTime(0.0001, st);
        v.gain.exponentialRampToValueAtTime(voice[1], st + 0.025);
        v.gain.exponentialRampToValueAtTime(0.0001, st + voice[2]);
        o.connect(v); v.connect(AC.destination); o.start(st); o.stop(st + voice[2] + 0.05);
      });
    });
    const o = AC.createOscillator(), v = AC.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(98, t); o.frequency.linearRampToValueAtTime(196, t + 0.5);
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(0.1, t + 0.3);
    v.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    o.connect(v); v.connect(AC.destination); o.start(t); o.stop(t + 1.9);
    // the chord the figure was climbing towards, held under everything as it decays
    [196.00, 246.94, 293.66, 392.00].forEach(hz => {
      const c = AC.createOscillator(), cg = AC.createGain(), st = t + 0.42;
      c.type = 'triangle'; c.frequency.value = hz; c.detune.value = (Math.random() * 8) - 4;
      cg.gain.setValueAtTime(0.0001, st);
      cg.gain.exponentialRampToValueAtTime(0.038, st + 0.18);
      cg.gain.exponentialRampToValueAtTime(0.0001, st + 2.4);
      c.connect(cg); cg.connect(AC.destination); c.start(st); c.stop(st + 2.5);
    });
  } catch (e) {}
}
// and look like it: paper thrown in the air, which the field clears up after itself
function celebrate() {
  const old = $('cele'); if (old) old.remove();
  const box = document.createElement('div');
  box.id = 'cele';
  const cols = ['#ffcc4d', '#5cc8ff', '#c084fc', '#4ade80', '#ff5c6c', '#ffa657'];
  let h = '<div class="flash"></div><div class="ring"></div><div class="ring b"></div><div class="ring c"></div>';
  for (let i = 0; i < 120; i++) {
    h += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;' +
      'background:' + cols[(Math.random() * cols.length) | 0] + ';' +
      '--dx:' + ((Math.random() * 160) - 80).toFixed(0) + 'px;' +
      '--rot:' + ((Math.random() * 900) - 450).toFixed(0) + 'deg;' +
      '--dur:' + (2.1 + Math.random() * 1.9).toFixed(2) + 's;' +
      '--dl:' + (Math.random() * 0.7).toFixed(2) + 's;' +
      'width:' + (5 + Math.random() * 6).toFixed(0) + 'px;' +
      'height:' + (8 + Math.random() * 8).toFixed(0) + 'px"></i>';
  }
  box.innerHTML = h;
  field.appendChild(box);
  setTimeout(() => { if (box.isConnected) box.remove(); }, 4600);
}
// every other press: short, dry, pitched down so it reads as a button and not a note
function sfxPress() {
  if (!AC || !SFXON) return;
  try {
    const t = AC.currentTime, o = AC.createOscillator(), v = AC.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(560, t); o.frequency.exponentialRampToValueAtTime(240, t + 0.055);
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(0.16, t + 0.007);
    v.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
    o.connect(v); v.connect(AC.destination);
    o.start(t); o.stop(t + 0.1);
  } catch (e) {}
}
// one listener per container beats a line in every handler: anything you press off the
// board answers back, and the button that starts a run answers differently
const BACKBTN = new Set(['bk', 'dcan', 'ivx', 'mateoff']);
// Same acquisition chirp on Start and Find opponent(s)/players.
function bindTargetHover(button) {
  if (!button) return;
  let lastHover = -Infinity;
  button.addEventListener('pointerenter', e => {
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    if (!SFXON || !AC || AC.state !== 'running' || performance.now() - lastHover < 250) return;
    lastHover = performance.now();
    try {
      const t = AC.currentTime;
      const o = AC.createOscillator(), v = AC.createGain(), f = AC.createBiquadFilter();
      o.type = 'triangle';
      o.frequency.setValueAtTime(440, t);
      o.frequency.exponentialRampToValueAtTime(960, t + .055);
      o.frequency.setValueAtTime(1240, t + .067);
      o.frequency.exponentialRampToValueAtTime(790, t + .135);
      f.type = 'lowpass'; f.frequency.value = 2500;
      v.gain.setValueAtTime(.0001, t);
      v.gain.exponentialRampToValueAtTime(.055, t + .008);
      v.gain.exponentialRampToValueAtTime(.018, t + .06);
      v.gain.exponentialRampToValueAtTime(.048, t + .074);
      v.gain.exponentialRampToValueAtTime(.0001, t + .15);
      o.connect(f); f.connect(v); v.connect(AC.destination);
      o.start(t); o.stop(t + .16);
    } catch (e) {}
  });
}
// Short electronic selection confirmation, distinct from the Start pulse.
function sfxModeLock() {
  if (!AC || !SFXON) return;
  try {
    const t = AC.currentTime, o = AC.createOscillator(), v = AC.createGain(), f = AC.createBiquadFilter();
    o.type = 'triangle';
    o.frequency.setValueAtTime(460,t);
    o.frequency.exponentialRampToValueAtTime(1080,t+.038);
    o.frequency.setValueAtTime(820,t+.045);
    o.frequency.exponentialRampToValueAtTime(520,t+.13);
    f.type='lowpass'; f.frequency.value=1900;
    v.gain.setValueAtTime(.0001,t);
    v.gain.exponentialRampToValueAtTime(.067,t+.006);
    v.gain.exponentialRampToValueAtTime(.018,t+.038);
    v.gain.exponentialRampToValueAtTime(.075,t+.05);
    v.gain.exponentialRampToValueAtTime(.0001,t+.145);
    o.connect(f); f.connect(v); v.connect(AC.destination);
    o.start(t); o.stop(t+.15);
  } catch(e) {}
}
function uiClick(e) {
  const b = e.target && e.target.closest ? e.target.closest('button') : null;
  if (!b || b.disabled || REPLAY) return;
  audioOn();
  if (b.id === 'newsview' || b.classList.contains('npg')) return;   // the paper makes its own sound
  if (BACKBTN.has(b.id)) sfxBack();
  else if (b.matches('#modes button[data-d], .dmbtn[data-dm]')) sfxModeLock();
  else if (b.id === 'go' || b.id === 'startm' || b.id === 'dfind') sfxStart();
  else sfxPress();
}
// one reusable slice of white noise: the grit behind drums, punches and clicks
let NOISE = null;
function noise(d, g, hp, lp) {
  if (!AC || !SFXON) return;
  try {
    if (!NOISE) {
      NOISE = AC.createBuffer(1, (AC.sampleRate * .4) | 0, AC.sampleRate);
      const a = NOISE.getChannelData(0);
      for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
    }
    const t = AC.currentTime, src = AC.createBufferSource(), v = AC.createGain();
    src.buffer = NOISE;
    let n = src;
    if (hp) { const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp; n = n.connect(f); }
    if (lp) { const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; n = n.connect(f); }
    v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(.0001, t + d);
    n.connect(v).connect(AC.destination); src.start(t); src.stop(t + d);
  } catch (e) {}
}
// a tone that slides from one pitch to another: thuds, pops, lasers
function swoop(f0, f1, d, type, g) {
  if (!AC) return;
  try {
    const t = AC.currentTime, o = AC.createOscillator(), v = AC.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(1, f0), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + d);
    v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(v).connect(AC.destination); o.start(t); o.stop(t + d);
  } catch (e) {}
}
const NOTES = [262, 294, 330, 349, 392, 440, 494, 523, 587, 659];
// sound packs: a set of three, one sound per lane, chosen whole like the key sets.
// classic is the original climbing scale, so it is the one set that ignores the lane.
const SOUNDS = [
  { id: 'classic', name: 'Classic', i: '\uD83C\uDFB5', hit: () => beep(NOTES[note++ % NOTES.length], .1, 'triangle', .08) },
  { id: 'piano', name: 'Piano', i: '\uD83C\uDFB9', hit: l => { const f = [523.25, 659.25, 783.99][l];
      beep(f, .45, 'triangle', .09); beep(f * 2, .22, 'sine', .03); } },
  { id: 'drums', name: 'Drums', i: '\uD83E\uDD41', hit: l => { if (l === 0) swoop(155, 45, .18, 'sine', .15);
      else if (l === 1) { noise(.13, .10, 1400, 0); swoop(250, 170, .08, 'triangle', .06); }
      else noise(.05, .10, 7000, 0); } },
  { id: 'fight', name: 'Fight', i: '\uD83E\uDD4A', hit: l => { if (l === 0) { swoop(190, 60, .1, 'square', .11); noise(.06, .08, 300, 2200); }
      else if (l === 1) { swoop(120, 40, .16, 'sine', .13); noise(.09, .06, 200, 1500); }
      else { noise(.07, .10, 2500, 0); swoop(900, 300, .07, 'sawtooth', .04); } } },
  { id: 'pop', name: 'Pop', i: '\uD83E\uDEE7', hit: l => { const f = [420, 540, 680][l]; swoop(f * .55, f * 1.9, .07, 'sine', .14); } },
  { id: 'click', name: 'Click', i: '\u2328\uFE0F', hit: l => { noise(.022, .12, [2600, 3400, 4400][l], 0); beep([1500, 1800, 2200][l], .02, 'square', .045); } },
  { id: 'arcade', name: 'Arcade', i: '\uD83D\uDC7E', hit: l => { const f = [440, 587, 740][l]; swoop(f, f * 1.6, .07, 'square', .13); } },
  { id: 'laser', name: 'Laser', i: '\uD83D\uDEF8', hit: l => { const f = [1400, 1750, 2100][l]; swoop(f, f * .25, .14, 'sawtooth', .13); } }
];
let SOUND = 'classic';
function applyPalette(id) {
  const p = PALETTES.find(x => x.id === id) || PALETTES[0];
  PALETTE = p.id; COL = p.c.slice();
  // the pad reads them from here, so the keys match the tiles without a redraw
  const r = document.documentElement.style;
  COL.forEach((c, i) => r.setProperty('--l' + (i + 1), c));
  if (lookTmp) return draw();
  ls.set('codeTilesPal', PALETTE); saveLook(); draw();
}
const PAL_HTML = () => '<div id="pal" class="bnpicks">' + PALETTES.map(p =>
  '<button class="bnpick palpick' + (PALETTE === p.id ? ' on' : '') + '" data-pal="' + p.id + '">' +
  '<span class="swat">' + p.c.map(c => '<i style="background:' + c + '"></i>').join('') + '</span>' +
  p.name + '</button>').join('') + '</div>';
function bindPal() {
  document.querySelectorAll('[data-pal]').forEach(b => b.onclick = () => {
    applyPalette(b.dataset.pal);
    document.querySelectorAll('[data-pal]').forEach(x => x.classList.toggle('on', x === b));
  });
}
function applySound(id) { SOUND = (SOUNDS.find(x => x.id === id) || SOUNDS[0]).id; if (lookTmp) return; ls.set('codeTilesSound', SOUND); saveLook(); }
const soundName = id => (SOUNDS.find(t => t.id === id) || {}).name || 'Classic';
function sfxHit(l) { if (rpMute || !SFXON) return; (SOUNDS.find(x => x.id === SOUND) || SOUNDS[0]).hit(l); }
const SOUND_HTML = () => '<div id="snd" class="bnpicks">' + SOUNDS.map(t =>
  '<button class="thmpick sndpick' + (SOUND === t.id ? ' on' : '') + '" data-s="' + t.id + '">' +
  '<span class="sndi">' + t.i + '</span><span class="thmn">' + t.name + '</span></button>').join('') + '</div>';
function bindSound() {
  document.querySelectorAll('.sndpick').forEach(b => b.onclick = () => {
    audioOn(); applySound(b.dataset.s);
    document.querySelectorAll('.sndpick').forEach(x => x.classList.toggle('on', x === b));
    // play the set straight through, so you hear all three before committing to it
    [0, 1, 2].forEach(l => setTimeout(() => sfxHit(l), l * 150));
  });
}

let W = 0, H = 0, dpr = 1;
function resize() { const r = cv.getBoundingClientRect(); dpr = devicePixelRatio || 1; W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
addEventListener('resize', resize); resize();
const laneX = l => l * W / LANES;
function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

/* ---------- game ---------- */
// 20s is where a first run should land: 10 is over before it teaches you anything,
// 30 is a long time to be bad at something you have never played
let DURATION = +ls.get('codeTilesMode', 20) || 20;
// the tutorial drives the real field, so it has to be told not to record
let TUTOR = false;
let tiles = [], score = 0, best = 0, timeLeft = DURATION, running = false, started = false, waitForFirstKey = true;
let last = 0, freeze = 0, frozenTotal = 0, misses = 0, wrongLane = -1, offset = 0, note = 0, lastLane = -1;
let rng = Math.random, onRoundEnd = null;
const FREEZE = () => FREEZE_BY_MODE[DURATION] || 1;

function loadBest() { best = +ls.get('codeTilesSprint' + DURATION, 0) || 0; $('best').textContent = best; }
function projected() { const active = (DURATION - timeLeft) - frozenTotal; return active > .5 ? Math.round(score / active * DURATION) : null; }
function hud() {
  $('score').textContent = score;
  const p = projected(); $('proj').textContent = p !== null ? '(' + p + ')' : '';
  const tm = $('timer'); tm.textContent = Math.max(0, timeLeft).toFixed(1);
  const low = running && timeLeft <= 5, warn = running && timeLeft > 5 && timeLeft <= 10;
  tm.classList.toggle('low', low); tm.classList.toggle('warn', warn);
  $('bgred').style.opacity = running ? Math.min(1, Math.max(0, (10 - timeLeft) / 10)) : 0;
}
function addTile() { let lane; do { lane = Math.floor(rng() * LANES); } while (lane === lastLane && rng() < .6); lastLane = lane; tiles.push(lane); }
function startRun(opts) {
  lbMode = DURATION; lbFresh = false;
  opts = opts || {};
  audioOn();
  // the tick would not notice for up to half a second, which is long enough to hear:
  // the run itself says so, and takes the music with it on the way in
  musicStop(0.25);
  bump(PRACTICE || TUTOR || TRACE.on ? 'run:practice' : 'run:' + DURATION);
  // a run with no seed cannot be played back, so solo runs get one of their own
  const seed = opts.seed !== undefined ? opts.seed : (Math.random() * 4294967296) >>> 0;
  rng = mulberry32(seed);
  rec = { v: 1, s: seed, d: DURATION, t: THEME, k: SOUND, c: PALETTE, p: [] };
  recT0 = 0;
  onRoundEnd = opts.onEnd || null;
  waitForFirstKey = !opts.autoStart;
  tiles = []; score = 0; timeLeft = DURATION; freeze = 0; frozenTotal = 0; misses = 0; wrongLane = -1;
  offset = 0; note = 0; lastLane = -1;
  running = true; started = !!opts.autoStart; last = performance.now();
  for (let i = 0; i < 24; i++) addTile();
  msg.style.display = 'none'; escHint(false); hud(); resize(); field.focus();
  requestAnimationFrame(loop);
}
function press(l) {
  if (TUT.wait >= 0) return TUT.onKey(l);
  if (REPLAY && !rpFeed) return;   // you are watching this one, not playing it
  if (!running || freeze > 0) return;
  // the whole recording: when each key went down, and which one. the tiles come back
  // from the seed, so this is all a run needs to be watched again
  if (rec && rec.p.length < 4000) {
    if (!recT0) recT0 = performance.now();
    rec.p.push(Math.round(performance.now() - recT0), l);
  }
  started = true;
  if (tiles[0] === l) {
    tiles.shift(); addTile(); score++; offset += TILE_H;
    sfxHit(l);
    if (wrongLane >= 0) wrongLane = -1;
  } else { freeze = FREEZE(); misses++; wrongLane = l; beep(110, .3, 'sawtooth', .1); }
  hud();
}
function loop(now) {
  if (!running || REPLAY) return;
  const dt = Math.min((now - last) / 1000, .05); last = now;
  if (started) timeLeft -= dt;
  offset = Math.max(0, offset - SLIDE_SPEED * dt);
  if (freeze > 0) { frozenTotal += Math.min(freeze, dt); freeze -= dt; if (freeze <= 0) { freeze = 0; wrongLane = -1; } }
  hud(); draw();
  if (timeLeft <= 0) { timeLeft = 0; running = false; hud(); return finish(); }
  requestAnimationFrame(loop);
}
function finish() {
  beep(523, .15, 'triangle', .1); setTimeout(() => beep(659, .15, 'triangle', .1), 120); setTimeout(() => beep(784, .3, 'triangle', .1), 240);
  // practice, the tutorial and a trace are inert: no row written, and your best does
  // not move. a trace is a known seed, so it is a measurement, not a score
  const inert = PRACTICE || TUTOR || TRACE.on || PREVIEW || MP.hasAI();
  const pb = !inert && score > best;
  if (pb) { best = score; ls.set('codeTilesSprint' + DURATION, best); $('best').textContent = best; }
  bump(inert ? 'done:practice' : 'done:' + DURATION);
  const logging = inert ? null : logRun(DURATION, score, misses, rec);
  if (onRoundEnd) { const cb = onRoundEnd; onRoundEnd = null; cb(score); return; }
  soloResult(pb, logging);
}
// Preview tile finish: render the three lane textures once per look/size.
// Movement and opacity are still driven by the existing game engine.
let ctTileCacheKey = '', ctTileCache = [];
function polishedTile(lane, width) {
  const h = TILE_H - 6, density = Math.min(dpr || 1, 2);
  const key = [width, density, THEME, PALETTE, ...COL, ...GLYPH, GMONO].join('|');
  if (key !== ctTileCacheKey) { ctTileCacheKey = key; ctTileCache = []; }
  if (ctTileCache[lane]) return ctTileCache[lane];
  const image = document.createElement('canvas');
  image.width = Math.max(1, Math.ceil(width * density)); image.height = Math.ceil(h * density);
  const p = image.getContext('2d');
  if (!p) return null;
  p.setTransform(image.width / width, 0, 0, image.height / h, 0, 0);
  const colour = COL[lane], radius = Math.min(10, width / 2, h / 2);
  const path = (x,y,w,hh,r) => roundRect2(p,x,y,w,hh,Math.max(0,Math.min(r,w/2,hh/2)));
  // Coloured glass body, broad upper reflection and darker lower bevel.
  path(0,0,width,h,radius); p.save(); p.clip();
  p.fillStyle = colour; p.fillRect(0,0,width,h);
  const glass = p.createLinearGradient(0,0,0,h);
  glass.addColorStop(0,'rgba(255,255,255,.43)');
  glass.addColorStop(.11,'rgba(255,255,255,.19)');
  glass.addColorStop(.42,'rgba(255,255,255,.07)');
  glass.addColorStop(.51,'rgba(0,0,0,.05)');
  glass.addColorStop(.90,'rgba(0,0,0,.19)');
  glass.addColorStop(1,'rgba(0,0,0,.28)');
  p.fillStyle=glass; p.fillRect(0,0,width,h);
  const side = p.createLinearGradient(0,0,width,0);
  side.addColorStop(0,'rgba(255,255,255,.13)');
  side.addColorStop(.45,'rgba(255,255,255,0)');
  side.addColorStop(1,'rgba(0,0,0,.11)');
  p.fillStyle=side; p.fillRect(0,0,width,h);
  p.restore();
  p.lineWidth=1.5; p.strokeStyle='rgba(255,255,255,.48)';
  path(.75,.75,width-1.5,h-1.5,radius-1); p.stroke();
  if (width>24) {
    p.lineWidth=1; p.strokeStyle='rgba(255,255,255,.5)';
    p.beginPath(); p.moveTo(10,3); p.lineTo(width-10,3); p.stroke();
    p.strokeStyle='rgba(0,0,0,.26)';
    p.beginPath(); p.moveTo(10,h-3); p.lineTo(width-10,h-3); p.stroke();
  }
  const size=Math.min(43, width*.67);
  p.font="800 "+size+"px 'JetBrains Mono',ui-monospace,monospace";
  p.textAlign='center'; p.textBaseline='middle';
  p.fillStyle='rgba(5,13,22,.8)';
  if (GMONO) p.filter=MONO;
  p.fillText(GLYPH[lane],width/2,h/2,Math.max(1,width-12));
  p.filter='none';
  ctTileCache[lane]=image;
  return image;
}
// A web font can finish loading after the first menu frame.
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { ctTileCacheKey=''; });
function draw() {
  ctx.clearRect(0, 0, W, H);
  const lw = W / LANES;
  for (let l = 0; l < LANES; l++) {
    ctx.fillStyle = l % 2 ? 'rgba(255,255,255,.015)' : 'rgba(255,255,255,0)'; ctx.fillRect(laneX(l), 0, lw, H);
    ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.beginPath(); ctx.moveTo(laneX(l), 0); ctx.lineTo(laneX(l), H); ctx.stroke();
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const baseY = H * .65 - TILE_H / 2;
  for (let i = 0; i < tiles.length; i++) {
    const y = baseY - i * TILE_H - offset; if (y + TILE_H < 0) break;
    const lane = tiles[i], x = laneX(lane) + 4, w = lw - 8, c = COL[lane];
    ctx.globalAlpha = i === 0 ? 1 : Math.max(.35, 1 - i * .12);
    if (w <= 2) { ctx.globalAlpha = 1; continue; }
    const artwork = polishedTile(lane, w);
    if (artwork) ctx.drawImage(artwork, x, y, w, TILE_H - 6);
    else { ctx.fillStyle = c; roundRect(x, y, w, TILE_H - 6, 10); ctx.fill(); }
    if (i === 0 && freeze <= 0) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; roundRect(x, y, w, TILE_H - 6, 10); ctx.stroke(); ctx.lineWidth = 1; }
    ctx.globalAlpha = 1;
  }
  ctx.font = "500 12px 'JetBrains Mono',ui-monospace,monospace"; ctx.fillStyle = 'rgba(255,255,255,.3)';
  BINDS.forEach((k, i) => ctx.fillText(keyLabel(k).toUpperCase(), laneX(i) + lw / 2, H - 14));
  if (!started && waitForFirstKey) { ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.font = "800 16px 'JetBrains Mono',ui-monospace,monospace"; ctx.fillText('press the first key to start the clock', W / 2, H * .9); }
  if (freeze > 0) {
    ctx.fillStyle = 'rgba(170,220,255,.22)'; ctx.fillRect(0, 0, W, H);
    const fr = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .25, W / 2, H / 2, Math.max(W, H) * .7);
    fr.addColorStop(0, 'rgba(220,245,255,0)'); fr.addColorStop(1, 'rgba(220,245,255,.55)'); ctx.fillStyle = fr; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 1.5;
    const cx = laneX(wrongLane >= 0 ? wrongLane : 1) + lw / 2, cy = H * .65;
    for (let i = 0; i < 9; i++) { const a = i * .7 + .3, len = 60 + ((i * 37) % 80); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); ctx.stroke(); }
    ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = "800 26px 'JetBrains Mono',ui-monospace,monospace";
    [[.12, .12], [.88, .2], [.1, .8], [.9, .85], [.5, .08]].forEach(p => ctx.fillText('\u2744', W * p[0], H * p[1]));
    ctx.fillStyle = '#bfe8ff'; ctx.fillText('FROZEN', W / 2, H * .38);
    ctx.font = "800 64px 'JetBrains Mono',ui-monospace,monospace"; ctx.fillText(freeze.toFixed(1), W / 2, H * .5);
  }
}

/* ---------- scores ---------- */
// the board opens on all time; a tab you pick holds until you reload
let lbTab = 'all', lbReq = 0;
// which mode's table the widget is showing; follows the mode you pick to play
let lbMode = +ls.get('codeTilesMode', 20) || 20;
const cache = {};
function sinceIso(tab) {
  const d = new Date();
  if (tab === 'day') { d.setHours(0, 0, 0, 0); return d.toISOString(); }
  if (tab === 'week') { const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); d.setHours(0, 0, 0, 0); return d.toISOString(); }
  return null;
}
async function fetchBoard(mode, tab) {
  const k = mode + '|' + tab, c = cache[k];
  if (c && Date.now() - c.t < 15000) return c.rows;
  // one call: the top 100 by player, plus your own row when you are below it
  const r = await rpc('board_top_tv', { p_mode: mode, p_since: sinceIso(tab) });
  if (!r.ok) throw new Error('board ' + r.status);
  const rows = await r.json(); cache[k] = { t: Date.now(), rows }; return rows;
}
// Runs are kept here from the moment they end until the server has them, so a flat
// battery, a dead tunnel or an expired token costs you the send, never the run.
const PEND_KEY = 'codeTilesPending';
const PEND_MAX = 60, PEND_KEEP_MS = 7 * 864e5;
let pend = [];
try { pend = JSON.parse(ls.get(PEND_KEY, '[]')) || []; } catch (e) { pend = []; }
if (!Array.isArray(pend)) pend = [];
// anything still unsent after a week is not going to send
pend = pend.filter(r => r && r.created_at && Date.now() - Date.parse(r.created_at) < PEND_KEEP_MS);
function pendSave() {
  if (pend.length > PEND_MAX) pend = pend.slice(-PEND_MAX);
  ls.set(PEND_KEY, JSON.stringify(pend));
}
function logRun(mode, sc, ms, rp) {
  if (sc < (LOG_MIN[mode] || 0)) return null;
  // a guest's run waits in the queue with no owner, and is stamped at sign-up
  if (!me && !guest) return null;
  for (const k in cache) delete cache[k];
  // the run carries its own clock: a resend tomorrow still belongs to today's board
  const row = { user_id: me ? me.id : null, username: me ? me.username : null, mode, score: sc, misses: ms,
    created_at: new Date().toISOString() };
  // only a run that actually has keys in it is worth keeping to watch
  if (rp && rp.d === mode && rp.p && rp.p.length) row.replay = rp;
  if (MP && MP.cfg && MP.cfg.quick && MP.code && MP.active) { row.match_id = MP.code; row.round = MP.round; }
  pend.push(row); pendSave();
  return flushRuns().then(() => pend.indexOf(row) < 0 ? 'ok' : 'queued');
}
// a send that threw may still have landed, so ask before resending it
async function runLanded(row) {
  try {
    const r = await fetch(SUPABASE.url + '/rest/v1/scores?select=id&user_id=eq.' + row.user_id +
      '&mode=eq.' + row.mode + '&score=eq.' + row.score +
      '&created_at=eq.' + encodeURIComponent(row.created_at), { headers: headers() });
    return r.ok && (await r.json()).length > 0;
  } catch (e) { return false; }
}
// watching a run back: the board plays itself and nothing you press reaches it
let REPLAY = false, rpFeed = false, rpMute = false, rpBack = null, rpRaf = 0;
let rpPlay = [], rpIdx = 0, rpT0 = 0, rpLook = null, rpPrevDur = 20, rpRow = null;
let rec = null, recT0 = 0;
let flushing = false;
async function flushRuns() {
  if (flushing || !token || !me) return;
  // runs belonging to whoever was signed in before wait for them to come back
  const mine = pend.filter(r => r.user_id === me.id);   // ownerless guest runs wait for a sign-up
  if (!mine.length) return;
  flushing = true;
  try {
    for (const row of mine) {
      let done = false;
      try {
        const r = await fetch(SUPABASE.url + '/rest/v1/scores', {
          method: 'POST', headers: { ...jhead(), Prefer: 'return=minimal' }, body: JSON.stringify(row) });
        if (r.ok) done = true;
        else if (r.status === 401 || r.status === 403) { await freshToken(); }
        else done = await runLanded(row);
      } catch (e) { done = await runLanded(row); }
      if (!done) break;   // keep the order, and stop pushing at a wall
      const i = pend.indexOf(row); if (i >= 0) pend.splice(i, 1);
      pendSave();
      for (const k in cache) delete cache[k];
    }
  } finally { flushing = false; }
}
/* ---------- a tab left open picks up a new build when you come back ---------- */
// The file's own ETag is the version: nothing extra to publish, nothing to remember
// on deploy. A HEAD costs about 20ms and downloads nothing.
let buildTag = null, hiddenSince = 0;
const reloadedFor = ls.get('codeTilesReloadedFor', '');
async function buildId() {
  try {
    const r = await fetch('app.js', { method: 'HEAD', cache: 'no-store' });
    return r.headers.get('etag') || r.headers.get('last-modified');
  } catch (e) { return null; }
}
buildId().then(id => { buildTag = id; });
// only when nothing is in flight: never mid-run, mid-lobby, mid-tutorial, or
// over something half-typed
function safeToReload() {
  if (running || started || TUTOR || PRACTICE) return false;
  if (MP && (MP.code || MP.party || MP.phase !== 'none')) return false;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value) return false;
  return true;
}
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { hiddenSince = Date.now(); return; }
  if (!hiddenSince || Date.now() - hiddenSince < 60000) return;   // a flick between tabs is not "away"
  const id = await buildId();
  if (!id || !buildTag || id === buildTag) return;
  if (id === reloadedFor) return;   // already came back for this one: do not loop
  if (!safeToReload()) return;
  ls.set('codeTilesReloadedFor', id);
  location.reload();
});

// every way back from a bad patch: the network returning, the tab coming forward,
// and a slow tick for the case where neither ever fires
addEventListener('online', () => flushRuns());
document.addEventListener('visibilitychange', () => { if (!document.hidden) flushRuns(); });
setInterval(() => { if (pend.length) flushRuns(); }, 30000);
/* ---------- global chat ---------- */
// History lives in the chat table, delivery rides a broadcast channel. Two paths
// for one message, but it means walking in at a quiet moment still shows the room
// instead of an empty box.
const GCHAT_MAX = 80, GCHAT_GAP = 1500;
let gchat = [], gch = null, gchatDraft = '', gchatLast = 0;
function gchatLines() {
  if (!gchat.length) return '<div class="empty">nobody has said anything yet</div>';
  return gchat.map(m => '<div class="m"><b class="pname"' +
    (m.uid ? ' data-prof="' + m.uid + '" data-pn="' + esc(m.name) + '"' : '') +
    '>' + esc(m.name) + '</b> ' + esc(m.text) + '</div>').join('');
}
function GCHAT_HTML() {
  return '<div class="chat gchat"><h4>GLOBAL CHAT</h4><div class="log" id="gclog">' + gchatLines() + '</div>' +
    '<form id="gcform"><input id="gcin" maxlength="160" placeholder="say something\u2026" autocomplete="off">' +
    '<button type="submit">send</button></form></div>';
}
function gchatDraw() {
  const log = $('gclog'); if (!log) return;
  log.innerHTML = gchatLines(); log.scrollTop = log.scrollHeight;
}
function gchatPush(m) {
  gchat.push(m);
  if (gchat.length > GCHAT_MAX) gchat = gchat.slice(-GCHAT_MAX);
  gchatDraw();
}
async function loadGchat() {
  try {
    const r = await fetch(SUPABASE.url + '/rest/v1/chat?select=user_id,username,body&order=created_at.desc&limit=40',
      { headers: headers() });
    if (!r.ok) return;
    gchat = (await r.json()).reverse().map(x => ({ uid: x.user_id, name: x.username, text: x.body }));
    gchatDraw();
  } catch (e) {}
}
// one channel for the whole session, so what was said while you were playing is
// there when you come back to the home screen
function gchatStart() {
  const c = client(); if (!c || gch) return;
  gch = c.channel(chan('global-chat'), { config: { broadcast: { self: false } } });
  gch.on('broadcast', { event: 'say' }, ({ payload }) => {
    if (payload && payload.text) {
      gchatPush({ uid: payload.uid, name: payload.name, text: String(payload.text).slice(0, 160) });
    }
  }).subscribe();
  loadGchat();
}
function bindGchat() {
  const f = $('gcform'); if (!f) return;
  const i = $('gcin');
  i.value = gchatDraft || '';
  i.oninput = () => { gchatDraft = i.value; };
  f.onsubmit = async e => {
    e.preventDefault();
    const t = (i.value || '').trim().slice(0, 160);
    if (!t || !me) return;
    if (Date.now() - gchatLast < GCHAT_GAP) return;   // one at a time
    gchatLast = Date.now();
    i.value = ''; gchatDraft = '';
    gchatPush({ uid: me.id, name: me.username, text: t });   // self:false, so show my own
    if (gch) {
      try { gch.send({ type: 'broadcast', event: 'say', payload: { uid: me.id, name: me.username, text: t } }); }
      catch (err) {}
    }
    try {
      await fetch(SUPABASE.url + '/rest/v1/chat', { method: 'POST',
        headers: { ...jhead(), Prefer: 'return=minimal' },
        body: JSON.stringify({ user_id: me.id, username: me.username, body: t }) });
    } catch (err) {}
  };
  gchatDraw();
}

// what a guest sees in the chat's place: the thing itself is for members
function GUEST_CHAT_HTML() {
  return '<div class="chat gchat"><h4>GLOBAL CHAT</h4>' +
    '<div class="log"><div class="empty">Players talk here between games.<br><br>' +
    'Create an account to join in.</div></div>' +
    '<form onsubmit="return false"><button type="button" id="gchatcta">Create an account</button></form></div>';
}
// asked for something an account owns: say what it gets them, then offer it
// a phone is not a small laptop here: two boards, their meters and a chart beside
// them need the width, and shrinking them to fit would be worse than saying so
function wantLaptop(what) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = '<div><b>\uD83D\uDCBB ' + esc(what) + ' needs a laptop</b><br>' +
    '<span>It puts up to four runs and charts side by side, which needs a window at least' +
    ' 900px wide and a mouse or trackpad. The game itself works fine here.</span></div>' +
    '<button class="small" data-no>Got it</button>';
  document.body.appendChild(t);
  const close = () => t.remove();
  t.querySelector('[data-no]').onclick = close;
  setTimeout(close, 9000);
}
function wantAccount(why) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = '<div><b>' + esc(why) + '</b><br><span>Takes a username and a password.</span></div>' +
    '<button class="small" data-go>Create one</button><button class="small" data-no>Not now</button>';
  document.body.appendChild(t);
  const close = () => t.remove();
  t.querySelector('[data-no]').onclick = close;
  t.querySelector('[data-go]').onclick = () => { close(); loginScreen('', 'up'); };
  setTimeout(close, 12000);
}

function LB_HTML(body) {
  const tabs = '<div class="tabs">' + [['day', 'today'], ['week', 'this week'], ['all', 'all time']].map(t => '<button data-tab="' + t[0] + '"' + (lbTab === t[0] ? ' class="on"' : '') + '>' + t[1] + '</button>').join('') + '</div>';
  // the mode you are reading, lit up, with the other two a tap away
  const lmodes = '<div class="tabs lbm">' + [10, 20, 30].map(m => '<button data-lm="' + m + '"' +
    (lbMode === m ? ' class="on"' : '') + '>' + MODE_ICON[m] + ' ' + m + 's</button>').join('') + '</div>';
  return '<div id="lb"><button class="lbt" id="lbopen">leaderboard <span>top 100 ›</span></button>' +
    lmodes + tabs + '<div id="lbbody">' + (body || '') + '</div></div>';
}
// what changed lately, on the home screen where people land
// newest first. each one carries its date and a small scene of the thing itself,
// because a picture of the TV mark explains it faster than a sentence about it
const NEWS = [
  { d: '2 Dec 2026', t: 'SEE WHO IS ONLINE',
    b: 'The player count at the top is a button now. Press it for the list of everybody here, tap a name for their card, and add them or send a 1v1 invite without leaving the page.',
    art: '<div class="nart"><div class="nbig">\ud83d\udfe2</div>' +
      '<div class="nonl"><div><i></i><b>BIGFATCHUD</b><span>\u2694\ufe0f 1v1</span></div>' +
      '<div><i></i><b>WSYZKADXZ</b><span>\u2694\ufe0f 1v1</span></div></div>' +
      '<div class="ncap">tap the count, see the room</div></div>' },
  { d: '2 Dec 2026', t: 'NEW ADVANCED ANALYSIS SECTION',
    b: 'Put four runs on one screen and pull them apart. Charts of pace, score, lead, gap, misses and time frozen; a table that compares every measure and lights the winner; a nine cell grid of how long each hand movement takes. Step through a run key by key. Laptop only.',
    art: '<div class="nart"><div class="nbig">\ud83d\udcca</div>' +
      '<div class="nanl"><div class="nacol"><b>76</b><span>WILL</span></div>' +
      '<div class="nacol"><b>70</b><span>BIGFATCHUD</span></div>' +
      '<div class="namtx"><i style="background:rgba(255,120,60,.18)">130</i>' +
      '<i style="background:rgba(255,90,40,.34)">184</i>' +
      '<i style="background:rgba(255,150,80,.12)">110</i></div></div>' +
      '<div class="ncap">four runs, side by side, measured</div></div>' },
  { d: '2 Dec 2026', t: 'TRACE A RUN',
    b: 'Pick anybody from the board and play the exact tiles they played, same seed, same clock. Their score climbs beside yours as you go. It does not touch the leaderboard, because you already know the seed, and when it ends you can drop both runs into Analyse and see where it went.',
    art: '<div class="nart"><div class="nbig">\ud83d\udc63</div>' +
      '<div class="ntr"><span class="ntrw">WILL <b>23</b></span>' +
      '<span class="ntrail"><i class="them"></i><i class="you"></i></span>' +
      '<span class="ntrm">you <b>21</b></span><span class="ntrg">-2</span></div>' +
      '<div class="ncap">same tiles, same clock</div></div>' },
  { d: '1 Dec 2026', t: 'NEW REPLAY FEATURE ADDED',
    b: 'See a TV mark beside a score? Press it. The whole run plays back, every tile and every freeze, in their colours and their sound.',
    art: '<div class="nart"><div class="nbig">\ud83d\udcfa</div>' +
      '<ol class="bb nmock"><li><span class="rk">#1</span><span class="nm">WSYZKADXZ</span>' +
      '<button class="tv nblink">\ud83d\udcfa</button><b>208</b></li></ol>' +
      '<div class="ncap">press the mark, watch the run</div></div>' },
  { d: '1 Dec 2026', t: 'TILE COLOUR THEMES ADDED',
    b: 'Seven palettes waiting in Settings, from Neon to Ice. Pick one and the lanes are yours.',
    art: '<div class="nart"><div class="nbig">\ud83c\udfa8</div>' +
      '<div class="npal">' +
      '<div class="npr"><span>NEON</span><i style="background:#2ff3d0"></i><i style="background:#ff5fa2"></i><i style="background:#ffe74c"></i></div>' +
      '<div class="npr"><span>CANDY</span><i style="background:#9bf6ff"></i><i style="background:#ffadad"></i><i style="background:#fdffb6"></i></div>' +
      '<div class="npr"><span>FOREST</span><i style="background:#7bdc8a"></i><i style="background:#bde86b"></i><i style="background:#4fc3a1"></i></div>' +
      '</div><div class="ncap">seven to choose from, in Settings</div></div>' },
  { d: '29 Nov 2026', t: 'GLOBAL CHAT ADDED',
    b: 'One room, everyone in it. Talk between games, and tap any name to see who you are up against.',
    art: '<div class="nart"><div class="nbig">\ud83d\udcac \ud83c\udf10</div>' +
      '<div class="nchat"><div><b>WILL</b> new global chat feature :)</div>' +
      '<div><b>BIGFATCHUD</b> fr</div></div>' +
      '<div class="ncap">everyone, one room</div></div>' },
  { d: '25 Nov 2026', t: '1V1S AND 2V2S NOW AVAILABLE FOR PLAYERS WITH AN ACCOUNT',
    b: 'Same tiles, same seed, nowhere to hide. Queue on your own or bring a teammate and settle it.',
    art: '<div class="nart"><div class="nbig">\u2694\ufe0f</div>' +
      '<div class="nvs"><span class="np a">YOU</span><span class="nvsx">VS</span><span class="np b">THEM</span></div>' +
      '<div class="ncap">1v1 \u00b7 2v2 \u00b7 identical tiles</div></div>' }
];
const NEWS_HTML = () => '<div id="news"><h4>\ud83d\udce3 NEWS</h4><ul>' +
  NEWS.map(n => '<li>' + esc(n.t) + '</li>').join('') + '</ul>' +
  '<button id="newsview">VIEW</button></div>';
// the news lays over the home screen rather than replacing it, so the page you were
// looking at carries on moving behind the paper
let newsAt = 0, newsDir = 1;
// Granular paper crinkles: irregular little folds, not a single noise whoosh.
function sfxPaper(opening = false) {
  if (!AC || !SFXON) return;
  try {
    const duration = opening ? .52 : .25;
    const folds = opening
      ? [[.008,.035,.52],[.055,.061,.77],[.118,.042,.48],[.176,.085,.9],[.27,.048,.51],[.327,.076,.78],[.425,.064,.35]]
      : [[.004,.04,.55],[.046,.062,.85],[.121,.047,.48],[.181,.054,.3]];
    const buf = AC.createBuffer(1,Math.ceil(AC.sampleRate*duration),AC.sampleRate);
    const data = buf.getChannelData(0);
    let prev=0;
    for(let i=0;i<data.length;i++){
      const t=i/AC.sampleRate, white=Math.random()*2-1;
      let env=0;
      for(const [start,len,amp] of folds){
        const p=(t-start)/len;
        if(p>=0 && p<1) env+=amp*Math.min(1,p*15)*Math.pow(1-p,1.4);
      }
      // Small jagged fluctuations imitate overlapping dry paper fibres.
      const crackle=Math.random()<.065?1.8: .72+Math.random()*.28;
      data[i]=(.68*white+.32*(white-prev))*env*crackle;
      prev=white;
    }
    const src=AC.createBufferSource(), hp=AC.createBiquadFilter(), lp=AC.createBiquadFilter(), gain=AC.createGain();
    src.buffer=buf;
    hp.type='highpass'; hp.frequency.value=680;
    lp.type='lowpass'; lp.frequency.value=5800;
    gain.gain.value=opening?.37:.27;
    src.connect(hp);hp.connect(lp);lp.connect(gain);gain.connect(AC.destination);
    src.start();
  } catch(e) {}
}
function newsPaper() {
  const n = NEWS[newsAt];
  return '<div class="npaper' + (newsDir < 0 ? ' back' : '') + '" id="npaper">' +
    '<div class="nhead"><span class="nmast">CODE TILES</span><span class="nissue">No. ' + (NEWS.length - newsAt) + '</span></div>' +
    '<div class="ndate">' + esc(n.d) + '</div>' +
    '<h2 class="nhl">' + esc(n.t) + '</h2>' +
    n.art +
    '<p class="nblurb">' + esc(n.b) + '</p>' +
    '<div class="nfoot"><button class="npg" id="nprev"' + (newsAt ? '' : ' disabled') + '>\u2039</button>' +
    '<span class="nof">' + (newsAt + 1) + ' / ' + NEWS.length + '</span>' +
    '<button class="npg" id="nnext"' + (newsAt < NEWS.length - 1 ? '' : ' disabled') + '>\u203a</button></div></div>';
}
function newsScreen(i) {
  const open = $('newsov'), next = Math.max(0, Math.min(NEWS.length - 1, i | 0));
  if (open && next === newsAt) return;   // already on that page: no turn, no sound
  newsDir = next < newsAt ? -1 : 1;
  newsAt = next;
  const opening = !open;
  const newsBox = opening ? $('news') : null;
  const origin = newsBox ? newsBox.getBoundingClientRect() : null;
  let ov = open;
  if (!ov) {
    ov = document.createElement('div'); ov.id = 'newsov';
    if (origin && origin.width && origin.height) ov.classList.add('news-opening');
    ov.addEventListener('click', uiClick);
    ov.onclick = e => { if (e.target === ov) newsClose(); };
    field.appendChild(ov);
  } else {
    ov.classList.remove('news-opening','news-flight');
  }
  audioOn(); sfxPaper(opening);
  ov.innerHTML = newsPaper() +
    '<div class="nhint"><kbd>\u2190</kbd> <kbd>\u2192</kbd> to turn the page \u00b7 <kbd>Esc</kbd> to close</div>';
  if (opening && ov.classList.contains('news-opening')) {
    const paper = $('npaper'), target = paper.getBoundingClientRect();
    if (target.width && target.height) {
      ov.style.setProperty('--paper-x', (origin.left + origin.width/2 - target.left - target.width/2) + 'px');
      ov.style.setProperty('--paper-y', (origin.top + origin.height*.38 - target.top - target.height/2) + 'px');
      ov.style.setProperty('--paper-sx', Math.min(.68, origin.width*.83/target.width));
      ov.style.setProperty('--paper-sy', Math.min(.32, origin.height*.42/target.height));
      ov.classList.add('news-flight');
    } else ov.classList.remove('news-opening');
  }
  $('nprev').onclick = () => newsScreen(newsAt - 1);
  $('nnext').onclick = () => newsScreen(newsAt + 1);
}
function newsClose() { const ov = $('newsov'); if (ov) ov.remove(); }
const NOSCORES = tab => 'no scores ' + (tab === 'day' ? 'today' : tab === 'week' ? 'this week' : 'yet') + '. be the first!';
// set by a run that just landed: the next board render lights your row and scrolls to it,
// then forgets, so switching mode or window gives you the board back plain
let lbFresh = false, lbScore = -1;
function renderLb() {
  const el = $('lb'); if (!el) return;
  el.outerHTML = LB_HTML('<div class="empty">loading…</div>');
  const req = ++lbReq, mode = lbMode, tab = lbTab;
  fetchBoard(mode, tab).then(rows => {
    if (req !== lbReq) return; const b = $('lbbody'); if (!b) return;
    const top = rows.filter(r => r.rnk <= 100), mine = rows.find(r => r.mine);
    b.innerHTML = (top.length
      ? '<ol class="bb">' + top.map(bbRow).join('') + '</ol>'
      : '<div class="empty">' + NOSCORES(tab) + '</div>')
      + (mine && mine.rnk > 100
        ? '<div class="lbgap">⋯</div><ol class="bb pinned">' + bbRow(mine) + '</ol>'
        : '');
    if (lbFresh) {
      // a run below the cut has no row to light, and saying it was added while the board
      // shows no sign of it is the confusion this whole thing is meant to end
      if (!lightMyRow(b, lbFresh === 'pb', lbScore)) {
        const st = $('logst');
        if (st && st.querySelector('.ok'))
          st.innerHTML = '<span class="ok">saved \u2713 \u2014 outside the top 100 shown</span>';
      }
      lbFresh = false;
    }
  }).catch(() => { lbFresh = false; const b = $('lbbody'); if (b) b.innerHTML = '<div class="empty">couldn\'t load the board</div>'; });
}
/* ---------- watching a run back ---------- */
// the seed rebuilds the tiles, the recording supplies the keys, and the real renderer
// draws it. so a replay is the run, not an approximation of it
async function watchReplay(rid, back) {
  rpBack = back || home;
  show('<h1>Replay</h1><div class="waiting">loading\u2026</div>', true);
  let row = null;
  try {
    const r = await rpc('get_replay', { p_id: +rid });
    const rows = r.ok ? await r.json() : [];
    row = rows[0];
    if (row) row.id = +rid;
  } catch (e) {}
  if (!row || !row.replay || !row.replay.p || !row.replay.p.length) {
    show('<h1>Replay</h1><p>That run has no recording to watch.</p>' +
      '<button class="ghost" id="bk">Back</button>', true);
    $('bk').onclick = () => { const b = rpBack || home; rpBack = null; b(); };
    return;
  }
  startReplay(row);
}
function startReplay(row) {
  const rp = row.replay;
  musicStop(0.25);
  MP.leave(); PRACTICE = false; TUTOR = false;
  running = false;                 // stop any loop still in the air before taking over
  REPLAY = true; rpMute = false; rpRow = row;
  // their tiles and their sound, worn for as long as the replay lasts
  rpLook = { t: THEME, k: SOUND, c: PALETTE };
  lookTmp = true;
  if (rp.t) applyTheme(rp.t);
  if (rp.k) applySound(rp.k);
  if (rp.c) applyPalette(rp.c);
  audioOn();
  rpPrevDur = DURATION; DURATION = rp.d || 20;
  rng = mulberry32((rp.s || 0) >>> 0);
  tiles = []; score = 0; timeLeft = DURATION; freeze = 0; frozenTotal = 0; misses = 0;
  wrongLane = -1; offset = 0; note = 0; lastLane = -1;
  for (let i = 0; i < 24; i++) addTile();
  running = true; started = false; onRoundEnd = null;
  rpPlay = rp.p; rpIdx = 0; rpT0 = 0;
  msg.style.display = 'none'; escHint(false);
  rpBar(); hud(); resize(); draw();
  rpRaf = requestAnimationFrame(rpLoop);
}
function rpLoop(now) {
  if (!REPLAY) return;
  if (!rpT0) { rpT0 = now; last = now; }
  const dt = Math.min((now - last) / 1000, .05); last = now;
  const t = now - rpT0;
  // every key whose moment has arrived, in order, through the same press() a player uses
  while (rpIdx < rpPlay.length && rpPlay[rpIdx] <= t) {
    const lane = rpPlay[rpIdx + 1]; rpIdx += 2;
    rpFeed = true; press(lane); rpFeed = false;
  }
  if (started) timeLeft -= dt;
  offset = Math.max(0, offset - SLIDE_SPEED * dt);
  if (freeze > 0) { frozenTotal += Math.min(freeze, dt); freeze -= dt; if (freeze <= 0) { freeze = 0; wrongLane = -1; } }
  hud(); draw();
  if (timeLeft <= 0) { timeLeft = 0; hud(); draw(); return rpEnd(); }
  rpRaf = requestAnimationFrame(rpLoop);
}
// the strip over the board: whose run it is, the sound switch, and the way out
function rpBar() {
  let b = $('rpbar');
  if (!b) { b = document.createElement('div'); b.id = 'rpbar'; field.appendChild(b); }
  b.innerHTML = '<span class="rpt">\ud83d\udcfa REPLAY</span>' +
    '<b>' + esc((rpRow && rpRow.username) || '') + '</b>' +
    '<span class="rps">' + ((rpRow && rpRow.score) | 0) + ' in ' + ((rpRow && rpRow.mode) | 0) + 's</span>' +
    // the day it was set: a score reads differently when you can see it is three weeks old
    (rpRow && rpRow.created_at ? '<span class="rpd">\u00b7 ' + esc(fmtJoined(rpRow.created_at)) + '</span>' : '') +
    (specDesktop() && rpRow && rpRow.id
      ? '<button class="small rpan" id="rpan">\ud83d\udcca analyse</button>' : '') +
    '<button class="small" id="rpmute">' + (rpMute ? '\ud83d\udd07 sound off' : '\ud83d\udd0a sound on') + '</button>' +
    '<button class="small" id="rpx"><kbd>Esc</kbd> exit</button>';
  $('rpmute').onclick = () => { rpMute = !rpMute; rpBar(); };
  const an = $('rpan');
  if (an) an.onclick = () => { const id = rpRow.id; rpBack = null; rpStop(); specOpen(id); };
  $('rpx').onclick = () => rpStop();
}
function rpEnd() {
  running = false;
  show('<h1>Replay</h1><div class="big">' + score + '</div>' +
    '<p>' + esc((rpRow && rpRow.username) || '') + ' \u00b7 ' + ((rpRow && rpRow.mode) | 0) + 's' +
    (misses ? ' \u00b7 ' + misses + ' missed' : ' \u00b7 no misses') + '</p>' +
    '<div class="row"><button class="primary" id="rpagain">Watch again</button>' +
    '<button class="ghost" id="rpout">Back</button></div>', true);
  $('rpagain').onclick = () => startReplay(rpRow);
  $('rpout').onclick = () => rpStop();
}
// everything the replay borrowed goes back: your tiles, your sound, your mode
function rpStop() {
  if (rpRaf) cancelAnimationFrame(rpRaf);
  rpRaf = 0; REPLAY = false; rpFeed = false; running = false; rpMute = false;
  if (rpLook) { applyTheme(rpLook.t); applySound(rpLook.k); applyPalette(rpLook.c); rpLook = null; }
  lookTmp = false;
  DURATION = rpPrevDur; timeLeft = DURATION;
  const bar = $('rpbar'); if (bar) bar.remove();
  rpRow = null;
  const b = rpBack || home; rpBack = null; b();
}

/* ---------- spectate ---------- */
// a run re-simulated rather than replayed. the tiles come back from the seed and the
// presses from the recording, so every hit and every miss is recoverable without the
// game engine running at all. every panel below is a different view of this one array,
// which is also why two runs can be on screen at once when the engine has one board.
const SPEC = { on: false, slots: [null, null, null, null], t: 0, playing: false, rate: 1, raf: 0, last: 0,
  show: { kps: true, strip: true, graph: true, stats: true, own: true }, pick: -1, sq: 0,
  charts: [] };
const SPEC_MAX = 4;           // four runs is the most that stays readable side by side
// one colour per slot, used by the slot, its dot and its line on the big chart
const SPEC_COL = ['#5cc8ff', '#ffa657', '#c084fc', '#4ade80'];
const SPEC_MIN = 900;         // narrower than this and there is nowhere to put any of it
const SPEC_LOOK = 4;          // how many keys the rate meter paces itself off
const SPEC_PTS = 240;        // how finely the pace graph is sampled, once per run
const SPEC_TOP = 10;          // the rate that fills the meter, which almost nobody holds
// a run was played in somebody's own colours and tiles, and the recording has carried
// both since v1. watching it in your palette is watching a different thing than they saw
function specLook(rp) {
  const pal = PALETTES.find(x => x.id === rp.c);
  const th = THEMES.find(x => x.id === rp.t);
  return {
    col: pal ? pal.c.slice() : COL.slice(),
    gly: th ? th.g.slice() : GLYPH.slice(),
    mono: th ? !!th.m : GMONO,
    named: !!(pal || th),
    palName: pal ? pal.name : null,
    thName: th ? th.name : null
  };
}
// one switch decides whose eyes you are watching through
function specEye(sl) {
  return (SPEC.show.own && sl && sl.look) ? sl.look : { col: COL, gly: GLYPH, mono: GMONO };
}
function specSim(rp) {
  const seed = (rp.s || 0) >>> 0, dur = rp.d || 20, p = rp.p || [];
  const rnd = mulberry32(seed), frz = (FREEZE_BY_MODE[dur] || 1) * 1000;
  // every tile the run could ever have reached, in the order the seed made them
  const lanes = []; let prev = -1;
  const gen = n => {
    while (lanes.length < n) {
      let l; do { l = Math.floor(rnd() * LANES); } while (l === prev && rnd() < .6);
      prev = l; lanes.push(l);
    }
  };
  gen(24);
  const ev = []; let score = 0, misses = 0, cold = -1, off = 0, lt = 0;
  for (let i = 0; i + 1 < p.length; i += 2) {
    const t = p[i], lane = p[i + 1];
    off = Math.max(0, off - SLIDE_SPEED * (t - lt) / 1000); lt = t;
    // the recorder never saw a key pressed while frozen, but an old run might carry one
    if (t < cold) { ev.push({ t, lane, k: 'c', s: score, o: off }); continue; }
    if (lanes[score] === lane) {
      score++; gen(24 + score + 2); off += TILE_H;
      ev.push({ t, lane, k: 'h', s: score, o: off });
    } else {
      misses++; cold = t + frz;
      ev.push({ t, lane, k: 'm', s: score, o: off, u: cold });
    }
  }
  return { dur, ms: dur * 1000, lanes, ev, score, misses, pf: rp.pf || 0, pc: rp.pc || 0 };
}
// where the board stood at a given millisecond
function specAt(sim, t) {
  const ev = sim.ev;
  let i = -1, lo = 0, hi = ev.length - 1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (ev[m].t <= t) { i = m; lo = m + 1; } else hi = m - 1; }
  if (i < 0) return { s: 0, o: 0, frz: 0, wrong: -1 };
  const e = ev[i], o = Math.max(0, e.o - SLIDE_SPEED * (t - e.t) / 1000);
  const frz = e.k === 'm' && t < e.u ? (e.u - t) / 1000 : 0;
  return { s: e.s, o, frz, wrong: frz > 0 ? e.lane : -1 };
}
// the rate off the last few keys rather than a count in a fixed window: it moves with
// the run instead of sitting near the middle, and it falls away when they stop
function specKps(sim, t) {
  const ev = sim.ev, ts = [];
  for (let i = ev.length - 1; i >= 0 && ts.length < SPEC_LOOK; i--) {
    const e = ev[i];
    if (e.t > t || e.k !== 'h') continue;
    ts.push(e.t);
  }
  if (ts.length < 2) return 0;
  const span = ts[0] - ts[ts.length - 1];
  if (span <= 0) return 0;
  let k = (ts.length - 1) * 1000 / span;
  const idle = t - ts[0];
  if (idle > 250) k *= Math.max(0, 1 - (idle - 250) / 600);
  return k;
}
function specStats(sim) {
  const hits = sim.ev.filter(e => e.k === 'h'), gaps = [];
  for (let i = 1; i < hits.length; i++) gaps.push(hits[i].t - hits[i - 1].t);
  const mean = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
  const sd = gaps.length ? Math.sqrt(gaps.reduce((a, b) => a + (b - mean) * (b - mean), 0) / gaps.length) : 0;
  // the best single second anywhere in the run, which is the number people brag about
  let peak = 0;
  for (let i = 0; i < hits.length; i++) {
    let n = 0;
    for (let j = i; j < hits.length && hits[j].t - hits[i].t < 1000; j++) n++;
    if (n > peak) peak = n;
  }
  let streak = 0, cur = 0;
  sim.ev.forEach(e => { if (e.k === 'h') { cur++; if (cur > streak) streak = cur; } else if (e.k === 'm') cur = 0; });
  // per lane: how long they took to arrive at a tile in that lane. a slow lane is a
  // weak finger, and it is the one thing here you can go and practise directly
  const lane = [];
  for (let l = 0; l < LANES; l++) {
    const g = [];
    for (let i = 1; i < hits.length; i++) if (hits[i].lane === l) g.push(hits[i].t - hits[i - 1].t);
    lane.push(g.length ? g.reduce((a, b) => a + b, 0) / g.length : 0);
  }
  // how long after a miss it takes to get going again. two players with the same miss
  // count can differ wildly here, and nothing else on the screen shows it
  const after = [];
  for (let i = 0; i < sim.ev.length; i++) {
    if (sim.ev[i].k !== 'm') continue;
    const nxt = [];
    for (let j = i + 1; j < sim.ev.length && nxt.length < 4; j++) if (sim.ev[j].k === 'h') nxt.push(sim.ev[j]);
    for (let j = 1; j < nxt.length; j++) after.push(nxt[j].t - nxt[j - 1].t);
  }
  const rec = after.length ? after.reduce((a, b) => a + b, 0) / after.length : 0;
  // the seconds the run actually spent frozen, which is the real price of a miss
  let froze = 0;
  sim.ev.forEach(e => { if (e.k === 'm') froze += Math.max(0, Math.min(sim.ms, e.u) - e.t); });
  // lane to lane: moving G to J is not the movement G to H, and a player who is quick
  // overall can still have one hand shape that costs them. this is where it shows
  const tr = [], trn = [];
  for (let a2 = 0; a2 < LANES; a2++) { tr.push([0, 0, 0]); trn.push([0, 0, 0]); }
  for (let i = 1; i < hits.length; i++) {
    const a2 = hits[i - 1].lane, b2 = hits[i].lane;
    tr[a2][b2] += hits[i].t - hits[i - 1].t; trn[a2][b2]++;
  }
  let worst = null;
  for (let a2 = 0; a2 < LANES; a2++) for (let b2 = 0; b2 < LANES; b2++) {
    if (!trn[a2][b2]) { tr[a2][b2] = 0; continue; }
    tr[a2][b2] = tr[a2][b2] / trn[a2][b2];
    if (trn[a2][b2] >= 3 && (!worst || tr[a2][b2] > worst.v)) worst = { a: a2, b: b2, v: tr[a2][b2], n: trn[a2][b2] };
  }
  // steadiness as one number, so two runs can be compared on rhythm and not just score
  const steady = mean > 0 ? Math.max(0, Math.min(100, Math.round(100 * (1 - sd / mean)))) : 0;
  return { mean, sd, peak, streak, lane, rec, froze, tr, trn, worst, steady, hits: hits.length };
}
function specCurve(sim) {
  const out = [];
  for (let i = 0; i <= SPEC_PTS; i++) out.push(specKps(sim, i / SPEC_PTS * sim.ms));
  return out;
}
function specScoreCurve(sim) {
  const out = [];
  for (let i = 0; i <= SPEC_PTS; i++) out.push(specAt(sim, i / SPEC_PTS * sim.ms).s);
  return out;
}
function specEnd() { return SPEC.slots.reduce((m, s) => s && s.sim ? Math.max(m, s.sim.ms) : m, 0); }
/* ---- the board, drawn small ---- */
function specSize(sl) {
  const cv = sl.cv, r = cv.getBoundingClientRect();
  const d = Math.min(devicePixelRatio || 1, 2);
  cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d);
  sl.ctx.setTransform(d, 0, 0, d, 0, 0); sl.w = r.width; sl.h = r.height;
  const sc = sl.sv; if (sc) {
    const r2 = sc.getBoundingClientRect();
    sc.width = Math.round(r2.width * d); sc.height = Math.round(r2.height * d);
    sl.sctx.setTransform(d, 0, 0, d, 0, 0); sl.sw = r2.width; sl.sh = r2.height;
  }
  const gc = sl.gv; if (gc) {
    const r3 = gc.getBoundingClientRect();
    gc.width = Math.round(r3.width * d); gc.height = Math.round(r3.height * d);
    sl.gctx.setTransform(d, 0, 0, d, 0, 0); sl.gw = r3.width; sl.gh = r3.height;
  }
}
/* ---- the pace of the run as a line: where they cruised and where they stalled ---- */
function specGraph(sl, t, other) {
  const c = sl.gctx, w = sl.gw, h = sl.gh;
  if (!c || !w || !h) return;
  const ms = sl.sim.ms;
  // both runs share a ceiling, or the two lines would not be comparable by eye
  const pk = Math.max(4, sl.peak, other ? other.peak : 0);
  const yOf = k => h - 5 - Math.min(k / pk, 1) * (h - 18);
  c.clearRect(0, 0, w, h);
  c.fillStyle = 'rgba(255,255,255,.025)'; c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(255,255,255,.07)'; c.lineWidth = 1;
  for (let k = 2; k <= pk; k += 2) {
    const y = Math.round(yOf(k)) + .5;
    c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
  }
  const line = curve => {
    c.beginPath();
    for (let i = 0; i < curve.length; i++) {
      const x = i / (curve.length - 1) * w, y = yOf(curve[i]);
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
  };
  // the run you are not reading, behind it, so the gap between them is the picture
  if (other && other.curve) {
    c.setLineDash([4, 3]); c.strokeStyle = 'rgba(255,166,87,.6)'; c.lineWidth = 1.5;
    line(other.curve); c.stroke(); c.setLineDash([]);
  }
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(92,200,255,.40)'); g.addColorStop(1, 'rgba(92,200,255,.02)');
  c.beginPath(); c.moveTo(0, h);
  for (let i = 0; i < sl.curve.length; i++) c.lineTo(i / (sl.curve.length - 1) * w, yOf(sl.curve[i]));
  c.lineTo(w, h); c.closePath(); c.fillStyle = g; c.fill();
  c.strokeStyle = '#5cc8ff'; c.lineWidth = 2; line(sl.curve); c.stroke();
  sl.sim.ev.forEach(e => {
    if (e.k !== 'm') return;
    c.fillStyle = 'rgba(255,92,108,.8)'; c.fillRect(e.t / ms * w - 1, 0, 2, h);
  });
  const px = Math.max(0, Math.min(1, t / ms)) * w;
  c.fillStyle = 'rgba(255,255,255,.9)'; c.fillRect(px - 1, 0, 2, h);
  c.fillStyle = 'rgba(255,255,255,.5)'; c.textAlign = 'left'; c.textBaseline = 'top';
  c.font = "700 9px 'JetBrains Mono',ui-monospace,monospace";
  c.fillText(pk + ' keys/s', 5, 4);
}
function specBoard(sl, t) {
  const c = sl.ctx, w = sl.w, h = sl.h;
  if (!w || !h) return;
  const st = specAt(sl.sim, t), lw = w / LANES, th = Math.round(h / 4.6), lx = l => l * lw;
  c.clearRect(0, 0, w, h);
  for (let l = 0; l < LANES; l++) {
    c.fillStyle = l % 2 ? 'rgba(255,255,255,.015)' : 'rgba(255,255,255,0)'; c.fillRect(lx(l), 0, lw, h);
    c.strokeStyle = 'rgba(255,255,255,.06)'; c.beginPath(); c.moveTo(lx(l), 0); c.lineTo(lx(l), h); c.stroke();
  }
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const baseY = h * .66 - th / 2;
  const scale = th / TILE_H;
  for (let i = 0; i < 14; i++) {
    const lane = sl.sim.lanes[st.s + i];
    if (lane === undefined) break;
    const y = baseY - i * th - st.o * scale;
    if (y + th < 0) break;
    const eye = specEye(sl);
    const x = lx(lane) + 3, tw = lw - 6, col = eye.col[lane];
    c.globalAlpha = i === 0 ? 1 : Math.max(.3, 1 - i * .13);
    const g = c.createLinearGradient(0, y, 0, y + th); g.addColorStop(0, col); g.addColorStop(1, col + '99');
    c.fillStyle = g; roundRect2(c, x, y, tw, th - 5, 7); c.fill();
    c.fillStyle = 'rgba(0,0,0,.55)'; c.font = '800 ' + Math.round(th * .42) + "px 'JetBrains Mono',ui-monospace,monospace";
    if (eye.mono) c.filter = MONO;
    c.fillText(eye.gly[lane], x + tw / 2, y + th / 2 - 2);
    if (eye.mono) c.filter = 'none';
    if (i === 0 && st.frz <= 0) { c.strokeStyle = '#fff'; c.lineWidth = 2; roundRect2(c, x, y, tw, th - 5, 7); c.stroke(); c.lineWidth = 1; }
    c.globalAlpha = 1;
  }
  if (st.frz > 0) {
    c.fillStyle = 'rgba(170,220,255,.22)'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#bfe8ff'; c.font = "800 13px 'JetBrains Mono',ui-monospace,monospace";
    c.fillText('FROZEN', w / 2, h * .36);
    c.font = "800 30px 'JetBrains Mono',ui-monospace,monospace"; c.fillText(st.frz.toFixed(1), w / 2, h * .48);
  }
  return st;
}
function roundRect2(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
/* ---- the strip of every key they pressed, laid out along the run ---- */
function specStrip(sl, t) {
  const c = sl.sctx, w = sl.sw, h = sl.sh;
  if (!c || !w || !h) return;
  c.clearRect(0, 0, w, h);
  c.fillStyle = 'rgba(255,255,255,.04)'; c.fillRect(0, 0, w, h);
  // a mark every second, so the eye has something to measure the gaps against
  c.fillStyle = 'rgba(255,255,255,.1)';
  for (let s = 1; s * 1000 < sl.sim.ms; s++) c.fillRect(Math.round(s * 1000 / sl.sim.ms * w), 0, 1, h);
  sl.sim.ev.forEach(e => {
    const x = e.t / sl.sim.ms * w;
    if (e.k === 'm') { c.fillStyle = '#ff5c6c'; c.fillRect(x - 1, 0, 3, h); }
    else { c.fillStyle = specEye(sl).col[e.lane]; c.fillRect(x, h * (e.lane / LANES) + 1, 2, h / LANES - 2); }
  });
  const px = Math.max(0, Math.min(1, t / sl.sim.ms)) * w;
  c.fillStyle = 'rgba(255,255,255,.9)'; c.fillRect(px - 1, 0, 2, h);
}
/* ---- the toolkit, the slots, and the bar that drives them ---- */
/* ---- the big chart: every run on one set of axes, which is the whole point of
   loading more than one. three things can be plotted, and the one that matters most
   is lead, because it answers who was in front at any moment of the race ---- */
const SPEC_MET = {
  pace:  { label: 'PACE',  unit: 'keys/s' },
  score: { label: 'SCORE', unit: 'tiles' },
  lead:  { label: 'LEAD',  unit: 'tiles ahead' },
  gap:   { label: 'GAP',   unit: 'ms per tile' },
  miss:  { label: 'MISS',  unit: 'misses' },
  froze: { label: 'FROZE', unit: 's lost' }
};
// how long each tile took, held until the next one: the flat stretches are rhythm and
// the spikes are hesitation, which is the thing a player can actually go and fix
function specGapCurve(sim) {
  const hits = sim.ev.filter(e => e.k === 'h'), out = [];
  for (let i = 0; i <= SPEC_PTS; i++) {
    const t = i / SPEC_PTS * sim.ms;
    let g = 0;
    for (let j = 1; j < hits.length && hits[j].t <= t; j++) g = hits[j].t - hits[j - 1].t;
    out.push(g);
  }
  return out;
}
function specMissCurve(sim) {
  const out = [];
  for (let i = 0; i <= SPEC_PTS; i++) {
    const t = i / SPEC_PTS * sim.ms;
    let n = 0;
    for (let j = 0; j < sim.ev.length && sim.ev[j].t <= t; j++) if (sim.ev[j].k === 'm') n++;
    out.push(n);
  }
  return out;
}
// the seconds a run spent frozen, adding up: it is the real cost of a miss
function specFrozeCurve(sim) {
  const out = [];
  for (let i = 0; i <= SPEC_PTS; i++) {
    const t = i / SPEC_PTS * sim.ms;
    let f = 0;
    sim.ev.forEach(e => { if (e.k === 'm' && e.t <= t) f += Math.max(0, Math.min(t, e.u) - e.t); });
    out.push(f / 1000);
  }
  return out;
}
function specSeries(sl, metric, others) {
  if (metric === 'pace') return sl.curve;
  if (metric === 'score') return sl.scurve;
  if (metric === 'gap') return sl.gcurve || (sl.gcurve = specGapCurve(sl.sim));
  if (metric === 'miss') return sl.mcurve || (sl.mcurve = specMissCurve(sl.sim));
  if (metric === 'froze') return sl.fcurve || (sl.fcurve = specFrozeCurve(sl.sim));
  // lead: this run against the best of the others at the same moment
  return sl.scurve.map((v, i) => {
    let best = 0;
    others.forEach(o => { if (o !== sl) best = Math.max(best, o.scurve[i] || 0); });
    return v - best;
  });
}
function specChart(pn, t) {
  if (!pn.ctx) return;
  const c = pn.ctx, w = pn.w, h = pn.h;
  if (!w || !h) return;
  // each chart keeps its own set of switched-off lines, so two charts of the same
  // runs can ask different questions
  const all = specFilled(), runs = all.filter(r => !pn.hide[r.ci]);
  const pad = { l: w < 420 ? 32 : 46, r: 12, t: 12, b: 20 };
  const gw = w - pad.l - pad.r, gh = h - pad.t - pad.b;
  c.clearRect(0, 0, w, h);
  if (!runs.length) {
    c.font = "700 10px 'JetBrains Mono',ui-monospace,monospace";
    c.fillStyle = 'rgba(255,255,255,.3)'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(all.length ? 'every line is switched off' : 'load a run to chart', w / 2, h / 2);
    return;
  }
  const span = specEnd() || 1;
  const series = runs.map(sl => specSeries(sl, pn.metric, runs));
  let lo = 0, hi = 0;
  series.forEach(s => s.forEach(v => { if (v > hi) hi = v; if (v < lo) lo = v; }));
  if (pn.metric === 'pace') { hi = Math.max(4, Math.ceil(Math.max.apply(null, runs.map(r => r.peak)))); lo = 0; }
  if (hi === lo) hi = lo + 1;
  const pxOf = ms => pad.l + ms / span * gw;
  const pyOf = v => pad.t + gh - (v - lo) / (hi - lo) * gh;
  // the grid, labelled, because a chart you cannot read a value off is decoration
  c.font = "700 9px 'JetBrains Mono',ui-monospace,monospace";
  c.textBaseline = 'middle'; c.textAlign = 'right';
  const steps = 5;
  for (let i = 0; i <= steps; i++) {
    const v = lo + (hi - lo) * i / steps, y = Math.round(pyOf(v)) + .5;
    c.strokeStyle = (v === 0 && lo < 0) ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.07)';
    c.beginPath(); c.moveTo(pad.l, y); c.lineTo(w - pad.r, y); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.4)';
    c.fillText((Math.abs(hi - lo) < 8 ? v.toFixed(1) : Math.round(v)), pad.l - 7, y);
  }
  c.textAlign = 'center'; c.textBaseline = 'top';
  const secs = span / 1000, tick = secs > 20 ? 5 : secs > 10 ? 2 : 1;
  for (let s = 0; s <= secs + .001; s += tick) {
    const x = Math.round(pxOf(s * 1000)) + .5;
    c.strokeStyle = 'rgba(255,255,255,.055)';
    c.beginPath(); c.moveTo(x, pad.t); c.lineTo(x, pad.t + gh); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.4)'; c.fillText(s + 's', x, pad.t + gh + 6);
  }
  runs.forEach((sl, k) => {
    const s = series[k], col = SPEC_COL[sl.ci];
    c.strokeStyle = col; c.lineWidth = 2.2; c.lineJoin = 'round';
    c.beginPath();
    for (let i = 0; i < s.length; i++) {
      const x = pxOf(i / (s.length - 1) * sl.sim.ms), y = pyOf(s[i]);
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke();
    // every miss, in that run's colour, along the floor
    sl.sim.ev.forEach(e => {
      if (e.k !== 'm') return;
      c.fillStyle = col; c.globalAlpha = .55;
      if (pn.metric !== 'miss') c.fillRect(pxOf(e.t) - 1, pad.t + gh - 4 - k * 5, 2, 4);
      c.globalAlpha = 1;
    });
  });
  // the crosshair reads the exact value off every line at once
  // on a lead chart, the stretch where the gap moved most is the answer to the only
  // question a spectator actually has, so it is marked rather than left to be found
  if (pn.metric === 'lead' && runs.length > 1 && series[0].length > 8) {
    const a0 = series[0], win = Math.max(4, Math.round(a0.length / 12));
    let bi = -1, bv = 0;
    for (let i = 0; i + win < a0.length; i++) {
      const d = Math.abs(a0[i + win] - a0[i]);
      if (d > bv) { bv = d; bi = i; }
    }
    if (bi >= 0 && bv >= 2) {
      const x1 = pxOf(bi / (a0.length - 1) * span), x2 = pxOf((bi + win) / (a0.length - 1) * span);
      c.fillStyle = 'rgba(255,204,77,.08)';
      c.fillRect(x1, pad.t, x2 - x1, gh);
      c.strokeStyle = 'rgba(255,204,77,.45)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(x1 + .5, pad.t); c.lineTo(x1 + .5, pad.t + gh);
      c.moveTo(x2 + .5, pad.t); c.lineTo(x2 + .5, pad.t + gh); c.stroke();
      c.font = "800 8px 'JetBrains Mono',ui-monospace,monospace";
      c.fillStyle = 'rgba(255,204,77,.8)'; c.textAlign = 'left'; c.textBaseline = 'top';
      if (x2 - x1 > 54) c.fillText('decided here', x1 + 4, pad.t + 3);
    }
  }
  const hov = pn.hx >= 0;
  const hx = hov ? pn.hx : Math.max(0, Math.min(1, t / span));
  const hms = hx * span, cx = pxOf(hms);
  c.strokeStyle = hov ? 'rgba(255,255,255,.6)' : 'rgba(255,255,255,.85)';
  c.setLineDash(hov ? [3, 3] : []);
  c.lineWidth = 1.5; c.beginPath(); c.moveTo(cx, pad.t); c.lineTo(cx, pad.t + gh); c.stroke();
  c.setLineDash([]);
  const read = runs.map((sl, k) => {
    const s = series[k];
    const i = Math.max(0, Math.min(s.length - 1, Math.round(hms / sl.sim.ms * (s.length - 1))));
    const v = hms > sl.sim.ms ? null : s[i];
    if (v !== null) {
      c.fillStyle = SPEC_COL[sl.ci];
      c.beginPath(); c.arc(cx, pyOf(v), 3.5, 0, 7); c.fill();
    }
    return { name: sl.row.username, v, col: SPEC_COL[sl.ci] };
  });
  // the readout is crowding in a small panel, so it waits until you point at one
  if (!hov) return;
  const bw = Math.min(132, Math.max(84, gw - 16)), bh2 = 16 + read.length * 14;
  const bx = cx + bw + 12 < w ? cx + 10 : cx - bw - 10, by = pad.t + 6;
  c.fillStyle = 'rgba(8,11,16,.92)'; c.strokeStyle = 'rgba(255,255,255,.14)';
  roundRect2(c, bx, by, bw, bh2, 7); c.fill(); c.stroke();
  c.textAlign = 'left'; c.textBaseline = 'middle';
  c.fillStyle = 'rgba(255,255,255,.5)';
  c.fillText((hms / 1000).toFixed(2) + 's', bx + 8, by + 9);
  read.forEach((r, i) => {
    const y = by + 22 + i * 14;
    c.fillStyle = r.col; c.fillRect(bx + 8, y - 3, 6, 6);
    c.fillStyle = 'rgba(255,255,255,.8)';
    c.fillText(r.name.slice(0, bw < 110 ? 6 : 9), bx + 19, y);
    c.textAlign = 'right';
    c.fillStyle = '#fff';
    c.fillText(r.v === null ? '–' : (Math.abs(r.v) < 10 ? r.v.toFixed(1) : Math.round(r.v)), bx + bw - 8, y);
    c.textAlign = 'left';
  });
}
function specFrame() {
  const t = SPEC.t, runs = specFilled();
  SPEC.charts.forEach(pn => specChart(pn, t));
  SPEC.slots.forEach((sl, i) => {
    if (!sl || !sl.sim) return;
    const tt = Math.min(t, sl.sim.ms);
    const st = specBoard(sl, tt);
    if (SPEC.show.strip) specStrip(sl, tt);
    if (SPEC.show.graph) specGraph(sl, tt, runs.find(o => o !== sl));
    if (SPEC.show.kps && sl.fire) {
      const k = specKps(sl.sim, tt), pc = Math.max(0, Math.min(1, k / SPEC_TOP));
      sl.fire.style.height = (pc * 100).toFixed(1) + '%';
      if (sl.kpsn) sl.kpsn.textContent = k.toFixed(1);
    }
    if (sl.live) sl.live.textContent = st ? st.s : 0;
    if (sl.pbad) sl.pbad.classList.toggle('on', !!sl.sim.pf && tt >= sl.sim.pf);
  });
  const cl = $('specclk');
  if (cl) cl.textContent = (SPEC.t / 1000).toFixed(2) + 's';
  const sc = $('specscrub');
  if (sc && document.activeElement !== sc) sc.value = String(Math.round(SPEC.t));
}
function specPlayBtn() {
  const b = $('specplay');
  if (b) { b.classList.toggle('on', SPEC.playing); b.innerHTML = SPEC.playing ? '\u275a\u275a' : '\u25b6'; }
}
function specFilled() { return SPEC.slots.filter(Boolean); }
// boards and charts share the same four places, so a chart is the size of a run
function specCount() { return specFilled().length + SPEC.charts.length; }
function specNextFree() { for (let i = 0; i < SPEC_MAX; i++) if (!SPEC.slots[i]) return i; return -1; }
// there is no way to ask a browser whether it is a laptop. the two things it will
// answer are how wide the window is and whether a pointer can hover precisely, and a
// phone or a plain tablet fails one or the other
function specDesktop() {
  if (innerWidth < SPEC_MIN) return false;
  try { return matchMedia('(pointer: fine)').matches && matchMedia('(hover: hover)').matches; }
  catch (e) { return true; }
}
function specSlotHTML(i) {
  const sl = SPEC.slots[i];
  if (!sl) return '';
  const r = sl.row, st = sl.stats, col = SPEC_COL[sl.ci];
  // name the look, so a board in unfamiliar colours is explained rather than puzzling
  const wh = sl.what ? ' \u00b7 what if: ' + esc(sl.what) +
    (sl.pred ? ' \u00b7 last ' + sl.pred + ' predicted' : '') : '';
  const lk = SPEC.show.own && sl.look && sl.look.named
    ? ' \u00b7 ' + esc([sl.look.thName, sl.look.palName].filter(Boolean).join(' ')) : '';
  const kps = SPEC.show.kps ? '<div class="skps"><i></i><span class="kpsn">0.0</span></div>' : '';
  const strip = SPEC.show.strip ? '<div class="sstrip"><canvas></canvas></div>' : '';
  const graph = SPEC.show.graph ? '<div class="sgraph"><canvas></canvas></div>' : '';
  const stats = SPEC.show.stats
    ? '<div class="sstats">' +
      '<div><span>peak</span><b>' + st.peak + '</b><i>keys/s</i></div>' +
      '<div><span>gap</span><b>' + Math.round(st.mean) + '</b><i>ms avg</i></div>' +
      '<div><span>steady</span><b>' + Math.round(st.sd) + '</b><i>ms swing</i></div>' +
      '<div><span>streak</span><b>' + st.streak + '</b><i>clean</i></div>' +
      '<div class="slanes"><span>lanes</span>' + st.lane.map((v, l) =>
        '<i style="background:' + specEye(sl).col[l] + '" title="' + Math.round(v) + 'ms">' +
        (v ? Math.round(v) : '–') + '</i>').join('') + '</div>' +
      '</div>' : '';
  return '<div class="sslot" data-slot="' + i + '" style="--sc:' + col + '">' +
    '<div class="shead"><u class="sdot"></u><b>' + esc(r.username || '') + '</b>' +
    (sl.fake ? '<em class="fakeb" title="not a run anybody played">WHAT IF</em>' : '') +
    (sl.pred ? '<em class="predb" title="past this point the run is forecast at their' +
      ' average pace, not played">PREDICTING</em>' : '') +
    '<span class="ssc"><u class="live">0</u> / ' + r.score + '</span>' +
    '<span class="sdim">' + r.mode + 's · ' + (r.misses | 0) + ' missed' + lk + wh + '</span>' +
    '<button class="small sx" data-drop="' + i + '" title="remove">×</button></div>' +
    '<div class="sbody">' + kps + '<canvas class="scv"></canvas></div>' +
    strip + graph + stats + '</div>';
}
function nth(n) { return n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'; }
// every measure one row, every loaded run one column, best value lit. this is the
// panel that answers "who is actually better and at what", which no single line can
const SPEC_ROWS = [
  { k: 'score',  label: 'tiles',        get: sl => sl.row.score,              hi: 1 },
  { k: 'misses', label: 'misses',       get: sl => sl.row.misses | 0,         hi: -1 },
  { k: 'peak',   label: 'best second',  get: sl => sl.stats.peak,             hi: 1, unit: 'keys' },
  { k: 'mean',   label: 'avg gap',      get: sl => Math.round(sl.stats.mean), hi: -1, unit: 'ms' },
  { k: 'sd',     label: 'swing',        get: sl => Math.round(sl.stats.sd),   hi: -1, unit: 'ms' },
  { k: 'steady', label: 'steadiness',   get: sl => sl.stats.steady,           hi: 1, unit: '%' },
  { k: 'streak', label: 'best streak',  get: sl => sl.stats.streak,           hi: 1 },
  { k: 'rec',    label: 'after a miss', get: sl => Math.round(sl.stats.rec),  hi: -1, unit: 'ms' },
  { k: 'froze',  label: 'time frozen',  get: sl => +(sl.stats.froze / 1000).toFixed(1), hi: -1, unit: 's' },
  { k: 'lane0',  label: 'lane 1',       get: sl => Math.round(sl.stats.lane[0]), hi: -1, unit: 'ms' },
  { k: 'lane1',  label: 'lane 2',       get: sl => Math.round(sl.stats.lane[1]), hi: -1, unit: 'ms' },
  { k: 'lane2',  label: 'lane 3',       get: sl => Math.round(sl.stats.lane[2]), hi: -1, unit: 'ms' },
  { k: 'worst',  label: 'slowest move', get: sl => sl.stats.worst
      ? (sl.stats.worst.a + 1) + '\u2192' + (sl.stats.worst.b + 1) + ' ' + Math.round(sl.stats.worst.v) + 'ms'
      : '\u2013', hi: 0 }
];
// a what-if is a real recording with its timings rewritten, then put back through the
// same simulator. the tile order comes from the seed, so the result is a run that could
// have happened on those exact tiles rather than a curve drawn to look plausible
// the tile order is a single stream off the seed, so a run that lasts longer than the
// one recorded can still be told which lane each extra press was supposed to hit
function specLanes(seed, n) {
  const rnd = mulberry32((seed || 0) >>> 0), out = [];
  let prev = -1;
  while (out.length < n) {
    let l; do { l = Math.floor(rnd() * LANES); } while (l === prev && rnd() < .6);
    prev = l; out.push(l);
  }
  return out;
}
// the stretches a miss froze them for. in a what-if where nothing is missed those
// seconds are handed back, so every press after a freeze moves up by its length
function specFrozen(sim) {
  const sp = [];
  sim.ev.forEach(e => { if (e.k === 'm') sp.push([e.t, e.u]); });
  sp.sort((a, b) => a[0] - b[0]);
  const m = [];
  sp.forEach(x => {
    const l = m[m.length - 1];
    if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else m.push([x[0], x[1]]);
  });
  return m;
}
function specFrozenBy(sp, t) {
  let n = 0;
  for (let i = 0; i < sp.length && sp[i][0] < t; i++) n += Math.min(t, sp[i][1]) - sp[i][0];
  return n;
}
function specWhatRp(sl, o) {
  const sim = sl.sim, dur = sim.ms;
  const hits = sim.ev.filter(e => e.k === 'h');
  const gaps = [];
  for (let i = 1; i < hits.length; i++) gaps.push(hits[i].t - hits[i - 1].t);
  const sorted = gaps.slice().sort((a, b) => a - b);
  const med = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 200;
  const p90 = sorted.length ? sorted[Math.floor(sorted.length * 0.9)] : med;
  const avg = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
  const t0 = hits.length ? hits[0].t : 0;
  let times = [];
  if (o.peak && sl.stats.peak > 0) {
    const iv = 1000 / sl.stats.peak;
    for (let t = t0; t < dur; t += iv) times.push(t);
  } else if (o.median && med > 0) {
    for (let t = t0; t < dur; t += med) times.push(t);
  } else {
    // every press they made, or only the ones that were on target
    let src = (o.nomiss ? sim.ev : hits).map(e => e.t).sort((a, b) => a - b);
    if (o.nomiss) {
      // the clock a freeze took off them comes back, and the rest of the run slides
      // forward into it. that is what leaves room at the end worth predicting
      const sp = specFrozen(sim);
      if (sp.length) {
        let pv = -1;
        src = src.map(t => {
          let v = Math.round(t - specFrozenBy(sp, t));
          if (v <= pv) v = pv + 1;
          pv = v; return v;
        });
      }
    }
    if (o.nodither && src.length) {
      // the slowest gaps pulled back to the median, the rest left alone, and
      // everything after a shortened gap moves up with it
      times = [src[0]];
      for (let i = 1; i < src.length; i++) {
        const g = src[i] - src[i - 1];
        times.push(times[i - 1] + (g > p90 ? med : g));
      }
      times = times.filter(t => t < dur);
    } else times = src;
  }
  // time the rewrite gives back is time they would have kept playing through. rather
  // than let the run stop early with the clock still going, it carries on at the pace
  // they averaged, and every one of those presses is flagged so nothing invented
  // is ever read as something they did
  let pf = 0, pc = 0;
  const lastT = times.length ? times[times.length - 1] : t0;
  if (avg > 0 && dur - lastT > avg) {
    pf = Math.round(lastT);
    for (let t = lastT + avg; t < dur; t += avg) { times.push(t); pc++; }
  }
  // each press lands on the lane the run was asking for, which is what makes it a hit
  const lanes = specLanes(sl.rp ? sl.rp.s : 0, times.length + 4);
  const pr = [];
  times.forEach((t, i) => {
    const lane = lanes[i];
    if (t < dur && lane !== undefined) pr.push(Math.round(t), lane);
  });
  return { s: sl.rp ? sl.rp.s : 0, d: sl.rp ? sl.rp.d : sl.row.mode, p: pr, pf, pc };
}
function specWhatSim(sl, o) {
  if (!sl.rp) return null;
  const key = [o.nomiss ? 1 : 0, o.nodither ? 1 : 0, o.median ? 1 : 0, o.peak ? 1 : 0].join('');
  if (sl._wk === key && sl._ws) return sl._ws;
  const sim = specSim(specWhatRp(sl, o));
  sl._wk = key; sl._ws = sim;
  return sim;
}
function specAnyWhat(o) { return !!(o && (o.nomiss || o.nodither || o.median || o.peak)); }
const SPEC_WOPT = [
  { k: 'nomiss', label: 'no misses', why: 'every press lands' },
  { k: 'nodither', label: 'no dithering', why: 'slowest tenth pulled to the median' },
  { k: 'median', label: 'median pace held', why: 'their usual gap, throughout' },
  { k: 'peak', label: 'best second held', why: 'their best rate, throughout' }
];
function specTableHTML(k) {
  const runs = specFilled();
  if (!runs.length) {
    return '<div class="sslot schart stable" data-chart="' + k + '">' +
      '<div class="shead"><u class="sdot tdot"></u><b>COMPARE</b>' +
      '<button class="small sx" data-cdrop="' + k + '" title="remove">\u00d7</button></div>' +
      '<div class="cbody tbody"><div class="empty">load a run to compare</div></div></div>';
  }
  let rows = '';
  SPEC_ROWS.forEach(r => {
    const vals = runs.map(sl => r.get(sl));
    let best = null;
    if (r.hi) {
      const nums = vals.filter(v => typeof v === 'number');
      if (nums.length > 1) best = r.hi > 0 ? Math.max.apply(null, nums) : Math.min.apply(null, nums);
    }
    rows += '<tr><th>' + r.label + (r.unit ? ' <i>' + r.unit + '</i>' : '') + '</th>' +
      vals.map((v, i) => '<td' + (best !== null && v === best ? ' class="win"' : '') +
        ' style="--sc:' + SPEC_COL[runs[i].ci] + '">' + v + '</td>').join('') + '</tr>';
  });
  return '<div class="sslot schart stable" data-chart="' + k + '">' +
    '<div class="shead"><u class="sdot tdot"></u><b>COMPARE</b>' +
    '<span class="sdim">best value lit</span>' +
    '<button class="small sx" data-cdrop="' + k + '" title="remove">\u00d7</button></div>' +
    '<div class="cbody tbody"><table class="ctab"><tr><th></th>' +
    runs.map(sl => '<td class="cth' + (sl.fake ? ' fk' : '') + '" style="--sc:' + SPEC_COL[sl.ci] + '">' +
      esc((sl.row.username || '').slice(0, 8)) +
      (sl.fake ? '<u>what if</u>' : '') + '</td>').join('') + '</tr>' + rows + '</table>' +
    specWhatIfHTML(runs, k) + specMatrixBlock(k, runs) + '</div></div>';
}
function specWhatIfHTML(runs, k) {
  const pn = SPEC.charts[k];
  const o = pn.opts || (pn.opts = { nomiss: false, nodither: false, median: false, peak: false });
  const on = specAnyWhat(o);
  const sw = SPEC_WOPT.map(w =>
    '<button class="wopt' + (o[w.k] ? ' on' : '') + '" data-wopt="' + k + ':' + w.k + '">' +
    '<b>' + w.label + '</b><i>' + w.why + '</i></button>').join('');
  let rows = '';
  runs.forEach(sl => {
    const sim = on ? specWhatSim(sl, o) : null;
    const was = sl.row.score, now = sim ? sim.score : was, d = now - was;
    const pb = sim && sim.pf ? now - specAt(sim, sim.pf).s : 0;
    rows += '<tr><th style="--sc:' + SPEC_COL[sl.ci] + '" class="cth' + (sl.fake ? ' fk' : '') + '">' +
      esc((sl.row.username || '').slice(0, 10)) + (sl.fake ? '<u>what if</u>' : '') + '</th>' +
      '<td>' + was + '</td><td class="' + (d > 0 ? 'win' : '') + '">' + now +
      '<u>' + (d >= 0 ? '+' : '') + d + '</u>' +
      (pb > 0 ? '<i class="wpr" title="filled in at their average pace, not played">' +
        pb + ' predicted</i>' : '') + '</td></tr>';
  });
  return '<div class="cwhat"><h5>WHAT IF</h5>' +
    '<div class="wopts">' + sw + '</div>' +
    '<table class="ctab wtab"><tr><th></th><td class="cth">ran</td><td class="cth">would</td></tr>' +
    rows + '</table>' +
    '<div class="wgwrap"><canvas class="wcv"></canvas></div>' +
    (on ? '<div class="wgo">' + runs.map(sl =>
      '<button class="small wplay" data-wplay="' + k + ':' + sl.ci + '">\u25b6 watch ' +
      esc((sl.row.username || '').slice(0, 9)) + '</button>').join('') + '</div>' : '') +
    '<div class="empty">' + (on ? 'rebuilt on the same tiles. gold = predicted at their average pace'
      : 'switch one on to see the run it would have been') + '</div></div>';
}
// the real climb against the one that did not happen
function specWhatGraph(pn, cv) {
  const ctx = cv.__c || (cv.__c = cv.getContext('2d'));
  const d = Math.min(devicePixelRatio || 1, 2);
  const r = cv.getBoundingClientRect();
  if (!r.width || !r.height) return;
  cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  const w = r.width, h = r.height, pad = { l: 28, r: 8, t: 8, b: 16 };
  const gw = w - pad.l - pad.r, gh = h - pad.t - pad.b;
  ctx.clearRect(0, 0, w, h);
  const runs = specFilled();
  if (!runs.length) return;
  const o = pn.opts || {}, on = specAnyWhat(o);
  const span = specEnd() || 1;
  const lines = [];
  runs.forEach(sl => {
    lines.push({ c: sl.scurve, col: SPEC_COL[sl.ci], dash: false });
    if (on) {
      const sim = specWhatSim(sl, o);
      if (sim) lines.push({ c: specScoreCurve(sim), col: SPEC_COL[sl.ci], dash: true,
        pf: sim.pf && sim.ms ? sim.pf / sim.ms : 0 });
    }
  });
  let hi = 1;
  lines.forEach(l => l.c.forEach(v => { if (v > hi) hi = v; }));
  hi = Math.ceil(hi / 10) * 10;
  ctx.font = "700 8px 'JetBrains Mono',ui-monospace,monospace";
  ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.fillStyle = 'rgba(255,255,255,.3)';
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let i = 0; i <= 2; i++) {
    const v = hi * i / 2, y = pad.t + gh - (v / hi) * gh;
    ctx.beginPath(); ctx.moveTo(pad.l, y + .5); ctx.lineTo(pad.l + gw, y + .5); ctx.stroke();
    ctx.fillText(String(Math.round(v)), pad.l - 4, y);
  }
  // the stretch nobody played, shaded so it reads as a forecast rather than a result
  const pfs = lines.filter(l => l.pf > 0).map(l => l.pf);
  if (pfs.length) {
    const x0 = pad.l + Math.min.apply(null, pfs) * gw;
    ctx.fillStyle = 'rgba(255,214,102,.07)';
    ctx.fillRect(x0, pad.t, pad.l + gw - x0, gh);
    ctx.strokeStyle = 'rgba(255,214,102,.32)'; ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(x0 + .5, pad.t); ctx.lineTo(x0 + .5, pad.t + gh); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,214,102,.6)';
    ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText('predicted', x0 + 3, pad.t + gh - 1);
  }
  lines.forEach(l => {
    const n = l.c.length - 1;
    const seg = (a, b, pr) => {
      if (b <= a) return;
      ctx.strokeStyle = l.col; ctx.lineWidth = l.dash ? 1.6 : 1;
      ctx.globalAlpha = pr ? .5 : (l.dash ? 1 : .38);
      ctx.setLineDash(pr ? [2, 3] : (l.dash ? [4, 3] : []));
      ctx.beginPath();
      for (let i = a; i <= b; i++) {
        const x = pad.l + (i / n) * gw, y = pad.t + gh - (l.c[i] / hi) * gh;
        i === a ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    const bx = l.pf > 0 ? Math.round(l.pf * n) : 0;
    if (bx > 0 && bx < n) { seg(0, bx, false); seg(bx, n, true); } else seg(0, n, false);
  });
  ctx.setLineDash([]); ctx.globalAlpha = 1;
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.fillText(on ? 'faint = ran, bold = would have' : 'faint = as it ran', pad.l + 2, pad.t + 1);
}
// nine cells: how long each hand movement takes. the diagonal is a repeated lane
function specMatrixHTML(k) {
  const pn = SPEC.charts[k], runs = specFilled();
  const sl = runs.filter(r => !pn.hide[r.ci])[0] || runs[0];
  const lines = runs.map(r =>
    '<button class="cline' + (r === sl ? '' : ' off') + '" data-cline="' + k + ':' + r.ci + '"' +
    ' style="--sc:' + SPEC_COL[r.ci] + '" title="' + esc(r.row.username || '') + '">' +
    '<i></i>' + esc((r.row.username || '').slice(0, 7)) + '</button>').join('') ||
    '<span class="cnone">no runs loaded</span>';
  let grid = '<div class="empty">load a run</div>';
  if (sl) {
    const vs = [];
    for (let a = 0; a < LANES; a++) for (let b = 0; b < LANES; b++) if (sl.stats.trn[a][b]) vs.push(sl.stats.tr[a][b]);
    const lo = vs.length ? Math.min.apply(null, vs) : 0, hi = vs.length ? Math.max.apply(null, vs) : 1;
    grid = '<table class="mtx"><tr><th></th><th>to 1</th><th>to 2</th><th>to 3</th></tr>';
    for (let a = 0; a < LANES; a++) {
      grid += '<tr><th>from ' + (a + 1) + '</th>';
      for (let b = 0; b < LANES; b++) {
        const n = sl.stats.trn[a][b], v = sl.stats.tr[a][b];
        const f = (hi > lo && n) ? (v - lo) / (hi - lo) : 0;
        grid += n
          ? '<td style="background:rgba(255,' + Math.round(170 - 150 * f) + ',' + Math.round(80 - 70 * f) +
            ',' + (0.1 + 0.42 * f).toFixed(2) + ')" title="' + n + ' times">' + Math.round(v) + '</td>'
          : '<td class="nil">\u2013</td>';
      }
      grid += '</tr>';
    }
    grid += '</table>';
  }
  return '<div class="sslot schart smtx" data-chart="' + k + '">' +
    '<div class="shead"><u class="sdot mdot"></u><b>MOVEMENT</b>' +
    '<span class="sdim">ms per move</span>' +
    '<button class="small sx" data-cdrop="' + k + '" title="remove">\u00d7</button></div>' +
    '<div class="cbody tbody">' + grid + '</div>' +
    '<div class="cfoot"><div class="clines">' + lines + '</div></div></div>';
}
// each cell is how long the player took between hitting a tile in the row's lane and
// the next tile in the column's lane. the diagonal is the same key twice in a row;
// everything else is a hand movement. brighter means slower, so the bright cells are
// the movements costing them time
function specMatrixBlock(k, runs) {
  const pn = SPEC.charts[k];
  if (!runs.length) return '';
  if (pn.mci === undefined || !runs.some(r => r.ci === pn.mci)) pn.mci = runs[0].ci;
  const sl = runs.filter(r => r.ci === pn.mci)[0];
  const chips = runs.length > 1 ? '<div class="clines">' + runs.map(r =>
    '<button class="cline' + (r.ci === pn.mci ? '' : ' off') + '" data-mpick="' + k + ':' + r.ci + '"' +
    ' style="--sc:' + SPEC_COL[r.ci] + '"><i></i>' + esc((r.row.username || '').slice(0, 7)) +
    '</button>').join('') + '</div>' : '';
  const vs = [];
  for (let a = 0; a < LANES; a++) for (let b = 0; b < LANES; b++) if (sl.stats.trn[a][b]) vs.push(sl.stats.tr[a][b]);
  const lo = vs.length ? Math.min.apply(null, vs) : 0, hi = vs.length ? Math.max.apply(null, vs) : 1;
  let grid = '<table class="mtx"><tr><th></th><th>to 1</th><th>to 2</th><th>to 3</th></tr>';
  for (let a = 0; a < LANES; a++) {
    grid += '<tr><th>from ' + (a + 1) + '</th>';
    for (let b = 0; b < LANES; b++) {
      const n = sl.stats.trn[a][b], v = sl.stats.tr[a][b];
      const f = (hi > lo && n) ? (v - lo) / (hi - lo) : 0;
      grid += n
        ? '<td style="background:rgba(255,' + Math.round(170 - 150 * f) + ',' + Math.round(80 - 70 * f) +
          ',' + (0.1 + 0.42 * f).toFixed(2) + ')" title="' + n + ' times">' + Math.round(v) + '</td>'
        : '<td class="nil" title="never happened">\u2013</td>';
    }
    grid += '</tr>';
  }
  grid += '</table>';
  const w = sl.stats.worst;
  return '<div class="cwhat cmtxb"><h5>MOVEMENT \u00b7 MS PER MOVE</h5>' + chips + grid +
    '<div class="empty">time from a tile in the row\u0027s lane to the next one in the column\u0027s.' +
    ' the diagonal is the same key twice. brighter is slower.' +
    (w ? ' <b>' + (w.a + 1) + '\u2192' + (w.b + 1) + '</b> is their slowest at ' +
      Math.round(w.v) + 'ms.' : '') + '</div></div>';
}
function specChartHTML(k) {
  const pn = SPEC.charts[k];
  const met = Object.keys(SPEC_MET).map(m =>
    '<button class="cmet' + (pn.metric === m ? ' on' : '') + '" data-cmet="' + k + ':' + m + '">' +
    SPEC_MET[m].label + '</button>').join('');
  // one switch per loaded run, in that run's own colour, so a line can be taken out
  // of this chart without being taken off the screen
  const lines = specFilled().map(sl =>
    '<button class="cline' + (pn.hide[sl.ci] ? ' off' : '') + (sl.fake ? ' fk' : '') +
    '" data-cline="' + k + ':' + sl.ci + '"' +
    ' style="--sc:' + SPEC_COL[sl.ci] + '" title="' + esc(sl.row.username || '') +
    (sl.fake ? ' \u2014 a what if, not a run anybody played' : '') + '">' +
    '<i></i>' + esc((sl.row.username || '').slice(0, 7)) + '</button>').join('') ||
    '<span class="cnone">no runs loaded</span>';
  return '<div class="sslot schart" data-chart="' + k + '">' +
    '<div class="shead"><u class="sdot cdot"></u><b>' + SPEC_MET[pn.metric].label + '</b>' +
    '<span class="sdim">' + SPEC_MET[pn.metric].unit + '</span>' +
    '<button class="small sx" data-cdrop="' + k + '" title="remove">\u00d7</button></div>' +
    '<div class="cbody"><canvas class="ccv"></canvas></div>' +
    '<div class="cfoot"><div class="cmets">' + met + '</div>' +
    '<div class="clines">' + lines + '</div></div></div>';
}
function specSizeChart(pn) {
  const cv = pn.cv; if (!cv) return;
  const r = cv.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2);
  cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d);
  pn.ctx = cv.getContext('2d'); pn.ctx.setTransform(d, 0, 0, d, 0, 0);
  pn.w = r.width; pn.h = r.height;
}
function specRender() {
  const slots = $('specslots');
  if (!slots) return;
  const runs = specFilled();
  // the scrubber spans the longest run loaded, not a fixed second
  const sc0 = $('specscrub');
  if (sc0) { const e0 = specEnd(); sc0.max = String(e0); sc0.step = String(Math.max(10, Math.round(e0 / 600))); }
  slots.className = 'n' + Math.max(1, specCount());
  let html = '';
  SPEC.slots.forEach((s, i) => { if (s) html += specSlotHTML(i); });
  SPEC.charts.forEach((pn, k) => {
    html += pn.kind === 'table' ? specTableHTML(k)
      : pn.kind === 'matrix' ? specMatrixHTML(k) : specChartHTML(k);
  });
  if (!html) html = '<div class="sslot empty"><button class="sadd" data-add="1">🔍 pick a run to watch</button></div>';
  slots.innerHTML = html;
  SPEC.slots.forEach((sl, i) => {
    if (!sl) return;
    const box = slots.querySelector('[data-slot="' + i + '"]');
    if (!box) return;
    sl.cv = box.querySelector('.scv'); sl.ctx = sl.cv.getContext('2d');
    sl.fire = box.querySelector('.skps i'); sl.kpsn = box.querySelector('.kpsn');
    sl.live = box.querySelector('.live');
    sl.pbad = box.querySelector('.predb');
    const s2 = box.querySelector('.sstrip canvas');
    sl.sv = s2 || null; sl.sctx = s2 ? s2.getContext('2d') : null;
    const g2 = box.querySelector('.sgraph canvas');
    sl.gv = g2 || null; sl.gctx = g2 ? g2.getContext('2d') : null;
    specSize(sl);
  });
  SPEC.charts.forEach((pn, k) => {
    const box = slots.querySelector('[data-chart="' + k + '"]');
    if (!box) return;
    const wcv = box.querySelector('.wcv');
    if (wcv) requestAnimationFrame(() => specWhatGraph(pn, wcv));
    pn.cv = box.querySelector('.ccv');
    if (!pn.cv) { pn.ctx = null; return; }
    specSizeChart(pn);
    pn.cv.onmousemove = e => {
      const r = pn.cv.getBoundingClientRect();
      const l = pn.w < 420 ? 32 : 46;
      pn.hx = Math.max(0, Math.min(1, (e.clientX - r.left - l) / Math.max(1, r.width - l - 12)));
      specFrame();
    };
    pn.cv.onmouseleave = () => { pn.hx = -1; specFrame(); };
    pn.cv.onclick = () => {
      if (pn.hx < 0) return;
      SPEC.t = pn.hx * specEnd(); SPEC.playing = false; specPlayBtn(); specFrame();
    };
  });
  slots.querySelectorAll('[data-add]').forEach(b => b.onclick = () => specPick(specNextFree()));
  slots.querySelectorAll('[data-cmet]').forEach(b => b.onclick = () => {
    const [k, m] = b.dataset.cmet.split(':');
    SPEC.charts[+k].metric = m; SPEC.charts[+k].hx = -1;
    specRender();
  });
  slots.querySelectorAll('[data-cline]').forEach(b => b.onclick = () => {
    const [k, ci] = b.dataset.cline.split(':');
    const pn = SPEC.charts[+k];
    if (pn.kind === 'matrix') {
      // one run at a time here: nine cells of two runs at once reads as noise
      specFilled().forEach(r => { pn.hide[r.ci] = r.ci !== +ci; });
    } else pn.hide[+ci] = !pn.hide[+ci];
    specRender();
  });
  slots.querySelectorAll('[data-wopt]').forEach(b => b.onclick = () => {
    const [k, key] = b.dataset.wopt.split(':');
    const o = SPEC.charts[+k].opts;
    o[key] = !o[key];
    // one pace can be held at a time, so choosing one puts the other down
    if (key === 'peak' && o.peak) o.median = false;
    if (key === 'median' && o.median) o.peak = false;
    specRender();
  });
  slots.querySelectorAll('[data-mpick]').forEach(b => b.onclick = () => {
    const [k, ci] = b.dataset.mpick.split(':');
    SPEC.charts[+k].mci = +ci;
    specRender();
  });
  slots.querySelectorAll('[data-wplay]').forEach(b => b.onclick = () => {
    const [k, ci] = b.dataset.wplay.split(':');
    specWatchWhat(+k, +ci);
  });
  slots.querySelectorAll('[data-cdrop]').forEach(b => b.onclick = () => {
    SPEC.charts.splice(+b.dataset.cdrop, 1);
    specRender(); specTools();
  });
  slots.querySelectorAll('[data-drop]').forEach(b => b.onclick = () => {
    SPEC.slots[+b.dataset.drop] = null;
    const f = specFilled();
    SPEC.slots = [0, 1, 2, 3].map(k => f[k] || null);
    SPEC.slots.forEach((s, k) => { if (s) s.ci = k; });
    specRender(); specTools();
  });
  specFrame();
}
function specTools() {
  const t = $('spectools');
  if (!t) return;
  const room = specCount() < SPEC_MAX;
  const chip = (k, on, label) => '<button class="schip' + (on ? ' on' : '') + '" data-tog="' + k + '">' + label + '</button>';
  t.innerHTML = chip('kps', SPEC.show.kps, '🔥 keys/s') +
    chip('strip', SPEC.show.strip, '\u2630 input') +
    chip('graph', SPEC.show.graph, '📈 pace') +
    chip('stats', SPEC.show.stats, '📊 stats') +
    chip('own', SPEC.show.own, '\uD83C\uDFA8 their colours') +
    '<span class="sgap"></span>' +
    (room ? '<button class="schip addchip" id="specadd">\u2795 add a run</button>' +
            '<button class="schip addchip addc" id="specaddc">📉 add a chart</button>' +
            '<button class="schip addchip addt" id="specaddt">\uD83D\uDD22 add a table</button>' : '');
  t.querySelectorAll('[data-tog]').forEach(b => b.onclick = () => {
    SPEC.show[b.dataset.tog] = !SPEC.show[b.dataset.tog];
    specTools(); specRender();
  });
  const add = $('specadd');
  if (add) add.onclick = () => specPick(specNextFree());
  const addc = $('specaddc');
  if (addc) addc.onclick = () => {
    // a new chart starts on a measure none of the others is showing, so adding a
    // second one tells you something new before you have touched anything
    const used = SPEC.charts.map(p2 => p2.metric);
    const free = Object.keys(SPEC_MET).filter(m => used.indexOf(m) < 0);
    SPEC.charts.push({ kind: 'chart', metric: free[0] || 'pace', hide: {}, hx: -1, cv: null, ctx: null, w: 0, h: 0 });
    specTools(); specRender();
  };
  const addt = $('specaddt');
  if (addt) addt.onclick = () => {
    SPEC.charts.push({ kind: 'table', metric: 'pace', hide: {}, hx: -1, cv: null, ctx: null, w: 0, h: 0 });
    specTools(); specRender();
  };

  const sc = $('specscrub');
  if (sc) sc.max = String(Math.max(1, specEnd()));
}
// the picker. finding a run was the slow part of this: you had to know a name, type
// all of it, wait, then read a flat list of forty. so it opens on the people you are
// most likely to want, answers while you type, takes a game number as readily as a
// name, and lets you cut the list down by mode
let SPK = { who: null, rows: [], mode: 0, sort: 'best', q: '', cache: {} };
async function specSuggest() {
  const seen = {}, out = [];
  if (me && me.id) { seen[me.id] = 1; out.push({ id: me.id, username: me.username, tag: 'you' }); }
  for (const m of [10, 20, 30]) {
    let rows = [];
    try { rows = await fetchBoard(m, 'all'); } catch (e) { rows = []; }
    rows.forEach(r => {
      if (!r.uid || r.rnk > 4 || seen[r.uid]) return;
      seen[r.uid] = 1;
      out.push({ id: r.uid, username: r.username, tag: '#' + r.rnk + ' · ' + m + 's' });
    });
  }
  return out.slice(0, 10);
}
// a game's own number, and for a duel every player in it, because they shared a seed
function specGameHTML(rows) {
  const many = rows.length > 1, head = rows[0].gid.replace(/ \(\d+\)$/, '');
  return '<div class="sphead">GAME ' + esc(head) + (many ? ' \u00b7 ' + rows.length + ' PLAYERS' : '') + '</div>' +
    (many ? '<button class="spf spall" id="spall">\u21ca load all ' + rows.length + ' side by side</button>' : '') +
    '<div class="spruns">' + rows.map(x =>
      '<button class="sprun" data-rid="' + x.id + '"><b>' + x.score + '</b>' +
      '<span>' + esc(x.username || '') + '</span>' +
      '<tt>' + esc(x.gid) + '</tt>' +
      '<i>' + x.mode + 's \u00b7 ' + (x.misses | 0) + ' missed</i>' +
      '<u>' + fmtJoined(x.made) + '</u></button>').join('') + '</div>';
}
function specBindGame(rows) {
  const all = $('spall');
  if (all) all.onclick = async () => {
    all.disabled = true;
    for (const x of rows.slice(0, SPEC_MAX)) {
      const i = specNextFree();
      if (i < 0) break;
      await specLoad(i, x.id, x.username);
    }
    const ov = $('specpick'); if (ov) ov.remove();
  };
  document.querySelectorAll('[data-rid]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    const ok = await specLoad(SPEC.pick, b.dataset.rid, '');
    const ov = $('specpick');
    if (ok && ov) ov.remove(); else if (!ok) b.disabled = false;
  });
}
function specPeopleHTML(rows, head) {
  if (!rows.length) return '<div class="empty">nobody by that name</div>';
  return '<div class="sphead">' + head + '</div>' + rows.map(p =>
    '<button class="spp" data-pid="' + p.id + '" data-pn="' + esc(p.username) + '">' +
    '<b>' + esc(p.username) + '</b>' + (p.tag ? '<i>' + esc(p.tag) + '</i>' : '') + '</button>').join('');
}
function specBindPeople() {
  document.querySelectorAll('[data-pid]').forEach(b =>
    b.onclick = () => specRuns(b.dataset.pid, b.dataset.pn));
}
function specPick(i) {
  if (i < 0) return;
  SPEC.pick = i;
  SPK = { who: null, rows: [], mode: 0, sort: 'best', q: '', cache: SPK.cache || {} };
  const ov = document.createElement('div');
  ov.id = 'specpick';
  ov.innerHTML = '<div class="spbox"><div class="sptop"><h4 id="sptitle">WHOSE RUN?</h4>' +
    '<button class="small" id="spcan">✕</button></div>' +
    '<input id="spq" class="uc" maxlength="16" placeholder="A NAME, OR A GAME NUMBER" autocomplete="off" spellcheck="false">' +
    '<div id="spres"><div class="waiting">loading…</div></div></div>';
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  ($('specfull') || field).appendChild(ov);
  $('spcan').onclick = () => ov.remove();
  specSuggest().then(rows => {
    if (!$('spres') || SPK.who || SPK.q) return;
    $('spres').innerHTML = specPeopleHTML(rows, 'TOP OF THE BOARDS');
    specBindPeople();
  });
  const q = $('spq');
  q.focus();
  let tmr = 0;
  const run = async () => {
    const v = SPK.q;
    if (!v) {
      const rows = await specSuggest();
      if (!$('spres') || SPK.q) return;
      $('spres').innerHTML = specPeopleHTML(rows, 'TOP OF THE BOARDS');
      return specBindPeople();
    }
    // a number is a game, not a name: #778, or #778 (2) for one player of a duel
    const idq = v.match(/^#?\s*(\d+)\s*(?:\(\s*(\d+)\s*\))?$/);
    if (idq) {
      const r2 = await rpc('game_runs', { p_id: +idq[1] }).catch(() => null);
      if (!$('spres') || SPK.q !== v) return;
      let rows = r2 && r2.ok ? await r2.json() : [];
      if (idq[2]) rows = rows.filter(x => x.idx === +idq[2]);
      $('spres').innerHTML = rows.length ? specGameHTML(rows)
        : '<div class="empty">no recorded game numbered #' + esc(idq[1]) + '</div>';
      if (rows.length) specBindGame(rows);
      return;
    }
    // a query already answered is answered again instantly, which is most of typing
    if (SPK.cache[v]) {
      if (!$('spres')) return;
      $('spres').innerHTML = specPeopleHTML(SPK.cache[v], 'PLAYERS');
      return specBindPeople();
    }
    const mine = ++SPEC.sq;
    const r = await rpc('search_all', { q: v }).catch(() => null);
    if (mine !== SPEC.sq || !$('spres')) return;
    const rows = r && r.ok ? await r.json() : [];
    SPK.cache[v] = rows;
    if (SPK.q !== v) return;
    $('spres').innerHTML = specPeopleHTML(rows, 'PLAYERS');
    specBindPeople();
  };
  q.oninput = () => {
    SPK.q = q.value.trim(); SPK.who = null;
    const t = $('sptitle'); if (t) t.textContent = 'WHOSE RUN?';
    clearTimeout(tmr);
    // short enough that the list keeps up with typing, long enough not to spam
    tmr = setTimeout(run, SPK.cache[SPK.q] ? 0 : 110);
    if (SPK.cache[SPK.q] || !SPK.q) run();
  };
  q.onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = document.querySelector('.spp, .sprun');
      if (first) first.click();
    }
  };
}
async function specRuns(id, name) {
  const box = $('spres');
  if (!box) return;
  SPK.who = { id, name };
  const t = $('sptitle'); if (t) t.textContent = name.toUpperCase();
  box.innerHTML = '<div class="waiting">loading…</div>';
  const r = await rpc('player_runs', { p_id: id }).catch(() => null);
  const rows = r && r.ok ? await r.json() : [];
  if (!$('spres') || !SPK.who || SPK.who.id !== id) return;
  SPK.rows = rows; SPK.mode = 0; SPK.sort = 'best';
  specRunsRender();
}
function specRunsRender() {
  const box = $('spres');
  if (!box || !SPK.who) return;
  if (!SPK.rows.length) {
    box.innerHTML = '<div class="empty">' + esc(SPK.who.name) + ' has no recorded runs</div>' +
      '<button class="small spback" id="spback">← someone else</button>';
    $('spback').onclick = () => { SPK.who = null; $('spq').focus(); $('spq').oninput(); };
    return;
  }
  const have = {};
  SPK.rows.forEach(r => { have[r.mode] = 1; });
  const chips = '<div class="spfil">' +
    '<button class="spf' + (SPK.mode === 0 ? ' on' : '') + '" data-fm="0">all</button>' +
    [10, 20, 30].filter(m => have[m]).map(m =>
      '<button class="spf' + (SPK.mode === m ? ' on' : '') + '" data-fm="' + m + '">' + m + 's</button>').join('') +
    '<span class="spgap"></span>' +
    '<button class="spf' + (SPK.sort === 'best' ? ' on' : '') + '" data-fs="best">best</button>' +
    '<button class="spf' + (SPK.sort === 'new' ? ' on' : '') + '" data-fs="new">newest</button>' +
    '</div>';
  let rows = SPK.rows.filter(r => !SPK.mode || r.mode === SPK.mode);
  rows = rows.slice().sort(SPK.sort === 'best'
    ? (a, b) => b.score - a.score || Date.parse(b.made) - Date.parse(a.made)
    : (a, b) => Date.parse(b.made) - Date.parse(a.made));
  // the best in each mode is the run people are usually after, so it says so
  const top = {};
  SPK.rows.forEach(r => { if (!top[r.mode] || r.score > top[r.mode]) top[r.mode] = r.score; });
  box.innerHTML = '<button class="small spback" id="spback">← someone else</button>' + chips +
    '<div class="spruns">' + rows.map(x =>
      '<button class="sprun" data-rid="' + x.id + '"><b>' + x.score + '</b>' +
      '<span>' + x.mode + 's</span>' +
      (x.score === top[x.mode] ? '<em>best</em>' : '') +
      '<tt>' + esc(x.gid || ('#' + x.id)) + '</tt>' +
      '<i>' + (x.misses | 0) + ' missed</i>' +
      '<u>' + fmtJoined(x.made) + '</u></button>').join('') + '</div>';
  $('spback').onclick = () => { SPK.who = null; $('spq').focus(); $('spq').oninput(); };
  document.querySelectorAll('[data-fm]').forEach(b => b.onclick = () => { SPK.mode = +b.dataset.fm; specRunsRender(); });
  document.querySelectorAll('[data-fs]').forEach(b => b.onclick = () => { SPK.sort = b.dataset.fs; specRunsRender(); });
  document.querySelectorAll('[data-rid]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    const ok = await specLoad(SPEC.pick, b.dataset.rid, SPK.who.name);
    const ov = $('specpick');
    if (ok && ov) ov.remove();
    else if (!ok) b.disabled = false;
  });
}
async function specLoad(i, rid, name) {
  const r = await rpc('get_replay', { p_id: +rid }).catch(() => null);
  const rows = r && r.ok ? await r.json() : [];
  const row = rows[0];
  if (!row || !row.replay || !row.replay.p || !row.replay.p.length) return false;
  const sim = specSim(row.replay);
  SPEC.slots[i] = {
    row: { username: row.username || name, score: row.score, mode: row.mode, misses: sim.misses, made: row.created_at },
    sim, stats: specStats(sim), curve: specCurve(sim), scurve: specScoreCurve(sim), peak: 0, ci: i,
    look: specLook(row.replay), rp: row.replay
  };
  // two keys landing a few milliseconds apart make the rate briefly enormous, and
  // scaling the graph to that one spike flattens the whole run. the axis goes to what
  // they actually sustained, and the rare spike is simply drawn at the ceiling
  const sorted = SPEC.slots[i].curve.slice().sort((a, b) => a - b);
  SPEC.slots[i].peak = Math.max(4, Math.ceil(sorted[Math.floor(sorted.length * 0.97)] || 0));
  SPEC.t = 0; SPEC.playing = false;
  specRender(); specTools(); specPlayBtn();
  return true;
}
// put the counterfactual on the board beside the real one and watch it play
function specWatchWhat(k, ci) {
  const pn = SPEC.charts[k], src = specFilled().filter(x => x.ci === ci)[0];
  if (!pn || !src || !specAnyWhat(pn.opts)) return;
  let i = specNextFree();
  if (i < 0) {
    // nothing free: the chart panel steps aside, since its own button sent us here
    SPEC.charts.splice(k, 1);
    i = specNextFree();
    if (i < 0) return;
  }
  const rp = specWhatRp(src, pn.opts);
  const sim = specSim(rp);
  const nm = SPEC_WOPT.filter(w => pn.opts[w.k]).map(w => w.label).join(', ');
  SPEC.slots[i] = {
    row: { username: src.row.username || '?', score: sim.score, mode: src.row.mode,
      misses: sim.misses, made: null },
    fake: true,
    sim, stats: specStats(sim), curve: specCurve(sim), scurve: specScoreCurve(sim), peak: 0, ci: i,
    look: src.look, rp, what: nm, pred: sim.pc || 0
  };
  const sorted = SPEC.slots[i].curve.slice().sort((a, b) => a - b);
  SPEC.slots[i].peak = Math.max(4, Math.ceil(sorted[Math.floor(sorted.length * 0.97)] || 0));
  SPEC.t = 0; SPEC.playing = false;
  specRender(); specTools(); specPlayBtn();
}
// a traced run exists only in this tab, so analyse takes the recording itself
function specLoadLocal(i, rp, name, score) {
  const sim = specSim(rp);
  SPEC.slots[i] = {
    row: { username: name, score: score, mode: rp.d, misses: sim.misses, made: null },
    sim, stats: specStats(sim), curve: specCurve(sim), scurve: specScoreCurve(sim), peak: 0, ci: i,
    look: specLook(rp), rp: rp
  };
  const sorted = SPEC.slots[i].curve.slice().sort((a, b) => a - b);
  SPEC.slots[i].peak = Math.max(4, Math.ceil(sorted[Math.floor(sorted.length * 0.97)] || 0));
  SPEC.t = 0; SPEC.playing = false;
  specRender(); specTools(); specPlayBtn();
  return true;
}
// yours beside theirs, in that order, straight off the trace result screen
async function specOpenPair(rid, rp, name, score) {
  if (!specDesktop()) return;
  if (!SPEC.on) spectateScreen();
  SPEC.slots = [null, null, null, null]; SPEC.charts = [];
  specLoadLocal(0, rp, name, score);
  await specLoad(1, rid, '');
}
// the way in from anywhere else: a replay strip, your own history, a leaderboard mark
function specOpen(rid, slot) {
  if (!specDesktop()) return;
  if (!SPEC.on) spectateScreen();
  let i = slot === undefined ? specNextFree() : slot;
  // nothing free because the last visit filled it: the oldest run steps aside rather
  // than the button doing nothing
  if (i < 0) { const f = specFilled(); i = f.length ? f[f.length - 1].ci : 0; }
  if (i >= 0) specLoad(i, rid, '');
}
// every run of yours that was recorded, newest first, with the number that pulls it
// up in the analyser. a duel round shows as one number with a player index after it
// the counts, for whoever the database says may see them. anybody else gets nothing
// back and no box, which is why there is no check for who you are here
async function loadStats() {
  const box = $('statbox');
  if (!box || !me) return;
  const r = await rpc('stats_recent', { p_days: 14 }).catch(() => null);
  const rows = r && r.ok ? await r.json() : [];
  if (!$('statbox') || !rows.length) return;
  // one row per day, the events as columns, because the question is always about a day
  const days = [], by = {};
  rows.forEach(x => {
    if (!by[x.day]) { by[x.day] = {}; days.push(x.day); }
    by[x.day][x.k] = +x.n;
  });
  const keys = [];
  rows.forEach(x => { if (keys.indexOf(x.k) < 0) keys.push(x.k); });
  keys.sort();
  box.innerHTML = '<div class="friends wide"><h4>COUNTS \u00b7 LAST 14 DAYS</h4>' +
    '<div class="statwrap"><table class="stat"><tr><th>day</th>' +
    keys.map(k => '<th>' + esc(k) + '</th>').join('') + '</tr>' +
    days.map(d => '<tr><td>' + esc(String(d).slice(5)) + '</td>' +
      keys.map(k => '<td>' + (by[d][k] === undefined ? '\u2013' : by[d][k]) + '</td>').join('') +
      '</tr>').join('') + '</table></div>' +
    '<div class="empty">opened the site, started a run, finished one. nothing per person</div></div>';
}
async function loadMyGames() {
  const box = $('mygames');
  if (!box || !me) return;
  const r = await rpc('player_runs', { p_id: me.id }).catch(() => null);
  const rows = r && r.ok ? await r.json() : [];
  if (!$('mygames')) return;
  if (!rows.length) {
    box.innerHTML = '<h4>YOUR GAMES</h4><div class="empty">no recorded runs yet</div>';
    return;
  }
  rows.sort((a, b) => Date.parse(b.made) - Date.parse(a.made));
  const wide = specDesktop();
  box.innerHTML = '<h4>YOUR GAMES</h4>' +
    '<div class="empty">the number is what you type into Analyse to pull a game up</div>' +
    '<div class="mgl">' + rows.slice(0, 20).map(x =>
      '<div class="mg"><tt>' + esc(x.gid || ('#' + x.id)) + '</tt>' +
      '<b>' + x.score + '</b><span>' + x.mode + 's</span>' +
      '<i>' + (x.misses | 0) + ' missed</i>' +
      '<u>' + fmtJoined(x.made) + '</u>' +
      '<button class="small" data-mga="' + x.id + '" title="watch it back">\ud83d\udcfa</button>' +
      (wide ? '<button class="small mgan" data-mgx="' + x.id + '" title="open in Analyse">\ud83d\udcca</button>' : '') +
      '</div>').join('') + '</div>';
  box.querySelectorAll('[data-mga]').forEach(b =>
    b.onclick = () => watchReplay(b.dataset.mga, () => settingsScreen()));
  box.querySelectorAll('[data-mgx]').forEach(b =>
    b.onclick = () => specOpen(b.dataset.mgx));
}
function spectateScreen() {
  // the button is not offered on a narrow screen, but a resize could still land here
  if (!specDesktop()) return;
  bump('analyse');
  MP.leave(); running = false; REPLAY = false;
  musicStop(0.4);
  // the clock only goes back to the start when there is nothing loaded to come back to
  SPEC.on = true; SPEC.playing = false; SPEC.last = 0; SPEC.rate = 1;
  if (!specCount()) SPEC.t = 0;
  // its own layer on the body rather than a panel inside the game's 900px column:
  // two boards, their meters and their strips want the whole window
  const old = $('specfull'); if (old) old.remove();
  const box = document.createElement('div');
  box.id = 'specfull';
  box.innerHTML = '<div id="spectop"><h2>\uD83D\uDCCA ANALYSE</h2><div id="spectools"></div>' +
    '<button class="schip sclear" id="specclr">\u21BA clear all</button>' +
    '<button class="schip sclose" id="bk"><kbd>Esc</kbd> close</button></div>' +
    '<div id="specslots" class="n1"></div>' +

    '<div id="spectrans">' +
    '<button id="specplay" class="sgo">\u25b6</button>' +
    '<div class="srates">' + [0.25, 0.5, 1, 2].map(r =>
      '<button class="srate' + (r === SPEC.rate ? ' on' : '') + '" data-r="' + r + '">' + r + '\u00d7</button>').join('') + '</div>' +
    '<input type="range" id="specscrub" min="0" max="1000" value="0" step="10">' +
    '<span id="specclk">0.00s</span>' +
    '<span class="shint"><kbd>Space</kbd> play \u00b7 <kbd>\u2190</kbd><kbd>\u2192</kbd> 250ms \u00b7' +
    ' <kbd>,</kbd><kbd>.</kbd> key by key</span>' +
    '</div>';
  document.body.appendChild(box);
  $('bk').onclick = () => { specStop(); home(); };
  $('specplay').onclick = () => {
    if (!SPEC.slots[0]) return specPick(0);
    if (SPEC.t >= specEnd()) SPEC.t = 0;
    SPEC.playing = !SPEC.playing; specPlayBtn();
  };
  document.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
    SPEC.rate = +b.dataset.r;
    document.querySelectorAll('[data-r]').forEach(x => x.classList.toggle('on', x === b));
  });
  const sc = $('specscrub');
  sc.oninput = () => { SPEC.t = +sc.value; SPEC.playing = false; specPlayBtn(); specFrame(); };
  const clr = $('specclr');
  if (clr) clr.onclick = () => specClear();
  specTools(); specRender(); specPlayBtn();
  addEventListener('resize', specResize);
  cancelAnimationFrame(SPEC.raf);
  SPEC.raf = requestAnimationFrame(specLoop);
}
// the clock behind every slot: one timer, so four runs stay in step however long they are
function specLoop(now) {
  if (!SPEC.on) return;
  if (SPEC.playing) {
    const dt = SPEC.last ? Math.min(250, now - SPEC.last) : 0;
    SPEC.t += dt * SPEC.rate;
    const end = specEnd();
    if (SPEC.t >= end) { SPEC.t = end; SPEC.playing = false; specPlayBtn(); }
    specFrame();
  }
  SPEC.last = now;
  SPEC.raf = requestAnimationFrame(specLoop);
}
// 250ms is coarser than the thing being studied. this lands exactly on the next key
// anybody pressed, which is how you watch one mistake happen
function specStep(dir) {
  const ts = [];
  specFilled().forEach(sl => sl.sim.ev.forEach(e => ts.push(e.t)));
  if (!ts.length) return;
  ts.sort((a, b) => a - b);
  const now = SPEC.t;
  let to = null;
  if (dir > 0) { for (let i = 0; i < ts.length; i++) if (ts[i] > now + 1) { to = ts[i]; break; } }
  else { for (let i = ts.length - 1; i >= 0; i--) if (ts[i] < now - 1) { to = ts[i]; break; } }
  if (to === null) return;
  SPEC.t = Math.max(0, Math.min(specEnd(), to));
  SPEC.playing = false; specPlayBtn(); specFrame();
}
function specResize() {
  SPEC.slots.forEach(s => { if (s && s.cv) specSize(s); });
  SPEC.charts.forEach(pn => specSizeChart(pn));
  specFrame();
}
// closing analyse is not the same as finishing with it: the runs you loaded and the
// charts you set up stay, so coming back puts you where you were
function specStop() {
  SPEC.on = false; SPEC.playing = false;
  cancelAnimationFrame(SPEC.raf); SPEC.raf = 0;
  removeEventListener('resize', specResize);
  // the elements are about to be removed, so the handles to them have to go with them
  SPEC.slots.forEach(sl => { if (sl) { sl.cv = sl.ctx = sl.sv = sl.sctx = sl.gv = sl.gctx = sl.fire = sl.kpsn = sl.live = sl.pbad = null; } });
  SPEC.charts.forEach(pn => { pn.cv = null; pn.ctx = null; pn.hx = -1; });
  const box = $('specfull'); if (box) box.remove();
}
// and the way to actually finish with it
function specClear() {
  SPEC.slots = [null, null, null, null]; SPEC.charts = [];
  SPEC.t = 0; SPEC.playing = false;
  specRender(); specTools(); specPlayBtn();
}

/* ---------- trace: run the same seed somebody else ran, with their pace beside you ---------- */
// the ghost does not go on the board. three lanes with two sets of highlights is a
// worse game, not a harder one, so their run shows up as a score and a gap above the
// field, where the duel bar already lives and your eyes already go between tiles
const TRACE = { on: false, sim: null, who: '', mode: 20, their: 0, raf: 0, prev: 0, rid: 0, sq: 0, last: -1, mine: null };

function traceScreen(msgTxt) {
  if (!specDesktop()) return home();
  bump('trace');
  TRACE.on = false;
  show('<h2>👣 Trace a run</h2>' +
    '<p>Pick a run and you play the <b>same tiles</b> they did, same seed, same clock.' +
    ' Their score climbs beside yours while you go.</p>' +
    '<p class="trnote">A trace does not go on the leaderboard, because you already know' +
    ' the seed. When it ends you can analyse the two runs side by side.</p>' +
    (msgTxt ? '<p class="warn">' + esc(msgTxt) + '</p>' : '') +
    '<div class="trsearch"><input id="trq" placeholder="a name, or a game number like 773" autocomplete="off" spellcheck="false"></div>' +
    '<div id="trres"><div class="empty">loading the board…</div></div>' +
    '<div class="row"><button class="small" id="bk">← back</button></div>', true);
  $('bk').onclick = () => home();
  const q = $('trq');
  q.oninput = () => { clearTimeout(TRACE.sq); TRACE.sq = setTimeout(traceSearch, 140); };
  q.focus();
  traceBoard();
}

// the board is the obvious place to pick from, so it is what the picker opens on
async function traceBoard() {
  const r = await rpc('board_top_tv', { p_mode: DURATION, p_since: null }).catch(() => null);
  const rows = r && r.ok ? await r.json() : [];
  const box = $('trres'); if (!box || $('trq').value.trim()) return;
  // the board lists a player once per run, so the same name can hold several of the
  // top ten. one row per person keeps the picker a list of opponents, not of runs
  const seen = {}, live = [];
  rows.forEach(x => {
    if (!x.rep || !x.rid || seen[x.uid] || live.length >= 10) return;
    seen[x.uid] = 1;
    live.push({ id: x.rid, username: x.username, score: x.best, mode: DURATION, rank: live.length + 1 });
  });
  box.innerHTML = '<div class="trhd">TOP ' + DURATION + 's · runs you can trace</div>' +
    (live.length ? traceRowsHTML(live) : '<div class="empty">no recorded runs on this board yet</div>');
  traceBind();
}

function traceRowsHTML(rows) {
  return rows.map(x => '<div class="trrow">' +
    (x.rank ? '<span class="trk">' + x.rank + '</span>' : '') +
    '<b>' + esc(x.username || '?') + '</b>' +
    '<span class="trsc">' + x.score + ' tiles</span>' +
    '<span class="trmo">' + x.mode + 's</span>' +
    (x.gid ? '<tt>' + esc(x.gid) + '</tt>' : '') +
    '<button class="small go" data-tr="' + x.id + '" data-who="' + esc(x.username || '?') + '">race it</button>' +
    '</div>').join('');
}

function traceBind() {
  document.querySelectorAll('[data-tr]').forEach(b => {
    b.onclick = () => traceStart(+b.dataset.tr, b.dataset.who);
  });
  document.querySelectorAll('[data-trp]').forEach(b => {
    b.onclick = () => traceRuns(b.dataset.trp, b.dataset.who);
  });
}

async function traceSearch() {
  const box = $('trres'), v = $('trq').value.trim();
  if (!box) return;
  if (!v) return traceBoard();
  const idq = v.match(/^#?\s*(\d+)\s*(?:\(\s*(\d+)\s*\))?$/);
  if (idq) {
    const r = await rpc('game_runs', { p_id: +idq[1] }).catch(() => null);
    let rows = r && r.ok ? await r.json() : [];
    if (idq[2]) rows = rows.filter(x => x.idx === +idq[2]);
    box.innerHTML = '<div class="trhd">GAME #' + esc(idq[1]) + '</div>' +
      (rows.length ? traceRowsHTML(rows) : '<div class="empty">no game numbered #' + esc(idq[1]) + '</div>');
    return traceBind();
  }
  const r = await rpc('search_all', { q: v }).catch(() => null);
  const people = r && r.ok ? await r.json() : [];
  box.innerHTML = people.length
    ? '<div class="trhd">PLAYERS</div>' + people.map(p => '<div class="trrow">' +
        '<b>' + esc(p.username) + '</b>' +
        '<button class="small" data-trp="' + p.id + '" data-who="' + esc(p.username) + '">their runs</button></div>').join('')
    : '<div class="empty">nobody called "' + esc(v) + '"</div>';
  traceBind();
}

async function traceRuns(pid, who) {
  const box = $('trres'); if (!box) return;
  box.innerHTML = '<div class="empty">loading ' + esc(who) + '…</div>';
  const r = await rpc('player_runs', { p_id: pid }).catch(() => null);
  const rows = r && r.ok ? await r.json() : [];
  box.innerHTML = '<div class="trhd">' + esc(who).toUpperCase() + '</div>' +
    (rows.length
      ? traceRowsHTML(rows.map(x => ({ id: x.id, username: who, score: x.score, mode: x.mode, gid: x.gid })))
      : '<div class="empty">no recorded runs yet</div>') +
    '<div class="row"><button class="small" id="trb2">← search again</button></div>';
  traceBind();
  const b2 = $('trb2'); if (b2) b2.onclick = () => { $('trq').value = ''; traceBoard(); };
}

async function traceStart(rid, who) {
  const r = await rpc('get_replay', { p_id: +rid }).catch(() => null);
  const rows = r && r.ok ? await r.json() : [];
  const row = rows[0];
  if (!row || !row.replay || !row.replay.p || !row.replay.p.length) {
    return traceScreen('That run has no recording, so there is nothing to race.');
  }
  const rp = row.replay;
  TRACE.on = true; TRACE.sim = specSim(rp); TRACE.who = row.username || who || '?';
  TRACE.mode = rp.d || 20; TRACE.their = row.score; TRACE.rid = +rid; TRACE.last = -1;
  TRACE.prev = DURATION; setMode(TRACE.mode);
  timeLeft = TRACE.mode;
  const b = $('mpbar'); b.style.display = 'block'; b.className = 'tr';
  traceBar(0, 0);
  startRun({ seed: rp.s, onEnd: traceEnd });
  cancelAnimationFrame(TRACE.raf);
  TRACE.raf = requestAnimationFrame(traceTick);
}

// their clock starts on their first key and yours on yours, so the two runs are lined
// up at the only moment that is the same for both: the first tile
function traceTick() {
  if (!TRACE.on) return;
  if (running) {
    // until your first key nothing has started, so they sit on nothing too: their
    // first tile should not already be on the board while you are still deciding
    const st = recT0 ? specAt(TRACE.sim, Math.min(performance.now() - recT0, TRACE.sim.ms)) : { s: 0 };
    traceBar(st.s, score);
    TRACE.raf = requestAnimationFrame(traceTick);
    return;
  }
  TRACE.raf = requestAnimationFrame(traceTick);
}

function traceBar(theirs, mine) {
  const b = $('mpbar'); if (!b) return;
  const gap = mine - theirs;
  const top = Math.max(1, TRACE.their, theirs, mine);
  b.innerHTML = '<span class="trwho">' + esc(TRACE.who) + ' <b>' + theirs + '</b></span>' +
    '<span class="trrail"><i class="them" style="width:' + (theirs / top * 100).toFixed(1) + '%"></i>' +
    '<i class="you" style="width:' + (mine / top * 100).toFixed(1) + '%"></i></span>' +
    '<span class="trme">you <b>' + mine + '</b></span>' +
    '<span class="trgap ' + (gap > 0 ? 'up' : gap < 0 ? 'dn' : '') + '">' +
    (gap > 0 ? '+' + gap : gap < 0 ? String(gap) : 'level') + '</span>';
}

function traceEnd(mine) {
  // grabbed first: this is the only copy of the run you just played, since a trace
  // writes no row
  TRACE.mine = rec && rec.p && rec.p.length ? rec : null;
  TRACE.on = false; cancelAnimationFrame(TRACE.raf); TRACE.raf = 0;
  const b = $('mpbar'); b.style.display = 'none'; b.className = '';
  const theirs = TRACE.their, won = mine > theirs, tie = mine === theirs;
  const who = TRACE.who, rid = TRACE.rid, mineRp = TRACE.mine;
  show('<h2>' + (won ? '\uD83C\uDFC6 you beat ' + esc(who) : tie ? '\uD83E\uDD1D dead level' : '\uD83D\uDC63 ' + esc(who) + ' holds') + '</h2>' +
    '<div class="trend"><div class="tre' + (won ? ' win' : '') + '"><b>' + mine + '</b><span>you</span></div>' +
    '<div class="trv">vs</div>' +
    '<div class="tre' + (!won && !tie ? ' win' : '') + '"><b>' + theirs + '</b><span>' + esc(who) + '</span></div></div>' +
    '<p>' + (won ? 'Same tiles, same clock, and you got ' + (mine - theirs) + ' more.'
      : tie ? 'Same tiles, same clock, same score.'
      : 'Same tiles, same clock, ' + (theirs - mine) + ' behind.') +
    '<br><span class="trnote">You knew the seed, so this one does not go on the board.</span></p>' +
    '<div class="row">' +
    (specDesktop() && mineRp ? '<button class="primary" id="tran">\uD83D\uDCCA analyse the two runs</button>' : '') +
    '<button class="ghost" id="tragain">\u21BB race it again</button></div>' +
    '<div class="row"><button class="ghost" id="trpick">\uD83D\uDC63 another run</button>' +
    '<button class="ghost" id="trout">\u2190 exit</button></div>', true);
  $('trout').onclick = () => { setMode(TRACE.prev); home(); };
  $('tragain').onclick = () => traceStart(rid, who);
  $('trpick').onclick = () => { setMode(TRACE.prev); traceScreen(); };
  const an = $('tran');
  if (an) an.onclick = () => { setMode(TRACE.prev); specOpenPair(rid, mineRp, (me ? me.username : 'you') + ' (trace)', mine); };
}

function traceStop() {
  TRACE.on = false; cancelAnimationFrame(TRACE.raf); TRACE.raf = 0;
  const b = $('mpbar'); if (b) { b.style.display = 'none'; b.className = ''; }
  if (TRACE.prev) setMode(TRACE.prev);
}

// a hundred rows in a box eight deep: the one that moved has to come to you, lit,
// or the board after a run is the same wall of other people's names it was before
function lightMyRow(box, pb, sc) {
  // every run of yours on the board is a row of yours, and the board carries no run id,
  // so the run just played is the row of yours showing its score. a run that did not
  // make the top 100 has no row at all: light nothing rather than light the wrong one
  const li = [...box.querySelectorAll('li.me')]
    .find(r => +((r.querySelector('b') || {}).textContent) === sc);
  if (!li) return false;
  li.classList.add('fresh'); if (pb) li.classList.add('pb');
  const ol = li.closest('ol.bb');
  if (ol && ol.scrollHeight > ol.clientHeight + 2)
    ol.scrollTop += li.getBoundingClientRect().top - ol.getBoundingClientRect().top
      - (ol.clientHeight - li.offsetHeight) / 2;
  return true;
}
// the full board: top 100 for one mode and one window, with you pinned under it
let bsMode = 0, bsTab = '';
function bbRow(r) {
  const n = r.rnk, cls = (n === 1 ? 'g' : n === 2 ? 's' : n === 3 ? 'b' : '') + (r.mine ? ' me' : '');
  return '<li class="' + cls.trim() + '"' + (r.uid ? ' data-prof="' + r.uid + '"' : '') + '><span class="rk">#' + n + '</span><span class="nm">' +
    esc((r.username || 'anon').slice(0, 18)) + '</span>' +
    (r.rep && r.rid ? '<button class="tv" data-rep="' + r.rid + '" title="watch this run">\ud83d\udcfa</button>' : '') +
    '<b>' + (r.best | 0) + '</b></li>';
}
function boardScreen(mode, tab) {
  bsMode = mode || bsMode || DURATION; bsTab = tab || bsTab || lbTab;
  running = false; $('mpbar').style.display = 'none';
  const modes = [10, 20, 30].map(m => '<button class="ghost fmtbtn' + (bsMode === m ? ' on' : '') + '" data-bm="' + m + '">' + MODE_ICON[m] + ' ' + m + 's</button>').join('');
  const tabs = [['day', 'today'], ['week', 'this week'], ['all', 'all time']].map(t => '<button class="ghost fmtbtn' + (bsTab === t[0] ? ' on' : '') + '" data-bt="' + t[0] + '">' + t[1] + '</button>').join('');
  show('<h1>Leaderboard</h1><p class="tag">top 100 players · your best run in each mode counts</p>' +
    '<div class="row">' + modes + '</div><div class="row">' + tabs + '</div>' +
    '<div id="bigboard"><div class="waiting">loading…</div></div>' +
    '<button class="ghost" id="bk">Back</button>', true);
  $('bk').onclick = home;
  document.querySelectorAll('[data-bm]').forEach(b => b.onclick = () => boardScreen(+b.dataset.bm, bsTab));
  document.querySelectorAll('[data-bt]').forEach(b => b.onclick = () => boardScreen(bsMode, b.dataset.bt));
  const req = ++lbReq, m = bsMode, t = bsTab;
  fetchBoard(m, t).then(rows => {
    if (req !== lbReq) return; const el = $('bigboard'); if (!el) return;
    const top = rows.filter(r => r.rnk <= 100), mine = rows.find(r => r.mine);
    el.innerHTML = (top.length
      ? '<ol class="bb">' + top.map(bbRow).join('') + '</ol>'
      : '<div class="empty">' + NOSCORES(t) + '</div>')
      + (mine && mine.rnk > 100 ? '<div class="lbgap">⋯</div><ol class="bb pinned">' + bbRow(mine) + '</ol>' : '');
  }).catch(() => { const el = $('bigboard'); if (el) el.innerHTML = '<div class="empty">couldn\'t load the board</div>'; });
}
// whatever broke last, carried along with a bug report so it is not guesswork
let lastErr = '';
addEventListener('error', e => { lastErr = (e.message || 'error') + ' @' + String(e.filename || '').split('/').pop() + ':' + (e.lineno || 0); });
addEventListener('unhandledrejection', e => { lastErr = 'promise: ' + ((e.reason && e.reason.message) || e.reason || ''); });
document.addEventListener('click', e => {
  if (!e.target.closest) return;
  // the mark sits inside the row, so it has to be taken first or the profile opens
  const tv = e.target.closest('[data-rep]');
  if (tv) {
    e.stopPropagation();
    const from = $('bigboard') ? () => boardScreen(bsMode, bsTab) : home;
    return watchReplay(tv.dataset.rep, from);
  }
  const who = e.target.closest('[data-prof]');
  // a guest tapping a name gets told why nothing opens, rather than nothing
  if (who && who.dataset.prof && guest) return wantAccount('Player profiles come with an account.');
  if (who && who.dataset.prof && me) {
    const from = $('bigboard') ? () => boardScreen(bsMode, bsTab) : $('fr') && !$('lb') ? friendsScreen : home;
    return openProfile(who.dataset.prof, who.dataset.pn || (who.querySelector('.nm') || {}).textContent || '', from);
  }
  if (e.target.closest('#lbopen')) return boardScreen(lbMode, lbTab);
  const lm = e.target.closest('#lb button[data-lm]');
  if (lm) { lbMode = +lm.dataset.lm; renderLb(); field.focus(); return; }
  const b = e.target.closest('#lb button[data-tab]');
  if (!b) return; lbTab = b.dataset.tab; renderLb(); field.focus();
});

/* ---------- modes ---------- */
const MODES_HTML = '<div id="modelbl">PICK YOUR TIME</div><div id="modes"><button data-d="10"><span>\uD83C\uDFCE\uFE0F</span>10s</button><button data-d="20"><span>\uD83D\uDC07</span>20s</button><button data-d="30"><span>\uD83D\uDC22</span>30s</button></div>';
function setMode(d) {
  DURATION = d; ls.set('codeTilesMode', d); lbMode = d;
  document.querySelectorAll('#modes button').forEach(b => b.classList.toggle('on', +b.dataset.d === d));
  const m = $('mascot'); if (m) { m.textContent = { 10: '\uD83C\uDFCE\uFE0F', 20: '\uD83D\uDC07', 30: '\uD83D\uDC22' }[d]; m.className = 'm' + d; }
  loadBest(); timeLeft = DURATION; hud(); renderLb();
}
function bindModes() {
  document.querySelectorAll('#modes button').forEach(b => b.addEventListener('click', () => { setMode(+b.dataset.d); field.focus(); }));
}
let onHome = false;
function show(html, top) { msg.innerHTML = html; msg.className = top ? 'top' : ''; msg.style.display = 'flex'; onHome = false; escHint(true); }
// the same corner on every screen, and a tap target for phones, which have no Esc key
function escHint(on) {
  let e = $('escq');
  if (!e) {
    e = document.createElement('div'); e.id = 'escq';
    e.innerHTML = '<kbd>Esc</kbd> back';
    e.onclick = () => escBack();
    field.appendChild(e);
  }
  e.style.display = on && !onHome ? 'flex' : 'none';
}
function escBack() {
  if (REPLAY) return rpStop();
  // not mid-round: walking out there leaves the others waiting on a score
  // that never arrives. between rounds and on the result screens it is fine.
  if (MP.phase === 'countdown' || MP.phase === 'playing') return;   // nothing moves, so no sound
  audioOn(); sfxBack();
  if ($('newsov')) return newsClose();
  if ($('specpick')) { $('specpick').remove(); return; }
  if (SPEC.on) { specStop(); return home(); }
  if (TRACE.on) { traceStop(); return traceScreen(); }
  if (TUTOR) return TUT.stop();
  home();
}

/* ---------- friends ---------- */
let friends = [], online = new Set(), reqs = [];
// who is on, not just how many. presence has carried the name all along
let onlineWho = new Map();
// the preview exists so the duel screens can be driven by one person. these three
// stand in for a friends list: they accept instantly and play as bots afterwards.
// the preview is a deploy, not a mode. anything that is not the live host is one, so
// the preview branch and main hold identical code and merge without a conflict.
// ?preview still opens it on the live host for a quick look.
const LIVE_HOST = 'codetiles.vercel.app';
const PREVIEW = location.hostname !== LIVE_HOST || /[?&]preview\b/.test(location.search);
const AI_BADGE = [{ id: 'ai', rar: 'common', label: '\uD83E\uDD16 AI' }];
// every realtime channel is renamed on the preview, so a stand-in player is never
// seen by the live game: not in its online count, not in its lobbies, not in chat
const chan = n => (PREVIEW ? 'pv-' : '') + n;
// a seat at the table without an account. kept in this browser so the same tester
// comes back after a refresh, and never written to the database
function previewMe() {
  let id = ls.get('ctPvId', ''), nm = ls.get('ctPvName', '');
  if (!id) {
    id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : 'pv-' + Math.random().toString(16).slice(2) + Date.now().toString(16);
    nm = 'TESTER' + (100 + Math.floor(Math.random() * 900));
    ls.set('ctPvId', id); ls.set('ctPvName', nm);
  }
  return { id: id, username: nm };
}
// playing without an account. ?preview&guest forces it even when signed in,
// so the guest's view can be looked at without signing out
let guest = false;
const GUESTDEMO = PREVIEW && /[?&]guest\b/.test(location.search);
const DEMO_FRIENDS = [{ id: 'demo-ava', username: 'AVA', act: 'yes' },
  { id: 'demo-rook', username: 'ROOK', act: 'no' }, { id: 'demo-pixel', username: 'PIXEL', act: 'wait' }];
const DEMO_BADGE = [{ id: 'demo', rar: 'common', label: 'stand-in \uD83E\uDD16' }];
function seedDemoFriends() {
  if (!PREVIEW) return;
  friends = DEMO_FRIENDS.slice();
  DEMO_FRIENDS.forEach(f => online.add(f.id));
}
const rpc = (fn, body) => fetch(SUPABASE.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: jhead(), body: JSON.stringify(body || {}) });
// one counter per day per event, and nothing else: no id, no session, no order of
// events, so it answers how many without saying anything about anyone. it never waits
// and never throws, because a count is not worth a stutter in a game about timing
function bump(k) {
  try {
    fetch(SUPABASE.url + '/rest/v1/rpc/bump', { method: 'POST', headers: jhead(),
      body: JSON.stringify({ p_k: k }), keepalive: true }).catch(() => {});
  } catch (e) {}
}
async function loadFriends() {
  if (!me) return [];
  try {
    const r = await fetch(SUPABASE.url + '/rest/v1/friends?select=friend_id&user_id=eq.' + me.id, { headers: headers() });
    const rows = await r.json();
    const ids = rows.map(x => x.friend_id);
    if (!ids.length) friends = [];
    else {
      const p = await fetch(SUPABASE.url + '/rest/v1/profiles?select=id,username&id=in.(' + ids.join(',') + ')', { headers: headers() });
      friends = await p.json();
    }
  } catch (e) { friends = []; }
  try { const q = await rpc('my_requests'); reqs = q.ok ? await q.json() : []; } catch (e) { reqs = []; }
  // stand-ins are for the bot practice screen only: the preview's friends list is the real one
  return friends;
}
async function sendRequest(name) {
  const r = await rpc('send_friend_request', { target: name });
  if (!r.ok) throw new Error('Could not send that');
  const out = (await r.json() + '').replace(/"/g, '');
  if (out === 'nouser') throw new Error('No player called ' + name);
  if (out === 'self') throw new Error('That is you.');
  if (out === 'already') throw new Error('Already friends.');
  return out;
}
async function acceptRequest(id) { await rpc('accept_friend_request', { req_from: id }); }
// what you can do about this person, from their own profile
function friendBtn(id, who) {
  if (!me || id === me.id) return '';
  if (friends.some(f => f.id === id)) return '<div class="pfr"><span class="ok">\u2713 friends</span></div>';
  if (reqs.some(r => r.direction === 'in' && r.other_id === id)) {
    return '<div class="pfr"><button class="primary" id="pfacc">Accept friend request</button></div>';
  }
  if (reqs.some(r => r.direction === 'out' && r.other_id === id)) {
    return '<div class="pfr"><span class="waiting">request sent \u2014 waiting for them</span></div>';
  }
  return '<div class="pfr"><button class="primary" id="pfadd">+ Add friend</button></div>';
}
// the thing you most want to do on someone else's profile is play them. a created
// lobby is a 1v1 already, so this is: open one, and ping them into it
function duelBtn(id) {
  if (!me || guest || id === me.id) return '';
  return '<div class="pfr">' + (online.has(id)
    ? '<button class="primary" id="pduel">\ud83e\udd4a Invite to a 1v1</button>'
    : '<button class="ghost" id="pduel" disabled>\ud83e\udd4a Invite to a 1v1</button>' +
      '<span style="color:var(--dim);font-size:11px">not online right now</span>') + '</div>';
}
function bindFriendBtn(id, who) {
  const add = $('pfadd');
  if (add) add.onclick = async () => {
    add.disabled = true; add.textContent = 'sending\u2026';
    try {
      await sendRequest(who);
      pingUser(id, 'friendreq');
      await loadFriends();
      const box = add.parentNode;
      if (box) box.innerHTML = '<span class="waiting">request sent \u2014 waiting for them</span>';
    } catch (e) {
      add.disabled = false; add.textContent = '+ Add friend';
      const box = add.parentNode;
      if (box) box.insertAdjacentHTML('beforeend', '<span class="err">' + esc(e && e.message ? e.message : 'could not send that') + '</span>');
    }
  };
  const acc = $('pfacc');
  if (acc) acc.onclick = async () => {
    acc.disabled = true; acc.textContent = 'accepting\u2026';
    await acceptRequest(id);
    pingUser(id, 'friendok');
    await loadFriends();
    const box = acc.parentNode;
    if (box) box.innerHTML = '<span class="ok">\u2713 friends</span>';
  };
}
async function declineRequest(id, dir) {
  const q = dir === 'in' ? 'from_id=eq.' + id + '&to_id=eq.' + me.id : 'from_id=eq.' + me.id + '&to_id=eq.' + id;
  await fetch(SUPABASE.url + '/rest/v1/friend_requests?' + q, { method: 'DELETE', headers: headers() });
}
async function removeFriend(id) { await rpc('remove_friend', { other: id }); }
// banners for the people asking to be friends. keyed on the set of ids, so the
// re-render this triggers cannot loop: the second pass finds the key unchanged.
let fcards = { skins: {}, banners: {} }, fcardKey = '', foes = [], foesAt = 0, fsugT = 0;
// people you have played against, for the suggestion list. refreshed at most once a
// minute: it only changes when a match ends, and every friends render would ask.
async function loadFoes(inLobby) {
  if (!me || Date.now() - foesAt < 60000) return;
  foesAt = Date.now();
  try {
    const r = await rpc('recent_foes', {});
    const rows = r.ok ? await r.json() : [];
    const before = foes.map(f => f.uid).join(',');
    foes = rows;
    if (rows.map(f => f.uid).join(',') !== before && $('fr')) refreshFriends(inLobby);
  } catch (e) {}
}
async function loadFriendCards(inLobby) {
  loadFoes(inLobby);
  const ids = [...new Set(reqs.filter(r => r.direction === 'in').map(r => r.other_id))];
  if (!ids.length) { fcardKey = ''; return; }
  const key = ids.slice().sort().join(',');
  if (fcardKey === key) return;
  fcardKey = key;
  try {
    const [stats, profs] = await Promise.all([
      fetchStats(ids),
      fetch(SUPABASE.url + '/rest/v1/profiles?select=id,shown,banner,world&id=in.(' + ids.join(',') + ')', { headers: headers() }).then(r => r.ok ? r.json() : [])
    ]);
    const shownBy = {}, wearing = {}, worldBy = {};
    profs.forEach(x => { shownBy[x.id] = x.shown; wearing[x.id] = x.banner || 'none'; worldBy[x.id] = x.world; });
    ids.forEach(id => {
      fcards.banners[id] = visibleBadges(earnedBanners(stats[id], false), shownBy[id], worldBy[id]);
      fcards.skins[id] = pickSkin(stats[id], wearing[id], worldBy[id]);
    });
    if ($('fr')) refreshFriends(inLobby);
  } catch (e) { fcardKey = ''; }
}
function FRIENDS_HTML(inLobby) {
  const incoming = reqs.filter(r => r.direction === 'in'), outgoing = reqs.filter(r => r.direction === 'out');
  // the request shows who is asking, banner and badges and all: the same box they
  // would sit behind in a lobby, so you can see who you are agreeing to play
  const reqHtml = incoming.length ? '<div class="reqs">' + incoming.map(r =>
    '<div class="freq">' +
    (inLobby ? '' : '<div class="pname" data-prof="' + r.other_id + '" data-pn="' + esc(r.username) + '">') +
    playerCardHTML(r.username, fcards.skins[r.other_id], fcards.banners[r.other_id], false, null) +
    (inLobby ? '' : '</div>') +
    '<div class="freqbtns"><button class="small acc" data-acc="' + r.other_id + '">accept</button>' +
    '<button class="small" data-dec="' + r.other_id + '">decline</button></div></div>').join('') + '</div>' : '';
  const list = friends.length ? friends.map(f => {
    const on = online.has(f.id);
    return '<div class="f"><div class="dot' + (on ? ' on' : '') + '"></div>' +
      (inLobby ? '<div class="n">' + esc(f.username) + '</div>'
        : '<div class="n pname" data-prof="' + f.id + '" data-pn="' + esc(f.username) + '">' + esc(f.username) + '</div>') +
      '<div class="bns"></div>' +
      (inLobby && on ? '<button class="small" data-inv="' + f.id + '">invite</button>' : '') +
      '<button class="small" data-unfriend="' + f.id + '" title="remove">\u00d7</button></div>';
  }).join('') : '<div class="empty">no friends yet \u2014 send someone a request</div>';
  // somebody you have already played is a better suggestion than any list we could invent
  const known = new Set([...friends.map(f => f.id), ...reqs.map(r => r.other_id), (me || {}).id]);
  const sugg = foes.filter(f => !known.has(f.uid)).slice(0, 5);
  const suggHtml = (sugg.length && !inLobby) ? '<div class="sugg"><h4>RECENTLY PLAYED</h4>' + sugg.map(f =>
    '<div class="f"><div class="n pname" data-prof="' + f.uid + '" data-pn="' + esc(f.username) + '">' + esc(f.username) + '</div>' +
    '<span class="cnt">' + f.matches + '</span>' +
    '<button class="small" data-fadd="' + esc(f.username) + '">add</button></div>').join('') + '</div>' : '';
  const nOn = friends.filter(f => online.has(f.id)).length;
  // the lobby only has room for the short version: it is there so you can invite
  // someone mid-setup, not so you can administer your friends list
  if (inLobby) {
    const pend = outgoing.length ? '<div class="empty">pending: ' + outgoing.map(r => esc(r.username)).join(', ') + '</div>' : '';
    return '<div class="friends" id="fr"><h4>FRIENDS <span style="color:var(--dim);font-weight:500">' +
      (incoming.length ? '<b style="color:var(--gold)">' + incoming.length + ' request' + (incoming.length > 1 ? 's' : '') + '</b> \u00b7 ' : '') +
      nOn + ' online</span></h4>' + reqHtml + list + pend +
      '<div class="addrow"><input id="fadd" maxlength="16" placeholder="REQUEST BY USERNAME" class="uc"><button class="small" id="fgo">send</button></div><div id="ferr"></div></div>';
  }
  // on the screen itself, adding someone is the whole point, so it gets the top and
  // the loudest box on the page. the lists underneath are what you read afterwards
  const addBox = '<div class="addbox"><h3>ADD A FRIEND</h3>' +
    '<div class="addrow"><input id="fadd" maxlength="16" placeholder="SEARCH A USERNAME" class="uc" autocomplete="off" spellcheck="false">' +
    '<button id="fgo">SEND</button></div><div class="fsug" id="fsug"></div><div id="ferr"></div></div>';
  // the ones you sent sit beside the ones you were sent, never in the same pile:
  // these are waiting on you, those are waiting on them
  const sentHtml = outgoing.length ? outgoing.map(r =>
    '<div class="f sent"><div class="n pname" data-prof="' + r.other_id + '" data-pn="' + esc(r.username) + '">' + esc(r.username) + '</div>' +
    '<button class="small x" data-cancel="' + r.other_id + '" title="cancel request">\u00d7</button></div>').join('')
    : '<div class="empty">none waiting</div>';
  const cols = '<div class="reqcols"><div class="rcol"><h4>REQUESTS' +
    (incoming.length ? '<b class="cnt">' + incoming.length + '</b>' : '') + '</h4>' +
    (incoming.length ? reqHtml : '<div class="empty">nobody has asked yet</div>') + '</div>' +
    '<div class="rcol"><h4>SENT</h4>' + sentHtml + '</div></div>';
  return '<div class="friends wide" id="fr">' + addBox + cols +
    '<h4 class="fh">YOUR FRIENDS <span style="color:var(--dim);font-weight:500">' + nOn + ' online</span></h4>' +
    list + suggHtml + '</div>';
}
function bindFriends(inLobby) {
  loadFriendCards(inLobby);
  const go = $('fgo'), inp = $('fadd');
  if (go) go.onclick = async () => {
    const n = (inp.value || '').trim().toUpperCase(); if (!n) return;
    go.disabled = true;
    try {
      const out = await sendRequest(n);
      inp.value = '';
      const sg = $('fsug'); if (sg) sg.innerHTML = '';
      if (out === 'sent') { const t = await findId(n); if (t) pingUser(t, 'friendreq'); }
      await loadFriends(); refreshFriends(inLobby);
      const er = $('ferr'); if (er) er.innerHTML = '<span class="ok">' + (out === 'friends' ? 'you are now friends' : 'request sent') + '</span>';
    } catch (e) { const er = $('ferr'); if (er) er.innerHTML = '<span class="err">' + esc(e.message) + '</span>'; go.disabled = false; }
  };
  if (inp) {
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
    const sg = $('fsug');
    // typing a username exactly right is a lot to ask of someone who heard it once,
    // so the box looks people up as you go and you pick the one you meant
    if (sg) inp.addEventListener('input', () => {
      const q = (inp.value || '').trim().toUpperCase();
      clearTimeout(fsugT);
      if (q.length < 2) { sg.innerHTML = ''; return; }
      fsugT = setTimeout(async () => {
        let rows = [];
        try { const r = await rpc('search_players', { q }); rows = r.ok ? await r.json() : []; } catch (e) {}
        if ((inp.value || '').trim().toUpperCase() !== q || !sg.isConnected) return;
        const had = new Set([...friends.map(f => f.id), ...reqs.map(r => r.other_id)]);
        sg.innerHTML = rows.length ? rows.map(x =>
          '<button class="fsg" data-pick="' + esc(x.username) + '">' + esc(x.username) +
          (had.has(x.id) ? '<span>already added</span>' : '') + '</button>').join('')
          : '<div class="empty">no player by that name</div>';
        sg.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { inp.value = b.dataset.pick; sg.innerHTML = ''; go.click(); });
      }, 220);
    });
  }
  document.querySelectorAll('[data-acc]').forEach(b => b.onclick = async () => { b.disabled = true; await acceptRequest(b.dataset.acc); pingUser(b.dataset.acc, 'friendok'); await loadFriends(); refreshFriends(inLobby); });
  document.querySelectorAll('[data-dec]').forEach(b => b.onclick = async () => { b.disabled = true; await declineRequest(b.dataset.dec, 'in'); await loadFriends(); refreshFriends(inLobby); });
  document.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => { b.disabled = true; await declineRequest(b.dataset.cancel, 'out'); await loadFriends(); refreshFriends(inLobby); });
  document.querySelectorAll('[data-unfriend]').forEach(b => b.onclick = async () => { await removeFriend(b.dataset.unfriend); await loadFriends(); refreshFriends(inLobby); });
  document.querySelectorAll('[data-inv]').forEach(b => b.onclick = () => { MP.invite(b.dataset.inv); b.textContent = 'sent'; b.disabled = true; });
  document.querySelectorAll('[data-fadd]').forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = 'sent';
    try { const out = await sendRequest(b.dataset.fadd); if (out === 'sent') { const t = await findId(b.dataset.fadd); if (t) pingUser(t, 'friendreq'); } } catch (e) {}
    await loadFriends(); refreshFriends(inLobby);
  });
}
function refreshFriends(inLobby) {
  const el = $('fr'); if (!el) return;
  el.outerHTML = FRIENDS_HTML(inLobby); bindFriends(inLobby);
}

// a count tells you the room is not empty; a list tells you who to play. from here a
// name goes straight to their profile, where adding and challenging already live
function onlineScreen() {
  const others = [];
  onlineWho.forEach((nm, id) => { if (!me || id !== me.id) others.push({ id, nm }); });
  others.sort((a, b) => {
    const fa = friends.some(f => f.id === a.id), fb = friends.some(f => f.id === b.id);
    if (fa !== fb) return fa ? -1 : 1;
    return a.nm.localeCompare(b.nm);
  });
  const rows = others.length
    ? '<ul class="onlist">' + others.map(o => {
        const fr = friends.some(f => f.id === o.id);
        return '<li><button class="onname" data-onp="' + o.id + '" data-onn="' + esc(o.nm) + '">' +
          '<i class="ondot"></i><b>' + esc(o.nm) + '</b>' +
          (fr ? '<span class="onfr">friend</span>' : '') + '</button>' +
          (guest ? '' : '<button class="small onduel" data-ond="' + o.id + '" data-onn="' +
            esc(o.nm) + '">\u2694\ufe0f 1v1</button>') + '</li>';
      }).join('') + '</ul>'
    : '<p class="empty">Nobody else is on right now. You are holding the fort.</p>';
  show('<h1 id="onlhead">\ud83d\udfe2 Who is on</h1>' +
    '<p class="tag">' + (others.length ? others.length + ' other player' + (others.length === 1 ? '' : 's') +
      ' here with you. Tap a name for their card, or go straight to a 1v1.'
      : 'Presence updates the moment somebody arrives, so this fills in by itself.') + '</p>' +
    rows +
    (guest ? '<p class="trnote">Make an account to add players and challenge them.</p>' : '') +
    '<div class="row"><button class="small" id="bk">\u2190 back</button></div>', true);
  $('bk').onclick = () => home();
  document.querySelectorAll('[data-onp]').forEach(b => b.onclick = () =>
    openProfile(b.dataset.onp, b.dataset.onn, onlineScreen));
  document.querySelectorAll('[data-ond]').forEach(b => b.onclick = () => {
    const who = b.dataset.onn;
    b.disabled = true; b.textContent = 'inviting\u2026';
    MP.create();
    MP.invite(b.dataset.ond);
    toastMsg('1v1 invite sent to ' + who);
  });
}
/* ---------- another player's card ---------- */
// what one player looks like from the outside: their box as everyone sees it, what
// they have scored, how their duels have gone, and how they have gone against you.
let profBack = null;
function openProfile(id, name, back) {
  profBack = back || profBack || home;
  playerScreen(id, name);
}
const fmtJoined = s => { try { return new Date(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return '—'; } };
async function playerScreen(id, name) {
  show('<h1>' + esc(name || '') + '</h1><div class="waiting">loading…</div>', true);
  const back = profBack || home;
  try {
    const [rows, stats, profs] = await Promise.all([
      rpc('player_profile', { p_id: id }).then(r => r.ok ? r.json() : []),
      fetchStats([id]),
      fetch(SUPABASE.url + '/rest/v1/profiles?select=id,username,shown,banner,world&id=eq.' + id, { headers: headers() }).then(r => r.ok ? r.json() : [])
    ]);
    const p = (rows && rows[0]) || {}, pf = (profs && profs[0]) || {};
    const who = pf.username || name || '';
    const card = playerCardHTML(who, pickSkin(stats[id], pf.banner || 'none', pf.world),
      visibleBadges(earnedBanners(stats[id], false), pf.shown, pf.world), false, null);
    // a rank only means something if they have actually set a score in that mode
    const modes = [10, 20, 30].map(m => {
      const b = p['b' + m];
      return '<div class="pstat"><span class="k">' + MODE_ICON[m] + ' ' + m + 's</span>' +
        '<b>' + (b == null ? '—' : b) + '</b>' +
        '<span class="v">' + (b == null ? 'no runs' : '#' + p['r' + m] + ' of players') + '</span></div>';
    }).join('');
    const mine = id === (me || {}).id;
    const hhPlayed = (p.hh_w | 0) + (p.hh_l | 0);
    const hh = mine ? '' : '<div class="pvp' + (p.hh_l > p.hh_w ? ' up' : p.hh_l < p.hh_w ? ' down' : '') + '">' +
      (hhPlayed
        ? '<span class="k">you vs ' + esc(who) + '</span><b>' + (p.hh_l | 0) + ' – ' + (p.hh_w | 0) + '</b>' +
          '<span class="v">' + hhPlayed + ' 1v1' + (hhPlayed > 1 ? 's' : '') + ' played</span>'
        : '<span class="k">you vs ' + esc(who) + '</span><b>—</b><span class="v">never played</span>') + '</div>';
    show('<h1>' + esc(who) + '</h1>' +
      '<div class="pcard">' + card + '</div>' +
      '<div class="pstats">' + modes + '</div>' +
      '<div class="pstats">' +
        '<div class="pstat"><span class="k">1v1 record</span><b>' + (p.w1 | 0) + ' – ' + (p.l1 | 0) + '</b><span class="v">won – lost</span></div>' +
        '<div class="pstat"><span class="k">2v2</span><b>' + (p.m2 | 0) + '</b><span class="v">matches played</span></div>' +
        '<div class="pstat"><span class="k">runs</span><b>' + (p.games | 0) + '</b><span class="v">logged</span></div>' +
      '</div>' + hh +
      '<p>joined ' + fmtJoined(p.joined) + ' · plays with <b>' + esc(themeName(p.theme)) + '</b> tiles and the <b>' + esc(soundName(p.sound)) + '</b> sound</p>' +
      friendBtn(id, who) + duelBtn(id) +
      '<button class="ghost" id="bk">Back</button>', true);
    bindFriendBtn(id, who);
    const pd = $('pduel');
    if (pd) pd.onclick = () => {
      profBack = null;
      MP.create();          // a new room, 1v1 by default
      MP.invite(id);
      toastMsg('1v1 invite sent to ' + who);
    };
    $('bk').onclick = () => { profBack = null; back(); };
  } catch (e) {
    show('<h1>' + esc(name || '') + '</h1><p>Could not load that profile.</p><button class="ghost" id="bk">Back</button>', true);
    $('bk').onclick = () => { profBack = null; back(); };
  }
}

/* ---------- banners ---------- */
const TIERS = {
  10: [['bronze', 45], ['silver', 55], ['gold', 62], ['insane', 70]],
  20: [['bronze', 90], ['silver', 110], ['gold', 125], ['insane', 142]],
  30: [['bronze', 130], ['silver', 160], ['gold', 185], ['insane', 210]]
};
const MODE_ICON = { 10: '\uD83C\uDFCE\uFE0F', 20: '\uD83D\uDC07', 30: '\uD83D\uDC22' };
const bannerCache = {};
// badges and banners are cached hard, so any save has to drop the caches
function invalidateBanners() {
  for (const k in bannerCache) delete bannerCache[k];
  if (typeof MP !== 'undefined' && MP) MP.bannerKey = '';
}
async function fetchStats(ids) {
  if (!ids.length) return {};
  const key = ids.slice().sort().join(',');
  const c = bannerCache[key];
  if (c && Date.now() - c.t < 20000) return c.v;
  const [r, pr] = await Promise.all([
    rpc('player_banners', { ids }),
    rpc('period_ranks', { ids, p_day: sinceIso('day'), p_week: sinceIso('week') })
  ]);
  const rows = r.ok ? await r.json() : [];
  const by = {};
  rows.forEach(x => {
    const b = (by[x.uid] = by[x.uid] || {});
    if (x.mode) b[x.mode] = x;
    if (x.og) b.og = x.og;
    if (x.duels) b.duels = x.duels;
  });
  (pr.ok ? await pr.json() : []).forEach(x => {
    const b = (by[x.uid] = by[x.uid] || {});
    const m = (b[x.mode] = b[x.mode] || {});
    m.rnk_d = x.rnk_d; m.rnk_w = x.rnk_w;
  });
  bannerCache[key] = { t: Date.now(), v: by };
  return by;
}
// rarity, rarest last — the sort below puts the rarest banner first
const RARITY = ['common', 'uncommon', 'rare', 'epic', 'mythic', 'world', 'og'];
// the score tiers are still guesses pinned to one strong player's results, so a colour
// would be claiming a rarity nobody has earned yet. the tiers still sort the badges and
// still unlock them; they just render plain until there are enough players to calibrate.
// og and the world ranks keep their colour: those are measured against real players.
const RARITY_COLOURS = false;
const rarCls = b => (RARITY_COLOURS || b.rar === 'og' || b.rar === 'world') ? ' r-' + b.rar : '';
const TIER_RARITY = ['common', 'uncommon', 'rare', 'epic'];
const GAMES_TIERS = [[10, 'common'], [100, 'uncommon'], [1000, 'rare']];
const DUEL_TIERS = [[10, 'common'], [50, 'uncommon'], [250, 'rare']];
const WORLD_MIN_PLAYERS = 1;
let myPrevRank = {};
// a live standing, not a trophy: one per mode you place in, best first
function rankBadges(st, isMe) {
  const out = [];
  [10, 20, 30].forEach(m => {
    const s = st[m];
    if (!s) return;
    if (s.rnk && s.rnk <= 100 && s.players >= WORLD_MIN_PLAYERS) {
      const n = s.rnk;
      const band = n === 1 ? 'w1' : n === 2 ? 'w2' : n === 3 ? 'w3' : n <= 10 ? 'w10' : 'w100';
      const text = n === 1 ? '\ud83d\udc51 WORLD #1' : n <= 3 ? 'WORLD #' + n : n <= 10 ? 'TOP 10' : 'TOP 100';
      let delta = '';
      if (isMe) {
        const prev = myPrevRank[m] || 0;
        if (prev && prev !== n) delta = n < prev ? ' \u25b2' + (prev - n) : ' \u25bc' + (n - prev);
      }
      out.push({ id: 'w' + m, rar: 'world', per: '', band: band, rnk: n, mode: m, label: text + ' ' + MODE_ICON[m] + delta });
    }
    if (s.rnk_w && s.rnk_w <= 100) out.push({ id: 'k' + m, rar: 'world', per: 'w', band: 'wk', rnk: s.rnk_w, mode: m, label: 'WEEKLY #' + s.rnk_w + ' ' + MODE_ICON[m] });
    if (s.rnk_d && s.rnk_d <= 100) out.push({ id: 'd' + m, rar: 'world', per: 'd', band: 'wd', rnk: s.rnk_d, mode: m, label: 'DAILY #' + s.rnk_d + ' ' + MODE_ICON[m] });
  });
  // lifetime outranks a week, a week outranks a day
  const ord = { '': 0, w: 1, d: 2 };
  return out.sort((a, b) => ord[a.per] - ord[b.per] || a.rnk - b.rnk || a.mode - b.mode);
}
// 'none' hides it; an unset or stale choice falls back to your best placing
function pickWorld(all, choice) {
  const ws = all.filter(b => b.rar === 'world');
  if (choice === 'none') return null;
  return ws.find(w => w.id === choice) || ws[0] || null;
}
const wbHTML = b => '<span class="wb ' + b.band + '"><i class="lv"></i>' + b.label + '</span>';
// the world badge is status, so it sits outside the three-badge cap
function pickable(all) { return all.filter(b => b.rar !== 'world'); }
function visibleBadges(all, shown, worldChoice) {
  const w = pickWorld(all, worldChoice);
  return (w ? [w] : []).concat(pickShown(pickable(all), shown));
}
// every banner a player has actually earned, best tier per mode plus specials
function earnedBanners(st, isMe) {
  if (!st) return [];
  const out = [];
  let games = 0;
  [10, 20, 30].forEach(m => {
    const s = st[m]; if (!s) return;
    games += (s.games | 0);
    const counts = [s.c1, s.c2, s.c3, s.c4];
    for (let i = TIERS[m].length - 1; i >= 0; i--) {
      if (counts[i] > 0) { out.push({ id: 't' + m + i, rar: TIER_RARITY[i], label: s.best + ' ' + MODE_ICON[m] }); break; }
    }
  });
  for (let i = GAMES_TIERS.length - 1; i >= 0; i--) {
    if (games >= GAMES_TIERS[i][0]) { out.push({ id: 'g' + i, rar: GAMES_TIERS[i][1], label: GAMES_TIERS[i][0] + ' games 🎮' }); break; }
  }
  // duels won, derived server-side from the round rows themselves
  for (let i = DUEL_TIERS.length - 1; i >= 0; i--) {
    if ((st.duels | 0) >= DUEL_TIERS[i][0]) { out.push({ id: 'd' + i, rar: DUEL_TIERS[i][1], label: '1v1 winner ' + DUEL_TIERS[i][0] + 'x' }); break; }
  }
  if (st[30] && st[30].clean_best >= 130) out.push({ id: 'flawless', rar: 'common', label: '🧊 Flawless' });
  if (st[20] && st[20].clean_best >= 125) out.push({ id: 'untouch', rar: 'epic', label: '💎 Untouchable' });
  if (st[10] && st[10].best >= 62 && st[20] && st[20].best >= 125 && st[30] && st[30].best >= 185) out.push({ id: 'crown', rar: 'epic', label: '👑 Triple crown' });
  // one of the first 100 accounts ever made: numbered, permanent, finite
  if (st.og) out.push({ id: 'og', rar: 'og', label: 'OG #' + st.og });
  rankBadges(st, isMe).forEach(w => out.push(w));
  return out.sort((a, b) => RARITY.indexOf(b.rar) - RARITY.indexOf(a.rar));
}
// banners dress the whole lobby box; badges are the pills inside it
function earnedSkins(st, worldChoice) {
  const out = [{ id: 'none', cls: 'none', label: 'Plain' }];
  if (!st) return out;
  if (st.og) out.push({ id: 'og', cls: 'og', label: 'OG #' + st.og });
  // the banner follows the placing you chose to wear, so the mascot matches it
  const ws = rankBadges(st, false).filter(b => !b.per);
  if (ws.length) {
    const w = ws.find(x => x.id === worldChoice) || ws[0];
    out.push({ id: 'world', cls: 'world', modes: ws.map(x => x.mode).sort((a, b) => a - b), label: 'WORLD #' + w.rnk });
  }
  return out;
}
// only ever wear a banner you have actually earned
function pickSkin(st, id, worldChoice) {
  const all = earnedSkins(st, worldChoice);
  return all.find(x => x.id === id) || all[0];
}
function pickShown(all, shown) {
  if (!Array.isArray(shown)) return all.slice(0, 3);
  return shown.map(id => all.find(b => b.id === id)).filter(Boolean).slice(0, 3);
}
let myStats = {}, myShown = [], myBanner = 'none', myWorld = null;
async function loadMyProfile() {
  if (!me) return;
  const by = await fetchStats([me.id]); myStats = by[me.id] || {};
  [10, 20, 30].forEach(m => {
    const k = 'codeTilesRank' + m, cur = myStats[m] && myStats[m].rnk;
    myPrevRank[m] = +ls.get(k, 0) || 0;
    if (cur) ls.set(k, cur);
  });
  try {
    const r = await fetch(SUPABASE.url + '/rest/v1/profiles?select=shown,banner,world&id=eq.' + me.id, { headers: headers() });
    const rows = r.ok ? await r.json() : [];
    myShown = rows.length ? (rows[0].shown || null) : null;
    myBanner = rows.length && rows[0].banner ? rows[0].banner : 'none';
    myWorld = rows.length ? rows[0].world : null;
  } catch (e) { myShown = null; myBanner = 'none'; myWorld = null; }
  saveLook();  // existing accounts have never written theirs: do it once on sign-in
}
async function saveWorld(id) {
  myWorld = id;
  await fetch(SUPABASE.url + '/rest/v1/profiles?id=eq.' + me.id, { method: 'PATCH', headers: { ...jhead(), Prefer: 'return=minimal' }, body: JSON.stringify({ world: id }) });
  invalidateBanners();
}
async function saveBanner(id) {
  myBanner = id;
  await fetch(SUPABASE.url + '/rest/v1/profiles?id=eq.' + me.id, { method: 'PATCH', headers: { ...jhead(), Prefer: 'return=minimal' }, body: JSON.stringify({ banner: id }) });
  invalidateBanners();
}
async function saveShown(list) {
  myShown = list;
  await fetch(SUPABASE.url + '/rest/v1/profiles?id=eq.' + me.id, { method: 'PATCH', headers: { ...jhead(), Prefer: 'return=minimal' }, body: JSON.stringify({ shown: list }) });
  invalidateBanners();
}
async function findId(name) {
  try { const r = await rpc('find_player', { q: name }); const rows = r.ok ? await r.json() : []; return rows.length ? rows[0].id : null; }
  catch (e) { return null; }
}
function pingUser(uid, event, extra) {
  const c = client(); if (!c) return;
  const ch = c.channel(chan('inv-' + uid));
  ch.subscribe(st => {
    if (st === 'SUBSCRIBED') {
      ch.send({ type: 'broadcast', event, payload: { from: me.username, ...(extra || {}) } });
      setTimeout(() => { try { ch.unsubscribe(); } catch (e) {} }, 1500);
    }
  });
}

/* ---------- presence + invites ---------- */
let ogLeft = null;
// how many of the first hundred accounts are still unclaimed
async function loadOgLeft() {
  try {
    const r = await fetch(SUPABASE.url + '/rest/v1/profiles?select=id', { headers: { ...headers(), Prefer: 'count=exact', Range: '0-0' } });
    const cr = r.headers.get('content-range') || '';
    const total = +(cr.split('/')[1] || 0);
    ogLeft = Math.max(0, 100 - total);
  } catch (e) { ogLeft = null; }
}
function topbarInner() {
  const n = online.size || 1;
  return (PREVIEW ? '<span class="pvtag" title="a test build: nothing here is saved' +
    ' and the live game cannot see it">PREVIEW</span>' : '') +
    '<button class="onl" id="onlbtn" title="see who is on"><i></i>' + n +
    ' player' + (n === 1 ? '' : 's') + ' online</button>' +
    (ogLeft === null ? '' : '<span class="ogleft">' + (ogLeft > 0
      ? ogLeft + ' OG banner' + (ogLeft === 1 ? '' : 's') + ' left'
      : 'OG banners all claimed') + '</span>') +
    '<button class="inv" id="invlink">invite a friend</button>';
}
function bindTopbar() {
  const ob = $('onlbtn');
  if (ob) ob.onclick = () => onlineScreen();
  const b = $('invlink'); if (!b) return;
  b.onclick = async () => {
    const url = location.origin + location.pathname;
    let ok = true;
    try { await navigator.clipboard.writeText(url); }
    catch (e) {
      const t = document.createElement('textarea');
      t.value = url; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      t.remove();
    }
    b.textContent = ok ? 'copied!' : url;
    b.classList.toggle('ok', ok);
    setTimeout(() => { if (b.isConnected) { b.textContent = 'invite a friend'; b.classList.remove('ok'); } }, 1800);
  };
}
function refreshTopbar() {
  const t = $('topbar'); if (!t) return;
  const btn = $('invlink');
  if (btn && btn.classList.contains('ok')) return; // someone joining must not wipe "copied!"
  t.innerHTML = topbarInner(); bindTopbar();
}
let onlineCh = null, invCh = null;
function startPresence() {
  const c = client(); if (!c || !me) return;
  if (onlineCh) { try { onlineCh.unsubscribe(); } catch (e) {} }
  onlineCh = c.channel(chan('online'), { config: { presence: { key: me.id } } });
  onlineCh.on('presence', { event: 'sync' }, () => {
    const st = onlineCh.presenceState();
    online = new Set(Object.keys(st));
    onlineWho = new Map();
    Object.keys(st).forEach(k => {
      const m = (st[k] || [])[0] || {};
      if (m.name) onlineWho.set(k, m.name);
    });
    refreshFriends(!!MP.code); refreshTopbar();
    if ($('onlhead')) onlineScreen();
  }).subscribe(s => { if (s === 'SUBSCRIBED') onlineCh.track({ id: me.id, name: me.username }); });
  if (invCh) { try { invCh.unsubscribe(); } catch (e) {} }
  invCh = c.channel(chan('inv-' + me.id));
  invCh
    .on('broadcast', { event: 'invite' }, ({ payload }) => toastInvite(payload))
    .on('broadcast', { event: 'friendreq' }, ({ payload }) => toastMsg((payload && payload.from ? payload.from : 'Someone') + ' sent you a friend request'))
    .on('broadcast', { event: 'friendok' }, ({ payload }) => toastMsg((payload && payload.from ? payload.from : 'Someone') + ' accepted your friend request'))
    .on('broadcast', { event: 'teaminv' }, ({ payload }) => toastTeam(payload))
    .on('broadcast', { event: 'teamno' }, ({ payload }) => MP.mateDeclined(payload))
    .subscribe();
}
async function toastMsg(text) {
  const t = toastEl(), d = document.createElement('div');
  d.className = 't';
  d.innerHTML = '<div>' + esc(text) + '</div><div class="row"><button class="small" data-x="1">OK</button></div>';
  t.appendChild(d);
  beep(620, .1, 'triangle', .08);
  d.querySelector('[data-x]').onclick = () => d.remove();
  setTimeout(() => d.remove(), 20000);
  await loadFriends(); refreshFriends(!!MP.code);
}
function toastEl() {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  return t;
}
// somebody wants you on their 2v2 team. accepting puts you both on the same screen,
// each still has to press Find: the queue pairs you, it does not play for you.
function toastTeam(p) {
  if (!p || !p.party || !p.pid) return;
  const t = toastEl(), d = document.createElement('div');
  d.className = 't';
  d.innerHTML = '<div><b>' + esc(p.from || 'someone') + '</b> wants you as their 2v2 teammate</div>' +
    '<div class="row"><button class="small" data-y="1">Team up</button><button class="small" data-x="1">No thanks</button></div>';
  t.appendChild(d);
  beep(660, .1, 'triangle', .09); setTimeout(() => beep(990, .12, 'triangle', .09), 110);
  d.querySelector('[data-y]').onclick = () => {
    d.remove();
    MP.duel(2);
    MP.duoJoin(p.party, false);
  };
  // saying no clears the hologram on their screen instead of leaving it to time out
  d.querySelector('[data-x]').onclick = () => { d.remove(); pingUser(p.pid, 'teamno', { pid: me.id }); };
  setTimeout(() => d.remove(), 30000);
}
function toastInvite(p) {
  if (!p || !p.code) return;
  const t = toastEl(), d = document.createElement('div');
  d.className = 't';
  d.innerHTML = '<div><b>' + esc(p.from || 'someone') + '</b> invited you to a lobby</div><div class="row"><button class="small" data-j="1">Join</button><button class="small" data-x="1">Dismiss</button></div>';
  t.appendChild(d);
  beep(660, .1, 'triangle', .09); setTimeout(() => beep(880, .12, 'triangle', .09), 110);
  d.querySelector('[data-j]').onclick = () => { d.remove(); MP.join(p.code, false); };
  d.querySelector('[data-x]').onclick = () => d.remove();
  setTimeout(() => d.remove(), 30000);
}

/* ---------- accounts ---------- */
const emailFor = n => n.toLowerCase().replace(/[^a-z0-9_]/g, '') + '@' + EMAIL_DOMAIN;
// supabase auth refuses anything under 6 characters, so a short password is padded past
// that floor. only passwords under 6 are touched, which is why every account made before
// this still signs in: those go through unchanged and still match their stored hash.
// NEVER change this string: every account with a short password is hashed against it.
const PW_PAD = '.ct-pad.2026';
const padPw = p => p.length >= 6 ? p : p + PW_PAD;
async function loadSession() {
  const c = client(); if (!c) return false;
  const { data } = await c.auth.getSession();
  if (!data.session) return false;
  token = data.session.access_token;
  const r = await fetch(SUPABASE.url + '/rest/v1/profiles?select=id,username&id=eq.' + data.session.user.id, { headers: headers() });
  const rows = r.ok ? await r.json() : [];
  if (!rows.length) { await c.auth.signOut(); token = null; return false; }
  me = { id: rows[0].id, username: rows[0].username };
  claimGuestRuns();
  flushRuns();   // anything stranded by a previous visit goes up now
  return true;
}
// runs played before signing up belong to the account that just appeared
function claimGuestRuns() {
  if (!me) return 0;
  guest = false;   // there is an account now, queued runs or not
  let n = 0;
  pend.forEach(r => { if (!r.user_id) { r.user_id = me.id; r.username = me.username; n++; } });
  if (n) pendSave();
  return n;
}
function loginScreen(err, mode) {
  mode = mode || 'in';
  show('<h1 class="hero">Code Tiles</h1>' +
    '<p>' + (mode === 'up' ? 'Pick a username and a password. No email, no recovery \u2014 lose the password and the account is gone.' : 'Sign in to keep your scores, banners and friends.') + '</p>' +
    '<div class="row"><input id="u" maxlength="16" placeholder="USERNAME" autocomplete="username" class="uc"></div>' +
    '<div class="row"><input id="p" type="password" maxlength="64" placeholder="password" autocomplete="current-password"></div>' +
    (err ? '<div class="err">' + esc(err) + '</div>' : '') +
    '<div class="row"><button class="primary" id="doit">' + (mode === 'up' ? 'Create account' : 'Sign in') + '</button></div>' +
    '<div class="row"><button class="ghost" id="swap">' + (mode === 'up' ? 'I already have an account' : 'Create an account') + '</button></div>' +
    // nobody should hit this screen and find the only way on is through it
    '<p><a href="#" id="asguest" style="color:var(--dim)">play as a guest</a></p>' +
    '<p>Passwords need 4 characters or more.</p>', true);
  $('swap').onclick = () => loginScreen('', mode === 'up' ? 'in' : 'up');
  $('asguest').onclick = e => { e.preventDefault(); guest = true; home(); };
  const go = async () => {
    const u = ($('u').value || '').trim().toUpperCase(), p = $('p').value || '';
    if (!u.length) return loginScreen('Enter a username.', mode);
    if (!/^[A-Z0-9_]+$/.test(u)) return loginScreen('Usernames can use letters, numbers and _ only.', mode);
    if (p.length < 4) return loginScreen('Password needs at least 4 characters.', mode);
    $('doit').disabled = true; $('doit').textContent = 'working\u2026';
    const c = client();
    try {
      if (mode === 'up') {
        const { data, error } = await c.auth.signUp({ email: emailFor(u), password: padPw(p) });
        if (error) throw error;
        if (!data.session) throw new Error('That username is taken.');
        token = data.session.access_token;
        const r = await fetch(SUPABASE.url + '/rest/v1/profiles', { method: 'POST', headers: { ...jhead(), Prefer: 'return=representation' }, body: JSON.stringify({ id: data.session.user.id, username: u }) });
        if (!r.ok) { await c.auth.signOut(); token = null; throw new Error('That username is taken.'); }
        me = { id: data.session.user.id, username: u };
        bump('signup');
      } else {
        const { data, error } = await c.auth.signInWithPassword({ email: emailFor(u), password: padPw(p) });
        if (error) throw new Error('Wrong username or password.');
        token = data.session.access_token;
        const r = await fetch(SUPABASE.url + '/rest/v1/profiles?select=id,username&id=eq.' + data.session.user.id, { headers: headers() });
        const rows = r.ok ? await r.json() : [];
        me = rows.length ? { id: rows[0].id, username: rows[0].username } : { id: data.session.user.id, username: u };
      }
      // the runs played before this account existed are now its own, and they go up
      // before the home screen draws its board - otherwise the one run they signed up
      // to save is missing from it, and waits for a reload nobody knows to do
      claimGuestRuns();
      await flushRuns();
      startPresence(); gchatStart(); await loadFriends(); home();
    } catch (e) { loginScreen(e && e.message ? e.message : 'That did not work.', mode); }
  };
  $('doit').onclick = go;
  $('p').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  $('u').addEventListener('keydown', e => { if (e.key === 'Enter') $('p').focus(); });
  setTimeout(() => { const u = $('u'); if (u) u.focus(); }, 50);
}
async function signOut() {
  const c = client(); if (c) await c.auth.signOut();
  if (onlineCh) { try { onlineCh.unsubscribe(); } catch (e) {} onlineCh = null; }
  if (invCh) { try { invCh.unsubscribe(); } catch (e) {} invCh = null; }
  me = null; token = null; friends = []; guest = true; MP.leave(); loginScreen('', 'in');
}

function home() {
  MP.leave(); running = false; started = false; freeze = 0; frozenTotal = 0; offset = 0; tiles = []; score = 0; timeLeft = DURATION;
  $('mpbar').style.display = 'none';
  const lk = guest ? ' locked' : '';
  const lkt = guest ? ' title="Create an account to unlock this"' : '';
  const lap = specDesktop() ? '' : ' laptoponly';
  const lapt = specDesktop() ? '' : ' title="Needs a laptop or a wider window"';
  show('<div id="topbar">' + topbarInner() + '</div>' +
    '<div id="mecard" title="' + (guest ? 'Create an account to get a card of your own' : 'customise your banner and badges') + '">' + meCardHTML() + '</div>' + NEWS_HTML() +
    '<h1 class="hero ct-wordmark"><span class="ct-logo-mark" aria-hidden="true"><i></i><i></i><i></i></span><span class="ct-logo-text">CODE TILES</span></h1><div id="mascot"></div>' + MODES_HTML +
    '<div class="row ct-play"><button class="primary" id="go">Start</button></div>' +
    '<div class="row ct-multi"><button class="ghost' + lk + '"' + lkt + ' id="mp">\ud83c\udfdf\uFE0F Join / create lobby</button>' +
      '<button class="ghost' + lk + '"' + lkt + ' id="duel">\ud83e\udd4a 1v1</button><button class="ghost' + lk + '"' + lkt + ' id="duel2">\u2694\uFE0F 2v2</button></div>' +
    '<div class="row ct-tools"><button class="ghost" id="tut">\u2753 How to play</button>' +
      '<button class="ghost traceb' + lap + '"' + lapt + ' id="trace">\uD83D\uDC63 Trace a run</button>' +
      '<button class="ghost specb' + lap + '"' + lapt + ' id="spec">\uD83D\uDCCA Analyse a run</button></div>' +
    '<div class="row ct-utility"><button class="ghost" id="sett">\u2699\uFE0F Settings</button><button class="ghost' + lk + '"' + lkt + ' id="frs">\uD83D\uDC65 Friends' +
      (!guest && reqs.filter(r => r.direction === 'in').length ? '<span class="alert">!</span>' : '') + '</button></div>' +
    KEYS_HTML() +
    // board and chat are much the same size, so they pair up side by side
    '<div class="homerow">' + LB_HTML() + (guest ? GUEST_CHAT_HTML() : GCHAT_HTML()) + '</div>' +
    (guest
      ? '<p>Playing as a guest \u00b7 <a href="#" id="gsign2" style="color:var(--acc)">create an account</a> to save runs, add friends and play 1v1</p>'
      : '<p>Signed in as <b>' + esc(me ? me.username : '') + '</b> \u00b7 <a href="#" id="out" style="color:var(--dim)">sign out</a></p>') +
    '<p><a href="#" id="bug" class="bugl">\ud83d\udc1b report a bug</a>' +
    ' \u00b7 <a href="#" id="priv" class="bugl">privacy</a></p>', true);
  $('go').onclick = () => startRun();
  bindTargetHover($('go'));
  $('tut').onclick = () => TUT.start();
  const spb = $('spec');
  if (spb) spb.onclick = () => specDesktop() ? spectateScreen() : wantLaptop('Analyse');
  const trb = $('trace');
  if (trb) trb.onclick = () => specDesktop() ? traceScreen() : wantLaptop('Trace');
  $('mp').onclick = () => guest ? wantAccount('Lobbies need an account \u2014 the other players need someone to play against.') : MP.menu();
  $('duel').onclick = () => guest ? wantAccount('1v1 needs an account so your opponent knows who they beat.') : MP.duel(1);
  $('duel2').onclick = () => guest ? wantAccount('2v2 needs an account so your team knows who you are.') : MP.duel(2);
  $('sett').onclick = () => settingsScreen();
  $('frs').onclick = () => guest ? wantAccount('Friends are part of having an account.') : friendsScreen();
  $('mecard').onclick = () => guest ? wantAccount('Your card, badges and banner come with an account.') : profileScreen();
  const out = $('out'); if (out) out.onclick = e => { e.preventDefault(); signOut(); };
  const bg = $('bug'); if (bg) bg.onclick = e => { e.preventDefault(); bugScreen(); };
  const pv = $('priv'); if (pv) pv.onclick = e => { e.preventDefault(); privacyScreen(); };
  const nv = $('newsview'); if (nv) nv.onclick = () => newsScreen(0);
  ['gsign', 'gsign2', 'gchatcta'].forEach(id => {
    const b = $(id); if (b) b.onclick = e => { e.preventDefault(); e.stopPropagation(); loginScreen('', 'up'); };
  });
  onHome = true; escHint(false);
  bindModes(); bindKeys(); bindTopbar(); setMode(DURATION); hud(); draw();
  bindGchat();
  loadOgLeft().then(refreshTopbar);
  // your own box, live: a rank can move while you are on another screen. a guest has no
  // profile to fetch, and redrawing the card would throw away its sign-up button's handler
  if (!guest) loadMyProfile().then(() => { const el = $('mecard'); if (el) el.innerHTML = meCardHTML(); });
}

// the home card is your lobby box exactly as others see it, minus the "(you)"
function meCardHTML() {
  if (guest) return '<div class="guestcard"><b>Playing as a guest</b>' +
    '<span>your scores are not saved yet</span>' +
    '<button class="primary" id="gsign">Create an account</button></div>';
  return playerCardHTML(me ? me.username : '', pickSkin(myStats, myBanner, myWorld),
    visibleBadges(earnedBanners(myStats, true), myShown, myWorld), false, null) +
    '<div class="hint">tap to customise</div>';
}

function settingsScreen() {
  show('<h1>Settings</h1>' +
    '<div class="cols" style="max-width:620px"><div class="colmain" style="min-width:300px">' +
      '<div class="friends"><h4>TILE ICONS</h4>' + THEME_HTML() +
      '<div class="empty">changes the glyph on the tiles only — lanes keep their colours</div></div>' +
      '<div class="friends"><h4>TILE COLOURS</h4>' + PAL_HTML() +
      '<div class="empty">the lanes, and the keys under them, in the colours you pick</div></div>' +
      '<div class="friends"><h4>HIT SOUND</h4>' + SOUND_HTML() +
      '<div class="empty">each set has its own sound per lane \u2014 pick one to hear it</div></div>' +
      '<div class="friends"><h4>SOUND EFFECTS</h4>' + SFX_HTML() +
      '<div class="empty">the tiles, the buttons and everything else the game plays at you</div></div>' +
      '<div class="friends"><h4>MENU MUSIC</h4>' + MUSIC_HTML() +
      '<div class="empty">plays on the menus only, and stops the moment a run starts</div></div>' +
      (guest ? '' : '<div class="friends wide" id="mygames"><h4>YOUR GAMES</h4>' +
        '<div class="waiting">loading\u2026</div></div>') +
      (guest ? '' : '<div id="statbox"></div>') +
      '<div class="friends"><h4>KEYS</h4>' + KEYS_HTML() +
      '<div class="empty">click a key, then press the one you want</div></div>' +
      // where people look for it, rather than a grey link under the leaderboard
      '<div class="friends"><h4>ACCOUNT</h4>' +
        (guest
          ? '<div class="empty">Playing as a guest \u2014 your runs are not saved yet</div>' +
            '<button class="primary" id="sin">Create an account or log in</button>'
          : '<div class="empty">Signed in as <b>' + esc(me ? me.username : '') + '</b></div>' +
            '<button class="ghost" id="sout">Log out</button>') +
      '</div>' +
    '</div></div>' +
    '<button class="ghost" id="bk">Back</button>', true);
  bindTheme(); bindPal(); bindSound(); bindSfxOn(); bindMusic(); bindKeys();
  loadMyGames(); loadStats();
  const so = $('sout'); if (so) so.onclick = () => signOut();
  const si = $('sin'); if (si) si.onclick = () => loginScreen('', 'up');
  $('bk').onclick = home;
}

// a bug nobody writes down is a bug nobody fixes. guests can send one too: they are
// the ones who hit the guest bugs.
// written from what the code actually stores, not from a template. if the app starts
// storing something else, this page is part of that change
function privacyScreen() {
  show('<h1>Privacy</h1>' +
    '<p class="tag">Code Tiles is a game somebody built for fun. This is a plain account of what it keeps.</p>' +
    '<div class="privy">' +
    '<h4>With an account</h4>' +
    '<ul>' +
    '<li>Your <b>username</b>, and the banner and badges you pick.</li>' +
    '<li>Every <b>run</b> you finish: the mode, the score, the misses, the time it happened, and a' +
    ' recording made of the seed and the millisecond each key went down. That recording is what' +
    ' replays and Analyse play back.</li>' +
    '<li><b>Chat messages</b> you send, with your username on them.</li>' +
    '<li>Who you are <b>friends</b> with, and pending requests either way.</li>' +
    '<li>Any <b>bug report</b> you send, with your username, your browser\u0027s user agent string' +
    ' and your window size, because that is usually what explains the bug.</li>' +
    '</ul>' +
    '<h4>There is no email address</h4>' +
    '<p>Signing up asks for a username and a password, nothing else. The sign-in system needs an' +
    ' email, so one is made up from your username; it does not reach an inbox. Your password is' +
    ' stored hashed, never in the clear. The flip side is real: <b>a forgotten password cannot be' +
    ' recovered</b>, because there is no address to send a reset to.</p>' +
    '<h4>As a guest</h4>' +
    '<p>Runs you play before signing up are kept against an anonymous id in your browser. If you' +
    ' make an account later they are claimed into it. Nothing identifies you.</p>' +
    '<h4>Counting, not tracking</h4>' +
    '<p>The site keeps a daily tally of plain events: pages opened, runs started, runs finished' +
    ' per mode. It is a number per day and nothing more. No id, no session, no order of events,' +
    ' so it can say how many and never who.</p>' +
    '<h4>On your own device</h4>' +
    '<p>Your keys, chosen mode, theme, colours, sound settings and best scores live in this' +
    ' browser\u0027s local storage. Clearing site data removes them.</p>' +
    '<h4>Who else sees anything</h4>' +
    '<ul>' +
    '<li><b>Supabase</b> stores the database and handles sign-in.</li>' +
    '<li><b>Vercel</b> serves the site and keeps ordinary server logs.</li>' +
    '<li><b>Google Fonts</b> and <b>jsDelivr</b> serve the fonts and one library, so they see the' +
    ' request your browser makes for those files.</li>' +
    '</ul>' +
    '<p>There are no ads, no advertising or analytics trackers, and nothing is sold or shared' +
    ' with anyone else.</p>' +
    '<h4>Getting rid of it</h4>' +
    '<p>Ask and your account, its runs and its messages are deleted. Use the bug link below or the' +
    ' repository. Your scores are on a public leaderboard while the account exists, so expect your' +
    ' username and scores to be visible to anyone using the site.</p>' +
    '<h4>Children</h4>' +
    '<p>Nothing here is aimed at young children, and nothing asks for an age, a real name or a' +
    ' location.</p>' +
    '</div>' +
    '<div class="row"><button class="small" id="bk">\u2190 back</button></div>', true);
  $('bk').onclick = home;
}
function bugScreen() {
  show('<h1>Report a bug</h1>' +
    '<p>What went wrong, and what you were doing when it did. The more exact, the sooner it is found.</p>' +
    '<div class="row"><textarea id="bgt" maxlength="600" rows="5" placeholder="the tiles stopped taking keys after I\u2026"></textarea></div>' +
    '<div class="row"><button class="primary" id="bgs">Send</button><button class="ghost" id="bk">Back</button></div>' +
    '<p id="bgst"></p>', true);
  $('bk').onclick = home;
  $('bgs').onclick = async () => {
    const b = ($('bgt').value || '').trim(), st = $('bgst');
    if (b.length < 3) { st.textContent = 'a line is enough, but it needs one'; return; }
    $('bgs').disabled = true; st.textContent = 'sending\u2026';
    try {
      const r = await fetch(SUPABASE.url + '/rest/v1/bugs', { method: 'POST',
        headers: { ...jhead(), Prefer: 'return=minimal' },
        body: JSON.stringify({ user_id: me ? me.id : null, username: me ? me.username : null, body: b,
          where_at: 'mode ' + DURATION + (guest ? ' \u00b7 guest' : '') + (lastErr ? ' \u00b7 err: ' + lastErr.slice(0, 160) : ''),
          ua: navigator.userAgent.slice(0, 200), viewport: innerWidth + 'x' + innerHeight }) });
      if (!r.ok) throw new Error('rejected');
      st.textContent = 'logged \u2014 thank you';
      setTimeout(() => { if ($('bgst')) home(); }, 1300);
    } catch (e) { $('bgs').disabled = false; st.textContent = 'could not send it \u2014 try again in a moment'; }
  };
  setTimeout(() => { const t = $('bgt'); if (t) t.focus(); }, 50);
}

function friendsScreen() {
  show('<h1>Friends</h1><p>Search a username to send a request. They have to accept before you are added.</p>' +
    FRIENDS_HTML(false) + '<button class="ghost" id="bk">Back</button>', true);
  bindFriends(false);
  $('bk').onclick = home;
}

async function profileScreen() {
  show('<h1>Profile</h1><div class="waiting">loading\u2026</div>', true);
  await loadMyProfile();
  const all = earnedBanners(myStats, true), picks = pickable(all);
  const worlds = all.filter(b => b.rar === 'world');
  const curW = (pickWorld(all, myWorld) || {}).id || 'none';
  const worldList = worlds.map(w => '<button class="wpick' + (curW === w.id ? ' on' : '') + '" data-w="' + w.id + '">' + wbHTML(w) + '</button>').join('') +
    '<button class="bnpick small wpick' + (curW === 'none' ? ' on' : '') + '" data-w="none">hide</button>';
  const chosen = pickShown(picks, myShown).map(b => b.id);
  const skins = earnedSkins(myStats, myWorld), wearing = pickSkin(myStats, myBanner, myWorld).id;
  const skinList = skins.map(x => '<button class="bnpick skinpick' + (x.cls !== 'none' ? ' rb-' + x.cls : '') + (x.id === wearing ? ' on' : '') + '" data-s="' + x.id + '">' + x.label + '</button>').join('');
  const statLine = [10, 20, 30].map(m => {
    const s2 = myStats[m];
    return '<div class="f"><div class="n">' + MODE_ICON[m] + ' ' + m + 's</div><b>' + (s2 ? s2.best : '\u2014') + '</b></div>';
  }).join('');
  const next = [10, 20, 30].map(m => {
    const s2 = myStats[m], bb = s2 ? s2.best : 0;
    const nx = TIERS[m].find(t => bb < t[1]);
    return nx ? '<div class="empty">' + MODE_ICON[m] + ' next: <b>' + nx[1] + '</b> for ' + nx[0] + '</div>' : '<div class="empty">' + MODE_ICON[m] + ' every tier cleared</div>';
  }).join('');
  const bannerList = all.length
    ? picks.map(b => '<button class="bnpick small' + rarCls(b) + (chosen.includes(b.id) ? ' on' : '') + '" data-b="' + b.id + '">' + b.label + '</button>').join('')
    : '<div class="empty">no banners yet \u2014 they unlock from your scores</div>';
  show('<h1>Profile</h1><h2>' + esc(me.username) + '</h2>' +
    '<div class="cols" style="max-width:660px"><div class="colmain" style="min-width:280px">' +
      '<div class="friends"><h4>PERSONAL BESTS</h4>' + statLine + next + '</div>' +
    '</div><div class="colmain" style="min-width:280px">' +
      '<div class="friends"><h4>BADGES <span style="color:var(--dim);font-weight:500">pick up to 3</span></h4>' +
      (worlds.length ? '<div class="bnpicks">' + worldList + '</div><div id="wsave" class="empty">pick which placing to show \u2014 it costs you no slot</div>' : '') +
      '<div class="bnpicks">' + bannerList + '</div>' +
      '<div id="bsave" class="empty">these show under your username in the lobby</div></div>' +
      '<div class="friends"><h4>BANNER <span style="color:var(--dim);font-weight:500">pick one</span></h4>' +
      '<div class="bnpicks">' + skinList + '</div>' +
      '<div id="ssave" class="empty">this dresses your whole box in the lobby</div></div>' +
    '</div></div>' +
    // the other place people go looking for it: the screen with their name on it
    '<div class="row"><button class="ghost" id="bk">Back</button>' +
    '<button class="ghost dim" id="pout">Log out</button></div>', true);
  $('bk').onclick = home;
  $('pout').onclick = () => signOut();
  document.querySelectorAll('.wpick').forEach(b => b.onclick = async () => {
    document.querySelectorAll('.wpick').forEach(x => x.classList.toggle('on', x === b));
    $('wsave').innerHTML = '<span class="waiting">saving\u2026</span>';
    try { await saveWorld(b.dataset.w); $('wsave').innerHTML = '<span class="ok">saved \u2713</span>'; }
    catch (e) { $('wsave').innerHTML = '<span class="err">could not save</span>'; }
  });
  document.querySelectorAll('.skinpick').forEach(b => b.onclick = async () => {
    document.querySelectorAll('.skinpick').forEach(x => x.classList.toggle('on', x === b));
    $('ssave').innerHTML = '<span class="waiting">saving\u2026</span>';
    try { await saveBanner(b.dataset.s); $('ssave').innerHTML = '<span class="ok">saved \u2713</span>'; }
    catch (e) { $('ssave').innerHTML = '<span class="err">could not save</span>'; }
  });
  document.querySelectorAll('.bnpick[data-b]').forEach(b => b.onclick = async () => {
    const id = b.dataset.b;
    let list = [...document.querySelectorAll('.bnpick[data-b].on')].map(x => x.dataset.b);
    if (list.includes(id)) list = list.filter(x => x !== id);
    else { if (list.length >= 3) { $('bsave').innerHTML = '<span class="err">three at a time \u2014 unpick one first</span>'; return; } list.push(id); }
    document.querySelectorAll('.bnpick[data-b]').forEach(x => x.classList.toggle('on', list.includes(x.dataset.b)));
    $('bsave').innerHTML = '<span class="waiting">saving\u2026</span>';
    try { await saveShown(list); $('bsave').innerHTML = '<span class="ok">saved \u2713</span>'; }
    catch (e) { $('bsave').innerHTML = '<span class="err">could not save</span>'; }
  });
}

function soloResult(pb, logging) {
  const worth = score >= (LOG_MIN[DURATION] || 0), sc = score;
  show('<h1>' + (pb ? 'New PB!' : 'Time!') + '</h1><div class="big">' + score + '</div>' +
    '<p>tiles in ' + DURATION + ' s \u00b7 ' + (score / DURATION).toFixed(1) + ' per second \u00b7 best ' + best +
    (frozenTotal > 0 ? '<br>projected without the ' + frozenTotal.toFixed(1) + ' s frozen: <b>' + (projected() || score) + '</b>' : '') + '</p>' +
    '<div id="logst" class="waiting">' + (worth ? 'logging\u2026' : 'no tiles hit — nothing to log') + '</div>' +
    LB_HTML() + MODES_HTML +
    '<div class="row"><button class="primary" id="go">Again</button><button class="ghost" id="mp">\ud83c\udfdf\ufe0f Join / create a lobby</button></div>' +
    '<p><kbd>Space</kbd> again \u00b7 <kbd>Esc</kbd> home</p>');
  $('go').onclick = () => startRun();
  $('mp').onclick = () => MP.menu();
  bindModes(); setMode(DURATION);
  if (logging) logging.then(r => {
    const el = $('logst'); if (!el || guest) return;   // a guest gets the sign-up prompt instead
    // a run that has not gone yet is not a run that is lost: say so
    el.innerHTML = r === 'ok' ? '<span class="ok">added to the leaderboard \u2713</span>'
      : '<span class="warn">saved \u2014 it goes up as soon as you are back online</span>';
    if (r === 'ok') { lbFresh = pb ? 'pb' : 'row'; lbScore = sc; renderLb(); }
  });
  // never leave the spinner running: with no account there is nothing to log to
  else if (worth) { const el = $('logst'); if (el) el.innerHTML = '<span class="warn">sign in to put runs on the board</span>'; }
  // the one moment a guest actually wants an account: a score with nowhere to go
  if (guest && worth) {
    const el = $('logst');
    if (el) {
      el.className = '';
      el.innerHTML = '<div class="gsave"><b>' + score + ' is not on the board yet</b>' +
        '<span>Create an account and this run goes up with it.</span>' +
        '<button class="primary" id="gsave">Save this run</button></div>';
      const b = $('gsave'); if (b) b.onclick = () => loginScreen('', 'up');
    }
  }
}

/* ================= MULTIPLAYER ================= */
// one player's box: banner behind it, badges inside it
// long enough to read an opponent's card before the countdown takes over
const REVEAL_MS = 1900;
const MASCOT = { 10: '\uD83C\uDFCE\uFE0F', 20: '\uD83D\uDC07', 30: '\uD83D\uDC22' };
// share of the cycle each one spends crossing: the car is quick, the turtle is not
const TRAVEL = { 10: .10, 20: .19, 30: .33 };
// they cross one at a time with a breather between, then the whole cycle repeats
function mascotHTML(modes) {
  if (!modes || !modes.length) return '';
  const cycle = 7 * modes.length + 4;
  let at = 0;
  const els = modes.map(m => {
    const h = '<i class="ms ms' + m + '" style="animation-duration:' + cycle + 's;animation-delay:' + at.toFixed(2) + 's"><b>' + MASCOT[m] + '</b></i>';
    at += cycle * TRAVEL[m] + 2.4;
    return h;
  }).join('');
  return '<span class="mascots">' + els + '</span>';
}
// the ribbon stacks: the word on top, larger, the number under it.
// a long word (WORLD) is set smaller, or it outgrows the strip it sits in
function ribLines(label) {
  const i = label.indexOf(' ');
  if (i < 0) return '<b>' + esc(label) + '</b>';
  const w = label.slice(0, i);
  return '<b' + (w.length > 3 ? ' class="lng"' : '') + '>' + esc(w) + '</b><i>' + esc(label.slice(i + 1)) + '</i>';
}
function playerCardHTML(name, sk, badges, isMe, ready, pid) {
  const rib = sk && sk.cls !== 'none' ? '<span class="ribbon rb-' + sk.cls + '">' + ribLines(sk.label) + '</span>' : '';
  const bns = (badges || []).map(b => b.band ? wbHTML(b) : '<span class="bn' + rarCls(b) + '">' + b.label + '</span>').join('');
  const skin = sk && sk.cls !== 'none' ? ' bnr-' + sk.cls : '';
  return '<div class="slot filled' + skin + '"' + (pid ? ' data-seat="' + pid + '"' : '') + '>' + rib + mascotHTML(sk && sk.modes) +
    '<div class="nm"><span>' + esc(name) + (isMe ? ' <span class="you">(you)</span>' : '') + '</span>' +
    (ready === null ? '' : '<span class="rdy ' + (ready ? 'y' : 'n') + '">' + (ready ? 'READY' : 'not ready') + '</span>') +
    '</div><div class="bns">' + bns + '</div></div>';
}
const MP = {
  ch: null, code: '', host: false, roster: [], cfg: { format: 'shootout', mode: 20, teamSize: 1 },
  phase: 'none', round: 0, wins: { A: 0, B: 0 }, history: [], roundScores: {}, myTeam: 'A', joinedAt: 0,
  ready: false, chat: [], lastResult: null,

  get active() { return this.phase === 'countdown' || this.phase === 'playing'; },
  leave() {
    this.qmStop(); this.clearAuto(); this.draft = ''; this._foundCue = ''; this._seatKey = ''; this._rn = undefined;
    if (this.ch) { try { this.ch.unsubscribe(); } catch (e) {} this.ch = null; }
    this.phase = 'none'; this.code = ''; this.host = false; this.roster = []; this.chat = []; this.ready = false; this.advancing = false; this.bannerKey = '';
    clearTimeout(this._trackT); this._trackAt = 0;
  },

  menu() {
    if (PRACTICE) return practiceMenu();
    this.leave(); running = false; $('mpbar').style.display = 'none';
    if (!client()) { show('<h1>Offline</h1><p>Multiplayer needs the network and it did not load. Try reloading.</p><button class="ghost" id="bk">Back</button>'); $('bk').onclick = home; return; }
    show('<h1>Lobby</h1><p>Create a lobby and share the code, or invite a friend who is online.</p>' +
      '<div class="row"><button class="primary" id="create">Create lobby</button></div>' +
      '<div class="row"><input id="code" maxlength="5" placeholder="CODE" style="text-transform:uppercase;width:110px;text-align:center;letter-spacing:4px;font-weight:800"><button class="ghost" id="join">Join</button></div>' +
      '<div id="mperr"></div>' + FRIENDS_HTML(false) +
      '<button class="ghost" id="bk">Back</button>', true);
    $('bk').onclick = home;
    $('create').onclick = () => this.create();
    $('join').onclick = () => { const c = ($('code').value || '').trim().toUpperCase(); if (c.length < 4) { $('mperr').innerHTML = '<span class="err">enter the 5-letter code</span>'; return; } this.join(c, false); };
    $('code').addEventListener('keydown', e => { if (e.key === 'Enter') $('join').click(); });
    bindFriends(false);
    setTimeout(() => { const c = $('code'); if (c) c.focus(); }, 50);
  },

  create() {
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let c = ''; for (let i = 0; i < 5; i++) c += letters[Math.floor(Math.random() * letters.length)];
    this.join(c, true);
  },

  // ---- quick match: queue for a mode, get paired with whoever else is waiting ----
  duel(teamSize) {
    this.leave(); running = false; $('mpbar').style.display = 'none';
    this.duelTeam = teamSize || 1;
    if (this.duelTeam < 2) this.clearParty();  // a 1v1 has nobody to bring
    if (!client()) { show('<h1>Offline</h1><p>Matchmaking needs the network.</p><button class="ghost" id="bk">Back</button>'); $('bk').onclick = home; return; }
    if (this.duelMode == null) this.duelMode = 0;   // 0 is any: the quickest match
    this.qmOff = true;
    this.renderDuel('idle');
    // badges can be stale if a rank moved this session; dfind only exists while still idle
    loadMyProfile().then(() => { if ($('dfind')) this.renderDuel('idle'); });
  },
  // you on the left, VS, them on the right
  duelSides(state) {
    const n = this.duelTeam || 1;
    const inLobby = this.phase === 'lobby' && this.roster.length;
    const card = p => playerCardHTML(p.name, (this.skins || {})[p.pid], (this.banners || {})[p.pid], p.pid === me.id, p.pid === me.id ? this.ready : !!p.ready, p.pid);
    let us = [], them = [];
    if (inLobby) {
      const i = this.roster.findIndex(x => x.pid === me.id);
      const mt = this.teamOf(i < 0 ? 0 : i);
      this.roster.forEach((p, k) => (this.teamOf(k) === mt ? us : them).push(p));
    }
    // my own card comes from my live profile until presence has me, so the banner never blanks
    const seated = inLobby && us.length;
    // before the queue there is no roster, but an invited teammate is really here:
    // show them in the slot they will play in rather than "no teammate yet"
    const mateSlot = (!seated && this.mate)
      ? playerCardHTML(this.mate.name, (this.mateCard || {}).skin, (this.mateCard || {}).badges, false, null, this.mate.id)
      : (!seated && this.mateAsked && n > 1 && state === 'idle') ? this.pendSlot() : '';
    const left = (seated ? us.map(card).join('')
      : playerCardHTML(me.username, pickSkin(myStats, myBanner, myWorld), visibleBadges(earnedBanners(myStats, true), myShown, myWorld), true, null, me.id) + mateSlot) +
      this.emptySlots(n - (seated ? us.length : 1 + (mateSlot ? 1 : 0)), state, 'teammate');
    // only the other side is hidden: a teammate you cannot see is no comfort, and the
    // point is to stop someone conceding to a banner rather than to a player
    const veil = this.cfg.quick && !this.revealed;
    const right = (veil
      ? them.map(() => '<div class="slot filled veiled"><div class="nm"><span>?</span></div>' +
          '<div class="bns"><span class="bn">revealed when you are both ready</span></div></div>').join('')
      : them.map(p => '<div class="revealin">' + card(p) + '</div>').join('')) +
      this.emptySlots(n - them.length, state, 'opponent');
    return '<div class="duel"><div class="dside">' + left + '</div><div class="vs">VS</div><div class="dside">' + right + '</div></div>';
  },
  emptySlots(k, state, who) {
    if (k <= 0) return '';
    if (state === 'searching') return Array(k).fill('<div class="slot empty searching">searching\u2026</div>').join('');
    const plain = n => Array(n).fill('<div class="slot empty">no ' + who + ' yet</div>').join('');
    // the invite lives in the seat it would fill: a strip above the boxes is
    // where people were not looking, which is why nobody found it
    if (!(state === 'idle' && who === 'teammate' && (this.duelTeam || 1) > 1)) return plain(k);
    return '<div class="slot empty open"><button class="small ivbtn" id="mateinv">+ Invite friend</button>' +
      '<span class="ivor">or find players for a random one</span></div>' + plain(k - 1);
  },
  // their real box, held as a hologram until they answer
  pendSlot() {
    const a = this.mateAsked, c = this.mateCardId === a.id ? (this.mateCard || {}) : {};
    return '<div class="pending">' + playerCardHTML(a.name, c.skin, c.badges, false, null, null) +
      '<div class="pwait"><span>invited \u00b7 <b id="ivsec">30</b>s</span>' +
      '<button class="small" id="ivx">\u00d7 cancel invite</button></div></div>';
  },
  // the whole friends list, one tap each. offline friends are shown but not
  // tappable: the invite reaches a connected client only
  matePicker() {
    const old = $('mpick'); if (old) old.remove();
    const d = document.createElement('div');
    d.id = 'mpick';
    const sorted = friends.slice().sort((a, b) => (online.has(b.id) ? 1 : 0) - (online.has(a.id) ? 1 : 0));
    const hint = f => PREVIEW && f.act ? '<span class="mphint">' +
      (f.act === 'yes' ? 'accepts' : f.act === 'no' ? 'declines' : 'no answer') + '</span>' : '';
    const body = !friends.length
      ? '<p class="mpnone">No friends yet \u2014 add one, or just find players and take a random teammate.</p>' +
        '<button class="small" id="mpfr">Add friends</button>'
      : '<ul class="mplist">' + sorted.map(f => '<li><span class="mpn">' + esc(f.username) + '</span>' + hint(f) +
          (online.has(f.id)
            ? '<button class="small ivbtn" data-pmate="' + f.id + '" data-pmn="' + esc(f.username) + '">invite</button>'
            : '<span class="mpoff">offline</span>') + '</li>').join('') + '</ul>';
    d.innerHTML = '<div class="mpbox"><div class="mphead"><b>Invite a teammate</b>' +
      '<button class="small" id="mpx">\u00d7</button></div>' + body + '</div>';
    document.body.appendChild(d);
    const close = () => d.remove();
    d.onclick = e => { if (e.target === d) close(); };
    $('mpx').onclick = close;
    const fr = $('mpfr'); if (fr) fr.onclick = () => { close(); this.clearParty(); this.leave(); friendsScreen(); };
    d.querySelectorAll('[data-pmate]').forEach(b => b.onclick = () => {
      close(); this.askMate(b.dataset.pmate, b.dataset.pmn);
    });
  },
  renderDuel(state, err) {
    const dis = state === 'idle' ? '' : ' disabled';
    const modes = [[0, '\u26a1 any'], [10, MODE_ICON[10] + ' 10s'], [20, MODE_ICON[20] + ' 20s'], [30, MODE_ICON[30] + ' 30s']]
      .map(m => '<button class="ghost fmtbtn dmbtn' + (this.duelMode === m[0] ? ' on' : '') + '" data-dm="' + m[0] + '"' + dis + '>' + m[1] + '</button>').join('');
    let action;
    const need = (this.duelTeam || 1) * 2;
    if (state === 'idle') action = '<div class="row"><button class="primary" id="dfind">' +
      (need > 2 ? (this.mate ? 'Find opponents' : 'Find players') : 'Find opponent') + '</button></div>';
    else if (state === 'searching') action = '<div class="waiting">waiting for ' + (need > 2 ? (need - 1) + ' more players' : 'someone') + ' to join\u2026</div><div class="row"><button class="ghost" id="dcan">Cancel</button></div>';
    else action = '<div class="row"><button class="ghost readybtn' + (this.ready ? ' on' : '') + '" id="rdy">' + (this.ready ? '\u2713 Ready' : 'Ready up') + '</button></div>' +
      '<div class="keyhint"><kbd>R</kbd> ready up</div>';
    // the two boxes stay full width even with the chat alongside, so both banners read properly
    const head = '<div class="row">' + modes + '</div>' + (state === 'idle' ? this.teamRow() : '');
    const tail = (err ? '<div class="err">' + esc(err) + '</div>' : '') + action +
      '<button class="ghost" id="bk">' + (state === 'idle' ? 'Back' : 'Leave') + '</button>';
    const sides = this.duelSides(state);
    const n = this.duelTeam || 1;
    // finding somebody opened on the same grey heading as the idle screen, so people sat
    // in it without noticing anyone had turned up. it announces itself now, and says
    // what to do next, because the one thing still needed is a press of that button.
    const header = state === 'found'
      ? '<div class="foundbar"><b>' + (need > 2 ? 'MATCH FOUND' : 'OPPONENT FOUND') + '</b>' +
        '<span id="fstat">' + this.fstat() + '</span></div><p class="tag">' + n + 'v' + n + ' \u00b7 best of 3</p>'
      : '<h1>' + n + 'v' + n + '</h1><p class="tag">best of 3 \u00b7 ' +
        (n > 1 ? 'random teammate and opponents' : 'random opponent') + '</p>';
    show(header +
      (state === 'found'
        ? sides + '<div class="cols"><div class="colmain">' + head + tail + '</div><div class="colside">' + this.CHAT_HTML() + '</div></div>'
        : head + sides + tail), true);
    $('bk').onclick = () => { this.qmStop(); this.clearParty(); this.leave(); PRACTICE ? practiceMenu() : home(); };
    document.querySelectorAll('[data-dm]').forEach(b => b.onclick = () => { this.duelMode = +b.dataset.dm; this.renderDuel('idle'); });
    const f = $('dfind');
    if (f) { bindTargetHover(f); f.onclick = () => this.search();
      if (state === 'idle' && !this.duelMode) f.insertAdjacentHTML('afterend',
        '<p class="anynote">any \u00b7 takes whichever time gets you a game soonest</p>'); }
    const mi = $('mateinv'); if (mi) mi.onclick = () => this.matePicker();
    const ix = $('ivx'); if (ix) ix.onclick = () => this.inviteOver('');
    const mo = $('mateoff'); if (mo) mo.onclick = () => { this.clearParty(); this.renderDuel('idle'); };
    const c = $('dcan'); if (c) c.onclick = () => { this.qmStop(); this.renderDuel('idle'); };
    const r = $('rdy'); if (r) r.onclick = () => this.setReady(!this.ready);
    if (state === 'found') {
      this.bindChat();
      this._seatKey = this.seatKey();
      if (this._foundCue !== this.code) { this._foundCue = this.code; sfxFound(); }
    }
  },
  fstat() {
    return this.revealed ? 'starting\u2026'
      : this.ready ? ((this.duelTeam || 1) > 1 ? 'waiting for the others\u2026' : 'waiting for your opponent\u2026')
      : 'ready up to play';
  },
  // the 2v2 queue is a table of its own, so a 1v1 search never sees a 2v2 waiter
  // picking a teammate before you queue. the pair is a uuid both of you carry; the
  // matchmaker keeps you together and fills the other side with whoever is waiting.
  party: null, mate: null, mateAsked: null, duoCh: null, duoHost: false, mateCard: null, mateCardId: '',
  clearParty() {
    this.ivStop();
    if (this.duoCh) { try { this.duoCh.send({ type: 'broadcast', event: 'bye', payload: {} }); } catch (e) {} }
    this.duoLeave();
    this.party = null; this.mate = null; this.mateAsked = null; this.mateCard = null; this.mateCardId = '';
  },
  // the pair's own room. you see each other sitting there before anyone queues, and
  // one press of find puts both of you in: the other half is told to queue too.
  duoJoin(party, isHost) {
    const c = client(); if (!c) return;
    this.duoLeave();
    this.party = party; this.duoHost = !!isHost;
    this.duoCh = c.channel(chan('duo-' + party), { config: { presence: { key: me.id }, broadcast: { self: false } } });
    this.duoCh
      .on('presence', { event: 'sync' }, () => {
        if (!this.duoCh) return;
        const st = this.duoCh.presenceState(), list = [];
        Object.keys(st).forEach(k => { const m = st[k][0]; if (m && m.pid) list.push(m); });
        const other = list.find(x => x.pid !== me.id);
        const had = !!this.mate;
        this.mate = other ? { id: other.pid, name: other.name } : null;
        if (other) { this.ivStop(); this.mateAsked = null; this.loadMateCard(); }
        else if (had) { this.mateCard = null; this.mateCardId = ''; toastMsg('your teammate left'); }
        if ($('dfind')) this.renderDuel('idle');
      })
      .on('broadcast', { event: 'go' }, ({ payload }) => {
        if (payload && payload.mode) this.duelMode = payload.mode;
        this.search();
      })
      .on('broadcast', { event: 'bye' }, () => { this.clearParty(); if ($('dfind')) this.renderDuel('idle'); })
      .subscribe(st => { if (st === 'SUBSCRIBED' && this.duoCh) this.duoCh.track({ pid: me.id, name: me.username, at: Date.now() }); });
  },
  duoLeave() {
    if (this.duoCh) { try { this.duoCh.unsubscribe(); } catch (e) {} this.duoCh = null; }
    this.duoHost = false;
  },
  async loadMateCard(who) {
    const id = who || (this.mate && this.mate.id);
    if (!id || this.mateCardId === id) return;
    this.mateCardId = id;
    try {
      const [stats, profs] = await Promise.all([
        fetchStats([id]),
        fetch(SUPABASE.url + '/rest/v1/profiles?select=id,shown,banner,world&id=eq.' + id, { headers: headers() }).then(r => r.ok ? r.json() : [])
      ]);
      const pf = profs[0] || {};
      this.mateCard = { skin: pickSkin(stats[id], pf.banner || 'none', pf.world),
        badges: visibleBadges(earnedBanners(stats[id], false), pf.shown, pf.world) };
      if ($('dfind')) this.renderDuel('idle');
    } catch (e) {}
  },
  teamRow() {
    if ((this.duelTeam || 1) < 2) return '';
    if (this.mate) return '<div class="mate ok"><span class="k">YOUR TEAM</span><b>you and ' + esc(this.mate.name) +
      '</b><button class="small" id="mateoff">leave team</button></div>';
    // nothing else here: the empty seat holds the invite button, and an invite
    // in flight is the hologram in that seat
    return '';
  },
  ivStop() { if (this._ivT) { clearInterval(this._ivT); this._ivT = null; } this._ivEnd = 0; },
  // the seat opens again and you are told why
  inviteOver(why) {
    this.ivStop(); this.clearParty();
    if (why) toastMsg(why);
    if ($('dfind')) this.renderDuel('idle');
  },
  mateDeclined(p) {
    if (!this.mateAsked) return;
    if (p && p.pid && p.pid !== this.mateAsked.id) return;  // a stale no from an older invite
    this.inviteOver(this.mateAsked.name + ' said no thanks');
  },
  mateAccepted(id, name) {
    if (!this.mateAsked || this.mateAsked.id !== id) return;
    this.ivStop(); this.mate = { id: id, name: name }; this.mateAsked = null;
    if ($('dfind')) this.renderDuel('idle');
  },
  askMate(id, name) {
    // the column is a uuid, so the fallback has to be uuid-shaped, not merely unique
    this.party = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
          const r = Math.random() * 16 | 0;
          return (ch === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
        });
    this.mateAsked = { id: id, name: name };
    // 30 seconds to answer, counted down in the seat, then the invite lapses
    this.ivStop();
    this._ivEnd = Date.now() + 30000;
    this._ivT = setInterval(() => {
      if (!this.mateAsked || this.mate) return this.ivStop();
      const left = Math.ceil((this._ivEnd - Date.now()) / 1000);
      if (left <= 0) return this.inviteOver(this.mateAsked.name + ' did not answer');
      const s = $('ivsec'); if (s) s.textContent = left;
    }, 400);
    if (PREVIEW && String(id).indexOf('demo-') === 0) {
      const dm = DEMO_FRIENDS.filter(f => f.id === id)[0] || {};
      this.mateCardId = id; this.mateCard = { skin: null, badges: DEMO_BADGE };
      this.renderDuel('idle');
      if (dm.act === 'yes') setTimeout(() => this.mateAccepted(id, name), 2800);
      else if (dm.act === 'no') setTimeout(() => this.mateDeclined({ pid: id }), 2800);
      return;
    }
    this.loadMateCard(id);
    this.duoJoin(this.party, true);
    pingUser(id, 'teaminv', { party: this.party, pid: me.id });
    this.renderDuel('idle');
  },
  qmFns() {
    return (this.duelTeam || 1) > 1
      ? { match: 'quick_match2', poll: 'quick_poll2', cancel: 'quick_cancel2' }
      : { match: 'quick_match', poll: 'quick_poll', cancel: 'quick_cancel' };
  },
  // "any" has to become a number before anyone is queued, or two players could
  // sit in the same queue disagreeing about how long the round is
  async resolveMode() {
    if (this.duelMode) return this.duelMode;
    try {
      const r = await rpc('quick_pick', { p_team: this.duelTeam || 1 });
      const rows = r.ok ? await r.json() : [];
      const m = rows[0] && rows[0].mode;
      return (m === 10 || m === 20 || m === 30) ? m : 20;
    } catch (e) { return 20; }
  },
  async search() {
    const fn = this.qmFns();
    audioOn();  // still inside the click, or the browser will not unlock sound
    this.qmOff = false;
    this.renderDuel('searching');
    // "any" becomes a number here, before anyone is queued
    const mode = await this.resolveMode();
    if (this.qmOff) return;
    // whoever presses it takes both of you into the queue; the other half is told
    if (this.duoCh && this.mate) { try { this.duoCh.send({ type: 'broadcast', event: 'go', payload: { mode: mode } }); } catch (e) {} }
    try {
      const two = (this.duelTeam || 1) > 1;
      const res = await rpc(fn.match, two ? { p_mode: mode, p_party: this.party || null } : { p_mode: mode });
      if (this.qmOff) return;
      const rows = res.ok ? await res.json() : [];
      const row = rows[0] || {};
      // the last to arrive gets the code straight back and joins; the rest are told by the poll
      if (row.code) return this.startQuick(row.code, mode, !!row.host);
      this._queued = true;
      this.qmTick(mode);
    } catch (e) { this.renderDuel('idle', 'could not reach matchmaking'); }
  },
  qmTick(mode) {
    this._qmT = setTimeout(async () => {
      if (this.qmOff) return;
      try {
        const r = await rpc(this.qmFns().poll, {});
        const rows = r.ok ? await r.json() : [];
        const row = rows[0] || {};
        // 1v1's poll returns a bare code and the waiter always hosts; 2v2 names its host
        if (row.code) { this._queued = false; return this.startQuick(row.code, mode, row.host === undefined ? true : !!row.host); }
        // on "any" we parked at a guess. if someone is now waiting on another
        // time, move over to them rather than making them wait for a third player
        if (!this.duelMode && this._queued) {
          const want = await this.resolveMode();
          if (this.qmOff) return;
          if (want !== mode) return this.requeue(want);
        }
      } catch (e) {}
      this.qmTick(mode);
    }, 1500);
  },
  // leave the queue we guessed at and join the one that has someone in it
  async requeue(mode) {
    const fn = this.qmFns();
    try { await rpc(fn.cancel, {}); } catch (e) {}
    if (this.qmOff) return;
    try {
      const two = (this.duelTeam || 1) > 1;
      const res = await rpc(fn.match, two ? { p_mode: mode, p_party: this.party || null } : { p_mode: mode });
      if (this.qmOff) return;
      const rows = res.ok ? await res.json() : [];
      const row = rows[0] || {};
      if (row.code) { this._queued = false; return this.startQuick(row.code, mode, !!row.host); }
      this._queued = true;
      this.qmTick(mode);
    } catch (e) { this.qmTick(mode); }
  },
  qmStop() {
    this.qmOff = true; clearTimeout(this._qmT);
    if (this._queued) { this._queued = false; try { rpc(this.qmFns().cancel, {}); } catch (e) {} }
  },
  // one agreed host, so the four of them do not negotiate it
  startQuick(code, mode, isHost) {
    const n = this.duelTeam || 1;
    this.qmStop();
    this.duoLeave();  // the pair is in the match now; party stays so teams group right
    this.join(code, isHost);
    this.cfg = { format: 'shootout', mode: mode, teamSize: n, rounds: 3, quick: true };
  },

  invite(friendId) {
    const c = client(); if (!c || !this.code) return;
    const ch = c.channel(chan('inv-' + friendId));
    ch.subscribe(s => {
      if (s === 'SUBSCRIBED') {
        ch.send({ type: 'broadcast', event: 'invite', payload: { code: this.code, from: me.username } });
        setTimeout(() => { try { ch.unsubscribe(); } catch (e) {} }, 1500);
      }
    });
  },

  join(code, isHost) {
    const c = client(); if (!c) return;
    this.leave();
    this.code = code; this.host = isHost; this.joinedAt = Date.now(); this.phase = 'lobby'; this.ready = false; this.chat = []; this.advancing = false; this.bannerKey = '';
    this.wins = { A: 0, B: 0 }; this.history = []; this.round = 0; this.revealed = false;
    this.draft = '';
    // cfg was the one thing left carrying over. after a quick match its quick flag
    // stayed true, and lobby() opens with `if (this.cfg.quick) return renderDuel`,
    // so creating a lobby drew the duel screen instead: no code, wrong layout.
    // a joiner is sent the host's cfg by broadcast, and startQuick sets its own
    // immediately after this, so resetting here costs nothing either way.
    this.cfg = { format: 'shootout', mode: 20, teamSize: 1 };
    this.ch = c.channel(chan('lobby-' + code), { config: { presence: { key: me.id }, broadcast: { self: true } } });
    this.ch
      .on('presence', { event: 'sync' }, () => this.syncRoster())
      .on('broadcast', { event: 'cfg' }, ({ payload }) => { if (!this.host) { this.cfg = payload; this.syncRoster(); } })
      .on('broadcast', { event: 'chat' }, ({ payload }) => this.onChat(payload))
      .on('broadcast', { event: 'start' }, ({ payload }) => this.onStart(payload))
      .on('broadcast', { event: 'score' }, ({ payload }) => this.onScore(payload))
      .on('broadcast', { event: 'result' }, ({ payload }) => this.onResult(payload))
      .on('broadcast', { event: 'reveal' }, () => { this.revealed = true; this.renderDuel('found'); })
      .on('broadcast', { event: 'home' }, () => { this.phase = 'lobby'; this.ready = false; this.track(); this.lobby(); })
      .subscribe(async status => {
        if (status === 'SUBSCRIBED') { await this.track(); this.lobby(); }
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          show('<h1>Connection lost</h1><p>Could not reach the lobby server.</p><button class="ghost" id="bk">Back</button>');
          $('bk').onclick = () => this.menu();
        }
      });
  },
  _payload() { return { pid: me.id, name: me.username, at: this.joinedAt, host: this.host, ready: this.ready, party: this.party || null }; },
  track() {
    if (!this.ch) return;
    const now = Date.now(), gap = now - (this._trackAt || 0);
    clearTimeout(this._trackT);
    if (gap >= 250) { this._trackAt = now; return this.ch.track(this._payload()); }
    this._trackT = setTimeout(() => { if (!this.ch) return; this._trackAt = Date.now(); this.ch.track(this._payload()); }, 250 - gap);
  },
  setReady(v) { this.ready = v; this.track(); this.repaint(); },
  // a player who is losing could simply never ready and wait the other one out.
  // every client runs this clock itself, so it needs no host and no agreement.
  AUTO_READY: 20,
  startAutoReady() {
    this.clearAuto();
    this._autoLeft = this.AUTO_READY;
    const tick = () => {
      if (this.phase !== 'between') return this.clearAuto();
      const el = $('autordy');
      if (this.ready) { if (el) el.textContent = ''; return this.clearAuto(); }
      if (this._autoLeft <= 0) { this.clearAuto(); return this.setReady(true); }
      if (el) {
        el.textContent = 'auto ready in ' + this._autoLeft + 's';
        el.classList.toggle('soon', this._autoLeft <= 5);
      }
      this._autoLeft--;
    };
    tick();
    this._autoT = setInterval(tick, 1000);
  },
  clearAuto() { clearInterval(this._autoT); this._autoT = null; },

  syncRoster() {
    if (!this.ch) return;
    const st = this.ch.presenceState(), list = [];
    Object.keys(st).forEach(k => { const m = st[k][0]; if (m && m.pid) list.push(m); });
    list.sort((a, b) => a.at - b.at || (a.pid < b.pid ? -1 : 1));
    // a real player takes their seat back off the AI, oldest bot kept
    if (this.host && (this.cfg.bots || []).length) {
      const over = (list.length + this.cfg.bots.length) - this.need();
      if (over > 0) {
        this.cfg.bots.splice(this.cfg.bots.length - over, over);
        try { this.ch.send({ type: 'broadcast', event: 'cfg', payload: this.cfg }); } catch (e) {}
      }
    }
    // seats the AI holds live in the host's config, so every client builds the same
    // roster and works out the same teams without another broadcast
    this.roster = list.concat(this.cfg.bots || []);
    const i = list.findIndex(p => p.pid === me.id);
    this.myTeam = i < 0 ? 'A' : this.teamOf(i);
    this.repaint();
    this.loadRosterBanners();
    // this.ready is checked as well as the roster: onResult clears it locally but the
    // presence write is debounced, so for a moment the state still reads everyone-ready
    // from the round just gone, and without this a round (or a rematch) fires itself.
    if (this.host && this.phase === 'between' && !this.advancing && this.ready && this.allReady()) {
      this.advancing = true; this.round++; this.nextRound();
    }
    // everybody wanted another one: startMatch resets the series and deals round one
    if (this.host && this.phase === 'done' && !this.advancing && this.ready && this.allReady()) {
      this.advancing = true; this.startMatch();
    }
    // a quick match has no lobby to sit in. both sides ready up blind, then the
    // opponent is uncovered and the match starts a beat later, so nobody can size
    // up a world #1 and quit before a ball is bowled.
    if (this.cfg.quick && this.host && this.phase === 'lobby' && !this.advancing && this.allReady()) {
      this.advancing = true;
      this.ch.send({ type: 'broadcast', event: 'reveal', payload: {} });
      setTimeout(() => { if (this.phase === 'lobby') this.startMatch(); }, REVEAL_MS);
    }
  },
  // a pair is one unit and goes on one side. every client runs this over the same
  // roster in the same order, so the answer matches everywhere without a broadcast.
  teams() {
    const seen = {}, units = [], out = {};
    this.roster.forEach(p => {
      const k = p.party || ('s' + p.pid);
      if (seen[k] === undefined) { seen[k] = units.length; units.push([]); }
      units[seen[k]].push(p.pid);
    });
    const cap = { A: this.duelTeam || 1, B: this.duelTeam || 1 };
    units.forEach(u => {
      const side = cap.A >= u.length ? 'A' : 'B';
      u.forEach(pid => { out[pid] = side; cap[side]--; });
    });
    return out;
  },
  teamOf(i) {
    const p = this.roster[i];
    const fallback = i % 2 === 0 ? 'A' : 'B';
    if (!p) return fallback;
    return this.teams()[p.pid] || fallback;
  },
  teamMembers(t) { return this.roster.filter((p, i) => this.teamOf(i) === t); },
  need() { return this.cfg.teamSize * 2; },
  // filling seats with AI is the one thing the preview has that the live game does not.
  // the bots are the practice bots: same rates, same scoring, seated in a real lobby
  // on a real channel, so every screen after this is the live code path.
  aiNames: ['NOVA', 'VOLT', 'ECHO', 'RIVAL', 'NEMESIS'],
  hasAI() { return !!(this.ch && this.cfg && (this.cfg.bots || []).length); },
  aiFill() {
    if (!this.host) return;
    const diff = this.aiDiff || 'normal';
    const real = this.roster.filter(p => !p.ai).length;
    const want = Math.max(0, this.need() - real);
    const bots = (this.cfg.bots || []).slice(0, want);
    for (let i = bots.length; i < want; i++) {
      bots.push({ pid: 'ai-' + (i + 1), name: this.aiNames[i % this.aiNames.length],
        at: 9e12 + i, host: false, ready: true, ai: true, diff: diff });
    }
    bots.forEach(b => b.diff = diff);
    this.cfg.bots = bots; this.pushCfg();
  },
  aiClear() { if (!this.host) return; this.cfg.bots = []; this.pushCfg(); },
  // my own seat answers from the click that just happened, not from my presence write,
  // which is debounced: otherwise spamming ready could start a match I had just backed out of
  allReady() { return this.roster.length >= this.need() && this.roster.every(p => p.pid === me.id ? this.ready : p.ready); },
  // everything that changes the shape of the lobby, so repaint knows a patch will do
  seatKey() {
    return [this.cfg.quick ? 'q' : 'l', this.revealed ? 'r' : '-', this.host ? 'h' : '-',
      this.cfg.teamSize, this.cfg.format, this.cfg.mode, this.roster.map(p => p.pid).join('|')].join(':');
  },
  // only who is ready has moved: patch that in place. re-running show() for it rebuilt the
  // chat and restarted every banner animation on screen, which is what made spamming the
  // ready button look broken, and the chip on my own card read back from stale presence.
  paintSeats() {
    this.roster.forEach(p => {
      const el = document.querySelector('.slot[data-seat="' + p.pid + '"] .rdy');
      if (!el) return;
      const r = p.pid === me.id ? this.ready : !!p.ready;
      el.className = 'rdy ' + (r ? 'y' : 'n');
      el.textContent = r ? 'READY' : 'not ready';
    });
    const b = $('rdy');
    if (b) { b.classList.toggle('on', this.ready); b.textContent = this.ready ? '\u2713 Ready' : 'Ready up'; }
    const f = $('fstat'); if (f) f.textContent = this.fstat();
    const s = $('startm');
    if (s) {
      const have = this.roster.length, need = this.need(), all = this.allReady();
      s.disabled = !all;
      s.textContent = have < need ? 'Waiting (' + have + '/' + need + ')' : all ? 'Start match' : 'Waiting for ready';
    }
  },
  repaint() {
    if (this.phase === 'lobby') {
      if ($('rdy') && this._seatKey === this.seatKey()) return this.paintSeats();
      return this.lobby();
    }
    if (this.phase !== 'between' && this.phase !== 'done') return;
    // the reveal for THIS round is already up: refresh the ready row in place, or it restarts.
    // keyed on the round, so a new round always rebuilds and never inherits the last one.
    if ((this.phase === 'between' || this.phase === 'done') && $('rdyrow') && this._shownRound === this.round) return this.paintReady();
    this.resultScreen();
  },
  paintReady() {
    const row = $('rdyrow');
    if (row) row.innerHTML = this.roster.map(r => '<span class="rdy ' + (r.ready ? 'y' : 'n') + '">' + esc(r.name) + (r.ready ? ' \u2713' : '') + '</span>').join(' ');
    const b = $('rdy');
    if (b) {
      b.classList.toggle('on', this.ready);
      const done = this.phase === 'done';
      b.textContent = this.ready ? (done ? '\u2713 Rematch' : '\u2713 Ready') : (done ? 'Rematch' : 'Ready for next round');
    }
  },

  onChat(p) {
    if (!p) return;
    this.chat.push(p); if (this.chat.length > 60) this.chat.shift();
    const log = $('chatlog');
    if (log) { log.innerHTML = this.chatLines(); log.scrollTop = log.scrollHeight; }
    else this.repaint();
  },
  chatLines() {
    if (!this.chat.length) return '<div class="empty">no messages yet</div>';
    return this.chat.map(m => m.sys
      ? '<div class="m sys">' + esc(m.text) + '</div>'
      : '<div class="m"><b>' + esc(m.name) + '</b> ' + esc(m.text) + '</div>').join('');
  },
  CHAT_HTML() {
    return '<div class="chat"><h4>LOBBY CHAT</h4><div class="log" id="chatlog">' + this.chatLines() + '</div>' +
      '<form id="chatform"><input id="chatin" maxlength="160" placeholder="say something\u2026" autocomplete="off"><button type="submit">send</button></form></div>';
  },
  draft: '',
  bindChat() {
    const f = $('chatform'); if (!f) return;
    const i = $('chatin');
    // the draft is kept on MP rather than in the input. any presence change
    // re-renders the lobby, which used to take whatever was half-typed with it.
    if (i) {
      i.value = this.draft || '';
      i.oninput = () => { this.draft = i.value; };
      if (this.draft) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
    }
    f.onsubmit = e => {
      e.preventDefault();
      const t = (i.value || '').trim();
      if (!t) return;
      i.value = ''; this.draft = '';
      this.ch.send({ type: 'broadcast', event: 'chat', payload: { name: me.username, text: t.slice(0, 160) } });
    };
    const log = $('chatlog'); if (log) log.scrollTop = log.scrollHeight;
  },

  banners: {},
  async loadRosterBanners() {
    if (PRACTICE) return;  // bot ids are not profiles; practice dresses its own roster
    const ids = this.roster.filter(p => !p.ai).map(p => p.pid);
    if (!ids.length) return;
    const key = ids.slice().sort().join(',');
    if (this.bannerKey === key) return;
    this.bannerKey = key;
    try {
      const [stats, profs] = await Promise.all([
        fetchStats(ids),
        fetch(SUPABASE.url + '/rest/v1/profiles?select=id,shown,banner,world&id=in.(' + ids.join(',') + ')', { headers: headers() }).then(r => r.ok ? r.json() : [])
      ]);
      const shownBy = {}, wearing = {};
      const worldBy = {};
      profs.forEach(p => { shownBy[p.id] = p.shown; wearing[p.id] = p.banner || 'none'; worldBy[p.id] = p.world; });
      const out = {}, skins = {};
      ids.forEach(id => { out[id] = visibleBadges(earnedBanners(stats[id], id === me.id), shownBy[id], worldBy[id]); skins[id] = pickSkin(stats[id], wearing[id], worldBy[id]); });
      this.banners = out; this.skins = skins;
      if (this.phase === 'lobby') this.lobby();
    } catch (e) {}
  },
  slotHTML(t, n) {
    const mem = this.teamMembers(t); let h = '';
    for (let i = 0; i < n; i++) {
      const p = mem[i];
      h += p
        ? (p.ai
          ? playerCardHTML(p.name, null, AI_BADGE, false, true, p.pid)
          : playerCardHTML(p.name, (this.skins || {})[p.pid], (this.banners || {})[p.pid], p.pid === me.id, p.pid === me.id ? this.ready : !!p.ready, p.pid))
        : '<div class="slot empty">waiting for a player\u2026</div>';
    }
    return h;
  },

  lobby() {
    this.phase = 'lobby'; $('mpbar').style.display = 'none'; running = false;
    if (this.cfg.quick) return this.renderDuel('found');
    const need = this.need(), have = this.roster.length;
    // the lobby is where you wait, so you are probably looking elsewhere when they arrive
    if (this._rn !== undefined && have > this._rn) sfxJoin();
    this._rn = have;
    const fmt = (id, label) => '<button class="ghost fmtbtn' + (this.cfg.format === id ? ' on' : '') + '" data-fmt="' + id + '"' + (this.host ? '' : ' disabled') + '>' + label + '</button>';
    const sz = (n, label) => '<button class="ghost fmtbtn' + (this.cfg.teamSize === n ? ' on' : '') + '" data-sz="' + n + '"' + (this.host ? '' : ' disabled') + '>' + label + '</button>';
    show('<h2>Lobby</h2><div class="code">' + esc(this.code) + '</div>' +
      '<div class="cols"><div class="colmain">' +
        '<div class="roster"><div class="team a"><h3>TEAM A</h3>' + this.slotHTML('A', this.cfg.teamSize) + '</div>' +
        '<div class="team b"><h3>TEAM B</h3>' + this.slotHTML('B', this.cfg.teamSize) + '</div></div>' +
        '<div class="row">' + sz(1, '1v1') + sz(2, '2v2') + '</div>' +
        '<div class="row">' + fmt('shootout', 'Shootout \u00b7 best of 5') + fmt('triathlon', '10/20/30 \u00b7 best of 3') + '</div>' +
        (this.cfg.format === 'shootout' ? '<div class="row">' + [10, 20, 30].map(m => '<button class="ghost fmtbtn' + (this.cfg.mode === m ? ' on' : '') + '" data-mode="' + m + '"' + (this.host ? '' : ' disabled') + '>' + m + 's</button>').join('') + '</div>' : '<p class="tag">one round each at 10s, 20s and 30s</p>') +
        (PREVIEW && this.host ? '<div class="row airow">' +
          '<button class="ghost fmtbtn" id="aifill">\uD83E\uDD16 Fill seats with AI</button>' +
          (this.hasAI() ? '<button class="ghost fmtbtn" id="aiclr">Clear AI</button>' : '') +
          ['easy', 'normal', 'hard'].map(d => '<button class="ghost fmtbtn' +
            ((this.aiDiff || 'normal') === d ? ' on' : '') + '" data-aid="' + d + '">' + d + '</button>').join('') +
          '</div><div class="empty">preview only \u00b7 a match with an AI in it is never saved</div>' : '') +
        '<div class="row"><button class="ghost readybtn' + (this.ready ? ' on' : '') + '" id="rdy">' + (this.ready ? '\u2713 Ready' : 'Ready up') + '</button>' +
        (this.host ? '<button class="primary" id="startm"' + (this.allReady() ? '' : ' disabled') + '>' + (have < need ? 'Waiting (' + have + '/' + need + ')' : this.allReady() ? 'Start match' : 'Waiting for ready') + '</button>' : '') + '</div>' +
        (this.host ? '' : '<div class="waiting">' + have + '/' + need + ' in \u00b7 host starts when everyone is ready</div>') +
        '<div class="keyhint"><kbd>R</kbd> ready up</div>' +
        '<button class="ghost" id="bk">Leave</button>' +
      '</div><div class="colside">' + this.CHAT_HTML() + FRIENDS_HTML(true) + '</div></div>', true);
    this._seatKey = this.seatKey();
    $('bk').onclick = () => this.menu();
    $('rdy').onclick = () => this.setReady(!this.ready);
    if (this.host) {
      document.querySelectorAll('[data-fmt]').forEach(b => b.onclick = () => { this.cfg.format = b.dataset.fmt; this.pushCfg(); });
      document.querySelectorAll('[data-sz]').forEach(b => b.onclick = () => {
        this.cfg.teamSize = +b.dataset.sz;
        if (this.hasAI()) this.aiFill(); else this.pushCfg();
      });
      const af = $('aifill'); if (af) af.onclick = () => this.aiFill();
      const ac = $('aiclr'); if (ac) ac.onclick = () => this.aiClear();
      document.querySelectorAll('[data-aid]').forEach(b => b.onclick = () => {
        this.aiDiff = b.dataset.aid;
        if (this.hasAI()) this.aiFill(); else this.lobby();
      });
      document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { this.cfg.mode = +b.dataset.mode; this.pushCfg(); });
      const s = $('startm'); if (s) s.onclick = () => this.startMatch();
    }
    this.bindChat(); bindFriends(true);
  },
  pushCfg() { this.ch.send({ type: 'broadcast', event: 'cfg', payload: this.cfg }); this.syncRoster(); },

  roundMode(r) { return this.cfg.format === 'triathlon' ? [10, 20, 30][r] : this.cfg.mode; },
  totalRounds() { return this.cfg.format === 'triathlon' ? 3 : (this.cfg.rounds || 5); },

  startMatch() { this.round = 0; this.wins = { A: 0, B: 0 }; this.history = []; this.nextRound(); },
  nextRound() {
    this.roundScores = {};
    this.ch.send({ type: 'broadcast', event: 'start', payload: { round: this.round, mode: this.roundMode(this.round), seed: (Math.random() * 1e9) | 0, wins: this.wins, history: this.history } });
  },
  onStart(p) {
    this.advancing = false;
    this.clearAuto();
    this.phase = 'countdown'; this.round = p.round; this.wins = p.wins || { A: 0, B: 0 }; this.history = p.history || [];
    this.roundScores = {}; this.ready = false; this.track();
    // the host plays the bots. they hand a score in around the time the round ends,
    // spread a little so four of them do not land on the same millisecond
    if (this.host && this.hasAI()) {
      const rd = p.round;
      this.cfg.bots.forEach((b, i) => setTimeout(() => {
        if (this.round !== rd || this.phase === 'lobby' || this.phase === 'none') return;
        this.onScore({ round: rd, pid: b.pid, score: botScore(p.mode, b.diff) });
      }, 3200 + p.mode * 1000 + 260 * i + Math.random() * 600));
    }
    setMode(p.mode); this.bar(); audioOn();
    let n = 3;
    const tick = () => {
      if (this.phase !== 'countdown') return;
      if (n > 0) {
        show('<div id="count">' + n + '</div><p>Round ' + (this.round + 1) + ' of ' + this.totalRounds() + ' \u00b7 ' + p.mode + 's</p>');
        beep(440 + (3 - n) * 60, .12, 'triangle', .09); n--; setTimeout(tick, 1000);
      } else {
        beep(880, .25, 'triangle', .12); this.phase = 'playing';
        startRun({ seed: p.seed, autoStart: true, onEnd: sc => this.submit(p.round, sc) });
      }
    };
    tick();
  },
  submit(round, sc) {
    show('<h2>' + sc + ' tiles</h2><div class="waiting">waiting for the others\u2026</div>');
    this.ch.send({ type: 'broadcast', event: 'score', payload: { round, pid: me.id, score: sc } });
  },
  onScore(p) {
    if (p.round !== this.round) return;
    this.roundScores[p.pid] = p.score;
    if (this.host && Object.keys(this.roundScores).length >= this.need()) this.tally();
  },
  tally() {
    const avg = t => { const m = this.teamMembers(t), v = m.map(x => this.roundScores[x.pid] || 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
    const A = avg('A'), B = avg('B');
    const winner = A > B ? 'A' : B > A ? 'B' : 'tie';
    if (winner !== 'tie') this.wins[winner]++;
    this.history.push(winner);
    const need = Math.floor(this.totalRounds() / 2) + 1;
    const done = this.wins.A >= need || this.wins.B >= need || this.round + 1 >= this.totalRounds();
    this.ch.send({ type: 'broadcast', event: 'result', payload: { round: this.round, A, B, winner, wins: this.wins, history: this.history, done, scores: this.roundScores, roster: this.roster.map((p, i) => ({ pid: p.pid, name: p.name, team: this.teamOf(i) })) } });
  },
  onResult(p) {
    this.wins = p.wins; this.history = p.history; this.lastResult = p;
    this.phase = p.done ? 'done' : 'between';
    this.ready = false; this.track(); this.bar(); this.resultScreen();
  },
  resultScreen() {
    const p = this.lastResult; if (!p) return;
    this._shownRound = this.round;
    const mine = this.myTeam, won = p.winner === mine, tie = p.winner === 'tie';
    const names = p.roster || [];
    const line = t => names.filter(n => n.team === t).map(n => esc(n.name) + ' <b>' + (p.scores[n.pid] | 0) + '</b>').join('<br>');
    const dec = this.cfg.teamSize > 1 ? 1 : 0;
    const pips = this.history.map(h => '<div class="pip ' + (h === 'tie' ? 'tie' : h.toLowerCase()) + '"></div>').join('') +
      Array(Math.max(0, this.totalRounds() - this.history.length)).fill('<div class="pip"></div>').join('');
    const readyList = this.roster.map(r => '<span class="rdy ' + (r.ready ? 'y' : 'n') + '">' + esc(r.name) + (r.ready ? ' \u2713' : '') + '</span>').join(' ');
    {
      // your side counts up first, player by player, then theirs, then the verdict.
      // every step is a delay handed to the css, so there is no timer to cancel.
      const team = this.cfg.teamSize > 1;
      const members = t => names.filter(n => n.team === t);
      const head = t => team ? 'TEAM ' + t : ((members(t)[0] || {}).name || ('TEAM ' + t));
      // one line per player, then the pause while they fold into the average
      const STEP = team ? .22 : 0, AFTER = team ? .82 : .90;
      const at = {};
      let t = .20;
      [mine, mine === 'A' ? 'B' : 'A'].forEach(side => {
        const m = { rows: [] };
        if (team) { members(side).forEach(() => { m.rows.push(t); t += STEP; }); }
        m.sum = t; t += AFTER;
        at[side] = m;
      });
      const vd = t.toFixed(2);
      const panel = side => {
        const m = at[side];
        const rows = team ? members(side).map((n, i) => '<div class="rrow" style="--d:' + m.rows[i].toFixed(2) + 's">' +
          '<span>' + esc(n.name) + '</span><b>' + (p.scores[n.pid] | 0) + '</b></div>').join('') : '';
        return '<div class="rteam r' + side.toLowerCase() + (side === mine ? ' ct-own' : ' ct-rival') + (p.winner === 'tie' ? '' : side === p.winner ? ' wins' : ' lose') +
          '" style="--vd:' + vd + 's;--md:' + m.sum.toFixed(2) + 's">' +
          '<h3 style="--d:.05s">' + esc(head(side)) + '</h3><div class="ct-side-label">' + (side === mine ? (team ? 'YOUR TEAM' : 'YOUR SCORE') : (team ? 'OPPOSING TEAM' : 'OPPONENT SCORE')) + '</div>' + rows +
          '<div class="rmerge' + (team ? ' sum' : '') + '" style="--d:' + m.sum.toFixed(2) + 's">' +
          '<div class="ravg">' + p[side].toFixed(dec) + '</div>' +
          '<div class="rlab">' + (team ? 'average' : 'tiles') + '</div></div></div>';
      };
      // the last round is still a round: it gets the same reveal, and the match result
      // lands after it rather than replacing it
      const champ = this.wins.A > this.wins.B ? 'A' : this.wins.B > this.wins.A ? 'B' : 'tie';
      const series = '<div class="pips">' + pips + '</div>' +
        '<p class="seriesline">Series <b style="color:var(--acc)">' + this.wins.A + '</b>' +
        '<i>\u2013</i><b style="color:#ffa657">' + this.wins.B + '</b></p>';
      const ctl = p.done
        ? series +
          '<p class="tag">' + (this.cfg.format === 'triathlon' ? 'best of 3 \u00b7 10s, 20s, 30s' : 'best of ' + this.totalRounds() + ' \u00b7 ' + this.cfg.mode + 's') +
            (this.cfg.teamSize > 1 ? ' \u00b7 2v2, team average' : '') + '</p>' +
          '<div class="row" id="rdyrow">' + readyList + '</div>' +
          '<div class="row"><button class="ghost readybtn' + (this.ready ? ' on' : '') + '" id="rdy">' + (this.ready ? '\u2713 Rematch' : 'Rematch') + '</button>' +
            (this.host && !this.cfg.quick ? '<button class="ghost" id="again">Back to lobby</button>' : '') +
            '<button class="ghost" id="bk">Leave</button></div>' +
          '<div class="waiting">' + (this.need() > 2 ? 'all four' : 'both players') + ' have to want one</div>' +
          '<div class="keyhint"><kbd>R</kbd> rematch</div>'
        : series +
          '<div class="row" id="rdyrow">' + readyList + '</div>' +
          '<div class="row"><button class="ghost readybtn' + (this.ready ? ' on' : '') + '" id="rdy">' + (this.ready ? '\u2713 Ready' : 'Ready for next round') + '</button></div>' +
          '<div class="waiting">next round starts when everyone is ready</div>' +
          '<div class="autordy" id="autordy"></div>' +
          '<div class="keyhint"><kbd>R</kbd> ready up</div>';
      // your team on the left, so the reveal reads left to right in the order it plays
      show('<h2 class="rhead">Round ' + (this.round + 1) + (p.done ? ' \u00b7 final' : '') + '</h2>' +
        '<div class="cols"><div class="colmain">' +
        '<div class="reveal pvw ct-reveal">' + panel(mine) + '<div class="rvs">VS</div>' + panel(mine === 'A' ? 'B' : 'A') + '</div>' +
        '<div class="verdict' + (tie ? ' tie' : won ? ' good' : ' bad') + '" style="--vd:' + vd + 's">' +
          (tie ? 'Round tied' : won ? 'ROUND WON' : 'ROUND LOST') + '</div>' +
        (p.done ? '<div class="matchend ' + (champ === 'tie' ? 'tie' : champ === mine ? 'good' : 'bad') + '" style="--vd:' + vd + 's">' +
          (champ === 'tie' ? 'Match drawn' : champ === mine ? 'You win!' : 'You lose') + '</div>' : '') +
        '<div class="revealctl' + (p.done ? ' late' : '') + '" style="--vd:' + vd + 's">' + ctl +
        '</div></div><div class="colside">' + this.CHAT_HTML() + '</div></div>', true);
      $('rdy').onclick = () => this.setReady(!this.ready);
      // each score lands with a thump, timed to the frame the number stops moving
      audioOn();
      const revealEl = msg.querySelector('.ct-reveal');
      const stillRevealing = () => revealEl && revealEl.isConnected && this.lastResult === p;
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reducedMotion) [at[mine].sum, at[mine === 'A' ? 'B' : 'A'].sum].forEach(d => setTimeout(() => { if (stillRevealing()) sfxCrash(); }, d * 1000 + 260));
      // the result lands on a delay, so the reward lands with it rather than before it
      if (p.done && champ === mine) {
        setTimeout(() => { if (!stillRevealing()) return; audioOn(); sfxWin(); if (!reducedMotion) celebrate(); }, reducedMotion ? 0 : (+vd + .35) * 1000);
      }
      if (!p.done) this.startAutoReady();
      if (p.done) {
        const ag = $('again');
        if (ag) ag.onclick = () => { this.ch.send({ type: 'broadcast', event: 'home', payload: {} }); };
        $('bk').onclick = () => this.menu();
      }
      this.bindChat();
    }
  },
  bar() {
    const b = $('mpbar'); b.style.display = 'block';
    b.innerHTML = 'Round <b>' + (this.round + 1) + '/' + this.totalRounds() + '</b> \u00b7 series <b style="color:var(--acc)">' + this.wins.A + '</b>\u2013<b style="color:#ffa657">' + this.wins.B + '</b> \u00b7 you are <b>Team ' + this.myTeam + '</b> \u00b7 lobby <b>' + esc(this.code) + '</b>';
  }
};

/* ---------- input ---------- */
/* ---------- tutorial ---------- */
// a minute's walk through the game for somebody who has never seen it. it drives the
// real field, the real keys, the real freeze and the real reveal, so what you learn is
// the game itself; only the board and the opponent are invented. it records nothing.
const TUT = {
  wait: -1, lit: 0, solo: 0, was: 30, ready: false, back: '', BOT: 'TILEBOT',
  start(back) { TUTOR = true; musicStop(0.25); this.back = back || ''; this.lit = 0; this.solo = 0; this.ready = false; this.was = DURATION; this.intro(); },
  stop() {
    TUTOR = false; this.wait = -1; running = false; onRoundEnd = null;
    this.hot(-1); $('hud').classList.remove('tut');
    ls.set('codeTilesTut', '1');
    if (DURATION !== this.was) setMode(this.was);
    // back where it was launched from: the practice menu is not the home screen
    if (this.back === 'practice' || PRACTICE) return practiceMenu();
    home();
  },
  card(top, body, btn, fn) {
    show(top + body + '<div class="row"><button class="primary" id="tnext">' + btn + '</button></div>', true);
    $('tnext').onclick = fn;
  },
  // big words over the board itself: the overlay goes transparent and lets clicks through
  say(big, sub) {
    show('<div class="bigsay">' + big + '</div>' + (sub ? '<div class="subsay">' + sub + '</div>' : ''));
    msg.className = 'say';
  },
  hot(i) { document.querySelectorAll('#pad button').forEach((b, k) => b.classList.toggle('hot', k === i)); },
  intro() {
    this.card('<p class="tag">about a minute</p><h1>Quick tutorial</h1>',
      '<p>The keys, one run, then a 1v1. None of it counts.</p>', 'Start', () => this.keys());
  },

  // ---- the keys, on the real board. one tile per lane, and the lowest is outlined by
  // the game's own renderer, so what is learnt here is what will be looked at in a run.
  keys() {
    this.lit = 0; this.wait = 0;
    running = false; started = false; freeze = 0; offset = 0; wrongLane = -1;
    waitForFirstKey = false; tiles = [0, 1, 2]; score = 0;
    resize(); hud(); draw(); field.focus();
    this.askKey();
  },
  askKey() {
    this.hot(this.lit);
    this.say('Press <kbd>' + esc(keyLabel(BINDS[this.lit]).toUpperCase()) + '</kbd>', 'the outlined tile');
  },
  // the run loop is not turning, so the tile's slide needs a few frames of its own
  slide() {
    this._t = performance.now();
    if (this._anim) return;
    this._anim = true;
    const step = () => {
      if (!TUTOR) { this._anim = false; return; }
      const now = performance.now(), dt = Math.min((now - this._t) / 1000, .05);
      this._t = now;
      offset = Math.max(0, offset - SLIDE_SPEED * dt);
      draw();
      if (offset > 0) requestAnimationFrame(step); else this._anim = false;
    };
    requestAnimationFrame(step);
  },
  onKey(i) {
    if (this.lit >= 3) return;
    if (i !== this.lit) return beep(110, .14, 'sawtooth', .05);
    sfxHit(i); this.lit++;
    tiles.shift(); offset += TILE_H; this.slide();
    if (this.lit < 3) return this.askKey();
    this.wait = -1; this.hot(-1);
    this.say('That is the three', 'you can change these keys in settings later');
    setTimeout(() => { if (TUTOR) this.frozen(); }, 1900);
  },
  // the freeze is shown rather than described: the real overlay, on the real board
  frozen() {
    tiles = [1, 0, 2]; offset = 0; wrongLane = 2; freeze = 2.9;
    this.say('Wrong key, <span class="ice">frozen</span>', 'so aim — do not hammer');
    beep(110, .3, 'sawtooth', .1);
    this._t = performance.now();
    const step = () => {
      if (!TUTOR) return;
      const now = performance.now(), dt = Math.min((now - this._t) / 1000, .05);
      this._t = now;
      freeze -= dt;
      if (freeze > 0) { draw(); return requestAnimationFrame(step); }
      freeze = 0; wrongLane = -1; draw();
      this.go();
    };
    requestAnimationFrame(step);
  },
  // the prompt sits over the board while the clock is still waiting, and takes itself
  // away the moment the first tile goes down. no screen in between to read and dismiss.
  go() {
    setMode(10); $('hud').classList.add('tut');
    startRun({ onEnd: s => { $('hud').classList.remove('tut'); this.solo = s; this.board(); } });
    this.say('Hit as many tiles as you can', '10 seconds');
    const watch = () => {
      if (!TUTOR) return;
      if (started || !running) { msg.style.display = 'none'; msg.className = ''; escHint(false); return; }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  },

  // ---- where a score lands. the names are built around theirs, so there is always
  // somebody above to climb past, which is the whole point of showing it.
  board() {
    const s = this.solo, up = n => Math.max(0, s + n);
    const rows = [['BRACKETBOB', up(12)], ['NOVAK', up(7)], ['MILO', up(3)],
      [me ? me.username : 'YOU', s, 1], ['SPARK', up(-2)], ['PENNY', up(-5)], ['DAN', up(-9)]]
      .map((r, i) => '<div class="tlbr' + (r[2] ? ' me' : '') + '"><span class="rk">' + (i + 1) + '</span>' +
        '<span class="nm">' + esc(r[0]) + '</span><b>' + r[1] + '</b></div>').join('');
    show('<div class="bigsay">' + s + ' tile' + (s === 1 ? '' : 's') + '</div>' +
      '<div class="subsay">every run goes on the board · example</div>' +
      '<div class="tlb">' + rows + '</div>' +
      '<div class="subsay">practice your way to the top · scores and wins earn badges for your card</div>' +
      '<div class="row"><button class="primary" id="tnext">Now a 1v1</button></div>', true);
    $('tnext').onclick = () => this.find();
  },

  // ---- a scripted single round ----
  myCard(ready) {
    return playerCardHTML(me ? me.username : 'YOU', pickSkin(myStats, myBanner, myWorld),
      visibleBadges(earnedBanners(myStats, true), myShown, myWorld), true, ready);
  },
  sides(veil, meReady, botReady) {
    const them = veil
      ? '<div class="slot filled veiled"><div class="nm"><span>?</span></div>' +
        '<div class="bns"><span class="bn">revealed when you are both ready</span></div></div>'
      : '<div class="revealin">' + playerCardHTML(this.BOT, null, [{ label: 'tutorial bot 🤖' }], false, botReady) + '</div>';
    return '<div class="duel"><div class="dside">' + this.myCard(meReady) + '</div>' +
      '<div class="vs">VS</div><div class="dside">' + them + '</div></div>';
  },
  find() {
    show('<h1>1v1</h1><p class="tag">tutorial · one round · 20s</p>' +
      '<div class="duel"><div class="dside">' + this.myCard(null) + '</div><div class="vs">VS</div>' +
      '<div class="dside"><div class="slot empty searching">searching…</div></div></div>' +
      '<div class="waiting">normally a real player from the queue</div>', true);
    setTimeout(() => { if (TUTOR) this.found(); }, 1700);
  },
  found() { this.ready = false; sfxFound(); this.paintDuel(); },
  paintDuel() {
    show('<div class="foundbar"><b>OPPONENT FOUND</b><span>' +
      (this.ready ? 'waiting for your opponent…' : 'ready up to play') + '</span></div>' +
      '<p class="tag">tutorial · one round · 20s</p>' + this.sides(true, this.ready, false) +
      '<div class="row"><button class="ghost readybtn' + (this.ready ? ' on' : '') + '" id="tnext">' +
      (this.ready ? '✓ Ready' : 'Ready up') + '</button></div>' +
      '<div class="keyhint"><kbd>R</kbd> ready up</div>', true);
    $('tnext').onclick = () => this.setReady();
  },
  setReady() {
    if (this.ready) return;
    this.ready = true; this.paintDuel();
    setTimeout(() => { if (TUTOR) this.reveal(); }, 950);
  },
  reveal() {
    show('<div class="foundbar"><b>OPPONENT FOUND</b><span>starting…</span></div>' +
      '<p class="tag">tutorial · one round · 20s</p>' + this.sides(false, true, true), true);
    setTimeout(() => { if (TUTOR) this.count(); }, 1500);
  },
  count() {
    setMode(20);
    let n = 3;
    const tick = () => {
      if (!TUTOR) return;
      if (n > 0) {
        show('<div id="count">' + n + '</div><p>Tutorial round · 20s</p>');
        beep(440 + (3 - n) * 60, .12, 'triangle', .09); n--; return setTimeout(tick, 1000);
      }
      beep(880, .25, 'triangle', .12);
      $('hud').classList.add('tut');
      startRun({ autoStart: true, onEnd: s => { $('hud').classList.remove('tut'); this.result(s); } });
    };
    tick();
  },
  // the bot lands a few behind: losing your first duel to a tutorial teaches nothing.
  // at nought there is nowhere lower to put it, so that one is honestly a draw.
  result(s) {
    const bot = Math.max(0, s - (2 + Math.floor(Math.random() * 3)));
    const drew = s === bot;
    const panel = (cls, name, n, d, win) =>
      '<div class="rteam ' + cls + (drew ? '' : win ? ' wins' : ' lose') + '" style="--vd:1.55s;--md:' + d + 's">' +
      '<h3 style="--d:.05s">' + esc(name) + '</h3><div class="rmerge" style="--d:' + d + 's">' +
      '<div class="ravg">' + n + '</div><div class="rlab">tiles</div></div></div>';
    show('<h2 class="rhead">Tutorial round</h2>' +
      '<div class="reveal">' + panel('ra', me ? me.username : 'YOU', s, .15, true) +
      '<div class="rvs">VS</div>' + panel('rb', this.BOT, bot, .85, false) + '</div>' +
      '<div class="verdict ' + (drew ? 'tie' : 'good') + '" style="--vd:1.55s">' +
      (drew ? 'Round tied' : 'You take it') + '</div>' +
      '<div class="matchend ' + (drew ? 'tie' : 'good') + '" style="--vd:1.55s">' +
      (drew ? 'Nothing in it' : 'You win!') + '</div>' +
      '<div class="revealctl late" style="--vd:1.55s">' +
      '<p>A real 1v1 is best of three, with a ready-up between rounds.</p>' +
      '<div class="row"><button class="primary" id="tnext">Finish</button></div></div>', true);
    $('tnext').onclick = () => this.done();
  },
  done() {
    this.card('<h1>That is the game</h1>',
      '<p>None of it was recorded. Go and fill your board.</p>', 'Play', () => this.stop());
  }
};

[msg, $('topbar')].forEach(el => { if (el) el.addEventListener('click', uiClick); });
// browsers refuse all sound until the page has been interacted with once. a button is
// too late: this takes the first click, tap or key anywhere, so the music comes up as
// soon as the page is touched at all rather than when something is pressed.
const WAKEV = ['pointerdown', 'pointerup', 'keydown', 'touchstart', 'touchend', 'click', 'wheel'];
WAKEV.forEach(ev =>
  addEventListener(ev, function wake() {
    audioOn();
    // only stop listening once it actually unlocked: a gesture the browser does not
    // count towards sound should not be the one chance the page gets
    if (AC && AC.state === 'running') WAKEV.forEach(e2 => removeEventListener(e2, wake, true));
  }, { capture: true }));
addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
  if (typing && e.key !== 'Escape') return;
  // a replay is watched, not played: the only key it answers to is the way out
  if (REPLAY) { if (e.key === 'Escape') { e.preventDefault(); rpStop(); } return; }
  // spectating is watched, not played: space and the arrows drive the transport
  if (SPEC.on) {
    if (e.key === 'Escape') { e.preventDefault(); escBack(); return; }
    if ($('specpick')) return;
    if (e.key === ' ') { e.preventDefault(); const b = $('specplay'); if (b) b.click(); return; }
    if (e.key === ',' || e.key === '.') { e.preventDefault(); specStep(e.key === '.' ? 1 : -1); return; }
    if (e.key === 'Home') { e.preventDefault(); SPEC.t = 0; SPEC.playing = false; specPlayBtn(); specFrame(); return; }
    if (e.key === 'End') { e.preventDefault(); SPEC.t = specEnd(); SPEC.playing = false; specPlayBtn(); specFrame(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      SPEC.t = Math.max(0, Math.min(specEnd(), SPEC.t + (e.key === 'ArrowRight' ? 250 : -250)));
      SPEC.playing = false; specPlayBtn(); specFrame();
    }
    return;
  }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && $('newsov')) {
    e.preventDefault(); newsScreen(newsAt + (e.key === 'ArrowRight' ? 1 : -1)); return;
  }
  // a guest plays with the keyboard too — this guard is only here to keep keystrokes
  // off the board while the sign-in form is up
  if (!me && !guest) return;
  if (listening >= 0) {
    e.preventDefault(); const k = e.key.toLowerCase();
    if (k === 'escape') { listening = -1; saveBinds(); return; }
    if (['enter', 'r', ' '].includes(k)) return;
    const other = BINDS.indexOf(k); if (other >= 0 && other !== listening) BINDS[other] = BINDS[listening];
    BINDS[listening] = k; saveBinds(); return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    // not mid-round: walking out there leaves the others waiting on a score
    // that never arrives. between rounds and on the result screens it is fine.
    if (typing) e.target.blur();
    escBack(); return;
  }
  // r restarts a solo run, and stands in for the ready button inside a match, where
  // restarting is not on offer. skipped entirely if r has been bound to a lane.
  if (e.key.toLowerCase() === 'r' && KEY['r'] === undefined) {
    // inside the tutorial r is the card's own button, which is how it teaches ready-up
    if (TUTOR) { e.preventDefault(); const t = $('tnext'); if (t) t.click(); return; }
    if (MP.phase === 'none') { e.preventDefault(); startRun(); return; }
    if (MP.phase === 'lobby' || MP.phase === 'between' || MP.phase === 'done') {
      e.preventDefault(); MP.setReady(!MP.ready); return;
    }
  }
  const l = KEY[e.key.toLowerCase()];
  if (l !== undefined) { e.preventDefault(); press(l); return; }
  if (!running && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const g = $('tnext') || $('go'); if (g) g.click(); }
});
field.addEventListener('pointerdown', e => {
  field.focus(); if (!running) return;
  const r = cv.getBoundingClientRect();
  press(Math.min(LANES - 1, Math.floor((e.clientX - r.left) / r.width * LANES)));
});
document.querySelectorAll('#pad button').forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); press(+b.dataset.l); field.focus(); }));

/* ---------- boot ---------- */
rebuildKeys();
applyTheme(ls.get('codeTilesTheme', 'calc'));
applySound(ls.get('codeTilesSound', 'classic'));
applyPalette(ls.get('codeTilesPal', 'classic'));
/* ---------- practice: the real duel, played against bots ----------
   add ?preview to the url. this is not a mock of the duel screens: it is the duel,
   with the supabase channel swapped for one that talks to itself. every screen, the
   countdown, the reveal, the scoring and the series are the real code paths, so what
   is practised here is what happens in a live match. nothing is written: no score
   row, no change to your best, no presence, no network. */
let PRACTICE = false;
const BOT_NAMES = ['RIVAL', 'NEMESIS', 'ECHO', 'VOLT', 'NOVA'];
// tiles per second. the live boards sit near 3.4 (10s) up to 5 (30s), so normal is
// about an even match and hard is above anything logged so far.
const BOT_RATE = { easy: 3.1, normal: 4.3, hard: 5.4 };
function botScore(mode, diff) {
  const rate = BOT_RATE[diff] || BOT_RATE.normal;
  // three uniforms make a rough bell, so a bot is not metronomic round to round
  const spread = (Math.random() + Math.random() + Math.random() - 1.5) * mode * .17;
  return Math.max(1, Math.round(rate * mode + spread));
}
// a channel that talks only to itself. send comes straight back, the way supabase
// behaves with self:true, and presence is a plain object the bots are seated in.
function localChannel() {
  const subs = []; const pres = {}; let onSync = null;
  const ch = {
    on(type, filter, cb) { if (type === 'presence') onSync = cb; else subs.push({ e: filter.event, cb: cb }); return ch; },
    subscribe(cb) { setTimeout(() => cb('SUBSCRIBED'), 0); return ch; },
    send(m) { setTimeout(() => subs.forEach(x => { if (x.e === m.event) x.cb({ payload: m.payload }); }), 0); return Promise.resolve('ok'); },
    track(p) { pres[p.pid] = [p]; if (onSync) setTimeout(onSync, 0); return Promise.resolve('ok'); },
    presenceState() { return pres; },
    unsubscribe() { subs.length = 0; onSync = null; return Promise.resolve('ok'); },
    seat(p) { pres[p.pid] = [p]; }
  };
  return ch;
}
function practiceStop() {
  if (MP.practice) (MP.practice.timers || []).forEach(clearTimeout);
  MP.practice = null;
}
// the bots "play" the round: they report a score once the clock would have run out
function practiceBots(p) {
  if (!PRACTICE || !MP.practice) return;
  const after = 3200 + p.mode * 1000;
  MP.practice.bots.forEach((b, i) => {
    MP.practice.timers.push(setTimeout(() => {
      if (!PRACTICE || !MP.ch) return;
      MP.ch.send({ type: 'broadcast', event: 'score', payload: { round: p.round, pid: b.pid, score: botScore(p.mode, MP.practice.diff) } });
    }, after + 300 + i * 140 + Math.random() * 800));
  });
}
function practiceStart(teamSize, mode, diff, mate, party) {
  MP.leave(); practiceStop();
  PRACTICE = true;
  // joinedAt 0 seats me first, so the roster order is predictable. teams are worked
  // out by MP.teams(), which pairs off units in roster order: me and the first bot on
  // one side, the other two on the other. an invited teammate shares my party id, so
  // they take that first seat and end up beside me.
  MP.code = 'PRACTICE'; MP.host = true; MP.joinedAt = 0; MP.phase = 'lobby';
  MP.ready = false; MP.chat = []; MP.advancing = false; MP.bannerKey = 'practice';
  MP.wins = { A: 0, B: 0 }; MP.history = []; MP.round = 0; MP.revealed = false;
  MP.duelTeam = teamSize;
  MP.cfg = { format: 'shootout', mode: mode, teamSize: teamSize, rounds: 3, quick: true };
  const bots = [];
  for (let i = 1; i < teamSize * 2; i++) {
    const b = { pid: 'bot-' + i, name: BOT_NAMES[i - 1], at: i, host: false, ready: true };
    if (mate && i === 1) { b.name = mate.name; b.party = party || null; }
    bots.push(b);
  }
  MP.practice = { diff: diff, bots: bots, timers: [] };
  const ch = localChannel();
  MP.ch = ch;
  ch.on('presence', { event: 'sync' }, () => MP.syncRoster())
    .on('broadcast', { event: 'chat' }, ({ payload }) => MP.onChat(payload))
    .on('broadcast', { event: 'start' }, ({ payload }) => MP.onStart(payload))
    .on('broadcast', { event: 'score' }, ({ payload }) => MP.onScore(payload))
    .on('broadcast', { event: 'result' }, ({ payload }) => MP.onResult(payload))
    .on('broadcast', { event: 'reveal' }, () => { MP.revealed = true; MP.renderDuel('found'); })
    .on('broadcast', { event: 'start' }, ({ payload }) => practiceBots(payload));
  bots.forEach(b => ch.seat(b));
  // dressed here because loadRosterBanners is skipped: bots are not profiles
  MP.skins = {}; MP.banners = {};
  MP.skins[me.id] = pickSkin(myStats, myBanner, myWorld);
  MP.banners[me.id] = visibleBadges(earnedBanners(myStats, true), myShown, myWorld);
  bots.forEach(b => { MP.skins[b.pid] = null; MP.banners[b.pid] = b.party ? DEMO_BADGE : [{ id: 'bot', rar: 'common', label: '\uD83E\uDD16 bot' }]; });
  ch.subscribe(s => { if (s === 'SUBSCRIBED') { MP.track(); MP.renderDuel('found'); } });
}
function practiceMenu() {
  MP.leave(); practiceStop(); PRACTICE = false;
  running = false; $('mpbar').style.display = 'none';
  const st = ls.get('ctPractice', '1|20|normal').split('|');
  let sz = +st[0] || 1, md = +st[1] || 20, df = st[2] || 'normal';
  const draw = () => {
    ls.set('ctPractice', sz + '|' + md + '|' + df);
    show('<h1>Practice</h1><p class="tag">the real duel against bots \u00b7 nothing is saved</p>' +
      '<div class="friends"><h4>MATCH</h4><div class="row">' +
      [1, 2].map(n => '<button class="ghost fmtbtn' + (sz === n ? ' on' : '') + '" data-p="sz" data-v="' + n + '">' + n + 'v' + n + '</button>').join('') +
      '</div><div class="row">' +
      [10, 20, 30].map(n => '<button class="ghost fmtbtn' + (md === n ? ' on' : '') + '" data-p="md" data-v="' + n + '">' + MODE_ICON[n] + ' ' + n + 's</button>').join('') +
      '</div></div>' +
      '<div class="friends"><h4>BOTS</h4><div class="row">' +
      [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']].map(d =>
        '<button class="ghost fmtbtn' + (df === d[0] ? ' on' : '') + '" data-p="df" data-v="' + d[0] + '">' + d[1] + '</button>').join('') +
      '</div><div class="empty">about ' + Math.round(BOT_RATE[df] * md) + ' tiles over ' + md + 's</div></div>' +
      '<div class="row"><button class="primary" id="pgo">Start practice</button></div>' +
      '<div class="row"><button class="ghost" id="pteam">\uD83D\uDC65 2v2 with a teammate</button></div>' +
      '<div class="row"><button class="ghost" id="ptut">\uD83C\uDF93 Run the tutorial</button></div>' +
      '<div class="row"><button class="ghost" id="pexit">Back to the game</button></div>', true);
    $('ptut').onclick = () => TUT.start('practice');
    // stand-in friends, then the real 2v2 screen: invite one and they accept at once
    $('pteam').onclick = () => { seedDemoFriends(); MP.duel(2); };
    document.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
      const v = b.dataset.v;
      if (b.dataset.p === 'sz') sz = +v; else if (b.dataset.p === 'md') md = +v; else df = v;
      draw();
    });
    $('pgo').onclick = () => practiceStart(sz, md, df);
    $('pexit').onclick = () => { PRACTICE = false; history.replaceState(null, '', location.pathname); home(); };
  };
  draw();
}
show('<h1 class="hero">Code Tiles</h1><div class="waiting">loading\u2026</div>', true);
(async () => {
  for (let i = 0; i < 40 && !window.supabase; i++) await new Promise(r => setTimeout(r, 100));
  if (!window.supabase) { show('<h1>Offline</h1><p>Could not reach the server. Reload to try again.</p>'); return; }
  bump('open');
  const ok = GUESTDEMO ? false : await loadSession();
  if (!ok && PREVIEW && !GUESTDEMO) {
    // the preview seats you as a player so every screen is reachable without an
    // account. its friends list is empty because it has no profile behind it
    me = previewMe(); guest = false; friends = [];
    startPresence(); gchatStart();
    return home();
  }
  if (!ok) {
    // no account yet: play first, sign up when there is a run worth keeping
    guest = true;
    return home();
  }
  startPresence(); gchatStart(); await loadFriends(); await loadMyProfile();
  if (!GUESTDEMO && /[?&]practice\b/.test(location.search)) return practiceMenu();
  home();
})();
})();
