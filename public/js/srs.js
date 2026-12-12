/**
 * Spaced Repetition (SM-2) helpers for 笔记 · Bǐjì
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

export function startOfDay(ts = Date.now()) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function addDays(ts, days) {
  return ts + days * DAY_MS;
}

export function createInitialSrs(now = Date.now()) {
  return {
    interval: 1,
    ease: 2.5,
    repetitions: 0,
    lapses: 0,
    nextReview: addDays(startOfDay(now), 1),
    lastReviewed: null,
  };
}

export function reviewItemSrs(srs, quality, now = Date.now()) {
  const prev = { ...createInitialSrs(now), ...(srs || {}) };
  let { interval, ease, repetitions, lapses } = prev;

  if (quality === 1) {
    // Again
    repetitions = 0;
    interval = 1;
    lapses = (lapses || 0) + 1;
    ease = Math.max(1.3, ease - 0.2);
  } else if (quality === 2) {
    // Hard
    repetitions = Math.max(1, repetitions + 1);
    interval = Math.max(1, Math.round(interval * 1.2));
    ease = Math.max(1.3, ease - 0.15);
  } else if (quality === 3) {
    // Good
    repetitions += 1;
    if (repetitions === 1) interval = 1;
    else if (repetitions === 2) interval = 4;
    else interval = Math.round(interval * ease);
  } else {
    // Easy (4)
    repetitions += 1;
    if (repetitions === 1) interval = 4;
    else interval = Math.round(interval * ease * 1.3);
    ease = Math.min(3.0, ease + 0.15);
  }

  return {
    interval,
    ease: Number(ease.toFixed(2)),
    repetitions,
    lapses,
    lastReviewed: now,
    nextReview: addDays(startOfDay(now), interval),
  };
}

export function isDueForReview(item, now = Date.now()) {
  if (!item) return false;
  if (item.status === 'mastered') {
    const next = item.srs?.nextReview;
    return Boolean(next && next <= now);
  }
  const next = item.srs?.nextReview;
  if (!next) return true;
  return next <= now;
}

export function formatRelativeDate(ts) {
  if (!ts) return 'Never';
  const diffDays = Math.round((startOfDay(ts) - startOfDay(Date.now())) / DAY_MS);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';
  if (diffDays > 1) return `In ${diffDays}d`;
  return `${Math.abs(diffDays)}d overdue`;
}
