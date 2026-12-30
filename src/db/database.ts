import Dexie, { type Table } from 'dexie';
import {
  type AiGradeResult,
  type AppSettings,
  type AttemptRecord,
  type ExamSession,
  type FsrsRating,
  type ParsedQuestionDraft,
  type Question,
  type QuestionBank,
  type ReviewCard,
  type UserAnswerPayload,
  DEFAULT_SETTINGS,
  createId,
} from '../types/models';
import { createInitialCard, scheduleCard } from '../core/fsrs';

export class QuizForgeDB extends Dexie {
  banks!: Table<QuestionBank, string>;
  questions!: Table<Question, string>;
  attempts!: Table<AttemptRecord, string>;
  reviewCards!: Table<ReviewCard, string>;
  examSessions!: Table<ExamSession, string>;
  settings!: Table<AppSettings, string>;

  constructor() {
    super('QuizForgeDB');
    this.version(1).stores({
      banks: 'id, name, createdAt, updatedAt',
      questions:
        'id, bankId, type, chapter, orderIndex, isFavorite, inMistakeBook, createdAt',
      attempts: 'id, questionId, bankId, mode, isCorrect, createdAt',
      reviewCards: 'questionId, bankId, due, state',
      examSessions: 'id, bankId, startedAt, finishedAt',
      settings: 'id',
    });
  }
}

export const db = new QuizForgeDB();

export async function getOrInitSettings(): Promise<AppSettings> {
  const existing = await db.settings.get('default');
  if (existing) {
    return {
      ...DEFAULT_SETTINGS,
      ...existing,
      ai: { ...DEFAULT_SETTINGS.ai, ...existing.ai },
    };
  }
  await db.settings.put(DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
}

export async function saveSettings(next: AppSettings): Promise<void> {
  await db.settings.put({ ...next, id: 'default' });
}

export async function createBankWithDrafts(params: {
  bankName: string;
  description?: string;
  existingBankId?: string;
  drafts: ParsedQuestionDraft[];
  sourceName?: string;
}): Promise<{ bankId: string; addedCount: number }> {
  const now = Date.now();
  let bankId = params.existingBankId;

  if (!bankId) {
    bankId = createId('bank');
    await db.banks.add({
      id: bankId,
      name: params.bankName.trim() || '未命名题库',
      description: params.description?.trim() ?? '',
      createdAt: now,
      updatedAt: now,
    });
  } else {
    await db.banks.update(bankId, { updatedAt: now });
  }

  const existingCount = await db.questions.where('bankId').equals(bankId).count();

  const questions: Question[] = params.drafts.map((d, idx) => ({
    id: createId('q'),
    bankId: bankId!,
    type: d.type,
    chapter: d.chapter?.trim() || '默认章节',
    orderIndex: existingCount + idx,
    stem: d.stem.trim(),
    images: d.images,
    inlineImages: d.inlineImages,
    options: d.options,
    correctOptions: d.correctOptions,
    blanks: d.blanks,
    referenceAnswer: d.referenceAnswer,
    keyPoints: d.keyPoints,
    journalGroups: d.journalGroups,
    explanation: d.explanation,
    source: d.sourceSnippet ?? params.sourceName,
    isFavorite: false,
    inMistakeBook: false,
    wrongCount: 0,
    correctStreak: 0,
    createdAt: now,
    updatedAt: now,
  }));

  await db.transaction('rw', db.questions, db.reviewCards, async () => {
    await db.questions.bulkAdd(questions);
    const cards = questions.map((q) => createInitialCard(q.id, q.bankId, now));
    await db.reviewCards.bulkAdd(cards);
  });

  return { bankId, addedCount: questions.length };
}

export async function deleteBankCascade(bankId: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.banks, db.questions, db.attempts, db.reviewCards, db.examSessions],
    async () => {
      await db.banks.delete(bankId);
      await db.questions.where('bankId').equals(bankId).delete();
      await db.attempts.where('bankId').equals(bankId).delete();
      await db.reviewCards.where('bankId').equals(bankId).delete();
      await db.examSessions.where('bankId').equals(bankId).delete();
    },
  );
}

export async function recordQuestionAttempt(params: {
  question: Question;
  mode: AttemptRecord['mode'];
  userAnswer: UserAnswerPayload;
  isCorrect: boolean;
  scoreRatio: number;
  mistakeRemoveStreak: number;
  fsrsRating?: FsrsRating;
  aiFeedback?: AiGradeResult;
}): Promise<{ updatedQuestion: Question; updatedCard?: ReviewCard }> {
  const now = Date.now();
  const q = params.question;

  const wrongCount = params.isCorrect ? q.wrongCount : q.wrongCount + 1;
  const correctStreak = params.isCorrect ? q.correctStreak + 1 : 0;
  let inMistakeBook = q.inMistakeBook;
  if (!params.isCorrect) {
    inMistakeBook = true;
  } else if (inMistakeBook && correctStreak >= Math.max(1, params.mistakeRemoveStreak)) {
    inMistakeBook = false;
  }

  const updatedQuestion: Question = {
    ...q,
    wrongCount,
    correctStreak,
    inMistakeBook,
    lastAttemptAt: now,
    updatedAt: now,
  };

  const attempt: AttemptRecord = {
    id: createId('att'),
    questionId: q.id,
    bankId: q.bankId,
    mode: params.mode,
    userAnswer: params.userAnswer,
    isCorrect: params.isCorrect,
    scoreRatio: params.scoreRatio,
    aiFeedback: params.aiFeedback,
    createdAt: now,
  };

  let updatedCard: ReviewCard | undefined;
  await db.transaction('rw', db.questions, db.attempts, db.reviewCards, async () => {
    await db.questions.put(updatedQuestion);
    await db.attempts.add(attempt);

    if (params.fsrsRating) {
      const existingCard =
        (await db.reviewCards.get(q.id)) ?? createInitialCard(q.id, q.bankId, now);
      updatedCard = scheduleCard(existingCard, params.fsrsRating, now);
      await db.reviewCards.put(updatedCard);
    }
  });

  return { updatedQuestion, updatedCard };
}

export async function toggleFavorite(questionId: string): Promise<boolean> {
  const q = await db.questions.get(questionId);
  if (!q) return false;
  const next = !q.isFavorite;
  await db.questions.update(questionId, { isFavorite: next, updatedAt: Date.now() });
  return next;
}

export async function removeFromMistakes(questionId: string): Promise<void> {
  await db.questions.update(questionId, {
    inMistakeBook: false,
    correctStreak: 0,
    updatedAt: Date.now(),
  });
}

export async function seedDemoBank(): Promise<string> {
  const now = Date.now();
  const bankId = createId('bank');
  const bank: QuestionBank = {
    id: bankId,
    name: '示例：会计与通用综合题库',
    description: '内置示例题库，完整覆盖单选、多选、填空、简答、会计分录五种题型，方便立即体验全部功能。',
    category: '示例',
    createdAt: now,
    updatedAt: now,
  };

  const questions: Question[] = [
    {
      id: createId('q'),
      bankId,
      type: 'single_choice',
      chapter: '第一章 会计基础',
      orderIndex: 0,
      stem: '下列各项中，属于企业流动资产的是（ ）。',
      options: [
        { key: 'A', text: '固定资产' },
        { key: 'B', text: '应收账款' },
        { key: 'C', text: '无形资产' },
        { key: 'D', text: '长期股权投资' },
      ],
      correctOptions: ['B'],
      explanation: '应收账款通常在一年内或一个营业周期内变现，属于流动资产；其余三项均属于非流动资产。',
      isFavorite: false,
      inMistakeBook: false,
      wrongCount: 0,
      correctStreak: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId('q'),
      bankId,
      type: 'multiple_choice',
      chapter: '第一章 会计基础',
      orderIndex: 1,
      stem: '下列关于借贷记账法的说法中，正确的有（ ）。',
      options: [
        { key: 'A', text: '资产类科目借方登记增加，贷方登记减少' },
        { key: 'B', text: '记账规则为“有借必有贷，借贷必相等”' },
        { key: 'C', text: '收入类科目借方登记增加' },
        { key: 'D', text: '负债类科目贷方登记增加，借方登记减少' },
      ],
      correctOptions: ['A', 'B', 'D'],
      explanation: '收入类科目属于损益类，增加记贷方，减少或结转记借方，因此 C 错误。',
      isFavorite: false,
      inMistakeBook: false,
      wrongCount: 0,
      correctStreak: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId('q'),
      bankId,
      type: 'fill_blank',
      chapter: '第一章 会计基础',
      orderIndex: 2,
      stem: '反映企业财务状况的静态会计等式为：{{blank}} = 负债 + {{blank}}。',
      blanks: ['资产', '所有者权益'],
      explanation: '资产 = 负债 + 所有者权益 是编制资产负债表的理论依据。',
      isFavorite: false,
      inMistakeBook: false,
      wrongCount: 0,
      correctStreak: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId('q'),
      bankId,
      type: 'short_answer',
      chapter: '第二章 综合应用',
      orderIndex: 3,
      stem: '简述权责发生制与收付实现制的核心区别。',
      referenceAnswer:
        '权责发生制以权利和责任的实际发生为标准来确认本期的收入和费用，凡属本期已经实现的收入和应当负担的费用，不论款项是否收付，均作为本期收入和费用处理；收付实现制则以款项的实际收到或支付为标准来确认本期的收入和费用。',
      keyPoints: [
        '权责发生制以权利和责任实际发生为确认标准',
        '不论款项是否收付',
        '收付实现制以款项实际收付为确认标准',
      ],
      explanation: '我国企业会计准则规定企业应当以权责发生制为基础进行会计确认、计量和报告。',
      isFavorite: false,
      inMistakeBook: false,
      wrongCount: 0,
      correctStreak: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId('q'),
      bankId,
      type: 'accounting_entry',
      chapter: '第三章 会计分录实务',
      orderIndex: 4,
      stem: '甲公司向乙公司销售商品一批，不含税售价 10,000 元，增值税税率 13%（税额 1,300 元），款项尚未收到。请编制确认销售收入的会计分录（科目使用标准名称，明细科目可填“乙公司”或“销项税额”）。',
      journalGroups: [
        {
          label: '确认主营业务收入及增值税销项税额',
          lines: [
            {
              id: createId('jl'),
              direction: 'debit',
              subject: '应收账款',
              subSubject: '乙公司',
              amount: 11300,
            },
            {
              id: createId('jl'),
              direction: 'credit',
              subject: '主营业务收入',
              amount: 10000,
            },
            {
              id: createId('jl'),
              direction: 'credit',
              subject: '应交税费',
              subSubject: '应交增值税(销项税额)',
              amount: 1300,
            },
          ],
        },
      ],
      explanation:
        '赊销商品产生应收账款（资产增加记借方），同时确认主营业务收入和增值税销项税额（记贷方），借贷合计均为 11,300 元。',
      isFavorite: false,
      inMistakeBook: false,
      wrongCount: 0,
      correctStreak: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: createId('q'),
      bankId,
      type: 'accounting_entry',
      chapter: '第三章 会计分录实务',
      orderIndex: 5,
      stem: '企业用银行存款偿还前欠丙公司货款 50,000 元，并支付本月办公室水电费 2,000 元（不考虑增值税）。请编制会计分录。',
      journalGroups: [
        {
          label: '偿还货款及支付管理费用',
          lines: [
            {
              id: createId('jl'),
              direction: 'debit',
              subject: '应付账款',
              subSubject: '丙公司',
              amount: 50000,
            },
            {
              id: createId('jl'),
              direction: 'debit',
              subject: '管理费用',
              amount: 2000,
            },
            {
              id: createId('jl'),
              direction: 'credit',
              subject: '银行存款',
              amount: 52000,
            },
          ],
        },
      ],
      explanation: '偿还应付账款减少负债记借方；办公室水电费计入管理费用借方；银行存款减少记贷方。',
      isFavorite: false,
      inMistakeBook: false,
      wrongCount: 0,
      correctStreak: 0,
      createdAt: now,
      updatedAt: now,
    },
  ];

  await db.transaction('rw', db.banks, db.questions, db.reviewCards, async () => {
    await db.banks.add(bank);
    await db.questions.bulkAdd(questions);
    await db.reviewCards.bulkAdd(
      questions.map((q) => createInitialCard(q.id, q.bankId, now)),
    );
  });

  return bankId;
}
