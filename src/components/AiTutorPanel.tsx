import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles,
  Loader2,
  Send,
  RotateCcw,
  ChevronUp,
  AlertCircle,
  Settings,
} from 'lucide-react';
import type { AiConfig, Question, UserAnswerPayload } from '../types/models';
import { askAiTutor, type TutorChatMessage } from '../core/parsers/aiParser';

interface AiTutorPanelProps {
  question: Question;
  userAnswer?: UserAnswerPayload;
  aiConfig?: AiConfig;
}

export const AiTutorPanel: React.FC<AiTutorPanelProps> = ({
  question,
  userAnswer,
  aiConfig,
}) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<TutorChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState('');

  // Reset stateless chat whenever switching to another question
  useEffect(() => {
    setOpen(false);
    setMessages([]);
    setLoading(false);
    setError(null);
    setInput('');
  }, [question.id]);

  const aiReady = Boolean(
    aiConfig?.model.trim() &&
      aiConfig?.baseUrl.trim() &&
      (aiConfig.provider === 'ollama' ||
        aiConfig.provider === 'custom' ||
        aiConfig.apiKey.trim()),
  );

  const hasUserAnswer = Boolean(
    userAnswer?.selectedOptions?.length ||
      userAnswer?.blankInputs?.some((s) => s.trim()) ||
      userAnswer?.textInput?.trim() ||
      userAnswer?.journalGroups?.some((g) => g.lines.some((l) => l.subject.trim())),
  );

  const runInitialExplain = async () => {
    if (!aiConfig || !aiReady) {
      setOpen(true);
      return;
    }
    setOpen(true);
    setLoading(true);
    setError(null);
    setMessages([]);
    try {
      const reply = await askAiTutor(aiConfig, {
        question,
        userAnswer,
        history: [],
      });
      setMessages([{ role: 'assistant', content: reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 帮讲请求失败');
    } finally {
      setLoading(false);
    }
  };

  const handleFollowUp = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !aiConfig || !aiReady || loading) return;
    const prevHistory = messages;
    const nextHistory: TutorChatMessage[] = [
      ...prevHistory,
      { role: 'user', content: trimmed },
    ];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    setError(null);
    try {
      const reply = await askAiTutor(aiConfig, {
        question,
        userAnswer,
        history: prevHistory,
        followUpQuestion: trimmed,
      });
      setMessages([...nextHistory, { role: 'assistant', content: reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '追问失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  const quickChips = [
    '举个通俗例子',
    ...(hasUserAnswer ? ['为什么不选我的答案'] : []),
    '总结速记口诀',
    '分步骤再讲细一点',
  ];

  return (
    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            if (!open && messages.length === 0) {
              runInitialExplain();
            } else {
              setOpen((v) => !v);
            }
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-violet-50 text-violet-700 hover:bg-violet-100 dark:bg-violet-500/15 dark:text-violet-300 dark:hover:bg-violet-500/25 transition-colors cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          AI 帮讲
          {open && <ChevronUp className="w-4 h-4" />}
        </button>

        {open && aiReady && messages.length > 0 && (
          <button
            type="button"
            disabled={loading}
            onClick={runInitialExplain}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-violet-600 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" /> 重新生成
          </button>
        )}
      </div>

      {open && !aiReady && (
        <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>尚未配置 AI 接口（支持 DeepSeek、OpenAI、Gemini 或本地 Ollama）。</span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
          >
            <Settings className="w-3.5 h-3.5" /> 前往设置配置 AI
          </button>
        </div>
      )}

      {open && aiReady && (
        <div className="p-4 rounded-xl bg-violet-50/50 dark:bg-violet-500/5 border border-violet-200/80 dark:border-violet-500/25 space-y-3">
          {/* Messages */}
          <div className="space-y-2.5">
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={
                  msg.role === 'user'
                    ? 'ml-auto max-w-[85%] px-3.5 py-2 rounded-2xl rounded-tr-sm bg-violet-600 text-white text-xs sm:text-sm leading-relaxed whitespace-pre-wrap'
                    : 'mr-auto w-full px-3.5 py-3 rounded-2xl rounded-tl-sm bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 text-slate-800 dark:text-slate-200 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap'
                }
              >
                {msg.content}
              </div>
            ))}

            {loading && (
              <div className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 text-xs text-violet-600 dark:text-violet-300">
                <Loader2 className="w-4 h-4 animate-spin" />
                正在思考并组织讲解...
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="flex-1">{error}</span>
              </div>
            )}
          </div>

          {/* Quick follow-up chips */}
          {messages.length > 0 && !loading && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {quickChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleFollowUp(chip)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white dark:bg-slate-800 border border-violet-200 dark:border-violet-500/30 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-500/20 transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

          {/* Free-text follow-up input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleFollowUp(input);
            }}
            className="flex items-center gap-2 pt-1"
          >
            <input
              type="text"
              value={input}
              disabled={loading}
              onChange={(e) => setInput(e.target.value)}
              placeholder="继续追问这道题（例如：这步公式怎么推导的？）"
              className="flex-1 h-9 px-3 rounded-xl border border-violet-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm outline-none focus:border-violet-500 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="h-9 px-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white inline-flex items-center gap-1 text-xs font-semibold shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              发送
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
