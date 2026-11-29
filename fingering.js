// Suggested fingering for one hand when the score has none (1 = thumb … 5 = little finger).
// The hand stays in a five-key position and moves only when the coming notes don't fit, to the nearest
// position that holds as many of them as possible.
// shortcut: no thumb-under / finger-over crossings and no black-key rules; a teacher's fingering in the score is better

const WHITE = [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6]; // semitone -> white-key place in the octave, black keys halfway
export const whitePos = m => Math.floor(m / 12) * 7 + WHITE[m % 12];

// notes: one hand's notes in time order. left: the left hand (its finger 5 is the low one).
// Sets n.finger on notes that have none; finger numbers already there (from the score) are kept and fix the hand's place.
export function autoFinger(notes, left) {
  const chords = [];
  for (const n of notes) { const c = chords.at(-1); if (c && n.time - c[0].time < 0.05) c.push(n); else chords.push([n]); }
  const span = ns => { const w = ns.map(n => whitePos(n.midi)); return [Math.min(...w), Math.max(...w)]; };
  const set = (n, k) => { if (!n.finger) n.finger = String(left ? 5 - Math.max(0, Math.min(4, k)) : Math.max(0, Math.min(4, k)) + 1); }; // k = 0: lowest finger
  let p = null; // white-key place under the lowest finger
  for (let i = 0; i < chords.length; i++) {
    const given = chords[i].find(n => n.finger >= 1 && n.finger <= 5); // the score's own number for this chord
    if (given) {
      p = Math.floor(whitePos(given.midi)) - (left ? 5 - given.finger : given.finger - 1);
      for (const n of chords[i]) set(n, Math.floor(whitePos(n.midi) - p));
      continue;
    }
    let [lo, hi] = span(chords[i]);
    if (hi - lo > 4) { // a chord wider than the hand: spread the fingers over it
      for (const n of chords[i]) set(n, Math.round((whitePos(n.midi) - lo) / (hi - lo) * 4));
      p = null; continue;
    }
    const fits = c => { const [l, h] = span(c); return l >= p && h < p + 5; };
    // one key past the hand, then straight back: the end finger reaches and the hand stays (Alfred's "reach 5 down to B")
    const reach = p !== null && lo >= p - 1 && hi < p + 6 && (i + 1 === chords.length || fits(chords[i + 1]));
    if (!reach && (p === null || lo < p || hi >= p + 5)) {
      for (let j = i + 1; j < chords.length; j++) { // take in the coming chords while they fit in five keys
        const [l, h] = span(chords[j]);
        if (Math.max(hi, h) - Math.min(lo, l) > 4) break;
        lo = Math.min(lo, l); hi = Math.max(hi, h);
      }
      p = Math.floor(Math.min(lo, Math.max(hi - 4, p ?? (left ? hi - 4 : lo)))); // nearest to where the hand was; at first the thumb takes the top (left) or bottom (right) note, like C position
    }
    for (const n of chords[i]) set(n, Math.min(4, Math.floor(whitePos(n.midi) - p)));
  }
}
