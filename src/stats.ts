// The stats page (stats.html, at /stats): how the game is used, from the
// events the game records (src/track.ts), added up by the Worker
// (/api/stats). It asks for the password set as the Worker's STATS_PASSWORD
// secret and keeps it in this browser. Nothing in the game links here.
import { ENDLESS_MODES, FEATURES, PLAY_LABELS, RANGES, RANGE_LABELS, type Count, type FeatureId, type PlayKind, type QuestionStats, type Range, type Report, type RoundStats } from './analytics';
import { h } from './dom';
import { MODE_NAMES, type ModeId } from './game';
import { LENGTH_NAMES, parseCategory, roundName, systemName, type RoundSystem } from './leaderboard';
import { LAYER_NAMES, LEVEL_NAMES, type Layer, type Level } from './structures';
import { optedOut, setOptedOut } from './track';
import { STEPS } from './tutorial';

const PASSWORD_KEY = 'body-quiz:stats-password';
const RANGE_KEY = 'body-quiz:stats-range';
const root = document.getElementById('stats')!;
const tip = document.getElementById('tip')!;

function stored(key: string, value?: string | null): string | null {
  try {
    if (value === null) localStorage.removeItem(key);
    else if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

// ---- Numbers ---------------------------------------------------------------

const fmt = (n: number) => Math.round(n).toLocaleString('en');
/** "1 player", "3 players". */
const count = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${Math.round(n) === 1 ? one : many}`;
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '–');
const share = (v: number | null) => (v == null ? '–' : `${Math.round(v * 100)}%`);
function duration(seconds: number | null): string {
  if (seconds == null) return '–';
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const m = Math.floor(seconds / 60);
  return m < 60 ? `${m} min ${Math.round(seconds % 60)} s` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
const secondsOf = (ms: number | null) => (ms == null ? '–' : `${(ms / 1000).toFixed(1)} s`);
const day = (ms: number, tz: number, long = false) =>
  new Date(ms + tz * 60_000).toLocaleDateString('en', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(long ? { weekday: 'short', year: 'numeric' } : {}) });

// ---- Names -----------------------------------------------------------------

const modeName = (m: string) => MODE_NAMES[m as ModeId] ?? m;
const levelName = (l: string) => LEVEL_NAMES[Number(l) as Level] ?? l;
const featureName = (f: string) => FEATURES[f as FeatureId] ?? f;
const countries = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (c: string) => {
  try {
    return c === '??' ? 'Unknown' : (countries.of(c) ?? c);
  } catch {
    return c;
  }
};
const DEVICE_NAMES: Record<string, string> = { phone: 'Phone', tablet: 'Tablet', desktop: 'Computer', app: 'Installed app', browser: 'Browser' };
const ENTRY_NAMES: Record<string, string> = { menu: 'Opened the game', 'battle link': 'A battle link', 'challenge link': 'A challenge link' };
function roundKindName(key: string): string {
  const c = parseCategory(key);
  if (c) return roundName(c);
  const [mode, system, level] = key.split(':');
  return `${modeName(mode)} · ${systemName(system as RoundSystem)} · ${levelName(level)}`;
}
function layerChange(detail: string): string {
  const [layer, on] = detail.split(':');
  return `${LAYER_NAMES[layer as Layer] ?? layer} ${on === 'on' ? 'on' : 'off'}`;
}

// ---- The tooltip -----------------------------------------------------------

function showTip(e: PointerEvent | MouseEvent, title: string, lines: string[]): void {
  tip.replaceChildren(h('b', null, title), ...lines.map((l) => h('div', null, l)));
  tip.hidden = false;
  const { innerWidth: w } = window;
  const x = Math.min(e.clientX + 14, w - tip.offsetWidth - 8);
  const y = e.clientY - tip.offsetHeight - 12 < 0 ? e.clientY + 16 : e.clientY - tip.offsetHeight - 12;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}
const hideTip = () => (tip.hidden = true);
/** Hover (or a touch) on an element shows its details. */
function withTip<T extends HTMLElement | SVGElement>(el: T, title: string, lines: string[]): T {
  el.addEventListener('pointermove', (e) => showTip(e as PointerEvent, title, lines));
  el.addEventListener('pointerleave', hideTip);
  return el;
}

// ---- Charts ----------------------------------------------------------------

const SVG = 'http://www.w3.org/2000/svg';
function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...children: Node[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

/** A round number at or above n, for the top of an axis. */
function niceMax(n: number): number {
  if (n <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(n));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= n) return m * step;
  return 10 * step;
}

/** One series over the days of the period, with a crosshair and the day's value on hover. */
function lineChart(points: { x: number; y: number }[], tz: number, unit: (n: number) => string): HTMLElement {
  const box = h('div');
  const draw = () => {
    const W = Math.max(260, box.clientWidth || 500);
    const H = 170;
    const m = { l: 34, r: 10, t: 10, b: 22 };
    const max = niceMax(Math.max(...points.map((p) => p.y), 0));
    const x = (i: number) => m.l + (points.length < 2 ? (W - m.l - m.r) / 2 : (i / (points.length - 1)) * (W - m.l - m.r));
    const y = (v: number) => H - m.b - (v / max) * (H - m.t - m.b);
    const svg = s('svg', { class: 'line', viewBox: `0 0 ${W} ${H}`, height: H, role: 'img' });
    for (const v of [0, max / 2, max]) {
      svg.append(s('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: v === 0 ? 'var(--axis)' : 'var(--grid)', 'stroke-width': 1 }));
      svg.append(s('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, document.createTextNode(fmt(v))));
    }
    const ticks = points.length < 2 ? [0] : [0, Math.floor((points.length - 1) / 2), points.length - 1];
    for (const i of new Set(ticks)) {
      const anchor = i === 0 && points.length > 1 ? 'start' : i === points.length - 1 && points.length > 1 ? 'end' : 'middle';
      svg.append(s('text', { x: x(i), y: H - 6, 'text-anchor': anchor }, document.createTextNode(day(points[i].x, tz))));
    }
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join('');
    if (points.length > 1) {
      svg.append(s('path', { d: `${path}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z`, fill: 'var(--series-wash)' }));
      svg.append(s('path', { d: path, fill: 'none', stroke: 'var(--series)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    }
    const last = points[points.length - 1];
    svg.append(s('circle', { cx: x(points.length - 1), cy: y(last.y), r: 4, fill: 'var(--series)', stroke: 'var(--card)', 'stroke-width': 2 }));
    const cross = s('line', { y1: m.t, y2: H - m.b, stroke: 'var(--axis)', 'stroke-width': 1, visibility: 'hidden' });
    const dot = s('circle', { r: 4, fill: 'var(--series)', stroke: 'var(--card)', 'stroke-width': 2, visibility: 'hidden' });
    const hit = s('rect', { x: m.l, y: 0, width: W - m.l - m.r, height: H, fill: 'transparent' });
    svg.append(cross, dot, hit);
    hit.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * W;
      const i = points.length < 2 ? 0 : Math.max(0, Math.min(points.length - 1, Math.round(((px - m.l) / (W - m.l - m.r)) * (points.length - 1))));
      for (const el of [cross, dot]) el.setAttribute('visibility', 'visible');
      cross.setAttribute('x1', String(x(i)));
      cross.setAttribute('x2', String(x(i)));
      dot.setAttribute('cx', String(x(i)));
      dot.setAttribute('cy', String(y(points[i].y)));
      showTip(e, day(points[i].x, tz, true), [unit(points[i].y)]);
    });
    hit.addEventListener('pointerleave', () => {
      for (const el of [cross, dot]) el.setAttribute('visibility', 'hidden');
      hideTip();
    });
    box.replaceChildren(svg);
  };
  requestAnimationFrame(draw);
  redraws.push(draw);
  return box;
}
let redraws: (() => void)[] = [];
let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => redraws.forEach((d) => d()), 150);
});

interface BarRow {
  label: string;
  value: number;
  /** What the tip of the bar says. */
  shown: string;
  tip: string[];
}

/** Horizontal bars, one series, longest first as given. */
function bars(rows: BarRow[], max = Math.max(...rows.map((r) => r.value), 1)): HTMLElement {
  if (!rows.length) return h('p', { class: 'note' }, 'Nothing yet.');
  return h(
    'div',
    { class: 'bars' },
    rows.flatMap((r) => [
      h('span', { class: 'label', title: r.label }, r.label),
      withTip(
        h('div', { class: 'track' }, h('div', { class: 'fill', style: `width: ${(r.value / max) * 85}%` }), h('span', { class: 'value' }, r.shown)),
        r.label,
        r.tip,
      ),
    ]),
  );
}

/** Columns for the hours of the day. */
function hourColumns(hours: Report['hours']): HTMLElement {
  const max = Math.max(...hours.map((x) => x.sessions), 1);
  const total = hours.reduce((a, x) => a + x.sessions, 0);
  const hour = (n: number) => `${String(n).padStart(2, '0')}:00`;
  return h(
    'div',
    null,
    h(
      'div',
      { class: 'cols' },
      hours.map((x) =>
        withTip(h('div', null, h('i', { style: `height: ${(x.sessions / max) * 100}%` })), `${hour(x.hour)}–${hour((x.hour + 1) % 24)}`, [
          count(x.sessions, 'visit'),
          `${pct(x.sessions, total)} of the day’s`,
        ]),
      ),
    ),
    h('div', { class: 'cols-axis' }, h('span', null, '00:00'), h('span', null, '06:00'), h('span', null, '12:00'), h('span', null, '18:00'), h('span', null, '23:00')),
  );
}

function table(head: string[], rows: (string | Node)[][], numeric: number[] = []): HTMLElement {
  if (!rows.length) return h('p', { class: 'note' }, 'Nothing yet.');
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      null,
      h('thead', null, h('tr', null, head.map((t, i) => h('th', { class: numeric.includes(i) ? 'n' : null }, t)))),
      h('tbody', null, rows.map((r) => h('tr', null, r.map((c, i) => h('td', { class: numeric.includes(i) ? 'n' : null }, c))))),
    ),
  );
}

function card(title: string, ...body: (Node | string | null | false)[]): HTMLElement {
  return h('section', { class: 'card' }, h('h3', null, title), ...body);
}

const tile = (label: string, value: string, sub?: string) => h('div', { class: 'tile' }, h('span', null, label), h('strong', null, value), sub ? h('small', null, sub) : null);

// ---- Sections --------------------------------------------------------------

/** Rounds of one kind each: how many were started, with a bar, and how they went. */
function roundTable(rows: RoundStats[], name: (key: string) => string, opts: { scored?: boolean } = {}): HTMLElement {
  const max = Math.max(...rows.map((r) => r.started), 1);
  const scored = opts.scored ?? true;
  return table(
    ['', 'Rounds started', 'Players', 'Finished', ...(scored ? ['Avg score', 'Flawless', 'Quit at question'] : []), 'Avg time'],
    rows.map((r) => {
      // Explore and Practice have no end to finish and no score.
      const endless = ENDLESS_MODES.includes(r.key);
      const cell = h('div', { class: 'bar-cell' }, h('i', { style: `width: ${(r.started / max) * 100}px` }), fmt(r.started));
      return [
        name(r.key),
        cell,
        fmt(r.players),
        endless ? '–' : pct(r.finished, r.started),
        ...(scored ? [endless ? '–' : share(r.avgShare), endless ? '–' : fmt(r.flawless), r.avgAskedAtQuit == null ? '–' : r.avgAskedAtQuit.toFixed(1)] : []),
        duration(r.avgSeconds),
      ];
    }),
    [2, 3, 4, 5, 6, 7],
  );
}

function questionTable(rows: QuestionStats[]): HTMLElement {
  return table(
    ['Structure', 'Mode', 'Asked', 'Right first time', 'Right at all', 'Show me', 'Time to answer'],
    rows.map((q) => [q.structure, modeName(q.mode), fmt(q.asked), pct(q.firstTry, q.asked), pct(q.right, q.asked), pct(q.shown, q.asked), secondsOf(q.avgMs)]),
    [2, 3, 4, 5, 6],
  );
}

const countBars = (rows: Count[], name: (key: string) => string, base: number) =>
  bars(rows.map((r) => ({ label: name(r.key), value: r.players, shown: fmt(r.players), tip: [`${count(r.players, 'player')} (${pct(r.players, base)})`, count(r.count, 'time')] })));

function render(report: Report): HTMLElement[] {
  redraws = [];
  const t = report.totals;
  const tz = report.tz;
  if (!t.events) return [h('p', { class: 'note' }, 'Nothing recorded in this period yet. Events appear here a few seconds after someone plays.')];

  const daily = (pick: (d: Report['daily'][number]) => number) => report.daily.map((d) => ({ x: d.day, y: pick(d) }));
  const tutorialSteps = STEPS.filter((s) => s.id !== 'done').map((s, i) => {
    const row = report.tutorial.steps.find((x) => x.step === s.id);
    return { label: `${i + 1}. ${s.title}`, reached: row?.reached ?? 0, skipped: row?.skipped ?? 0 };
  });
  const started = report.tutorial.started;

  return [
    h('p', { class: 'note' }, `${day(report.from, tz, true)} to ${day(report.to, tz, true)}, in your time zone. ${fmt(t.events)} events recorded.`),
    h(
      'div',
      { class: 'tiles' },
      tile('Players', fmt(t.players), 'one per browser'),
      tile('New players', fmt(t.newPlayers), `${pct(t.newPlayers, t.players)} of players`),
      tile('Came back', fmt(t.returning), `${pct(t.returning, t.players)} played on 2+ days`),
      tile('Visits', fmt(t.sessions), `${(t.sessions / Math.max(t.players, 1)).toFixed(1)} per player`),
      tile('Visit length', duration(t.avgSessionSeconds), 'on average'),
      tile('Rounds started', fmt(t.roundsStarted), `${(t.roundsStarted / Math.max(t.players, 1)).toFixed(1)} per player`),
      tile('Rounds finished', fmt(t.roundsFinished), 'scored rounds played to the end'),
      tile('Questions', fmt(t.questions), 'answered or given up'),
    ),

    h('h2', null, 'Trends'),
    h('p', { class: 'lede' }, 'Day by day. Hover a chart to read a day.'),
    h(
      'div',
      { class: 'grid' },
      card('Players a day', lineChart(daily((d) => d.players), tz, (n) => count(n, 'player'))),
      card('New players a day', lineChart(daily((d) => d.newPlayers), tz, (n) => count(n, 'new player'))),
      card('Rounds started a day', lineChart(daily((d) => d.rounds), tz, (n) => count(n, 'round'))),
      card('When people play', h('p', { class: 'note', style: 'margin: -6px 0 10px' }, 'Visits by hour of the day, your time'), hourColumns(report.hours)),
    ),

    h('h2', null, 'What people play'),
    h(
      'p',
      { class: 'lede' },
      'Rounds by mode, system, level, number of questions and how they are played. Finished is the share played to the end; Quit at question is how far rounds that were left got. Explore has no end, so its time is how long people stay in it.',
    ),
    h(
      'div',
      { class: 'grid' },
      h('section', { class: 'card wide' }, h('h3', null, 'Modes'), roundTable(report.modes, modeName)),
      h('section', { class: 'card wide' }, h('h3', null, 'Systems'), roundTable(report.systems, (k) => systemName(k as RoundSystem))),
      card('Levels', roundTable(report.levels, levelName, { scored: false })),
      card('Questions', roundTable(report.lengths, (k) => LENGTH_NAMES[k as keyof typeof LENGTH_NAMES] ?? k, { scored: false })),
      card('Solo, challenge or battle', roundTable(report.plays, (k) => PLAY_LABELS[k as PlayKind] ?? k, { scored: false })),
      h('section', { class: 'card wide' }, h('h3', null, 'Most played rounds'), roundTable(report.rounds, roundKindName)),
    ),

    h('h2', null, 'Features'),
    h('p', { class: 'lede' }, `Share of the period’s ${count(t.players, 'player')} who used each one at least once. How to play doesn’t count here: it asks for most of them.`),
    h(
      'div',
      { class: 'grid' },
      card(
        'Buttons and tools',
        bars(
          report.features.map((f) => ({
            label: featureName(f.key),
            value: f.players,
            shown: pct(f.players, t.players),
            tip: [`${count(f.players, 'player')} (${pct(f.players, t.players)})`, `${count(f.count, 'use')}, ${(f.count / Math.max(f.players, 1)).toFixed(1)} each`],
          })),
          Math.max(t.players, 1),
        ),
      ),
      card('Layers switched', countBars(report.layers, layerChange, t.players)),
    ),

    h('h2', null, 'Questions'),
    h('p', { class: 'lede' }, 'Which structures people find and name, out of everything asked (solo and battle). A structure needs at least 3 askings to be listed.'),
    h(
      'div',
      { class: 'grid' },
      card(
        'By mode and level',
        table(
          ['Round', 'Asked', 'Right first time', 'Show me'],
          report.questionLevels.map((q) => {
            const [mode, level] = q.key.split(':');
            return [`${modeName(mode)} · ${levelName(level)}`, fmt(q.asked), pct(q.firstTry, q.asked), pct(q.shown, q.asked)];
          }),
          [1, 2, 3],
        ),
      ),
      h('section', { class: 'card wide' }, h('h3', null, 'Hardest'), questionTable(report.hardest)),
      h('section', { class: 'card wide' }, h('h3', null, 'Easiest'), questionTable(report.easiest)),
    ),

    h('h2', null, 'How to play'),
    h('p', { class: 'lede' }, `${count(started, 'player')} started it and ${fmt(report.tutorial.finished)} (${pct(report.tutorial.finished, started)}) reached the end. Bars are the players who reached each step.`),
    h(
      'div',
      { class: 'grid' },
      card(
        'Steps reached',
        bars(
          tutorialSteps.map((s) => ({ label: s.label, value: s.reached, shown: pct(s.reached, started), tip: [`${count(s.reached, 'player')} reached it`, `${fmt(s.skipped)} skipped here`] })),
          Math.max(started, 1),
        ),
      ),
    ),

    h('h2', null, 'Players and devices'),
    h(
      'div',
      { class: 'grid' },
      card('Devices', countBars(report.devices, (k) => DEVICE_NAMES[k] ?? k, t.players)),
      card('Installed app or browser', countBars(report.installed, (k) => DEVICE_NAMES[k] ?? k, t.players)),
      card('How they arrived', countBars(report.entries, (k) => ENTRY_NAMES[k] ?? k, t.players)),
      card('Countries', countBars(report.countries, countryName, t.players)),
      card(
        'Loading the body',
        h(
          'p',
          { class: 'note', style: 'margin: -6px 0 10px' },
          `${secondsOf(report.load.avgMs)} on average, from opening the page. `,
          report.load.failed ? h('span', { class: 'bad' }, `${fmt(report.load.failed)} failed to load.`) : 'None failed.',
        ),
        bars(report.load.buckets.map((b) => ({ label: b.key, value: b.count, shown: pct(b.count, report.load.count - report.load.failed), tip: [count(b.count, 'load')] }))),
      ),
    ),
  ];
}

// ---- The page --------------------------------------------------------------

type Answer = { ok: true; report: Report } | { ok: false; status: number; message: string };

async function fetchReport(password: string, range: Range): Promise<Answer> {
  const url = new URL('api/stats', document.baseURI);
  url.search = new URLSearchParams({ days: String(range), tz: String(-new Date().getTimezoneOffset()) }).toString();
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${password}` }, cache: 'no-store' });
    const body = await res.json().catch(() => null);
    if (res.ok && body) return { ok: true, report: body as Report };
    if (!body) return { ok: false, status: res.status, message: 'The stats need the Worker: run npm run serve, not npm run dev.' };
    return { ok: false, status: res.status, message: (body as { error?: string }).error ?? `Error ${res.status}` };
  } catch {
    return { ok: false, status: 0, message: 'Couldn’t reach the stats. Check your connection.' };
  }
}

function login(message = ''): void {
  const input = h('input', { type: 'password', placeholder: 'Password', 'aria-label': 'Password', autocomplete: 'current-password', required: true });
  const own = h('input', { type: 'checkbox', checked: true });
  const note = h('p', { class: 'note bad', 'aria-live': 'polite' }, message);
  const form = h(
    'form',
    {
      class: 'login',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        note.textContent = '';
        const answer = await fetchReport(input.value, 30);
        if (!answer.ok) {
          note.textContent = answer.status === 401 ? 'Wrong password.' : answer.message;
          return;
        }
        stored(PASSWORD_KEY, input.value);
        setOptedOut(own.checked);
        show(input.value, answer);
      },
    },
    h('h1', null, 'Vitals ', h('small', null, 'usage stats')),
    input,
    h('label', null, own, 'Don’t count my own play in this browser'),
    h('button', { class: 'primary', type: 'submit' }, 'Open'),
    note,
  );
  root.replaceChildren(form);
  input.focus();
}

function show(password: string, first?: Answer): void {
  let range = Number(stored(RANGE_KEY) ?? '30') as Range;
  if (!RANGES.includes(range)) range = 30;
  const body = h('div', null, h('p', { class: 'note' }, 'Loading…'));
  const chips = h('div', { class: 'filters', role: 'group', 'aria-label': 'Period' });
  const own = h('input', { type: 'checkbox', checked: optedOut(), onchange: () => setOptedOut(own.checked) });

  const load = async (answer?: Answer) => {
    drawChips();
    hideTip();
    answer ??= await fetchReport(password, range);
    if (!answer.ok) {
      if (answer.status === 401) {
        stored(PASSWORD_KEY, null);
        return login('The password has changed. Type the new one.');
      }
      body.replaceChildren(h('p', { class: 'note bad' }, answer.message));
      return;
    }
    body.replaceChildren(...render(answer.report));
  };
  const drawChips = () =>
    chips.replaceChildren(
      ...RANGES.map((r) =>
        h(
          'button',
          {
            'aria-pressed': String(r === range),
            onclick: () => {
              range = r;
              stored(RANGE_KEY, String(r));
              body.replaceChildren(h('p', { class: 'note' }, 'Loading…'));
              void load();
            },
          },
          RANGE_LABELS[r],
        ),
      ),
      h('span', { class: 'spacer' }),
      h('label', null, own, 'Don’t count my play'),
      h('button', { onclick: () => void load() }, 'Refresh'),
      h(
        'button',
        {
          onclick: () => {
            stored(PASSWORD_KEY, null);
            login();
          },
        },
        'Log out',
      ),
    );

  root.replaceChildren(h('div', { class: 'bar-top' }, h('h1', null, 'Vitals ', h('small', null, 'usage stats'))), chips, body);
  void load(first && range === 30 ? first : undefined);
}

const saved = stored(PASSWORD_KEY);
if (saved) show(saved);
else login();
