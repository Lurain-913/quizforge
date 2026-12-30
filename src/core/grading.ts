import type {
  GradeResult,
  JournalEntryGroup,
  JournalGroupGradeResult,
  JournalLine,
  JournalLineDiff,
  Question,
  UserAnswerPayload,
} from '../types/models';

const AMOUNT_EPSILON = 0.01;

export function normalizeText(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\u3000/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[，]/g, ',')
    .replace(/[；]/g, ';')
    .replace(/[：]/g, ':');
}

export function normalizeSubject(subject: string, subSubject?: string): string {
  const combined = subSubject?.trim()
    ? `${subject.trim()}-${subSubject.trim()}`
    : subject.trim();
  return combined
    .replace(/\s+/g, '')
    .replace(/——|—|–|－|\/|／|·|•/g, '-')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

export function splitSubjectAndSub(raw: string): { subject: string; subSubject?: string } {
  const cleaned = raw.trim().replace(/[—–－]+/g, '——');
  const dashIdx = cleaned.indexOf('——');
  if (dashIdx > 0) {
    return {
      subject: cleaned.slice(0, dashIdx).trim(),
      subSubject: cleaned.slice(dashIdx + 2).trim() || undefined,
    };
  }
  const hyphenIdx = cleaned.indexOf('-');
  if (hyphenIdx > 0) {
    return {
      subject: cleaned.slice(0, hyphenIdx).trim(),
      subSubject: cleaned.slice(hyphenIdx + 1).trim() || undefined,
    };
  }
  const slashIdx = cleaned.indexOf('/');
  if (slashIdx > 0) {
    return {
      subject: cleaned.slice(0, slashIdx).trim(),
      subSubject: cleaned.slice(slashIdx + 1).trim() || undefined,
    };
  }
  return { subject: cleaned };
}

export function roundMoney(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function computeGroupTotals(lines: JournalLine[]): {
  debitTotal: number;
  creditTotal: number;
  diff: number;
  isBalanced: boolean;
} {
  let debitTotal = 0;
  let creditTotal = 0;
  for (const line of lines) {
    const amt = Number.isFinite(line.amount) ? line.amount : 0;
    if (line.direction === 'debit') debitTotal += amt;
    else creditTotal += amt;
  }
  debitTotal = roundMoney(debitTotal);
  creditTotal = roundMoney(creditTotal);
  const diff = roundMoney(Math.abs(debitTotal - creditTotal));
  return {
    debitTotal,
    creditTotal,
    diff,
    isBalanced: lines.length > 0 && debitTotal > 0 && diff < AMOUNT_EPSILON,
  };
}

export function gradeSingleChoice(
  correctOptions: string[],
  selectedOptions: string[],
): GradeResult {
  const expected = [...new Set(correctOptions.map((o) => o.trim().toUpperCase()))].sort();
  const actual = [...new Set(selectedOptions.map((o) => o.trim().toUpperCase()))].sort();
  const isCorrect = expected.length > 0 && expected.join(',') === actual.join(',');
  return {
    isCorrect,
    scoreRatio: isCorrect ? 1 : 0,
    feedback: isCorrect
      ? '回答正确'
      : `回答错误，正确答案：${expected.join('') || '未设置'}`,
  };
}

export function gradeMultipleChoice(
  correctOptions: string[],
  selectedOptions: string[],
  partialCredit = false,
): GradeResult {
  const expected = [...new Set(correctOptions.map((o) => o.trim().toUpperCase()))].sort();
  const actual = [...new Set(selectedOptions.map((o) => o.trim().toUpperCase()))].sort();
  if (expected.length === 0) {
    return { isCorrect: false, scoreRatio: 0, feedback: '本题未设置参考答案' };
  }
  if (actual.length === 0) {
    return { isCorrect: false, scoreRatio: 0, feedback: `未选择答案，正确答案：${expected.join('')}` };
  }
  const expectedSet = new Set(expected);
  const hasWrong = actual.some((a) => !expectedSet.has(a));
  const matchedCount = actual.filter((a) => expectedSet.has(a)).length;

  if (!hasWrong && matchedCount === expected.length) {
    return { isCorrect: true, scoreRatio: 1, feedback: '全部选对' };
  }
  if (!hasWrong && partialCredit && matchedCount > 0) {
    const ratio = Number(((matchedCount / expected.length) * 0.5).toFixed(2));
    return {
      isCorrect: false,
      scoreRatio: ratio,
      feedback: `漏选部分正确项，正确答案：${expected.join('')}`,
    };
  }
  return {
    isCorrect: false,
    scoreRatio: 0,
    feedback: `${hasWrong ? '存在错选' : '漏选'}，正确答案：${expected.join('')}`,
  };
}

export function gradeFillBlank(
  expectedBlanks: string[],
  userInputs: string[],
): GradeResult {
  if (expectedBlanks.length === 0) {
    return { isCorrect: false, scoreRatio: 0, feedback: '本题未设置填空答案' };
  }
  const blankResults: boolean[] = expectedBlanks.map((expectedExpr, idx) => {
    const userRaw = userInputs[idx] ?? '';
    const userNorm = normalizeText(userRaw);
    if (!userNorm) return false;
    const candidates = expectedExpr
      .split('|')
      .map((s) => normalizeText(s))
      .filter(Boolean);
    return candidates.includes(userNorm);
  });
  const correctCount = blankResults.filter(Boolean).length;
  const ratio = Number((correctCount / expectedBlanks.length).toFixed(4));
  const isCorrect = correctCount === expectedBlanks.length;
  return {
    isCorrect,
    scoreRatio: ratio,
    blankResults,
    feedback: isCorrect
      ? '全部填写正确'
      : `答对 ${correctCount} / ${expectedBlanks.length} 空`,
  };
}

function gradeSingleJournalGroup(
  expectedGroup: JournalEntryGroup,
  userGroup: JournalEntryGroup,
): JournalGroupGradeResult {
  const expectedLines = expectedGroup.lines.filter((l) => l.subject.trim() !== '');
  const userLines = userGroup.lines.filter((l) => l.subject.trim() !== '');

  const expectedTotals = computeGroupTotals(expectedLines);
  const userTotals = computeGroupTotals(userLines);

  const matchedExpected = new Set<number>();
  const matchedUser = new Set<number>();
  const diffs: JournalLineDiff[] = [];

  // Pass 1: exact match (direction + normalized subject + amount)
  for (let u = 0; u < userLines.length; u++) {
    const uLine = userLines[u];
    const uSubj = normalizeSubject(uLine.subject, uLine.subSubject);
    for (let e = 0; e < expectedLines.length; e++) {
      if (matchedExpected.has(e)) continue;
      const eLine = expectedLines[e];
      const eSubj = normalizeSubject(eLine.subject, eLine.subSubject);
      if (
        uLine.direction === eLine.direction &&
        uSubj === eSubj &&
        Math.abs(uLine.amount - eLine.amount) < AMOUNT_EPSILON
      ) {
        matchedExpected.add(e);
        matchedUser.add(u);
        diffs.push({ status: 'correct', userLine: uLine, expectedLine: eLine });
        break;
      }
    }
  }

  // Pass 2: same direction + same subject, wrong amount
  for (let u = 0; u < userLines.length; u++) {
    if (matchedUser.has(u)) continue;
    const uLine = userLines[u];
    const uSubj = normalizeSubject(uLine.subject, uLine.subSubject);
    for (let e = 0; e < expectedLines.length; e++) {
      if (matchedExpected.has(e)) continue;
      const eLine = expectedLines[e];
      const eSubj = normalizeSubject(eLine.subject, eLine.subSubject);
      if (uLine.direction === eLine.direction && uSubj === eSubj) {
        matchedExpected.add(e);
        matchedUser.add(u);
        diffs.push({
          status: 'wrong_amount',
          userLine: uLine,
          expectedLine: eLine,
          message: `金额应为 ${eLine.amount.toLocaleString('zh-CN')}`,
        });
        break;
      }
    }
  }

  // Pass 3: same subject, wrong direction
  for (let u = 0; u < userLines.length; u++) {
    if (matchedUser.has(u)) continue;
    const uLine = userLines[u];
    const uSubj = normalizeSubject(uLine.subject, uLine.subSubject);
    for (let e = 0; e < expectedLines.length; e++) {
      if (matchedExpected.has(e)) continue;
      const eLine = expectedLines[e];
      const eSubj = normalizeSubject(eLine.subject, eLine.subSubject);
      if (uSubj === eSubj && uLine.direction !== eLine.direction) {
        matchedExpected.add(e);
        matchedUser.add(u);
        diffs.push({
          status: 'wrong_direction',
          userLine: uLine,
          expectedLine: eLine,
          message: `方向应为「${eLine.direction === 'debit' ? '借' : '贷'}」`,
        });
        break;
      }
    }
  }

  // Pass 4: match primary subject only when sub-subject differs (treat as wrong_amount/hint -> extra & missing if strictly checking)
  // Unmatched user lines are extra
  for (let u = 0; u < userLines.length; u++) {
    if (matchedUser.has(u)) continue;
    diffs.push({
      status: 'extra',
      userLine: userLines[u],
      message: '多余分录或科目名称不匹配',
    });
  }

  // Unmatched expected lines are missing
  for (let e = 0; e < expectedLines.length; e++) {
    if (matchedExpected.has(e)) continue;
    diffs.push({
      status: 'missing',
      expectedLine: expectedLines[e],
      message: '漏写该行分录',
    });
  }

  const correctCount = diffs.filter((d) => d.status === 'correct').length;
  const extraCount = diffs.filter((d) => d.status === 'extra').length;
  const totalExpected = Math.max(1, expectedLines.length);
  const rawScore = Math.max(0, (correctCount - extraCount * 0.25) / totalExpected);
  const allPerfect =
    correctCount === expectedLines.length &&
    diffs.every((d) => d.status === 'correct') &&
    expectedLines.length > 0;

  return {
    label: expectedGroup.label,
    userDebitTotal: userTotals.debitTotal,
    userCreditTotal: userTotals.creditTotal,
    isBalanced: userTotals.isBalanced,
    expectedDebitTotal: expectedTotals.debitTotal,
    expectedCreditTotal: expectedTotals.creditTotal,
    diffs,
    scoreRatio: allPerfect ? 1 : Number(rawScore.toFixed(4)),
  };
}

export function gradeAccountingEntry(
  expectedGroups: JournalEntryGroup[],
  userGroups: JournalEntryGroup[],
): GradeResult {
  if (expectedGroups.length === 0) {
    return { isCorrect: false, scoreRatio: 0, feedback: '本题未设置标准分录' };
  }

  const journalResults: JournalGroupGradeResult[] = expectedGroups.map((expGroup, idx) => {
    const userGroup = userGroups[idx] ?? { lines: [] };
    return gradeSingleJournalGroup(expGroup, userGroup);
  });

  const avgScore =
    journalResults.reduce((sum, g) => sum + g.scoreRatio, 0) / journalResults.length;
  const allBalanced = journalResults.every((g) => g.isBalanced);
  const isCorrect = journalResults.every((g) => g.scoreRatio === 1);

  let feedback = '';
  if (isCorrect) {
    feedback = '分录完全正确，借贷平衡！';
  } else if (!allBalanced) {
    feedback = '借贷不平衡，请检查借方与贷方金额合计。';
  } else {
    feedback = `分录部分正确，得分率 ${Math.round(avgScore * 100)}%。`;
  }

  return {
    isCorrect,
    scoreRatio: Number(avgScore.toFixed(4)),
    feedback,
    journalResults,
  };
}

export function gradeShortAnswerSelf(verdict: 'correct' | 'partial' | 'wrong'): GradeResult {
  if (verdict === 'correct') {
    return { isCorrect: true, scoreRatio: 1, feedback: '自评：完全正确' };
  }
  if (verdict === 'partial') {
    return { isCorrect: false, scoreRatio: 0.5, feedback: '自评：部分正确' };
  }
  return { isCorrect: false, scoreRatio: 0, feedback: '自评：答错了，已收录错题本' };
}

export function gradeQuestion(
  question: Question,
  userAnswer: UserAnswerPayload,
  options?: { partialCreditMultipleChoice?: boolean },
): GradeResult {
  switch (question.type) {
    case 'single_choice':
      return gradeSingleChoice(question.correctOptions ?? [], userAnswer.selectedOptions ?? []);
    case 'multiple_choice':
      return gradeMultipleChoice(
        question.correctOptions ?? [],
        userAnswer.selectedOptions ?? [],
        options?.partialCreditMultipleChoice ?? false,
      );
    case 'fill_blank':
      return gradeFillBlank(question.blanks ?? [], userAnswer.blankInputs ?? []);
    case 'accounting_entry':
      return gradeAccountingEntry(question.journalGroups ?? [], userAnswer.journalGroups ?? []);
    case 'short_answer':
      return { isCorrect: false, scoreRatio: 0, feedback: '请对照参考答案自评或使用 AI 批改' };
  }
}
