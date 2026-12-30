import React, { useEffect, useRef, useState } from 'react';
import { X, Plus, Trash2, ImagePlus } from 'lucide-react';
import {
  type ParsedQuestionDraft,
  type QuestionType,
  QUESTION_TYPE_LABELS,
  createId,
} from '../types/models';
import { JournalEntryEditor } from './JournalEntryEditor';
import { ImageGallery } from './ImageGallery';
import { validateDraftWarnings } from '../core/parsers/ruleParser';

interface QuestionEditModalProps {
  draft: ParsedQuestionDraft;
  onSave: (updated: ParsedQuestionDraft) => void;
  onClose: () => void;
}

export const QuestionEditModal: React.FC<QuestionEditModalProps> = ({
  draft,
  onSave,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState<ParsedQuestionDraft>(() => ({
    ...draft,
    images: draft.images ? [...draft.images] : [],
    options: draft.options ? draft.options.map((o) => ({ ...o })) : [
      { key: 'A', text: '' },
      { key: 'B', text: '' },
      { key: 'C', text: '' },
      { key: 'D', text: '' },
    ],
    correctOptions: draft.correctOptions ? [...draft.correctOptions] : [],
    blanks: draft.blanks ? [...draft.blanks] : [''],
    journalGroups: draft.journalGroups
      ? draft.journalGroups.map((g) => ({
          ...g,
          lines: g.lines.map((l) => ({ ...l })),
        }))
      : [
          {
            lines: [
              { id: createId('jl'), direction: 'debit', subject: '', amount: 0 },
              { id: createId('jl'), direction: 'credit', subject: '', amount: 0 },
            ],
          },
        ],
  }));

  const appendImageBlobs = (blobs: Blob[]) => {
    blobs.forEach((blob) => {
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result ?? '');
        if (!url) return;
        setForm((prev) => ({
          ...prev,
          images: [...(prev.images ?? []), url],
        }));
      };
      reader.readAsDataURL(blob);
    });
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageBlobs: Blob[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) imageBlobs.push(blob);
        }
      }
      if (imageBlobs.length > 0) {
        e.preventDefault();
        appendImageBlobs(imageBlobs);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const isChoice =
    form.type === 'single_choice' || form.type === 'multiple_choice';

  const handleSave = () => {
    const cleaned: ParsedQuestionDraft = {
      ...form,
      images: form.images && form.images.length > 0 ? form.images : undefined,
      inlineImages: form.inlineImages,
      options: isChoice ? form.options?.filter((o) => o.key.trim()) : undefined,
      correctOptions: isChoice ? form.correctOptions : undefined,
      blanks:
        form.type === 'fill_blank'
          ? form.blanks?.map((b) => b.trim()).filter(Boolean)
          : undefined,
      referenceAnswer:
        form.type === 'short_answer' ? form.referenceAnswer?.trim() : undefined,
      journalGroups:
        form.type === 'accounting_entry' ? form.journalGroups : undefined,
      warnings: [],
    };
    cleaned.warnings = validateDraftWarnings(cleaned);
    onSave(cleaned);
  };

  const toggleCorrectKey = (key: string) => {
    if (form.type === 'single_choice') {
      setForm({ ...form, correctOptions: [key] });
    } else {
      const set = new Set(form.correctOptions ?? []);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      setForm({ ...form, correctOptions: [...set].sort() });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-bold text-base">编辑题目</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">题型</label>
              <select
                value={form.type}
                onChange={(e) =>
                  setForm({ ...form, type: e.target.value as QuestionType })
                }
                className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
              >
                {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                  <option key={t} value={t}>
                    {QUESTION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">章节</label>
              <input
                type="text"
                value={form.chapter}
                onChange={(e) => setForm({ ...form, chapter: e.target.value })}
                className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              题干{form.type === 'fill_blank' ? '（空位请使用 {{blank}} 标记）' : ''}
            </label>
            <textarea
              rows={3}
              value={form.stem}
              onChange={(e) => setForm({ ...form, stem: e.target.value })}
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none focus:border-indigo-500"
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-500">
                题目配图（支持上传，或截图后直接 Ctrl+V 原样粘贴）
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  if (files.length > 0) appendImageBlobs(files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-sky-50 text-sky-700 hover:bg-sky-100 dark:bg-sky-500/15 dark:text-sky-300"
              >
                <ImagePlus className="w-3.5 h-3.5" /> 添加图片
              </button>
            </div>
            {form.images && form.images.length > 0 && (
              <ImageGallery
                images={form.images}
                compact
                onRemove={(idx) =>
                  setForm((prev) => ({
                    ...prev,
                    images: (prev.images ?? []).filter((_, i) => i !== idx),
                  }))
                }
              />
            )}
          </div>

          {isChoice && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-500">
                  选项（点击字母设为正确答案）
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const nextKey = String.fromCharCode(65 + (form.options?.length ?? 0));
                    setForm({
                      ...form,
                      options: [...(form.options ?? []), { key: nextKey, text: '' }],
                    });
                  }}
                  className="text-xs text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> 添加选项
                </button>
              </div>
              {(form.options ?? []).map((opt, i) => {
                const isAns = (form.correctOptions ?? []).includes(opt.key);
                return (
                  <div key={i} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleCorrectKey(opt.key)}
                      className={`w-9 h-9 rounded-lg text-xs font-bold shrink-0 ${
                        isAns
                          ? 'bg-emerald-500 text-white'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {opt.key}
                    </button>
                    <input
                      type="text"
                      value={opt.text}
                      onChange={(e) => {
                        const next = [...(form.options ?? [])];
                        next[i] = { ...opt, text: e.target.value };
                        setForm({ ...form, options: next });
                      }}
                      className="flex-1 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = (form.options ?? []).filter((_, idx) => idx !== i);
                        setForm({ ...form, options: next });
                      }}
                      className="p-2 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {form.type === 'fill_blank' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-500">
                  填空答案（同义答案用 | 分隔）
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setForm({ ...form, blanks: [...(form.blanks ?? []), ''] })
                  }
                  className="text-xs text-indigo-600 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> 添加空答案
                </button>
              </div>
              {(form.blanks ?? []).map((b, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 w-10">空 {i + 1}</span>
                  <input
                    type="text"
                    value={b}
                    onChange={(e) => {
                      const next = [...(form.blanks ?? [])];
                      next[i] = e.target.value;
                      setForm({ ...form, blanks: next });
                    }}
                    className="flex-1 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setForm({
                        ...form,
                        blanks: (form.blanks ?? []).filter((_, idx) => idx !== i),
                      })
                    }
                    className="p-2 text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {form.type === 'short_answer' && (
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                参考答案
              </label>
              <textarea
                rows={4}
                value={form.referenceAnswer ?? ''}
                onChange={(e) =>
                  setForm({ ...form, referenceAnswer: e.target.value })
                }
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
              />
            </div>
          )}

          {form.type === 'accounting_entry' && (
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                标准会计分录
              </label>
              <JournalEntryEditor
                groups={form.journalGroups ?? []}
                onChange={(next) => setForm({ ...form, journalGroups: next })}
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              解析（可选）
            </label>
            <textarea
              rows={2}
              value={form.explanation ?? ''}
              onChange={(e) => setForm({ ...form, explanation: e.target.value })}
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            保存修改
          </button>
        </div>
      </div>
    </div>
  );
};
