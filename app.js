import { Midi } from 'https://esm.sh/@tonejs/midi@2.0.28';
import { parseMusicXML, unzipMxl, joinScores } from './musicxml.js';
import { pedalSpans, applyPedal } from './pedal.js';
import { newRun, strike, settle } from './score.js';
import { autoFinger, whitePos } from './fingering.js';
import { cursorStops, stopAt } from './cursor.js';
import { bookIdOf, fileOf, pageOf, byPage, groupPieces, notesFor } from './book.js';
import { startCloud, signedIn, signIn, signOut, cloudPut, cloudDelete, cloudAll, syncPlan } from './cloud.js';

const $ = id => document.getElementById(id);
const canvas = $('stage'), ctx = canvas.getContext('2d');
const LOW = 21, HIGH = 108, LOOKAHEAD = 3, LEAD_IN = 2; // 88 keys; seconds of notes visible; min seconds before the first note
const WIN = 0.2; // seconds (real time) a key may be early or late and still count as right
const MIDIS = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i);
const COLORS = ['#4ade80', '#60a5fa', '#f472b6', '#facc15', '#a78bfa', '#fb923c', '#2dd4bf', '#f87171'];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const isBlack = m => [1, 3, 6, 8, 10].includes(m % 12);

let song = null, end = 0, leadIn = LEAD_IN, steps = [], stepIdx = 0, soundIdx = 0, clickIdx = 0;
let clock = 0, playing = false, last = performance.now(), scrubbing = false, mouseKey = null, audio, bus;
let mine = [], run, loop = {}; // the player's notes; the current practice run's score; A–B loop { a, b } in song seconds
let take = [], lastTake = null, takeIdx = 0, beatOff = 0; // your recorded run, the last finished one, its play pointer; beat light
const takeOpen = new Map(); // midi -> song time a key went down, while it's held
let errorsByBar = []; // [bar index, misses + wrong keys] from the last finished run
const enabled = new Set(); // tracks the player plays
const held = new Set();    // keys down right now
const pressed = new Set(); // note-ons since the current wait step became active
let keys = [], kbTop = 0, W = 0, H = 0;

// ---------- layout & drawing ----------
function layout() {
  const dpr = devicePixelRatio || 1;
  W = canvas.clientWidth; H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ww = W / 52; // white keys on an 88-key piano
  kbTop = H - Math.min(ww * 5.5, H * 0.3);
  $('scoreView').style.height = kbTop + 'px';
  let wi = 0;
  for (const m of MIDIS) keys[m] = isBlack(m) ? { x: wi * ww - ww * 0.3, w: ww * 0.6, black: true } : { x: wi++ * ww, w: ww };
}

const fy = t => kbTop - (t - clock) * kbTop / LOOKAHEAD;            // falling view: song time -> y
const sx = t => PLAY_X + (t - clock) * (W - PLAY_X) / LOOKAHEAD;     // sheet view: song time -> x

// Falling view: bars drop onto their key. The label is the finger number (in a white circle) when the score has one.
function drawBar(n, color, mine) {
  const k = keys[n.midi], y = fy(n.time), h = Math.max(n.duration * kbTop / LOOKAHEAD, 4), cx = k.x + k.w / 2;
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(k.x + 1, y - h, k.w - 2, h, 4); ctx.fill();
  if (!mine || k.w <= 12 || h <= 16) return;
  if (n.finger) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, y - 9, Math.min(k.w / 2 - 1, 8), 0, 7); ctx.fill(); }
  ctx.fillStyle = '#0f1115'; ctx.fillText(n.finger || NAMES[n.midi % 12], cx, y - 3);
}

// Sustain pedal: a grey strip at the left edge (falling view) or a line under the staves (sheet view).
function drawPedal(sheet) {
  ctx.fillStyle = '#a1a1aa'; ctx.textAlign = 'left';
  for (const [d, u] of song?.pedal || []) {
    if (d > clock + LOOKAHEAD) break;
    if (u < clock - LOOKAHEAD) continue;
    if (sheet) { ctx.fillRect(sx(d), kbTop - 8, sx(u) - sx(d) - 2, 2); ctx.fillText('Ped', sx(d), kbTop - 18); }
    else { ctx.fillRect(2, fy(u), 6, fy(d) - fy(u) - 2); ctx.fillText('Ped', 11, fy(d)); }
  }
  ctx.textAlign = 'center';
}

// Sheet view: noteheads scroll right-to-left over a grand staff toward the play line.
// shortcut: notes are placed by pitch and time only (no beams, rests, key signature; black keys shown as ♯); upgrade to OpenSheetMusicDisplay for engraved notation
const PLAY_X = 110, LETTER = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]; // C C# D D# E F F# G G# A A# B -> staff letter
const gap = () => kbTop / 24; // space between staff lines
const yOf = d => kbTop / 2 - (d - 28) * gap() / 2; // d = diatonic step, 28 = middle C
function drawStaff() {
  ctx.fillStyle = '#52525b';
  for (const d of [18, 20, 22, 24, 26, 30, 32, 34, 36, 38]) ctx.fillRect(20, yOf(d), W - 20, 1); // bass G2–A3, treble E4–F5
  ctx.fillStyle = '#a1a1aa'; ctx.textBaseline = 'middle';
  ctx.font = `${gap() * 4}px serif`; ctx.fillText('𝄞', 50, yOf(33));
  ctx.font = `${gap() * 2.6}px serif`; ctx.fillText('𝄢', 50, yOf(23.5));
}
function drawSheetNote(n, color, mine) {
  const g = gap(), d = (Math.floor(n.midi / 12) - 1) * 7 + LETTER[n.midi % 12], y = yOf(d), x = sx(n.time);
  ctx.fillStyle = '#71717a'; // ledger lines above/below the staves and for middle C
  for (let l = 40; l <= d; l += 2) ctx.fillRect(x - g, yOf(l), g * 2, 1);
  for (let l = 16; l >= d; l -= 2) ctx.fillRect(x - g, yOf(l), g * 2, 1);
  if (d === 28) ctx.fillRect(x - g, y, g * 2, 1);
  ctx.fillStyle = color;
  ctx.fillRect(x, y - g * 0.12, Math.max(0, n.duration * (W - PLAY_X) / LOOKAHEAD - g * 1.5), g * 0.24); // how long to hold; gap keeps repeated notes apart
  ctx.beginPath(); ctx.ellipse(x, y, g * 0.62, g * 0.45, -0.35, 0, 7); ctx.fill();
  if (isBlack(n.midi)) { ctx.font = `${g * 1.3}px serif`; ctx.fillText('♯', x - g * 1.3, y); }
  if (mine && n.finger) { ctx.font = `600 ${g * 1.1}px system-ui`; ctx.fillText(n.finger, x, y + (d >= 28 ? -1.4 : 1.4) * g); } // above treble notes, below bass
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  const sheet = $('view').value === 'sheet', active = new Map(); // midi -> color of keys you should be holding now
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, kbTop); ctx.clip();
  ctx.fillStyle = '#1c2029';
  if (sheet) drawStaff();
  else for (let m = 24; m <= HIGH; m += 12) ctx.fillRect(keys[m].x, 0, 1, kbTop); // octave guides at each C
  ctx.font = '600 11px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = sheet ? 'middle' : 'bottom';
  drawPedal(sheet);
  const hands = new Map(); // track -> the chord that hand plays now or next
  const notes = song?.notes || [];
  for (let i = stopAt(notes, clock - (song?.longest ?? 0)); i < notes.length; i++) { // from the first note that may still show
    const n = notes[i];
    if (n.time > clock + LOOKAHEAD) break;
    if (n.time + n.duration < clock) continue;
    const mine = enabled.has(n.track), color = COLORS[n.track % COLORS.length];
    if (mine && n.time <= clock + 0.001) active.set(n.midi, color);
    if (mine && n.finger) { const c = hands.get(n.track); if (!c) hands.set(n.track, [n]); else if (n.time - c[0].time < 0.05) c.push(n); }
    ctx.globalAlpha = mine ? 1 : 0.3;
    (sheet ? drawSheetNote : drawBar)(n, color, mine);
  }
  if (!sheet && hearingTake()) { // what you played last run: amber outlines over the bars
    ctx.globalAlpha = 1; ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 2;
    for (const n of lastTake) {
      if (n.time > clock + LOOKAHEAD) break;
      if (n.time + n.duration < clock) continue;
      const k = keys[n.midi], y = fy(n.time), h = Math.max(n.duration * kbTop / LOOKAHEAD, 4);
      if (!k) continue;
      ctx.strokeRect(k.x + 2, y - h, k.w - 4, h);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ef4444'; // play line
  if (sheet) ctx.fillRect(PLAY_X - 1, 0, 2, kbTop); else ctx.fillRect(0, kbTop - 2, W, 2);
  ctx.font = '600 11px system-ui'; ctx.textBaseline = 'bottom';

  // held + expected = green, held but not expected = amber, expected = note color
  const fill = (m, base) => held.has(m) ? (active.has(m) ? '#22c55e' : '#f59e0b') : active.get(m) || base;
  for (const m of MIDIS) if (!keys[m].black) {
    const k = keys[m];
    ctx.fillStyle = fill(m, '#f4f4f5'); ctx.fillRect(k.x + 0.5, kbTop, k.w - 1, H - kbTop);
    const c = m % 12 === 0; // every white key shows its letter; each C also gets its octave (C4 = middle C), a bit darker
    ctx.fillStyle = c ? '#3f3f46' : '#71717a'; ctx.fillText(NAMES[m % 12] + (c ? m / 12 - 1 : ''), k.x + k.w / 2, H - 4);
  }
  for (const m of MIDIS) if (keys[m].black) {
    ctx.fillStyle = fill(m, '#18181b'); ctx.fillRect(keys[m].x, kbTop, keys[m].w, (H - kbTop) * 0.62);
  }
  for (const [track, chord] of hands) drawHand(chord, COLORS[track % COLORS.length], song.tracks[track].left);
}

// The hand on the keyboard: five fingers resting on five white keys, numbered 1 (thumb) to 5.
// The finger to press now is solid, the one coming next is half-solid, the others are faint.
const WHITE_AT = new Map(MIDIS.filter(m => !isBlack(m)).map(m => [whitePos(m), m])); // white-key place -> midi
function drawHand(chord, color, left) {
  const idx = n => { const f = parseInt(n.finger); return left ? 5 - f : f - 1; }; // 0 = lowest finger
  const a = chord.find(n => idx(n) >= 0 && idx(n) <= 4);
  if (!a) return;
  const low = Math.floor(whitePos(a.midi)) - idx(a), tips = [0, 1, 2, 3, 4].map(i => WHITE_AT.get(low + i));
  const state = [];
  for (const n of chord) { const i = idx(n); if (i >= 0 && i <= 4) { tips[i] = n.midi; state[i] = n.time <= clock + 0.001 ? 0.95 : 0.55; } }
  const kh = H - kbTop;
  ctx.textBaseline = 'middle';
  tips.forEach((m, i) => {
    if (m === undefined) return;
    const k = keys[m], cx = k.x + k.w / 2, cy = kbTop + kh * (k.black ? 0.4 : 0.72), r = Math.min(k.w / 2 - 1, 11);
    const thumb = left ? i === 4 : i === 0;
    ctx.fillStyle = color; // finger: a rounded bar from the fingertip down off the keys (the thumb is shorter)
    ctx.globalAlpha = (state[i] ?? 0.3) * 0.5; // see-through, so the key's green/amber still shows
    ctx.beginPath(); ctx.roundRect(cx - r * 0.8, cy + (thumb ? r : 0), r * 1.6, H - cy, r * 0.8); ctx.fill();
    ctx.globalAlpha = state[i] ?? 0.3;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = '#0f1115';
    ctx.font = `700 ${Math.round(r * 1.2)}px system-ui`; ctx.fillText(left ? 5 - i : i + 1, cx, cy + 1);
  });
  ctx.globalAlpha = 1; ctx.font = '600 11px system-ui'; ctx.textBaseline = 'bottom';
}

// ---------- playback ----------
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1); last = now; // clamp so a background tab doesn't jump ahead
  if (song && playing) {
    const speed = +$('speed').value, mode = $('mode').value, hearing = hearingTake();
    let next = clock + dt * speed;
    const step = steps[stepIdx];
    if (mode === 'wait' && !hearing && step && next >= step.time) {
      if ([...step.keys].every(k => pressed.has(k))) { stepIdx++; pressed.clear(); }
      else next = step.time; // freeze until every key of this chord has been struck
    }
    clock = next;
    if (loop.b !== undefined && clock >= loop.b) { finishRun(); seek(loop.a); }
    for (; soundIdx < song.notes.length && song.notes[soundIdx].time <= clock; soundIdx++) {
      const n = song.notes[soundIdx], other = !enabled.has(n.track);
      // listening to your last run: the app plays the other parts, your parts come from what you played
      if (hearing ? other : mode === 'listen' || ($('sound').checked && other)) play(n.midi, (n.sound ?? n.duration) / speed, n.velocity);
    }
    if (hearing) for (; takeIdx < lastTake.length && lastTake[takeIdx].time <= clock; takeIdx++) play(lastTake[takeIdx].midi, lastTake[takeIdx].duration / speed);
    for (; clickIdx < song.clicks.length && song.clicks[clickIdx].time <= clock; clickIdx++) {
      const c = song.clicks[clickIdx];
      // the count-in clicks even without the metronome, but not while Loop song repeats the song
      if ($('metro').checked || (c.time < 0 && !repeatSong())) click(c.accent);
      $('beat').className = c.accent ? 'on accent' : 'on'; beatOff = now + 120; // the beat light flashes with or without sound
    }
    if (mode !== 'listen' && !hearing) settle(run, clock - WIN * speed);
    if (clock > end + 1) { finishRun(true); repeatSong() ? seek(-leadIn) : setPlaying(false); } // Loop song: from the top again, count-in too
    if (stops.length) followScore();
    if (!scrubbing) $('seek').value = clock;
  }
  if (song) { const t = `${mmss(Math.max(0, Math.floor(clock)))} / ${mmss(Math.ceil(end))}`; if ($('time').textContent !== t) $('time').textContent = t; }
  if (beatOff && now > beatOff) { $('beat').className = ''; beatOff = 0; }
  if (song) showScore();
  draw();
  requestAnimationFrame(frame);
}

const at = (list, t) => { const i = list.findIndex(x => x.time >= t - 1e-6); return i < 0 ? list.length : i; };
function seek(t) {
  clock = Math.max(-leadIn, Math.min(t, end));
  stepIdx = at(steps, clock); soundIdx = at(song.notes, clock); clickIdx = at(song.clicks, clock); pressed.clear();
  run = newRun(mine, clock); // every jump starts a new practice run
  run.whole = clock <= (mine[0]?.time ?? 0); // started before the first note
  take = []; takeOpen.clear(); takeIdx = at(lastTake ?? [], clock);
  $('seek').value = clock;
  silence();
  placeCursor();
}

// Group the player's notes into steps: notes starting within 50 ms form one chord to press together.
function buildSteps() {
  mine = song.notes.filter(n => enabled.has(n.track));
  steps = [];
  for (const n of mine) {
    const s = steps.at(-1);
    if (s && n.time - s.time < 0.05) s.keys.add(n.midi);
    else steps.push({ time: n.time, keys: new Set([n.midi]) });
  }
  seek(clock);
}

function setPlaying(on) {
  playing = on && !!song;
  if (playing) {
    audio ??= new AudioContext(); audio.resume(); // browsers only allow audio after a click
    if (clock >= end) seek(-leadIn);
  } else if (clock <= end) silence(); // the auto-stop after the song end lets the last pedalled chord ring out
  $('play').firstChild.textContent = playing ? 'Pause' : 'Play';
}

// ---------- score ----------
// A key went down while playing: right note in time, or wrong. Timing is only scored in Play along.
function judge(m) {
  const mode = $('mode').value;
  if (!song || !playing || mode === 'listen' || hearingTake()) return;
  const speed = +$('speed').value, step = steps[stepIdx];
  // Wait mode accepts any key of the coming chord however early, so the score does too
  const win = mode === 'wait' && step ? Math.max(WIN * speed, step.time + 0.05 - clock) : WIN * speed;
  const n = strike(run, m, clock, win);
  if (n && mode === 'flow') { run.off += (clock - n.time) / speed; run.offN++; } // real seconds, + = late
}
const timing = r => r.offN ? ` · ${Math.round(Math.abs(r.off / r.offN) * 1000)} ms ${r.off > 0 ? 'late' : 'early'} on average` : '';
function showScore() {
  const text = $('mode').value === 'listen' || hearingTake() || !(run.due || run.wrong) ? '' : `${run.ok}/${run.due} right · ${run.wrong} wrong${timing(run)}`;
  if ($('score').textContent !== text) $('score').textContent = text;
}
// End of one run (song end or one loop pass): keep its result next to the live score.
// A whole book piece played in Play along at full speed with every track on also counts toward the book.
function finishRun(atEnd) {
  if ($('mode').value === 'listen' || hearingTake()) return;
  settle(run, loop.b ?? clock);
  if (take.length) { lastTake = take.sort((a, b) => a.time - b.time); take = []; $('hearTake').disabled = false; }
  if (!run.due) return;
  const pct = Math.round(100 * run.ok / run.due);
  const counts = bookPiece && atEnd && run.whole && $('mode').value === 'flow' && +$('speed').value >= 1 && enabled.size === song.tracks.length;
  let msg = `Last run: ${pct}% right · ${run.wrong} wrong${timing(run)}${counts && pct >= PASS ? ' · Passed!' : ''}`;
  // speed trainer: a clean pass (90%+) speeds the next one up by 5%, up to 100%
  const speed = +$('speed').value;
  if ($('trainer').checked && $('mode').value === 'flow' && pct >= PASS && speed < 1) {
    $('speed').value = Math.min(1, Math.round((speed + 0.05) * 100) / 100); showSpeed();
    msg += ` · speed up to ${Math.round($('speed').value * 100)}%`;
  }
  $('lastScore').textContent = msg;
  showErrors([...run.misses, ...run.wrongs]);
  if (counts) saveBest(bookPiece, pct);
}

// ---------- trouble spots ----------
// Bars with misses or wrong keys in the last run: red on the strip under the seek bar (darker = more),
// and Practise worst bar loops the one with the most.
const barOf = t => { const b = song.bars; let i = 0; while (i + 1 < b.length && b[i + 1] <= t + 1e-6) i++; return i; };
const barEnd = i => song.bars[i + 1] ?? end;
function showErrors(times) {
  const count = new Map();
  for (const t of times) { const i = barOf(t); count.set(i, (count.get(i) || 0) + 1); }
  errorsByBar = [...count].sort((a, b) => b[1] - a[1]);
  const max = errorsByBar[0]?.[1] || 1, pct = t => (100 * Math.max(0, t) / end).toFixed(2) + '%';
  $('heat').style.background = errorsByBar.length
    ? `linear-gradient(to right, ${[...count].sort((a, b) => a[0] - b[0]).map(([i, n]) =>
        `transparent ${pct(song.bars[i])}, rgba(239,68,68,${(0.35 + 0.65 * n / max).toFixed(2)}) ${pct(song.bars[i])} ${pct(barEnd(i))}, transparent ${pct(barEnd(i))}`).join(', ')})`
    : '';
  $('worstBar').hidden = !errorsByBar.length;
}
$('worstBar').onclick = e => {
  e.currentTarget.blur();
  const i = errorsByBar[0]?.[0];
  if (i === undefined) return;
  loop = { a: song.bars[i], b: barEnd(i) }; showLoop(); seek(loop.a);
};

// ---------- your last run ----------
const hearingTake = () => !!(lastTake && $('hearTake').checked);
$('hearTake').onchange = e => { e.target.blur(); if (song) seek(clock); };

// ---------- sound: the piano's own speakers (Web MIDI out) or the browser ----------
// One browser sound: freq Hz, volume, seconds. All go through `bus` so silence() can cut them together.
function beep(freq, vol, len, type) {
  if (!audio) return;
  const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  if (!bus) (bus = audio.createGain()).connect(audio.destination);
  o.connect(g).connect(bus); o.start(t); o.stop(t + len);
}
// v = velocity 0–1. Max 0.06 per note so ~16 notes at once stay under 1.0 and don't crackle.
const tone = (m, dur, v = 0.8) => beep(440 * 2 ** ((m - 69) / 12), 0.06 * v, dur + 0.4, 'triangle');
const click = accent => beep(accent ? 1760 : 1320, 0.25, 0.04, 'sine');

let midiAccess, outPicked = false;
const offs = new Map(); // midi -> [timer, output] for notes sounding on the piano
const sent = new Map(); // midi -> when the app last struck it on the piano
const send = (out, msg) => { try { out.send(msg); return true; } catch { return false; } }; // the cable may have just come out
function play(m, dur, v = 0.8) {
  const out = midiAccess?.outputs.get($('out').value);
  if (!out) return tone(m, dur, v);
  const prev = offs.get(m);
  if (prev) { clearTimeout(prev[0]); send(prev[1], [0x80, m, 0]); } // lift the key before striking it again
  if (!send(out, [0x90, m, Math.max(1, Math.round(v * 127))])) return tone(m, dur, v); // velocity 0 would mean note-off
  sent.set(m, performance.now());
  // a timer, not the frame loop: frames stop in background tabs and after the song ends, which would leave notes stuck
  offs.set(m, [setTimeout(() => { send(out, [0x80, m, 0]); offs.delete(m); }, dur * 1000), out]);
}

// Cut every sounding note at once (pause, seek, new song); the next beep() makes a fresh bus.
function silence() {
  bus?.disconnect(); bus = null;
  for (const [m, [timer, out]] of offs) { clearTimeout(timer); send(out, [0x80, m, 0]); }
  offs.clear();
}

// ---------- loading songs ----------
// File -> song (not opened yet). Throws if it can't be read.
async function parseSong(name, buffer, more = []) { // more: further pages of the same piece, joined on
    if (/\.midi?$/i.test(name)) {
      const midi = new Midi(buffer), tracks = midi.tracks.filter(t => t.notes.length && !t.instrument.percussion);
      const notes = tracks.flatMap((t, i) => t.notes.map(n => ({ midi: n.midi, time: n.time, duration: n.duration, velocity: n.velocity, track: i })));
      // the pedal is often recorded on one hand's track only, but it holds both hands
      const pedal = pedalSpans(midi.tracks.flatMap(t => t.controlChanges[64] || []));
      applyPedal(notes, pedal);
      // shortcut: the metronome follows the first time signature only (tempo changes are followed)
      const [bar, beatType] = midi.header.timeSignatures[0]?.timeSignature ?? [4, 4];
      return {
        tracks: tracks.map((t, i) => ({ name: t.name || t.instrument.name || `Track ${i + 1}` })),
        notes: notes.sort((a, b) => a.time - b.time || a.midi - b.midi),
        pedal, bar, beat: i => midi.header.ticksToSeconds(i * midi.header.ppq * 4 / (beatType || 4)),
        bpm: midi.header.tempos[0]?.bpm,
      };
    } else if (/\.(musicxml|xml|mxl)$/i.test(name)) {
      const pages = await Promise.all([{ name, buffer }, ...more].map(async p => {
        const doc = new DOMParser().parseFromString(/\.mxl$/i.test(p.name) ? await unzipMxl(p.buffer) : new TextDecoder().decode(p.buffer), 'application/xml');
        if (doc.querySelector('parsererror')) throw new Error(`not valid MusicXML (${p.name})`);
        return doc;
      }));
      const doc = joinScores(pages), s = parseMusicXML(doc);
      s.xml = new XMLSerializer().serializeToString(doc); // kept for the score view
      return s;
    }
    throw new Error('use a .mid, .midi, .musicxml, .xml or .mxl file');
}
async function load(name, buffer, piece = null) { // piece: the book entry, when opening one from the book
  try {
    setSong(name, await parseSong(name, buffer, partsOf.get(piece)?.slice(1)), piece);
    return true;
  } catch (e) {
    alert(`Could not open ${name}: ${e.message}`);
  }
}

// ---------- library ----------
// My songs: files the user opened, kept in this browser's IndexedDB.
const db = new Promise((ok, fail) => {
  const r = indexedDB.open('pianopath', 2); // v2 adds the book store
  r.onupgradeneeded = () => { for (const s of ['songs', 'book']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'name' }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
});
async function songStore(mode, fn, store = 'songs') { // run one request on a store
  const req = fn((await db).transaction(store, mode).objectStore(store));
  return new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });
}
// Save on this device and, when signed in, to the account. An entry is marked synced only once the account has it,
// so a failed upload is retried at the next sign-in instead of being taken for deleted elsewhere. The mark goes on
// what's saved by then, so an edit or a delete made while the upload ran isn't undone.
async function keep(kind, e) {
  await songStore('readwrite', s => s.put(e), kind);
  if (signedIn()) cloudPut(kind, e).then(async () => {
    const now = await songStore('readonly', s => s.get(e.name), kind);
    if (now) await songStore('readwrite', s => s.put({ ...now, synced: true }), kind);
  }, err => alert(`${e.name} is saved on this device, but not to your account: ${err.message}`));
}
async function drop(kind, name) {
  await songStore('readwrite', s => s.delete(name), kind);
  if (signedIn()) cloudDelete(kind, name).catch(err => alert(`Removed here, but not from your account: ${err.message}`));
}
async function openFile(file) {
  const buffer = await file.arrayBuffer();
  if (!await load(file.name, buffer)) return;
  navigator.storage?.persist?.(); // ask the browser not to clear saved songs when space is low
  keep('songs', { name: file.name, buffer, added: Date.now() })
    .catch(e => alert(`Song opened but not saved to the library: ${e.message}`));
}

// PianoPath songs: whatever is in the repo's songs/ folder, listed through the GitHub API.
// shortcut: repo name is fixed and the API allows 60 unauthenticated calls/hour per IP; switch to a songs/index.json if that's ever hit
const REPO_SONGS = 'https://api.github.com/repos/llqmnnhkm/PianoPath/contents/songs';
const SONG_FILE = /\.(mid|midi|musicxml|xml|mxl)$/i;

function songRow(name, open, remove, label = name.replace(SONG_FILE, '')) {
  const li = document.createElement('li'), btn = document.createElement('button');
  btn.textContent = label; // text, not HTML: names come from files
  btn.onclick = async () => { btn.closest('dialog')?.close(); await open(); };
  li.append(btn);
  if (remove) {
    const del = document.createElement('button');
    del.textContent = 'Delete'; del.setAttribute('aria-label', `Delete ${name}`);
    del.onclick = remove;
    li.append(del);
  }
  return li;
}
const note = text => Object.assign(document.createElement('li'), { textContent: text });

async function showLibrary() {
  const mine = (await songStore('readonly', s => s.getAll()).catch(() => [])).sort((a, b) => b.added - a.added);
  $('mySongs').replaceChildren(...mine.map(s => songRow(s.name, () => load(s.name, s.buffer), async () => {
    if (!confirm(`Delete "${s.name}" from this device?`)) return;
    await drop('songs', s.name);
    showLibrary();
  })));
  if (!mine.length) $('mySongs').append(note('Nothing yet. Use "Open song…" or drag a file onto the page.'));
  if (!$('library').open) $('library').showModal();

  $('repoSongs').replaceChildren(note('Loading…'));
  try {
    const res = await fetch(REPO_SONGS);
    if (!res.ok) throw new Error();
    const files = (await res.json()).filter(f => SONG_FILE.test(f.name));
    $('repoSongs').replaceChildren(...files.map(f => songRow(f.name, async () => load(f.name, await (await fetch(f.download_url)).arrayBuffer()))));
    if (!files.length) $('repoSongs').replaceChildren(note('No songs in the folder yet.'));
  } catch {
    $('repoSongs').replaceChildren(note('Could not reach GitHub. Check your internet and try again.'));
  }
}

// ---------- book ----------
// Pieces converted from the user's own method book, kept on this device only, listed in page order.
// Files named like Audiveris exports them: "page 034.mxl", or "page 034.mvt2.mxl" for a page's second piece.
const PASS = 90; // % right in Play along, at full speed, whole piece, every track on
let bookPiece = null; // name of the book piece that is open, if any
// Several books: a page of any book but the first is stored as "<book name>/<file name>" (bookIdOf / fileOf in book.js).
const bookName = id => id || localStorage.getItem('bookTitle') || 'My book'; // the first book is named in the Title box
let currentBook = localStorage.getItem('book') ?? ''; // the book shown in the Book window
const pieceLabel = name => { const [p, k] = pageOf(name); return p === Infinity ? fileOf(name).replace(SONG_FILE, '') : `Page ${p}${k > 1 ? ` · piece ${k}` : ''}`; };
async function bookEntries(book = currentBook) { // every page of a book, in page order
  return (await songStore('readonly', s => s.getAll(), 'book').catch(() => [])).filter(e => bookIdOf(e.name) === book).sort(byPage);
}
// A page titled "… (continued)" is the rest of the piece before it: they're listed, played and scored as one piece,
// whose best score, notes and title are kept on its first page.
const partsOf = new WeakMap(); // a piece's first page -> all its pages
async function bookPieces(book = currentBook) {
  const pieces = groupPieces(await bookEntries(book));
  for (const ps of pieces) partsOf.set(ps[0], ps);
  return pieces.map(ps => ps[0]);
}
const labelOf = e => { const ps = partsOf.get(e) ?? [e]; return ps.length > 1 ? `Pages ${pageOf(e.name)[0]}–${pageOf(ps.at(-1).name)[0]}` : pieceLabel(e.name); };
let bookLabel = ''; // "Page 12" or "Pages 104–105", for the piece that is open
const pieceTitle = e => `${bookName(bookIdOf(e.name))} – ${bookLabel}${e.title ? ` · ${e.title}` : ''}`;
async function openBookPiece(e) {
  if (!await load(e.name, e.buffer, e)) return;
  bookLabel = labelOf(e);
  $('title').textContent = pieceTitle(e);
  const pieces = await bookPieces(bookIdOf(e.name)), i = pieces.findIndex(p => p.name === e.name);
  $('prevPiece').hidden = $('nextPiece').hidden = false;
  $('prevPiece').disabled = i <= 0; $('nextPiece').disabled = i < 0 || i >= pieces.length - 1;
}
// Previous / Next beside the title: the neighbouring piece in page order.
async function stepPiece(dir) {
  const pieces = await bookPieces(bookIdOf(bookPiece)), next = pieces[pieces.findIndex(p => p.name === bookPiece) + dir];
  if (next) openBookPiece(next);
}
// Flag pieces that look badly recognised (few notes per bar, or note lengths a score can't draw, which also stops
// the score view) or can't be read, to compare with the printed page.
async function needsCheck(name, buffer) {
  try { const s = await parseSong(name, buffer); return s.odd > 0 || !!s.bars?.length && s.notes.length / s.bars.length < 1.5; } catch { return true; }
}
async function showBook() {
  const ids = [...new Set(['', ...(await songStore('readonly', s => s.getAllKeys(), 'book').catch(() => [])).map(bookIdOf), currentBook])];
  $('bookPick').replaceChildren(...ids.map(id => new Option(bookName(id), id, false, id === currentBook)));
  $('bookTitle').parentElement.hidden = currentBook !== ''; // other books are named when they're made
  for (const e of await bookEntries()) if (e.check === undefined) { // pages added before this check existed: check them once
    e.check = await needsCheck(e.name, e.buffer);
    await keep('book', e).catch(() => {});
  }
  const pieces = await bookPieces(), checkOf = e => partsOf.get(e).some(p => p.check);
  const passed = pieces.filter(e => e.best >= PASS).length, flagged = pieces.filter(checkOf).length;
  $('bookProgress').textContent = pieces.length ? `${passed} of ${pieces.length} passed${flagged ? ` · ${flagged} to check` : ''}` : '';
  $('bookList').replaceChildren(...pieces.map(e => {
    const label = labelOf(e), check = checkOf(e);
    const li = songRow(e.name, () => openBookPiece(e), async () => {
      if (!confirm(`Remove ${label} from the book?`)) return;
      for (const p of partsOf.get(e)) await drop('book', p.name);
      showBook();
    }, `${label}${e.title ? ` · ${e.title}` : ''}${e.best === undefined ? '' : e.best >= PASS ? ` – passed (${e.best}%)` : ` – best ${e.best}%`}${check ? ' – needs checking' : ''}`);
    const flag = document.createElement('button'); // "needs checking": compare it with the printed page, fix it, then mark it OK
    flag.textContent = check ? 'Mark OK' : 'Flag';
    flag.setAttribute('aria-label', `${check ? 'Mark as checked' : 'Flag as needs checking'}: ${label}`);
    flag.onclick = async () => { for (const p of partsOf.get(e)) { p.check = !check; await keep('book', p); } showBook(); };
    li.insertBefore(flag, li.lastChild);
    return li;
  }));
  if (!pieces.length) $('bookList').append(note('No pages yet. Use "Add pages…" and pick the files you converted (you can select many at once).'));
}
// A finished run of a book piece: keep the best score.
async function saveBest(name, pct) {
  const e = await songStore('readonly', s => s.get(name), 'book');
  if (e && pct > (e.best ?? -1)) { e.best = pct; await keep('book', e); }
}
$('bookTitle').value = localStorage.getItem('bookTitle') || 'My book';
$('bookTitle').onchange = e => { localStorage.setItem('bookTitle', e.target.value.trim() || 'My book'); showBook(); };
const pickBook = id => { currentBook = id; localStorage.setItem('book', id); showBook(); };
$('bookPick').onchange = e => pickBook(e.target.value);
$('newBook').onclick = () => {
  const name = prompt('Name of the new book, for example "Alfred Level 2":')?.trim().replaceAll('/', '-');
  if (name) pickBook(name); // it's listed once it has pages
};
// Delete book: removes every page of the book shown (from your account too, when signed in), with its scores and notes.
$('deleteBook').onclick = async () => {
  const pages = await bookEntries();
  if (!confirm(`Delete "${bookName(currentBook)}" and all ${pages.length} of its pages, scores and notes? This can't be undone.`)) return;
  for (const e of pages) await drop('book', e.name);
  pickBook('');
};
$('bookFiles').onchange = async e => {
  const picked = [...e.target.files], files = picked.filter(f => SONG_FILE.test(f.name)); e.target.value = '';
  navigator.storage?.persist?.();
  // shortcut: a re-added page replaces the old one and its best score; keep scores if re-converting pages becomes common
  for (const f of files) {
    const buffer = await f.arrayBuffer();
    const check = await needsCheck(f.name, buffer);
    await keep('book', { name: currentBook ? `${currentBook}/${f.name}` : f.name, buffer, check }).catch(err => alert(`Could not add ${f.name}: ${err.message}`));
  }
  // a .json of page notes, { "12": { "title": …, "tips": … } } by page number, or "12.2" for a page's 2nd piece,
  // fills titles and tips you haven't written yourself
  for (const f of picked.filter(f => /\.json$/i.test(f.name))) {
    let notes;
    try { notes = JSON.parse(await f.text()); } catch (err) { alert(`Could not read ${f.name}: ${err.message}`); continue; }
    for (const p of await bookEntries()) {
      const n = notesFor(notes, p.name);
      if (!n || (p.title || !n.title) && (p.tips || !n.tips)) continue; // nothing to fill in
      p.title ||= n.title; p.tips ||= n.tips;
      await keep('book', p).catch(() => {});
    }
  }
  showBook();
};
// Your own title and notes for a book page, in a panel beside the score; saved with the piece (and synced when signed in).
function showNotes(e) {
  $('pageNotes').hidden = !e; // set before the score is drawn, so it is laid out in the width that's left
  $('pageTitle').value = e?.title ?? ''; $('pageTips').value = e?.tips ?? '';
}
$('pageTitle').onchange = $('pageTips').onchange = async () => {
  const e = bookPiece && await songStore('readonly', s => s.get(bookPiece), 'book');
  if (!e) return;
  e.title = $('pageTitle').value.trim(); e.tips = $('pageTips').value;
  await keep('book', e);
  if (bookPiece === e.name) $('title').textContent = pieceTitle(e); // still on this piece (Next may have been tapped)
};
$('prevPiece').onclick = e => { e.currentTarget.blur(); stepPiece(-1); };
$('nextPiece').onclick = e => { e.currentTarget.blur(); stepPiece(1); };
$('bookNext').onclick = async () => {
  const next = (await bookPieces()).find(e => !(e.best >= PASS));
  if (!next) return alert('Every piece in the book is passed. Well done!');
  $('book').close(); openBookPiece(next);
};
$('bookBtn').onclick = async () => { await showBook(); if (!$('book').open) $('book').showModal(); };

function setSong(name, s, piece) {
  s.notes = s.notes.filter(n => n.midi >= LOW && n.midi <= HIGH);
  if (!s.notes.length) throw new Error('no piano notes found in this file');
  song = s; bookPiece = piece?.name ?? null;
  showNotes(piece);
  $('prevPiece').hidden = $('nextPiece').hidden = true;
  end = s.notes.reduce((e, n) => Math.max(e, n.time + n.duration), 0);
  s.longest = s.notes.reduce((l, n) => Math.max(l, n.duration), 0); // so drawing can skip notes long finished
  // metronome clicks: one bar of count-in before 0, then every beat; the lead-in is long enough for that bar
  const bar = s.bar || 4, beat = s.beat?.(1) > s.beat?.(0) ? s.beat : i => i * 0.5, d = beat(1) - beat(0);
  leadIn = Math.max(LEAD_IN, bar * d);
  s.clicks = [];
  for (let i = -bar, t; (t = i < 0 ? i * d : beat(i)) <= end; i++) s.clicks.push({ time: t, accent: i % bar === 0 });
  s.pedal ??= [];
  // which hand plays each track, and suggested fingering for tracks the score gives none
  // shortcut: a MIDI track holding both hands gets one hand (by its average pitch); split such tracks if they're common
  s.tracks.forEach((t, i) => {
    const ns = s.notes.filter(n => n.track === i);
    t.left = /left/i.test(t.name) || (!/right/i.test(t.name) && ns.reduce((a, n) => a + n.midi, 0) / ns.length < 60);
    autoFinger(ns, t.left); // fills in only the notes without a finger number
  });
  s.bars ??= s.clicks.filter(c => c.accent && c.time >= 0).map(c => c.time); // MIDI: bars from the time signature
  if (!s.bars.length) s.bars = [0];
  s.bpm ??= s.spq ? 60 / s.spq : 120;
  loop = {}; showLoop(); $('lastScore').textContent = '';
  lastTake = null; $('hearTake').checked = false; $('hearTake').disabled = true; showErrors([]); showSpeed();
  enabled.clear(); s.tracks.forEach((_, i) => enabled.add(i));
  $('title').textContent = name.replace(/\.\w+$/, '');
  $('tracks').replaceChildren('You play:', ...s.tracks.map((t, i) => {
    const label = document.createElement('label');
    label.innerHTML = `<input type="checkbox" checked><i style="background:${COLORS[i % COLORS.length]}"></i>`;
    label.append(t.name); // text node: names come from the file
    label.firstChild.onchange = e => { e.target.checked ? enabled.add(i) : enabled.delete(i); e.target.blur(); buildSteps(); };
    return label;
  }));
  $('seek').max = end;
  for (const id of ['play', 'restart', 'seek', 'loop', 'loopA', 'loopB']) $(id).disabled = false;
  clock = -leadIn;
  buildSteps();
  setPlaying(false);
  showScoreView();
}

// ---------- piano input (Web MIDI) ----------
function noteOn(m) {
  held.add(m); pressed.add(m); judge(m);
  if (song && playing && $('mode').value !== 'listen' && !hearingTake()) takeOpen.set(m, clock); // record your run
}
function noteOff(m) {
  held.delete(m);
  const t = takeOpen.get(m);
  if (t !== undefined) { takeOpen.delete(m); take.push({ midi: m, time: t, duration: Math.max(0.05, clock - t) }); }
}

async function connectMidi() {
  const status = $('midiStatus');
  if (!navigator.requestMIDIAccess) { status.textContent = 'This browser has no Web MIDI. Use Chrome or Edge.'; return; }
  try {
    const access = midiAccess = await navigator.requestMIDIAccess();
    const wire = () => { // re-run on plug/unplug so a piano connected later still works
      const names = [];
      for (const input of access.inputs.values()) {
        input.onmidimessage = ({ data: [s, m, v] }) => {
          const type = s & 0xf0;
          // some pianos send the notes the app plays on them back out; don't count those as the player's
          if (type === 0x90 && v > 0) { if (performance.now() - (sent.get(m) ?? -1e9) > 50) noteOn(m); }
          else if (type === 0x80 || type === 0x90) noteOff(m); // many pianos send note-on with velocity 0 as note-off
        };
        if (input.state === 'connected') names.push(input.name);
      }
      status.textContent = names.length ? `🎹 ${names.join(', ')}` : 'No piano found. Plug in the USB cable.';
      // Sound from: the first time a piano appears, play through it (its input and output share a name); then keep the user's pick
      const sel = $('out'), keep = sel.value, outs = [...access.outputs.values()].filter(o => o.state === 'connected');
      sel.replaceChildren(new Option('Browser', ''), ...outs.map(o => new Option(`🎹 ${o.name}`, o.id)));
      sel.value = outs.some(o => o.id === keep) ? keep : (!outPicked && outs.find(o => names.includes(o.name))?.id) || '';
    };
    access.onstatechange = wire;
    wire();
  } catch {
    status.textContent = 'MIDI access was blocked. Allow it in the address bar.';
  }
}

// Clicking keys on screen works too, for trying the app without a piano.
canvas.addEventListener('pointerdown', e => {
  const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  if (y < kbTop) return;
  const inKey = m => x >= keys[m].x && x < keys[m].x + keys[m].w;
  const m = MIDIS.find(m => keys[m].black && y < kbTop + (H - kbTop) * 0.62 && inKey(m)) ?? MIDIS.find(m => !keys[m].black && inKey(m));
  if (m === undefined) return;
  audio ??= new AudioContext();
  mouseKey = m; noteOn(m); play(m, 0.4);
});
addEventListener('pointerup', () => { scrubbing = false; if (mouseKey !== null) noteOff(mouseKey); mouseKey = null; });

// ---------- score view ----------
// The song's MusicXML engraved by OpenSheetMusicDisplay, with a column cursor on the notes being played and the
// current bar lightly shaded. The library (about 1.5 MB) loads only the first time this view is chosen.
// shortcut: tapping a bar doesn't jump there yet, and the app's suggested fingering isn't drawn in the score
// (only fingering written in the file is); add both if the score view becomes the main way to practise.
const OSMD_URL = 'https://cdn.jsdelivr.net/npm/opensheetmusicdisplay@3.0.0/build/opensheetmusicdisplay.min.js';
let osmdLib = null, osmd = null, scoreFor = null, stops = [], stopIdx = 0;
const loadOSMD = () => osmdLib ??= new Promise((ok, fail) => {
  const s = Object.assign(document.createElement('script'), { src: OSMD_URL });
  s.onload = () => ok(window.opensheetmusicdisplay);
  s.onerror = () => { osmdLib = null; s.remove(); fail(new Error('could not load the score library (are you online?)')); };
  document.head.append(s);
});
const scoreMsg = text => { $('scoreMsg').textContent = text; };

async function showScoreView() {
  const box = $('scoreView');
  box.hidden = $('view').value !== 'score';
  if (box.hidden || !song || scoreFor === song) return;
  const forSong = scoreFor = song; stops = [];
  $('osmd').hidden = true;
  if (!song.xml) return scoreMsg('This view needs a MusicXML score (.musicxml, .xml or .mxl). MIDI files have no sheet music: use Falling notes or Sheet music.');
  scoreMsg('Loading the score…');
  try {
    const lib = await loadOSMD();
    if (scoreFor !== forSong) return; // another song was opened meanwhile
    osmd ??= new lib.OpenSheetMusicDisplay($('osmd'), {
      autoResize: true, backend: 'svg', drawTitle: false, drawComposer: false, drawCredits: false, drawPartNames: false,
      cursorsOptions: [{ type: 0, color: '#2563eb', alpha: 0.45, follow: true },   // the column on the notes being played
                       { type: 3, color: '#60a5fa', alpha: 0.12, follow: false }], // the current bar, lightly shaded
      onRender: () => placeCursor(), // a re-render (window resized) puts the cursors back at the start
    });
    $('osmd').hidden = false;
    let caveat = '';
    try {
      await osmd.load(forSong.xml);
      if (scoreFor !== forSong) return; // another song was opened while this one loaded
      osmd.render();
    } catch (e) {
      // a scan's gaps (<forward>) of lengths no rest can show stop the engraver: draw it again without them.
      // Only the picture changes; playback and scoring read the file as it is.
      const d = new DOMParser().parseFromString(forSong.xml, 'application/xml');
      if (!d.querySelector('forward')) throw e;
      d.querySelectorAll('forward').forEach(f => f.remove());
      await osmd.load(new XMLSerializer().serializeToString(d));
      if (scoreFor !== forSong) return;
      osmd.render();
      caveat = 'Some gaps from the scan were left out of this picture, so a few notes may sit early in their bar. Check them against your book.';
    }
    // walk the score once with the cursor itself (it skips hidden notes) to learn when each stop is played
    osmd.FollowCursor = false; // no scrolling while walking
    const c0 = osmd.cursor, ts = [];
    for (c0.reset(); !c0.Iterator.EndReached && ts.length < 100000; c0.next()) ts.push(c0.Iterator.currentTimeStamp.RealValue);
    stops = cursorStops(ts, forSong.spq);
    osmd.cursors.forEach(c => c.show());
    scoreMsg(caveat);
    placeCursor();
  } catch (e) {
    if (scoreFor === forSong) { scoreFor = null; $('osmd').hidden = true; scoreMsg(`Could not show the score: ${e.message}`); }
  }
}

// Put the cursors on the stop for `clock` (after a jump, a new song or a re-render).
function placeCursor() {
  if (!osmd || !stops.length || $('scoreView').hidden) return;
  try {
    stopIdx = stopAt(stops, clock);
    moveCursors(stops[stopIdx].steps, true);
  } catch (e) { console.warn('score cursor', e); stops = []; } // never let the score break playback
}
// Move both cursors `moves` notes on (from the start if `reset`), then scroll the column into view once.
function moveCursors(moves, reset) {
  osmd.FollowCursor = false;
  for (const c of osmd.cursors) { if (reset) c.reset(); for (let k = 0; k < moves; k++) c.next(); }
  osmd.FollowCursor = true; // off by default in OSMD: without it the page doesn't scroll along
  osmd.cursor.update();
}
// While playing: move the cursors on when the clock reaches the next stop.
function followScore() {
  if ($('scoreView').hidden || stopIdx + 1 >= stops.length || stops[stopIdx + 1].time > clock + 1e-6) return;
  try {
    const next = stopAt(stops, clock), moves = stops[next].steps - stops[stopIdx].steps;
    stopIdx = next;
    moveCursors(moves, false);
  } catch (e) { console.warn('score cursor', e); stops = []; }
}

// Tap a bar in the score to jump to it. While the loop waits for its end (Loop tapped once), the tapped bar ends it.
$('osmd').addEventListener('click', e => {
  if (!osmd || !stops.length || !song?.spq) return;
  try {
    const gs = osmd.GraphicSheet, p = gs.svgToOsmd(gs.domToSvg({ x: e.clientX, y: e.clientY }));
    const inside = m => { const b = m?.PositionAndShape, a = b?.AbsolutePosition;
      return a && p.x >= a.x + b.BorderLeft && p.x <= a.x + b.BorderRight && p.y >= a.y + b.BorderTop && p.y <= a.y + b.BorderBottom; };
    const hit = gs.MeasureList.flat().find(inside);
    if (!hit) return;
    const sm = hit.parentSourceMeasure, start = sm.AbsoluteTimestamp.RealValue * 4 * song.spq;
    const stop = start + sm.Duration.RealValue * 4 * song.spq;
    if (loop.a !== undefined && loop.b === undefined && stop > loop.a + 0.5) { loop.b = Math.min(stop, end); showLoop(); seek(loop.a); }
    else seek(start);
  } catch (err) { console.warn('score tap', err); }
});

// ---------- controls ----------
$('file').onchange = e => { const f = e.target.files[0]; if (f) openFile(f); e.target.value = ''; };
$('libraryBtn').onclick = showLibrary;
$('play').onclick = () => setPlaying(!playing);
$('restart').onclick = () => seek(-leadIn);
// Loop: first tap marks the start (A), second tap the end (B) and jumps back to A, third tap clears it.
// Times shown and typed as m:ss, with tenths when needed (1:05.5).
const mmss = t => { t = Math.round(t * 10) / 10; const s = (t % 60).toFixed(t % 1 ? 1 : 0); return `${Math.floor(t / 60)}:${s.padStart(t % 1 ? 4 : 2, '0')}`; };
const parseTime = text => { const m = /^\s*(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(text); return m ? +(m[1] || 0) * 60 + +m[2] : null; };
function showLoop() {
  $('loop').firstChild.textContent = loop.b !== undefined ? 'Stop loop' : loop.a !== undefined ? 'Loop: tap at the end' : 'Loop';
  $('loopA').value = loop.a !== undefined ? mmss(loop.a) : '';
  $('loopB').value = loop.b !== undefined ? mmss(loop.b) : '';
}
// Loop button: first tap marks the start (A), second tap the end (B) and jumps back to A, third tap stops looping.
function tapLoop() {
  if (loop.b !== undefined) loop = {};
  else if (loop.a === undefined) loop = { a: Math.max(0, clock) };
  else if (Math.min(clock, end) > loop.a + 0.5) { loop.b = Math.min(clock, end); seek(loop.a); }
  showLoop();
}
$('loop').onclick = e => { tapLoop(); e.currentTarget.blur(); }; // blur: so Space goes back to play/pause
// Loop song: play the whole song over and over (each pass is scored like a normal run). A loop between times still wins.
const repeatSong = () => $('repeat').getAttribute('aria-pressed') === 'true';
const toggleRepeat = () => $('repeat').setAttribute('aria-pressed', !repeatSong());
$('repeat').onclick = e => { toggleRepeat(); e.currentTarget.blur(); };
// Or type the times: both boxes filled in = loop between them (either order); a box left empty or unreadable is ignored.
function typedLoop() {
  const clamp = t => Math.max(0, Math.min(t, end));
  let a = parseTime($('loopA').value), b = parseTime($('loopB').value);
  if (a === null && b === null) { loop = {}; return showLoop(); }
  if (a !== null && b !== null) {
    [a, b] = [clamp(Math.min(a, b)), clamp(Math.max(a, b))];
    if (b - a >= 0.5) { loop = { a, b }; seek(a); }
  } else if (a !== null) loop = { a: clamp(a) };
  showLoop(); // also tidies what was typed, or puts back the old times if it couldn't be read
}
$('loopA').onchange = $('loopB').onchange = typedLoop;
$('out').onchange = e => { outPicked = true; silence(); e.target.blur(); };
$('metro').onchange = e => e.target.blur();
addEventListener('pagehide', silence); // a reload mid-song would otherwise leave notes stuck on the piano
$('mode').onchange = () => song && seek(clock);
// Speed as a percentage and as beats per minute (the song's tempo times the speed).
function showSpeed() { const v = +$('speed').value; $('speedOut').textContent = `${Math.round(v * 100)}%${song ? ` · ${Math.round(song.bpm * v)} BPM` : ''}`; }
$('speed').oninput = showSpeed;
$('trainer').onchange = e => e.target.blur();
$('seek').addEventListener('pointerdown', () => { scrubbing = true; });
$('seek').oninput = e => seek(+e.target.value);
addEventListener('keydown', e => {
  if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); setPlaying(!playing); return; }
  // shortcuts: P play / pause, S restart, O loop, A loop song; L / R / B = left hand, right hand, both; arrows = 5 s back / on; [ and ] = loop start / end;
  // J / K = previous / next book piece
  if (!song || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, select, textarea')) return;
  const hand = { KeyL: t => t.left, KeyR: t => !t.left, KeyB: () => true }[e.code];
  const step = { KeyJ: 'prevPiece', KeyK: 'nextPiece' }[e.code];
  if (step) { if (!$(step).hidden && !$(step).disabled) $(step).click(); }
  else if (e.code === 'KeyP') setPlaying(!playing);
  else if (e.code === 'KeyS') seek(-leadIn);
  else if (e.code === 'KeyO') tapLoop();
  else if (e.code === 'KeyA') toggleRepeat();
  else if (hand) {
    const pick = song.tracks.map((t, i) => hand(t) ? i : -1).filter(i => i >= 0);
    if (!pick.length) return;
    enabled.clear(); pick.forEach(i => enabled.add(i));
    $('tracks').querySelectorAll('input').forEach((c, i) => { c.checked = enabled.has(i); });
    buildSteps();
  } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); seek(clock + (e.code === 'ArrowLeft' ? -5 : 5)); }
  else if (e.code === 'BracketLeft') { loop = { a: Math.max(0, clock) }; showLoop(); }
  else if (e.code === 'BracketRight' && loop.a !== undefined && clock > loop.a + 0.5) { loop.b = Math.min(clock, end); showLoop(); seek(loop.a); }
});
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) openFile(f); });
addEventListener('resize', layout);

// ---------- updates ----------
// Compare the files this page runs with the server's copy. Fetching with cache:'reload' also refreshes the
// browser cache, so the Update button's reload is guaranteed to get the new version.
const FILES = ['index.html', 'app.js', 'musicxml.js', 'pedal.js', 'score.js', 'fingering.js', 'cursor.js', 'book.js', 'cloud.js', 'firebase-config.js', 'style.css'];
const snapshot = cache => Promise.all(FILES.map(f => fetch(f, { cache }).then(r => r.text()))).then(t => t.join('\0'));
const running = snapshot('force-cache');
async function checkForUpdate() {
  try { if (await snapshot('reload') !== await running) $('update').hidden = false; } catch { /* offline: try next time */ }
}
setInterval(checkForUpdate, 5 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });
$('update').onclick = () => location.reload();
$('view').onchange = e => { e.target.blur(); showScoreView(); }; // blur: so Space goes back to play/pause

// ---------- account ----------
// Sign in with Google to keep My songs, the Book and best scores on every device (only once firebase-config.js is filled in).
async function syncCloud() {
  const failed = [];
  for (const kind of ['songs', 'book']) {
    const { up, gone, keep: both } = syncPlan(await songStore('readonly', s => s.getAll(), kind), await cloudAll(kind));
    await Promise.all(up.map(e => cloudPut(kind, e).catch(() => failed.push(e.name))));
    for (const name of gone) await songStore('readwrite', s => s.delete(name), kind);
    for (const e of both) if (!failed.includes(e.name)) await songStore('readwrite', s => s.put({ ...e, synced: true }), kind);
  }
  if (failed.length) alert(`Kept on this device only (too big, or no connection – tried again next time): ${failed.join(', ')}`);
  if ($('book').open) showBook();
  if ($('library').open) showLibrary();
}
const account = $('account');
startCloud(async u => {
  account.hidden = false;
  account.title = u ? `Signed in as ${u.email}. Your songs, book and scores are kept in your account.` : 'Sign in with Google to keep your songs, book and scores on every device';
  account.textContent = u ? 'Syncing…' : 'Sign in';
  account.disabled = !!u;
  if (u) await syncCloud().catch(e => alert(`Could not sync with your account: ${e.message}`));
  account.textContent = u ? 'Sign out' : 'Sign in';
  account.disabled = false;
}).catch(e => console.warn('Sign-in unavailable:', e));
account.onclick = e => {
  e.currentTarget.blur();
  (signedIn() ? signOut() : signIn()).catch(err => { if (err.code !== 'auth/popup-closed-by-user') alert(`Sign-in failed: ${err.message}`); });
};

layout();
connectMidi();
requestAnimationFrame(frame);
