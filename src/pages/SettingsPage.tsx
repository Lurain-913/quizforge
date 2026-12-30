import React, { useRef, useState } from 'react';
import {
  Sparkles,
  CheckCircle2,
  Loader2,
  Download,
  Upload,
  Eye,
  EyeOff,
  Save,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  type AiProviderPreset,
  type AppSettings,
  AI_PRESET_DEFAULTS,
} from '../types/models';
import { testAiConnection } from '../core/parsers/aiParser';
import { db } from '../db/database';
import { exportQbankZip, importQbankZip } from '../core/qbankPackage';
import { saveBinaryFile } from '../core/fileDownload';

export const SettingsPage: React.FC = () => {
  const { settings, updateSettings, pushToast } = useAppStore();
  const [form, setForm] = useState<AppSettings>(settings);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testOk, setTestOk] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const handlePresetChange = (provider: AiProviderPreset) => {
    const preset = AI_PRESET_DEFAULTS[provider];
    setForm({
      ...form,
      ai: {
        ...form.ai,
        provider,
        baseUrl: preset.baseUrl,
        model: preset.model,
        visionModel: preset.visionModel,
      },
    });
    setTestOk(null);
  };

  const handleSave = async () => {
    await updateSettings(form);
    pushToast('设置已保存到本地', 'success');
  };

  const handleTestAi = async () => {
    setTesting(true);
    setTestOk(null);
    try {
      await testAiConnection(form.ai);
      setTestOk('连接成功！AI 接口可正常使用');
      pushToast('AI 连接测试成功', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '连接失败', 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleExportAll = async () => {
    try {
      const [banks, questions, attempts, reviewCards] = await Promise.all([
        db.banks.toArray(),
        db.questions.toArray(),
        db.attempts.toArray(),
        db.reviewCards.toArray(),
      ]);
      if (banks.length === 0) {
        pushToast('当前没有可备份的题库', 'info');
        return;
      }
      const bytes = await exportQbankZip({
        banks,
        questions,
        attempts,
        reviewCards,
        includeProgress: true,
      });
      const dateStr = new Date().toISOString().slice(0, 10);
      const ok = await saveBinaryFile(bytes, `QuizForge_备份_${dateStr}.qbank`);
      if (ok) pushToast('已导出全量 .qbank 备份包', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '导出失败', 'error');
    }
  };

  const handleRestoreAll = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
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
        `已恢复 ${res.banks.length} 个题库（共 ${res.questions.length} 题）`,
        'success',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '恢复失败', 'error');
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">设置</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          配置 AI API（BYOK，密钥仅保存在本机）、刷题偏好与 .qbank 本地备份
        </p>
      </div>

      {/* AI Settings */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-indigo-500" />
          <h2 className="font-bold text-base">AI 智能识别与批改配置（BYOK）</h2>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          纯本地直连你填写的模型接口，不经过任何第三方服务器。不填写也能免费使用本地规则解析 Word 和纯文本 PDF。
        </p>

        <div className="flex flex-wrap gap-2">
          {(Object.keys(AI_PRESET_DEFAULTS) as AiProviderPreset[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => handlePresetChange(p)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                form.ai.provider === p
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {AI_PRESET_DEFAULTS[p].label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-500 mb-1">Base URL</label>
            <input
              type="text"
              value={form.ai.baseUrl}
              onChange={(e) =>
                setForm({ ...form, ai: { ...form.ai, baseUrl: e.target.value } })
              }
              className="w-full h-9.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none font-mono"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-500 mb-1">
              API Key（Ollama 本地模型可留空）
            </label>
            <div className="flex items-center gap-2">
              <input
                type={showKey ? 'text' : 'password'}
                value={form.ai.apiKey}
                onChange={(e) =>
                  setForm({ ...form, ai: { ...form.ai, apiKey: e.target.value } })
                }
                placeholder="sk-..."
                className="flex-1 h-9.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none font-mono"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="h-9.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              文本解析 / 批改模型
            </label>
            <input
              type="text"
              value={form.ai.model}
              onChange={(e) =>
                setForm({ ...form, ai: { ...form.ai, model: e.target.value } })
              }
              className="w-full h-9.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              视觉识图模型（用于图片 / 扫描版 PDF）
            </label>
            <input
              type="text"
              value={form.ai.visionModel}
              onChange={(e) =>
                setForm({ ...form, ai: { ...form.ai, visionModel: e.target.value } })
              }
              className="w-full h-9.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={testing}
            onClick={handleTestAi}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/15"
          >
            {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            测试连接
          </button>
          {testOk && (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" /> {testOk}
            </span>
          )}
        </div>
      </section>

      {/* Study Preferences */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <h2 className="font-bold text-base">刷题与界面偏好</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              主题模式
            </label>
            <select
              value={form.theme}
              onChange={(e) =>
                setForm({ ...form, theme: e.target.value as AppSettings['theme'] })
              }
              className="w-full h-9.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
            >
              <option value="system">跟随系统</option>
              <option value="light">浅色模式</option>
              <option value="dark">深色模式</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">
              错题连续做对几次自动移出
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={form.mistakeRemoveStreak}
              onChange={(e) =>
                setForm({
                  ...form,
                  mistakeRemoveStreak: Math.max(1, Number(e.target.value) || 2),
                })
              }
              className="w-full h-9.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none"
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={form.partialCreditMultipleChoice}
            onChange={(e) =>
              setForm({ ...form, partialCreditMultipleChoice: e.target.checked })
            }
            className="rounded border-slate-300"
          />
          <span>多选题漏选给一半分（无错选情况下）</span>
        </label>

        <div>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm"
          >
            <Save className="w-4 h-4" /> 保存设置
          </button>
        </div>
      </section>

      {/* Local .qbank Backup */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h2 className="font-bold text-base">本地数据备份与迁移（.qbank）</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          导出包含全部题库、配图、错题本与 FSRS 复习进度的 ZIP 备份包，方便在电脑、安卓与 iOS 设备之间手动互传。
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportAll}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-4 h-4" /> 导出全量备份
          </button>

          <input
            ref={restoreInputRef}
            type="file"
            accept=".qbank,.zip"
            className="hidden"
            onChange={handleRestoreAll}
          />
          <button
            type="button"
            onClick={() => restoreInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Upload className="w-4 h-4" /> 从备份恢复
          </button>
        </div>
      </section>
    </div>
  );
};
