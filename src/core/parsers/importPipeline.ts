import { type AiConfig, type ParsedQuestionDraft, createId } from '../../types/models';
import { extractDocx } from './docxExtractor';
import { extractPdfText, renderPdfPagesToImages } from './pdfExtractor';
import {
  isLikelyAnswerOnlyDocument,
  mergeAnswerFileText,
  parseQuestionsByRules,
} from './ruleParser';
import { parseWithAi } from './aiParser';

export type ImportParseMode = 'auto' | 'local_only' | 'ai_force';

export interface ImportPipelineResult {
  drafts: ParsedQuestionDraft[];
  warnings: string[];
  skippedSections: string[];
  usedAi: boolean;
  answerFileMatched: number;
  extractedTextPreview: string;
}

function isImageFile(file: File): boolean {
  return (
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)
  );
}

function isDocxFile(file: File): boolean {
  return /\.docx$/i.test(file.name);
}

function isPdfFile(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

async function extractTextFromAnyFile(file: File): Promise<{
  text: string;
  imageMap?: Record<string, string>;
  isScannedPdf?: boolean;
  pdfBuffer?: ArrayBuffer;
}> {
  if (isDocxFile(file)) {
    const buf = await file.arrayBuffer();
    const res = await extractDocx(buf);
    return { text: res.text, imageMap: res.imageMap };
  }
  if (isPdfFile(file)) {
    const buf = await file.arrayBuffer();
    const res = await extractPdfText(buf);
    return {
      text: res.text,
      imageMap: res.imageMap,
      isScannedPdf: res.isLikelyScanned,
      pdfBuffer: buf,
    };
  }
  // Plain text / markdown / csv fallback
  const text = await file.text();
  return { text };
}

export async function runImportPipeline(params: {
  questionFiles: File[];
  answerFile?: File | null;
  mode: ImportParseMode;
  aiConfig: AiConfig;
  defaultChapter?: string;
  onProgress?: (message: string) => void;
}): Promise<ImportPipelineResult> {
  const { questionFiles, answerFile, mode, aiConfig, defaultChapter, onProgress } = params;
  const warnings: string[] = [];
  const skippedSections: string[] = [];
  let usedAi = false;
  let answerFileMatched = 0;

  if (questionFiles.length === 0) {
    throw new Error('请先选择至少一个题目文件');
  }

  const aiReady = Boolean(
    aiConfig.model.trim() &&
      aiConfig.baseUrl.trim() &&
      (aiConfig.provider === 'ollama' ||
        aiConfig.provider === 'custom' ||
        aiConfig.apiKey.trim()),
  );

  // Extract optional answer file text first
  let answerText = '';
  if (answerFile) {
    onProgress?.(`正在读取答案文件：${answerFile.name}...`);
    const extracted = await extractTextFromAnyFile(answerFile);
    answerText = extracted.text;
    if (extracted.isScannedPdf && extracted.pdfBuffer) {
      if (aiReady && mode !== 'local_only') {
        warnings.push('答案 PDF 疑似扫描件，将尝试通过 AI 合并。');
      } else {
        warnings.push('答案 PDF 为扫描件且未配置 AI，无法自动提取文字答案。');
      }
    }
  }

  const imageFiles = questionFiles.filter(isImageFile);
  const docFiles = questionFiles.filter((f) => !isImageFile(f));

  const allDrafts: ParsedQuestionDraft[] = [];
  let textPreview = '';

  // Handle pure image files: always preserve original images as-is
  if (imageFiles.length > 0) {
    onProgress?.(`正在读取 ${imageFiles.length} 张原始图片...`);
    const dataUrls = await Promise.all(imageFiles.map(readFileAsDataUrl));

    if (mode === 'local_only' || !aiReady) {
      dataUrls.forEach((dataUrl, idx) => {
        const f = imageFiles[idx];
        allDrafts.push({
          tempId: createId('draft'),
          numberLabel: String(idx + 1),
          type: 'short_answer',
          chapter: defaultChapter?.trim() || '默认章节',
          stem: `图片题 ${idx + 1}（${f.name}）`,
          images: [dataUrl],
          warnings: ['已原样贴入原图，请在右侧点击「编辑」补充题型和参考答案'],
          parseMethod: 'local_rule',
        });
      });
      warnings.push(
        `已将 ${imageFiles.length} 张图片原样贴为图片题。如需自动识别文字和选项（并同时保留原图），可在「设置」中配置 AI 视觉模型后切换「智能混合」模式。`,
      );
    } else {
      for (let i = 0; i < dataUrls.length; i++) {
        onProgress?.(`正在调用 AI 识别第 ${i + 1} / ${dataUrls.length} 张图片（并保留原图）...`);
        const aiDrafts = await parseWithAi(aiConfig, {
          images: [dataUrls[i]],
          answerText: answerText || undefined,
          defaultChapter,
        });
        usedAi = true;
        if (aiDrafts.length === 0) {
          allDrafts.push({
            tempId: createId('draft'),
            numberLabel: String(allDrafts.length + 1),
            type: 'short_answer',
            chapter: defaultChapter?.trim() || '默认章节',
            stem: `图片题（${imageFiles[i].name}）`,
            images: [dataUrls[i]],
            warnings: ['AI 未提取到文字，已原样保留原图，请手动编辑'],
            parseMethod: 'ai_vision',
          });
        } else {
          for (const d of aiDrafts) {
            allDrafts.push({
              ...d,
              images: d.images && d.images.length > 0 ? d.images : [dataUrls[i]],
            });
          }
        }
      }
    }
  }

  // Handle Word / PDF / Text files
  for (const file of docFiles) {
    onProgress?.(`正在读取文件：${file.name}...`);
    const extracted = await extractTextFromAnyFile(file);
    if (!textPreview && extracted.text) {
      textPreview = extracted.text.slice(0, 400);
    }

    const shouldUseVisionForPdf = Boolean(extracted.isScannedPdf && extracted.pdfBuffer);

    if (shouldUseVisionForPdf && extracted.pdfBuffer) {
      onProgress?.(`检测到扫描版 PDF「${file.name}」，正在渲染页面图片...`);
      const pageImages = await renderPdfPagesToImages(extracted.pdfBuffer, {
        maxPages: 20,
      });
      if (!aiReady || mode === 'local_only') {
        pageImages.forEach((pageImg, idx) => {
          allDrafts.push({
            tempId: createId('draft'),
            numberLabel: String(allDrafts.length + 1),
            type: 'short_answer',
            chapter: defaultChapter?.trim() || '默认章节',
            stem: `扫描件第 ${idx + 1} 页（${file.name}）`,
            images: [pageImg],
            warnings: ['扫描版 PDF 已原样贴为图片题，可编辑补答案或配置 AI 自动识别'],
            parseMethod: 'local_rule',
          });
        });
        warnings.push(
          `「${file.name}」疑似扫描版 PDF，已将 ${pageImages.length} 页原样贴为图片题。如需自动识别题目文字并保留原图，请在「设置」中配置 AI 视觉模型。`,
        );
        continue;
      }

      for (let pIdx = 0; pIdx < pageImages.length; pIdx++) {
        onProgress?.(
          `正在调用 AI 视觉模型识别「${file.name}」第 ${pIdx + 1} / ${pageImages.length} 页（并保留原图）...`,
        );
        const aiDrafts = await parseWithAi(aiConfig, {
          images: [pageImages[pIdx]],
          answerText: answerText || undefined,
          defaultChapter,
        });
        usedAi = true;
        if (aiDrafts.length === 0) {
          allDrafts.push({
            tempId: createId('draft'),
            numberLabel: String(allDrafts.length + 1),
            type: 'short_answer',
            chapter: defaultChapter?.trim() || '默认章节',
            stem: `扫描件第 ${pIdx + 1} 页（${file.name}）`,
            images: [pageImages[pIdx]],
            warnings: ['AI 未提取到文字，已原样保留原图'],
            parseMethod: 'ai_vision',
          });
        } else {
          for (const d of aiDrafts) {
            allDrafts.push({
              ...d,
              images: d.images && d.images.length > 0 ? d.images : [pageImages[pIdx]],
            });
          }
        }
      }
      continue;
    }

    if (mode === 'ai_force') {
      if (!aiReady) {
        throw new Error('强制 AI 模式需要配置 AI API（请在「设置」中填入模型与密钥）');
      }
      onProgress?.(`正在调用 AI 解析「${file.name}」...`);
      const aiDrafts = await parseWithAi(aiConfig, {
        text: extracted.text,
        answerText: answerText || undefined,
        defaultChapter,
      });
      usedAi = true;
      allDrafts.push(...aiDrafts);
      continue;
    }

    // Local rule parsing (free, fast, offline)
    onProgress?.(`正在用本地规则引擎免费解析「${file.name}」...`);
    const ruleRes = parseQuestionsByRules(extracted.text, {
      defaultChapter,
      imageMap: extracted.imageMap,
    });
    if (ruleRes.skippedSections.length > 0) {
      skippedSections.push(...ruleRes.skippedSections);
    }
    let fileDrafts = ruleRes.drafts;

    // Fallback to AI in auto mode if local rules extracted zero questions
    if (fileDrafts.length === 0 && mode === 'auto' && extracted.text.trim().length > 20) {
      if (aiReady) {
        onProgress?.(`本地规则未识别到题目，自动切换 AI 解析「${file.name}」...`);
        fileDrafts = await parseWithAi(aiConfig, {
          text: extracted.text,
          answerText: answerText || undefined,
          defaultChapter,
        });
        usedAi = true;
      } else {
        warnings.push(
          `本地规则未在「${file.name}」中识别到标准题号格式。可配置 AI API 开启智能识别，或检查文档排版。`,
        );
      }
    } else if (!answerFile && isLikelyAnswerOnlyDocument(extracted.text, fileDrafts)) {
      warnings.push(
        `检测到「${file.name}」更像是一份纯答案/解析卷（缺少选择题选项）。如有配套题目卷，请将题目卷放在左侧「题目文件」、本文件放在右侧「答案/解析文件」进行双文件合并导入。`,
      );
    }

    allDrafts.push(...fileDrafts);
  }

  // Dual-file answer merging for locally parsed drafts
  if (answerText && allDrafts.length > 0 && !usedAi) {
    onProgress?.('正在按题号合并答案文件...');
    const merged = mergeAnswerFileText(allDrafts, answerText);
    answerFileMatched = merged.matchedCount;
    return {
      drafts: merged.drafts,
      warnings,
      skippedSections,
      usedAi,
      answerFileMatched,
      extractedTextPreview: textPreview,
    };
  }

  return {
    drafts: allDrafts,
    warnings,
    skippedSections,
    usedAi,
    answerFileMatched,
    extractedTextPreview: textPreview,
  };
}
