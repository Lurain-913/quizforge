import React from 'react';
import { Plus, Trash2, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  type JournalEntryGroup,
  type JournalGroupGradeResult,
  type JournalLine,
  createId,
} from '../types/models';
import { computeGroupTotals } from '../core/grading';

export const COMMON_ACCOUNTING_SUBJECTS = [
  '库存现金',
  '银行存款',
  '其他货币资金',
  '交易性金融资产',
  '应收票据',
  '应收账款',
  '预付账款',
  '其他应收款',
  '坏账准备',
  '原材料',
  '在途物资',
  '库存商品',
  '生产成本',
  '制造费用',
  '合同资产',
  '固定资产',
  '累计折旧',
  '在建工程',
  '无形资产',
  '累计摊销',
  '短期借款',
  '应付票据',
  '应付账款',
  '预收账款',
  '合同负债',
  '应付职工薪酬',
  '应交税费',
  '应付股利',
  '其他应付款',
  '长期借款',
  '实收资本',
  '资本公积',
  '盈余公积',
  '本年利润',
  '利润分配',
  '主营业务收入',
  '其他业务收入',
  '营业外收入',
  '主营业务成本',
  '其他业务成本',
  '税金及附加',
  '销售费用',
  '管理费用',
  '财务费用',
  '所得税费用',
  '营业外支出',
  '投资收益',
  '公允价值变动损益',
  '信用减值损失',
  '资产减值损失',
];

const SUBJECT_DATALIST_ID = 'quizforge-accounting-subjects';

interface JournalEntryEditorProps {
  groups: JournalEntryGroup[];
  onChange: (groups: JournalEntryGroup[]) => void;
  readOnly?: boolean;
  allowMultipleGroups?: boolean;
  gradeResults?: JournalGroupGradeResult[];
  expectedGroups?: JournalEntryGroup[];
}

export const JournalEntryEditor: React.FC<JournalEntryEditorProps> = ({
  groups,
  onChange,
  readOnly = false,
  allowMultipleGroups = true,
  gradeResults,
  expectedGroups,
}) => {
  const ensureGroups: JournalEntryGroup[] =
    groups.length > 0
      ? groups
      : [
          {
            lines: [
              { id: createId('jl'), direction: 'debit' as const, subject: '', amount: 0 },
              { id: createId('jl'), direction: 'credit' as const, subject: '', amount: 0 },
            ],
          },
        ];

  const updateGroup = (gIdx: number, updater: (g: JournalEntryGroup) => JournalEntryGroup) => {
    const next = ensureGroups.map((g, i) => (i === gIdx ? updater(g) : g));
    onChange(next);
  };

  const updateLine = (
    gIdx: number,
    lIdx: number,
    patch: Partial<JournalLine>,
  ) => {
    updateGroup(gIdx, (g) => ({
      ...g,
      lines: g.lines.map((l, i) => (i === lIdx ? { ...l, ...patch } : l)),
    }));
  };

  const addLine = (gIdx: number, direction: 'debit' | 'credit') => {
    updateGroup(gIdx, (g) => ({
      ...g,
      lines: [...g.lines, { id: createId('jl'), direction, subject: '', amount: 0 }],
    }));
  };

  const removeLine = (gIdx: number, lIdx: number) => {
    updateGroup(gIdx, (g) => ({
      ...g,
      lines: g.lines.filter((_, i) => i !== lIdx),
    }));
  };

  const addGroup = () => {
    onChange([
      ...ensureGroups,
      {
        label: `分录 ${ensureGroups.length + 1}`,
        lines: [
          { id: createId('jl'), direction: 'debit', subject: '', amount: 0 },
          { id: createId('jl'), direction: 'credit', subject: '', amount: 0 },
        ],
      },
    ]);
  };

  const removeGroup = (gIdx: number) => {
    onChange(ensureGroups.filter((_, i) => i !== gIdx));
  };

  return (
    <div className="space-y-4">
      <datalist id={SUBJECT_DATALIST_ID}>
        {COMMON_ACCOUNTING_SUBJECTS.map((subj) => (
          <option key={subj} value={subj} />
        ))}
      </datalist>

      {ensureGroups.map((group, gIdx) => {
        const totals = computeGroupTotals(group.lines);
        const grade = gradeResults?.[gIdx];
        const expected = expectedGroups?.[gIdx];

        return (
          <div
            key={gIdx}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/60 overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70">
              {readOnly ? (
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {group.label || (ensureGroups.length > 1 ? `分录 ${gIdx + 1}` : '会计分录')}
                </span>
              ) : (
                <input
                  type="text"
                  value={group.label ?? ''}
                  onChange={(e) =>
                    updateGroup(gIdx, (g) => ({ ...g, label: e.target.value }))
                  }
                  placeholder={`分录 ${gIdx + 1} 说明（可选）`}
                  className="text-xs font-medium bg-transparent border-none outline-none text-slate-700 dark:text-slate-200 flex-1 placeholder:text-slate-400"
                />
              )}
              {!readOnly && allowMultipleGroups && ensureGroups.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeGroup(gIdx)}
                  className="text-xs text-rose-500 hover:text-rose-600 flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  移除组
                </button>
              )}
            </div>

            {/* Lines */}
            <div className="p-3 space-y-2">
              {group.lines.map((line, lIdx) => (
                <div
                  key={line.id}
                  className={`flex flex-col sm:flex-row sm:items-center gap-2 p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 ${
                    line.direction === 'credit' ? 'sm:pl-8' : ''
                  }`}
                >
                  {/* Direction pill */}
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      updateLine(gIdx, lIdx, {
                        direction: line.direction === 'debit' ? 'credit' : 'debit',
                      })
                    }
                    className={`w-12 h-8 rounded-lg text-xs font-bold shrink-0 transition-colors ${
                      line.direction === 'debit'
                        ? 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
                        : 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                    } ${readOnly ? 'cursor-default' : 'cursor-pointer hover:opacity-85'}`}
                    title={readOnly ? undefined : '点击切换借/贷'}
                  >
                    {line.direction === 'debit' ? '借' : '贷'}
                  </button>

                  {/* Subject */}
                  <input
                    type="text"
                    readOnly={readOnly}
                    list={SUBJECT_DATALIST_ID}
                    value={line.subject}
                    onChange={(e) =>
                      updateLine(gIdx, lIdx, { subject: e.target.value })
                    }
                    placeholder="会计科目（如：应收账款）"
                    className="flex-1 min-w-0 h-8 px-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 focus:border-indigo-500 outline-none"
                  />

                  {/* Sub-subject */}
                  <input
                    type="text"
                    readOnly={readOnly}
                    value={line.subSubject ?? ''}
                    onChange={(e) =>
                      updateLine(gIdx, lIdx, { subSubject: e.target.value })
                    }
                    placeholder="明细科目（可选）"
                    className="sm:w-40 h-8 px-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 focus:border-indigo-500 outline-none"
                  />

                  {/* Amount */}
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      readOnly={readOnly}
                      step="0.01"
                      min="0"
                      value={line.amount === 0 && !readOnly ? '' : line.amount}
                      onChange={(e) =>
                        updateLine(gIdx, lIdx, {
                          amount: e.target.value === '' ? 0 : Number(e.target.value),
                        })
                      }
                      placeholder="金额"
                      className="w-28 sm:w-32 h-8 px-2.5 text-sm text-right font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 focus:border-indigo-500 outline-none"
                    />
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => removeLine(gIdx, lIdx)}
                        disabled={group.lines.length <= 1}
                        className="p-1.5 text-slate-400 hover:text-rose-500 disabled:opacity-30"
                        title="删除行"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {!readOnly && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => addLine(gIdx, 'debit')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-sky-50 text-sky-700 hover:bg-sky-100 dark:bg-sky-500/15 dark:text-sky-300"
                  >
                    <Plus className="w-3.5 h-3.5" /> 添加借方行
                  </button>
                  <button
                    type="button"
                    onClick={() => addLine(gIdx, 'credit')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-300"
                  >
                    <Plus className="w-3.5 h-3.5" /> 添加贷方行
                  </button>
                </div>
              )}
            </div>

            {/* Balance bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-t border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800/50 text-xs">
              <div className="flex items-center gap-4 font-mono">
                <span className="text-sky-700 dark:text-sky-300">
                  借方合计：{totals.debitTotal.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="text-amber-700 dark:text-amber-300">
                  贷方合计：{totals.creditTotal.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
              {totals.isBalanced ? (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 借贷平衡
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" /> 借贷差额 {totals.diff.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              )}
            </div>

            {/* Per-line Grade Diff */}
            {grade && (
              <div className="p-3.5 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  批改对比（得分率 {Math.round(grade.scoreRatio * 100)}%）
                </div>
                <div className="space-y-1.5">
                  {grade.diffs.map((d, dIdx) => {
                    const line = d.userLine ?? d.expectedLine;
                    const badgeMap = {
                      correct: {
                        text: '正确',
                        cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
                      },
                      wrong_amount: {
                        text: '金额错误',
                        cls: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
                      },
                      wrong_direction: {
                        text: '方向错误',
                        cls: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
                      },
                      extra: {
                        text: '多写/不匹配',
                        cls: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
                      },
                      missing: {
                        text: '漏写',
                        cls: 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300',
                      },
                    };
                    const badge = badgeMap[d.status];
                    return (
                      <div
                        key={dIdx}
                        className="flex flex-wrap items-center gap-2 text-xs py-1 px-2 rounded-md bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70"
                      >
                        <span className={`px-1.5 py-0.5 rounded font-medium ${badge.cls}`}>
                          {badge.text}
                        </span>
                        {line && (
                          <span className="font-mono text-slate-800 dark:text-slate-200">
                            {line.direction === 'debit' ? '借：' : '贷：'}
                            {line.subject}
                            {line.subSubject ? `——${line.subSubject}` : ''}　
                            {line.amount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                          </span>
                        )}
                        {d.message && (
                          <span className="text-slate-500 dark:text-slate-400">
                            ({d.message})
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
                {expected && expected.lines.length > 0 && (
                  <div className="pt-2 mt-2 border-t border-dashed border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      标准分录参考：
                    </div>
                    <div className="space-y-0.5 font-mono text-xs text-emerald-700 dark:text-emerald-300">
                      {expected.lines.map((el) => (
                        <div key={el.id} className={el.direction === 'credit' ? 'pl-6' : ''}>
                          {el.direction === 'debit' ? '借：' : '贷：'}
                          {el.subject}
                          {el.subSubject ? `——${el.subSubject}` : ''}　
                          {el.amount.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {!readOnly && allowMultipleGroups && (
        <button
          type="button"
          onClick={addGroup}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-dashed border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-400 hover:text-indigo-600"
        >
          <Plus className="w-3.5 h-3.5" /> 添加复合分录组
        </button>
      )}
    </div>
  );
};
