import {
  type ChoiceOption,
  type JournalEntryGroup,
  type JournalLine,
  type ParsedQuestionDraft,
  type QuestionType,
  createId,
} from '../../types/models';
import { computeGroupTotals, splitSubjectAndSub } from '../grading';

const SECTION_TYPE_PATTERNS: Array<{ type: QuestionType; regex: RegExp }> = [
  { type: 'single_choice', regex: /单选|单项选择|判断|是非|true\s*or\s*false|single\s*choice/i },
  { type: 'multiple_choice', regex: /多选|多项选择|multiple\s*choice/i },
  { type: 'fill_blank', regex: /填空|fill[\s-]*in|blank/i },
  { type: 'accounting_entry', regex: /会计分录|分录题|编写分录|业务核算|业务题|账务处理/i },
  {
    type: 'short_answer',
    regex:
      /简答|问答|论述|分析题|材料分析|名词解释|计算题|编程题|综合题|关系代数|SQL|数据库设计|设计题|操作题|应用题|综合应用|short\s*answer/i,
  },
];

const ANSWER_SECTION_HEADER =
  /^(?:[一二三四五六七八九十\d]+[、.．]\s*)?(?:参考答案(?:与解析|及解析)?|答案与解析|答案及解析|标准答案|试题答案|answer\s*key)\s*[:：]?\s*$/i;

const SECTION_HEADER_LINE =
  /^(?:[一二三四五六七八九十]+[、.．\s]|第[一二三四五六七八九十\d]+[部分章节][\s、.．:]|\([一二三四五六七八九十]+\)|（[一二三四五六七八九十]+）)/;

const CHAPTER_HEADER_LINE = /^第[一二三四五六七八九十\d]+[章单元节]\s*.+/;

const PAPER_HEADER_REGEX =
  /^(?:模拟)?试卷\s*[（(]?\s*([一二三四五六七八九十\d]+)\s*[)）]?(?:\s*答案)?$/;

const NON_QUESTION_SECTION_HEADER =
  /^(?:#{1,3}\s*)?(?:[一二三四五六七八九十\d]+[、.．\s]\s*)?(?:使用说明|答题说明|考试说明|注意事项|总体概况|内容简介|前言|目录|答案速查|高频题?优先级?总览|考前.*口诀.*|.*口诀卡|附录[一二三四五六七八九十\d]*(?:[\s　].*)?|参考资料|后记|备考建议|易错点汇总)\s*$/;

const APPENDIX_HEADER_REGEX = /^(?:#{1,3}\s*)?附录[一二三四五六七八九十\d]*/;

const RESUME_BODY_HEADER = /^(?:逐题精讲|正文答案.*)$/;

const PRIMARY_QUESTION_START_REGEX =
  /^(?:第\s*(\d+)\s*题(?:[、.．:：｜|\s]+)|(\d+)\s*[、.．](?!\d)\s*|(\d+)\s*\)\s*)/;

const QUESTION_START_REGEX =
  /^(?:第\s*(\d+)\s*题(?:[、.．:：｜|\s]+)|(\d+)\s*[、.．](?!\d)\s*|(\d+)\s*\)\s*|（(\d+)）\s*|\((\d+)\)\s*)/;

const INLINE_ANSWER_REGEX =
  /^(?:【(?:参考答案|标准答案|正确答案|答案)】\s*[:：]?\s*|(?:参考答案|标准答案|正确答案|答案|answer)(?:[\s\u3000]*[:：][\s\u3000]*|[\s\u3000]+))(.*)$/i;

const COMBINED_MY_CORRECT_ANSWER_REGEX =
  /我的答案\s*[:：][\s\S]*?正确答案\s*[:：]\s*(.+)$/;

const STANDALONE_MY_ANSWER_REGEX = /^我的答案\s*[:：]/;

const ORIGINAL_NOTE_LINE_REGEX = /^（上行为原作答.*）$/;

const STANDALONE_REF_ANSWER_HEADER =
  /^参考答案(?:[（(][^）)]*[)）])?\s*(?:[:：].*)?$/;

const INLINE_EXPLANATION_REGEX =
  /^(?:【(?:答案解析|试题解析|解析|分析|详解|说明|考点提醒|错因提示)】\s*[:：]?\s*|(?:答案解析|试题解析|解析|分析|详解|说明|考点提醒|错因提示|explanation)\s*[:：]\s*)(.*)$/i;

const EXPLANATION_SUBHEADER_REGEX =
  /^(?:题干重点词汇|句意翻译|解析|解题关键|排除干扰|考点提醒|错因提示)(?:[\s\u3000]*[:：]?[\s\u3000]*(.*))?$/;

const INLINE_META_REGEX =
  /^【(?:知识点|难易程度|难度|考点|出处|来源|分值)】\s*[:：]?\s*(.*)$/i;

const ORIGINAL_STEM_ROW_REGEX = /^原题\s*(?:\/|[:：])\s*(.+)$/;

const TABLE_OPTION_ROW_REGEX = /^([A-F])\s*\|\s*([^|]+?)(?:\s*\|\s*(.+))?$/;

const JOURNAL_LINE_REGEX =
  /^(借|贷)\s*[:：]\s*([^\d]+?)\s*([\d,，]+(?:\.\d+)?)\s*(?:元)?$/;

const NUMBERED_BLANK_REGEX = /[_＿]{2,}\s*[（(]\s*\d+\s*[)）]\s*[_＿]{2,}/g;

const IMG_TOKEN_REGEX = /\[\[(QF_IMG_\d+)(?::(\d+))?\]\]/g;
const STANDALONE_IMG_LINE_REGEX = /^(?:\[\[QF_IMG_\d+(?::(\d+))?\]\]\s*)+$/;

const QA_STEM_REGEX = /^(?:>\s*)?(?:\*\*)?(?:题目|问题|问)(?:\*\*)?\s*[:：]\s*(.+)$/;
const QA_TITLE_LINE_REGEX = /^(?:#{1,4}\s*)?(?:第?\s*(\d{1,3})\s*(?:题|[、.．\s])\s*)(.+)$/;
const MNEMONIC_LINE_REGEX = /^(?:[-*•◦]\s*)?(?:\*\*)?(?:速记|记忆口诀|口诀)(?:\*\*)?\s*[:：]\s*(.+)$/;
const NON_QUESTION_TRAILER_REGEX =
  /^(?:#{1,3}\s*)?(?:考前.*口诀.*|.*口诀卡|总结|小结|复习建议|高频.*总览|目录|附录|参考资料|后记|备考建议|易错点汇总|注意事项)\s*$/;
const MD_HR_REGEX = /^[-*_]{3,}\s*$/;

const BIG_QUESTION_KEYWORDS = ['关系代数', 'SQL', '编程', '数据库设计', '存储过程'];

function extractSectionKeywords(text: string): string[] {
  const lower = text.toLowerCase();
  return BIG_QUESTION_KEYWORDS.filter((kw) => lower.includes(kw.toLowerCase()));
}

function normalizePaperScope(line: string): string | null {
  const m = PAPER_HEADER_REGEX.exec(line.trim());
  if (!m) return null;
  return `模拟试卷（${m[1]}）`;
}

function stripMdHeading(line: string): string {
  return line.replace(/^#{1,6}\s+/, '').trim();
}

function detectSectionType(line: string): QuestionType | null {
  for (const item of SECTION_TYPE_PATTERNS) {
    if (item.regex.test(line)) return item.type;
  }
  return null;
}

function cleanQuestionNumber(
  line: string,
  allowParenNumber = true,
): { num: string; rest: string } | null {
  const regex = allowParenNumber ? QUESTION_START_REGEX : PRIMARY_QUESTION_START_REGEX;
  const m = regex.exec(line);
  if (!m) return null;
  const num = m[1] || m[2] || m[3] || m[4] || m[5] || '';
  if (!num) return null;
  const rest = line.slice(m[0].length).trim();
  if (!rest) return null;
  return { num, rest };
}

function extractInlineAnswerFromStem(text: string): {
  cleaned: string;
  inlineAnswer?: string;
} {
  const choiceInParen = /[（(]\s*([A-Fa-f]{1,6})\s*[)）]/.exec(text);
  if (choiceInParen && choiceInParen[1]) {
    const cleaned = text.replace(choiceInParen[0], '（  ）');
    return { cleaned, inlineAnswer: choiceInParen[1].toUpperCase() };
  }
  return { cleaned: text };
}

function splitInlineOptions(line: string): ChoiceOption[] | null {
  const regex = /(?:^|[\s\t]+)([A-F])\s*([.．、)）:：])\s*/g;
  const matches: Array<{
    key: string;
    sep: string;
    start: number;
    contentStart: number;
  }> = [];
  let m: RegExpExecArray | null;
  while ((m = regex.exec(line)) !== null) {
    matches.push({
      key: m[1],
      sep: m[2],
      start: m.index,
      contentStart: m.index + m[0].length,
    });
  }
  if (matches.length === 0) return null;
  if (matches[0].start > 2) return null;

  // Keep only matches using the same delimiter style as the leading option
  // (avoids mistaking Chinese math lists like "A. 若 A、B 均可逆" for inline options).
  const firstSep = matches[0].sep;
  const normalizeSep = (s: string) =>
    s === '.' || s === '．' ? 'dot' : s === ')' || s === '）' ? 'paren' : s === ':' || s === '：' ? 'colon' : 'dunhao';
  const firstStyle = normalizeSep(firstSep);
  const filtered = matches.filter(
    (item, idx) => idx === 0 || normalizeSep(item.sep) === firstStyle,
  );

  // If still containing duplicate keys, treat the line as a single option starting at matches[0]
  const keys = filtered.map((x) => x.key);
  if (new Set(keys).size !== keys.length) {
    return [{ key: filtered[0].key, text: line.slice(filtered[0].contentStart).trim() }];
  }

  const options: ChoiceOption[] = [];
  for (let i = 0; i < filtered.length; i++) {
    const end = i + 1 < filtered.length ? filtered[i + 1].start : line.length;
    const text = line.slice(filtered[i].contentStart, end).trim();
    options.push({ key: filtered[i].key, text });
  }
  return options;
}

function normalizeAnswerLetters(raw: string): string[] {
  const stripped = raw
    .replace(/[（(][^）)]*[)）]/g, '')
    .replace(/[✘✓✗√].*$/, '')
    .trim();
  const letters = (stripped || raw).toUpperCase().match(/[A-F]/g);
  if (!letters) return [];
  return [...new Set(letters)].sort();
}

function parseJournalLineFromText(line: string): JournalLine | null {
  const cleaned = line
    .trim()
    .replace(/^[（(]?[借贷][)）]\s*/, (m) => (m.includes('借') ? '借：' : '贷：'));
  const m = JOURNAL_LINE_REGEX.exec(cleaned);
  if (!m) {
    const m2 = /^(借|贷)\s+([^\d]+?)\s+([\d,，]+(?:\.\d+)?)\s*(?:元)?$/.exec(line.trim());
    if (!m2) return null;
    const direction = m2[1] === '借' ? 'debit' : 'credit';
    const { subject, subSubject } = splitSubjectAndSub(m2[2].trim());
    const amount = Number(m2[3].replace(/[,，]/g, ''));
    if (!subject || !Number.isFinite(amount)) return null;
    return { id: createId('jl'), direction, subject, subSubject, amount };
  }
  const direction = m[1] === '借' ? 'debit' : 'credit';
  const { subject, subSubject } = splitSubjectAndSub(m[2].trim());
  const amount = Number(m[3].replace(/[,，]/g, ''));
  if (!subject || !Number.isFinite(amount)) return null;
  return { id: createId('jl'), direction, subject, subSubject, amount };
}

function looksLikeCodeBlock(stem: string): boolean {
  return /<template>|<script\b|<\/div>|=>|\bfunction\s+\w*\s*\(|\bconst\s+\w+\s*=|\blet\s+\w+\s*=|\bvar\s+\w+\s*=/.test(
    stem,
  );
}

function normalizeBlanksInStem(stem: string): string {
  const hasNumbered = /[_＿]{2,}\s*[（(]\s*\d+\s*[)）]\s*[_＿]{2,}/.test(stem);
  let out = stem.replace(NUMBERED_BLANK_REGEX, '{{blank}}');
  out = out.replace(/_{2,}/g, '{{blank}}').replace(/＿{2,}/g, '{{blank}}');
  if (!hasNumbered && !looksLikeCodeBlock(stem)) {
    out = out.replace(/（\s*）/g, '{{blank}}').replace(/\(\s*\)/g, '{{blank}}');
  }
  return out;
}

function parseNumberedBlanksAnswer(raw: string): string[] | null {
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;
  const items: string[] = [];
  for (const line of lines) {
    const m = /^[（(]\s*\d+\s*[)）]\s*(.+)$/.exec(line);
    if (!m) return null;
    let ans = m[1].trim();
    const altMatch = /[（(]\s*或\s*([^）)]+?)\s*[)）]\s*$/.exec(ans);
    if (altMatch && altMatch[1]) {
      const mainPart = ans.slice(0, altMatch.index).trim();
      const altPart = altMatch[1].trim();
      ans = mainPart && altPart ? `${mainPart}|${altPart}` : ans;
    }
    items.push(ans);
  }
  return items.length >= 2 ? items : null;
}

function parseBlanksAnswer(raw: string): string[] {
  const numbered = parseNumberedBlanksAnswer(raw);
  if (numbered) return numbered;
  return raw
    .split(/[;；\n]+|(?:\s{2,})/)
    .map((s) => s.replace(/^\(?\d+\)?[.、\s]*/, '').trim())
    .filter(Boolean);
}

function extractAndStripImages(
  draft: ParsedQuestionDraft,
  imageMap?: Record<string, string>,
): void {
  const standaloneImages: string[] = [...(draft.images ?? [])];
  const seenStandalone = new Set<string>(standaloneImages);
  const inlineImages: Record<string, string> = { ...(draft.inlineImages ?? {}) };
  const qfKeyToLocalId = new Map<string, string>();
  let localCounter = Object.keys(inlineImages).length;

  const lookup = (qfKey: string): string | undefined => imageMap?.[`[[${qfKey}]]`];

  const getLocalId = (qfKey: string): string | null => {
    const dataUrl = lookup(qfKey);
    if (!dataUrl) return null;
    const existing = qfKeyToLocalId.get(qfKey);
    if (existing) return existing;
    const id = `i${localCounter++}`;
    qfKeyToLocalId.set(qfKey, id);
    inlineImages[id] = dataUrl;
    return id;
  };

  const bindInline = (text?: string): string | undefined => {
    if (!text) return text;
    return text.replace(IMG_TOKEN_REGEX, (_full, qfKey: string, h?: string) => {
      const id = getLocalId(qfKey);
      if (!id) return '';
      return h ? `[[IMG:${id}:${h}]]` : `[[IMG:${id}]]`;
    });
  };

  // For stem: standalone image-only lines with no height or height >= 100 become gallery figures
  if (draft.stem) {
    const keptLines: string[] = [];
    for (const line of draft.stem.split('\n')) {
      const trimmed = line.trim();
      if (STANDALONE_IMG_LINE_REGEX.test(trimmed)) {
        const matches = [...trimmed.matchAll(/\[\[(QF_IMG_\d+)(?::(\d+))?\]\]/g)];
        const isLargeStandalone = matches.every((m) => !m[2] || Number(m[2]) >= 100);
        if (isLargeStandalone) {
          for (const m of matches) {
            const url = lookup(m[1]);
            if (url && !seenStandalone.has(url)) {
              seenStandalone.add(url);
              standaloneImages.push(url);
            }
          }
          continue;
        }
      }
      keptLines.push(bindInline(line) ?? '');
    }
    draft.stem = keptLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // Options: keep images inside each option!
  if (draft.options) {
    draft.options = draft.options.map((opt) => ({
      ...opt,
      text: (bindInline(opt.text) ?? '').trim(),
    }));
  }

  // Answers & explanations: keep formulas in place, never leak into draft.images
  draft.referenceAnswer = bindInline(draft.referenceAnswer)?.trim();
  draft.explanation = bindInline(draft.explanation)?.trim();

  if (standaloneImages.length > 0) {
    draft.images = standaloneImages;
  }
  if (Object.keys(inlineImages).length > 0) {
    draft.inlineImages = inlineImages;
  }
}

function appendExplanation(draft: ParsedQuestionDraft, text: string): void {
  const t = text.trim();
  if (!t) return;
  draft.explanation = draft.explanation ? `${draft.explanation}\n${t}` : t;
}

function parseQaHandbook(
  allLines: string[],
  options?: { defaultChapter?: string; imageMap?: Record<string, string> },
): {
  drafts: ParsedQuestionDraft[];
  answerSectionFound: boolean;
  skippedSections: string[];
} {
  const stemMatches: Array<{ idx: number; stem: string }> = [];
  for (let i = 0; i < allLines.length; i++) {
    const trimmed = allLines[i].trim();
    const m = QA_STEM_REGEX.exec(trimmed);
    if (m && m[1]?.trim()) {
      stemMatches.push({ idx: i, stem: m[1].trim() });
    }
  }

  const cardInfos = stemMatches.map((entry, cardIdx) => {
    let titleIdx: number | null = null;
    let numberLabel = String(cardIdx + 1);
    let chapterTitle = options?.defaultChapter?.trim() || '默认章节';

    for (let j = entry.idx - 1; j >= 0; j--) {
      const t = allLines[j].trim();
      if (!t || MD_HR_REGEX.test(t)) continue;
      const numTitle = QA_TITLE_LINE_REGEX.exec(t);
      if (numTitle && t.length < 80 && !/^[-*•◦]/.test(t) && !QA_STEM_REGEX.test(t)) {
        titleIdx = j;
        numberLabel = numTitle[1].replace(/^0+(?=\d)/, '') || numTitle[1];
        chapterTitle = stripMdHeading(t);
      } else if (/^#{2,4}\s+.+/.test(t) && t.length < 80) {
        titleIdx = j;
        chapterTitle = stripMdHeading(t);
      }
      break;
    }

    return {
      stemIdx: entry.idx,
      stem: entry.stem,
      titleIdx,
      numberLabel,
      chapterTitle,
    };
  });

  const skippedSections: string[] = [];
  const firstBoundary = cardInfos[0].titleIdx ?? cardInfos[0].stemIdx;
  const hasIntroContent = allLines
    .slice(0, firstBoundary)
    .some((l) => l.trim().length > 0 && !MD_HR_REGEX.test(l.trim()));
  if (hasIntroContent) {
    skippedSections.push('前言/总览区');
  }

  const drafts: ParsedQuestionDraft[] = [];

  for (let i = 0; i < cardInfos.length; i++) {
    const card = cardInfos[i];
    const nextCard = cardInfos[i + 1];
    const endIdx = nextCard
      ? (nextCard.titleIdx ?? nextCard.stemIdx)
      : allLines.length;
    const isLast = i === cardInfos.length - 1;

    const answerLines: string[] = [];
    const mnemonicLines: string[] = [];
    const snippetLines: string[] = [
      ...(card.titleIdx !== null ? [allLines[card.titleIdx].trim()] : []),
      allLines[card.stemIdx].trim(),
    ];

    for (let j = card.stemIdx + 1; j < endIdx; j++) {
      const trimmed = allLines[j].trim();
      if (!trimmed || MD_HR_REGEX.test(trimmed)) continue;

      if (
        NON_QUESTION_TRAILER_REGEX.test(trimmed) ||
        (isLast && answerLines.length > 0 && /^#{1,2}\s+.+/.test(trimmed))
      ) {
        skippedSections.push(stripMdHeading(trimmed));
        break;
      }

      snippetLines.push(trimmed);
      const mnemonicMatch = MNEMONIC_LINE_REGEX.exec(trimmed);
      if (mnemonicMatch && mnemonicMatch[1]?.trim()) {
        mnemonicLines.push(`速记：${mnemonicMatch[1].trim()}`);
      } else {
        answerLines.push(trimmed);
      }
    }

    const draft: ParsedQuestionDraft = {
      tempId: createId('draft'),
      numberLabel: card.numberLabel,
      type: 'short_answer',
      chapter: card.chapterTitle,
      stem: card.stem,
      referenceAnswer: answerLines.join('\n').trim() || undefined,
      explanation: mnemonicLines.join('\n').trim() || undefined,
      sourceSnippet: snippetLines.join('\n').slice(0, 600),
      warnings: [],
      parseMethod: 'local_rule',
    };

    extractAndStripImages(draft, options?.imageMap);
    draft.warnings = validateDraftWarnings(draft);
    drafts.push(draft);
  }

  return { drafts, answerSectionFound: false, skippedSections };
}

interface ParsedAnswerEntry {
  paperScope?: string;
  sectionType?: QuestionType;
  sectionKeywords?: string[];
  number?: string;
  answer: string;
  explanation?: string;
  journalLines?: JournalLine[];
}

function parseAnswerSection(lines: string[]): ParsedAnswerEntry[] {
  const entries: ParsedAnswerEntry[] = [];
  let currentPaper: string | undefined;
  let currentType: QuestionType | undefined;
  let current: ParsedAnswerEntry | null = null;
  let readingMode: 'answer' | 'explanation' = 'answer';
  let pendingGridNumbers: string[] | null = null;

  const flush = () => {
    if (current) {
      entries.push(current);
      current = null;
      readingMode = 'answer';
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Multi-paper scope header: "模拟试卷（一）答案"
    const paperScope = normalizePaperScope(line);
    if (paperScope) {
      flush();
      currentPaper = paperScope;
      currentType = undefined;
      pendingGridNumbers = null;
      continue;
    }

    // Tabular quick-lookup answer grid: row of numbers followed by row of letters
    if (line.includes('|')) {
      const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
      const numCells = cells.filter((c) => /^\d{1,3}$/.test(c));
      const letterCells = cells.filter((c) => /^[A-Fa-f]{1,4}$/.test(c));
      if (numCells.length >= 3 && numCells.length >= cells.length - 1) {
        pendingGridNumbers = numCells;
        continue;
      }
      if (pendingGridNumbers && letterCells.length >= Math.min(3, pendingGridNumbers.length)) {
        const startOffset = /^答案$/i.test(cells[0]) ? 1 : 0;
        const vals = cells.slice(startOffset);
        for (let k = 0; k < Math.min(pendingGridNumbers.length, vals.length); k++) {
          if (/^[A-Fa-f]{1,4}$/.test(vals[k])) {
            entries.push({
              paperScope: currentPaper,
              sectionType: currentType ?? 'single_choice',
              number: pendingGridNumbers[k],
              answer: vals[k].toUpperCase(),
            });
          }
        }
        pendingGridNumbers = null;
        continue;
      }
    }

    // Section header like "三、简答题参考答案" / "四、关系代数与 SQL 语句参考答案"
    if (SECTION_HEADER_LINE.test(line) && line.length < 45) {
      const detected = detectSectionType(line);
      if (detected || /答案|解析|速查/.test(line)) {
        flush();
        currentType = detected ?? currentType;
        const kws = extractSectionKeywords(line);
        pendingGridNumbers = null;
        if (kws.length > 0) {
          current = {
            paperScope: currentPaper,
            sectionType: currentType ?? 'short_answer',
            sectionKeywords: kws,
            answer: '',
          };
          readingMode = 'answer';
        }
        continue;
      }
    }

    // Skip single-line meta subtitles under paper headers
    if (/共\s*\d+\s*题/.test(line) && /满分/.test(line)) continue;

    // Compact answer pairs: "1.A  2.B  3.AC"
    const compactPairs = line.match(
      /(?:^|\s)(\d{1,3})\s*[.．、:：]\s*([A-Fa-f]{1,6})(?=\s|$|[,，;；])/g,
    );
    if (compactPairs && compactPairs.length >= 2) {
      flush();
      for (const pair of compactPairs) {
        const pm = /(\d{1,3})\s*[.．、:：]\s*([A-Fa-f]{1,6})/.exec(pair.trim());
        if (pm) {
          entries.push({
            paperScope: currentPaper,
            sectionType: currentType,
            number: pm[1],
            answer: pm[2].toUpperCase(),
          });
        }
      }
      continue;
    }

    // Numbered answer entry: "1. 正确答案：C" or "21. 参考答案" or "1. A 解析：..."
    const qStart = cleanQuestionNumber(line, false);
    if (qStart && !/^[借贷]/.test(line)) {
      const isChoiceAnswerLine =
        /^(?:正确答案|答案)\s*[:：]/.test(qStart.rest) ||
        /^[A-Fa-f]{1,6}(?:\s|$|【|解析)/.test(qStart.rest);
      const isRefAnswerHeader = /^参考答案\s*[:：]?\s*$/.test(qStart.rest);
      const isInsideUnnumberedBigQ = Boolean(
        current && current.sectionKeywords?.length && !current.number,
      );

      if (!isInsideUnnumberedBigQ || isChoiceAnswerLine || isRefAnswerHeader) {
        flush();
        let ansPart = qStart.rest;
        let expPart: string | undefined;

        if (isRefAnswerHeader) {
          ansPart = '';
        } else {
          const ansPrefixMatch = /^(?:正确答案|参考答案|标准答案|答案)\s*[:：]\s*(.+)$/.exec(
            ansPart,
          );
          if (ansPrefixMatch) {
            ansPart = ansPrefixMatch[1].trim();
          }
          const expIdx = ansPart.search(
            /(?:【(?:解析|分析|答案解析)】\s*[:：]?|(?:解析|分析|答案解析)\s*[:：])/,
          );
          if (expIdx >= 0) {
            expPart = ansPart
              .slice(expIdx)
              .replace(
                /^(?:【(?:解析|分析|答案解析)】\s*[:：]?|(?:解析|分析|答案解析)\s*[:：])\s*/,
                '',
              )
              .trim();
            ansPart = ansPart.slice(0, expIdx).trim();
          }
        }

        const jl = parseJournalLineFromText(ansPart);
        current = {
          paperScope: currentPaper,
          sectionType: currentType,
          number: qStart.num,
          answer: jl ? '' : ansPart,
          explanation: expPart,
          journalLines: jl ? [jl] : undefined,
        };
        readingMode = expPart ? 'explanation' : 'answer';
        continue;
      }
    }

    if (current) {
      const expMatch = INLINE_EXPLANATION_REGEX.exec(line);
      if (expMatch) {
        current.explanation = current.explanation
          ? `${current.explanation}\n${expMatch[1].trim()}`
          : expMatch[1].trim();
        readingMode = 'explanation';
        continue;
      }

      const jl = parseJournalLineFromText(line);
      if (jl && readingMode === 'answer') {
        current.journalLines = [...(current.journalLines ?? []), jl];
        continue;
      }

      // If this entry is a single-letter choice answer (e.g. "1. 正确答案：C") followed by the repeated stem line, skip duplicating the stem
      if (
        readingMode === 'answer' &&
        current.number &&
        /^[A-F]{1,6}$/i.test(current.answer.trim()) &&
        line.length > 8
      ) {
        continue;
      }

      if (readingMode === 'explanation') {
        current.explanation = `${current.explanation ?? ''}\n${line}`.trim();
      } else {
        current.answer = `${current.answer}\n${line}`.trim();
      }
    }
  }

  flush();
  return entries;
}

function applyAnswerToDraft(draft: ParsedQuestionDraft, entry: ParsedAnswerEntry): void {
  const ansText = entry.answer.trim();
  if (entry.journalLines && entry.journalLines.length > 0) {
    draft.type = 'accounting_entry';
    draft.journalGroups = [{ lines: entry.journalLines }];
  } else if (draft.type === 'single_choice' || draft.type === 'multiple_choice') {
    const letters = normalizeAnswerLetters(ansText);
    if (letters.length > 0) {
      draft.correctOptions = letters;
      if (letters.length > 1) draft.type = 'multiple_choice';
    } else if (ansText) {
      draft.referenceAnswer = ansText;
    }
  } else if (draft.type === 'fill_blank') {
    const blanks = parseBlanksAnswer(ansText);
    if (blanks.length > 0) draft.blanks = blanks;
    draft.stem = normalizeBlanksInStem(draft.stem);
  } else if (draft.type === 'accounting_entry') {
    const jLines: JournalLine[] = [];
    for (const ln of ansText.split('\n')) {
      const jl = parseJournalLineFromText(ln);
      if (jl) jLines.push(jl);
    }
    if (jLines.length > 0) {
      draft.journalGroups = [{ lines: jLines }];
    } else if (ansText) {
      const numbered = parseNumberedBlanksAnswer(ansText);
      if (numbered && /[_＿]{2,}/.test(draft.stem)) {
        draft.type = 'fill_blank';
        draft.stem = normalizeBlanksInStem(draft.stem);
        draft.blanks = numbered;
      } else {
        draft.type = 'short_answer';
        draft.referenceAnswer = ansText;
      }
    }
  } else {
    if (ansText) draft.referenceAnswer = ansText;
  }

  if (entry.explanation) {
    appendExplanation(draft, entry.explanation);
  }
}

export function validateDraftWarnings(draft: ParsedQuestionDraft): string[] {
  const warnings: string[] = [];
  if (!draft.stem.trim()) warnings.push('题干为空');

  if (draft.type === 'single_choice' || draft.type === 'multiple_choice') {
    if (!draft.options || draft.options.length < 2) {
      warnings.push('选项不足 2 个');
    }
    if (!draft.correctOptions || draft.correctOptions.length === 0) {
      warnings.push('缺少参考答案');
    }
    if (draft.type === 'single_choice' && (draft.correctOptions?.length ?? 0) > 1) {
      warnings.push('单选题包含多个答案，建议改为多选题');
    }
  } else if (draft.type === 'fill_blank') {
    const blankMarkers = (draft.stem.match(/\{\{blank\}\}/g) ?? []).length;
    if (!draft.blanks || draft.blanks.length === 0) {
      warnings.push('缺少填空答案');
    } else if (blankMarkers > 0 && blankMarkers !== draft.blanks.length) {
      warnings.push(`空位数量(${blankMarkers})与答案数量(${draft.blanks.length})不一致`);
    }
  } else if (draft.type === 'short_answer') {
    if (!draft.referenceAnswer?.trim()) {
      warnings.push('缺少参考答案');
    }
  } else if (draft.type === 'accounting_entry') {
    if (!draft.journalGroups || draft.journalGroups.length === 0) {
      warnings.push('缺少标准分录');
    } else {
      for (let i = 0; i < draft.journalGroups.length; i++) {
        const g = draft.journalGroups[i];
        if (!g.lines || g.lines.length === 0) {
          warnings.push(`第 ${i + 1} 组分录为空`);
          continue;
        }
        const totals = computeGroupTotals(g.lines);
        if (!totals.isBalanced) {
          warnings.push(
            `借贷不平衡（借方 ${totals.debitTotal} / 贷方 ${totals.creditTotal}）`,
          );
        }
      }
    }
  }

  return warnings;
}

export function isLikelyAnswerOnlyDocument(
  rawText: string,
  drafts: ParsedQuestionDraft[],
): boolean {
  const headerSlice = rawText.slice(0, 400);
  const looksLikeAnswerTitle =
    /答案卷|答案与解析|答案速查|参考答案/.test(headerSlice) &&
    !/题目版|练习截图整理/.test(headerSlice);
  if (!looksLikeAnswerTitle) return false;
  if (drafts.length === 0) return true;

  const missingOptionCount = drafts.filter(
    (d) =>
      (d.type === 'single_choice' || d.type === 'multiple_choice') &&
      (!d.options || d.options.length < 2),
  ).length;
  const answerHeaderStemCount = drafts.filter((d) =>
    /^(?:正确答案|参考答案)\s*[:：]?/.test(d.stem.trim()),
  ).length;

  return (
    missingOptionCount >= Math.ceil(drafts.length * 0.4) ||
    answerHeaderStemCount >= Math.ceil(drafts.length * 0.4)
  );
}

export function parseQuestionsByRules(
  rawText: string,
  options?: { defaultChapter?: string; imageMap?: Record<string, string> },
): {
  drafts: ParsedQuestionDraft[];
  answerSectionFound: boolean;
  skippedSections: string[];
} {
  const allLines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd());

  // Detect Q&A study handbook format (multiple "题目：..." / "> **题目**：..." cards)
  const qaStemCount = allLines.filter((l) => QA_STEM_REGEX.test(l.trim())).length;
  if (qaStemCount >= 2) {
    return parseQaHandbook(allLines, options);
  }

  // Split off end-of-document answer key section if present.
  // Do NOT split on a standalone "参考答案" line inside an inline short-answer question
  // (e.g., preceded by "我的答案：" / "正确答案：" or followed by "（1）..." sub-points).
  let bodyLines = allLines;
  let answerLines: string[] = [];
  for (let i = 0; i < allLines.length; i++) {
    const trimmed = allLines[i].trim();
    if (i > 2 && ANSWER_SECTION_HEADER.test(trimmed)) {
      const prev1 = (allLines[i - 1] ?? '').trim();
      const prev2 = (allLines[i - 2] ?? '').trim();
      const isInlineQuestionAnswer =
        STANDALONE_REF_ANSWER_HEADER.test(trimmed) &&
        (COMBINED_MY_CORRECT_ANSWER_REGEX.test(prev1) ||
          STANDALONE_MY_ANSWER_REGEX.test(prev1) ||
          ORIGINAL_NOTE_LINE_REGEX.test(prev1) ||
          /^(?:正确答案|答案)\s*[:：]/.test(prev1) ||
          ORIGINAL_NOTE_LINE_REGEX.test(prev2) ||
          /^(?:正确答案|答案)\s*[:：]/.test(prev2));
      if (!isInlineQuestionAnswer) {
        bodyLines = allLines.slice(0, i);
        answerLines = allLines.slice(i + 1);
        break;
      }
    }
  }

  // Detect whether the document uses primary top-level numbering (1. / 1、 / 第1题)
  let primaryNumberCount = 0;
  for (const raw of bodyLines) {
    if (PRIMARY_QUESTION_START_REGEX.test(raw.trim())) {
      primaryNumberCount += 1;
    }
  }
  const allowParenAsQuestion = primaryNumberCount === 0;

  const drafts: ParsedQuestionDraft[] = [];
  const skippedSections: string[] = [];
  let inNonQuestionSection = false;
  let inAppendixSection = false;
  let currentPaperScope: string | undefined;
  let currentChapter = options?.defaultChapter?.trim() || '默认章节';
  let currentSectionType: QuestionType | null = null;
  let currentSectionLabel = '';
  let currentDraft: ParsedQuestionDraft | null = null;
  let readingMode: 'stem' | 'answer' | 'explanation' | 'meta' | 'journal' = 'stem';
  let rawLinesBuffer: string[] = [];

  const finalizeDraft = () => {
    if (!currentDraft) return;
    currentDraft.sourceSnippet = rawLinesBuffer.join('\n').slice(0, 600);

    // Finalize inline images after answer pairing in case answer key contained formulas
    extractAndStripImages(currentDraft, options?.imageMap);

    // Infer type if still unset
    if (!currentSectionType) {
      if (currentDraft.journalGroups && currentDraft.journalGroups.length > 0) {
        currentDraft.type = 'accounting_entry';
      } else if (currentDraft.options && currentDraft.options.length >= 2) {
        currentDraft.type =
          (currentDraft.correctOptions?.length ?? 0) > 1
            ? 'multiple_choice'
            : 'single_choice';
      } else if (
        /_{2,}|＿{2,}|\{\{blank\}\}/.test(currentDraft.stem) &&
        (!currentDraft.options || currentDraft.options.length === 0)
      ) {
        currentDraft.type = 'fill_blank';
      }
    }

    // Reconcile mislabeled accounting_entry sections (e.g. Chaoxing frontend code blanks)
    if (
      currentDraft.type === 'accounting_entry' &&
      (!currentDraft.journalGroups || currentDraft.journalGroups.length === 0)
    ) {
      const hasBlankPattern =
        /[_＿]{2,}\s*[（(]\s*\d+\s*[)）]\s*[_＿]{2,}/.test(currentDraft.stem) ||
        /[_＿]{3,}/.test(currentDraft.stem);
      const numberedAns = currentDraft.referenceAnswer
        ? parseNumberedBlanksAnswer(currentDraft.referenceAnswer)
        : null;
      if (hasBlankPattern && numberedAns) {
        currentDraft.type = 'fill_blank';
        currentDraft.stem = normalizeBlanksInStem(currentDraft.stem);
        currentDraft.blanks = numberedAns;
        currentDraft.referenceAnswer = undefined;
      } else if (currentDraft.referenceAnswer?.trim()) {
        currentDraft.type = 'short_answer';
      }
    }

    if (currentDraft.type === 'fill_blank') {
      currentDraft.stem = normalizeBlanksInStem(currentDraft.stem);
      if (!currentDraft.blanks && currentDraft.referenceAnswer) {
        currentDraft.blanks = parseBlanksAnswer(currentDraft.referenceAnswer);
        currentDraft.referenceAnswer = undefined;
      }
    }

    if (
      currentDraft.type === 'single_choice' &&
      (!currentDraft.options || currentDraft.options.length === 0) &&
      currentDraft.referenceAnswer
    ) {
      const ans = currentDraft.referenceAnswer.trim();
      if (/^(对|正确|√|true|T)$/i.test(ans)) {
        currentDraft.options = [
          { key: 'A', text: '对' },
          { key: 'B', text: '错' },
        ];
        currentDraft.correctOptions = ['A'];
        currentDraft.referenceAnswer = undefined;
      } else if (/^(错|错误|×|false|F)$/i.test(ans)) {
        currentDraft.options = [
          { key: 'A', text: '对' },
          { key: 'B', text: '错' },
        ];
        currentDraft.correctOptions = ['B'];
        currentDraft.referenceAnswer = undefined;
      }
    }

    if (
      (currentDraft.type === 'single_choice' ||
        currentDraft.type === 'multiple_choice') &&
      !currentDraft.correctOptions
    ) {
      const extracted = extractInlineAnswerFromStem(currentDraft.stem);
      if (extracted.inlineAnswer) {
        currentDraft.stem = extracted.cleaned;
        currentDraft.correctOptions = normalizeAnswerLetters(extracted.inlineAnswer);
        if (currentDraft.correctOptions.length > 1) {
          currentDraft.type = 'multiple_choice';
        }
      }
    }

    currentDraft.warnings = validateDraftWarnings(currentDraft);
    drafts.push(currentDraft);
    currentDraft = null;
    rawLinesBuffer = [];
    readingMode = 'stem';
  };

  for (const raw of bodyLines) {
    const line = raw.trim();
    if (!line) continue;

    // Detect non-question section headers (使用说明 / 答案速查 / 总体概况 / 附录一...)
    // Do not treat an appendix sentence inside explanation (e.g. "附录一整理...") as a header
    if (
      line.length < 40 &&
      NON_QUESTION_SECTION_HEADER.test(line) &&
      !line.endsWith('。')
    ) {
      finalizeDraft();
      inNonQuestionSection = true;
      if (APPENDIX_HEADER_REGEX.test(line)) {
        inAppendixSection = true;
      }
      skippedSections.push(stripMdHeading(line));
      continue;
    }

    // Detect multi-paper scope headers (模拟试卷（一） / 模拟试卷（二）)
    const paperScope = normalizePaperScope(line);
    if (paperScope && line.length < 30) {
      finalizeDraft();
      inNonQuestionSection = false;
      inAppendixSection = false;
      currentPaperScope = paperScope;
      currentChapter = paperScope;
      currentSectionType = null;
      currentSectionLabel = '';
      continue;
    }

    // Detect resume headers inside/after non-question sections
    if (RESUME_BODY_HEADER.test(line)) {
      finalizeDraft();
      inNonQuestionSection = false;
      inAppendixSection = false;
      continue;
    }

    // Detect chapter header
    if (
      CHAPTER_HEADER_LINE.test(line) &&
      line.length < 60 &&
      !cleanQuestionNumber(line, false)
    ) {
      finalizeDraft();
      inNonQuestionSection = false;
      inAppendixSection = false;
      currentChapter = line;
      continue;
    }

    // Detect section type header
    if (SECTION_HEADER_LINE.test(line) && line.length < 65 && !inAppendixSection) {
      const detected = detectSectionType(line);
      if (detected) {
        finalizeDraft();
        inNonQuestionSection = false;
        currentSectionType = detected;
        currentSectionLabel = line;
        continue;
      }
    }

    if (inNonQuestionSection) {
      // Allow "第 1 题" (not inside an appendix table) to resume body parsing directly
      if (!inAppendixSection && /^第\s*1\s*题(?:[｜|\s]|$)/.test(line) && !line.includes('|')) {
        inNonQuestionSection = false;
      } else {
        continue;
      }
    }

    // Detect new question start
    const qStart = cleanQuestionNumber(line, allowParenAsQuestion);
    if (qStart && !/^[借贷]/.test(line) && !INLINE_ANSWER_REGEX.test(line)) {
      // Guard against numbered sub-items inside SQL / programming / database-design questions
      const isBigQuestionSubItem =
        currentDraft !== null &&
        currentSectionType === 'short_answer' &&
        extractSectionKeywords(currentSectionLabel).length > 0 &&
        !/[（(](?:单选题|多选题|判断题|简答题|填空题|分录题|计算题|编程题|数据库设计题|关系代数)/.test(
          qStart.rest,
        );

      const isShortAnswerSubPoint =
        currentDraft !== null &&
        (readingMode === 'answer' ||
          readingMode === 'explanation' ||
          readingMode === 'meta') &&
        (currentDraft.type === 'short_answer' ||
          currentDraft.type === 'accounting_entry') &&
        qStart.rest.length < 40 &&
        !qStart.rest.includes('？') &&
        !qStart.rest.includes('?') &&
        !qStart.rest.includes('（') &&
        !qStart.rest.includes('(');

      if (!isBigQuestionSubItem && !isShortAnswerSubPoint) {
        finalizeDraft();
        currentDraft = {
          tempId: createId('draft'),
          numberLabel: qStart.num,
          type: currentSectionType ?? 'short_answer',
          chapter: currentChapter,
          stem: qStart.rest,
          paperScope: currentPaperScope,
          sectionTitle: currentSectionLabel || undefined,
          warnings: [],
          parseMethod: 'local_rule',
        };
        rawLinesBuffer = [line];
        readingMode = 'stem';
        continue;
      }
    }

    if (!currentDraft) {
      const maybeType = detectSectionType(line);
      if (maybeType && line.length < 25) {
        currentSectionType = maybeType;
      }
      continue;
    }

    rawLinesBuffer.push(line);

    // Ignore helper notes / standalone user attempt lines
    if (STANDALONE_MY_ANSWER_REGEX.test(line) && !COMBINED_MY_CORRECT_ANSWER_REGEX.test(line)) {
      continue;
    }
    if (ORIGINAL_NOTE_LINE_REGEX.test(line)) {
      continue;
    }

    // Combined "我的答案：B  正确答案：D  ✘ 此题为错题"
    const myCorrectMatch = COMBINED_MY_CORRECT_ANSWER_REGEX.exec(line);
    if (myCorrectMatch) {
      const rawAns = myCorrectMatch[1].replace(/[✘✓✗√].*$/, '').trim();
      if (
        currentDraft.type === 'single_choice' ||
        currentDraft.type === 'multiple_choice' ||
        (currentDraft.options && currentDraft.options.length >= 2)
      ) {
        const letters = rawAns
          .replace(/[（(][^）)]*[)）]/g, '')
          .trim()
          .toUpperCase();
        if (/^[A-F]{1,6}$/.test(letters)) {
          currentDraft.correctOptions = [...new Set(letters.split(''))].sort();
          if (currentDraft.correctOptions.length > 1) {
            currentDraft.type = 'multiple_choice';
          }
        }
      } else if (rawAns) {
        currentDraft.referenceAnswer = rawAns;
      }
      readingMode = 'answer';
      continue;
    }

    // Standalone "参考答案" or "参考答案（1）：E-R 图结构" line
    if (STANDALONE_REF_ANSWER_HEADER.test(line)) {
      const colonIdx = line.search(/[:：]/);
      if (colonIdx >= 0) {
        const after = line.slice(colonIdx + 1).trim();
        if (after) {
          currentDraft.referenceAnswer = currentDraft.referenceAnswer
            ? `${currentDraft.referenceAnswer}\n${line}`
            : line;
        }
      }
      readingMode = 'answer';
      continue;
    }

    // Original stem row in structured study guides: "原题 / For quite a few days..."
    const origMatch = ORIGINAL_STEM_ROW_REGEX.exec(line);
    if (origMatch) {
      const newStem = origMatch[1].trim();
      // Move short keyword title (e.g. "identify") into chapter label if useful
      if (currentDraft.stem && currentDraft.stem.length <= 40 && !currentDraft.stem.includes(' ')) {
        currentDraft.chapter = currentDraft.stem;
      }
      currentDraft.stem = newStem;
      readingMode = 'stem';
      continue;
    }

    // Skip table option headers
    if (line === '选项词义' || /^选项\s*\|\s*/.test(line)) {
      continue;
    }

    // Table option row: "A | specify | v. 明确说明..."
    const tblOptMatch = TABLE_OPTION_ROW_REGEX.exec(line);
    if (
      tblOptMatch &&
      (!currentDraft.options || currentDraft.options.length > 0 || tblOptMatch[1] === 'A')
    ) {
      const key = tblOptMatch[1];
      const text = tblOptMatch[2].trim();
      const gloss = tblOptMatch[3]?.trim();
      currentDraft.options = [...(currentDraft.options ?? []), { key, text }];
      if (!currentSectionType) {
        currentDraft.type = 'single_choice';
      }
      if (gloss) {
        appendExplanation(currentDraft, `${key}. ${text}：${gloss}`);
      }
      readingMode = 'stem';
      continue;
    }

    // Inline answer label (including full-width space "答案　D（identify）　｜　考点　...")
    const ansMatch = INLINE_ANSWER_REGEX.exec(line);
    if (ansMatch) {
      let val = ansMatch[1].trim();
      // Split off "｜　考点　..." metadata on the same line
      const pipeSplit = val.split(/[｜|]/);
      if (pipeSplit.length > 1) {
        val = pipeSplit[0].trim();
        appendExplanation(currentDraft, pipeSplit.slice(1).join('｜').trim());
      }
      val = val.replace(/[✘✓✗√].*$/, '').trim();

      const jl = parseJournalLineFromText(val);
      if (jl) {
        currentDraft.type = 'accounting_entry';
        currentDraft.journalGroups = [{ lines: [jl] }];
        readingMode = 'journal';
      } else if (
        currentDraft.type === 'single_choice' ||
        currentDraft.type === 'multiple_choice' ||
        (currentDraft.options && currentDraft.options.length >= 2) ||
        /^[A-Fa-f]{1,6}(?:[\s\u3000]*[（(]|$)/.test(val)
      ) {
        const letters = normalizeAnswerLetters(val);
        if (letters.length > 0) {
          currentDraft.correctOptions = letters;
          currentDraft.type =
            letters.length > 1
              ? 'multiple_choice'
              : currentDraft.type === 'multiple_choice'
                ? 'multiple_choice'
                : 'single_choice';
        } else if (val) {
          currentDraft.referenceAnswer = val;
        }
        readingMode = 'answer';
      } else if (currentDraft.type === 'fill_blank') {
        if (val) currentDraft.blanks = parseBlanksAnswer(val);
        readingMode = 'answer';
      } else {
        if (val) currentDraft.referenceAnswer = val;
        readingMode = 'answer';
      }
      continue;
    }

    // Metadata labels (【知识点】, 【难易程度】, etc.) -> explanation
    if (INLINE_META_REGEX.test(line)) {
      appendExplanation(currentDraft, line);
      readingMode = 'meta';
      continue;
    }

    // Inline explanation label (【解析】, 解析：, 考点提醒：, 错因提示：)
    const expMatch = INLINE_EXPLANATION_REGEX.exec(line);
    if (expMatch) {
      if (/^(?:【?(?:考点提醒|错因提示)】?)/.test(line)) {
        appendExplanation(currentDraft, line);
      } else if (expMatch[1]?.trim()) {
        appendExplanation(currentDraft, expMatch[1].trim());
      }
      readingMode = 'explanation';
      continue;
    }

    // Standalone explanation subheaders in study guides / review sheets
    const expSubMatch = EXPLANATION_SUBHEADER_REGEX.exec(line);
    if (expSubMatch) {
      if (readingMode !== 'stem' || line === '题干重点词汇' || line === '句意翻译' || line === '解析' || line === '考点提醒' || line === '错因提示') {
        appendExplanation(currentDraft, expSubMatch[1]?.trim() ? `${line}` : line);
        readingMode = 'explanation';
        continue;
      }
    }

    // Journal entry line
    const jl = parseJournalLineFromText(line);
    if (jl) {
      currentDraft.type = 'accounting_entry';
      const groups: JournalEntryGroup[] = currentDraft.journalGroups ?? [{ lines: [] }];
      groups[groups.length - 1].lines.push(jl);
      currentDraft.journalGroups = groups;
      readingMode = 'journal';
      continue;
    }

    // Choice option line(s)
    if (
      readingMode === 'stem' &&
      (currentSectionType === 'single_choice' ||
        currentSectionType === 'multiple_choice' ||
        !currentSectionType)
    ) {
      const opts = splitInlineOptions(line);
      if (opts && opts.length > 0) {
        const hasOptionsAlready = Boolean(
          currentDraft.options && currentDraft.options.length > 0,
        );
        if (hasOptionsAlready || opts[0].key === 'A') {
          currentDraft.options = [...(currentDraft.options ?? []), ...opts];
          if (!currentSectionType) {
            currentDraft.type = 'single_choice';
          }
          continue;
        }
      }
    }

    // Continuation lines
    if (readingMode === 'explanation' || readingMode === 'meta') {
      appendExplanation(currentDraft, line);
    } else if (readingMode === 'answer') {
      if (currentDraft.type === 'fill_blank' && !currentDraft.blanks?.length) {
        currentDraft.blanks = parseBlanksAnswer(line);
      } else if (
        currentDraft.type === 'single_choice' ||
        currentDraft.type === 'multiple_choice'
      ) {
        if (!currentDraft.correctOptions?.length) {
          currentDraft.referenceAnswer = currentDraft.referenceAnswer
            ? `${currentDraft.referenceAnswer}\n${line}`
            : line;
        }
      } else {
        currentDraft.referenceAnswer = currentDraft.referenceAnswer
          ? `${currentDraft.referenceAnswer}\n${line}`
          : line;
      }
    } else if (readingMode === 'journal') {
      appendExplanation(currentDraft, line);
    } else {
      // Replace pure question-type prefix lines like "（单选题，1.0 分）" cleanly
      if (/^[（(](?:单选题|多选题|判断题|简答题|填空题|分录题|计算题|编程题|数据库设计题|关系代数)[^）)]*[)）]$/.test(currentDraft.stem.trim())) {
        currentDraft.stem = line;
      } else {
        currentDraft.stem = `${currentDraft.stem}\n${line}`.trim();
      }
    }
  }

  finalizeDraft();

  if (answerLines.length > 0) {
    const entries = parseAnswerSection(answerLines);
    pairAnswersToDrafts(drafts, entries);
    for (const d of drafts) {
      extractAndStripImages(d, options?.imageMap);
    }
  }

  return { drafts, answerSectionFound: answerLines.length > 0, skippedSections };
}

function pairAnswersToDrafts(
  drafts: ParsedQuestionDraft[],
  entries: ParsedAnswerEntry[],
): void {
  if (entries.length === 0) return;

  const paperNumMap = new Map<string, ParsedAnswerEntry>();
  const paperKeywordMap = new Map<string, ParsedAnswerEntry>();
  const typedMap = new Map<string, ParsedAnswerEntry>();
  const keywordMap = new Map<string, ParsedAnswerEntry>();
  const numberMap = new Map<string, ParsedAnswerEntry[]>();

  for (const e of entries) {
    if (e.paperScope && e.number) {
      paperNumMap.set(`${e.paperScope}:${e.number}`, e);
    }
    if (e.paperScope && e.sectionKeywords) {
      for (const kw of e.sectionKeywords) {
        paperKeywordMap.set(`${e.paperScope}:${kw}`, e);
      }
    }
    if (e.sectionKeywords) {
      for (const kw of e.sectionKeywords) {
        keywordMap.set(kw, e);
      }
    }
    if (e.sectionType && e.number) {
      typedMap.set(`${e.sectionType}:${e.number}`, e);
    }
    if (e.number) {
      const list = numberMap.get(e.number) ?? [];
      list.push(e);
      numberMap.set(e.number, list);
    }
  }

  for (const draft of drafts) {
    const paperScope =
      draft.paperScope ??
      (/^模拟试卷（[一二三四五六七八九十\d]+）/.exec(draft.chapter)?.[0]);
    const kwSource = `${draft.sectionTitle ?? ''} ${draft.stem.slice(0, 80)}`;
    const draftKeywords = extractSectionKeywords(kwSource);

    let matched: ParsedAnswerEntry | undefined;

    if (paperScope && draft.numberLabel) {
      matched = paperNumMap.get(`${paperScope}:${draft.numberLabel}`);
    }
    if (!matched && paperScope && draftKeywords.length > 0) {
      for (const kw of draftKeywords) {
        const cand = paperKeywordMap.get(`${paperScope}:${kw}`);
        if (cand) {
          matched = cand;
          break;
        }
      }
    }
    if (!matched && draft.numberLabel) {
      matched = typedMap.get(`${draft.type}:${draft.numberLabel}`);
    }
    if (!matched && !paperScope && draftKeywords.length > 0) {
      for (const kw of draftKeywords) {
        const cand = keywordMap.get(kw);
        if (cand) {
          matched = cand;
          break;
        }
      }
    }
    if (!matched && draft.numberLabel) {
      const list = numberMap.get(draft.numberLabel);
      if (list && list.length === 1) {
        matched = list[0];
      } else if (list && list.length > 1) {
        matched = list.find((e) => e.sectionType === draft.type) ?? list[0];
      }
    }

    if (matched) {
      applyAnswerToDraft(draft, matched);
      draft.warnings = validateDraftWarnings(draft);
    }
  }
}

/**
 * Merges a separate answer/explanation file into already-parsed question drafts.
 */
export function mergeAnswerFileText(
  drafts: ParsedQuestionDraft[],
  answerText: string,
): { drafts: ParsedQuestionDraft[]; matchedCount: number } {
  const lines = answerText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const startIdx = lines.length > 0 && ANSWER_SECTION_HEADER.test(lines[0]) ? 1 : 0;
  const entries = parseAnswerSection(lines.slice(startIdx));

  const nextDrafts = drafts.map((d) => ({ ...d, warnings: [...d.warnings] }));
  const isComplete = (d: ParsedQuestionDraft) =>
    !d.warnings.includes('缺少参考答案') &&
    !d.warnings.includes('缺少填空答案') &&
    !d.warnings.includes('缺少标准分录');
  const beforeCount = nextDrafts.filter(isComplete).length;

  pairAnswersToDrafts(nextDrafts, entries);

  const afterCount = nextDrafts.filter(isComplete).length;
  return {
    drafts: nextDrafts,
    matchedCount: Math.max(0, afterCount - beforeCount),
  };
}
