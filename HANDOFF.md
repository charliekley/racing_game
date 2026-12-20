Read docs/ARCADE.md for the current revision, docs/MIDWAY.md for the music and solo build, and docs/NEXT.md for follow-up work. The phone uses generated WebP sheets baked from the procedural models.

# Tilt Kart: handoff notes

A browser kart racer: TypeScript + Vite + Three.js. The laptop/TV runs `/host/`, each phone is a controller at
`/controller/` (tilt steering, PeerJS WebRTC). The game art and sound are original and procedural.

Start here: README.md, docs/ARCHITECTURE.md, docs/TRACKS.md, docs/POLISH.md.

## Setup and checks
    npm ci                      # installs the tools (node_modules is not included in this zip)
    npx tsc --noEmit            # type check
    npx vitest run              # ~1280 tests (bot-race tests are slow, up to ~60 s each)
    npx vite build              # production build into dist/
    NO_SSL=1 npx vite --port 5174 --strictPort   # dev server

Dev pages: /host/?drive=1 (1 player + bots), ?drive=4, ?track=N (0-7), ?racers=12, ?mode=gp|loser, ?give=<item>,
?selectdemo=4. window.__game is a dev hook (step frames with __game.frame(1/60)).

## Rules the owner cares about
- Everything original: no names, characters, layouts or designs copied from existing games.
- Clean, well-commented TypeScript; keep all tests, the type check and the build green.
- The owner plays only with phones; the laptop keyboard is dev-only.

## Handing work back
BASE_COMMIT.txt records the exact version this zip was made from. When done, zip the whole folder again
(without node_modules and dist) and give it back with a short list of what changed.
