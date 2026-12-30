import type {
  AiConfig,
  AiGradeResult,
  JournalEntryGroup,
  ParsedQuestionDraft,
  Question,
  QuestionType,
  UserAnswerPayload,
} from '../../types/models';
import { QUESTION_TYPE_LABELS, createId } from '../../types/models';
import { validateDraftWarnings } from './ruleParser';

async function platformFetch(
  input: string,
  init?: RequestInit,
): Promise<Response> {
  const isTauri =
    typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  if (isTauri) {
    try {
      const mod = await import('@tauri-apps/plugin-http');
      return mod.fetch(input, init);
    } catch {
      // Fallback to native fetch if plugin unavailable
    }
  }
  return fetch(input, init);
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

function extractJsonBlock(text: string): string {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const firstObj = trimmed.indexOf('{');
  const firstArr = trimmed.indexOf('[');
  let start = -1;
  if (firstObj >= 0 && firstArr >= 0) start = Math.min(firstObj, firstArr);
  else start = Math.max(firstObj, firstArr);
  if (start >= 0) {
    const endObj = trimmed.lastIndexOf('}');
    const endArr = trimmed.lastIndexOf(']');
    const end = Math.max(endObj, endArr);
    if (end > start) return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

interface ChatMessagePartText {
  type: 'text';
  text: string;
}

interface ChatMessagePartImage {
  type: 'image_url';
  image_url: { url: string };
}

type ChatContentPart = ChatMessagePartText | ChatMessagePartImage;

async function callChatCompletion(
  config: AiConfig,
  params: {
    systemPrompt: string;
    userText: string;
    images?: string[];
    useVisionModel?: boolean;
    temperature?: number;
  },
): Promise<string> {
  const hasImages = Boolean(params.images && params.images.length > 0);
  const model =
    hasImages || params.useVisionModel
      ? config.visionModel?.trim() || config.model?.trim()
      : config.model?.trim();

  if (!model) {
    throw new Error('请先在设置中填写 AI 模型名称');
  }

  const baseUrl = normalizeBaseUrl(config.baseUrl);
  if (!baseUrl) {
    throw new Error('请先在设置中填写 AI Base URL');
  }

  // Native Google Gemini Generative Language API
  if (
    config.provider === 'gemini' &&
    baseUrl.includes('generativelanguage.googleapis.com') &&
    !baseUrl.includes('/openai')
  ) {
    if (!config.apiKey.trim()) {
      throw new Error('使用 Gemini API 需要填写 API Key');
    }
    const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
    const parts: Array<Record<string, unknown>> = [{ text: params.userText }];
    if (params.images) {
      for (const dataUrl of params.images) {
        const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
        if (m) {
          parts.push({
            inlineData: { mimeType: m[1], data: m[2] },
          });
        }
      }
    }
    const res = await platformFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: params.temperature ?? 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini API 请求失败 (${res.status}): ${errText.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return (
      data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
    );
  }

  // OpenAI-compatible protocol (OpenAI / DeepSeek / Ollama / Custom)
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }

  let userContent: string | ChatContentPart[] = params.userText;
  if (hasImages && params.images) {
    userContent = [
      { type: 'text', text: params.userText },
      ...params.images.map((url) => ({
        type: 'image_url' as const,
        image_url: { url },
      })),
    ];
  }

  const body: Record<string, unknown> = {
    model,
    temperature: params.temperature ?? 0.1,
    messages: [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: userContent },
    ],
  };

  const res = await platformFetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`AI API 请求失败 (${res.status}): ${errText.slice(0, 240)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('AI 返回内容为空');
  }
  return content;
}

const PARSE_SYSTEM_PROMPT = `你是专业的题库结构化解析助手。请把用户提供的试卷/题库文字或图片，准确拆分为标准 JSON 数组。
支持且仅支持以下 5 种题型 type：
- "single_choice"（单选题）
- "multiple_choice"（多选题）
- "fill_blank"（填空题，题干空位统一用 "{{blank}}" 标记）
- "short_answer"（简答题/问答题/论述题）
- "accounting_entry"（会计分录题/业务核算题）

输出严格为 JSON 对象，格式如下（不要输出任何额外解释文字）：
{
  "questions": [
    {
      "numberLabel": "1",
      "type": "single_choice",
      "chapter": "章节名（如无则填默认章节）",
      "stem": "题干文本",
      "options": [{"key": "A", "text": "选项内容"}],
      "correctOptions": ["A"],
      "blanks": ["答案1", "答案2同义词1|同义词2"],
      "referenceAnswer": "简答题参考答案",
      "keyPoints": ["得分点1", "得分点2"],
      "journalGroups": [
        {
          "label": "分录说明（可选）",
          "lines": [
            {"direction": "debit", "subject": "应收账款", "subSubject": "乙公司", "amount": 11300},
            {"direction": "credit", "subject": "主营业务收入", "amount": 10000},
            {"direction": "credit", "subject": "应交税费", "subSubject": "应交增值税(销项税额)", "amount": 1300}
          ]
        }
      ],
      "explanation": "解析内容（如有）"
    }
  ]
}
注意：
1. 仅填写当前题型相关字段，避免无意义的空数组。
2. 会计分录的 amount 必须是纯数字，direction 只能是 "debit"（借）或 "credit"（贷），并检查借贷平衡。
3. 若提供了答案文档，请按题号自动配对到对应题目。
4. 文档中可能包含前言、目录、考试说明、高频考点总览、背诵口诀卡、附录等非题目内容，请直接忽略跳过，不要强行转为题目。`;

function coerceQuestionType(raw: unknown): QuestionType {
  if (
    raw === 'single_choice' ||
    raw === 'multiple_choice' ||
    raw === 'fill_blank' ||
    raw === 'short_answer' ||
    raw === 'accounting_entry'
  ) {
    return raw;
  }
  return 'short_answer';
}

function normalizeAiDraft(
  raw: Record<string, unknown>,
  method: 'ai_text' | 'ai_vision',
  defaultChapter: string,
): ParsedQuestionDraft {
  const type = coerceQuestionType(raw.type);
  const rawGroups = Array.isArray(raw.journalGroups) ? raw.journalGroups : undefined;
  const journalGroups: JournalEntryGroup[] | undefined = rawGroups?.map((g) => {
    const obj = (g ?? {}) as Record<string, unknown>;
    const lines = Array.isArray(obj.lines) ? obj.lines : [];
    return {
      label: typeof obj.label === 'string' ? obj.label : undefined,
      lines: lines.map((l) => {
        const line = (l ?? {}) as Record<string, unknown>;
        return {
          id: createId('jl'),
          direction: line.direction === 'credit' ? 'credit' : 'debit',
          subject: String(line.subject ?? '').trim(),
          subSubject:
            typeof line.subSubject === 'string' && line.subSubject.trim()
              ? line.subSubject.trim()
              : undefined,
          amount: Number(String(line.amount ?? 0).replace(/[,，]/g, '')) || 0,
        };
      }),
    };
  });

  const draft: ParsedQuestionDraft = {
    tempId: createId('draft'),
    numberLabel: typeof raw.numberLabel === 'string' ? raw.numberLabel : undefined,
    type,
    chapter:
      typeof raw.chapter === 'string' && raw.chapter.trim()
        ? raw.chapter.trim()
        : defaultChapter,
    stem: String(raw.stem ?? '').trim(),
    options: Array.isArray(raw.options)
      ? raw.options.map((o) => {
          const opt = (o ?? {}) as Record<string, unknown>;
          return {
            key: String(opt.key ?? '').trim().toUpperCase(),
            text: String(opt.text ?? '').trim(),
          };
        })
      : undefined,
    correctOptions: Array.isArray(raw.correctOptions)
      ? raw.correctOptions.map((k) => String(k).trim().toUpperCase()).filter(Boolean)
      : undefined,
    blanks: Array.isArray(raw.blanks)
      ? raw.blanks.map((b) => String(b).trim()).filter(Boolean)
      : undefined,
    referenceAnswer:
      typeof raw.referenceAnswer === 'string' ? raw.referenceAnswer.trim() : undefined,
    keyPoints: Array.isArray(raw.keyPoints)
      ? raw.keyPoints.map((k) => String(k).trim()).filter(Boolean)
      : undefined,
    journalGroups: journalGroups && journalGroups.length > 0 ? journalGroups : undefined,
    explanation:
      typeof raw.explanation === 'string' ? raw.explanation.trim() : undefined,
    warnings: [],
    parseMethod: method,
  };

  draft.warnings = validateDraftWarnings(draft);
  return draft;
}

export async function testAiConnection(config: AiConfig): Promise<string> {
  const reply = await callChatCompletion(config, {
    systemPrompt: '你是连接测试助手。请直接返回 JSON：{"ok": true, "message": "connected"}',
    userText: 'ping',
    temperature: 0,
  });
  return reply.slice(0, 120);
}

export async function parseWithAi(
  config: AiConfig,
  params: {
    text?: string;
    images?: string[];
    answerText?: string;
    defaultChapter?: string;
  },
): Promise<ParsedQuestionDraft[]> {
  const hasImages = Boolean(params.images && params.images.length > 0);
  const method: 'ai_text' | 'ai_vision' = hasImages ? 'ai_vision' : 'ai_text';
  const defaultChapter = params.defaultChapter?.trim() || '默认章节';

  const drafts: ParsedQuestionDraft[] = [];

  if (hasImages && params.images) {
    // Process images in small batches to avoid token/size limits
    const batchSize = 3;
    for (let i = 0; i < params.images.length; i += batchSize) {
      const batch = params.images.slice(i, i + batchSize);
      const userText = [
        `请识别这 ${batch.length} 张题目图片并提取全部题目为 JSON。`,
        params.answerText ? `附加参考答案内容：\n${params.answerText.slice(0, 6000)}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const raw = await callChatCompletion(config, {
        systemPrompt: PARSE_SYSTEM_PROMPT,
        userText,
        images: batch,
        useVisionModel: true,
      });

      const parsed = JSON.parse(extractJsonBlock(raw)) as
        | { questions?: Array<Record<string, unknown>> }
        | Array<Record<string, unknown>>;
      const list = Array.isArray(parsed) ? parsed : parsed.questions ?? [];
      for (const item of list) {
        drafts.push(normalizeAiDraft(item, method, defaultChapter));
      }
    }
    return drafts;
  }

  // Chunk large plain text payloads by approximate char limit
  const text = (params.text ?? '').trim();
  if (!text) return [];

  const chunkSize = 7000;
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += chunkSize) {
    chunks.push(text.slice(i, i + chunkSize));
  }

  for (const chunk of chunks) {
    const userText = [
      `请解析以下题库文本并输出标准 JSON：\n\n${chunk}`,
      params.answerText ? `\n\n附带参考答案文本（请按题号匹配）：\n${params.answerText.slice(0, 6000)}` : '',
    ].join('');

    const raw = await callChatCompletion(config, {
      systemPrompt: PARSE_SYSTEM_PROMPT,
      userText,
      useVisionModel: false,
    });
    const parsed = JSON.parse(extractJsonBlock(raw)) as
      | { questions?: Array<Record<string, unknown>> }
      | Array<Record<string, unknown>>;
    const list = Array.isArray(parsed) ? parsed : parsed.questions ?? [];
    for (const item of list) {
      drafts.push(normalizeAiDraft(item, method, defaultChapter));
    }
  }

  return drafts;
}

export async function reparseSingleQuestionWithAi(
  config: AiConfig,
  rawText: string,
  currentDraft: ParsedQuestionDraft,
): Promise<ParsedQuestionDraft> {
  const userText = `请重新精确解析下面这道题目（尤其是题型判定、答案配对和会计分录借贷结构），仅返回包含 1 道题的 JSON 对象 {"questions": [...]}：\n\n原始片段：\n${rawText}\n\n当前草稿：\n${JSON.stringify(
    {
      type: currentDraft.type,
      stem: currentDraft.stem,
      options: currentDraft.options,
      correctOptions: currentDraft.correctOptions,
      blanks: currentDraft.blanks,
      referenceAnswer: currentDraft.referenceAnswer,
      journalGroups: currentDraft.journalGroups,
    },
  )}`;

  const raw = await callChatCompletion(config, {
    systemPrompt: PARSE_SYSTEM_PROMPT,
    userText,
    temperature: 0.1,
  });

  const parsed = JSON.parse(extractJsonBlock(raw)) as
    | { questions?: Array<Record<string, unknown>> }
    | Array<Record<string, unknown>>;
  const list = Array.isArray(parsed) ? parsed : parsed.questions ?? [];
  if (list.length === 0) {
    throw new Error('AI 未能返回有效的题目结构');
  }
  const updated = normalizeAiDraft(list[0], 'ai_text', currentDraft.chapter);
  return {
    ...updated,
    tempId: currentDraft.tempId,
    sourceSnippet: currentDraft.sourceSnippet,
    images: currentDraft.images,
  };
}

export async function gradeShortAnswerWithAi(
  config: AiConfig,
  question: Question,
  userAnswer: string,
): Promise<AiGradeResult> {
  const systemPrompt = `你是严谨的阅卷老师。请根据题干、参考答案和得分点，对学生答案进行语义批改。
严格返回 JSON 格式：
{
  "score": 0到100之间的整数,
  "verdict": "correct" | "partial" | "wrong",
  "feedback": "简明中文评语（说明优点与不足）",
  "missingPoints": ["遗漏或表述不准的关键点1", "关键点2"]
}
评判标准：score >= 80 为 "correct"，40 <= score < 80 为 "partial"，score < 40 为 "wrong"。`;

  const userText = [
    `【题干】${question.stem}`,
    `【参考答案】${question.referenceAnswer ?? '未提供'}`,
    question.keyPoints?.length
      ? `【得分点】${question.keyPoints.join('；')}`
      : '',
    `【学生作答】${userAnswer.trim() || '（未作答）'}`,
  ]
    .filter(Boolean)
    .join('\n');

  const raw = await callChatCompletion(config, {
    systemPrompt,
    userText,
    temperature: 0.1,
  });

  const data = JSON.parse(extractJsonBlock(raw)) as Record<string, unknown>;
  const score = Math.min(100, Math.max(0, Math.round(Number(data.score) || 0)));
  const verdict: AiGradeResult['verdict'] =
    data.verdict === 'correct' || data.verdict === 'partial' || data.verdict === 'wrong'
      ? data.verdict
      : score >= 80
        ? 'correct'
        : score >= 40
          ? 'partial'
          : 'wrong';
  const missingPoints = Array.isArray(data.missingPoints)
    ? data.missingPoints.map((m) => String(m).trim()).filter(Boolean)
    : [];

  return {
    score,
    verdict,
    feedback: String(data.feedback ?? '').trim() || '已完成 AI 批改',
    missingPoints,
  };
}

export interface TutorChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

async function callMultiTurnChat(
  config: AiConfig,
  params: {
    systemPrompt: string;
    messages: TutorChatMessage[];
    images?: string[];
    useVisionModel?: boolean;
    temperature?: number;
  },
): Promise<string> {
  const hasImages = Boolean(params.images && params.images.length > 0);
  const model =
    hasImages || params.useVisionModel
      ? config.visionModel?.trim() || config.model?.trim()
      : config.model?.trim();

  if (!model) {
    throw new Error('请先在设置中填写 AI 模型名称');
  }

  const baseUrl = normalizeBaseUrl(config.baseUrl);
  if (!baseUrl) {
    throw new Error('请先在设置中填写 AI Base URL');
  }

  // Native Google Gemini multi-turn endpoint (plain text response, NOT forced JSON)
  if (
    config.provider === 'gemini' &&
    baseUrl.includes('generativelanguage.googleapis.com') &&
    !baseUrl.includes('/openai')
  ) {
    if (!config.apiKey.trim()) {
      throw new Error('使用 Gemini API 需要填写 API Key');
    }
    const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
    const contents = params.messages.map((msg, idx) => {
      const parts: Array<Record<string, unknown>> = [{ text: msg.content }];
      if (idx === 0 && msg.role === 'user' && params.images?.length) {
        for (const dataUrl of params.images) {
          const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
          if (m) {
            parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
          }
        }
      }
      return {
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts,
      };
    });

    const res = await platformFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents,
        generationConfig: { temperature: params.temperature ?? 0.3 },
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const err = new Error(`Gemini API 请求失败 (${res.status}): ${errText.slice(0, 200)}`);
      (err as Error & { status?: number }).status = res.status;
      throw err;
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const reply =
      data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    if (!reply.trim()) {
      throw new Error('AI 返回内容为空');
    }
    return reply.trim();
  }

  // OpenAI-compatible multi-turn endpoint
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }

  const formattedMessages = params.messages.map((msg, idx) => {
    if (idx === 0 && msg.role === 'user' && hasImages && params.images) {
      const parts: ChatContentPart[] = [
        { type: 'text', text: msg.content },
        ...params.images.map((url) => ({
          type: 'image_url' as const,
          image_url: { url },
        })),
      ];
      return { role: msg.role, content: parts };
    }
    return { role: msg.role, content: msg.content };
  });

  const res = await platformFetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: params.temperature ?? 0.3,
      messages: [
        { role: 'system', content: params.systemPrompt },
        ...formattedMessages,
      ],
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`AI API 请求失败 (${res.status}): ${errText.slice(0, 240)}`);
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content?.trim()) {
    throw new Error('AI 返回内容为空');
  }
  return content.trim();
}

function formatQuestionContextForTutor(
  question: Question,
  userAnswer?: UserAnswerPayload,
): string {
  const lines: string[] = [
    `【题型】${QUESTION_TYPE_LABELS[question.type]}`,
    `【题干】${question.stem}`,
  ];

  if (question.options && question.options.length > 0) {
    lines.push('【选项】');
    for (const opt of question.options) {
      lines.push(`${opt.key}. ${opt.text}`);
    }
  }

  if (question.type === 'single_choice' || question.type === 'multiple_choice') {
    lines.push(`【标准答案】${(question.correctOptions ?? []).join('、') || '未设置'}`);
  } else if (question.type === 'fill_blank') {
    lines.push(
      `【标准答案】${(question.blanks ?? []).map((b, i) => `空${i + 1}: ${b}`).join('；') || '未设置'}`,
    );
  } else if (question.type === 'accounting_entry') {
    const formattedGroups = (question.journalGroups ?? []).map((g, gi) => {
      const head = g.label ? `(${gi + 1}) ${g.label}` : `(${gi + 1})`;
      const body = g.lines
        .map(
          (l) =>
            `${l.direction === 'debit' ? '借' : '贷'}：${l.subject}${l.subSubject ? `——${l.subSubject}` : ''} ${l.amount}`,
        )
        .join(' / ');
      return `${head} ${body}`;
    });
    lines.push(`【标准分录】${formattedGroups.join(' ； ') || '未设置'}`);
  } else if (question.referenceAnswer) {
    lines.push(`【参考答案】${question.referenceAnswer}`);
  }

  if (question.explanation) {
    lines.push(`【已有解析】${question.explanation}`);
  }

  if (userAnswer) {
    if (userAnswer.selectedOptions?.length) {
      lines.push(`【用户当前选择】${userAnswer.selectedOptions.join('、')}`);
    } else if (userAnswer.blankInputs?.some((s) => s.trim())) {
      lines.push(`【用户当前填写】${userAnswer.blankInputs.join('；')}`);
    } else if (userAnswer.textInput?.trim()) {
      lines.push(`【用户当前作答】${userAnswer.textInput.trim()}`);
    } else if (
      userAnswer.journalGroups?.some((g) => g.lines.some((l) => l.subject.trim()))
    ) {
      const uStr = userAnswer.journalGroups
        .map((g) =>
          g.lines
            .filter((l) => l.subject.trim())
            .map(
              (l) =>
                `${l.direction === 'debit' ? '借' : '贷'}：${l.subject}${l.subSubject ? `——${l.subSubject}` : ''} ${l.amount}`,
            )
            .join(' / '),
        )
        .join(' ； ');
      if (uStr) lines.push(`【用户当前分录】${uStr}`);
    }
  }

  return lines.join('\n');
}

function collectQuestionImagesForTutor(
  config: AiConfig,
  question: Question,
): string[] {
  const visionModel = config.visionModel?.trim() || config.model?.trim() || '';
  // Skip sending images to known text-only DeepSeek chat models
  if (/^deepseek-chat$/i.test(visionModel) || /^deepseek-reasoner$/i.test(visionModel)) {
    return [];
  }
  const unique = new Set<string>();
  for (const img of question.images ?? []) {
    if (img.startsWith('data:image/')) unique.add(img);
    if (unique.size >= 6) return [...unique];
  }
  for (const img of Object.values(question.inlineImages ?? {})) {
    if (img.startsWith('data:image/')) unique.add(img);
    if (unique.size >= 6) return [...unique];
  }
  return [...unique];
}

const TUTOR_SYSTEM_PROMPT = `你是一位耐心、擅长把复杂知识讲透的中文答疑老师。
请针对题目直接给出清晰、简洁、结构化的精讲，包含以下三部分（纯文本分点即可，避免花哨排版）：
1. 核心考点：用 1-2 句话点明这道题考察什么知识点。
2. 逐项分析 / 分步推导：
   - 选择题：逐个选项说明对错原因；若用户已选错项，重点指出误区。
   - 会计分录题：讲清经济业务本质、借贷方向、科目与金额推导。
   - 填空 / 简答题：拆解关键采分要点与解题步骤。
3. 易错提醒与记忆技巧：给出 1-2 句容易踩坑的地方或速记口诀。

如果用户继续追问，请围绕这道题直接、简洁、通俗地解答追问。`;

export async function askAiTutor(
  config: AiConfig,
  params: {
    question: Question;
    userAnswer?: UserAnswerPayload;
    history: TutorChatMessage[];
    followUpQuestion?: string;
  },
): Promise<string> {
  const contextText = formatQuestionContextForTutor(params.question, params.userAnswer);
  const initialUserPrompt = `请帮我把下面这道题讲透：\n\n${contextText}`;

  const messages: TutorChatMessage[] = [
    { role: 'user', content: initialUserPrompt },
    ...params.history,
  ];
  if (params.followUpQuestion?.trim()) {
    messages.push({ role: 'user', content: params.followUpQuestion.trim() });
  }

  const images = collectQuestionImagesForTutor(config, params.question);
  const useVision = images.length > 0;

  try {
    return await callMultiTurnChat(config, {
      systemPrompt: TUTOR_SYSTEM_PROMPT,
      messages,
      images: useVision ? images : undefined,
      useVisionModel: useVision,
      temperature: 0.3,
    });
  } catch (err) {
    const status = (err as Error & { status?: number })?.status;
    // Gracefully retry text-only if the configured model does not support vision inputs
    if (useVision && (status === 400 || status === 415 || status === 422)) {
      return await callMultiTurnChat(config, {
        systemPrompt: TUTOR_SYSTEM_PROMPT,
        messages,
        useVisionModel: false,
        temperature: 0.3,
      });
    }
    throw err;
  }
}
