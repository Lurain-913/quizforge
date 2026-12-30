import { describe, expect, it } from 'vitest';
import {
  computeGroupTotals,
  gradeAccountingEntry,
  gradeFillBlank,
  gradeMultipleChoice,
  gradeShortAnswerSelf,
  gradeSingleChoice,
} from '../src/core/grading';
import type { JournalEntryGroup } from '../src/types/models';

describe('Grading Engine (5 Question Types)', () => {
  it('grades single choice accurately', () => {
    expect(gradeSingleChoice(['B'], ['b']).isCorrect).toBe(true);
    expect(gradeSingleChoice(['B'], ['A']).isCorrect).toBe(false);
    expect(gradeSingleChoice(['B'], []).isCorrect).toBe(false);
  });

  it('grades multiple choice with optional partial credit', () => {
    expect(gradeMultipleChoice(['A', 'C'], ['C', 'A']).isCorrect).toBe(true);
    expect(gradeMultipleChoice(['A', 'C'], ['A', 'B']).scoreRatio).toBe(0);
    expect(gradeMultipleChoice(['A', 'C'], ['A'], false).scoreRatio).toBe(0);
    expect(gradeMultipleChoice(['A', 'C'], ['A'], true).scoreRatio).toBeGreaterThan(0);
    expect(gradeMultipleChoice(['A', 'C'], ['A'], true).isCorrect).toBe(false);
  });

  it('grades fill-in-the-blank with synonyms and whitespace normalization', () => {
    const res = gradeFillBlank(
      ['资产', '所有者权益|股东权益'],
      ['  资产  ', '股东权益'],
    );
    expect(res.isCorrect).toBe(true);
    expect(res.blankResults).toEqual([true, true]);

    const partial = gradeFillBlank(['资产', '所有者权益'], ['资产', '负债']);
    expect(partial.isCorrect).toBe(false);
    expect(partial.scoreRatio).toBe(0.5);
    expect(partial.blankResults).toEqual([true, false]);
  });

  it('grades accounting entries independent of line order and dash formatting', () => {
    const expected: JournalEntryGroup[] = [
      {
        lines: [
          { id: 'e1', direction: 'debit', subject: '应收账款', subSubject: '乙公司', amount: 11300 },
          { id: 'e2', direction: 'credit', subject: '主营业务收入', amount: 10000 },
          { id: 'e3', direction: 'credit', subject: '应交税费', subSubject: '应交增值税(销项税额)', amount: 1300 },
        ],
      },
    ];

    const user: JournalEntryGroup[] = [
      {
        lines: [
          { id: 'u1', direction: 'credit', subject: '应交税费', subSubject: '应交增值税（销项税额）', amount: 1300 },
          { id: 'u2', direction: 'debit', subject: '应收账款', subSubject: '乙公司', amount: 11300 },
          { id: 'u3', direction: 'credit', subject: '主营业务收入', amount: 10000 },
        ],
      },
    ];

    const res = gradeAccountingEntry(expected, user);
    expect(res.isCorrect).toBe(true);
    expect(res.scoreRatio).toBe(1);
    expect(res.journalResults?.[0].isBalanced).toBe(true);
  });

  it('detects wrong amounts, wrong directions, missing and extra lines in accounting entries', () => {
    const expected: JournalEntryGroup[] = [
      {
        lines: [
          { id: 'e1', direction: 'debit', subject: '管理费用', amount: 2000 },
          { id: 'e2', direction: 'credit', subject: '银行存款', amount: 2000 },
        ],
      },
    ];

    const user: JournalEntryGroup[] = [
      {
        lines: [
          { id: 'u1', direction: 'credit', subject: '管理费用', amount: 2000 },
          { id: 'u2', direction: 'credit', subject: '银行存款', amount: 1500 },
          { id: 'u3', direction: 'debit', subject: '库存现金', amount: 500 },
        ],
      },
    ];

    const totals = computeGroupTotals(user[0].lines);
    expect(totals.isBalanced).toBe(false);

    const res = gradeAccountingEntry(expected, user);
    expect(res.isCorrect).toBe(false);
    const statuses = res.journalResults?.[0].diffs.map((d) => d.status) ?? [];
    expect(statuses).toContain('wrong_direction');
    expect(statuses).toContain('wrong_amount');
    expect(statuses).toContain('extra');
  });

  it('grades short answer self-evaluations', () => {
    expect(gradeShortAnswerSelf('correct').isCorrect).toBe(true);
    expect(gradeShortAnswerSelf('partial').scoreRatio).toBe(0.5);
    expect(gradeShortAnswerSelf('wrong').scoreRatio).toBe(0);
  });
});
