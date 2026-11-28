import { Midi } from 'https://esm.sh/@tonejs/midi@2.0.28';
import { parseMusicXML, unzipMxl } from './musicxml.js';
import { applyPedal } from './pedal.js';

const $ = id => document.getElementById(id);
const canvas = $('stage'), ctx = canvas.getContext('2d');
const LOW = 21, HIGH = 108, LOOKAHEAD = 3, LEAD_IN = 2; // 88 keys; seconds of notes visible; seconds before the first note
const MIDIS = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i);
const COLORS = ['#4ade80', '#60a5fa', '#f472b6', '#facc15', '#a78bfa', '#fb923c', '#2dd4bf', '#f87171'];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const isBlack = m => [1, 3, 6, 8, 10].includes(m % 12);

let song = null, end = 0, steps = [], stepIdx = 0, soundIdx = 0;
let clock = 0, playing = false, last = performance.now(), scrubbing = false, mouseKey = null, audio;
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
  let wi = 0;
  for (const m of MIDIS) keys[m] = isBlack(m) ? { x: wi * ww - ww * 0.3, w: ww * 0.6, black: true } : { x: wi++ * ww, w: ww };
}

// Falling view: bars drop onto their key.
function drawBar(n, color, mine) {
  const pps = kbTop / LOOKAHEAD, k = keys[n.midi], y = kbTop - (n.time - clock) * pps, h = Math.max(n.duration * pps, 4);
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(k.x + 1, y - h, k.w - 2, h, 4); ctx.fill();
  if (mine && k.w > 12 && h > 16) { ctx.fillStyle = '#0f1115'; ctx.fillText(NAMES[n.midi % 12], k.x + k.w / 2, y - 3); }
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
function drawSheetNote(n, color) {
  const g = gap(), d = (Math.floor(n.midi / 12) - 1) * 7 + LETTER[n.midi % 12], y = yOf(d);
  const x = PLAY_X + (n.time - clock) * (W - PLAY_X) / LOOKAHEAD;
  ctx.fillStyle = '#71717a'; // ledger lines above/below the staves and for middle C
  for (let l = 40; l <= d; l += 2) ctx.fillRect(x - g, yOf(l), g * 2, 1);
  for (let l = 16; l >= d; l -= 2) ctx.fillRect(x - g, yOf(l), g * 2, 1);
  if (d === 28) ctx.fillRect(x - g, y, g * 2, 1);
  ctx.fillStyle = color;
  ctx.fillRect(x, y - g * 0.12, Math.max(0, n.duration * (W - PLAY_X) / LOOKAHEAD - g * 1.5), g * 0.24); // how long to hold; gap keeps repeated notes apart
  ctx.beginPath(); ctx.ellipse(x, y, g * 0.62, g * 0.45, -0.35, 0, 7); ctx.fill();
  if (isBlack(n.midi)) { ctx.font = `${g * 1.3}px serif`; ctx.fillText('♯', x - g * 1.3, y); }
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  const sheet = $('view').value === 'sheet', active = new Map(); // midi -> color of keys you should be holding now
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, kbTop); ctx.clip();
  ctx.fillStyle = '#1c2029';
  if (sheet) drawStaff();
  else for (let m = 24; m <= HIGH; m += 12) ctx.fillRect(keys[m].x, 0, 1, kbTop); // octave guides at each C
  ctx.font = '600 11px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = sheet ? 'middle' : 'bottom';
  for (const n of song?.notes || []) {
    if (n.time > clock + LOOKAHEAD) break;
    if (n.time + n.duration < clock) continue;
    const mine = enabled.has(n.track), color = COLORS[n.track % COLORS.length];
    if (mine && n.time <= clock + 0.001) active.set(n.midi, color);
    ctx.globalAlpha = mine ? 1 : 0.3;
    (sheet ? drawSheetNote : drawBar)(n, color, mine);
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
    if (m % 12 === 0) { ctx.fillStyle = '#71717a'; ctx.fillText('C' + (m / 12 - 1), k.x + k.w / 2, H - 4); }
  }
  for (const m of MIDIS) if (keys[m].black) {
    ctx.fillStyle = fill(m, '#18181b'); ctx.fillRect(keys[m].x, kbTop, keys[m].w, (H - kbTop) * 0.62);
  }
}

// ---------- playback ----------
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1); last = now; // clamp so a background tab doesn't jump ahead
  if (song && playing) {
    const speed = +$('speed').value;
    let next = clock + dt * speed;
    const step = steps[stepIdx];
    if ($('mode').value === 'wait' && step && next >= step.time) {
      if ([...step.keys].every(k => pressed.has(k))) { stepIdx++; pressed.clear(); }
      else next = step.time; // freeze until every key of this chord has been struck
    }
    clock = next;
    for (; soundIdx < song.notes.length && song.notes[soundIdx].time <= clock; soundIdx++) {
      const n = song.notes[soundIdx];
      if ($('mode').value === 'listen' || ($('sound').checked && !enabled.has(n.track))) tone(n.midi, (n.sound ?? n.duration) / speed);
    }
    if (clock > end + 1) setPlaying(false);
    if (!scrubbing) $('seek').value = clock;
  }
  draw();
  requestAnimationFrame(frame);
}

function seek(t) {
  clock = Math.max(-LEAD_IN, Math.min(t, end));
  const at = list => { const i = list.findIndex(x => x.time >= clock - 1e-6); return i < 0 ? list.length : i; };
  stepIdx = at(steps); soundIdx = at(song.notes); pressed.clear();
  $('seek').value = clock;
}

// Group the player's notes into steps: notes starting within 50 ms form one chord to press together.
function buildSteps() {
  steps = [];
  for (const n of song.notes) if (enabled.has(n.track)) {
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
    if (clock >= end) seek(-LEAD_IN);
  }
  $('play').textContent = playing ? '⏸ Pause' : '▶ Play';
}

function tone(m, dur) {
  if (!audio) return;
  const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
  o.type = 'triangle'; o.frequency.value = 440 * 2 ** ((m - 69) / 12);
  // low per-note volume so ~16 notes at once stay under 1.0 and don't crackle
  g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.4);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur + 0.4);
}

// ---------- loading songs ----------
async function load(name, buffer) {
  try {
    if (/\.midi?$/i.test(name)) {
      const midi = new Midi(buffer), tracks = midi.tracks.filter(t => t.notes.length && !t.instrument.percussion);
      const notes = tracks.flatMap((t, i) => t.notes.map(n => ({ midi: n.midi, time: n.time, duration: n.duration, track: i })));
      // the pedal is often recorded on one hand's track only, but it holds both hands
      applyPedal(notes, midi.tracks.flatMap(t => t.controlChanges[64] || []));
      setSong(name, {
        tracks: tracks.map((t, i) => ({ name: t.name || t.instrument.name || `Track ${i + 1}` })),
        notes: notes.sort((a, b) => a.time - b.time || a.midi - b.midi),
      });
    } else if (/\.(musicxml|xml|mxl)$/i.test(name)) {
      const xml = /\.mxl$/i.test(name) ? await unzipMxl(buffer) : new TextDecoder().decode(buffer);
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      if (doc.querySelector('parsererror')) throw new Error('not valid MusicXML');
      setSong(name, parseMusicXML(doc));
    } else throw new Error('use a .mid, .midi, .musicxml, .xml or .mxl file');
    return true;
  } catch (e) {
    alert(`Could not open ${name}: ${e.message}`);
  }
}

// ---------- library ----------
// My songs: files the user opened, kept in this browser's IndexedDB.
const db = new Promise((ok, fail) => {
  const r = indexedDB.open('pianopath', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'name' });
  r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
});
async function songStore(mode, fn) { // run one request on the songs store
  const req = fn((await db).transaction('songs', mode).objectStore('songs'));
  return new Promise((ok, fail) => { req.onsuccess = () => ok(req.result); req.onerror = () => fail(req.error); });
}
async function openFile(file) {
  const buffer = await file.arrayBuffer();
  if (!await load(file.name, buffer)) return;
  navigator.storage?.persist?.(); // ask the browser not to clear saved songs when space is low
  songStore('readwrite', s => s.put({ name: file.name, buffer, added: Date.now() }))
    .catch(e => alert(`Song opened but not saved to the library: ${e.message}`));
}

// PianoPath songs: whatever is in the repo's songs/ folder, listed through the GitHub API.
// shortcut: repo name is fixed and the API allows 60 unauthenticated calls/hour per IP; switch to a songs/index.json if that's ever hit
const REPO_SONGS = 'https://api.github.com/repos/llqmnnhkm/PianoPath/contents/songs';
const SONG_FILE = /\.(mid|midi|musicxml|xml|mxl)$/i;

function songRow(name, open, remove) {
  const li = document.createElement('li'), btn = document.createElement('button');
  btn.textContent = '🎵 ' + name.replace(SONG_FILE, ''); // text, not HTML: names come from files
  btn.onclick = async () => { $('library').close(); await open(); };
  li.append(btn);
  if (remove) {
    const del = document.createElement('button');
    del.textContent = '🗑'; del.setAttribute('aria-label', `Delete ${name}`);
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
    await songStore('readwrite', st => st.delete(s.name));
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

function setSong(name, s) {
  s.notes = s.notes.filter(n => n.midi >= LOW && n.midi <= HIGH);
  if (!s.notes.length) throw new Error('no piano notes found in this file');
  song = s;
  end = s.notes.reduce((e, n) => Math.max(e, n.time + n.duration), 0);
  enabled.clear(); s.tracks.forEach((_, i) => enabled.add(i));
  $('title').textContent = name.replace(/\.\w+$/, '');
  $('tracks').replaceChildren('You play:', ...s.tracks.map((t, i) => {
    const label = document.createElement('label');
    label.innerHTML = `<input type="checkbox" checked><i style="background:${COLORS[i % COLORS.length]}"></i>`;
    label.append(t.name); // text node: names come from the file
    label.firstChild.onchange = e => { e.target.checked ? enabled.add(i) : enabled.delete(i); buildSteps(); };
    return label;
  }));
  $('seek').max = end;
  for (const id of ['play', 'restart', 'seek']) $(id).disabled = false;
  clock = -LEAD_IN;
  buildSteps();
  setPlaying(false);
}

// ---------- piano input (Web MIDI) ----------
function noteOn(m) { held.add(m); pressed.add(m); }
function noteOff(m) { held.delete(m); }

async function connectMidi() {
  const status = $('midiStatus');
  if (!navigator.requestMIDIAccess) { status.textContent = '⚠ This browser has no Web MIDI. Use Chrome or Edge.'; return; }
  try {
    const access = await navigator.requestMIDIAccess();
    const wire = () => { // re-run on plug/unplug so a piano connected later still works
      const names = [];
      for (const input of access.inputs.values()) {
        input.onmidimessage = ({ data: [s, m, v] }) => {
          const type = s & 0xf0;
          if (type === 0x90 && v > 0) noteOn(m);
          else if (type === 0x80 || type === 0x90) noteOff(m); // many pianos send note-on with velocity 0 as note-off
        };
        if (input.state === 'connected') names.push(input.name);
      }
      status.textContent = names.length ? `🎹 ${names.join(', ')}` : 'No piano found. Plug in the USB cable.';
    };
    access.onstatechange = wire;
    wire();
  } catch {
    status.textContent = '⚠ MIDI access was blocked. Allow it in the address bar.';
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
  mouseKey = m; noteOn(m); tone(m, 0.4);
});
addEventListener('pointerup', () => { scrubbing = false; if (mouseKey !== null) noteOff(mouseKey); mouseKey = null; });

// ---------- controls ----------
$('file').onchange = e => { const f = e.target.files[0]; if (f) openFile(f); e.target.value = ''; };
$('libraryBtn').onclick = showLibrary;
$('play').onclick = () => setPlaying(!playing);
$('restart').onclick = () => seek(-LEAD_IN);
$('mode').onchange = () => song && seek(clock);
$('speed').oninput = e => { $('speedOut').textContent = Math.round(e.target.value * 100) + '%'; };
$('seek').addEventListener('pointerdown', () => { scrubbing = true; });
$('seek').oninput = e => seek(+e.target.value);
addEventListener('keydown', e => { if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); setPlaying(!playing); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) openFile(f); });
addEventListener('resize', layout);

// ---------- updates ----------
// Compare the files this page runs with the server's copy. Fetching with cache:'reload' also refreshes the
// browser cache, so the Update button's reload is guaranteed to get the new version.
const FILES = ['index.html', 'app.js', 'musicxml.js', 'style.css'];
const snapshot = cache => Promise.all(FILES.map(f => fetch(f, { cache }).then(r => r.text()))).then(t => t.join('\0'));
const running = snapshot('force-cache');
async function checkForUpdate() {
  try { if (await snapshot('reload') !== await running) $('update').hidden = false; } catch { /* offline: try next time */ }
}
setInterval(checkForUpdate, 5 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });
$('update').onclick = () => location.reload();
$('view').onchange = e => e.target.blur(); // so Space goes back to play/pause

layout();
connectMidi();
requestAnimationFrame(frame);
