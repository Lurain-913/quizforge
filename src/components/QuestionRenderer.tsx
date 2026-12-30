import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Star,
  Sparkles,
  Loader2,
  BookOpen,
} from 'lucide-react';
import {
  type AiConfig,
  type AiGradeResult,
  type FsrsRating,
  type GradeResult,
  type JournalEntryGroup,
  type Question,
  type ReviewCard,
  type UserAnswerPayload,
  QUESTION_TYPE_LABELS,
  createId,
} from '../types/models';
import { JournalEntryEditor } from './JournalEntryEditor';
import { ImageGallery } from './ImageGallery';
import { RichText } from './RichText';
import { AiTutorPanel } from './AiTutorPanel';
import { previewIntervals, RATING_META } from '../core/fsrs';
import { gradeShortAnswerWithAi } from '../core/parsers/aiParser';

interface QuestionRendererProps {
  question: Question;
  userAnswer: UserAnswerPayload;
  onChangeAnswer: (next: UserAnswerPayload) => void;
  gradeResult?: GradeResult | null;
  onSubmit?: () => void;
  onSelfGrade?: (verdict: 'correct' | 'partial' | 'wrong', aiResult?: AiGradeResult) => void;
  onToggleFavorite?: () => void;
  showAnswerDirectly?: boolean; // Recite mode
  hideFeedback?: boolean; // Exam mode
  fsrsCard?: ReviewCard | null;
  onFsrsRate?: (rating: FsrsRating) => void;
  aiConfig?: AiConfig;
  enableAiTutor?: boolean;
}

export const QuestionRenderer: React.FC<QuestionRendererProps> = ({
  question,
  userAnswer,
  onChangeAnswer,
  gradeResult,
  onSubmit,
  onSelfGrade,
  onToggleFavorite,
  showAnswerDirectly = false,
  hideFeedback = false,
  fsrsCard,
  onFsrsRate,
  aiConfig,
  enableAiTutor = true,
}) => {
  const [aiGrading, setAiGrading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [shortRevealed, setShortRevealed] = useState(false);
  const [localAiResult, setLocalAiResult] = useState<AiGradeResult | null>(null);

  const submitted = Boolean(gradeResult) || showAnswerDirectly;
  const revealAnswer = showAnswerDirectly || (Boolean(gradeResult) && !hideFeedback);
  const isChoice =
    question.type === 'single_choice' || question.type === 'multiple_choice';

  const aiReady = Boolean(
    aiConfig?.model.trim() &&
      aiConfig?.baseUrl.trim() &&
      (aiConfig.provider === 'ollama' ||
        aiConfig.provider === 'custom' ||
        aiConfig.apiKey.trim()),
  );

  const toggleOption = (key: string) => {
    if (gradeResult && !hideFeedback) return;
    if (question.type === 'single_choice') {
      onChangeAnswer({ ...userAnswer, selectedOptions: [key] });
    } else {
      const current = new Set(userAnswer.selectedOptions ?? []);
      if (current.has(key)) current.delete(key);
      else current.add(key);
      onChangeAnswer({ ...userAnswer, selectedOptions: [...current].sort() });
    }
  };

  const handleAiGrade = async () => {
    if (!aiConfig || !aiReady) return;
    setAiGrading(true);
    setAiError(null);
    try {
      const res = await gradeShortAnswerWithAi(
        aiConfig,
        question,
        userAnswer.textInput ?? '',
      );
      setLocalAiResult(res);
      setShortRevealed(true);
      onSelfGrade?.(res.verdict, res);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI 批改失败');
    } finally {
      setAiGrading(false);
    }
  };

  const blankParts =
    question.type === 'fill_blank' ? question.stem.split('{{blank}}') : [];
  const blankCount = Math.max(
    question.blanks?.length ?? 0,
    Math.max(0, blankParts.length - 1),
  );

  const defaultJournalGroups: JournalEntryGroup[] =
    userAnswer.journalGroups && userAnswer.journalGroups.length > 0
      ? userAnswer.journalGroups
      : (question.journalGroups && question.journalGroups.length > 0
          ? question.journalGroups
          : [{ lines: [] }]
        ).map((g) => ({
          label: g.label,
          lines: [
            { id: createId('jl'), direction: 'debit' as const, subject: '', amount: 0 },
            { id: createId('jl'), direction: 'credit' as const, subject: '', amount: 0 },
          ],
        }));

  const fsrsPreviews = fsrsCard ? previewIntervals(fsrsCard) : null;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-5 sm:p-6 space-y-5">
      {/* Meta header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
            {QUESTION_TYPE_LABELS[question.type]}
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {question.chapter}
          </span>
          {question.inMistakeBook && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
              错题 ×{question.wrongCount}
            </span>
          )}
        </div>

        {onToggleFavorite && (
          <button
            type="button"
            onClick={onToggleFavorite}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
              question.isFavorite
                ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300'
                : 'text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Star
              className={`w-4 h-4 ${question.isFavorite ? 'fill-amber-400 text-amber-400' : ''}`}
            />
            {question.isFavorite ? '已收藏' : '收藏'}
          </button>
        )}
      </div>

      {/* Stem */}
      {question.type === 'fill_blank' ? (
        <div className="text-base sm:text-lg leading-relaxed font-medium text-slate-900 dark:text-slate-100">
          {blankParts.map((part, idx) => (
            <React.Fragment key={idx}>
              <RichText
                text={part}
                inlineImages={question.inlineImages}
                className="whitespace-pre-wrap"
              />
              {idx < blankParts.length - 1 && (
                <input
                  type="text"
                  disabled={showAnswerDirectly || (Boolean(gradeResult) && !hideFeedback)}
                  value={userAnswer.blankInputs?.[idx] ?? ''}
                  onChange={(e) => {
                    const next = [...(userAnswer.blankInputs ?? [])];
                    while (next.length < blankCount) next.push('');
                    next[idx] = e.target.value;
                    onChangeAnswer({ ...userAnswer, blankInputs: next });
                  }}
                  placeholder={`空 ${idx + 1}`}
                  className={`mx-1.5 my-0.5 px-2.5 py-0.5 w-32 sm:w-40 text-center text-sm sm:text-base rounded-lg border-b-2 outline-none transition-colors ${
                    revealAnswer && gradeResult?.blankResults
                      ? gradeResult.blankResults[idx]
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200'
                        : 'border-rose-500 bg-rose-50 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200'
                      : 'border-indigo-400 bg-indigo-50/50 dark:bg-slate-800 focus:border-indigo-600'
                  }`}
                />
              )}
            </React.Fragment>
          ))}
        </div>
      ) : (
        <div className="text-base sm:text-lg leading-relaxed font-medium text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
          <RichText text={question.stem} inlineImages={question.inlineImages} />
        </div>
      )}

      {/* Embedded images */}
      {question.images && question.images.length > 0 && (
        <ImageGallery images={question.images} />
      )}

      {/* Options for Choice */}
      {isChoice && (
        <div className="space-y-2.5">
          {(question.options ?? []).map((opt) => {
            const selected = (userAnswer.selectedOptions ?? []).includes(opt.key);
            const isCorrectOpt = (question.correctOptions ?? []).includes(opt.key);

            let styleClass =
              'border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-500/60 bg-white dark:bg-slate-800/60';
            if (revealAnswer) {
              if (isCorrectOpt) {
                styleClass =
                  'border-emerald-500 bg-emerald-50/80 dark:bg-emerald-500/15 text-emerald-900 dark:text-emerald-200';
              } else if (selected && !isCorrectOpt) {
                styleClass =
                  'border-rose-500 bg-rose-50/80 dark:bg-rose-500/15 text-rose-900 dark:text-rose-200';
              }
            } else if (selected) {
              styleClass =
                'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-500/15 text-indigo-900 dark:text-indigo-200';
            }

            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => toggleOption(opt.key)}
                className={`w-full text-left flex items-start gap-3 p-3.5 rounded-xl border-2 transition-all ${styleClass}`}
              >
                <span
                  className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 ${
                    revealAnswer && isCorrectOpt
                      ? 'bg-emerald-500 text-white'
                      : revealAnswer && selected && !isCorrectOpt
                        ? 'bg-rose-500 text-white'
                        : selected
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  {opt.key}
                </span>
                <div className="flex-1 text-sm sm:text-base leading-snug pt-0.5">
                  <div>
                    <RichText text={opt.text} inlineImages={question.inlineImages} />
                  </div>
                  {opt.image && (
                    <img
                      src={opt.image}
                      alt=""
                      className="mt-2 max-h-40 rounded-lg bg-white p-1"
                    />
                  )}
                </div>
                {revealAnswer && isCorrectOpt && (
                  <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
                )}
                {revealAnswer && selected && !isCorrectOpt && (
                  <XCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Extra blank inputs if stem didn't contain {{blank}} markers */}
      {question.type === 'fill_blank' && blankParts.length <= 1 && (
        <div className="space-y-2">
          {Array.from({ length: Math.max(1, blankCount) }).map((_, idx) => (
            <input
              key={idx}
              type="text"
              disabled={showAnswerDirectly || (Boolean(gradeResult) && !hideFeedback)}
              value={userAnswer.blankInputs?.[idx] ?? ''}
              onChange={(e) => {
                const next = [...(userAnswer.blankInputs ?? [])];
                next[idx] = e.target.value;
                onChangeAnswer({ ...userAnswer, blankInputs: next });
              }}
              placeholder={`请输入第 ${idx + 1} 空答案`}
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none focus:border-indigo-500"
            />
          ))}
        </div>
      )}

      {/* Short Answer */}
      {question.type === 'short_answer' && !showAnswerDirectly && (
        <div className="space-y-3">
          <textarea
            rows={4}
            value={userAnswer.textInput ?? ''}
            onChange={(e) => onChangeAnswer({ ...userAnswer, textInput: e.target.value })}
            placeholder="在此输入你的作答要点..."
            className="w-full p-3.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none focus:border-indigo-500 resize-y"
          />

          {!hideFeedback && !gradeResult && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShortRevealed(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                <BookOpen className="w-4 h-4" /> 查看参考答案并自评
              </button>
              {aiReady && (
                <button
                  type="button"
                  disabled={aiGrading || !(userAnswer.textInput ?? '').trim()}
                  onClick={handleAiGrade}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-violet-600 hover:bg-violet-700 text-white disabled:opacity-50"
                >
                  {aiGrading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  AI 语义批改
                </button>
              )}
            </div>
          )}

          {aiError && (
            <div className="text-xs text-rose-600 dark:text-rose-400">{aiError}</div>
          )}

          {!hideFeedback && shortRevealed && !gradeResult && onSelfGrade && (
            <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-3">
              <div className="text-xs font-semibold text-indigo-800 dark:text-indigo-200">
                参考答案：
              </div>
              <div className="text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                <RichText
                  text={question.referenceAnswer || '（本题未提供参考答案）'}
                  inlineImages={question.inlineImages}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">
                  自评掌握情况：
                </span>
                <button
                  type="button"
                  onClick={() => onSelfGrade('correct')}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white"
                >
                  完全正确
                </button>
                <button
                  type="button"
                  onClick={() => onSelfGrade('partial')}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-white"
                >
                  部分正确
                </button>
                <button
                  type="button"
                  onClick={() => onSelfGrade('wrong')}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-500 hover:bg-rose-600 text-white"
                >
                  答错了
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Accounting Entry */}
      {question.type === 'accounting_entry' && !showAnswerDirectly && (
        <JournalEntryEditor
          groups={defaultJournalGroups}
          onChange={(nextGroups) =>
            onChangeAnswer({ ...userAnswer, journalGroups: nextGroups })
          }
          readOnly={Boolean(gradeResult) && !hideFeedback}
          gradeResults={revealAnswer ? gradeResult?.journalResults : undefined}
          expectedGroups={revealAnswer ? question.journalGroups : undefined}
        />
      )}

      {/* Submit button for non-short-answer in practice */}
      {!showAnswerDirectly &&
        !hideFeedback &&
        !gradeResult &&
        question.type !== 'short_answer' &&
        onSubmit && (
          <button
            type="button"
            onClick={onSubmit}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition-colors"
          >
            提交答案
          </button>
        )}

      {/* Grade Feedback Banner */}
      {revealAnswer && gradeResult && (
        <div
          className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-sm ${
            gradeResult.isCorrect
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-200'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-200'
          }`}
        >
          {gradeResult.isCorrect ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-500" />
          ) : (
            <XCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-500" />
          )}
          <div className="flex-1">
            <div className="font-semibold">{gradeResult.feedback}</div>
            {(localAiResult || gradeResult.aiResult) && (
              <div className="mt-1.5 space-y-1 text-xs opacity-90">
                <div>
                  AI 得分：<b>{(localAiResult ?? gradeResult.aiResult)!.score}</b> / 100 —{' '}
                  {(localAiResult ?? gradeResult.aiResult)!.feedback}
                </div>
                {(localAiResult ?? gradeResult.aiResult)!.missingPoints.length > 0 && (
                  <div>
                    遗漏得分点：
                    {(localAiResult ?? gradeResult.aiResult)!.missingPoints.join('；')}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Standard Answer & Explanation */}
      {revealAnswer && (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 space-y-2.5 text-sm">
          <div className="font-semibold text-slate-800 dark:text-slate-100">
            参考答案与解析
          </div>

          {isChoice && (
            <div className="text-emerald-700 dark:text-emerald-300 font-semibold">
              正确答案：{(question.correctOptions ?? []).join('、') || '未设置'}
            </div>
          )}

          {question.type === 'fill_blank' && (
            <div className="space-y-1">
              {(question.blanks ?? []).map((b, i) => (
                <div key={i} className="text-emerald-700 dark:text-emerald-300">
                  空 {i + 1}：{b.replace(/\|/g, ' / ')}
                </div>
              ))}
            </div>
          )}

          {question.type === 'short_answer' && (
            <div className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-200">
              <RichText
                text={question.referenceAnswer || '（未提供参考答案）'}
                inlineImages={question.inlineImages}
              />
            </div>
          )}

          {question.type === 'accounting_entry' && showAnswerDirectly && (
            <JournalEntryEditor
              groups={question.journalGroups ?? []}
              onChange={() => {}}
              readOnly
            />
          )}

          {question.explanation && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
              <span className="font-medium text-slate-700 dark:text-slate-200">解析：</span>
              <RichText text={question.explanation} inlineImages={question.inlineImages} />
            </div>
          )}
        </div>
      )}

      {/* AI Tutor ("AI 帮讲") — available anytime in practice/review */}
      {enableAiTutor && (
        <AiTutorPanel
          question={question}
          userAnswer={userAnswer}
          aiConfig={aiConfig}
        />
      )}

      {/* FSRS Rating Buttons */}
      {submitted && onFsrsRate && fsrsPreviews && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            记忆反馈（FSRS 自动安排下次复习时间）：
          </div>
          <div className="grid grid-cols-4 gap-2">
            {([1, 2, 3, 4] as FsrsRating[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onFsrsRate(r)}
                className={`py-2 px-2 rounded-xl text-center transition-all shadow-sm ${RATING_META[r].colorClass}`}
              >
                <div className="text-xs sm:text-sm font-semibold">{RATING_META[r].label}</div>
                <div className="text-[11px] opacity-90">{fsrsPreviews[r]}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
