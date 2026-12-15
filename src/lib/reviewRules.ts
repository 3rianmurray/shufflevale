// When to ask for an App Store rating: only once someone's clearly getting something out of the app, and rarely.
// Pure logic here, so it can be tested; asking (Apple's own rating prompt) is in review.ts.

/** What's remembered about asking (in the settings). */
export interface ReviewState {
  /** The days the app has been opened on (as YYYY-MM-DD), the latest few. */
  daysUsed?: string[];
  /** When the prompt was last asked for (ms). */
  lastAskedAt?: number;
  /** How many times it's been asked for. */
  asks?: number;
}

/** Days of use before asking: someone who's come back, not a first look. */
export const DAYS_BEFORE_ASKING = 3;
/** Cards of their own before asking: a real deck made. */
export const CARDS_BEFORE_ASKING = 5;
/** Between asks (Apple also shows the prompt at most 3 times a year). */
export const DAYS_BETWEEN_ASKS = 60;
/** Asks in all. */
export const MAX_ASKS = 3;
/** How many days of use are remembered: enough to know. */
const DAYS_KEPT = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A day as YYYY-MM-DD, in the phone's own time zone. */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The state with today counted as a day of use. */
export function withDayUsed(state: ReviewState, now: number): ReviewState {
  const today = dayOf(now);
  const days = state.daysUsed ?? [];
  if (days.includes(today)) return state;
  return { ...state, daysUsed: [...days, today].slice(-DAYS_KEPT) };
}

/** Whether now's a good time to ask: used on a few days, a real deck made, not asked lately, not asked too often. */
export function shouldAsk(state: ReviewState, ownCards: number, now: number): boolean {
  if ((state.daysUsed?.length ?? 0) < DAYS_BEFORE_ASKING) return false;
  if (ownCards < CARDS_BEFORE_ASKING) return false;
  if ((state.asks ?? 0) >= MAX_ASKS) return false;
  return state.lastAskedAt === undefined || now - state.lastAskedAt >= DAYS_BETWEEN_ASKS * DAY_MS;
}

/** The state once asked. */
export function asked(state: ReviewState, now: number): ReviewState {
  return { ...state, lastAskedAt: now, asks: (state.asks ?? 0) + 1 };
}
