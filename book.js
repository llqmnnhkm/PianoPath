// Book pages: their order, which pages make one piece, and which notes-file entry belongs to a page.
// Names look like Audiveris exports: "page 034.mxl", or "page 034.mvt2.mxl" for the page's second piece;
// a page of any book but the first is stored as "<book name>/<file name>".

export const bookIdOf = name => name.includes('/') ? name.slice(0, name.indexOf('/')) : ''; // '' = the first book
export const fileOf = name => name.slice(name.indexOf('/') + 1);

// [page, piece] from a name; names without a page number sort after all pages
export const pageOf = name => {
  const m = /page\s*0*(\d+)(?:\.mvt(\d+))?/i.exec(fileOf(name));
  return m ? [+m[1], +(m[2] || 1)] : [Infinity, 0];
};
export const byPage = (a, b) => { const [p, k] = pageOf(a.name), [q, l] = pageOf(b.name); return p - q || k - l || a.name.localeCompare(b.name); };

// Entries in page order -> pieces, each the list of its pages. A page titled "… (continued)" is the rest of the piece
// before it, but only when it is the next page: if that page is missing, so is the start of this piece.
export function groupPieces(entries) {
  const pieces = [];
  for (const e of entries) {
    const prev = pieces.at(-1)?.at(-1);
    if (/\(continued\)\s*$/i.test(e.title ?? '') && prev && pageOf(e.name)[0] - pageOf(prev.name)[0] <= 1) pieces.at(-1).push(e);
    else pieces.push([e]);
  }
  return pieces;
}

// The notes-file entry for a page: "12.2" for its second piece; a page's first piece may also use plain "12".
export const notesFor = (notes, name) => { const [p, k] = pageOf(name); return notes[`${p}.${k}`] ?? (k === 1 ? notes[p] : undefined); };

// A notes-file entry n onto page p: fills a title or tips you haven't written yourself; "hands" (where the hands rest,
// from the book) and "pics" (pages whose pictures to show, like [8, 10]) always take the file's.
// Returns whether p changed, so only changed pages are saved.
export function fillNotes(p, n) {
  if (!n || !(!p.title && n.title || !p.tips && n.tips || n.hands && n.hands !== p.hands || n.pics && `${n.pics}` !== `${p.pics}`)) return false;
  p.title ||= n.title; p.tips ||= n.tips; p.hands = n.hands ?? p.hands; p.pics = n.pics ?? p.pics;
  return true;
}
