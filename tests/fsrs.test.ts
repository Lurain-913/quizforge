import { describe, expect, it } from 'vitest';
import { createInitialCard, previewIntervals, scheduleCard } from '../src/core/fsrs';

describe('FSRS-4.5 Scheduler', () => {
  const baseTime = new Date('2026-12-30T10:00:00Z').getTime();

  it('creates an initial new card due immediately', () => {
    const card = createInitialCard('q1', 'b1', baseTime);
    expect(card.state).toBe(0);
    expect(card.reps).toBe(0);
    expect(card.due).toBe(baseTime);
  });

  it('orders intervals monotonically across Again < Hard < Good < Easy', () => {
    const card = createInitialCard('q1', 'b1', baseTime);
    const again = scheduleCard(card, 1, baseTime);
    const hard = scheduleCard(card, 2, baseTime);
    const good = scheduleCard(card, 3, baseTime);
    const easy = scheduleCard(card, 4, baseTime);

    expect(again.due).toBeLessThan(hard.due);
    expect(hard.due).toBeLessThan(good.due);
    expect(good.due).toBeLessThan(easy.due);
    expect(again.state).toBe(1);
    expect(good.state).toBe(2);
    expect(easy.scheduledDays).toBeGreaterThanOrEqual(4);
  });

  it('grows stability and scheduled days on repeated Good reviews', () => {
    let card = createInitialCard('q1', 'b1', baseTime);
    card = scheduleCard(card, 3, baseTime);
    const firstInterval = card.scheduledDays;
    const firstStability = card.stability;

    const secondReviewAt = card.due;
    card = scheduleCard(card, 3, secondReviewAt);

    expect(card.reps).toBe(2);
    expect(card.stability).toBeGreaterThan(firstStability);
    expect(card.scheduledDays).toBeGreaterThan(firstInterval);
  });

  it('increments lapses and re-enters relearning when forgotten', () => {
    let card = createInitialCard('q1', 'b1', baseTime);
    card = scheduleCard(card, 3, baseTime);
    expect(card.state).toBe(2);

    const lapsed = scheduleCard(card, 1, card.due);
    expect(lapsed.lapses).toBe(1);
    expect(lapsed.state).toBe(3);
    expect(lapsed.scheduledDays).toBe(0);
  });

  it('formats readable preview labels for all 4 buttons', () => {
    const card = createInitialCard('q1', 'b1', baseTime);
    const labels = previewIntervals(card, baseTime);
    expect(labels[1]).toContain('分钟');
    expect(labels[2]).toContain('分钟');
    expect(labels[3]).toContain('天');
    expect(labels[4]).toContain('天');
  });
});
