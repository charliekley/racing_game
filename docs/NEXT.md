# Tilt Kart | Playtest handoff

Use the racing_game folder from the new archive. The original base commit is e92845c404079777eecbe85305c7836aff3efaf5. Keep the original drivers and courses, the laptop host, and the phone steering workflow.

## Start here

- With an existing installation, run `npm run dev` in racing_game. Open the HTTPS host page on the laptop and join from the phone with the QR code. Follow README.md for the self-signed certificate.
- On an offline Linux copy, unzip the supplied dependencies inside racing_game. If extraction flattened symlinks in node_modules/.bin, the equivalent entry points are `node node_modules/typescript/bin/tsc --noEmit`, `node node_modules/vitest/vitest.mjs run` and `node node_modules/vite/bin/vite.js build`. Use the same Vite entry point with `--host` for phone play.
- For desktop development, try `/host/?drive=1&track=0` and `/host/?drive=4&racers=12&track=3`. Use track numbers 0 through 8. Use track 8 for Midnight Midway.

## First playtest

1. Test both grips on Safari and Android Chrome. Calibrate at rest, hold a shallow curve, flick for a trick without changing roll, then turn quickly in the opposite direction. Check for steering kicks on trick input and overshoot when centring. If needed, tune the 85 ms rejection window in wheelGravity.ts and the intent response in steering.ts. Preserve the zero-smoothing option.
2. Run a four-player race on the target laptop with 12 racers. Record frame times at the start, a crowded drift, the cannon and a photo finish. Check High and Low, particularly around the sector gates, drift marks and the start board. Verify that the road remains visible through the highest jumps. Look for scenery intersecting gate feet and check the camera at the Dockside overpass.
3. Listen on a TV and laptop. Check the shifts near 11, 19 and 25 m/s. Check road hiss, grass, gravel, and the drift whistle against music in four-player split screen. Tune the relative levels in drivetrain.ts after listening.
4. Ask new players whether they can see the next turn and decide between an exit boost or a tighter drift. Start with the first four tracks. Watch the gust on Cloud Garden and the lead-in to the summit ski jump. Log where people fall or miss items before moving control points.
5. Check thumbnails on a small phone, switch characters rapidly, then rotate mid-pick. The selected kart should always match the final driver. Check the vector fallback briefly on a throttled connection.

## Art and later refinements

- Preview all combinations in Tilt-Kart-Garage.html. The game loads a shared portrait sheet and a four-kart sheet for the selected driver. Each sheet comes from the original game meshes. After editing a model, run `node tools/render-cards.mjs` from racing_game with the locked dependencies and ImageMagick's convert available. Commit the resulting WebP sheets in src/controller/art with the mesh changes. The normal build requires no image tools.
- Revisit the fox cheek transition, simplify Mabel’s trunk rings, and try a more distinctive profile for the two headset drivers. Keep accessories clear of the Mudlark roll cage. Run the clearance tests after geometry edits.
- Consider a distinct finish-board animation for each venue. Check legibility in a quarter-screen viewport before adding lettering.
- After a round of real races, run the optional long 48-loadout balance sweep with `BALANCE_SWEEP=1 npx vitest run src/sim/balance.test.ts`. Keep all existing thresholds.
