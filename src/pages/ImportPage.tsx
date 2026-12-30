import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  FileUp,
  Sparkles,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Trash2,
  RefreshCw,
  FileText,
  X,
} from 'lucide-react';
import { db, createBankWithDrafts } from '../db/database';
import { useAppStore } from '../store/useAppStore';
import {
  type ParsedQuestionDraft,
  QUESTION_TYPE_LABELS,
} from '../types/models';
import {
  type ImportParseMode,
  runImportPipeline,
} from '../core/parsers/importPipeline';
import { reparseSingleQuestionWithAi } from '../core/parsers/aiParser';
import { QuestionEditModal } from '../components/QuestionEditModal';
import { ImageGallery } from '../components/ImageGallery';
import { RichText } from '../components/RichText';

export const ImportPage: React.FC = () => {
  const navigate = useNavigate();
  const { settings, pushToast } = useAppStore();
  const banks = useLiveQuery(() => db.banks.orderBy('updatedAt').reverse().toArray(), []) ?? [];

  const [questionFiles, setQuestionFiles] = useState<File[]>([]);
  const [answerFile, setAnswerFile] = useState<File | null>(null);
  const [draggingQuestion, setDraggingQuestion] = useState(false);
  const [draggingAnswer, setDraggingAnswer] = useState(false);
  const [mode, setMode] = useState<ImportParseMode>('auto');
  const [defaultChapter, setDefaultChapter] = useState('默认章节');

  // Prevent browser/WebView from opening a dropped file when dropping slightly outside a zone
  useEffect(() => {
    const prevent = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, []);

  const [parsing, setParsing] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [pipelineWarnings, setPipelineWarnings] = useState<string[]>([]);
  const [skippedSections, setSkippedSections] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<ParsedQuestionDraft[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [usedAi, setUsedAi] = useState(false);
  const [answerMatched, setAnswerMatched] = useState(0);

  const [onlyWarnings, setOnlyWarnings] = useState(false);
  const [editingDraft, setEditingDraft] = useState<ParsedQuestionDraft | null>(null);
  const [reparsingId, setReparsingId] = useState<string | null>(null);

  const [targetBankId, setTargetBankId] = useState<string>('__new__');
  const [newBankName, setNewBankName] = useState('');
  const [saving, setSaving] = useState(false);

  const aiReady = Boolean(
    settings.ai.model.trim() &&
      settings.ai.baseUrl.trim() &&
      (settings.ai.provider === 'ollama' ||
        settings.ai.provider === 'custom' ||
        settings.ai.apiKey.trim()),
  );

  const handleQuestionFilePick = (files: FileList | null) => {
    if (!files) return;
    const arr = Array.from(files);
    setQuestionFiles((prev) => [...prev, ...arr]);
    if (!newBankName && arr[0]) {
      setNewBankName(arr[0].name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleStartParse = async () => {
    if (questionFiles.length === 0) {
      pushToast('请先选择题目文件', 'error');
      return;
    }
    setParsing(true);
    setPipelineWarnings([]);
    setProgressMsg('准备解析...');
    try {
      const res = await runImportPipeline({
        questionFiles,
        answerFile,
        mode,
        aiConfig: settings.ai,
        defaultChapter,
        onProgress: setProgressMsg,
      });
      setDrafts(res.drafts);
      setSelectedIds(new Set(res.drafts.map((d) => d.tempId)));
      setPipelineWarnings(res.warnings);
      setSkippedSections(res.skippedSections);
      setUsedAi(res.usedAi);
      setAnswerMatched(res.answerFileMatched);
      if (res.drafts.length > 0) {
        pushToast(`解析完成，共提取 ${res.drafts.length} 道题目，请校对后入库`, 'success');
      } else {
        pushToast('未能识别到题目，请检查提示或配置 AI 模式', 'info');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '解析失败', 'error');
    } finally {
      setParsing(false);
      setProgressMsg('');
    }
  };

  const handleAiReparseOne = async (draft: ParsedQuestionDraft) => {
    if (!aiReady) {
      pushToast('请先在「设置」中配置 AI API Key 和模型', 'error');
      return;
    }
    setReparsingId(draft.tempId);
    try {
      const raw = draft.sourceSnippet || draft.stem;
      const updated = await reparseSingleQuestionWithAi(settings.ai, raw, draft);
      setDrafts((prev) =>
        prev.map((d) => (d.tempId === draft.tempId ? updated : d)),
      );
      pushToast('已用 AI 重新解析该题', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'AI 重解析失败', 'error');
    } finally {
      setReparsingId(null);
    }
  };

  const handleConfirmSave = async () => {
    const chosenDrafts = drafts.filter((d) => selectedIds.has(d.tempId));
    if (chosenDrafts.length === 0) {
      pushToast('请至少勾选一道要入库的题目', 'error');
      return;
    }
    if (targetBankId === '__new__' && !newBankName.trim()) {
      pushToast('请输入新题库名称', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await createBankWithDrafts({
        bankName: newBankName,
        existingBankId: targetBankId === '__new__' ? undefined : targetBankId,
        drafts: chosenDrafts,
        sourceName: questionFiles.map((f) => f.name).join(', '),
      });
      pushToast(`成功入库 ${res.addedCount} 道题目！`, 'success');
      navigate('/');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '入库失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleSelect = (tempId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(tempId)) next.delete(tempId);
      else next.add(tempId);
      return next;
    });
  };

  const selectAll = () => {
    setSelectedIds(new Set(drafts.map((d) => d.tempId)));
  };

  const invertSelection = () => {
    setSelectedIds((prev) => {
      const next = new Set<string>();
      for (const d of drafts) {
        if (!prev.has(d.tempId)) next.add(d.tempId);
      }
      return next;
    });
  };

  const removeWarningDrafts = () => {
    const remaining = drafts.filter((d) => d.warnings.length === 0);
    setDrafts(remaining);
    setSelectedIds((prev) => new Set(remaining.filter((d) => prev.has(d.tempId)).map((d) => d.tempId)));
    setOnlyWarnings(false);
  };

  const removeUncheckedDrafts = () => {
    const remaining = drafts.filter((d) => selectedIds.has(d.tempId));
    setDrafts(remaining);
    setSelectedIds(new Set(remaining.map((d) => d.tempId)));
  };

  const warningCount = drafts.filter((d) => d.warnings.length > 0).length;
  const selectedCount = drafts.filter((d) => selectedIds.has(d.tempId)).length;
  const visibleDrafts = onlyWarnings ? drafts.filter((d) => d.warnings.length > 0) : drafts;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">导入题库</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          支持单文件导入（Word / PDF / 图片）以及「题目文件 + 答案文件」双文件自动配对
        </p>
      </div>

      {/* Upload & Config Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Primary Question Files */}
        <label
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDraggingQuestion(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
            if (!draggingQuestion) setDraggingQuestion(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
              setDraggingQuestion(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDraggingQuestion(false);
            handleQuestionFilePick(e.dataTransfer.files);
          }}
          className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center gap-2 transition-colors ${
            draggingQuestion
              ? 'border-indigo-500 bg-indigo-100/80 dark:bg-indigo-500/20 scale-[1.01]'
              : 'border-indigo-300 dark:border-indigo-700/70 bg-indigo-50/40 dark:bg-indigo-500/5 hover:bg-indigo-50 dark:hover:bg-indigo-500/10'
          }`}
        >
          <input
            type="file"
            multiple
            accept=".docx,.pdf,.txt,.md,.png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={(e) => {
              handleQuestionFilePick(e.target.files);
              e.target.value = '';
            }}
          />
          <div className="w-11 h-11 rounded-2xl bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
            <FileUp className="w-5.5 h-5.5" />
          </div>
          <div className="font-semibold text-sm">
            {draggingQuestion ? '松开鼠标即可添加题目文件' : '选择或拖拽「题目文件」'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            支持 .docx、.pdf、.txt / .md、或题库截图（可多选）
          </div>
        </label>

        {/* Secondary Answer File */}
        <label
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDraggingAnswer(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
            if (!draggingAnswer) setDraggingAnswer(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
              setDraggingAnswer(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDraggingAnswer(false);
            const f = e.dataTransfer.files?.[0];
            if (f) setAnswerFile(f);
          }}
          className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center gap-2 transition-colors ${
            draggingAnswer
              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 scale-[1.01]'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-400 dark:hover:border-emerald-600'
          }`}
        >
          <input
            type="file"
            accept=".docx,.pdf,.txt,.md"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setAnswerFile(f);
              e.target.value = '';
            }}
          />
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
            <FileText className="w-5.5 h-5.5" />
          </div>
          <div className="font-semibold text-sm">
            {draggingAnswer ? '松开鼠标即可添加答案文件' : '可选：单独上传「答案/解析文件」'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            题目与答案分两个文件时上传，系统自动按题号合并
          </div>
        </label>
      </div>

      {/* Selected file chips */}
      {(questionFiles.length > 0 || answerFile) && (
        <div className="flex flex-wrap gap-2">
          {questionFiles.map((f, idx) => (
            <span
              key={`${f.name}-${idx}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 text-xs font-medium"
            >
              题目：{f.name}
              <button
                type="button"
                onClick={() =>
                  setQuestionFiles((prev) => prev.filter((_, i) => i !== idx))
                }
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
          {answerFile && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 text-xs font-medium">
              答案：{answerFile.name}
              <button type="button" onClick={() => setAnswerFile(null)}>
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          )}
        </div>
      )}

      {/* Parse Options */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">解析模式</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as ImportParseMode)}
              className="w-full h-9.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
            >
              <option value="auto">智能混合（本地优先，图片/扫描件用 AI）</option>
              <option value="local_only">仅本地规则（完全免费离线）</option>
              <option value="ai_force">强制使用 AI 解析（复杂排版/分录推荐）</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">默认章节名</label>
            <input
              type="text"
              value={defaultChapter}
              onChange={(e) => setDefaultChapter(e.target.value)}
              className="w-full h-9.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              disabled={parsing || questionFiles.length === 0}
              onClick={handleStartParse}
              className="w-full h-9.5 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold shadow-xs"
            >
              {parsing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> 解析中...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" /> 开始智能解析
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>
            AI 状态：
            {aiReady ? (
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                已就绪（{settings.ai.provider} / {settings.ai.model}）
              </span>
            ) : (
              <span className="text-amber-600 dark:text-amber-400">
                未配置（本地 Word/文本 PDF 仍可免费解析）
              </span>
            )}
          </span>
          {progressMsg && (
            <span className="text-indigo-600 dark:text-indigo-400 font-medium">
              {progressMsg}
            </span>
          )}
        </div>

        {pipelineWarnings.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-1 text-xs text-amber-800 dark:text-amber-200">
            {pipelineWarnings.map((w, i) => (
              <div key={i} className="flex items-start gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Review & Confirm Section */}
      {drafts.length > 0 && (
        <div className="space-y-4">
          {/* Save bar */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  保存到题库
                </label>
                <select
                  value={targetBankId}
                  onChange={(e) => setTargetBankId(e.target.value)}
                  className="w-full h-9.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
                >
                  <option value="__new__">+ 创建新题库</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      追加到：{b.name}
                    </option>
                  ))}
                </select>
              </div>
              {targetBankId === '__new__' && (
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    新题库名称
                  </label>
                  <input
                    type="text"
                    value={newBankName}
                    onChange={(e) => setNewBankName(e.target.value)}
                    placeholder="例如：2026 初级会计实务"
                    className="w-full h-9.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={saving || selectedCount === 0}
              onClick={handleConfirmSave}
              className="h-9.5 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold shadow-sm shrink-0"
            >
              {saving ? '入库中...' : `确认入库（已选 ${selectedCount} 题）`}
            </button>
          </div>

          {skippedSections.length > 0 && (
            <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/30 text-xs text-sky-800 dark:text-sky-200">
              已自动跳过非题区域：{skippedSections.join('、')}
            </div>
          )}

          {/* Filter & batch actions toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
              <span>
                共识别 <b>{drafts.length}</b> 题，已选 <b>{selectedCount}</b> 题
              </span>
              {usedAi && (
                <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300">
                  已使用 AI
                </span>
              )}
              {answerMatched > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                  答案文件配对 +{answerMatched} 题
                </span>
              )}
              {warningCount > 0 ? (
                <span className="text-amber-600 dark:text-amber-400 font-medium">
                  有 {warningCount} 题存在待核对提示
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 全部题目结构正常
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={selectAll}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                全选
              </button>
              <button
                type="button"
                onClick={invertSelection}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                反选
              </button>
              {warningCount > 0 && (
                <button
                  type="button"
                  onClick={removeWarningDrafts}
                  className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-500/20 dark:text-amber-300"
                >
                  一键移除异常题
                </button>
              )}
              {selectedCount < drafts.length && (
                <button
                  type="button"
                  onClick={removeUncheckedDrafts}
                  className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 hover:bg-rose-200 dark:bg-rose-500/20 dark:text-rose-300"
                >
                  移除未勾选
                </button>
              )}
              {warningCount > 0 && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none ml-1">
                  <input
                    type="checkbox"
                    checked={onlyWarnings}
                    onChange={(e) => setOnlyWarnings(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>只看异常题</span>
                </label>
              )}
            </div>
          </div>

          {/* Draft List */}
          <div className="space-y-3">
            {visibleDrafts.map((d, idx) => (
              <div
                key={d.tempId}
                className={`p-4 rounded-2xl bg-white dark:bg-slate-900 border transition-opacity ${
                  selectedIds.has(d.tempId) ? '' : 'opacity-55'
                } ${
                  d.warnings.length > 0
                    ? 'border-amber-300 dark:border-amber-600/60'
                    : 'border-slate-200 dark:border-slate-800'
                } space-y-2.5`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(d.tempId)}
                      onChange={() => toggleSelect(d.tempId)}
                      className="rounded border-slate-300 w-4 h-4 cursor-pointer"
                      aria-label={`选择第 ${d.numberLabel || idx + 1} 题`}
                    />
                    <span className="text-xs font-mono text-slate-400">
                      #{d.numberLabel || idx + 1}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                      {QUESTION_TYPE_LABELS[d.type]}
                    </span>
                    {(() => {
                      const imgTotal =
                        (d.images?.length ?? 0) +
                        Object.keys(d.inlineImages ?? {}).length;
                      return imgTotal > 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                          含 {imgTotal} 张图
                        </span>
                      ) : null;
                    })()}
                    <span className="text-xs text-slate-400">{d.chapter}</span>
                    {d.warnings.map((w, wi) => (
                      <span
                        key={wi}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                      >
                        <AlertTriangle className="w-3 h-3" /> {w}
                      </span>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {aiReady && (
                      <button
                        type="button"
                        disabled={reparsingId === d.tempId}
                        onClick={() => handleAiReparseOne(d)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-violet-50 text-violet-700 hover:bg-violet-100 dark:bg-violet-500/15 dark:text-violet-300"
                      >
                        {reparsingId === d.tempId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        AI 重解析
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingDraft(d)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> 编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDrafts((prev) => prev.filter((x) => x.tempId !== d.tempId));
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          next.delete(d.tempId);
                          return next;
                        });
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="text-sm font-medium whitespace-pre-wrap leading-relaxed">
                  <RichText text={d.stem} inlineImages={d.inlineImages} />
                </div>

                {d.images && d.images.length > 0 && (
                  <ImageGallery images={d.images} compact />
                )}

                {d.options && d.options.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs text-slate-600 dark:text-slate-300">
                    {d.options.map((o) => (
                      <div key={o.key} className="flex items-center gap-1 flex-wrap">
                        <span className="font-semibold">{o.key}.</span>
                        <RichText text={o.text} inlineImages={d.inlineImages} />
                      </div>
                    ))}
                  </div>
                )}

                <div className="text-xs text-emerald-700 dark:text-emerald-300">
                  {d.type === 'single_choice' || d.type === 'multiple_choice'
                    ? `答案：${d.correctOptions?.join('') || '（未识别）'}`
                    : d.type === 'fill_blank'
                      ? `答案：${d.blanks?.join('；') || '（未识别）'}`
                      : d.type === 'accounting_entry'
                        ? d.journalGroups
                            ?.map((g) =>
                              g.lines
                                .map(
                                  (l) =>
                                    `${l.direction === 'debit' ? '借' : '贷'}：${l.subject}${l.subSubject ? `——${l.subSubject}` : ''} ${l.amount}`,
                                )
                                .join(' | '),
                            )
                            .join(' ; ') || '（未识别）'
                        : (
                          <>
                            参考答案：
                            <RichText
                              text={
                                d.referenceAnswer
                                  ? `${d.referenceAnswer.slice(0, 140)}${d.referenceAnswer.length > 140 ? '...' : ''}`
                                  : '（未识别）'
                              }
                              inlineImages={d.inlineImages}
                            />
                          </>
                        )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {editingDraft && (
        <QuestionEditModal
          draft={editingDraft}
          onSave={(updated) => {
            setDrafts((prev) =>
              prev.map((d) => (d.tempId === updated.tempId ? updated : d)),
            );
            setEditingDraft(null);
          }}
          onClose={() => setEditingDraft(null)}
        />
      )}
    </div>
  );
};
