import { describe, expect, it } from 'vitest';
import type { Word } from '../types';
import { memoryStorage } from './memoryStorage';
import {
  PROGRESS_KEY,
  emptyProgress,
  loadProgress,
  parseProgress,
  progressSnapshot,
  recordQuizResult,
  recordWordViewed,
  dueQuizWords,
  storeProgress,
  type ProgressState,
  type WordProgress,
} from './progress';

function word(id: number, headword: string, oratorId: number): Word {
  return {
    id,
    word: headword,
    definition: `Defined as ${headword}.`,
    example: '',
    partOfSpeech: 'noun',
    oratorId,
    complexity: 'intermediate',
    source: null,
    speech: null,
    categories: [],
    pronunciation: null,
  };
}

function row(partial: Partial<WordProgress> & Pick<WordProgress, 'nextDueAtEpochMillis'>): WordProgress {
  return {
    box: 1,
    correctCount: 1,
    incorrectCount: 0,
    lastReviewedAtEpochMillis: 1,
    ...partial,
  };
}

describe('progress storage', () => {
  it('round-trips a quiz history and keeps the best streak after a miss', () => {
    let progress = recordWordViewed(emptyProgress(), 8, '2026-04-02');
    progress = recordWordViewed(progress, 8, '2026-04-02');
    progress = recordQuizResult(progress, 8, true, 1_000, '2026-04-02');
    progress = recordQuizResult(progress, 8, true, 2_000, '2026-04-02');
    progress = recordQuizResult(progress, 8, true, 3_000, '2026-04-02');
    const missed = recordQuizResult(progress, 8, false, 4_000, '2026-04-03');

    expect(missed.openedWordIds).toEqual([8]);
    expect(missed.quizAttemptCount).toBe(4);
    expect(missed.quizCorrectCount).toBe(3);
    expect(missed.quizStreak).toBe(0);
    expect(missed.bestQuizStreak).toBe(3);
    expect(missed.dailyStreak).toBe(2);
    expect(missed.bestDailyStreak).toBe(2);
    expect(missed.words['8']).toEqual({
      box: 0,
      correctCount: 3,
      incorrectCount: 1,
      lastReviewedAtEpochMillis: 4_000,
      nextDueAtEpochMillis: 4_000,
    });

    const storage = memoryStorage();
    storeProgress(missed, storage);
    expect(loadProgress(storage)).toEqual(missed);
    expect(storage.getItem(PROGRESS_KEY)).toContain('"bestQuizStreak":3');
  });

  it('ignores an invalid word id without counting the day', () => {
    const start = emptyProgress();
    expect(recordWordViewed(start, 0, '2026-04-02')).toBe(start);
    expect(recordWordViewed(start, 1.5, '2026-04-02')).toBe(start);
  });

  it('drops corrupt progress instead of inventing a history', () => {
    expect(parseProgress(null)).toEqual(emptyProgress());
    expect(parseProgress('')).toEqual(emptyProgress());
    expect(parseProgress('{not json')).toEqual(emptyProgress());
    expect(parseProgress('[]')).toEqual(emptyProgress());
    expect(parseProgress('null')).toEqual(emptyProgress());
    const storage = memoryStorage({ [PROGRESS_KEY]: '"a string"' });
    expect(loadProgress(storage)).toEqual(emptyProgress());
  });

  it('keeps the usable rows when the rest of the blob is junk', () => {
    const raw = JSON.stringify({
      openedWordIds: [1, 0, -3, 1.2, '4', 8, 8],
      quizCorrectCount: 'nope',
      quizAttemptCount: 3,
      quizStreak: null,
      bestQuizStreak: 9,
      dailyStreak: 1e309,
      bestDailyStreak: 4,
      lastActiveDate: '2026-04-02',
      words: {
        '8': row({ box: 2, correctCount: 2, incorrectCount: 1, nextDueAtEpochMillis: 20 }),
        bad: row({ nextDueAtEpochMillis: 2 }),
        '9': { box: '2' },
        '10': null,
      },
    });
    const parsed = parseProgress(raw);
    expect(parsed.openedWordIds).toEqual([1, 8, 8]);
    expect(parsed.quizCorrectCount).toBe(0);
    expect(parsed.quizAttemptCount).toBe(3);
    expect(parsed.quizStreak).toBe(0);
    expect(parsed.bestQuizStreak).toBe(9);
    expect(parsed.dailyStreak).toBe(0);
    expect(parsed.bestDailyStreak).toBe(4);
    expect(parsed.lastActiveDate).toBe('2026-04-02');
    expect(parsed.words).toEqual({
      '8': row({ box: 2, correctCount: 2, incorrectCount: 1, nextDueAtEpochMillis: 20 }),
    });
  });

  it('reviews the soonest due words inside the chosen pool', () => {
    const library = [
      word(1, 'valor', 10),
      word(2, 'candor', 10),
      word(3, 'zeal', 20),
      word(4, 'hope', 10),
    ];
    const progress: ProgressState = {
      ...emptyProgress(),
      words: {
        '1': row({ box: 0, correctCount: 0, incorrectCount: 1, nextDueAtEpochMillis: 100 }),
        '2': row({ nextDueAtEpochMillis: 100 }),
        '3': row({ nextDueAtEpochMillis: 300 }),
        '4': row({ box: 2, nextDueAtEpochMillis: 900 }),
        '99': row({ box: 0, correctCount: 0, incorrectCount: 1, nextDueAtEpochMillis: 50 }),
      },
    };
    const due = dueQuizWords({
      progress,
      words: library,
      oratorIds: new Set([10, 20]),
      savedOnly: false,
      savedIds: new Set([3]),
      nowMillis: 500,
      limit: 2,
    });
    expect(due.map((item) => item.id)).toEqual([1, 2]);

    expect(
      dueQuizWords({
        progress,
        words: library,
        oratorIds: new Set(),
        savedOnly: true,
        savedIds: new Set([3, 4]),
        nowMillis: 500,
        limit: 8,
      }).map((item) => item.id),
    ).toEqual([3]);

    expect(
      dueQuizWords({
        progress,
        words: library,
        oratorIds: new Set(),
        savedOnly: false,
        savedIds: new Set([1, 2, 3]),
        nowMillis: 500,
        limit: 8,
      }),
    ).toEqual([]);
  });

  it('keeps a streak across New Year and a leap day, and restarts after a gap', () => {
    const carried: ProgressState = {
      ...emptyProgress(),
      dailyStreak: 6,
      bestDailyStreak: 6,
      lastActiveDate: '2025-12-31',
    };
    expect(progressSnapshot(carried, 0, '2026-01-01', 0).dailyStreak).toBe(6);
    expect(progressSnapshot(carried, 0, '2026-01-02', 0).dailyStreak).toBe(0);

    const continued = recordWordViewed(carried, 4, '2026-01-01');
    expect(continued.dailyStreak).toBe(7);
    expect(continued.bestDailyStreak).toBe(7);

    const afterGap = recordWordViewed(carried, 4, '2026-01-02');
    expect(afterGap.dailyStreak).toBe(1);
    expect(afterGap.bestDailyStreak).toBe(6);

    const leap: ProgressState = {
      ...emptyProgress(),
      dailyStreak: 2,
      bestDailyStreak: 2,
      lastActiveDate: '2024-02-29',
    };
    expect(progressSnapshot(leap, 0, '2024-03-01', 0).dailyStreak).toBe(2);
  });
});
