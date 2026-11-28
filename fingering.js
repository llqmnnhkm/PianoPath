// Suggested fingering for one hand when the score has none (1 = thumb … 5 = little finger).
// The hand stays in a five-key position and moves only when the coming notes don't fit, to the nearest
// position that holds as many of them as possible.
// shortcut: no thumb-under / finger-over crossings and no black-key rules; a teacher's fingering in the score is better

const WHITE = [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6]; // semitone -> white-key place in the octave, black keys halfway
export const whitePos = m => Math.floor(m / 12) * 7 + WHITE[m % 12];

// notes: one hand's notes in time order. left: the left hand (its finger 5 is the low one). Sets n.finger.
export function autoFinger(notes, left) {
  const chords = [];
  for (const n of notes) { const c = chords.at(-1); if (c && n.time - c[0].time < 0.05) c.push(n); else chords.push([n]); }
  const span = ns => { const w = ns.map(n => whitePos(n.midi)); return [Math.min(...w), Math.max(...w)]; };
  const set = (n, k) => { n.finger = String(left ? 5 - k : k + 1); }; // k = 0 for the lowest finger
  let p = null; // white-key place under the lowest finger
  for (let i = 0; i < chords.length; i++) {
    let [lo, hi] = span(chords[i]);
    if (hi - lo > 4) { // a chord wider than the hand: spread the fingers over it
      for (const n of chords[i]) set(n, Math.round((whitePos(n.midi) - lo) / (hi - lo) * 4));
      p = null; continue;
    }
    if (p === null || lo < p || hi >= p + 5) {
      for (let j = i + 1; j < chords.length; j++) { // take in the coming chords while they fit in five keys
        const [l, h] = span(chords[j]);
        if (Math.max(hi, h) - Math.min(lo, l) > 4) break;
        lo = Math.min(lo, l); hi = Math.max(hi, h);
      }
      p = Math.floor(Math.min(lo, Math.max(hi - 4, p ?? lo))); // nearest to where the hand was
    }
    for (const n of chords[i]) set(n, Math.min(4, Math.floor(whitePos(n.midi) - p)));
  }
}
