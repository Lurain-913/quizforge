import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Clock,
  ClipboardCheck,
  ChevronLeft,
  ChevronRight,
  Award,
  RotateCcw,
} from 'lucide-react';
import { db, recordQuestionAttempt } from '../db/database';
import { useAppStore } from '../store/useAppStore';
import {
  type ExamSession,
  type GradeResult,
  type Question,
  type QuestionType,
  type UserAnswerPayload,
  QUESTION_TYPE_LABELS,
  createId,
} from '../types/models';
import { gradeQuestion } from '../core/grading';
import { QuestionRenderer } from '../components/QuestionRenderer';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { QuestionNavigator, type QuestionNavStatus } from '../components/QuestionNavigator';

type RuleMap = Record<QuestionType, { count: number; points: number }>;

const DEFAULT_RULES: RuleMap = {
  single_choice: { count: 10, points: 2 },
  multiple_choice: { count: 5, points: 4 },
  fill_blank: { count: 5, points: 2 },
  short_answer: { count: 2, points: 10 },
  accounting_entry: { count: 2, points: 15 },
};

function sampleRandom<T>(arr: T[], count: number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.max(0, count));
}

export const ExamPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { settings, pushToast } = useAppStore();

  const banks = useLiveQuery(() => db.banks.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const allQuestions = useLiveQuery(() => db.questions.toArray(), []) ?? [];
  const recentExams =
    useLiveQuery(() => db.examSessions.orderBy('startedAt').reverse().limit(10).toArray(), []) ?? [];

  const [selectedBankId, setSelectedBankId] = useState(
    searchParams.get('bankId') ?? 'all',
  );
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [rules, setRules] = useState<RuleMap>(DEFAULT_RULES);

  // Running exam state
  const [examQuestions, setExamQuestions] = useState<Question[] | null>(null);
  const [pointsMap, setPointsMap] = useState<Record<string, number>>({});
  const [answersMap, setAnswersMap] = useState<Record<string, UserAnswerPayload>>({});
  const [gradesMap, setGradesMap] = useState<Record<string, GradeResult>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [summary, setSummary] = useState<{
    totalPoints: number;
    earnedPoints: number;
    correctCount: number;
  } | null>(null);
  const [examStartedAt, setExamStartedAt] = useState(0);

  const poolCounts = useMemo(() => {
    const map: Record<QuestionType, number> = {
      single_choice: 0,
      multiple_choice: 0,
      fill_blank: 0,
      short_answer: 0,
      accounting_entry: 0,
    };
    for (const q of allQuestions) {
      if (selectedBankId === 'all' || q.bankId === selectedBankId) {
        map[q.type] += 1;
      }
    }
    return map;
  }, [allQuestions, selectedBankId]);

  const submitExam = async () => {
    if (!examQuestions || submitted) return;
    let totalPoints = 0;
    let earnedPoints = 0;
    let correctCount = 0;
    const nextGrades: Record<string, GradeResult> = {};

    for (const q of examQuestions) {
      const pts = pointsMap[q.id] ?? 0;
      totalPoints += pts;
      const ans = answersMap[q.id] ?? {};
      const g = gradeQuestion(q, ans, {
        partialCreditMultipleChoice: settings.partialCreditMultipleChoice,
      });
      nextGrades[q.id] = g;
      if (g.isCorrect) correctCount += 1;
      earnedPoints += Math.round(pts * g.scoreRatio * 100) / 100;

      await recordQuestionAttempt({
        question: q,
        mode: 'exam',
        userAnswer: ans,
        isCorrect: g.isCorrect,
        scoreRatio: g.scoreRatio,
        mistakeRemoveStreak: settings.mistakeRemoveStreak,
        fsrsRating: g.isCorrect ? 3 : 1,
      });
    }

    const bankObj = banks.find((b) => b.id === selectedBankId);
    const session: ExamSession = {
      id: createId('exam'),
      bankId: selectedBankId,
      bankName: bankObj?.name ?? '全部题库混合',
      title: `${bankObj?.name ?? '综合'} 模拟考试`,
      durationMinutes,
      totalPoints,
      earnedPoints: Math.round(earnedPoints * 100) / 100,
      startedAt: examStartedAt,
      finishedAt: Date.now(),
      items: examQuestions.map((q) => ({
        questionId: q.id,
        points: pointsMap[q.id] ?? 0,
        userAnswer: answersMap[q.id],
        isCorrect: nextGrades[q.id]?.isCorrect,
        earnedPoints:
          Math.round((pointsMap[q.id] ?? 0) * (nextGrades[q.id]?.scoreRatio ?? 0) * 100) /
          100,
      })),
    };
    await db.examSessions.add(session);

    setGradesMap(nextGrades);
    setSummary({
      totalPoints,
      earnedPoints: Math.round(earnedPoints * 100) / 100,
      correctCount,
    });
    setSubmitted(true);
    pushToast('交卷完成！已生成得分报告并自动收录错题', 'success');
  };

  // Countdown timer
  useEffect(() => {
    if (!examQuestions || submitted) return;
    if (remainingSeconds <= 0) {
      submitExam();
      return;
    }
    const timer = window.setInterval(() => {
      setRemainingSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examQuestions, submitted, remainingSeconds]);

  const startExam = () => {
    const picked: Question[] = [];
    const pts: Record<string, number> = {};
    for (const type of Object.keys(rules) as QuestionType[]) {
      const cfg = rules[type];
      if (cfg.count <= 0) continue;
      const candidates = allQuestions.filter(
        (q) =>
          (selectedBankId === 'all' || q.bankId === selectedBankId) &&
          q.type === type,
      );
      const chosen = sampleRandom(candidates, cfg.count);
      for (const q of chosen) {
        picked.push(q);
        pts[q.id] = cfg.points;
      }
    }
    if (picked.length === 0) {
      pushToast('没有抽到任何题目，请检查题库与抽题数量', 'error');
      return;
    }
    setExamQuestions(picked);
    setPointsMap(pts);
    setAnswersMap({});
    setGradesMap({});
    setCurrentIdx(0);
    setRemainingSeconds(Math.max(1, durationMinutes) * 60);
    setSubmitted(false);
    setSummary(null);
    setExamStartedAt(Date.now());
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // Active exam or review view
  if (examQuestions && examQuestions.length > 0) {
    const q = examQuestions[currentIdx];
    const hasAnswer = (id: string) => {
      const a = answersMap[id];
      if (!a) return false;
      return Boolean(
        a.selectedOptions?.length ||
          a.blankInputs?.some((s) => s.trim()) ||
          a.textInput?.trim() ||
          a.journalGroups?.some((g) => g.lines.some((l) => l.subject.trim())),
      );
    };

    const getNavStatus = (item: Question): QuestionNavStatus => {
      const g = gradesMap[item.id];
      if (submitted && g) return g.isCorrect ? 'correct' : 'wrong';
      return hasAnswer(item.id) ? 'answered' : 'unanswered';
    };

    return (
      <div className="flex flex-col lg:flex-row lg:items-start gap-5">
        <div className="flex-1 min-w-0 space-y-4">
          {/* Exam Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 font-mono font-bold text-sm px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <Clock className="w-4 h-4 text-indigo-500" />
                {submitted ? '已交卷' : formatTimer(remainingSeconds)}
              </span>
              <span className="text-xs text-slate-500">
                第 {currentIdx + 1} / {examQuestions.length} 题（本题 {pointsMap[q.id]} 分）
              </span>
            </div>

            {!submitted ? (
              <button
                type="button"
                onClick={() => setShowSubmitConfirm(true)}
                className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
              >
                交卷
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setExamQuestions(null)}
                className="inline-flex items-center gap-1 px-4 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
              >
                <RotateCcw className="w-4 h-4" /> 返回组卷
              </button>
            )}
          </div>

          {/* Score Banner after submit */}
          {submitted && summary && (
            <div className="p-5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Award className="w-10 h-10 text-amber-300" />
                <div>
                  <div className="text-xs text-indigo-100">本次模拟考试成绩（简答题请结合参考答案复核）</div>
                  <div className="text-2xl font-bold">
                    {summary.earnedPoints} / {summary.totalPoints} 分
                  </div>
                </div>
              </div>
              <div className="text-sm text-indigo-100">
                客观题全对 {summary.correctCount} / {examQuestions.length} 题
              </div>
            </div>
          )}

          <QuestionRenderer
            key={q.id}
            question={q}
            userAnswer={answersMap[q.id] ?? {}}
            onChangeAnswer={(next) =>
              setAnswersMap((prev) => ({ ...prev, [q.id]: next }))
            }
            hideFeedback={!submitted}
            gradeResult={submitted ? gradesMap[q.id] ?? null : null}
            aiConfig={settings.ai}
            enableAiTutor={submitted}
          />

          <div className="flex items-center justify-between">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" /> 上一题
            </button>
            <button
              type="button"
              disabled={currentIdx >= examQuestions.length - 1}
              onClick={() => setCurrentIdx((i) => i + 1)}
              className="inline-flex items-center gap-1 px-5 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-40"
            >
              下一题 <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <QuestionNavigator
          questions={examQuestions}
          currentIndex={currentIdx}
          onSelect={setCurrentIdx}
          getStatus={getNavStatus}
          showResultCounts={submitted}
        />

        <ConfirmDialog
          open={showSubmitConfirm}
          title="提前交卷"
          message="确认提前交卷并立即出分吗？"
          confirmLabel="确认交卷"
          cancelLabel="继续作答"
          onConfirm={() => {
            setShowSubmitConfirm(false);
            submitExam();
          }}
          onCancel={() => setShowSubmitConfirm(false)}
        />
      </div>
    );
  }

  // Exam Builder view
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">模拟考试</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          自定义各题型抽题数量、分值与考试时长，交卷自动判分并收录错题
        </p>
      </div>

      <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">抽题范围</label>
            <select
              value={selectedBankId}
              onChange={(e) => setSelectedBankId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
            >
              <option value="all">全部题库（共 {allQuestions.length} 题）</option>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">考试时长（分钟）</label>
            <input
              type="number"
              min={1}
              max={300}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value) || 30)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
            />
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="grid grid-cols-12 text-xs font-medium text-slate-500 px-2">
            <div className="col-span-4">题型（可用数）</div>
            <div className="col-span-4">抽题数量</div>
            <div className="col-span-4">每题分值</div>
          </div>
          {(Object.keys(rules) as QuestionType[]).map((t) => (
            <div
              key={t}
              className="grid grid-cols-12 items-center gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60"
            >
              <div className="col-span-4 text-sm font-medium">
                {QUESTION_TYPE_LABELS[t]}{' '}
                <span className="text-xs text-slate-400">({poolCounts[t]})</span>
              </div>
              <div className="col-span-4">
                <input
                  type="number"
                  min={0}
                  max={poolCounts[t]}
                  value={rules[t].count}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      [t]: { ...rules[t], count: Math.max(0, Number(e.target.value) || 0) },
                    })
                  }
                  className="w-full h-8.5 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm outline-none"
                />
              </div>
              <div className="col-span-4">
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={rules[t].points}
                  onChange={(e) =>
                    setRules({
                      ...rules,
                      [t]: { ...rules[t], points: Math.max(0, Number(e.target.value) || 0) },
                    })
                  }
                  className="w-full h-8.5 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm outline-none"
                />
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={startExam}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm"
        >
          <ClipboardCheck className="w-4.5 h-4.5" /> 生成试卷并开始考试
        </button>
      </div>

      {/* Exam history */}
      {recentExams.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-bold text-slate-600 dark:text-slate-300">最近模考记录</h2>
          <div className="space-y-2">
            {recentExams.map((ex) => (
              <div
                key={ex.id}
                className="flex items-center justify-between gap-2 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
              >
                <div>
                  <div className="font-medium">{ex.title}</div>
                  <div className="text-xs text-slate-400">
                    {new Date(ex.startedAt).toLocaleString('zh-CN')} · {ex.items.length} 题
                  </div>
                </div>
                <div className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                  {ex.earnedPoints} / {ex.totalPoints} 分
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
