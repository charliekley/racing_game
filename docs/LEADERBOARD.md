# The shared time trial list

Without setup, time trial times and ghosts are kept on the laptop they were driven on. With a free Firebase database they
are shared: everybody who opens the game sees the same list and races the ghost of the fastest run by anybody.

## Setup (once, about 5 minutes)

1. Go to <https://console.firebase.google.com> and sign in with a Google account.
2. **Create a project**, for example `tilt-kart`. Google Analytics is not needed. Stay on the free **Spark** plan.
3. In the menu open **Realtime Database** (not "Firestore") and press **Create Database**. Any location; start in **locked mode**.
4. Open the **Rules** tab, replace everything with the contents of [leaderboard-rules.json](leaderboard-rules.json), and press **Publish**.
5. On the **Data** tab, copy the address at the top (`https://....firebaseio.com` or `https://....firebasedatabase.app`)
   into `TIMES_DB` in `src/host/timesOnline.ts`.

The address is not a secret: it is in the page for everybody to see. The rules protect the data.

## Deleting a run or a name

In the Firebase console open **Realtime Database > Data**, then `times` > the track > the name. Hover over the line and
press the bin (or the x). That is all: the ghost of that run stops showing by itself, and laptops that still remember the
time forget it the next time they load that track. To only fix a name, click the value of `n` and type another one.

(In the console the owner of the project may change everything; the rules only limit the game's visitors.)

## How it works

- `times/<track>/<name>`: one line per name. The server only accepts a FASTER time for a name.
- `ghosts/<track>`: the recording of the fastest run (about 24 KB for three minutes), replaced only by a faster one.
- `<track>` contains the lap count and length, so a rebuilt track starts a new list. Mirror has its own list. If the driving
  changes a lot, raise `PHYSICS_VERSION` in `src/host/timeTrials.ts` to start all lists again.
- Offline times are sent the next time that track is opened in time trial.
- Nothing stops a determined person from sending a made-up time. Delete such a line as described above.

## Testing without the real database

Google's emulator is one Java file. Start it, load the rules, and open the dev server with `?timesdb=http://127.0.0.1:9000/?ns=tilt`
(URL-encoded). `?timesdb=` only works on the dev server.
