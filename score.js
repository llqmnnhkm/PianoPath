// Scoring one practice run: which of the player's notes were struck in time, and how many keys were wrong.
// notes: the player's notes in time order. Times are song seconds; win = how early or late a key may be.

export function newRun(notes, from) {
  const i = notes.findIndex(n => n.time >= from - 1e-6);
  // misses / wrongs: song times of missed notes and wrong keys, to show where the trouble is
  return { notes, next: i < 0 ? notes.length : i, ok: 0, due: 0, wrong: 0, off: 0, offN: 0, hits: new Set(), misses: [], wrongs: [] };
}

// A key went down at song time `clock`. Returns the note it matched, or counts it as wrong.
export function strike(run, midi, clock, win) {
  for (let i = run.next; i < run.notes.length && run.notes[i].time <= clock + win; i++) {
    const n = run.notes[i];
    if (n.midi === midi && !run.hits.has(n) && Math.abs(n.time - clock) <= win) { run.hits.add(n); return n; }
  }
  run.wrong++; run.wrongs.push(clock);
}

// Close every note that starts before `until`: right if it was struck, missed if not.
export function settle(run, until) {
  for (; run.next < run.notes.length && run.notes[run.next].time < until; run.next++) {
    const n = run.notes[run.next];
    run.due++;
    if (run.hits.has(n)) run.ok++; else run.misses.push(n.time);
  }
}
