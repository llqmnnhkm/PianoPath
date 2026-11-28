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

### 📚 Library

- **My songs:** every song you open is saved in the browser on that device, so you can reopen it from the Library. Tap 🗑 to remove one. These songs are not shared with other devices.
- **PianoPath songs:** files in this repo's [`songs/`](songs) folder. They show up on every device. To add one, go to the folder on GitHub, choose **Add file → Upload files**, then commit. The repo is public, so only upload songs you're allowed to share, such as public-domain pieces or your own arrangements.

## Practising

- **You play:** tick the tracks you want to play, for example only the right hand. With **App plays other parts** on, the app plays the unticked parts for you.
- **View → Sheet music:** notes scroll along a grand staff (treble and bass) to the red play line, to practise reading music. Each note has a bar showing how long to hold it, and black keys show as ♯. **View → Falling notes** drops bars onto the keys instead. Both views work with every mode.
- **Updates:** when a new version is published, an **Update available** button appears. Tap it to refresh. There's no need to close the app.
- **Wait for me:** the notes stop at the red line until you press every key of that chord.
- **Play along:** the song keeps going.
- **Listen:** the app plays the whole song, including your parts, so you can hear how it should sound before you practise.
- **Speed:** slow a song down to learn it, then speed it back up.
- **Keyboard colours:** green means correct and held. Amber means a key that isn't in the song right now. A track's colour means press this key now.
- Press **Space** to play or pause. Drag the bar to jump around the song.

## Run locally

It's a static site with no build step. Serve the folder over HTTP, because ES modules don't load from `file://`:

```
python -m http.server 8000
```

Then open http://localhost:8000. Web MIDI works on `localhost` and HTTPS only.

The parser test is at http://localhost:8000/test/test.html and should show three `PASS` lines.

## Known limits

- MusicXML uses one tempo for the whole piece. Repeats are played only once.
- MIDI drum tracks are ignored.
- The sheet view places notes by pitch and time. It is not fully engraved notation: no beams, rests or key signatures.
