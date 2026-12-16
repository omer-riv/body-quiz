// The game on screen: the menu, a round's questions and answers, and the summary.
import type { FeatureId, PlayKind, Props, QuestionOutcome } from './analytics';
import { BATTLE_PATH, canBattle, isBattleCode, type BattleSettings } from './battle';
import { randomSeed } from './battle-client';
import { Battle, PLAY_NAMES, battleSetup, type BattleAsk, type BattleHost } from './battle-ui';
import { Body, type Part } from './body';
import { showShortcutTips } from './dom';
import { CLUE_ASKS, clueFor, factFor } from './facts';
import { MODE_NAMES, Round, isTapped, pickOptions, pickQuestions, FIND_POINTS, type ModeId, type Result } from './game';
import { allScores, scoreTables, summaryScores } from './highscores';
import { icon } from './icons';
import { BOARD_SYSTEMS, LENGTHS, LENGTH_NAMES, LEVELS, RANKED_MODES, categoryFor, categoryOf, fitLength, lengthsFor, questionsName, roundLength, roundName, scoresViewFor, systemName, systemsFor, type Category, type RoundLength } from './leaderboard';
import { Practice, type PracticeKind } from './practice';
import { makeRng, type Rng } from './rng';
import { MAX_SPEED_BONUS } from './scoring';
import { search, searchable } from './search';
import { CHALLENGE_PATH, isChallengeRound, parseChallenge, type Challenge } from './share';
import { challengeResult, challengeScreen, shareBox } from './sharing';
import { bestKey, bestScore, loadSettings, markTutorialSeen, recordScore, saveSettings, tutorialSeen } from './settings';
import {
  LAYERS, LAYER_NAMES, LEVEL_NAMES, SYSTEM_NAMES,
  describe, entries, structureOf, type Entry, type Layer, type Level, type SystemId,
} from './structures';
import { track, trackFeature, whenLeaving } from './track';
import { STEPS, Tutorial, cameraMove, type Step, type TutorialEvent } from './tutorial';
import { View } from './view';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const MODE_HINTS: Record<ModeId, string> = {
  practice: 'Adapts to you and repeats what you miss',
  find: 'Tap the part you are asked for',
  name: 'Name the part that lights up',
  function: 'Tap the part that does the job',
  explore: 'Tap anything to learn its name',
};
const MODES: ModeId[] = ['practice', 'find', 'name', 'function', 'explore'];
const LAYER_DOTS: Record<Layer, string> = { skin: '#c79676', muscle: '#c0443e', bone: '#e2d6b5', organ: '#d98a94', vessel: '#5a7be0', brain: '#e0b0c0' };
// The keys that press a round's buttons, by the button's id (`App.shortcut`).
const SHORTCUTS = new Map(Object.entries({ enter: 'next', p: 'peel', u: 'undo', r: 'restore', h: 'home' }));

// What a round starts with on screen. The player can change it from there.
const START_LAYERS: Record<SystemId | 'all', Layer[]> = {
  all: ['muscle', 'bone', 'organ', 'vessel', 'brain'],
  skeleton: ['bone'],
  muscles: ['muscle', 'bone'],
  organs: ['organ', 'vessel'],
  brain: ['brain'],
};
const MENU_LAYERS: Layer[] = ['bone', 'organ', 'vessel', 'brain'];
// How to play starts with skin on, for its step that takes it off.
const TUTORIAL_LAYERS: Layer[] = ['skin', 'muscle', 'bone', 'organ'];

export class App implements BattleHost {
  private readonly body = new Body();
  private readonly view = new View($<HTMLCanvasElement>('scene'), this.body);
  private readonly settings = loadSettings();
  /** The kind of round on screen: the one picked in the menu, or a battle's. */
  private current: Category = this.settings;
  private round: Round | null = null;
  /** The seed the round's questions were drawn with, for a challenge link to replay them. */
  private seed = 0;
  /** The seed the next round is to be drawn with: a friend's challenge, accepted. */
  private nextSeed: number | null = null;
  /** The friend's challenge last accepted, to compare the round played on its questions against. */
  private challenge: Challenge | null = null;
  private readonly battles = new Battle(this);
  /** How the menu's round is played: alone, or as a battle against friends. Kept while the app is open. */
  private playBattle = false;
  /** In a battle's round, and the question of it that is waiting for an answer. */
  private inBattle = false;
  private asked: BattleAsk | null = null;
  private clockTimer = 0;
  /** The table the high scores screen is on. */
  private scoresView: Category = scoresViewFor(this.settings);
  /** Whether the high scores screen lists every round's scores (Show all) instead of one table. */
  private showingAll = false;
  private playing: ModeId | null = null;
  /** Every structure of the round's level, by name and by part. */
  private byName = new Map<string, Entry>();
  /** Every structure of every level, for Find in Explore. */
  private findable: Entry[] = [];
  private found: Entry[] = [];
  private foundIndex = 0;
  private peeling = false;
  private selected: string[] = [];
  private focused = false;
  /** When the question on screen appeared, for the speed bonus. */
  private askedAt = 0;
  private timer = 0;
  private toastTimer = 0;
  private coachTimer = 0;
  /** How to play, while it is on, and where it goes when it ends. */
  private tutorial: Tutorial | null = null;
  private afterTutorial: 'menu' | 'play' = 'menu';
  /** For the usage stats: how the round on screen is played, and when it started. */
  private playKind: PlayKind = 'solo';
  private startedAt = 0;
  /** How well each structure is known, kept in the browser, and Practice's next question. */
  private readonly practice = new Practice();
  /** In Practice: the structures it asks about, what was answered since it started, and the random numbers its questions are drawn with. */
  private practicePool: Entry[] = [];
  private practiced: Result[] = [];
  private practiceRng: Rng = makeRng(0);
  /** The easiest level each structure is asked at, by name: Practice brings in the best known first. */
  private easiest: Map<string, Level> | null = null;

  async start(): Promise<void> {
    this.buildMenu();
    this.buildHud();
    this.setOptionsOpen(false);
    this.body.setLayers(MENU_LAYERS);
    this.view.autoRotate = true;
    this.view.onTap = (part) => this.tap(part);
    this.view.onHover = (part) => this.hover(part);
    try {
      await this.body.load((p) => {
        $('loading-bar').style.width = `${Math.round(p * 100)}%`;
      });
    } catch {
      track('load', { ok: false, ms: Math.round(performance.now()) });
      $('loading-text').textContent = 'The body failed to load. Check your connection and reload.';
      return;
    }
    track('load', { ok: true, ms: Math.round(performance.now()) });
    $('loading').hidden = true;
    $('credit').textContent = `3D model: ${this.body.credit}.`;
    this.showMenu();

    // A battle link: battle?b=CODE. Otherwise, back into a battle that was going on when the app closed.
    const link = location.pathname.endsWith(`/${BATTLE_PATH}`) ? (new URLSearchParams(location.search).get('b') ?? '').toUpperCase() : null;
    if (link !== null) {
      history.replaceState(null, '', new URL('./', document.baseURI));
      if (isBattleCode(link)) await this.battles.open(link);
      return;
    }
    // A challenge link: challenge?mode=…&seed=…&score=…, a friend's score on the questions of one round.
    if (location.pathname.endsWith(`/${CHALLENGE_PATH}`)) {
      const challenge = parseChallenge(new URLSearchParams(location.search));
      history.replaceState(null, '', new URL('./', document.baseURI));
      if (challenge) return this.showChallenge(challenge);
    }
    await this.battles.resume();
  }

  /** A friend's challenge: their score on a round, and a button to play the same questions. */
  private showChallenge(c: Challenge): void {
    trackFeature('challenge_open');
    const accept = () => {
      trackFeature('challenge_accept');
      this.challenge = c;
      this.nextSeed = c.seed;
      // The menu stays on the challenge's round, so Play again is another round like it.
      Object.assign(this.settings, { mode: c.mode, system: c.system, level: c.level, length: c.length });
      saveSettings(this.settings);
      this.playBattle = false;
      this.closeOverlay();
      if (tutorialSeen()) this.play();
      else this.startTutorial('play');
    };
    this.openOverlay(challengeScreen(c, accept, () => this.showMenu()));
  }

  // ---- Menu ----------------------------------------------------------------

  private buildMenu(): void {
    // One choice can change what another offers, so a click draws them all again.
    const draws: (() => void)[] = [];
    const choice = <T,>(host: string, values: readonly T[], label: (v: T) => string, current: () => T, set: (v: T) => void, offered: (v: T) => boolean = () => true) => {
      const el = $(host);
      draws.push(() => {
        el.replaceChildren(
          ...values.map((value) => {
            const button = document.createElement('button');
            button.innerHTML = label(value);
            button.setAttribute('aria-pressed', String(value === current()));
            button.disabled = !offered(value);
            button.onclick = () => {
              set(value);
              saveSettings(this.settings);
              for (const draw of draws) draw();
              this.menuChanged();
            };
            return button;
          }),
        );
      });
    };
    const s = this.settings;
    // A mode that isn't played on every system moves the choice to one it has.
    const setMode = (mode: ModeId) => {
      s.mode = mode;
      if (!systemsFor(mode).includes(s.system)) s.system = systemsFor(mode)[0];
    };
    setMode(s.mode);
    choice('modes', MODES, (m) => `${icon(m)}<span>${MODE_NAMES[m]}</span>`, () => s.mode, setMode);
    choice<SystemId | 'all'>('systems', BOARD_SYSTEMS, (v) => icon(v) + systemName(v), () => s.system, (v) => (s.system = v), (v) => systemsFor(s.mode).includes(v));
    choice<Level>('levels', [1, 2, 3], (l) => LEVEL_NAMES[l], () => s.level, (l) => (s.level = l));
    // The length picked is kept when a system with fewer structures can't offer it, and comes back with one that can.
    choice<RoundLength>('lengths', LENGTHS, (l) => LENGTH_NAMES[l], () => fitLength(s), (l) => (s.length = l), (l) => lengthsFor(s.system, s.level).includes(l));
    choice<'solo' | 'battle'>('plays', ['solo', 'battle'], (v) => icon(v) + PLAY_NAMES[v], () => (this.playBattle ? 'battle' : 'solo'), (v) => (this.playBattle = v === 'battle'));
    for (const draw of draws) draw();
    for (const [id, name] of [['open-scores', 'scores'], ['how-to', 'help'], ['install', 'install']] as const) $(id).insertAdjacentHTML('afterbegin', icon(name));
    $('start').onclick = () => {
      if (this.playBattle && canBattle(s)) this.openOverlay(battleSetup(s, (settings, name) => this.battles.create(settings, name), () => this.showMenu()));
      else if (tutorialSeen()) this.play();
      else this.startTutorial('play');
    };
    $('options-toggle').onclick = () => {
      const open = $('options-toggle').getAttribute('aria-expanded') !== 'true';
      if (open) trackFeature('menu_options');
      this.setOptionsOpen(open);
    };
    $('how-to').onclick = () => this.startTutorial('menu');
    $('again').onclick = () => {
      trackFeature('play_again', this.settings.mode);
      this.play();
    };
    $('to-menu').onclick = () => this.showMenu();
    $('open-scores').onclick = () => {
      trackFeature('high_scores');
      this.showScores();
    };
    $('scores-back').onclick = () => this.showMenu();
    // Safari on iPhone changes the page's height without a resize event, so watch the stage too.
    const refit = new ResizeObserver(() => this.fitMenu());
    refit.observe($('menu'));
    refit.observe($('stage'));
    $('scores-filter').onclick = () => this.setScoresFilter($('scores-filter').getAttribute('aria-expanded') !== 'true');
    $('scores-all').onclick = () => {
      this.showingAll = !this.showingAll;
      if (this.showingAll) trackFeature('scores_all');
      this.setScoresFilter(false);
      this.drawScores();
    };
  }

  private menuChanged(): void {
    const s = this.settings;
    $('mode-hint').textContent = MODE_HINTS[s.mode];
    $('level-block').hidden = s.mode === 'explore';
    // Practice goes on until it is left, so it has no number of questions.
    $('length-block').hidden = s.mode === 'explore' || s.mode === 'practice';
    // On a phone, level, length and solo or battle are one line that opens them. Explore has none of them.
    $('options-toggle').hidden = s.mode === 'explore';
    $('options-summary').textContent = [LEVEL_NAMES[s.level], ...(s.mode === 'practice' ? [] : [questionsName(s)]), ...(canBattle(s) ? [PLAY_NAMES[this.playBattle ? 'battle' : 'solo']] : [])].join(' · ');
    $('best').textContent = this.bestLine();
    // Solo or Battle is offered for rounds with a score, which Explore and Practice have none of.
    $('play-block').hidden = !canBattle(s);
    $('start').textContent = s.mode === 'explore' ? 'Explore' : this.playBattle && canBattle(s) ? 'Set up battle' : 'Start';
  }

  /** Under Start: the best score on the round picked, or in Practice how many of its structures are mastered. */
  private bestLine(): string {
    const s = this.settings;
    if (s.mode === 'explore') return '';
    if (s.mode === 'practice') {
      // Before the body has loaded there are no structures to count.
      const pool = this.poolFor(s);
      return pool.length ? `Mastered ${this.practice.summary(pool).mastered} of ${pool.length}` : '';
    }
    const best = bestScore(bestKey(s));
    return best ? `Your best: ${best}` : '';
  }

  /** Phone only: opens or closes the round options under the summary line. A wider screen always shows them. */
  private setOptionsOpen(open: boolean): void {
    $('options-toggle').setAttribute('aria-expanded', String(open));
    $('options-toggle').querySelector('b')!.textContent = open ? 'Done' : 'Change';
    $('menu').classList.toggle('options-open', open);
  }

  showMenu(): void {
    this.stop();
    $('hud').hidden = true;
    $('summary').hidden = true;
    $('scores').hidden = true;
    $('battle').hidden = true;
    $('menu').hidden = false;
    this.menuChanged();
    this.body.setLayers(MENU_LAYERS);
    this.menuFit = '';
    this.fitMenu();
    this.view.autoRotate = true;
  }

  /** The screen size and menu height the body was last framed for. */
  private menuFit = '';

  /**
   * Frames the whole body in the space the menu leaves free: above the sheet
   * on a phone, beside the panel on a wider screen. It runs again when the
   * menu changes height (Explore has no level) or the screen changes size,
   * so the body stays in the middle of that space.
   */
  private fitMenu(): void {
    if ($('menu').hidden) return;
    const bottom = innerWidth < 760 ? $('menu').offsetHeight : 0;
    const fit = `${innerWidth}x${innerHeight}:${bottom}`;
    if (fit === this.menuFit) return;
    this.menuFit = fit;
    this.view.inset = { top: 0, bottom };
    this.view.home();
  }

  /** The high scores screen: it opens on the table of the round picked in the menu, and its filter moves it to any other. */
  private showScores(): void {
    this.scoresView = scoresViewFor(this.settings);
    this.showingAll = false;
    $('menu').hidden = true;
    $('scores').hidden = false;
    this.setScoresFilter(false);
    this.drawScores();
    this.view.inset = { top: 0, bottom: innerWidth < 760 ? $('scores').offsetHeight : 0 };
    this.view.home();
  }

  private setScoresFilter(open: boolean): void {
    $('scores-filters').hidden = !open;
    $('scores-filter').setAttribute('aria-expanded', String(open));
  }

  /**
   * The table on show, named above it, and the filter's choices; or with Show
   * all, every round's scores. They don't change the round picked in the menu.
   */
  private drawScores(): void {
    const view = this.scoresView;
    $('scores-all').setAttribute('aria-pressed', String(this.showingAll));
    $('scores-round').textContent = this.showingAll ? 'All rounds' : roundName(view);
    $('scores-tables').replaceChildren(this.showingAll ? allScores() : scoreTables(categoryOf(view)));
    const choice = <K extends keyof Category>(host: string, key: K, values: readonly Category[K][], label: (v: Category[K]) => string) =>
      $(host).replaceChildren(
        ...values.map((value) => {
          const button = document.createElement('button');
          button.textContent = label(value);
          button.setAttribute('aria-pressed', String(!this.showingAll && value === view[key]));
          button.disabled =
            (key === 'system' && !systemsFor(view.mode).includes(value as Category['system'])) ||
            (key === 'length' && !lengthsFor(view.system, view.level).includes(value as RoundLength));
          button.onclick = () => {
            trackFeature('scores_filter', null, key);
            this.scoresView = scoresViewFor({ ...view, [key]: value });
            this.showingAll = false;
            this.drawScores();
          };
          return button;
        }),
      );
    choice('scores-modes', 'mode', RANKED_MODES, (m) => MODE_NAMES[m]);
    choice('scores-systems', 'system', BOARD_SYSTEMS, systemName);
    choice('scores-levels', 'level', LEVELS, (l) => LEVEL_NAMES[l]);
    choice('scores-lengths', 'length', LENGTHS, (l) => LENGTH_NAMES[l]);
  }

  // ---- A round -------------------------------------------------------------

  private stop(): void {
    this.leaveRound();
    clearTimeout(this.timer);
    this.stopClock();
    this.inBattle = false;
    this.asked = null;
    $('hud').classList.remove('battling');
    $('battle-board').replaceChildren();
    this.current = this.settings;
    this.round = null;
    this.playing = null;
    this.peeling = false;
    this.selected = [];
    this.closeSearch();
    this.focused = false;
    this.body.restore();
    this.body.clearGlows();
    this.body.setFocus(null);
    this.hideToast();
    this.tutorial = null;
    clearTimeout(this.coachTimer);
    $('coach').hidden = true;
    this.pointAt(undefined);
  }

  // ---- Usage stats (src/track.ts) -----------------------------------------

  /** What every event about the round on screen carries. */
  private roundProps(): Props {
    const { mode, system, level } = this.current;
    const props: Props = { mode: this.playing ?? mode, system, level, play: this.playKind };
    if (props.mode !== 'explore' && props.mode !== 'practice') props.length = String(fitLength(this.current));
    return props;
  }

  private roundStarted(play: PlayKind): void {
    this.playKind = play;
    this.startedAt = Date.now();
    track('round_start', this.roundProps());
    // Closing the app mid-round is the commonest way to leave one.
    whenLeaving(() => this.leaveRound());
  }

  private get roundSeconds(): number {
    return Math.round((Date.now() - this.startedAt) / 1000);
  }

  /** Records a round left before its end, Explore left, or How to play ended. A battle's end is the battle's to record. */
  private leaveRound(): void {
    whenLeaving(null);
    const tutorial = this.tutorial;
    if (tutorial) {
      track('tutorial', tutorial.finished ? { action: 'finish' } : { action: 'skip', step: tutorial.step.id });
      return;
    }
    if (this.inBattle || !this.playing) return;
    if (this.playing === 'explore') track('round_end', { ...this.roundProps(), seconds: this.roundSeconds });
    // Practice has no end but leaving it: how many questions were answered.
    else if (this.playing === 'practice') track('round_end', { ...this.roundProps(), asked: this.practiced.length, seconds: this.roundSeconds });
    else if (this.round && !this.round.done) {
      track('round_quit', { ...this.roundProps(), asked: this.round.index + (this.round.resolved ? 1 : 0), seconds: this.roundSeconds });
    }
  }

  /** Records the use of a button, unless How to play asked for it. */
  private used(feature: FeatureId, detail?: string): void {
    if (!this.tutorial) trackFeature(feature, this.playing, detail);
  }

  /** The structures a round of this kind draws its questions from. */
  poolFor(c: Pick<Category, 'system' | 'level'>): Entry[] {
    const all = entries([...this.body.parts.values()], c.level);
    return c.system === 'all' ? all : all.filter((e) => e.system === c.system);
  }

  /** Sets the level whose structures taps and names are read by, on screen from here on. */
  private useLevel(level: Level): void {
    this.byName = new Map(entries([...this.body.parts.values()], level).map((e) => [e.name, e]));
  }

  private play(): void {
    this.stop();
    const { mode, system, level } = this.settings;
    this.openHud(mode, mode === 'explore' && system === 'all' ? MENU_LAYERS : START_LAYERS[system]);

    if (mode === 'explore') {
      this.useLevel(3);
      if (!this.findable.length) this.findable = searchable([...this.body.parts.values()]);
      this.showAnswer(null);
      $('prompt-kind').textContent = 'Explore';
      $('prompt-text').textContent = 'Tap any part';
      $('progress').textContent = '';
      $('score').textContent = '';
      this.frameSystem();
      this.roundStarted('solo');
      return;
    }
    this.useLevel(level);
    if (mode === 'practice') {
      this.practicePool = this.poolFor(this.settings);
      this.practiced = [];
      this.practiceRng = makeRng(randomSeed());
      this.roundStarted('solo');
      this.frameSystem();
      this.practiceNext();
      return;
    }
    // A challenge's questions, unless the menu has since moved to another kind of round.
    const c = this.challenge;
    const challenged = this.nextSeed !== null && c && categoryOf(c) === categoryOf(this.settings);
    this.seed = challenged ? this.nextSeed! : randomSeed();
    this.nextSeed = null;
    this.roundStarted(challenged ? 'challenge' : 'solo');
    this.round = new Round(mode, pickQuestions(this.poolFor(this.settings), makeRng(this.seed), roundLength(this.settings)));
    this.frameSystem();
    this.ask();
  }

  /** The screen a round is played on, cleared, with these layers on. */
  private openHud(mode: ModeId, layers: Layer[], top = 84): void {
    this.playing = mode;
    $('menu').hidden = true;
    $('summary').hidden = true;
    $('scores').hidden = true;
    $('battle').hidden = true;
    $('hud').hidden = false;
    this.view.autoRotate = false;
    this.view.inset = { top, bottom: mode === 'name' ? 190 : 110 };
    this.body.setLayers(layers);
    this.drawLayers();
    for (const id of ['options', 'card', 'fact', 'next', 'skip', 'undo', 'restore']) $(id).hidden = true;
    $('peel').hidden = mode === 'name';
    $('peel').setAttribute('aria-pressed', 'false');
    $('layers').hidden = mode === 'name';
    $('find').hidden = mode !== 'explore';
    $('tries').replaceChildren();
  }

  private frameSystem(): void {
    if (this.current.system === 'brain') this.view.flyToParts(this.partsOf(['brain']));
    else this.view.home();
  }

  /** Practice's next question: a round of one, asked as the structure's level says (src/practice.ts). */
  private practiceNext(): void {
    const before = this.round;
    const last = before?.question?.target.name ?? null;
    const { target, kind } = this.practice.next(this.practicePool, last, this.practiceRng, (e) => this.easiestLevel(e.name));
    this.practiceLayout(kind);
    // Name It flew close to its structure: a question to find one starts from the whole system again.
    if (before?.mode === 'name' && isTapped(kind)) this.frameSystem();
    this.round = new Round(kind, [{ target, options: pickOptions(target, this.practicePool, this.practiceRng) }]);
    this.ask();
  }

  /** Practice switches between kinds of question: the tools for tapping the body are there for Find It and Find by Function, not for Name It. */
  private practiceLayout(kind: PracticeKind): void {
    const tapped = isTapped(kind);
    this.view.inset = { top: 84, bottom: tapped ? 110 : 190 };
    $('options').hidden = true;
    $('tries').replaceChildren();
    $('peel').hidden = !tapped;
    $('layers').hidden = !tapped;
    if (tapped) return this.drawPeeled();
    this.peeling = false;
    $('peel').setAttribute('aria-pressed', 'false');
    $('undo').hidden = true;
    $('restore').hidden = true;
  }

  /** The easiest level a structure is asked at. */
  private easiestLevel(name: string): Level {
    if (!this.easiest) {
      this.easiest = new Map();
      const parts = [...this.body.parts.values()];
      for (const level of [3, 2, 1] as const) for (const e of entries(parts, level)) this.easiest.set(e.name, level);
    }
    return this.easiest.get(name) ?? 3;
  }

  /** Practice's place in the top bar: how many of its structures are mastered. */
  private drawMastered(): void {
    const { mastered } = this.practice.summary(this.practicePool);
    $('progress').textContent = 'Mastered';
    $('score').textContent = `${mastered} / ${this.practicePool.length}`;
  }

  private partsOf(layers: Layer[]): string[] {
    return [...this.body.parts.values()].filter((p) => layers.includes(p.layer)).map((p) => p.id);
  }

  private ask(): void {
    const round = this.round!;
    const question = round.question;
    if (!question) return this.finish();
    this.askedAt = Date.now();
    this.body.clearGlows();
    this.hideToast();
    $('next').hidden = true;
    $('fact').hidden = true;
    this.showAnswer(null);
    if (this.playing === 'practice') this.drawMastered();
    else if (!this.inBattle) {
      $('progress').textContent = `${round.index + 1} / ${round.questions.length}`;
      $('score').textContent = String(round.score);
    }
    if (isTapped(round.mode)) {
      if (this.focused) this.body.setFocus(null);
      this.focused = false;
      const ask = CLUE_ASKS[question.target.system];
      const clue = round.mode === 'function' && ask ? clueFor(question.target.name) : undefined;
      $('prompt-kind').textContent = clue ? ask! : `Find · ${SYSTEM_NAMES[question.target.system]}`;
      // A structure without a clue is asked for by name. The tests see that the systems played have none.
      $('prompt-text').textContent = clue ? `${clue}?` : question.target.name;
      $('skip').hidden = false;
      this.drawTries();
    } else {
      $('prompt-kind').textContent = 'Name It';
      $('prompt-text').textContent = 'What is lit up?';
      this.body.setFocus(question.target.parts);
      // In Practice a Find It question can come next, which starts by ending this focus.
      this.focused = true;
      this.body.glow('pick', question.target.parts);
      this.view.flyToParts(question.target.parts);
      const options = $('options');
      options.hidden = false;
      options.replaceChildren(
        ...question.options.map((option) => {
          const button = document.createElement('button');
          button.textContent = option.name;
          // Its key, 1 to 4, is drawn by the stylesheet, so the text stays the name.
          button.dataset.key = String(question.options.indexOf(option) + 1);
          button.setAttribute('aria-keyshortcuts', button.dataset.key);
          button.onclick = () => this.choose(option.name, button);
          return button;
        }),
      );
    }
  }

  private drawTries(): void {
    const misses = this.round?.misses ?? 0;
    $('tries').replaceChildren(
      ...FIND_POINTS.map((_, i) => {
        const dot = document.createElement('i');
        if (i < misses) dot.className = 'used';
        return dot;
      }),
    );
  }

  /** The parts that make up the structure a part belongs to at the round's level, or just the part. */
  private groupOf(part: Part): string[] {
    const level = this.playing === 'explore' ? 3 : this.current.level;
    const structure = structureOf(part, level);
    return (structure && this.byName.get(structure.name)?.parts) || [part.id];
  }

  private hover(part: Part | null): void {
    const live = this.playing === 'explore' || (this.round && isTapped(this.round.mode) && !this.round.resolved);
    this.view.canvas.classList.toggle('pointing', !!part && !!live);
    this.body.glow('hover', part && live ? this.groupOf(part).filter((id) => !this.selected.includes(id)) : []);
  }

  private tap(part: Part | null): void {
    if (this.playing === 'explore') return this.select(part);
    const round = this.round;
    if (!round || !isTapped(round.mode) || round.resolved || !part) return;
    const group = this.groupOf(part);
    if (this.peeling) {
      this.body.peel(group);
      this.drawPeeled();
      return;
    }

    const target = round.question!.target;
    const outcome = round.answer(structureOf(part, this.current.level)?.name ?? null, Date.now() - this.askedAt);
    this.drawTries();
    this.body.glow('hover', []);
    if (outcome === 'correct') {
      const points = round.results[round.results.length - 1].points;
      this.body.glow('right', target.parts);
      // Practice keeps no score.
      this.toast(this.playing === 'practice' ? target.name : `${target.name}  +${points}`, 'right');
      this.resolved('right');
    } else {
      this.body.glow('wrong', group);
      const name = this.current.level === 3 ? describe(part) : structureOf(part, this.current.level)?.name ?? describe(part);
      if (outcome === 'wrong') {
        this.toast(`That's the ${lower(name)}`, 'wrong');
        clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.body.glow('wrong', []), 900);
      } else {
        this.reveal(`That's the ${lower(name)}. Here is the ${lower(target.name)}`, 'missed');
      }
    }
  }

  /** Shows where the target is, after the tries ran out or the player gave up. */
  private reveal(message: string, how: Exclude<QuestionOutcome, 'right'>): void {
    const target = this.round!.question!.target;
    this.body.setFocus(target.parts);
    this.focused = true;
    this.body.glow('wrong', []);
    this.body.glow('right', target.parts);
    this.view.flyToParts(target.parts);
    this.toast(message, 'wrong', 0);
    this.resolved(how);
  }

  /** After an answer: a right one with nothing to read moves on by itself, anything else waits for Next. */
  private resolved(how: QuestionOutcome): void {
    const round = this.round!;
    const correct = how === 'right';
    const result = round.results[round.results.length - 1];
    // In Practice, also how the question was asked.
    track('question', { ...this.roundProps(), ...(this.playing === 'practice' ? { kind: round.mode } : {}), structure: result.target.name, outcome: how, points: result.points, misses: result.misses, ms: Date.now() - this.askedAt });
    $('skip').hidden = true;
    // Find by Function keeps its clue at the top and adds what it was about under it.
    if (round.mode === 'function') this.showAnswer(result.target.name, correct);
    if (this.inBattle) return this.battleAnswered(correct);
    if (this.playing === 'practice') {
      // Only right the first time moves a structure up.
      this.practice.record(result.target.name, correct && result.misses === 0);
      this.practiced.push(result);
      this.drawMastered();
    } else $('score').textContent = String(round.score);
    clearTimeout(this.timer);
    const fact = factFor(round.question!.target.name);
    $('fact').hidden = !fact;
    if (fact) {
      $('fact-does').textContent = fact.does;
      $('fact-fun').textContent = fact.fun;
    }
    if (correct && !fact) {
      this.timer = window.setTimeout(() => this.advance(), 1100);
    } else {
      $('next').hidden = false;
      $('next').textContent = this.playing !== 'practice' && round.index + 1 >= round.questions.length ? 'See your score' : 'Next';
    }
  }

  /** The line under the question that names its answer, or hides it with null. */
  private showAnswer(name: string | null, correct = true): void {
    const el = $('prompt-answer');
    // The tries under the bar are over once there is an answer, and the bar is taller now.
    if (name) $('tries').replaceChildren();
    el.hidden = !name;
    el.textContent = name ? `${correct ? '✓' : '→'} ${name}` : '';
    el.classList.toggle('missed', !correct);
    this.placeToast();
  }

  private advance(): void {
    if (this.playing === 'practice') return this.practiceNext();
    this.round?.next();
    this.ask();
  }

  private choose(name: string, button: HTMLButtonElement): void {
    const round = this.round;
    if (!round || round.resolved) return;
    const target = round.question!.target;
    const outcome = round.answer(name, Date.now() - this.askedAt);
    if (outcome !== 'correct') button.classList.add('wrong');
    this.showName(target, outcome === 'correct' ? 'right' : 'missed');
  }

  /** Name It, once answered: which name was right. */
  private showName(target: Entry, how: QuestionOutcome): void {
    const correct = how === 'right';
    for (const b of $('options').querySelectorAll('button')) {
      b.disabled = true;
      if (b.textContent === target.name) b.classList.add('right');
    }
    this.body.glow('pick', []);
    this.body.glow(correct ? 'right' : 'wrong', target.parts);
    $('prompt-text').textContent = target.name;
    this.resolved(how);
  }

  // ---- A battle's round (src/battle-ui.ts says when) ------------------------

  /** A screen over the game: a battle's setup, lobby or results, or its pause. */
  openOverlay(content: HTMLElement): void {
    for (const id of ['menu', 'summary', 'scores']) $(id).hidden = true;
    const panel = $('battle');
    panel.replaceChildren(content);
    panel.hidden = false;
    panel.scrollTop = 0;
    if ($('hud').hidden) this.view.inset = { top: 0, bottom: innerWidth < 760 ? panel.offsetHeight : 0 };
  }

  closeOverlay(): void {
    $('battle').hidden = true;
  }

  battleStart(s: BattleSettings): void {
    this.stop();
    this.current = s;
    this.inBattle = true;
    this.useLevel(s.level);
    // Room at the top for the scoreboard.
    this.openHud(s.mode, START_LAYERS[s.system], 124);
    $('hud').classList.add('battling');
    this.frameSystem();
    this.roundStarted('battle');
    this.battleWait('Get ready!');
  }

  battleAsk(ask: BattleAsk): void {
    if (!this.inBattle) return;
    this.asked = ask;
    // Each question is a round of one, scored as in a round played alone.
    this.round = new Round(this.current.mode, [ask.question]);
    this.ask();
    // The bonus counts from when the question appeared for everyone, so a slow connection doesn't cost points.
    this.askedAt = ask.startsAt;
    $('progress').textContent = ask.progress;
    this.startClock(ask.startsAt, ask.endsAt);
  }

  battleWait(text: string): void {
    if (!this.inBattle) return;
    this.asked = null;
    this.round = null;
    this.stopClock();
    clearTimeout(this.timer);
    this.body.clearGlows();
    this.body.setFocus(null);
    this.focused = false;
    this.hideToast();
    $('options').hidden = true;
    $('skip').hidden = true;
    $('tries').replaceChildren();
    this.showAnswer(null);
    $('prompt-kind').textContent = 'Battle';
    $('prompt-text').textContent = text;
    $('progress').textContent = '';
  }

  battleTimeUp(): void {
    const round = this.round;
    if (!this.inBattle || !round || round.resolved) return;
    const target = round.question!.target;
    round.skip();
    if (isTapped(round.mode)) this.reveal(`Time’s up! Here is the ${lower(target.name)}`, 'timeout');
    else this.showName(target, 'timeout');
  }

  battleEnd(): void {
    if (!this.inBattle) return;
    this.stop();
    $('hud').hidden = true;
    this.body.setLayers(MENU_LAYERS);
    this.view.home();
    this.view.autoRotate = true;
  }

  battleHud(board: HTMLElement | null, score: number): void {
    if (!this.inBattle) return;
    $('battle-board').replaceChildren(...(board ? [board] : []));
    $('score').textContent = String(score);
  }

  /** A battle question is answered or over: the points go to the battle, which brings the next question for everyone. */
  private battleAnswered(correct: boolean): void {
    const points = this.round!.results[0].points;
    this.stopClock();
    clearTimeout(this.timer);
    if (correct && this.round!.mode === 'name') this.toast(`+${points}`, 'right');
    $('prompt-kind').textContent = 'Waiting for the others…';
    this.asked?.onAnswer(points);
    this.asked = null;
  }

  /** The bar that runs down a battle question's time. When it runs out here, the question is over on this screen. */
  private startClock(startsAt: number, endsAt: number): void {
    this.stopClock();
    const bar = $('clock');
    bar.hidden = false;
    const tick = () => {
      const left = endsAt - Date.now();
      bar.style.setProperty('--left', String(Math.min(1, Math.max(0, left / (endsAt - startsAt)))));
      bar.classList.toggle('low', left < 5000);
      if (left > 0) return;
      this.stopClock();
      this.battleTimeUp();
    };
    tick();
    if (!bar.hidden) this.clockTimer = window.setInterval(tick, 100);
  }

  private stopClock(): void {
    clearInterval(this.clockTimer);
    $('clock').hidden = true;
  }

  private finish(): void {
    const round = this.round!;
    track('round_end', { ...this.roundProps(), score: round.score, max: round.maxScore, flawless: round.flawless, seconds: this.roundSeconds });
    whenLeaving(null);
    const isBest = recordScore(bestKey(this.settings), round.score);
    this.body.clearGlows();
    this.body.setFocus(null);
    this.body.restore();
    $('hud').hidden = true;
    $('summary').hidden = false;
    // The title is for what was known, not how fast: the share of the points before the speed bonus.
    const share = round.results.reduce((sum, r) => sum + r.points - r.bonus, 0) / (round.maxScore - round.questions.length * MAX_SPEED_BONUS);
    $('summary-title').textContent = round.flawless ? 'Flawless!' : share >= 0.8 ? 'Great round' : share >= 0.5 ? 'Nice work' : 'Keep exploring';
    $('summary-score').innerHTML = `${round.score} <small>/ ${round.maxScore}</small>`;
    $('summary-best').textContent = isBest ? 'New personal best!' : `Your best: ${bestScore(bestKey(this.settings))}`;
    // The shared tables fill in once they load, and stay empty when they can't be reached.
    const category = categoryFor(this.settings);
    // The friend's challenge, when this round was played on its questions.
    const against = this.challenge && isChallengeRound(this.challenge, { ...this.settings, seed: this.seed }) ? this.challenge : null;
    const beat = against?.name && round.score > against.score ? { name: against.name, score: against.score } : undefined;
    $('summary-challenge').replaceChildren(
      ...(against ? [challengeResult(against, round.score)] : []),
      ...(category && round.score > 0 ? [shareBox({ ...this.settings, seed: this.seed, score: round.score, beat })] : []),
    );
    $('summary-scores').replaceChildren(...(category ? [summaryScores(category, round.score)] : []));
    this.drawResults(round.results, (r) => (r.points ? `+${r.points}` : 'missed'));
  }

  /** Leaving Practice: how many of its structures are mastered now, and what this time asked. */
  private endPractice(): void {
    const pool = this.practicePool;
    const results = this.practiced;
    // Records the end, and clears the screen as leaving any round does.
    this.stop();
    $('hud').hidden = true;
    $('summary').hidden = false;
    const { mastered, learning, unseen } = this.practice.summary(pool);
    const right = results.filter((r) => r.points && !r.misses).length;
    $('summary-title').textContent = 'Practice';
    $('summary-score').innerHTML = `${mastered} <small>/ ${pool.length} mastered</small>`;
    $('summary-best').textContent = `${right} of ${results.length} right first time · ${learning} learning · ${unseen} still to come`;
    $('summary-challenge').replaceChildren();
    $('summary-scores').replaceChildren();
    this.drawResults(results, (r) => (!r.points ? 'missed' : r.misses ? `✓ try ${r.misses + 1}` : '✓'));
  }

  /** The summary's list of questions, each with how it went, and the body framed beside it. */
  private drawResults(results: Result[], label: (r: Result) => string): void {
    $('summary-list').replaceChildren(
      ...results.map((result) => {
        const li = document.createElement('li');
        if (!result.points) li.className = 'missed';
        li.innerHTML = '<span></span><b></b>';
        li.firstElementChild!.textContent = result.target.name;
        li.lastElementChild!.textContent = label(result);
        // Tapping a line shows that structure on the body behind the summary.
        li.onclick = () => {
          trackFeature('summary_part', this.settings.mode);
          this.body.setFocus(result.target.parts);
          this.body.glow('pick', result.target.parts);
          this.view.flyToParts(result.target.parts);
        };
        return li;
      }),
    );
    this.view.inset = { top: 0, bottom: innerWidth < 760 ? $('summary').offsetHeight : 0 };
    this.view.home();
  }

  // ---- Explore -------------------------------------------------------------

  private select(part: Part | null): void {
    if (this.peeling && part) {
      this.body.peel(this.groupOf(part));
      this.drawPeeled();
      this.told({ kind: 'peel' });
      return;
    }
    if (this.focused) {
      this.body.setFocus(null);
      this.focused = false;
    }
    this.selected = part ? this.groupOf(part) : [];
    this.body.glow('hover', []);
    this.body.glow('pick', this.selected);
    $('card').hidden = !part;
    if (part) this.drawCard(describe(part));
  }

  /** The card for what is selected: its name, its layers and how many parts it is. */
  private drawCard(name: string): void {
    const layers = [...new Set(this.selected.map((id) => this.body.parts.get(id)!.layer))];
    const count = this.selected.length;
    $('card').hidden = false;
    $('card-name').textContent = name;
    $('card-sub').textContent = `${layers.map((l) => LAYER_NAMES[l]).join(', ')}${count > 1 ? ` · ${count} parts` : ''}`;
    this.told({ kind: 'select' });
    $('card-focus').textContent = 'Isolate';
  }

  // ---- Find, in Explore ----------------------------------------------------

  private openSearch(): void {
    $('prompt').hidden = true;
    $('search').hidden = false;
    $('find').setAttribute('aria-expanded', 'true');
    const input = $<HTMLInputElement>('search-input');
    input.value = '';
    this.drawFound();
    input.focus();
  }

  private closeSearch(): void {
    $('prompt').hidden = false;
    $('search').hidden = true;
    $('search-results').hidden = true;
    $('find').setAttribute('aria-expanded', 'false');
    this.found = [];
  }

  private drawFound(): void {
    const query = $<HTMLInputElement>('search-input').value;
    this.found = search(this.findable, query);
    this.foundIndex = 0;
    const list = $('search-results');
    list.hidden = !query.trim();
    if (!this.found.length) {
      const li = document.createElement('li');
      li.className = 'none';
      li.textContent = 'Nothing by that name';
      list.replaceChildren(li);
      return;
    }
    list.replaceChildren(
      ...this.found.map((entry, i) => {
        const li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(i === 0));
        li.innerHTML = '<span></span><small></small>';
        li.firstElementChild!.textContent = entry.name;
        li.lastElementChild!.textContent = SYSTEM_NAMES[entry.system];
        // mousedown, so the input keeps its focus until the choice is made
        li.onmousedown = (event) => event.preventDefault();
        li.onclick = () => this.showFound(entry);
        return li;
      }),
    );
  }

  private moveFound(by: number): void {
    if (!this.found.length) return;
    this.foundIndex = (this.foundIndex + by + this.found.length) % this.found.length;
    const items = $('search-results').querySelectorAll('li');
    items.forEach((li, i) => li.setAttribute('aria-selected', String(i === this.foundIndex)));
    items[this.foundIndex].scrollIntoView({ block: 'nearest' });
  }

  /** Shows a structure where it is: its layers on, its parts put back if peeled, lit up, and the camera on it. */
  private showFound(entry: Entry): void {
    this.used('find_pick');
    this.closeSearch();
    $<HTMLInputElement>('search-input').blur();
    if (this.focused) {
      this.body.setFocus(null);
      this.focused = false;
    }
    const layers = new Set(entry.parts.map((id) => this.body.parts.get(id)!.layer));
    for (const layer of layers) if (!this.body.isLayerOn(layer)) this.body.setLayer(layer, true);
    this.drawLayers();
    this.body.unpeel(entry.parts);
    this.drawPeeled();
    this.selected = entry.parts;
    this.body.glow('hover', []);
    this.body.glow('pick', this.selected);
    this.drawCard(entry.name);
    this.view.flyToParts(this.selected);
  }

  // ---- The HUD's buttons ---------------------------------------------------

  private buildHud(): void {
    // In a battle's round the ✕ pauses this screen and offers to leave, since the battle goes on.
    $('quit').onclick = () => {
      if (this.battles.inRound) this.battles.pause();
      // Practice ends when it is left: how it went, once anything was answered.
      else if (this.playing === 'practice' && this.practiced.length) this.endPractice();
      else this.showMenu();
    };
    $('find').onclick = () => {
      if (!$('search').hidden) return this.closeSearch();
      this.used('find');
      this.openSearch();
    };
    $('search-input').oninput = () => this.drawFound();
    $('search').onsubmit = (event) => {
      event.preventDefault();
      const entry = this.found[this.foundIndex];
      if (entry) this.showFound(entry);
    };
    $('search-input').onkeydown = (event) => {
      if (event.key === 'ArrowDown') this.moveFound(1);
      else if (event.key === 'ArrowUp') this.moveFound(-1);
      else if (event.key === 'Escape') this.closeSearch();
      else return;
      event.preventDefault();
    };
    $('home').onclick = () => {
      this.view.home();
      this.used('whole_body');
      this.told({ kind: 'home' });
    };
    $('next').onclick = () => this.advance();
    $('skip').onclick = () => {
      const round = this.round;
      if (!round || round.resolved) return;
      const name = round.question!.target.name;
      round.skip();
      this.used('show_me');
      this.reveal(`Here is the ${lower(name)}`, 'shown');
    };
    $('peel').onclick = () => {
      this.peeling = !this.peeling;
      $('peel').setAttribute('aria-pressed', String(this.peeling));
      if (this.peeling) this.used('peel');
      // How to play says it in its own card, where the toast would cover it.
      if (this.peeling && !this.tutorial) this.toast('Tap parts to take them away', '', 1800);
    };
    $('undo').onclick = () => {
      this.body.undoPeel();
      this.drawPeeled();
      this.used('undo');
      this.told({ kind: 'undo' });
    };
    $('restore').onclick = () => {
      this.body.restore();
      this.drawPeeled();
      this.used('restore');
      this.told({ kind: 'restore' });
    };
    $('card-focus').onclick = () => {
      if (!this.selected.length) return;
      this.focused = !this.focused;
      this.body.setFocus(this.focused ? this.selected : null);
      $('card-focus').textContent = this.focused ? 'Show all' : 'Isolate';
      if (this.focused) this.view.flyToParts(this.selected);
      if (this.focused) this.used('isolate');
      this.told({ kind: 'isolate', on: this.focused });
    };
    $('card-hide').onclick = () => {
      this.used('hide');
      this.body.peel(this.selected);
      this.drawPeeled();
      this.select(null);
      this.told({ kind: 'peel' });
    };
    $('coach-skip').onclick = () => this.endTutorial();
    $('coach-go').onclick = () => this.endTutorial();
    document.addEventListener('keydown', (event) => this.shortcut(event));
    showShortcutTips();
    this.watchCamera();
  }

  /**
   * On a keyboard, a round's buttons have keys: Enter for Next, 1 to 4 for Name It's
   * answers, P for Peel, U for Undo, R for Put back, H for Whole body, and Esc to close
   * the search or a part's card, or else to press ✕. Each does what its button does.
   */
  private shortcut(event: KeyboardEvent): void {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable]')) return;
    if ($('hud').hidden || !$('battle').hidden) return;
    const key = event.key.toLowerCase();
    if (key === 'escape') {
      if (!$('search').hidden) this.closeSearch();
      else if (!$('card').hidden) this.select(null);
      else $('quit').click();
      return;
    }
    const answers = $('options').hidden ? [] : [...$('options').querySelectorAll('button')];
    const id = SHORTCUTS.get(key);
    const button = /^[1-9]$/.test(key) ? answers[Number(key) - 1] : id && $(id);
    if (!button || button.hidden) return;
    // Enter would also press whichever button has focus.
    event.preventDefault();
    button.click();
  }

  /** Shows Undo and Put back while anything is peeled. */
  private drawPeeled(): void {
    const none = this.body.peeledCount === 0;
    $('undo').hidden = none;
    $('restore').hidden = none;
  }

  private drawLayers(): void {
    $('layers').replaceChildren(
      ...LAYERS.map((layer) => {
        const button = document.createElement('button');
        button.textContent = LAYER_NAMES[layer];
        button.dataset.layer = layer;
        button.style.setProperty('--dot', LAYER_DOTS[layer]);
        button.setAttribute('aria-pressed', String(this.body.isLayerOn(layer)));
        button.onclick = () => {
          const on = !this.body.isLayerOn(layer);
          this.body.setLayer(layer, on);
          button.setAttribute('aria-pressed', String(on));
          this.used('layer', `${layer}:${on ? 'on' : 'off'}`);
          this.told({ kind: 'layer', layer, on });
        };
        return button;
      }),
    );
  }

  // ---- How to play ---------------------------------------------------------

  /** Starts How to play on the real body. Afterwards it goes back to the menu, or on to the round picked there. */
  private startTutorial(after: 'menu' | 'play'): void {
    this.stop();
    markTutorialSeen();
    this.afterTutorial = after;
    this.openHud('explore', TUTORIAL_LAYERS, 150);
    $('find').hidden = true;
    this.useLevel(3);
    this.tutorial = new Tutorial();
    track('tutorial', { action: 'start', from: after });
    this.showAnswer(null);
    $('prompt-kind').textContent = 'How to play';
    $('score').textContent = '';
    $('coach').hidden = false;
    this.view.home();
    this.showStep(this.tutorial.step);
  }

  private showStep(step: Step): void {
    const tutorial = this.tutorial!;
    const last = tutorial.finished;
    if (!last) track('tutorial', { action: 'step', step: step.id });
    // Each step starts from where it makes sense: Skin on to take it off, nothing isolated to peel.
    if (step.id === 'layers' && !this.body.isLayerOn('skin')) {
      this.body.setLayer('skin', true);
      this.drawLayers();
    }
    $('prompt-text').textContent = step.title;
    $('progress').textContent = last ? '' : `${tutorial.index + 1} / ${STEP_COUNT}`;
    $('coach').classList.remove('done');
    $('coach-text').textContent = matchMedia('(hover: none)').matches ? step.touch : step.mouse;
    $('coach-skip').hidden = last;
    $('coach-go').hidden = !last;
    $('coach-go').textContent = this.afterTutorial === 'play' ? (this.settings.mode === 'explore' ? 'Explore' : 'Start the round') : 'Back to the menu';
    this.pointAt(step.target);
  }

  /** Passes what the player did to How to play, and moves on when it finishes a step. */
  private told(event: TutorialEvent): void {
    const tutorial = this.tutorial;
    if (!tutorial || tutorial.finished || $('coach').classList.contains('done') || !tutorial.record(event)) return;
    $('coach').classList.add('done');
    this.pointAt(undefined);
    clearTimeout(this.coachTimer);
    this.coachTimer = window.setTimeout(() => {
      if (this.tutorial === tutorial) this.showStep(tutorial.next());
    }, 900);
  }

  private endTutorial(): void {
    const play = this.afterTutorial === 'play';
    this.stop();
    if (play) this.play();
    else this.showMenu();
  }

  /** Rings the button a step is about. */
  private pointAt(selector: string | undefined): void {
    for (const el of document.querySelectorAll('.coach-target')) el.classList.remove('coach-target');
    if (selector) document.querySelector(selector)?.classList.add('coach-target');
  }

  /** Tells How to play how the player turned, zoomed and moved the camera. Flights to a part don't count. */
  private watchCamera(): void {
    const { camera, controls } = this.view;
    const snap = () => ({ position: camera.position.clone(), target: controls.target.clone() });
    let last = snap();
    // A gesture goes on moving the camera for a moment after the finger lifts.
    let until = 0;
    controls.addEventListener('start', () => (until = Infinity));
    controls.addEventListener('end', () => (until = performance.now() + 700));
    controls.addEventListener('change', () => {
      const now = snap();
      if (this.tutorial && performance.now() < until) this.told({ kind: 'camera', move: cameraMove(last, now) });
      last = now;
    });
  }

  private toast(text: string, tone: '' | 'right' | 'wrong', ms = 1600): void {
    const el = $('toast');
    el.hidden = true;
    void el.offsetWidth; // restart the animation
    el.textContent = text;
    el.className = tone;
    el.hidden = false;
    this.placeToast();
    clearTimeout(this.toastTimer);
    if (ms) this.toastTimer = window.setTimeout(() => (el.hidden = true), ms);
  }
  /** Keeps the toast and a battle's scoreboard clear of the top bar, which grows when a clue's answer is under it. */
  private placeToast(): void {
    const bar = $('top').getBoundingClientRect().bottom;
    const board = $('battle-board');
    board.style.top = '';
    if (board.childElementCount && board.getBoundingClientRect().top < bar + 4) board.style.top = `${bar + 4}px`;
    const el = $('toast');
    el.style.top = '';
    const below = Math.max(bar, board.childElementCount ? board.getBoundingClientRect().bottom : 0) + 8;
    if (!el.hidden && el.getBoundingClientRect().top < below) el.style.top = `${below}px`;
  }
  private hideToast(): void {
    clearTimeout(this.toastTimer);
    $('toast').hidden = true;
  }
}

const STEP_COUNT = STEPS.length - 1;

// "That's the Shinbone (tibia)" reads better as "the shinbone (tibia)", but "Achilles" keeps its capital.
function lower(name: string): string {
  return /^(Achilles|Adam|Broca|Wernicke|IT )/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1);
}
