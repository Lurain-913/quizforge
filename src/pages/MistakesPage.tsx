import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  Star,
  PlayCircle,
  Trash2,
  CheckCircle2,
} from 'lucide-react';
import { db, removeFromMistakes, toggleFavorite } from '../db/database';
import { useAppStore } from '../store/useAppStore';
import { type QuestionType, QUESTION_TYPE_LABELS } from '../types/models';
import { RichText } from '../components/RichText';

export const MistakesPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { pushToast, settings } = useAppStore();

  const [tab, setTab] = useState<'mistakes' | 'favorites'>(
    searchParams.get('tab') === 'favorites' ? 'favorites' : 'mistakes',
  );
  const [typeFilter, setTypeFilter] = useState<string>('all');

  const questions = useLiveQuery(() => db.questions.toArray(), []) ?? [];
  const banks = useLiveQuery(() => db.banks.toArray(), []) ?? [];
  const bankNames = new Map(banks.map((b) => [b.id, b.name]));

  const list = questions.filter((q) => {
    if (tab === 'mistakes' && !q.inMistakeBook) return false;
    if (tab === 'favorites' && !q.isFavorite) return false;
    if (typeFilter !== 'all' && q.type !== typeFilter) return false;
    return true;
  });

  const handleRemoveMistake = async (id: string) => {
    await removeFromMistakes(id);
    pushToast('已从错题本移出', 'info');
  };

  const handleUnfavorite = async (id: string) => {
    await toggleFavorite(id);
    pushToast('已取消收藏', 'info');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">错题本与收藏夹</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            答错自动收录，连续答对 {settings.mistakeRemoveStreak} 次自动移出错题本
          </p>
        </div>
        {list.length > 0 && (
          <button
            type="button"
            onClick={() =>
              navigate(`/practice?mode=${tab === 'mistakes' ? 'mistake' : 'favorite'}`)
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm"
          >
            <PlayCircle className="w-4 h-4" /> 一键重练全部（{list.length}）
          </button>
        )}
      </div>

      {/* Tabs & Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setTab('mistakes')}
            className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              tab === 'mistakes'
                ? 'bg-white dark:bg-slate-900 shadow-xs text-rose-600 dark:text-rose-400'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <AlertCircle className="w-4 h-4" /> 错题本
          </button>
          <button
            type="button"
            onClick={() => setTab('favorites')}
            className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              tab === 'favorites'
                ? 'bg-white dark:bg-slate-900 shadow-xs text-amber-600 dark:text-amber-400'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Star className="w-4 h-4" /> 收藏夹
          </button>
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm outline-none"
        >
          <option value="all">全部题型</option>
          {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
            <option key={t} value={t}>
              {QUESTION_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>

      {/* Items */}
      {list.length === 0 ? (
        <div className="p-10 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
          <div className="font-semibold">
            {tab === 'mistakes' ? '当前没有错题，继续保持！' : '还没有收藏任何题目'}
          </div>
          <p className="text-xs text-slate-400">
            在刷题或模拟考试中答错的题目会自动出现在这里
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((q) => (
            <div
              key={q.id}
              className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded-full font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                    {QUESTION_TYPE_LABELS[q.type]}
                  </span>
                  <span className="text-slate-400">
                    {bankNames.get(q.bankId) ?? '未知题库'} · {q.chapter}
                  </span>
                  {tab === 'mistakes' && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300 font-medium">
                      错 {q.wrongCount} 次 · 连对 {q.correctStreak}/{settings.mistakeRemoveStreak}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    tab === 'mistakes'
                      ? handleRemoveMistake(q.id)
                      : handleUnfavorite(q.id)
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {tab === 'mistakes' ? '移出' : '取消收藏'}
                </button>
              </div>
              <div className="text-sm font-medium whitespace-pre-wrap leading-relaxed">
                <RichText text={q.stem} inlineImages={q.inlineImages} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
