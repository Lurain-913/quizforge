import type { FsrsRating, FsrsState, ReviewCard } from '../types/models';

/**
 * Deterministic FSRS-4.5 scheduler for local-first spaced repetition.
 * References default parameters from the open FSRS-4.5 specification.
 */
const W = [
  0.4, 0.6, 2.4, 5.8, // w0-w3: initial stability for Again, Hard, Good, Easy
  4.93, 0.94, 0.86, // w4-w6: difficulty init & delta
  0.01, // w7: mean reversion weight
  1.49, 0.14, 0.94, // w8-w10: recall stability growth
  2.18, 0.05, 0.34, 1.26, // w11-w14: lapse stability
  0.29, 2.61, // w15-w16: hard penalty & easy bonus
];

const REQUEST_RETENTION = 0.9;
const MAXIMUM_INTERVAL = 36500; // 100 years in days
const DECAY = -0.5;
const FACTOR = Math.pow(0.9, 1 / DECAY) - 1; // 19 / 81
const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function initDifficulty(rating: FsrsRating): number {
  return clamp(W[4] - W[5] * (rating - 3), 1, 10);
}

function initStability(rating: FsrsRating): number {
  return Math.max(0.1, W[rating - 1]);
}

function nextDifficulty(d: number, rating: FsrsRating): number {
  const nextD = d - W[6] * (rating - 3);
  const meanReverted = W[7] * initDifficulty(3) + (1 - W[7]) * nextD;
  return clamp(meanReverted, 1, 10);
}

function forgettingCurve(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0;
  return Math.pow(1 + (FACTOR * Math.max(0, elapsedDays)) / stability, DECAY);
}

function nextIntervalDays(stability: number): number {
  const raw = (stability / FACTOR) * (Math.pow(REQUEST_RETENTION, 1 / DECAY) - 1);
  return clamp(Math.round(raw), 1, MAXIMUM_INTERVAL);
}

function nextRecallStability(
  d: number,
  s: number,
  r: number,
  rating: FsrsRating,
): number {
  const hardPenalty = rating === 2 ? W[15] : 1;
  const easyBonus = rating === 4 ? W[16] : 1;
  const nextS =
    s *
    (1 +
      Math.exp(W[8]) *
        (11 - d) *
        Math.pow(s, -W[9]) *
        (Math.exp((1 - r) * W[10]) - 1) *
        hardPenalty *
        easyBonus);
  return Math.max(0.1, nextS);
}

function nextForgetStability(d: number, s: number, r: number): number {
  const nextS =
    W[11] *
    Math.pow(d, -W[12]) *
    (Math.pow(s + 1, W[13]) - 1) *
    Math.exp((1 - r) * W[14]);
  return Math.max(0.1, Math.min(s, nextS));
}

export function createInitialCard(
  questionId: string,
  bankId: string,
  now = Date.now(),
): ReviewCard {
  return {
    questionId,
    bankId,
    due: now,
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    lastReview: undefined,
  };
}

export function scheduleCard(
  card: ReviewCard,
  rating: FsrsRating,
  now = Date.now(),
): ReviewCard {
  const elapsedDays = card.lastReview
    ? Math.max(0, (now - card.lastReview) / MS_PER_DAY)
    : 0;

  let stability = card.stability;
  let difficulty = card.difficulty;
  let scheduledDays = card.scheduledDays;
  let state: FsrsState = card.state;
  let lapses = card.lapses;
  const reps = card.reps + 1;
  let due = now;

  if (card.state === 0) {
    // New card
    stability = initStability(rating);
    difficulty = initDifficulty(rating);
    if (rating === 1) {
      state = 1; // Learning
      scheduledDays = 0;
      due = now + 5 * MS_PER_MINUTE;
    } else if (rating === 2) {
      state = 1;
      scheduledDays = 0;
      due = now + 10 * MS_PER_MINUTE;
    } else if (rating === 3) {
      state = 2; // Review
      scheduledDays = nextIntervalDays(stability);
      due = now + scheduledDays * MS_PER_DAY;
    } else {
      state = 2;
      scheduledDays = Math.max(nextIntervalDays(stability), 4);
      due = now + scheduledDays * MS_PER_DAY;
    }
  } else if (card.state === 1 || card.state === 3) {
    // Learning or Relearning
    difficulty = nextDifficulty(card.difficulty || initDifficulty(3), rating);
    if (rating === 1) {
      stability = Math.max(0.1, card.stability * 0.7);
      scheduledDays = 0;
      state = card.state;
      due = now + 5 * MS_PER_MINUTE;
    } else if (rating === 2) {
      stability = Math.max(0.2, card.stability || initStability(2));
      scheduledDays = 0;
      state = card.state;
      due = now + 15 * MS_PER_MINUTE;
    } else if (rating === 3) {
      stability = Math.max(1.0, card.stability || initStability(3));
      state = 2;
      scheduledDays = nextIntervalDays(stability);
      due = now + scheduledDays * MS_PER_DAY;
    } else {
      stability = Math.max(3.0, (card.stability || initStability(4)) * 1.3);
      state = 2;
      scheduledDays = Math.max(2, nextIntervalDays(stability));
      due = now + scheduledDays * MS_PER_DAY;
    }
  } else {
    // Review state (2)
    const retrievability = forgettingCurve(elapsedDays, card.stability);
    difficulty = nextDifficulty(card.difficulty, rating);

    if (rating === 1) {
      lapses += 1;
      stability = nextForgetStability(difficulty, card.stability, retrievability);
      state = 3; // Relearning
      scheduledDays = 0;
      due = now + 10 * MS_PER_MINUTE;
    } else {
      stability = nextRecallStability(difficulty, card.stability, retrievability, rating);
      state = 2;
      const baseInterval = nextIntervalDays(stability);
      if (rating === 2) {
        scheduledDays = clamp(Math.max(card.scheduledDays + 1, Math.round(baseInterval * 0.9)), 1, MAXIMUM_INTERVAL);
      } else if (rating === 3) {
        scheduledDays = clamp(Math.max(card.scheduledDays + 1, baseInterval), 1, MAXIMUM_INTERVAL);
      } else {
        scheduledDays = clamp(Math.max(card.scheduledDays + 2, Math.round(baseInterval * 1.3)), 2, MAXIMUM_INTERVAL);
      }
      due = now + scheduledDays * MS_PER_DAY;
    }
  }

  return {
    questionId: card.questionId,
    bankId: card.bankId,
    due,
    stability: Number(stability.toFixed(4)),
    difficulty: Number(difficulty.toFixed(4)),
    elapsedDays: Number(elapsedDays.toFixed(4)),
    scheduledDays,
    reps,
    lapses,
    state,
    lastReview: now,
  };
}

export function formatIntervalLabel(card: ReviewCard, now = Date.now()): string {
  const diffMs = Math.max(0, card.due - now);
  const diffMin = Math.round(diffMs / MS_PER_MINUTE);
  if (diffMin < 60) {
    return `${Math.max(1, diffMin)}分钟`;
  }
  const diffHours = Math.round(diffMs / (60 * MS_PER_MINUTE));
  if (diffHours < 24) {
    return `${diffHours}小时`;
  }
  const days = Math.max(1, Math.round(diffMs / MS_PER_DAY));
  if (days < 30) {
    return `${days}天`;
  }
  if (days < 365) {
    return `${(days / 30).toFixed(1).replace(/\.0$/, '')}个月`;
  }
  return `${(days / 365).toFixed(1).replace(/\.0$/, '')}年`;
}

export function previewIntervals(
  card: ReviewCard,
  now = Date.now(),
): Record<FsrsRating, string> {
  return {
    1: formatIntervalLabel(scheduleCard(card, 1, now), now),
    2: formatIntervalLabel(scheduleCard(card, 2, now), now),
    3: formatIntervalLabel(scheduleCard(card, 3, now), now),
    4: formatIntervalLabel(scheduleCard(card, 4, now), now),
  };
}

export const RATING_META: Record<FsrsRating, { label: string; colorClass: string }> = {
  1: { label: '重来', colorClass: 'bg-rose-500 hover:bg-rose-600 text-white' },
  2: { label: '困难', colorClass: 'bg-amber-500 hover:bg-amber-600 text-white' },
  3: { label: '良好', colorClass: 'bg-emerald-500 hover:bg-emerald-600 text-white' },
  4: { label: '简单', colorClass: 'bg-sky-500 hover:bg-sky-600 text-white' },
};
