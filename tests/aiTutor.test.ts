import { afterEach, describe, expect, it, vi } from 'vitest';
import { askAiTutor } from '../src/core/parsers/aiParser';
import type { AiConfig, Question } from '../src/types/models';

const sampleQuestion: Question = {
  id: 'q1',
  bankId: 'b1',
  type: 'single_choice',
  chapter: '第一章',
  orderIndex: 0,
  stem: '下列属于流动资产的是？',
  options: [
    { key: 'A', text: '固定资产' },
    { key: 'B', text: '应收账款' },
  ],
  correctOptions: ['B'],
  explanation: '应收账款一年内变现。',
  isFavorite: false,
  inMistakeBook: false,
  wrongCount: 0,
  correctStreak: 0,
  createdAt: 1,
  updatedAt: 1,
};

const openAiConfig: AiConfig = {
  provider: 'openai',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'test-key',
  model: 'gpt-4o-mini',
  visionModel: 'gpt-4o',
  enabled: true,
};

describe('askAiTutor', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds structured question context and handles multi-turn follow-up on OpenAI-compatible API', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '1. 核心考点：流动资产划分。' } }],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const reply = await askAiTutor(openAiConfig, {
      question: sampleQuestion,
      userAnswer: { selectedOptions: ['A'] },
      history: [{ role: 'assistant', content: '上一轮讲解' }],
      followUpQuestion: '为什么不选 A？',
    });

    expect(reply).toContain('核心考点');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.messages[1].content).toContain('应收账款');
    expect(body.messages[1].content).toContain('【用户当前选择】A');
    expect(body.messages[2]).toEqual({ role: 'assistant', content: '上一轮讲解' });
    expect(body.messages[3]).toEqual({ role: 'user', content: '为什么不选 A？' });
  });

  it('formats native Gemini multi-turn request without JSON responseMimeType', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Gemini 讲解完成' }] } }],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const geminiConfig: AiConfig = {
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: 'gem-key',
      model: 'gemini-2.5-flash',
      visionModel: 'gemini-2.5-flash',
      enabled: true,
    };

    const reply = await askAiTutor(geminiConfig, {
      question: sampleQuestion,
      history: [],
    });

    expect(reply).toBe('Gemini 讲解完成');
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain('generateContent');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.generationConfig.responseMimeType).toBeUndefined();
  });

  it('retries text-only when vision endpoint rejects images with HTTP 400', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () => 'image input not supported',
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '纯文本降级讲解成功' } }],
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const imgQ: Question = {
      ...sampleQuestion,
      inlineImages: { i0: 'data:image/png;base64,AAAA' },
    };

    const reply = await askAiTutor(openAiConfig, {
      question: imgQ,
      history: [],
    });

    expect(reply).toBe('纯文本降级讲解成功');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(fetchMock.mock.calls[1][1].body as string);
    expect(typeof secondBody.messages[1].content).toBe('string');
  });
});
