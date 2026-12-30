import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Grid3X3, X } from 'lucide-react';
import {
  type Question,
  type QuestionType,
  QUESTION_TYPE_LABELS,
} from '../types/models';

export type QuestionNavStatus = 'unanswered' | 'answered' | 'correct' | 'wrong';

interface QuestionNavigatorProps {
  questions: Question[];
  currentIndex: number;
  onSelect: (index: number) => void;
  getStatus: (q: Question, index: number) => QuestionNavStatus;
  showResultCounts?: boolean;
}

type FilterMode = 'all' | 'unanswered' | 'wrong';

const TYPE_ORDER: QuestionType[] = [
  'single_choice',
  'multiple_choice',
  'fill_blank',
  'short_answer',
  'accounting_entry',
];

export const QuestionNavigator: React.FC<QuestionNavigatorProps> = ({
  questions,
  currentIndex,
  onSelect,
  getStatus,
  showResultCounts = true,
}) => {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const activeTileRef = useRef<HTMLButtonElement | null>(null);

  const items = useMemo(
    () =>
      questions.map((q, index) => ({
        question: q,
        index,
        status: getStatus(q, index),
      })),
    [questions, getStatus],
  );

  const stats = useMemo(() => {
    let correct = 0;
    let wrong = 0;
    let answered = 0;
    let unanswered = 0;
    for (const item of items) {
      if (item.status === 'correct') correct += 1;
      else if (item.status === 'wrong') wrong += 1;
      else if (item.status === 'answered') answered += 1;
      else unanswered += 1;
    }
    return {
      total: items.length,
      correct,
      wrong,
      answered: answered + correct + wrong,
      unanswered,
    };
  }, [items]);

  const effectiveFilter: FilterMode =
    !showResultCounts && filter === 'wrong' ? 'all' : filter;

  const grouped = useMemo(() => {
    const filtered = items.filter((it) => {
      if (effectiveFilter === 'unanswered') return it.status === 'unanswered';
      if (effectiveFilter === 'wrong') return it.status === 'wrong';
      return true;
    });
    const map = new Map<QuestionType, typeof items>();
    for (const it of filtered) {
      const list = map.get(it.question.type) ?? [];
      list.push(it);
      map.set(it.question.type, list);
    }
    return TYPE_ORDER.filter((t) => (map.get(t)?.length ?? 0) > 0).map((t) => ({
      type: t,
      label: QUESTION_TYPE_LABELS[t],
      list: map.get(t)!,
    }));
  }, [items, effectiveFilter]);

  useEffect(() => {
    activeTileRef.current?.scrollIntoView({ block: 'nearest' });
  }, [currentIndex, drawerOpen]);

  const tileClass = (status: QuestionNavStatus, isActive: boolean) => {
    let base =
      'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700';
    if (status === 'correct') {
      base = 'bg-emerald-500 text-white hover:bg-emerald-600';
    } else if (status === 'wrong') {
      base = 'bg-rose-500 text-white hover:bg-rose-600';
    } else if (status === 'answered') {
      base =
        'bg-indigo-100 text-indigo-700 hover:bg-indigo-200 dark:bg-indigo-500/30 dark:text-indigo-200';
    }
    return `relative h-9 rounded-lg text-xs font-mono font-semibold transition-all flex items-center justify-center cursor-pointer ${base} ${
      isActive
        ? 'ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-slate-900 scale-105 z-10'
        : ''
    }`;
  };

  const renderPanelContent = (closeOnPick: boolean) => (
    <div className="flex flex-col h-full min-h-0">
      {/* Header & stats */}
      <div className="px-4 pt-4 pb-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-bold text-sm">
            <Grid3X3 className="w-4 h-4 text-indigo-500" />
            <span>答题卡</span>
            <span className="text-xs font-normal text-slate-400">
              {stats.answered}/{stats.total}
            </span>
          </div>
          {closeOnPick && (
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="关闭答题卡"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Stat pills */}
        <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
          {showResultCounts ? (
            <>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                对 {stats.correct}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                错 {stats.wrong}
              </span>
            </>
          ) : (
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
              已答 {stats.answered}
            </span>
          )}
          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            未做 {stats.unanswered}
          </span>
        </div>

        {/* Filter chips */}
        <div className="flex items-center gap-1 text-[11px]">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
              effectiveFilter === 'all'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            全部
          </button>
          <button
            type="button"
            onClick={() => setFilter('unanswered')}
            className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
              effectiveFilter === 'unanswered'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            只看未做
          </button>
          {showResultCounts && (
            <button
              type="button"
              onClick={() => setFilter('wrong')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                effectiveFilter === 'wrong'
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              只看错题
            </button>
          )}
        </div>
      </div>

      {/* Grouped number grid */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {grouped.length === 0 ? (
          <div className="text-center text-xs text-slate-400 py-8">
            当前筛选条件下没有题目
          </div>
        ) : (
          grouped.map((group) => (
            <div key={group.type} className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span>{group.label}</span>
                <span className="text-[11px] font-normal text-slate-400">
                  {group.list.length} 题
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {group.list.map((it) => {
                  const isActive = it.index === currentIndex;
                  return (
                    <button
                      key={it.question.id}
                      ref={isActive && !closeOnPick ? activeTileRef : undefined}
                      type="button"
                      onClick={() => {
                        onSelect(it.index);
                        if (closeOnPick) setDrawerOpen(false);
                      }}
                      className={tileClass(it.status, isActive)}
                      title={`第 ${it.index + 1} 题`}
                    >
                      {it.index + 1}
                      {it.question.isFavorite && (
                        <span
                          aria-label="已收藏"
                          className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-400"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Legend */}
      <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
        {showResultCounts && (
          <>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-emerald-500" /> 对
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-rose-500" /> 错
            </span>
          </>
        )}
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-xs bg-indigo-200 dark:bg-indigo-500/40" /> 已答
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-xs bg-slate-200 dark:bg-slate-700" /> 未做
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-amber-400" /> 收藏
        </span>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent right sidebar */}
      <aside className="hidden lg:flex lg:w-72 shrink-0 lg:sticky lg:top-5 max-h-[calc(100vh-3rem)] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex-col overflow-hidden">
        {renderPanelContent(false)}
      </aside>

      {/* Mobile floating button */}
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        className="lg:hidden fixed bottom-20 right-4 z-30 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-lg"
      >
        <Grid3X3 className="w-4 h-4" />
        答题卡 {currentIndex + 1}/{stats.total}
      </button>

      {/* Mobile bottom sheet drawer */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full max-h-[75vh] bg-white dark:bg-slate-900 rounded-t-2xl border-t border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            {renderPanelContent(true)}
          </div>
        </div>
      )}
    </>
  );
};
