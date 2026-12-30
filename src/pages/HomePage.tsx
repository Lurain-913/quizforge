import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BookOpen,
  FileUp,
  Download,
  Trash2,
  PlayCircle,
  Brain,
  AlertCircle,
  Sparkles,
  Upload,
  BookMarked,
} from 'lucide-react';
import { db, deleteBankCascade, seedDemoBank } from '../db/database';
import { exportQbankZip, importQbankZip } from '../core/qbankPackage';
import { saveBinaryFile } from '../core/fileDownload';
import { useAppStore } from '../store/useAppStore';
import { ConfirmDialog } from '../components/ConfirmDialog';

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useAppStore();
  const qbankInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);

  const banks = useLiveQuery(() => db.banks.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const questions = useLiveQuery(() => db.questions.toArray(), []) ?? [];
  const reviewCards = useLiveQuery(() => db.reviewCards.toArray(), []) ?? [];

  const now = Date.now();
  const dueCount = reviewCards.filter((c) => c.due <= now).length;
  const mistakeCount = questions.filter((q) => q.inMistakeBook).length;
  const favoriteCount = questions.filter((q) => q.isFavorite).length;

  const bankStats = new Map<string, { total: number; practiced: number; mistakes: number }>();
  for (const q of questions) {
    const cur = bankStats.get(q.bankId) ?? { total: 0, practiced: 0, mistakes: 0 };
    cur.total += 1;
    if (q.lastAttemptAt) cur.practiced += 1;
    if (q.inMistakeBook) cur.mistakes += 1;
    bankStats.set(q.bankId, cur);
  }

  const handleSeedDemo = async () => {
    setBusy(true);
    try {
      await seedDemoBank();
      pushToast('已载入示例题库（含单选/多选/填空/简答/会计分录）', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '载入失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportBank = async (bankId: string, bankName: string) => {
    setBusy(true);
    try {
      const bank = await db.banks.get(bankId);
      if (!bank) return;
      const bankQs = await db.questions.where('bankId').equals(bankId).toArray();
      const attempts = await db.attempts.where('bankId').equals(bankId).toArray();
      const cards = await db.reviewCards.where('bankId').equals(bankId).toArray();
      const bytes = await exportQbankZip({
        banks: [bank],
        questions: bankQs,
        attempts,
        reviewCards: cards,
        includeProgress: true,
      });
      const safeName = bankName.replace(/[\\/:*?"<>|]/g, '_');
      const ok = await saveBinaryFile(bytes, `${safeName}.qbank`);
      if (ok) pushToast(`已导出「${bankName}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '导出失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleImportQbank = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const res = await importQbankZip(buf, { remapIds: true });
      await db.transaction(
        'rw',
        [db.banks, db.questions, db.attempts, db.reviewCards],
        async () => {
          await db.banks.bulkAdd(res.banks);
          await db.questions.bulkAdd(res.questions);
          if (res.attempts.length > 0) await db.attempts.bulkAdd(res.attempts);
          if (res.reviewCards.length > 0) await db.reviewCards.bulkAdd(res.reviewCards);
        },
      );
      pushToast(
        `成功导入 ${res.banks.length} 个题库，共 ${res.questions.length} 题`,
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '导入 .qbank 失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBank = (bankId: string, bankName: string) => {
    setPendingDelete({ id: bankId, name: bankName });
  };

  const confirmDeleteBank = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    await deleteBankCascade(target.id);
    pushToast(`已删除「${target.name}」`, 'info');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">我的题库</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            导入 PDF / Word / 图片，自动生成可反复练习与复习的本地题库
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={qbankInputRef}
            type="file"
            accept=".qbank,.zip"
            className="hidden"
            onChange={handleImportQbank}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => qbankInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Upload className="w-4 h-4" /> 导入 .qbank
          </button>
          <button
            type="button"
            onClick={() => navigate('/import')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm"
          >
            <FileUp className="w-4 h-4" /> 导入文档建库
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <BookOpen className="w-4 h-4 text-indigo-500" /> 总题目数
          </div>
          <div className="text-2xl font-bold mt-2">{questions.length}</div>
          <div className="text-xs text-slate-400 mt-0.5">{banks.length} 个题库</div>
        </div>

        <button
          type="button"
          onClick={() => navigate('/practice?mode=fsrs')}
          className="text-left p-4 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-sm hover:opacity-95 transition-opacity"
        >
          <div className="flex items-center gap-2 text-xs text-indigo-100">
            <Brain className="w-4 h-4" /> 今日待复习 (FSRS)
          </div>
          <div className="text-2xl font-bold mt-2">{dueCount}</div>
          <div className="text-xs text-indigo-100 mt-0.5">点击开始记忆复习 →</div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/mistakes')}
          className="text-left p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-rose-300 dark:hover:border-rose-700 transition-colors"
        >
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <AlertCircle className="w-4 h-4 text-rose-500" /> 错题本
          </div>
          <div className="text-2xl font-bold mt-2 text-rose-600 dark:text-rose-400">
            {mistakeCount}
          </div>
          <div className="text-xs text-slate-400 mt-0.5">查看与重练 →</div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/mistakes?tab=favorites')}
          className="text-left p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-300 dark:hover:border-amber-700 transition-colors"
        >
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <BookMarked className="w-4 h-4 text-amber-500" /> 收藏夹
          </div>
          <div className="text-2xl font-bold mt-2">{favoriteCount}</div>
          <div className="text-xs text-slate-400 mt-0.5">重点题目汇总 →</div>
        </button>
      </div>

      {/* Bank List */}
      {banks.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 mx-auto flex items-center justify-center">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-semibold text-base">还没有题库</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              导入你的 Word / PDF / 图片试卷，或者先加载内置示例题库快速体验五种题型
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={handleSeedDemo}
              className="px-4 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              载入示例题库（含分录题）
            </button>
            <button
              type="button"
              onClick={() => navigate('/import')}
              className="px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              去导入我的文档
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {banks.map((bank) => {
            const st = bankStats.get(bank.id) ?? { total: 0, practiced: 0, mistakes: 0 };
            const pct = st.total > 0 ? Math.round((st.practiced / st.total) * 100) : 0;
            return (
              <div
                key={bank.id}
                className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-base leading-snug">{bank.name}</h3>
                    <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 shrink-0">
                      {st.total} 题
                    </span>
                  </div>
                  {bank.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2">
                      {bank.description}
                    </p>
                  )}

                  <div className="mt-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>已练 {st.practiced} / {st.total}</span>
                      <span>{pct}% · 错题 {st.mistakes}</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-indigo-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => navigate(`/practice?bankId=${bank.id}&mode=sequential`)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                  >
                    <PlayCircle className="w-3.5 h-3.5" /> 刷题
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/practice?bankId=${bank.id}&mode=recite`)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
                  >
                    背题
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/exam?bankId=${bank.id}`)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
                  >
                    模考
                  </button>
                  <div className="flex-1" />
                  <button
                    type="button"
                    title="导出 .qbank"
                    onClick={() => handleExportBank(bank.id, bank.name)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/15"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    title="删除题库"
                    onClick={() => handleDeleteBank(bank.id, bank.name)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {banks.length > 0 && (
        <div className="pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleSeedDemo}
            className="text-xs text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
          >
            + 再添加一份内置示例题库
          </button>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="删除题库"
        message={`确定删除题库「${pendingDelete?.name ?? ''}」及其全部题目和做题记录吗？此操作无法撤销。`}
        confirmLabel="确定删除"
        cancelLabel="取消"
        danger
        onConfirm={confirmDeleteBank}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
};
