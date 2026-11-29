// MusicXML -> { notes: [{ midi, time, duration, track, finger? }], tracks: [{ name }], pedal, beat, bar, elOf }, times in seconds.
// elOf: note -> its <note> element, so the app's finger numbers can be written into the score.
// beat(i) = time of beat i, bar = beats per bar, pedal = [[down, up], …].
import { pedalSpans, applyPedal } from './pedal.js';
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const TYPE = { breve: 8, whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125, '64th': 0.0625 }; // quarters

// A note's length in quarters from its written type, dots and tuplet ratio (for files whose <duration> can't be trusted).
function typeLength(el) {
  const base = TYPE[el.querySelector(':scope > type')?.textContent.trim()];
  if (base === undefined) return null;
  const dots = el.querySelectorAll(':scope > dot').length, tm = el.querySelector(':scope > time-modification');
  const ratio = tm ? (parseFloat(tm.querySelector('normal-notes')?.textContent) || 1) / (parseFloat(tm.querySelector('actual-notes')?.textContent) || 1) : 1;
  return base * (2 - 0.5 ** dots) * ratio;
}
// Lengths (in quarters) a score can draw: plain, dotted or double-dotted note values, and (for notes) their triplets.
// A gap (<forward>) is drawn as a hidden rest, which can't be a triplet.
const PLAIN = Object.values(TYPE).flatMap(b => [b, b * 1.5, b * 1.75]), DRAWABLE = PLAIN.flatMap(q => [q, q * 2 / 3]);
const near = list => q => list.some(d => Math.abs(d - q) < 1e-6), drawable = near(DRAWABLE), plain = near(PLAIN);

export function parseMusicXML(doc) {
  // shortcut: one tempo and one time signature for the whole piece, repeats played once, dynamics ignored
  // (notes get no velocity); upgrade to a tempo map / repeat expansion if songs need it
  const tempo = parseFloat(doc.querySelector('sound[tempo]')?.getAttribute('tempo')) || 120;
  const spq = 60 / tempo; // seconds per quarter note
  const [bar, beatType] = ['time > beats', 'time > beat-type'].map(s => parseInt(doc.querySelector(s)?.textContent) || 4);
  // a scan's finger numbers are often misread (Audiveris reads a printed 1 as 4, or 0): drop them, the app suggests its own
  if ([...doc.querySelectorAll('encoding > software')].some(s => /audiveris/i.test(s.textContent))) doc.querySelectorAll('fingering').forEach(f => f.remove());
  const elOf = new Map();
  const notes = [], tracks = [], trackIds = new Map(), cc = [], bars = []; // bars: start of each measure, in seconds
  let odd = 0; // notes, rests or gaps whose length a score can't draw (a sign of a bad scan; the score view trips on them)

  doc.querySelectorAll('part').forEach((part, p) => {
    const partName = doc.querySelector(`score-part[id="${part.id}"] part-name`)?.textContent || `Part ${p + 1}`;
    let divisions = 1, pos = 0, chordStart = 0; // pos in quarter notes
    let zeroDivisions = false; // Audiveris sometimes writes <divisions>0</divisions>: then note lengths come from their <type>
    const tied = new Map(); // "track:midi" -> note still waiting for its tie stop

    for (const measure of part.querySelectorAll(':scope > measure')) {
      const barStart = pos;
      let far = pos; // furthest point any voice reaches in this measure
      if (p === 0) bars.push(pos * spq);
      for (const el of measure.children) {
        const num = sel => parseFloat(el.querySelector(sel)?.textContent) || 0;
        const dur = (zeroDivisions && el.tagName === 'note' && typeLength(el)) || num(':scope > duration') / divisions;
        if (el.tagName === 'attributes' && el.querySelector('divisions')) {
          zeroDivisions = !(num('divisions') > 0);
          if (!zeroDivisions) divisions = num('divisions');
        }
        // with <divisions>0</divisions> a backup's length means nothing: voices restart at the bar start, and forwards are dropped
        else if (el.tagName === 'backup') pos = zeroDivisions ? barStart : pos - dur;
        else if (el.tagName === 'forward') { if (!zeroDivisions) { pos += dur; far = Math.max(far, pos); if (!plain(dur)) odd++; } }
        else if (el.tagName === 'direction') {
          const t = (pos + num(':scope > offset') / divisions) * spq;
          for (const ped of el.querySelectorAll('pedal')) {
            const type = ped.getAttribute('type');
            if (type === 'stop' || type === 'change') cc.push({ time: t, value: 0 });
            // pressed just after the chord, as pianists do, so the notes ending here aren't held over
            if (type === 'start' || type === 'change') cc.push({ time: t + 0.01, value: 1 });
          }
        }
        else if (el.tagName === 'note' && !el.querySelector(':scope > grace, :scope > cue')) {
          const isChord = !!el.querySelector(':scope > chord');
          const start = isChord ? chordStart : pos;
          if (!isChord) { chordStart = pos; pos += dur; far = Math.max(far, pos); }
          if (!zeroDivisions && !drawable(dur)) odd++;
          const step = el.querySelector('pitch > step')?.textContent;
          if (!step) continue; // rest or unpitched

          const midi = (num('pitch > octave') + 1) * 12 + STEP[step] + num('pitch > alter');
          const staff = num(':scope > staff') || 1;
          const id = `${p}:${staff}`;
          if (!trackIds.has(id)) {
            trackIds.set(id, tracks.length);
            const hand = ['right hand', 'left hand'][staff - 1] || `staff ${staff}`;
            tracks.push({ name: part.querySelector('staff') ? `${partName} – ${hand}` : partName });
          }
          const track = trackIds.get(id), key = `${track}:${midi}`;
          const ties = [...el.querySelectorAll(':scope > tie')].map(t => t.getAttribute('type'));

          let note = ties.includes('stop') && tied.get(key);
          if (note) note.duration = (start + dur) * spq - note.time;
          else {
            notes.push(note = { midi, time: start * spq, duration: dur * spq, track });
            elOf.set(note, el);
            const finger = el.querySelector(':scope > notations technical fingering')?.textContent.trim();
            if (/^[1-5]$/.test(finger)) note.finger = finger; // scans can misread it as 0 or 6
          }
          if (ties.includes('start')) tied.set(key, note); else tied.delete(key);
        }
      }
      pos = far; // the next measure starts where the longest voice ended, even if the last voice written is shorter
    }
  });

  notes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  const pedal = pedalSpans(cc);
  applyPedal(notes, pedal);
  return { notes, tracks, pedal, beat: i => i * 4 / beatType * spq, bar, spq, bars, odd, elOf };
}

// Write a finger number into a <note> that has none, so the engraved score shows it.
export function addFinger(el, finger) {
  if (!el || el.querySelector('fingering')) return;
  const doc = el.ownerDocument, child = (parent, tag, before = null) => parent.querySelector(`:scope > ${tag}`) ?? parent.insertBefore(doc.createElement(tag), before);
  const technical = child(child(el, 'notations', el.querySelector(':scope > lyric, :scope > play')), 'technical'); // notations go before lyrics
  technical.appendChild(doc.createElement('fingering')).textContent = finger;
}

// .mxl is a zip holding the MusicXML; read its central directory and inflate with the browser's DecompressionStream.
export async function unzipMxl(buffer) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer), text = b => new TextDecoder().decode(b);
  let end = buffer.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a valid .mxl file');

  const files = {};
  for (let i = v.getUint16(end + 10, true), p = v.getUint32(end + 16, true); i--; ) {
    const nameLen = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    files[text(bytes.subarray(p + 46, p + 46 + nameLen))] = {
      method: v.getUint16(p + 10, true),
      data: bytes.subarray(start, start + v.getUint32(p + 20, true)),
    };
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }

  const read = f => {
    if (!f) throw new Error('.mxl file is missing its score');
    if (f.method === 0) return text(f.data);
    return new Response(new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
  const container = new DOMParser().parseFromString(await read(files['META-INF/container.xml']), 'application/xml');
  return read(files[container.querySelector('rootfile')?.getAttribute('full-path')]);
}

// One page as one two-staff part. Audiveris often splits a page's staves into several parts, and pages of one piece
// split differently, so before joining, each later part's bar goes into the first part's bar: after a <backup> to the
// bar start, on staff 2 if it was a bass-clef part (its own staves kept if it had two), lengths in the first part's units.
function foldParts(doc) {
  const [first, ...others] = doc.querySelectorAll('part');
  if (!others.length) return;
  const kid = (el, tag) => [...el.children].find(c => c.tagName === tag);
  const make = (tag, text) => { const e = doc.createElement(tag); if (text !== undefined) e.textContent = text; return e; };
  const len = el => +(kid(el, 'duration')?.textContent ?? 0);
  const advances = el => el.tagName === 'forward' || (el.tagName === 'note' && !kid(el, 'chord') && !kid(el, 'grace'));
  const bars = p => [...p.querySelectorAll(':scope > measure')];
  const divsOf = p => { let d = 1; return bars(p).map(m => { const v = m.querySelector('attributes > divisions'); if (v) d = +v.textContent; return d; }); };
  const div0 = divsOf(first), firstBars = bars(first), firstTwo = !!first.querySelector('staves');
  // a single-staff part goes on the staff its clef says (bass = 2, the left hand) – the first part too, so a page
  // that starts with a left-hand-only line doesn't put the left hand on the right hand's track
  const staffByClef = p => { let staff = '1'; for (const m of bars(p)) for (const el of m.children) {
    if (el.tagName === 'attributes') { const s = el.querySelector('clef > sign')?.textContent; if (s) staff = s === 'F' ? '2' : '1'; }
    else if (el.tagName === 'note') (kid(el, 'staff') ?? el.appendChild(make('staff'))).textContent = staff;
  } };
  for (const p of [first, ...others]) if (!p.querySelector('staves')) staffByClef(p); // two-staff parts keep their staves
  others.forEach((part, j) => {
    const divs = divsOf(part), voiceOff = 4 * (j + 1);
    bars(part).forEach((m, i) => {
      const into = firstBars[i] ?? (firstBars[i] = first.appendChild(make('measure'))); // parts can differ in bar count
      div0[i] ??= div0.at(-1) ?? 1; // a bar added that way keeps the first part's last divisions
      let pos = 0, moved = 0; // where the first part's bar ends, and how far into the moved bar we are (first part's units)
      for (const el of into.children) pos += el.tagName === 'backup' ? -len(el) : advances(el) ? len(el) : 0;
      into.append(make('backup')); into.lastChild.append(make('duration', Math.max(0, pos)));
      for (const el of [...m.children]) {
        if (!['note', 'backup', 'forward', 'direction'].includes(el.tagName)) continue; // its clefs already set each note's staff
        const d = kid(el, 'duration');
        if (d && divs[i] > 0) d.textContent = Math.round(+d.textContent * div0[i] / divs[i]);
        else if (d && el.tagName === 'note') d.textContent = Math.round((typeLength(el) ?? 0) * div0[i]); // <divisions>0</divisions>
        else if (d && el.tagName === 'backup') d.textContent = moved; // …where a backup goes back to the bar start
        else if (d) continue; // …and a forward has no usable length
        moved += el.tagName === 'backup' ? -len(el) : advances(el) ? len(el) : 0;
        const v = el.tagName === 'note' && kid(el, 'voice'); if (v) v.textContent = +v.textContent + voiceOff;
        into.append(el);
      }
    });
    doc.querySelector(`score-part[id="${part.id}"]`)?.remove();
    part.remove();
  });
  // the first part now holds a treble staff (1) and a bass staff (2); its own clef belongs to the staff its notes went on
  const at = firstBars[0]?.querySelector('attributes');
  if (at && !firstTwo) {
    at.insertBefore(make('staves', '2'), at.querySelector('clef'));
    at.querySelector('clef:not([number])')?.setAttribute('number', at.querySelector('clef > sign')?.textContent === 'F' ? '2' : '1');
    for (const [n, sign, line] of [['1', 'G', '2'], ['2', 'F', '4']]) if (!at.querySelector(`clef[number="${n}"]`)) {
      const c = make('clef'); c.setAttribute('number', n); c.append(make('sign', sign), make('line', line)); at.append(c);
    }
  }
}

// Pages of one piece, each its own MusicXML, as one score: every later page's measures are appended to the first
// page's part, then measures are renumbered 1, 2, 3… One page comes back unchanged.
export function joinScores([doc, ...rest]) {
  if (!rest.length) return doc;
  [doc, ...rest].forEach(foldParts);
  const parts = [...doc.querySelectorAll('part')];
  for (const d of rest) d.querySelectorAll('part').forEach((p, i) => parts[i]?.append(...[...p.querySelectorAll(':scope > measure')].map(m => doc.importNode(m, true))));
  for (const p of parts) p.querySelectorAll(':scope > measure').forEach((m, i) => m.setAttribute('number', i + 1));
  return doc;
}
