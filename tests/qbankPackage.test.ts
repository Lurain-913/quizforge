import { describe, expect, it } from 'vitest';
import { exportQbankZip, importQbankZip } from '../src/core/qbankPackage';
import type { AttemptRecord, Question, QuestionBank, ReviewCard } from '../src/types/models';

describe('.qbank Package Round-Trip', () => {
  it('preserves banks, questions, embedded images, and progress across export/import', async () => {
    const fakePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const bank: QuestionBank = {
      id: 'bank_1',
      name: '会计测试题库',
      description: '用于验证导入导出',
      createdAt: 1000,
      updatedAt: 2000,
    };
    const question: Question = {
      id: 'q_1',
      bankId: 'bank_1',
      type: 'accounting_entry',
      chapter: '第一章',
      orderIndex: 0,
      stem: '收到投资款 100,000 元存入银行。',
      images: [fakePng],
      inlineImages: { i0: fakePng },
      journalGroups: [
        {
          lines: [
            { id: 'jl_1', direction: 'debit', subject: '银行存款', amount: 100000 },
            { id: 'jl_2', direction: 'credit', subject: '实收资本', amount: 100000 },
          ],
        },
      ],
      isFavorite: true,
      inMistakeBook: false,
      wrongCount: 1,
      correctStreak: 2,
      createdAt: 1000,
      updatedAt: 2000,
    };
    const attempt: AttemptRecord = {
      id: 'att_1',
      questionId: 'q_1',
      bankId: 'bank_1',
      mode: 'practice',
      userAnswer: {},
      isCorrect: true,
      scoreRatio: 1,
      createdAt: 2000,
    };
    const card: ReviewCard = {
      questionId: 'q_1',
      bankId: 'bank_1',
      due: 999999,
      stability: 2.4,
      difficulty: 4.9,
      elapsedDays: 0,
      scheduledDays: 3,
      reps: 1,
      lapses: 0,
      state: 2,
      lastReview: 2000,
    };

    const zipBytes = await exportQbankZip({
      banks: [bank],
      questions: [question],
      attempts: [attempt],
      reviewCards: [card],
      includeProgress: true,
    });

    const imported = await importQbankZip(zipBytes, { remapIds: true });
    expect(imported.manifest.format).toBe('quizforge-qbank');
    expect(imported.banks.length).toBe(1);
    expect(imported.questions.length).toBe(1);
    expect(imported.banks[0].id).not.toBe('bank_1');
    expect(imported.questions[0].bankId).toBe(imported.banks[0].id);
    expect(imported.questions[0].images?.[0]).toBe(fakePng);
    expect(imported.questions[0].inlineImages?.i0).toBe(fakePng);
    expect(imported.questions[0].journalGroups?.[0].lines.length).toBe(2);
    expect(imported.attempts.length).toBe(1);
    expect(imported.attempts[0].questionId).toBe(imported.questions[0].id);
    expect(imported.reviewCards[0].questionId).toBe(imported.questions[0].id);
    expect(imported.reviewCards[0].scheduledDays).toBe(3);
  });
});
