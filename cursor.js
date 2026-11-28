// Where the score cursor stops, in song seconds. The score renderer walks a score with its repeats played out,
// but PianoPath plays every bar once, so only stops further along than all earlier ones are kept.
// timestamps: the renderer's position at each step, in whole notes. spq: seconds per quarter note.
// Returns [{ time, steps }]: steps = how many moves from the start reach that stop.
export function cursorStops(timestamps, spq) {
  const stops = [];
  let max = -Infinity;
  timestamps.forEach((ts, i) => {
    const time = ts * 4 * spq;
    if (time > max + 1e-9) { stops.push({ time, steps: i }); max = time; }
  });
  return stops;
}

// Index of the last stop at or before `t` (0 before the first one).
export function stopAt(stops, t) {
  let lo = 0, hi = stops.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (stops[mid].time <= t + 1e-6) lo = mid; else hi = mid - 1; }
  return lo;
}
