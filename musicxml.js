// MusicXML -> { notes: [{ midi, time, duration, track, finger? }], tracks: [{ name }], pedal, beat, bar }, times in seconds.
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

export function parseMusicXML(doc) {
  // shortcut: one tempo and one time signature for the whole piece, repeats played once, dynamics ignored
  // (notes get no velocity); upgrade to a tempo map / repeat expansion if songs need it
  const tempo = parseFloat(doc.querySelector('sound[tempo]')?.getAttribute('tempo')) || 120;
  const spq = 60 / tempo; // seconds per quarter note
  const [bar, beatType] = ['time > beats', 'time > beat-type'].map(s => parseInt(doc.querySelector(s)?.textContent) || 4);
  const notes = [], tracks = [], trackIds = new Map(), cc = [], bars = []; // bars: start of each measure, in seconds

  doc.querySelectorAll('part').forEach((part, p) => {
    const partName = doc.querySelector(`score-part[id="${part.id}"] part-name`)?.textContent || `Part ${p + 1}`;
    let divisions = 1, pos = 0, chordStart = 0; // pos in quarter notes
    let zeroDivisions = false; // Audiveris sometimes writes <divisions>0</divisions>: then note lengths come from their <type>
    const tied = new Map(); // "track:midi" -> note still waiting for its tie stop

    for (const measure of part.querySelectorAll(':scope > measure')) {
      let far = pos; // furthest point any voice reaches in this measure
      if (p === 0) bars.push(pos * spq);
      for (const el of measure.children) {
        const num = sel => parseFloat(el.querySelector(sel)?.textContent) || 0;
        const dur = (zeroDivisions && el.tagName === 'note' && typeLength(el)) || num(':scope > duration') / divisions;
        if (el.tagName === 'attributes' && el.querySelector('divisions')) {
          zeroDivisions = !(num('divisions') > 0);
          if (!zeroDivisions) divisions = num('divisions');
        }
        else if (el.tagName === 'backup') pos -= dur;
        else if (el.tagName === 'forward') { pos += dur; far = Math.max(far, pos); }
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
            const finger = el.querySelector(':scope > notations technical fingering')?.textContent.trim();
            if (finger) note.finger = finger;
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
  return { notes, tracks, pedal, beat: i => i * 4 / beatType * spq, bar, spq, bars };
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

// Pages of one piece, each its own MusicXML, as one score: every later page's measures are appended to the same
// part of the first page, then measures are renumbered 1, 2, 3… One page comes back unchanged.
// shortcut: parts are matched by position; a later page with more parts than the first loses the extra ones
export function joinScores([doc, ...rest]) {
  if (!rest.length) return doc;
  const parts = [...doc.querySelectorAll('part')];
  for (const d of rest) d.querySelectorAll('part').forEach((p, i) => parts[i]?.append(...[...p.querySelectorAll(':scope > measure')].map(m => doc.importNode(m, true))));
  for (const p of parts) p.querySelectorAll(':scope > measure').forEach((m, i) => m.setAttribute('number', i + 1));
  return doc;
}
