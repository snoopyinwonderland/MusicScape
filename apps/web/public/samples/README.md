# Instrument samples

Piano, music box and cello notes from the FluidR3_GM SoundFont by Frank Wen, rendered per note by
gleitz/midi-js-soundfonts (https://github.com/gleitz/midi-js-soundfonts).

The FluidR3_GM samples are distributed under
[Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/).
Keep this attribution and the licence link when redistributing these files.

One sample every three semitones: `<instrument>/<midi>.mp3`.

| Instrument | MIDI range | Files | Obtained from |
|---|---|---|---|
| `piano` | 21–108 (A0–C8) | 30 | copied unchanged from MusicSearch `public/samples/piano/` |
| `cello` | 36–81 (C2–A5) | 16 | copied unchanged from MusicSearch `public/samples/cello/` |
| `music_box` | 60–105 (C4–A7) | 16 | downloaded 2026-12-03 from `gleitz.github.io/midi-js-soundfonts/FluidR3_GM/music_box-mp3/`, renamed from note names (C4, Eb4, …) to MIDI numbers |

The player picks the nearest sample (at most one semitone away inside the range) and shifts its
playback rate. Melodies are moved by whole octaves into each instrument's comfortable register.
