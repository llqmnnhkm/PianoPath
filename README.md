# 🎹 PianoPath

A falling-notes piano tutor that runs in the browser. Connect your digital piano with a USB cable. Notes drop toward the keyboard and show which key to press. In **Wait for me** mode the song pauses until you play the right key or chord.

**Live app:** https://llqmnnhkm.github.io/PianoPath/

## Connecting your piano

1. Plug the piano's **USB-B port** (the square "printer cable" port) into your device. Use a USB-B → USB-C cable for phones, tablets and newer laptops, or USB-B → USB-A for older ones.
2. Open the app in **Chrome or Edge** (Windows, macOS, Android, ChromeOS). Allow MIDI access when the browser asks.
3. The piano's name appears at the top right. You can plug it in before or after you open the page.

Notes:
- **iPhone/iPad and Safari do not support Web MIDI**, so the piano can't connect there. On-screen keys still work.
- A piano with only round **5-pin MIDI** ports needs a USB-MIDI adapter.
- No piano? Click the keys on screen to try the app.

## Songs

| You have | What to do |
|---|---|
| A MIDI file (`.mid`, `.midi`) | Click **Open song…** or drag the file onto the page. |
| Sheet music as MusicXML (`.musicxml`, `.xml`, `.mxl`) | Same as MIDI. Piano scores split into right-hand and left-hand tracks. |
| Sheet music as a PDF or photo | Convert it first. Open the PDF in [MuseScore](https://musescore.org) (it has a free PDF import) or [Audiveris](https://github.com/Audiveris/audiveris). Then use **File → Export → MusicXML**. Check the notes, because automatic recognition makes mistakes. |

**MIDI alone is enough.** Every view and mode works with it. MusicXML is better when you have it, because left and right hand always come out as separate tracks. Some MIDI files put both hands on one track, and then you can't practise one hand alone.

### Library

- **My songs:** every song you open is saved in the browser on that device, so you can reopen it from the Library. Tap **Delete** to remove one. These songs are not shared with other devices unless you sign in (see Sync below).
- **Book** (its own button next to Library): for working through a method book you own, page by page. Convert the pages yourself (for example with Audiveris), then tap **Add pages…** and select all the files at once.
  - Files named `page 034.mxl`, or `page 034.mvt2.mxl` for a page's second piece, are listed in page order. Other names are listed after them.
  - You **pass** a piece by playing it from the start in **Play along**, at 100% speed, with every track ticked, and getting at least 90% right. Each piece shows your best score.
  - Pieces that look badly recognised (very few notes per bar, or note lengths no score can show, which also stop **Score with cursor**) or can't be read are marked **needs checking** when you add them. Compare them with your printed page, fix them in Audiveris or MuseScore, and tap **Mark OK**. **Flag** marks any other piece. Pages Audiveris couldn't read at all aren't in the list.
  - In **Score with cursor**, a book piece has a box beside the score for the page's title and your own notes and tips. They're saved with the piece, show in the Book list and beside the title, and are synced when you're signed in. To fill many pages at once, pick a notes file (`.json`, like `{ "12": { "title": "…", "tips": "…" } }` by page number, or `"12.2"` for the second piece on page 12) in **Add pages…**. It only fills in titles and tips you haven't written yourself.
  - **Pictures:** to show a picture from the book under a page's notes (like the hand-position diagram), cut it from your scan, name it after the page (`page 008.jpg`), and pick it in **Add pages…** with the pages or on its own. It shows with the page's first piece and is synced with it when you're signed in, so keep pictures small (under about 500 KB). Picking a new picture for a page replaces the old one.
  - A page whose title ends in **(continued)** is joined to the piece before it: the pages are listed, played and scored as one piece (like "Pages 104–105"). Its best score, title and notes are kept on the first page.
  - **More than one book:** tap **New book…**, give it a name (like "Alfred Level 2"), then **Add pages…**. Switch books with the **Book** list. Each book has its own pages, notes and progress. The first book is named in the **Title** box. **Delete book** removes the book shown, with all its pages, scores and notes (from your account too, when signed in).
  - **Next piece** opens the first piece you haven't passed yet. While a book piece is open, **Previous** and **Next** beside its title move to the neighbouring pieces in page order. Give the book a title in the **Title** box.
  - Like My songs, the book stays in this browser on this device only, or in your own account if you sign in. Never upload a copyrighted book's pages to `songs/`.
- **PianoPath songs:** files in this repo's [`songs/`](songs) folder. They show up on every device. To add one, go to the folder on GitHub, choose **Add file → Upload files**, then commit. The repo is public, so only upload songs you're allowed to share, such as public-domain pieces or your own arrangements.

## Practising

- **You play:** tick the tracks you want to play, for example only the right hand. With **App plays other parts** on, the app plays the unticked parts for you.
- **View → Sheet music:** notes scroll along a grand staff (treble and bass) to the red play line, to practise reading music. Each note has a bar showing how long to hold it, and black keys show as ♯. **View → Falling notes** drops bars onto the keys instead. Both views work with every mode.
- **View → Score with cursor:** shows the real engraved score, like printed sheet music, with a blue column on the notes being played and the current bar lightly shaded. The page scrolls along by itself. It needs a MusicXML file (MIDI files have no score) and an internet connection the first time, to load the score library. Finger numbers show above the right hand's notes and below the left hand's: the same numbers as on the falling bars. If a scanned page has gaps the score can't draw, it's drawn without them and a note above the score says so; playing and scoring still follow the file as it is.
- **Updates:** when a new version is published, an **Update available** button appears. Tap it to refresh. There's no need to close the app.
- **Wait for me:** the notes stop at the red line until you press every key of that chord.
- **Play along:** the song keeps going.
- **Listen:** the app plays the whole song, including your parts, so you can hear how it should sound before you practise.
- **Speed:** slow a song down to learn it, then speed it back up.
- **Loop:** tap it at the start of a hard part, then again at its end. The app jumps back to the start each time it reaches the end. Tap **Stop loop** to end it.
  - Or type the times in the **From** and **to** boxes, like `0:12` and `0:20`, or `1:05.5`. Plain seconds such as `75` work too. Clear both boxes to stop looping.
  - The time next to the seek bar (for example `0:12 / 1:30`) shows where you are in the song.
  - In **Score with cursor**, tap a bar to jump to it. To loop bars: tap the first bar, tap **Loop**, then tap the last bar.
- **Trouble spots:** after each run, bars where you missed notes or hit wrong keys show in red on the strip under the seek bar. Darker red means more mistakes. **Practise worst bar** loops the bar with the most.
- **Speed trainer:** tick it, set Speed lower (for example 60%), choose **Play along**, and loop a section. Each pass with 90% or more right speeds the next one up by 5%, until 100%.
- **Hear my last run:** after a run, tick it and press Play to hear what you played, with the app playing the other parts. In Falling notes, your notes show as amber outlines over the bars. Untick it to practise again.
- **Speed in BPM:** next to the percentage, Speed shows the beats per minute at that speed. The round light next to Metronome flashes on every beat (orange on the first beat of a bar), with or without the click.
- **Keyboard shortcuts:** **P** play or pause, **S** restart, **O** loop (same as tapping the button), **A** Loop song (the whole song over and over; blue when on), **L** left hand only, **R** right hand only, **B** both hands, **←** / **→** jump 5 seconds, **[** loop start, **]** loop end, **J** / **K** previous / next book piece, **Space** play or pause.
- **Score:** while you play, the bar under the buttons counts the right notes, the missed ones and the wrong keys. In **Play along** a key counts as right up to 0.2 seconds early or late, and the score also shows how early or late you are on average. When the song ends, or at the end of each loop, the result stays next to it as **Last run**. Jumping in the song starts a new run.
- **Sound from:** choose your piano to hear the app's parts on the piano itself instead of the browser. The app picks your piano automatically when it connects. Notes are played as loud or soft as the MIDI file says.
- **Metronome:** tick it to hear a click on every beat, with the first beat of each bar higher. Every song starts with a one-bar count-in, which is silent while **Loop song** is on (unless the metronome is ticked).
- **Pedal:** when the song uses the sustain pedal, a grey **Ped** strip shows when to hold it down. It's at the left edge in Falling notes and under the staves in Sheet music.
- **Fingers:** finger numbers, 1 (thumb) to 5 (little finger), show in a white circle on each falling bar, or next to the note in sheet music.
  - If a MusicXML score has fingering, the app uses it. Where only some notes have numbers, the app fills in the rest, keeping your hand where the score's numbers put it.
  - Finger numbers in a file made by Audiveris are ignored, because scans often misread them (a printed 1 read as 4, or as 0). The app suggests its own instead.
  - Otherwise, including for every MIDI file, the app suggests fingering. It keeps your hand over five white keys and moves it only when the next notes don't fit. It never passes the thumb under or a finger over, so a teacher's fingering may be better for fast scales.
  - Which hand plays a track comes from its name ("left hand") or, for MIDI, from how low its notes are.
- **Key names:** every white key shows its letter (C, D, E, F, G, A, B) at the bottom. Each C also shows its octave, so **C4** is middle C.
- **Keyboard colours:** the right hand's notes are green and the left hand's are blue; a key in that colour means press it now. Dark green means correct and held. Amber means a key that isn't in the song right now.
- Press **Space** to play or pause. Drag the bar to jump around the song.

### Sync between devices (optional)

With a Firebase project set up, a **Sign in** button appears. Each person signs in with their own Google account, and My songs, the Book and best scores are copied to that account and onto every device they sign in on. Each account sees only its own songs and book: to use a book, each person converts their own copy. Add, re-add or delete pieces while you're signed in. Otherwise a deleted piece comes back at the next sign-in, and a re-added (fixed) page is replaced by the account's old copy. On a shared computer, the first person to sign in gets the pieces added before anyone signed in.

Setting it up (once, about 10 minutes):

1. At [console.firebase.google.com](https://console.firebase.google.com), create a project. Google Analytics isn't needed. Stay on the free **Spark** plan, so there is never a bill.
2. **Build → Authentication → Get started → Google**, turn it on, and save. Under **Settings → Authorized domains**, add `llqmnnhkm.github.io`.
3. **Build → Firestore Database → Create database**, in production mode. On its **Rules** tab, paste this with your own Google addresses, then **Publish**:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /users/{uid}/{kind}/{name} {
         allow read, write: if request.auth.uid == uid
           && request.auth.token.email in ['you@gmail.com', 'cousin@gmail.com'];
       }
     }
   }
   ```

   Only those two accounts can store anything, and each one only in their own folder.
4. **Project settings → General → Your apps → Web (`</>`)**, register an app (no Hosting), and copy the `firebaseConfig = { … }` values into [`firebase-config.js`](firebase-config.js). These values aren't secret, because the rules above decide who can read or write.

A file over 1 MB can't be stored in the account and stays on its device only. The book title isn't synced.

## Run locally

It's a static site with no build step. Serve the folder over HTTP, because ES modules don't load from `file://`:

```
python -m http.server 8000
```

Then open http://localhost:8000. Web MIDI works on `localhost` and HTTPS only.

The parser test is at http://localhost:8000/test/test.html and should show seventeen `PASS` lines. Or run `python test/run.py`, which opens that page in headless Edge or Chrome and prints the result (exit code 1 if a test fails). In Claude Code, `.claude/settings.json` runs it after every edit to a `.js` file or the test page.

## Known limits

- MusicXML uses one tempo for the whole piece. Repeats are played only once. Dynamics (p, f) are ignored, so all notes play at the same volume.
- The metronome uses the song's first time signature only. A song that starts with a pickup bar gets its accented click in the wrong place.
- MIDI drum tracks are ignored.
- The sheet view places notes by pitch and time. It is not fully engraved notation: no beams, rests or key signatures.
