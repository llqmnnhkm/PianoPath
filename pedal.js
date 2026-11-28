// Sustain pedal: a note released while the pedal (MIDI CC 64) is down keeps sounding until the pedal comes up.

// cc: [{ time, value }] with value 0–1, as @tonejs/midi gives it. Returns [[down, up], …] in seconds.
// shortcut: a pedal still down at the end of the file is ignored; cap it at song end if such files show up
export function pedalSpans(cc) {
  const spans = [];
  let down = null;
  for (const c of [...cc].sort((a, b) => a.time - b.time)) {
    if (c.value >= 0.5 && down === null) down = c.time;
    else if (c.value < 0.5 && down !== null) { spans.push([down, c.time]); down = null; }
  }
  return spans;
}

// Sets n.sound = seconds the note rings, only on notes the pedal holds longer (others keep n.duration).
export function applyPedal(notes, spans) {
  for (const n of notes) {
    const end = n.time + n.duration, up = spans.find(([d, u]) => d <= end && end < u)?.[1];
    if (up !== undefined) n.sound = up - n.time;
  }
  return notes;
}
