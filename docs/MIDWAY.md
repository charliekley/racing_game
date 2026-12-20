# Midnight Midway

## Play

Open Tilt-Kart-Solo.html locally in a desktop browser with WebGL 2. Choose a track and click Start race. Press Space to skip the flyover. Drive with W, A, S and D. Hold Space to drift, release to boost, use E for an item and R for a trick. Esc returns to the course list. M toggles audio and the square brackets change music volume.

The standalone edition uses one keyboard and computer opponents. Rebuild it from the project root with `node tools/solo.mjs`. For phone multiplayer use the full HTTPS host as described in README.md. For a local keyboard smoke test use `NO_SSL=1 npx vite --port 5174` and open http://localhost:5174/host/?drive=1&racers=12&track=8.

## Course design

The new ninth race adds a 1.68 km night carnival to the Grand Prix. The first bend frames the moving wheel. A low hump leads to a banked reversal. The road climbs 24 m before a downhill kicker, and the last third passes through illuminated arches with a double hump. Eight boost pads reward lining up corner exits. The road is 16 m wide to give heavier karts room on the reversals.

The route is in src/track/tracks/midnightMidway.ts. Feature positions use fractional control point indices. The scenery in src/render/env/midway.ts batches static geometry by cell. Counter-rotated cabins stay upright on the wheel. The opening camera in src/render/fx/intro.ts clears the arches. When moving the track, check the wheel, canopies and intro coordinates together.

For future tracks, test the sight line from the back row, establish a recognizable landmark at the first turn, alternate climbs and technical sections, and place jumps where the landing is visible. Check balance across classes before adding more hazards. Use the original four tracks and Midway for examples of apex boards. Check every new prop from the chase camera in four-way split.

## Music

Each of the nine tracks, the lobby and results has an original 32-bar arrangement. The eight-bar hook returns with a second instrument answering alternate phrases, followed by a quieter bridge and a full reprise. The last lap adds an octave layer at the existing faster pace. Edit the melodies, chords and grooves in src/audio/songs.ts and the overtone recipes in src/audio/synth.ts.

Midway-Sampler.mp3 contains browser-rendered excerpts in this order. Midnight Midway opens with 16 bars. Ember Peaks, Dockside Loop, Cloud Garden, Switchback Summit, Autumn Speedway, Mushroom Valley, Rainbow Route, Palm Plaza, lobby and results follow with eight bars each. The sampler isolates music and normalizes the peaks of individual excerpts.

## Verification and follow-up

Chromium ran with software WebGL. Automated drivers advanced the simulation between rendered views on every course in solo and split screen. The screenshots are useful for sight lines, not hardware frame rates. Synthetic motion events covered left, neutral and right. The remote PeerJS connection was unavailable. Real sensor permissions, phone pairing, speaker balance at race volume and hardware frame timing still need a live check. See docs/NEXT.md for remaining art and tuning work.
