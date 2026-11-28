// Sustain pedal: a note released while the pedal (MIDI CC 64) is down keeps sounding until the pedal comes up.
// cc: [{ time, value }] with value 0–1, as @tonejs/midi gives it. Sets n.sound = seconds the note should ring.
// shortcut: a pedal still down at the end of the file is ignored; cap it at song end if such files show up
export function applyPedal(notes, cc) {
  const held = []; // [down, up] times
  let down = null;
  for (const c of [...cc].sort((a, b) => a.time - b.time)) {
    if (c.value >= 0.5 && down === null) down = c.time;
    else if (c.value < 0.5 && down !== null) { held.push([down, c.time]); down = null; }
  }
  for (const n of notes) {
    const end = n.time + n.duration;
    n.sound = (held.find(([d, u]) => d <= end && end < u)?.[1] ?? end) - n.time;
  }
  return notes;
}
