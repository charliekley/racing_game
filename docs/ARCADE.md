# Tilt Kart | Arcade update

## Running this version

Keep the repository root at the level containing package.json, src and .github. This source archive omits dependencies and build output. Existing installations can reuse the same dependencies. For a keyboard race on the development server, open /host/?drive=1&racers=12&track=0 and vary the last number from 0 to 8. For phones, use the HTTPS workflow in README.md.

## First four courses

| Course | Lap | Driving changes |
| --- | ---: | --- |
| Ember Peaks | 1,773 m | A rolling climb through the forge, a higher cannon arc framed by five glowing gears, a downhill lava chute and a final hump. The presses stay overhead. |
| Dockside Loop | 1,789 m | Crane loads swing over a plated dock, followed by a raised chicane, a hump on the viaduct and a boost line along the approach to the drawbridge. |
| Cloud Garden | 1,785 m | Steeper island crests, extra trick opportunities, upwind boost lines and a high floral cannon flight. Watch the windsocks change with each gust. |
| Switchback Summit | 1,899 m | Gondolas follow the climb above the hairpins, the high point rises before the snowball descent, and the stands frame the ski jump. A longer inner guardrail protects the second hairpin exit. |

All four have a suspended item row near the far lip of their gap. Course numbers and names are unchanged. The length check compares the centerline against the previous release. Karts on shortcuts and in flight can cover a different distance.

## Other courses

- Midnight Midway keeps its 1,680 m loop. Two striped prize balls roll in from opposite sides between the first pair of hairpins and the climb. Look for flashing chevrons on the overhead boards. They point in the direction of travel of each ball.
- Autumn Speedway marks beetle crossings with acorn lights. Mushroom Valley has floating jellyfish inside the glowing cave. Palm Plaza signals the parking deck entrance. Rainbow Route has rotating satellites beside its jumps.
- Rainbow Route also has a recovery fix. An in-flight checkpoint used to return a fallen kart beyond the tunnel capture line. The carrier now drops it upstream so it can relaunch.

## Items

The phone, HUD and roulette share the ten vector drawings in src/shared/itemIcons.ts. Blue crates give items and scarlet crates are decoys. Each crate uses two draws. The projectiles, peel, storm and rocket details live in src/render/itemMeshes.ts and src/render/peelModel.ts. The rotating shell of the Hunter leaves its eye level and visible on both sides.

## Automated browser races

Chromium ran the simulation at 60 fixed steps per second with 12 normal bots, items and three laps. Durations are rounded simulation seconds until the race closes. The last remaining racer is classified when the eleventh finishes. These are single runs for regression checks, not average player times.

| Course | Previous | Revised |
| --- | ---: | ---: |
| Ember Peaks | 195 | 187 |
| Dockside Loop | 214 | 215 |
| Cloud Garden | 184 | 185 |
| Switchback Summit | 213 | 207 |
| Autumn Speedway | — | 171 |
| Mushroom Valley | — | 174 |
| Rainbow Route | — | 190 |
| Palm Plaza | — | 174 |
| Midnight Midway | — | 192 |

The Rainbow Route replay dropped from 44 carrier rescues to nine after the fix. The affected bot completed all three laps. Two prize ball hits occurred during the Midway run. Separate WebGL checks sampled the chase camera, item models and HUD. Software WebGL does not predict the target laptop's frame rate. Network pairing, motion permissions and phone ergonomics need a physical device check.

## Follow-up

- Measure split-screen frame time near the Cloud Garden flowers and the cargo cranes on the intended TV setup.
- Ask first-time players whether they interpret the carnival chevrons as ball motion. Consider a ball pictogram if the boards are mistaken for turn markers.
- Watch the upwind boost lines in Cloud Garden during human races. Automated boost activations rose from 93 to 176 across the field. Keep an eye on whether the gusts still reward steering skill.
- Other model details and optional balance testing are listed in NEXT.md.
