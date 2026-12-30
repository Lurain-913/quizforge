import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ChevronLeft,
  ChevronRight,
  PlayCircle,
  RotateCcw,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import { db, recordQuestionAttempt, toggleFavorite } from '../db/database';
import { useAppStore } from '../store/useAppStore';
import {
  type AiGradeResult,
  type FsrsRating,
  type GradeResult,
  type Question,
  type QuestionType,
  type ReviewCard,
  type UserAnswerPayload,
  QUESTION_TYPE_LABELS,
} from '../types/models';
import { gradeQuestion, gradeShortAnswerSelf } from '../core/grading';
import { createInitialCard } from '../core/fsrs';
import { QuestionRenderer } from '../components/QuestionRenderer';
import { QuestionNavigator, type QuestionNavStatus } from '../components/QuestionNavigator';

type PracticeMode =
  | 'sequential'
  | 'random'
  | 'recite'
  | 'fsrs'
  | 'mistake'
  | 'favorite';

const MODE_LABELS: Record<PracticeMode, string> = {
  sequential: '顺序刷题',
  random: '随机刷题',
  recite: '背题模式',
  fsrs: 'FSRS 间隔复习',
  mistake: '错题重练',
  favorite: '收藏夹练习',
};

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const PracticePage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { settings, pushToast } = useAppStore();

  const banks = useLiveQuery(() => db.banks.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const allQuestions = useLiveQuery(() => db.questions.toArray(), []) ?? [];
  const allCards = useLiveQuery(() => db.reviewCards.toArray(), []) ?? [];

  const [selectedBankId, setSelectedBankId] = useState<string>(
    searchParams.get('bankId') ?? 'all',
  );
  const [mode, setMode] = useState<PracticeMode>(
    (searchParams.get('mode') as PracticeMode) || 'sequential',
  );
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [chapterFilter, setChapterFilter] = useState<string>('all');

  // Active session state
  const [sessionQueue, setSessionQueue] = useState<Question[] | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answersMap, setAnswersMap] = useState<Record<string, UserAnswerPayload>>({});
  const [gradesMap, setGradesMap] = useState<Record<string, GradeResult>>({});
  const [cardMap, setCardMap] = useState<Record<string, ReviewCard>>({});
  const [finished, setFinished] = useState(false);

  const availableChapters = useMemo(() => {
    const set = new Set<string>();
    for (const q of allQuestions) {
      if (selectedBankId === 'all' || q.bankId === selectedBankId) {
        set.add(q.chapter);
      }
    }
    return [...set].sort();
  }, [allQuestions, selectedBankId]);

  const startSession = (overrideMode?: PracticeMode, overrideBank?: string) => {
    const useMode = overrideMode ?? mode;
    const useBank = overrideBank ?? selectedBankId;
    const now = Date.now();
    const cardsByQ = new Map<string, ReviewCard>();
    for (const c of allCards) cardsByQ.set(c.questionId, c);

    let pool = allQuestions.filter((q) => {
      if (useBank !== 'all' && q.bankId !== useBank) return false;
      if (typeFilter !== 'all' && q.type !== typeFilter) return false;
      if (chapterFilter !== 'all' && q.chapter !== chapterFilter) return false;
      if (useMode === 'mistake' && !q.inMistakeBook) return false;
      if (useMode === 'favorite' && !q.isFavorite) return false;
      if (useMode === 'fsrs') {
        const card = cardsByQ.get(q.id);
        return !card || card.due <= now;
      }
      return true;
    });

    if (pool.length === 0) {
      pushToast(
        useMode === 'fsrs'
          ? '太棒了！今日没有待复习的到期题目'
          : '当前筛选条件下没有题目',
        'info',
      );
      return;
    }

    if (useMode === 'random') pool = shuffle(pool);
    else if (useMode === 'sequential' || useMode === 'recite') {
      pool = [...pool].sort((a, b) => a.orderIndex - b.orderIndex);
    }

    const cmap: Record<string, ReviewCard> = {};
    for (const q of pool) {
      cmap[q.id] = cardsByQ.get(q.id) ?? createInitialCard(q.id, q.bankId, now);
    }

    setCardMap(cmap);
    setSessionQueue(pool);
    setCurrentIdx(0);
    setAnswersMap({});
    setGradesMap({});
    setFinished(false);
  };

  // Auto-start if URL explicitly passed mode/bankId once data loads
  const urlMode = searchParams.get('mode') as PracticeMode | null;
  const urlBankId = searchParams.get('bankId');
  useEffect(() => {
    if ((urlMode || urlBankId) && allQuestions.length > 0 && sessionQueue === null && !finished) {
      startSession(urlMode ?? 'sequential', urlBankId ?? 'all');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allQuestions.length, urlMode, urlBankId]);

  const currentQuestion = sessionQueue?.[currentIdx] ?? null;

  // Keyboard shortcuts
  useEffect(() => {
    if (!sessionQueue || finished || !currentQuestion) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') {
        if (currentIdx < sessionQueue.length - 1) setCurrentIdx((i) => i + 1);
      } else if (e.key === 'ArrowLeft') {
        if (currentIdx > 0) setCurrentIdx((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sessionQueue, finished, currentIdx, currentQuestion]);

  const handleSubmitCurrent = async () => {
    if (!currentQuestion) return;
    const userAnswer = answersMap[currentQuestion.id] ?? {};
    const result = gradeQuestion(currentQuestion, userAnswer, {
      partialCreditMultipleChoice: settings.partialCreditMultipleChoice,
    });
    setGradesMap((prev) => ({ ...prev, [currentQuestion.id]: result }));

    const saved = await recordQuestionAttempt({
      question: currentQuestion,
      mode:
        mode === 'fsrs' || mode === 'mistake' || mode === 'favorite'
          ? mode
          : 'practice',
      userAnswer,
      isCorrect: result.isCorrect,
      scoreRatio: result.scoreRatio,
      mistakeRemoveStreak: settings.mistakeRemoveStreak,
      fsrsRating: mode === 'fsrs' ? undefined : result.isCorrect ? 3 : 1,
    });

    setSessionQueue((prev) =>
      prev
        ? prev.map((q) => (q.id === saved.updatedQuestion.id ? saved.updatedQuestion : q))
        : null,
    );
    if (saved.updatedCard) {
      setCardMap((prev) => ({ ...prev, [currentQuestion.id]: saved.updatedCard! }));
    }
  };

  const handleSelfGrade = async (
    verdict: 'correct' | 'partial' | 'wrong',
    aiResult?: AiGradeResult,
  ) => {
    if (!currentQuestion) return;
    const base = gradeShortAnswerSelf(verdict);
    const finalGrade: GradeResult = aiResult
      ? {
          ...base,
          feedback: `AI 批改：${aiResult.score} 分（${verdict === 'correct' ? '正确' : verdict === 'partial' ? '部分正确' : '需加强'}）`,
          aiResult,
        }
      : base;
    setGradesMap((prev) => ({ ...prev, [currentQuestion.id]: finalGrade }));

    const saved = await recordQuestionAttempt({
      question: currentQuestion,
      mode:
        mode === 'fsrs' || mode === 'mistake' || mode === 'favorite'
          ? mode
          : 'practice',
      userAnswer: answersMap[currentQuestion.id] ?? {},
      isCorrect: finalGrade.isCorrect,
      scoreRatio: finalGrade.scoreRatio,
      mistakeRemoveStreak: settings.mistakeRemoveStreak,
      aiFeedback: aiResult,
      fsrsRating: mode === 'fsrs' ? undefined : verdict === 'correct' ? 3 : verdict === 'partial' ? 2 : 1,
    });
    setSessionQueue((prev) =>
      prev
        ? prev.map((q) => (q.id === saved.updatedQuestion.id ? saved.updatedQuestion : q))
        : null,
    );
  };

  const handleFsrsRate = async (rating: FsrsRating) => {
    if (!currentQuestion || !sessionQueue) return;
    const existingGrade = gradesMap[currentQuestion.id];
    const isCorrect = existingGrade ? existingGrade.isCorrect : rating >= 3;
    const saved = await recordQuestionAttempt({
      question: currentQuestion,
      mode: 'fsrs',
      userAnswer: answersMap[currentQuestion.id] ?? {},
      isCorrect,
      scoreRatio: existingGrade ? existingGrade.scoreRatio : isCorrect ? 1 : 0,
      mistakeRemoveStreak: settings.mistakeRemoveStreak,
      fsrsRating: rating,
    });
    if (saved.updatedCard) {
      setCardMap((prev) => ({ ...prev, [currentQuestion.id]: saved.updatedCard! }));
    }
    if (currentIdx < sessionQueue.length - 1) {
      setCurrentIdx((i) => i + 1);
    } else {
      setFinished(true);
    }
  };

  const handleToggleFav = async () => {
    if (!currentQuestion) return;
    const nextFav = await toggleFavorite(currentQuestion.id);
    setSessionQueue((prev) =>
      prev
        ? prev.map((q) =>
            q.id === currentQuestion.id ? { ...q, isFavorite: nextFav } : q,
          )
        : null,
    );
  };

  // Summary screen
  if (finished && sessionQueue) {
    const gradedList = sessionQueue.map((q) => gradesMap[q.id]).filter(Boolean);
    const correctCount = gradedList.filter((g) => g.isCorrect).length;
    const accuracy =
      gradedList.length > 0
        ? Math.round((correctCount / gradedList.length) * 100)
        : 0;

    return (
      <div className="max-w-lg mx-auto bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-5 mt-8">
        <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-500 mx-auto flex items-center justify-center">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <div>
          <h2 className="text-xl font-bold">本轮练习完成！</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            共完成 {sessionQueue.length} 题{gradedList.length > 0 ? `，正确 ${correctCount} 题（正确率 ${accuracy}%）` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setSessionQueue(null);
              setFinished(false);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCcw className="w-4 h-4" /> 再练一轮
          </button>
          <button
            type="button"
            onClick={() => navigate('/mistakes')}
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            查看错题本
          </button>
        </div>
      </div>
    );
  }

  // Active study screen
  if (sessionQueue && currentQuestion) {
    const progressPct = Math.round(((currentIdx + 1) / sessionQueue.length) * 100);
    const getNavStatus = (q: Question): QuestionNavStatus => {
      const g = gradesMap[q.id];
      if (g) return g.isCorrect ? 'correct' : 'wrong';
      const a = answersMap[q.id];
      const hasInput = Boolean(
        a?.selectedOptions?.length ||
          a?.blankInputs?.some((s) => s.trim()) ||
          a?.textInput?.trim() ||
          a?.journalGroups?.some((grp) => grp.lines.some((l) => l.subject.trim())),
      );
      return hasInput ? 'answered' : 'unanswered';
    };

    return (
      <div className="flex flex-col lg:flex-row lg:items-start gap-5">
        <div className="flex-1 min-w-0 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSessionQueue(null)}
              className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              <ArrowLeft className="w-4 h-4" /> 退出练习
            </button>
            <div className="flex items-center gap-3 text-xs font-medium text-slate-500">
              <span>{MODE_LABELS[mode]}</span>
              <span className="font-mono">
                {currentIdx + 1} / {sessionQueue.length}
              </span>
            </div>
          </div>

          <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-indigo-500 rounded-full transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <QuestionRenderer
            key={currentQuestion.id}
            question={currentQuestion}
            userAnswer={answersMap[currentQuestion.id] ?? {}}
            onChangeAnswer={(next) =>
              setAnswersMap((prev) => ({ ...prev, [currentQuestion.id]: next }))
            }
            gradeResult={gradesMap[currentQuestion.id] ?? null}
            onSubmit={handleSubmitCurrent}
            onSelfGrade={handleSelfGrade}
            onToggleFavorite={handleToggleFav}
            showAnswerDirectly={mode === 'recite'}
            fsrsCard={mode === 'fsrs' ? cardMap[currentQuestion.id] : undefined}
            onFsrsRate={mode === 'fsrs' ? handleFsrsRate : undefined}
            aiConfig={settings.ai}
          />

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" /> 上一题
            </button>

            {currentIdx < sessionQueue.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIdx((i) => i + 1)}
                className="inline-flex items-center gap-1 px-5 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                下一题 <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setFinished(true)}
                className="px-5 py-2 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                结束本轮
              </button>
            )}
          </div>
        </div>

        <QuestionNavigator
          questions={sessionQueue}
          currentIndex={currentIdx}
          onSelect={setCurrentIdx}
          getStatus={getNavStatus}
          showResultCounts={mode !== 'recite'}
        />
      </div>
    );
  }

  // Setup screen
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">刷题与复习</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          自由选择顺序/随机刷题、背题模式、FSRS 间隔复习或错题重练
        </p>
      </div>

      <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div>
          <label className="block text-xs font-semibold text-slate-500 mb-2">
            选择练习模式
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {(Object.keys(MODE_LABELS) as PracticeMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`p-3 rounded-xl border-2 text-left text-sm font-semibold transition-all ${
                  mode === m
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                }`}
              >
                {MODE_LABELS[m]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">题库范围</label>
            <select
              value={selectedBankId}
              onChange={(e) => {
                setSelectedBankId(e.target.value);
                setChapterFilter('all');
              }}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
            >
              <option value="all">全部题库（{allQuestions.length} 题）</option>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">题型筛选</label>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
            >
              <option value="all">全部题型</option>
              {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                <option key={t} value={t}>
                  {QUESTION_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">章节筛选</label>
            <select
              value={chapterFilter}
              onChange={(e) => setChapterFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
            >
              <option value="all">全部章节</option>
              {availableChapters.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={() => startSession()}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm"
        >
          <PlayCircle className="w-4.5 h-4.5" /> 开始{MODE_LABELS[mode]}
        </button>
      </div>
    </div>
  );
};
