export type QuestionType =
  | 'single_choice'
  | 'multiple_choice'
  | 'fill_blank'
  | 'short_answer'
  | 'accounting_entry';

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single_choice: '单选题',
  multiple_choice: '多选题',
  fill_blank: '填空题',
  short_answer: '简答题',
  accounting_entry: '分录题',
};

export interface ChoiceOption {
  key: string; // 'A', 'B', 'C', 'D', etc.
  text: string;
  image?: string; // data URL or relative asset ref
}

export interface JournalLine {
  id: string;
  direction: 'debit' | 'credit';
  subject: string; // e.g. 应收账款
  subSubject?: string; // e.g. 甲公司
  amount: number;
}

export interface JournalEntryGroup {
  label?: string; // Optional sub-entry label, e.g. "（1）确认收入"
  lines: JournalLine[];
}

export interface Question {
  id: string;
  bankId: string;
  type: QuestionType;
  chapter: string;
  orderIndex: number;
  stem: string; // For fill_blank, blanks are marked with {{blank}}
  images?: string[]; // Standalone base64 data URLs (figures/screenshots)
  inlineImages?: Record<string, string>; // Inline formula/option images referenced via [[IMG:id:h]]
  // Type-specific content
  options?: ChoiceOption[]; // single_choice / multiple_choice
  correctOptions?: string[]; // e.g. ['A'] or ['A', 'C']
  blanks?: string[]; // fill_blank: each item may contain '|' separated synonyms
  referenceAnswer?: string; // short_answer reference text
  keyPoints?: string[]; // short_answer optional scoring key points
  journalGroups?: JournalEntryGroup[]; // accounting_entry standard answer
  explanation?: string;
  source?: string; // Original filename / snippet
  // Study state cached on question for fast queries
  isFavorite: boolean;
  inMistakeBook: boolean;
  wrongCount: number;
  correctStreak: number;
  lastAttemptAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface QuestionBank {
  id: string;
  name: string;
  description: string;
  category?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AttemptRecord {
  id: string;
  questionId: string;
  bankId: string;
  mode: 'practice' | 'fsrs' | 'mistake' | 'exam' | 'favorite';
  userAnswer: UserAnswerPayload;
  isCorrect: boolean;
  scoreRatio: number; // 0..1
  aiFeedback?: AiGradeResult;
  createdAt: number;
}

export interface UserAnswerPayload {
  selectedOptions?: string[];
  blankInputs?: string[];
  textInput?: string;
  journalGroups?: JournalEntryGroup[];
}

export type FsrsState = 0 | 1 | 2 | 3; // 0=New, 1=Learning, 2=Review, 3=Relearning
export type FsrsRating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

export interface ReviewCard {
  questionId: string;
  bankId: string;
  due: number; // timestamp ms
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  state: FsrsState;
  lastReview?: number;
}

export interface ExamQuestionSnapshot {
  questionId: string;
  points: number;
  userAnswer?: UserAnswerPayload;
  isCorrect?: boolean;
  earnedPoints?: number;
}

export interface ExamSession {
  id: string;
  bankId: string;
  bankName: string;
  title: string;
  durationMinutes: number;
  totalPoints: number;
  earnedPoints: number;
  startedAt: number;
  finishedAt?: number;
  items: ExamQuestionSnapshot[];
}

export type AiProviderPreset = 'openai' | 'deepseek' | 'gemini' | 'ollama' | 'custom';

export interface AiConfig {
  provider: AiProviderPreset;
  baseUrl: string;
  apiKey: string;
  model: string;
  visionModel: string;
  enabled: boolean;
}

export interface AppSettings {
  id: 'default';
  theme: 'light' | 'dark' | 'system';
  mistakeRemoveStreak: number; // consecutive correct needed to auto-remove
  partialCreditMultipleChoice: boolean;
  ai: AiConfig;
}

export interface ParsedQuestionDraft {
  tempId: string;
  numberLabel?: string; // e.g. "1", "2"
  type: QuestionType;
  chapter: string;
  stem: string;
  images?: string[];
  inlineImages?: Record<string, string>;
  options?: ChoiceOption[];
  correctOptions?: string[];
  blanks?: string[];
  referenceAnswer?: string;
  keyPoints?: string[];
  journalGroups?: JournalEntryGroup[];
  explanation?: string;
  sourceSnippet?: string;
  paperScope?: string;
  sectionTitle?: string;
  warnings: string[];
  parseMethod: 'local_rule' | 'ai_text' | 'ai_vision';
}

export interface AiGradeResult {
  score: number; // 0..100
  verdict: 'correct' | 'partial' | 'wrong';
  feedback: string;
  missingPoints: string[];
}

export type JournalLineMatchStatus =
  | 'correct'
  | 'wrong_amount'
  | 'wrong_direction'
  | 'missing'
  | 'extra';

export interface JournalLineDiff {
  status: JournalLineMatchStatus;
  userLine?: JournalLine;
  expectedLine?: JournalLine;
  message?: string;
}

export interface JournalGroupGradeResult {
  label?: string;
  userDebitTotal: number;
  userCreditTotal: number;
  isBalanced: boolean;
  expectedDebitTotal: number;
  expectedCreditTotal: number;
  diffs: JournalLineDiff[];
  scoreRatio: number;
}

export interface GradeResult {
  isCorrect: boolean;
  scoreRatio: number; // 0..1
  feedback: string;
  blankResults?: boolean[]; // per-blank correctness
  journalResults?: JournalGroupGradeResult[];
  aiResult?: AiGradeResult;
}

export function createId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`;
}

export const AI_PRESET_DEFAULTS: Record<
  AiProviderPreset,
  { label: string; baseUrl: string; model: string; visionModel: string; keyRequired: boolean }
> = {
  openai: {
    label: 'OpenAI 兼容',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    visionModel: 'gpt-4o',
    keyRequired: true,
  },
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    visionModel: 'deepseek-chat',
    keyRequired: true,
  },
  gemini: {
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
    visionModel: 'gemini-2.5-flash',
    keyRequired: true,
  },
  ollama: {
    label: '本地 Ollama',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    visionModel: 'qwen2.5vl:7b',
    keyRequired: false,
  },
  custom: {
    label: '自定义 OpenAI 兼容',
    baseUrl: 'https://api.example.com/v1',
    model: '',
    visionModel: '',
    keyRequired: false,
  },
};

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  theme: 'system',
  mistakeRemoveStreak: 2,
  partialCreditMultipleChoice: false,
  ai: {
    provider: 'deepseek',
    baseUrl: AI_PRESET_DEFAULTS.deepseek.baseUrl,
    apiKey: '',
    model: AI_PRESET_DEFAULTS.deepseek.model,
    visionModel: AI_PRESET_DEFAULTS.deepseek.visionModel,
    enabled: false,
  },
};
