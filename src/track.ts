// Recording what players do, for the usage stats (src/analytics.ts says what
// is recorded). Events wait in a queue kept in the browser and go to
// /api/events a few at a time, so a round played offline is sent once the
// connection is back. Nothing here changes how the game plays, and every
// failure is silent.
import { MAX_EVENTS_PER_BATCH, randomId, type Batch, type Device, type EventName, type FeatureId, type Props, type TrackedEvent } from './analytics';

const PLAYER_KEY = 'body-quiz:player';
const QUEUE_KEY = 'body-quiz:events';
/** Set by the stats page, so the owner's own play isn't counted. */
export const OPT_OUT_KEY = 'body-quiz:no-stats';
/** The most events kept waiting; past it, the oldest go. */
const MAX_QUEUE = 500;
/** Events go this long after the last one, so a burst goes together and little is left for the page's closing, which browsers don't always let send. */
const SEND_AFTER_MS = 3000;
/** And this often anyway, to retry what failed. */
const SEND_EVERY_MS = 20_000;

function storage(key: string, value?: string | null): string | null {
  try {
    if (value === null) localStorage.removeItem(key);
    else if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Whether this browser's play is left out of the stats. */
export const optedOut = () => storage(OPT_OUT_KEY) === '1';
export const setOptedOut = (out: boolean) => storage(OPT_OUT_KEY, out ? '1' : null);

function device(): Device {
  const touch = matchMedia('(pointer: coarse)').matches;
  if (!touch) return 'desktop';
  return Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet';
}

const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

let on = false;
let player = '';
const session = randomId();
let queue: TrackedEvent[] = [];
let sending = false;
let soon = 0;
/** Called when the page goes away, for what is still open then (a round left by closing the app). */
let onLeave: (() => void) | null = null;

function save(): void {
  storage(QUEUE_KEY, queue.length ? JSON.stringify(queue) : null);
}

function batch(events: TrackedEvent[]): Batch {
  return { player, session, device: device(), installed: installed(), events };
}

const endpoint = () => new URL('api/events', document.baseURI).href;

/** Sends what is queued. With `leaving`, as a beacon, which the browser delivers after the page is gone. */
async function flush(leaving = false): Promise<void> {
  if (!on || sending || !queue.length || !navigator.onLine) return;
  const events = queue.slice(0, MAX_EVENTS_PER_BATCH);
  const body = JSON.stringify(batch(events));
  if (leaving && navigator.sendBeacon?.(endpoint(), body)) {
    queue = queue.slice(events.length);
    save();
    return;
  }
  sending = true;
  try {
    const res = await fetch(endpoint(), { method: 'POST', body, keepalive: true, headers: { 'content-type': 'application/json' } });
    // A batch the server turns down would be turned down again, so it goes too.
    if (res.ok || res.status === 400) {
      queue = queue.filter((e) => !events.includes(e));
      save();
    }
  } catch {
    // Offline or no Worker (npm run dev): it stays queued.
  } finally {
    sending = false;
  }
  if (queue.length >= MAX_EVENTS_PER_BATCH && !leaving) void flush();
}

/** Records an event. Does nothing until startTracking, or when this browser is left out. */
export function track(name: EventName, props: Props = {}): void {
  if (!on) return;
  queue.push({ name, at: Date.now(), props });
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
  save();
  clearTimeout(soon);
  soon = window.setTimeout(() => void flush(), SEND_AFTER_MS);
}

/** Records the use of a button or tool, with the mode on screen. */
export function trackFeature(feature: FeatureId, mode?: string | null, detail?: string): void {
  const props: Props = { feature };
  if (mode) props.mode = mode;
  if (detail) props.detail = detail;
  track('feature', props);
}

/** What to record if the page is closed now. The game keeps it up to date as rounds start and end. */
export function whenLeaving(fn: (() => void) | null): void {
  onLeave = fn;
}

/**
 * Starts recording, with a `visit`. Only in a built game (`npm run serve` and
 * the live site): `npm run dev` has no Worker to send to.
 */
export function startTracking(): void {
  if (!import.meta.env.PROD || optedOut()) return;
  on = true;
  try {
    queue = JSON.parse(storage(QUEUE_KEY) ?? '[]') as TrackedEvent[];
  } catch {
    queue = [];
  }
  const first = !storage(PLAYER_KEY);
  player = storage(PLAYER_KEY) ?? storage(PLAYER_KEY, randomId()) ?? randomId();
  const path = location.pathname;
  const entry = path.endsWith('/battle') ? 'battle link' : path.endsWith('/challenge') ? 'challenge link' : 'menu';
  // What was queued last time, offline or as the app closed, goes now, with the visit.
  track('visit', { entry, first });
  window.setInterval(() => void flush(), SEND_EVERY_MS);
  window.addEventListener('online', () => void flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush(true);
  });
  window.addEventListener('pagehide', () => {
    onLeave?.();
    onLeave = null;
    void flush(true);
  });
}
