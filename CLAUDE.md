# Vitals

Read the README first: it says what the game is, how to play, how to run and deploy it, the 3D model and the file layout. This file holds only the rules for working on it. Follow Landfall (`omer-riv/find-countries`) in stack, deployment and wording.

## Terms

Use these words the same way in the UI, the README, comments and names:

- **Part**: one mesh of the 3D model, named as anatomists name it: "left fifth rib" (`Part`, `src/body.ts`).
- **Structure**: what a question is about: "Ribs", "Biceps". One or more parts, both sides of the body together (`Structure`, `Entry`, `src/structures.ts`).
- **Layer**: what is drawn together and switched on and off together: Skin, Muscles, Skeleton, Organs, Vessels, Brain (`Layer`).
- **System**: which part of the body a round asks about: Skeleton, Muscles, Organs (the organ and vessel layers), Brain, or Everything (`SystemId`).
- **Level**: Easy, Medium, Hard. It decides which structures exist, not only which are asked: the skull is one structure at Easy and several bones after.
- **Length**: how many questions a round asks: 10, 20 or All (`RoundLength`). The menu calls it **Questions**. It is part of a round's kind, like the level, so each length has its own high-score tables.
- **Mode**: how the questions are asked and answered: Practice, Find It, Name It, Find by Function, Explore (`ModeId`). Practice asks each question as Name It, Find It or Find by Function, by how well the player knows the structure (`src/practice.ts`), and goes on until it is left, like Explore.
- **Clue**: what Find by Function asks: what a structure does, as the end of "Which part of the brain …?" or "Which part of the body …?" (`CLUES`, `CLUE_ASKS`, `src/facts.ts`).
- **Round**: one game: a mode, system, level and length.
- **Solo** or **Battle**: how a round is played: alone, or live against friends. A battle is never called a "mode", since "mode" means the kind of question.
- **Challenge**: a link holding a player's score and their round's seed, so a friend plays the same questions to beat it (`Challenge`, `src/share.ts`). Like a battle, it is never called a "mode".
- **High scores**: the shared tables, kept by the Worker, one per round kind (`find:skeleton:1`, a *category* in the code), each over three **periods**: this week, this month, all time. **Table** is one of them; the code's `Boards` is a category's three. The **personal best** is the player's own, kept in the browser.
- **Usage stats**: what the game records about how it is played (an **event**, `src/analytics.ts`) and the password-protected page at `/stats` that adds them up. A **visit** is one opening of the app; a **player** is one browser.
- **Ghost**: a part drawn as a glassy outline. **Peel**: to take parts away to see behind them. **Focus**: some parts solid, the rest ghosts.

## Checks

```sh
npm test
npm run typecheck
```

`npm test` doesn't open a browser. After changing what is drawn or tapped, run `npm run dev` and look; for anything touching high scores, battles or offline play, use `npm run serve` (the README's Development section says why). Every pushed branch also gets a live preview (the README's Deployment section says where): give its address with the pull request.

## Adding things

- A structure: a rule in `RULES` in `src/structures.ts`. Within a system the first rule that fits at the level wins, so put the narrower one first. The tests check that every system has enough structures at every level and that no name repeats.
- A fact: an entry in `FACTS` in `src/facts.ts`, under the structure's name exactly as `RULES` has it. `does` is one plain sentence on what the structure is or does; `fun` is one surprising thing about it. Each is a full sentence of at most 140 characters, in everyday words, and true: check it against a reliable source, and leave a structure out before guessing. Don't open with "Did you know". `npm run missing-facts` lists the structures without one, best known first.
- A structure of the brain or the organs also needs a clue in `CLUES` in `src/facts.ts`, since Find by Function asks for every one of them: at most 50 characters, true, without the structure's name, and pointing at that structure alone among those of its level. Say what it does, or where it is when that alone doesn't single it out. To play Find by Function on another system, write a clue for each of its structures at every level, give the system its opener in `CLUE_ASKS` and add it to `systemsFor` in `src/leaderboard.ts`.
- A mode or system on the high-score tables: `src/leaderboard.ts` holds the rules the game and the Worker share, so keep it free of DOM code. A new mode with a score goes in `RANKED_MODES`, and `systemsFor` says which systems it is played on; a new system is on the tables once it is in `SYSTEMS`. `maxScore` must be the most a round can score, speed bonus included, so change it with the points, and `STRUCTURE_COUNTS` must hold how many structures each system has at each level, since a round of All asks them all. The tests in `tests/leaderboard.test.ts` check all of this against the model, and fail when a rule in `RULES` changes a count. Category ids are stored with the scores: don't rename them. A round of 10 keeps the id it had before there was a choice of length (`find:skeleton:1`); longer ones add it (`find:skeleton:1:20`, `find:skeleton:1:all`).
- Every random choice that shapes a question takes an `Rng` (`src/rng.ts`), as `pickOptions` does, so a round can be replayed from its seed. Battles depend on it: `Math.random` would give each player a different question.
- Battles play every round the high-score tables take, so a new ranked mode or system can be battled once it is there (`canBattle` in `src/battle.ts`). For it to work in one: its questions must come from `battlePlan` (`src/game.ts`); a question must end through `App.resolved`, which reports the points to the battle and doesn't move on by itself in one; a question is worth at most `MAX_QUESTION_POINTS`, which follows `maxPoints`; and a mode that takes longer to answer gets its own times in `timeoutOptions` and `defaultTimeout`. `src/battle.ts` is shared with the Worker, so keep it free of DOM code. The tests in `tests/battle.test.ts` check the plan against the model for every round.
- Usage stats: a new button or tool goes in `FEATURES` in `src/analytics.ts` and is recorded with `trackFeature` (`App.used` in `src/app.ts` leaves out what How to play asks for). A new kind of event goes in `EVENTS`, with a query in `worker/stats.ts`, a field of `Report` and a section on the page. Events are stored with their names: don't rename them or their props. Record no names or anything else a player typed. `tests/stats.test.ts` runs the report against SQLite.
- `public/body/` is generated: change `scripts/build-body.py` and run `npm run build-body`, don't edit the files. The game must keep showing BodyParts3D's credit (its licence is in the README).

## Workflow

- Ask follow-up questions before starting, and again whenever a choice comes up that the request doesn't settle, to check you and the user agree on what to build. Don't guess at what they want.
- Make every feature on its own branch and open a pull request for it, one feature per pull request.
- Before merging, rebase the branch on the latest `main` (`git fetch origin main && git rebase origin/main`), run the checks again, and push.
