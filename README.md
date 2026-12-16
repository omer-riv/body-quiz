# Vitals

A 3D anatomy quiz game, in the spirit of Landfall, played at [vitals.smalldetour.app](https://vitals.smalldetour.app): plain TypeScript, Vite and Three.js in `src/`, a Cloudflare Worker in `worker/`. You turn a real 3D human body, switch its layers on and off, and find or name its bones, muscles and organs.

## How to play

- **Practice**: adapts to you, as Landfall's Practice does. It asks one structure at a time from the system and level picked, and goes on until you tap ✕. A new structure is first asked as in Name It; as you get it right it is asked as in Find It, and then, where it has a clue (the brain and the organs), as in Find by Function. A structure you miss comes back within a couple of questions. See **How Practice works** below.
- **Find It**: you are asked for a structure ("Thigh bone (femur)") and tap it on the body. Three tries: 100, 60 and 30 points. What you look for may be under something else: switch layers off, or use **Peel** and tap parts to take them away. **Undo** brings back the last part taken away, **Put back** all of them. **Show me** gives up and shows where it is.
- **Name It**: a structure lights up inside a see-through body, and you pick its name from four. 100 points.
- **Find by Function**: you are asked what a part of the brain or an organ does ("Which part of the brain… plans the movements of speech?", "Which part of the body… carries urine from the kidneys to the bladder?") and tap it on the body. Tries and points are as in Find It. Once the question is answered, right or not, the structure's name appears under the clue, which stays. It is played on the brain and the organs, the systems whose structures all have a clue (`CLUES` in `src/facts.ts`). Where a structure does the same job as its neighbours, such as the three lobes of a lung, the clue says where it is.
- **Explore**: tap anything to see its name. **Isolate** shows it alone; **Hide** takes it away. **Find** (the magnifier at the top) looks a structure up by name, at any level ("femur", "skull", "liver"), and lights it up where it is: its layer comes on and it is put back if it was peeled.

A right answer also earns a **speed bonus** of up to 50 points, which shrinks steadily from the moment the question appears: 50 for an instant answer, half after half the time, and nothing after 20 seconds in Find It, 25 in Find by Function or 10 in Name It. It comes on top of the points for the answer, on any try, so a question is worth at most 150. A round is **Flawless** when every question was right the first time, however long it took.

Once a question is answered, the game says what the structure does and one fun fact about it, where it has them (`src/facts.ts`; most are still to be written, and `npm run missing-facts` lists which).

A round asks about one **system** (Skeleton, Muscles, Organs, Brain, or Everything) at one **level**. Easy asks for what most people have heard of (the skull, the biceps, the liver), Medium for more (the frontal bone, the rotator cuff, the spleen), Hard for everything the model has, about 360 structures. **Questions** in the menu sets how long a round is: 10 questions, 20, or **All** of the system's structures at the level, each once (from 6 for Brain at Easy to 361 for Everything at Hard). A system with fewer than 10 structures at a level has a shorter round: Brain at Easy has 6. The menu offers only the lengths that ask more than a shorter one: 20 when there are more than 20 structures, All when there are more than 10. Your best score for each combination is kept in the browser. On a phone, level, questions and Solo or Battle are folded into one line above **Start**, such as "Easy · 10 questions · Solo": tap **Change** to open them. Practice has no number of questions and no battles, so its line is just the level.

### How Practice works

Each structure has a level from 0 to 5, kept in the browser (`src/practice.ts`). The same structure is the same at every level of the game: knowing the ribs at Easy counts at Hard too.

- Right the first time moves a structure up one level; right the very first time it is asked moves it straight to 2. Anything else (a second or third try, **Show me**, a wrong name) moves it down one level and brings it back within a couple of questions: after two others, or sooner when nothing else is due.
- The level says how it is asked: 0 as in Name It, 1 and 2 as in Find It, 3 as in Find by Function, and from 4, when it counts as **mastered**, as in Find It and Find by Function in turn. A structure without a clue is asked as in Find It instead of Find by Function.
- After a right answer a structure waits longer each time before it is asked again: at least 1, 3, 6, 12, 25 or 50 other questions, by its new level.
- New structures come in while fewer than 5 are being learnt, the best known first: those asked at Easy, then Medium, then Hard. A structure being learnt that is due comes first, then a new one, then a mastered one due for a review. The same structure never comes twice in a row.

Practice has no score, no speed bonus, no high scores and no battles, since it is different for every player. The top bar shows how many of the system's structures at the level are mastered, and so does the menu under **Start**. Tapping ✕ shows how it went: how many are mastered, how many of the questions were right the first time, how many are being learnt and how many are still to come, and each question asked. Tapping a line shows that structure on the body.

Drag to turn the body, pinch or scroll to zoom, drag with two fingers (or the right mouse button) to move. On a keyboard, Enter goes on to the next question, 1 to 4 pick Name It's answers, P switches Peel on and off, U undoes a peel, R puts every part back, H shows the whole body, and Esc closes the search or a part's card, or else leaves the round. Hover over a button to see its key.

**How to play** walks through all of this on the real body, one thing at a time: turning, zooming and moving it, **Whole body**, the layers, tapping a part, **Isolate**, **Peel**, **Undo** and **Put back**. Each step waits until you have done what it asks, and **Skip** leaves at any time. It starts by itself before your first round (remembered in the browser), and the menu's **How to play** opens it again.

## Battles

Play live against up to 5 friends: everyone gets the same questions at the same moment, with a live scoreboard, and the most points wins. A battle is a way to play a round, not a mode: it works with Find It, Name It and Find by Function, on every system, level and number of questions they have. Practice and Explore have no score, so they have no battles.

1. Pick the mode, system, level and number of questions in the menu as usual, switch **Solo** to **⚔️ Battle** above the start button (under **Change** on a phone), and tap **Set up battle**.
2. Choose how long each question lasts (30 seconds by default in Find It and Find by Function, 20 in Name It), type your name and tap **Create battle**.
3. Send the link to up to 5 friends. Each opens it, types a name and joins the lobby, where everyone sees who is in.
4. The battle's creator taps **Start the battle** whenever they like. A 3-2-1 countdown runs on every screen at the same moment.

Each question appears for everyone at once, with a bar in the top bar running down its time. It ends when everyone has answered or the time is up, and after a few seconds showing where the structure is, the next one comes for all. Points are worked out as in a round played alone, speed bonus included, and the bonus counts from when the question appeared, so a slower connection doesn't cost points. The scoreboard under the top bar shows everyone's score and a ✓ for who has answered. There are no facts in a battle and no **Next** to tap: the battle moves everyone on together. **Show me** still gives up on a question.

If two or more players are tied for first at the end, they play a **tiebreaker**: sudden-death questions for the tied players only (the others watch), where the most points on the question wins. If they tie again, they go again, up to 3 times, and after that they share the win. Ties lower down just share a place.

The results show everyone's place and score. **Rematch** sets up the same round with new questions and offers it to the others, who tap **Join the rematch**. Battle scores don't go on the high-score tables.

If the app closes or the connection drops during a battle, opening it again goes straight back in, with your score. The ✕ in a battle pauses only your screen, since the battle goes on, and offers **Leave battle**. A battle's link shows its results for a week afterwards. Battles need a connection: offline, a battle can't be made.

## Challenging a friend

A battle needs everyone playing at once; a challenge doesn't. After a round of Find It, Name It or Find by Function, tap **Challenge a friend** on the summary. The first time, it asks for your name. It then opens the phone's share sheet, or copies the link where there is none.

The link carries your score and the round's seed, so whoever opens it plays the very same questions in the same order. They see whose challenge it is, the score to beat and the round, and tap **Accept challenge**. At the end their summary says whether they beat it, and their own **Challenge a friend** sends the same questions on, saying whose score they beat. **Play again** after that is a round with new questions.

In WhatsApp and other messaging apps the link shows a card with the name, the score and the round, drawn by the Worker. A challenge needs no connection to play once the game is installed, only to send.

## Installing as an app

The game is a Progressive Web App. A browser that supports it offers to install it: **Install the app** on the menu in Chrome and Edge, or **Share → Add to Home Screen** in Safari on iPhone and iPad. Installed, it opens full screen from its own icon.

The first visit caches the whole game, 3D body included (about 15 MB), so after that it loads at once and plays offline, installed or not. High scores need a connection: offline, the summary leaves the tables out, as when the server can't be reached.

A new version is picked up on the next visit after it is published, and the one after that runs it. Only files that changed are downloaded again, so the body is fetched again only when `npm run build-body` changed it.

## High scores

Find It, Name It and Find by Function have shared high-score tables, the same for everyone who plays: **This week**, **This month** and **All time**. Weeks start on Monday and months on the 1st, at midnight UTC. Each combination of mode, system and level is its own table, 36 in all: Find by Function has the organs' three and the brain's three. Practice and Explore have no score, so they have no table.

There are no accounts. When a round's score would make the top 10 of any of the three tables, the summary asks for a name and a **Submit**, then says where the score placed and picks it out on the table; the name is remembered for next time. A name can appear more than once on a table, once for each score that makes it. A score that wouldn't make a table isn't sent, and the summary just shows the table.

**High scores** on the menu opens the table for the mode, system, level and number of questions picked there (the Find It table when the mode is Practice or Explore). Each number of questions has its own tables, since a longer round scores more. The screen names the table it is on, and **Filter** opens the modes, systems, levels and numbers of questions to move to any other table. That doesn't change the round picked in the menu.

**Show all**, beside Filter, lists every score on the tables in the period instead, whatever its round: each row names its round, newest first, or highest first with **Highest**. It opens on This month and holds at most 200 scores. Only scores that made a table are there, since the game sends no others. Picking a table in Filter goes back to that table.

Since anyone can type any name, the tables are on trust: the server only turns away scores no round could reach, which is more than 150 points a question, speed bonus included (1500 for most rounds of 10, 900 for Brain at Easy). Scores from before the speed bonus, which stopped at 100 a question, are still on the tables. Names are tidied to single spaces, without control characters, at most 20 characters.

When the scores can't be reached, the game plays as usual: the summary leaves the tables out, and the high scores screen says they aren't available.

## Usage stats

A page for the game's owner, at [`/stats`](https://vitals.smalldetour.app/stats), shows how the game is used: players and visits a day, who comes back, which modes, systems, levels and numbers of questions are played and how often rounds are finished, which buttons and tools people use, which structures are hardest, how far people get in How to play, when they play, on what, from where, and how long the body takes to load. Practice and Explore, which go on until they are left, are counted among the modes but not among the rounds finished, nor by system, level or number of questions, and each of Practice's questions also records how it was asked (`kind`), though the page doesn't show it yet. Nothing in the game links to it, and it asks for a password.

The password is a secret of the Worker, set once (and changed the same way):

```sh
npx wrangler secret put STATS_PASSWORD
```

Until it is set, the page says so and shows nothing. Pick a long one: anyone can find the page. The page remembers it in that browser until **Log out**. On the way in it offers to leave that browser's own play out of the stats, and the box at the top switches that later.

**What is recorded.** The game sends small events to `/api/events` (`src/track.ts`; the list is `EVENTS` in `src/analytics.ts`): opening the game, the body loading, each round started, finished or left, each question's structure, result and time, the buttons used, and How to play's steps. Each carries a random id kept in the browser, so a player can be counted once and seen coming back, and one for the visit; with it go the kind of device, whether the game runs as an installed app, and the country Cloudflare tells the Worker. No names, IP addresses or high-score names are kept with them. The Worker stores them in the same D1 database as the high scores, in a table `events` it creates on first use, and `/api/stats` adds them up for the page. Days and hours are in the viewer's time zone.

Events wait in the browser and go a few seconds after they happen, so a round played offline is counted once the game is back online, and what didn't go before the app closed goes on the next visit. Like the high scores, they are on trust: anyone could post made-up ones. `npm run dev` records nothing; `npm run serve` records into the local database.

To look at the raw events: `npx wrangler d1 execute body-quiz-scores --remote --command "SELECT * FROM events ORDER BY at DESC LIMIT 20"`. To clear them: `DELETE FROM events`.

## Development

```sh
npm install
npm run dev         # the game alone, with hot reload
npm test            # unit tests
npm run typecheck
npm run build       # production build in dist/
npm run serve       # build, then run it with the Worker and a local database, so high scores and battles work
```

For the stats page in `npm run serve`, put a password in a file `.dev.vars` (it is ignored by git): `STATS_PASSWORD=something`, then open <http://localhost:8787/stats>.

`npm run dev` runs the game without the Worker, so there are no high scores in it and battles can't be made, and without the service worker, so nothing is cached. To try the app offline, use `npm run build && npm run preview` or `npm run serve`. `npm run serve` is at <http://localhost:8787/>, with its local D1 database in `.wrangler/`. To try a battle, open it in two browser windows, one of them private (each window is one player).

In `npm run dev` the game is on `window.app`, to poke at from the console.

## The 3D body

The body is [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/) 3.0, © The Database Center for Life Science, licensed under [CC Attribution-Share Alike 2.1 Japan](https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en): one adult male, in 933 separately modelled parts (937 in the game, which cuts four more out of them). The files in `public/body/` are adapted from it and are under the same licence. The game shows the credit on its menu.

`npm run build-body` (`scripts/build-body.py`, needs Python with `numpy`, `trimesh`, `fast-simplification` and `manifold3d`) makes those files. It fetches the source once into `.cache/` (1.3 GB, 26 million triangles), sorts each part into a layer, simplifies it to about 4% of its triangles, cuts out the regions below, and writes one binary file per layer plus `manifest.json`: 14 MB in all, loaded layer by layer. The generated files are committed, so building the game doesn't need Python.

What the model has shapes the game: there is skin, the skeleton, the muscles, the organs of the chest and belly, the big vessels of the trunk and the brain, but no nerves outside the head and no vessels in the arms and legs.

The brain's cortex comes as lobes and folds (gyri), not as the regions known by what they do. Three of those are cut out of the part they lie in, as rounded shapes placed by hand from anatomy books (`CARVE` in the build script): the primary visual cortex from each occipital lobe, and Broca's and Wernicke's areas from the left inferior frontal and superior temporal gyri. Their borders are approximate: the real ones follow folds the model is too smooth to show, and differ from person to person. BodyParts3D also labels the inferior frontal gyrus "accessory short gyrus"; the build renames it.

## Deployment

Hosted on Cloudflare Workers at `vitals.smalldetour.app` (and the Worker's `workers.dev` address), connected to this GitHub repository (Workers Builds). The code, the Worker, the database and the browser storage keys still use the old name `body-quiz`, so renaming the game lost nobody's scores or progress. Every push to `main` runs the tests, builds the game and publishes it; if a test fails, nothing is published. Every push to another branch runs the same tests and build, then makes that branch a preview with `wrangler preview`, so a feature can be tried live before it is merged. The preview is named after the branch, with `/` and other characters that can't go in an address made into `-`: `claude/new-thing` is at `https://claude-new-thing.vitals.smalldetour.app` and `https://claude-new-thing-body-quiz.<account>.workers.dev`. A preview has its own high scores and battles: its scores go to a separate database, `body-quiz-scores-previews`, and its battles are apart from the live game's. It doesn't have the stats page's password until it is set with `npx wrangler preview secret put STATS_PASSWORD`. Previews are served under `vitals.smalldetour.app` too (`previews_enabled` on its route), so they open on the carriers that don't resolve `workers.dev`. `.nvmrc` pins the Node version Cloudflare builds with.

One-time setup in the Cloudflare dashboard:

1. **Workers & Pages → Create → Import a repository**, pick `omer-riv/body-quiz`.
2. Project name `body-quiz` (must match `name` in `wrangler.jsonc`).
3. Build command `npm test && npm run build`, deploy command `npx wrangler deploy`.
4. Production branch `main`; turn on **Builds for Preview branches**, with build command `npm test && npm run build` and preview command `npx wrangler preview`.
5. Create the previews' database once (**Storage & Databases → D1 → Create**, or `npx wrangler d1 create body-quiz-scores-previews`) and put its ID in `previews.d1_databases` in `wrangler.jsonc`.

`wrangler.jsonc` sets up a small Worker (`worker/index.ts`) that answers `/api/scores`, `/api/battles`, `/api/events`, `/api/stats` and `/api/health`, gives battle links (`/battle?b=…`) their preview, and serves `dist/` for everything else.

Battles run in [Durable Objects](https://developers.cloudflare.com/durable-objects/): one per battle, bound to the Worker as `BATTLES` (class `BattleRoom` in `worker/battle.ts`, declared with a migration in `wrangler.jsonc`, so `wrangler deploy` creates it). Each one keeps its players' WebSockets and the battle's state, and wakes itself with an alarm when a question's time is up. It uses the WebSocket Hibernation API, so a battle waiting on its players isn't billed for the wait. Lobbies nobody starts are deleted after a day, and finished battles after a week. Durable Objects with SQLite storage are available on the Workers Free plan too.

A battle link opens the game's page with [Open Graph](https://ogp.me/) tags added by the Worker, so the link's preview in a chat says who the battle is from and which round it is. It has no picture.

High scores are stored in a [D1](https://developers.cloudflare.com/d1/) database named `body-quiz-scores`, bound to the Worker as `DB`. `wrangler deploy` creates it on the first deploy (or binds it if it already exists), and the Worker creates its table on first use, so there is no setup step. If the build can't create databases, create it once with `npx wrangler d1 create body-quiz-scores` and add the `database_id` it prints to `wrangler.jsonc`. Previews use their own database, `body-quiz-scores-previews`, so test scores never reach the real tables.

To look at or clean up scores: `npx wrangler d1 execute body-quiz-scores --remote --command "SELECT * FROM scores ORDER BY created_at DESC LIMIT 20"`, and `DELETE FROM scores WHERE id = …` to remove one.

## Files

| Path | What it is |
| --- | --- |
| `src/structures.ts` | What is asked: the rules that turn the model's 937 parts into structures, per system and level |
| `src/facts.ts` | What each structure does and a fun fact about it, shown after its question, and the clues Find by Function asks |
| `src/search.ts` | Find in Explore: every level's structures, matched against what is typed |
| `src/game.ts` | A round: picking questions and options, answers, scoring |
| `src/practice.ts` | Practice: how well each structure is known, kept in the browser, and which question comes next |
| `src/scoring.ts` | The speed bonus for fast answers |
| `src/body.ts` | The 3D body: loading its parts, layers, peeling, glows, ghosts |
| `src/view.ts` | The camera and canvas: turning and zooming, flying to a part, telling which part was tapped |
| `src/app.ts` | The screens: menu, a round's questions and answers (alone or in a battle), Practice, Explore, the summary, the high scores |
| `src/tutorial.ts` | How to play: its steps, and when each is done |
| `src/leaderboard.ts` | High-score rules shared by the game and the Worker: tables, periods, names, limits |
| `src/pwa.ts` | Installing as an app: registering the service worker and the Install button |
| `src/service-worker.js` | The service worker, which caches the game to play offline; `vite.config.ts` turns it into `sw.js` with the list of files to cache |
| `public/manifest.webmanifest`, `public/icons/` | The app's name, colours and icons; the PNGs are drawn from `icon.svg` |
| `src/highscores.ts` | High-score tables and the submit form, and talking to `/api/scores` |
| `src/settings.ts` | The player's choices and best scores, kept in the browser |
| `src/rng.ts` | The seeded random numbers a round's questions come from |
| `scripts/build-body.py` | Builds `public/body/` from BodyParts3D |
| `src/share.ts` | Challenge links, shared by the game and the Worker: what a link holds, checking one, and its wording |
| `src/sharing.ts` | The challenge screen, the result line on the summary and the **Challenge a friend** button |
| `src/battle.ts` | Battle rules, shared by the game and the Worker: the lobby, the clock, answers, tiebreaks, standings, settings |
| `src/battle-client.ts` | The game's side of a battle's connection: making and looking up battles, and the WebSocket, with reconnecting and clock sync |
| `src/battle-ui.ts` | Battle screens (setup, invitation, lobby, countdown, live scoreboard, results) and following the battle as it goes |
| `src/analytics.ts` | Usage stats rules shared by the game, the Worker and the stats page: the events, checking a batch of them, and what the report holds |
| `src/track.ts` | Recording what players do: the queue kept in the browser, and sending it to `/api/events` |
| `stats.html`, `src/stats.ts`, `src/stats.css` | The usage stats page at `/stats`, built as a second page next to the game |
| `worker/stats.ts` | Storing events in D1, adding them up for `/api/stats`, and checking its password |
| `src/dom.ts` | A small element builder for the screens built in code |
| `src/icons.ts` | The menu's icons, from [Lucide](https://lucide.dev) (ISC licence, its notice is in the file) |
| `worker/index.ts` | Cloudflare Worker: the `/api/scores` endpoint over D1, battles, link previews for battles and challenges, and the game's files |
| `worker/share.ts` | The image in a challenge link's preview, drawn as SVG |
| `worker/render.ts` | Turns that SVG into a PNG with resvg (WebAssembly) and the Rubik font |
| `worker/battle.ts` | The Durable Object that runs one battle: players' WebSockets, storage and the alarm |
| `tests/` | Vitest unit tests |
