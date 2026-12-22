# Architecture

## Big picture

```
 ┌─────────────── Phone (controller page) ───────────────┐          ┌──────────────── Laptop → TV (host page) ─────────────────┐
 │ devicemotion ─► SteeringProcessor ─┐                  │          │                                                          │
 │ touch (Pointer Events) ─► TouchButtons ─┼─► 60 Hz input ──────────► PlayerManager.inputFor(slot) ─► Simulation (60 Hz fixed) │
 │ flick ─► TrickDetector ────────────┘  (unreliable)    │  WebRTC  │      ▲ dev keyboard                     │              │
 │                                                       │  P2P on  │                                           ▼              │
 │ HUD (item, position, lap) ◄── events (reliable) ◄─────────LAN────── status / haptics / lobby      Renderer (Three.js,      │
 └───────────────────────────────────────────────────────┘          │                                 interpolated, 1-4 views) │
                                                                    └──────────────────────────────────────────────────────────┘
                     Signaling (only to set up the connection): public PeerJS server, behind the HostTransport/ControllerTransport interfaces
```

Four layers, each only depending on the ones below it:

| Layer | Folder | Knows about | Must NOT know about |
|---|---|---|---|
| **Shared** | `src/shared/` | protocol, room codes, colors, transport interfaces | DOM, Three.js |
| **Input** | `src/controller/`, `src/host/input/`, `src/host/playerManager.ts` | devices, network | simulation internals |
| **Simulation** (M2+) | `src/sim/` | `ControlInput` per player per tick, track data, tuning config | DOM, Three.js, network |
| **Rendering / audio / UI** (M2+) | `src/render/`, `src/audio/`, `src/host/ui/` | read-only view of sim state | changing sim state |

The simulation is pure TypeScript with a **fixed 60 Hz timestep**: every tick it
receives one `ControlInput` (steer −1..1 + button bitmask) per player and advances the
world by exactly 1/60 s. Rendering runs at whatever rate the display gives
(`requestAnimationFrame`) and **interpolates** between the last two sim states, so
motion is smooth even if the screen is 75/120 Hz or a frame is late. This keeps
physics deterministic-ish and makes the pure logic unit-testable.

## Folder structure

Current (M1) files are marked ✅, planned ones are listed so you can see where things will go.

```
racing_game/
├─ index.html                  ✅ landing page (links to host / controller)
├─ host/index.html             ✅ TV page entry
├─ controller/index.html       ✅ phone page entry
├─ vite.config.ts              ✅ multi-page build, base path, dev HTTPS, LAN IP
├─ .github/workflows/deploy.yml ✅ test + build + publish to GitHub Pages
├─ docs/ARCHITECTURE.md        ✅ this file
└─ src/
   ├─ shared/                  ✅ used by both pages
   │  ├─ protocol.ts           ✅ message types, input packet encode/decode, button bits
   │  ├─ roomCode.ts           ✅ 4-letter codes ↔ peer ids
   │  ├─ colors.ts, signal.ts  ✅
   │  ├─ itemIcons.ts          ✅ canvas item icons + roulette, used by phone and TV HUD
   │  └─ net/
   │     ├─ transport.ts       ✅ interfaces (swap PeerJS for something else here)
   │     └─ peerTransport.ts   ✅ PeerJS implementation + true-unreliable input channel
   ├─ controller/              ✅ phone
   │  ├─ main.ts               ✅ screens, connection, send loop, settings
   │  ├─ steering.ts           ✅ gravity vector → steering (pure, tested)
   │  ├─ trick.ts              ✅ flick detection (pure, tested)
   │  ├─ motionInput.ts        ✅ devicemotion glue
   │  ├─ touchButtons.ts       ✅ multi-touch buttons
   │  ├─ phoneMap.ts           ✅ minimap in the middle of the phone (track outline + kart dots)
   │  ├─ itemView.ts           ✅ item window canvas (real icons in M6)
   │  └─ device.ts, settings.ts ✅ permissions, wake lock, vibration, prefs
   ├─ host/
   │  ├─ main.ts               ✅ host entry: lobby ⇄ race ⇄ results flow
   │  ├─ playerSlots.ts        ✅ 4 slots, rejoin, ready logic, name->character->kart->ready state machine (pure, tested)
   │  ├─ playerManager.ts      ✅ phones + local devices → latest input per slot
   │  ├─ input/localInput.ts   ✅ keyboard driver (dev ?drive shortcut only)
   │  ├─ lobbyView.ts          ✅ lobby cards + input debug readout
   │  ├─ game.ts               ✅ one race: World + split-screen rendering + loop,
   │  │                           results, phone status + haptics, bot inputs
   │  ├─ viewHud.ts            ✅ per-viewport HUD (position, lap, time, item, toasts)
   │  ├─ series.ts             ✅ race modes state machine: single / Grand Prix / Loser picks,
   │  │                           points table, tie-breaks, who picks (pure, tested)
   │  ├─ seriesHost.ts         ✅ wires series to phones (menu owner, picker) + TV podium / pick strip
   │  ├─ postRace.ts           ✅ contract for the post-race flow (per mode), podium API, timings, win keys
   │  ├─ postRaceFlow.ts       ✅ pure post-race clock: results -> podium / quadrants / next race / lobby
   │  ├─ podiumView.ts         ✅ 3D podium on the TV (scene in render/podium/)
   ├─ sim/                     ✅ pure TS, no DOM/Three.js
   │  ├─ config.ts             ✅ ALL handling / camera tuning numbers
   │  ├─ loop.ts               ✅ fixed-timestep accumulator
   │  ├─ kart.ts               ✅ arcade kart controller (raycast ground, slopes/jumps,
   │  │                           boosts, hop → drift → mini-turbo, ramp tricks)
   │  ├─ ground.ts             ✅ Ground interface (+ flat test oval used by tests)
   │  ├─ track.ts              ✅ spline → samples, banking, walls, ramps, boost pads,
   │  │                           project(), Ground implementation
   │  ├─ collision.ts          ✅ wall + kart-vs-kart bounces
   │  ├─ race.ts               ✅ countdown/rocket start, checkpoints, laps, ranking, finish
   │  ├─ world.ts              ✅ track + karts + race, respawn carrier, tick() → events
   │  ├─ autopilot.ts          ✅ computer driver (bots, tests)
   │  ├─ items/                ✅ types.ts (ids, names, shared shapes), odds.ts (place table-
   │  │                           weighted rolls), items.ts (boxes, roulette, the ten items (Hunter, Decoy and the triple packs included),
   │  │                           hits, shields, Nova bumps; bot item button),
   │  │                           groundPose.ts (height + tilt of a flat object on the road)
   │  └─ items/                one file per item behind an `ItemBehavior` interface
   ├─ track/                   ✅ track DATA only
   │  ├─ types.ts              ✅ TrackDef format
   │  ├─ tracks/*.ts           ✅ control points + features (adding a track = adding a file)
   │  └─ index.ts              ✅ list of tracks
   ├─ render/                  ✅ Three.js: scene.ts (theme-colored sky dome with sun,
   │                              lights, fog, quality presets), procedural textures, kart
   │                              models (4 styles), interpolated kart view (tilts with the
   │                              road), chase camera, trackView (road/curbs/walls/ramp/pads/
   │                              water), scenery.ts (biomes, trees, grandstands, banners,
   │                              mountains, clouds, gantry), meshBatch.ts (merges many shapes
   │                              into one draw call), layout.ts (split-screen rects),
   │                              minimap.ts, effects.ts (drift sparks, boost flames, carrier drone),
   │                              itemMeshes.ts + peelModel.ts (item box, peel, shots, Nova aura, Rocket capsule, Storm cloud)
   └─ audio/                   M7 Web Audio synth + optional sample overrides; mixer.ts = one-shot priorities (music > players > bots)
```

## Networking

* **Signaling**: the host registers on the public PeerJS server as
  `tiltkart-r1-<ROOMCODE>`. A phone that knows the code asks the server to connect
  it to that ID. The server only relays the WebRTC "offer/answer" handshake
  (a few small messages); no game data goes through it.
* **Peer-to-peer**: after the handshake, WebRTC finds a direct path. On the same
  Wi-Fi that's a LAN connection (~1–5 ms). If the network blocks device-to-device
  traffic (guest/campus Wi-Fi), PeerJS falls back to a relay (TURN) server, which
  works but adds latency.
* **Two channels per phone** on one RTCPeerConnection:
  * `events` – PeerJS's reliable JSON channel: hello/welcome, ready, profile, lobby
    list, item/position status, haptics, ping/pong.
  * `input` – our own *negotiated* data channel with `ordered: false,
    maxRetransmits: 0` (true UDP-like). 8-byte packets: `seq`, `steer`, `buttons`,
    sent at 60 Hz and immediately when a button changes. The host keeps only the
    newest `seq`; lost or late packets are simply superseded.
* **Race modes**: the host sends every phone a `series` message (mode, track, stage, who owns the
  menu, standings). Only the menu owner may send `setup` / `series` actions and only the last-place human
  may send `pick`; the host validates every field (`parseSetup`, `sanitizeTrackIndex`). Track pictures
  are tiny WebP data URLs, one `tracks` message per card (the PeerJS JSON channel caps a message at ~16 KB),
  sent only to a phone that asks and may choose.
* **Identity / rejoin**: each phone stores a random `clientId` in `localStorage`.
  The host maps `clientId → slot`; a phone that reconnects (Wi-Fi blip, page
  reload, screen lock) gets the same slot. While disconnected, its input is
  neutral, so the kart coasts to a stop.
* **Heartbeats**: both sides ping every second; a link silent for 3–4 s is closed
  and the phone auto-reconnects.
* **Swapping the transport**: implement `HostTransport` / `ControllerTransport`
  from `src/shared/net/transport.ts` (e.g. a WebSocket relay) and construct it in
  the two `main.ts` files. To use a self-hosted PeerJS server, just change
  `PEER_OPTIONS` in `peerTransport.ts` (`host`, `port`, `path`, `secure`).

## Remote screen

A friend in another city plays with their phone as usual and opens **/screen/** on their own laptop to see their
view. Sending the TV's picture as video would add too much delay, so the host sends the *state of the race* and the
laptop draws it with the same renderer.

```
host:   World.tick 60/s -> capture.ts -> snapshot.ts (bytes) --- unreliable channel, 30/s --->  screen:
        World events, race start, results, pause ------------------ reliable channel ------->  playback.ts -> World -> Game
```

* **Host** (`src/screen/broadcaster.ts`): a link that opens with `watch` instead of `hello` is handed over by
  `PlayerManager.onScreen`. It is not a player: no slot, not in the lobby list, nobody waits for it. At most 4 screens.
  `Game.tap` (interface `RaceTap`) reports what happens in the race; with no screen connected it costs nothing.
* **Snapshot** (`src/shared/net/snapshot.ts`): every kart, item box and item object in about 450 bytes for 12 karts. Always
  complete, so a lost packet costs only itself and a screen can join mid-race. Hazards are pure functions of the race
  clock, so only the clock is sent. Change the layout -> bump `SNAPSHOT_VERSION` and `SCREEN_VERSION`.
* **Playback** (`src/screen/playback.ts`): packets arrive unevenly, so the picture runs a little behind the newest one
  (40 ms, up to 200 ms on a bad network) and is drawn *between* two snapshots. Time is counted in simulation steps, not
  wall-clock time, so slow motion and pause need no special case.
* **Screen** (`src/screen/main.ts`): builds an ordinary `World` for the track but never ticks it; `Game.feed` (interface
  `RaceFeed`, implemented by `remoteRace.ts`) writes the snapshots into it, and karts, HUD, map, effects and sound work
  as on the TV. Events (hits, laps, item pickups) carry their step number and play when the picture gets there.
* **New state in the simulation?** If a kart or item gets a new visible property, add it to the snapshot
  (`capture.ts` + `snapshot.ts`), or it will not show on remote screens. New `WorldEvent` kinds must be listed in
  `messages.ts` (the compiler says so).
* Everything received is checked before use (`decodeSnapshot`, `parseRace`, ...); names only ever go into `textContent`.

## Why HTTPS everywhere

Browsers only expose motion sensors (and WebRTC, Wake Lock…) to "secure
contexts": pages served over HTTPS, or from `localhost`. A phone loading your
laptop's dev server over `http://192.168.x.x` gets no sensors. Options:

1. **GitHub Pages** (real HTTPS, no warnings) – best for play sessions.
2. **Vite dev server with a self-signed certificate** (`@vitejs/plugin-basic-ssl`)
   – the fastest edit/test loop; each device shows a one-time certificate warning.
3. **Cloudflare quick tunnel** – gives your local server a temporary public
   `https://….trycloudflare.com` URL with a valid certificate; use it when the
   self-signed route is blocked or annoying.

## Steering math (phone)

`accelerationIncludingGravity` gives the gravity direction in the phone's own axes.
Held like a wheel, gravity lies mostly in the screen plane, and the phone's roll is
`atan2(-gx, gy)` (clockwise positive). The **grip** (top of phone pointing left
or right) is worked out from gravity alone, with hysteresis, and the wheel angle is
roll minus the grip's level angle (±90°). Screen orientation is deliberately
*not* used for steering: when the browser auto-rotates the page mid-turn, the
steering must not jump. With rotation lock on, the controller UI is rotated by CSS
(`#stage`) to match the grip. Then: calibration offset (pose when
you press READY / Recenter) → 3° deadzone → scale so 45° = full lock → slight cubic
response curve → sensitivity / invert → exponential low-pass filter (40 ms). If
the phone is held almost flat (too little gravity in the screen plane) the last
value is held instead of producing noise. Some iOS versions report gravity with the
opposite sign. Steering direction is unaffected by that (negating a vector
commutes with rotating it), but the UI rotation is, so the sign is learned from
moments where "up" is known (phone upright in portrait, or the browser having
rotated the page to landscape) and remembered per device.
