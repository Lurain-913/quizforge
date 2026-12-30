import JSZip from 'jszip';
import type { AttemptRecord, Question, QuestionBank, ReviewCard } from '../types/models';
import { createId } from '../types/models';

export const QBANK_FORMAT_VERSION = 1;

export interface QbankManifest {
  format: 'quizforge-qbank';
  version: number;
  exportedAt: number;
  bankCount: number;
  questionCount: number;
  includesProgress: boolean;
}

export interface QbankProgressPayload {
  attempts: AttemptRecord[];
  reviewCards: ReviewCard[];
}

export interface QbankExportInput {
  banks: QuestionBank[];
  questions: Question[];
  attempts?: AttemptRecord[];
  reviewCards?: ReviewCard[];
  includeProgress?: boolean;
}

export interface QbankImportResult {
  banks: QuestionBank[];
  questions: Question[];
  attempts: AttemptRecord[];
  reviewCards: ReviewCard[];
  manifest: QbankManifest;
}

export async function exportQbankZip(input: QbankExportInput): Promise<Uint8Array> {
  const zip = new JSZip();
  const includeProgress = Boolean(input.includeProgress);

  // Extract inline base64 images into assets/ to keep JSON readable and compact
  const assetsFolder = zip.folder('assets');
  let imageCounter = 0;

  const extractImageRef = (dataUrl?: string): string | undefined => {
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return dataUrl;
    const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/.exec(dataUrl);
    if (!match) return dataUrl;
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1].replace('svg+xml', 'svg');
    imageCounter += 1;
    const fileName = `img_${imageCounter}.${ext}`;
    assetsFolder?.file(fileName, match[2], { base64: true });
    return `assets/${fileName}`;
  };

  const packedQuestions: Question[] = input.questions.map((q) => ({
    ...q,
    images: q.images?.map((img) => extractImageRef(img) ?? img),
    inlineImages: q.inlineImages
      ? Object.fromEntries(
          Object.entries(q.inlineImages).map(([k, v]) => [k, extractImageRef(v) ?? v]),
        )
      : undefined,
    options: q.options?.map((opt) => ({
      ...opt,
      image: opt.image ? extractImageRef(opt.image) : undefined,
    })),
    isFavorite: includeProgress ? q.isFavorite : false,
    inMistakeBook: includeProgress ? q.inMistakeBook : false,
    wrongCount: includeProgress ? q.wrongCount : 0,
    correctStreak: includeProgress ? q.correctStreak : 0,
    lastAttemptAt: includeProgress ? q.lastAttemptAt : undefined,
  }));

  const manifest: QbankManifest = {
    format: 'quizforge-qbank',
    version: QBANK_FORMAT_VERSION,
    exportedAt: Date.now(),
    bankCount: input.banks.length,
    questionCount: packedQuestions.length,
    includesProgress: includeProgress,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('banks.json', JSON.stringify(input.banks, null, 2));
  zip.file('questions.json', JSON.stringify(packedQuestions, null, 2));

  if (includeProgress) {
    const progress: QbankProgressPayload = {
      attempts: input.attempts ?? [],
      reviewCards: input.reviewCards ?? [],
    };
    zip.file('progress.json', JSON.stringify(progress, null, 2));
  }

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

function guessMimeFromPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

export async function importQbankZip(
  data: ArrayBuffer | Uint8Array,
  options?: { remapIds?: boolean },
): Promise<QbankImportResult> {
  const zip = await JSZip.loadAsync(data);
  const manifestFile = zip.file('manifest.json');
  const banksFile = zip.file('banks.json');
  const questionsFile = zip.file('questions.json');

  if (!manifestFile || !banksFile || !questionsFile) {
    throw new Error('无效的 .qbank 文件：缺少 manifest.json / banks.json / questions.json');
  }

  const manifest = JSON.parse(await manifestFile.async('string')) as QbankManifest;
  if (manifest.format !== 'quizforge-qbank') {
    throw new Error('不支持的文件格式标记');
  }

  const rawBanks = JSON.parse(await banksFile.async('string')) as QuestionBank[];
  const rawQuestions = JSON.parse(await questionsFile.async('string')) as Question[];
  const progressFile = zip.file('progress.json');
  const rawProgress: QbankProgressPayload = progressFile
    ? (JSON.parse(await progressFile.async('string')) as QbankProgressPayload)
    : { attempts: [], reviewCards: [] };

  // Restore embedded images back to data URLs
  const assetCache = new Map<string, string>();
  const resolveAsset = async (ref?: string): Promise<string | undefined> => {
    if (!ref) return undefined;
    if (!ref.startsWith('assets/')) return ref;
    if (assetCache.has(ref)) return assetCache.get(ref);
    const file = zip.file(ref);
    if (!file) return undefined;
    const base64 = await file.async('base64');
    const url = `data:${guessMimeFromPath(ref)};base64,${base64}`;
    assetCache.set(ref, url);
    return url;
  };

  const bankIdMap = new Map<string, string>();
  const questionIdMap = new Map<string, string>();
  const remap = options?.remapIds ?? true;

  const banks: QuestionBank[] = rawBanks.map((b) => {
    const newId = remap ? createId('bank') : b.id;
    bankIdMap.set(b.id, newId);
    return {
      ...b,
      id: newId,
      updatedAt: Date.now(),
    };
  });

  const questions: Question[] = [];
  for (const q of rawQuestions) {
    const newQId = remap ? createId('q') : q.id;
    questionIdMap.set(q.id, newQId);
    const newBankId = bankIdMap.get(q.bankId) ?? q.bankId;

    const images: string[] = [];
    if (q.images) {
      for (const img of q.images) {
        const resolved = await resolveAsset(img);
        if (resolved) images.push(resolved);
      }
    }

    let inlineImages: Record<string, string> | undefined;
    if (q.inlineImages) {
      inlineImages = {};
      for (const [key, val] of Object.entries(q.inlineImages)) {
        const resolved = await resolveAsset(val);
        if (resolved) inlineImages[key] = resolved;
      }
      if (Object.keys(inlineImages).length === 0) inlineImages = undefined;
    }

    const optionsResolved = q.options
      ? await Promise.all(
          q.options.map(async (opt) => ({
            ...opt,
            image: opt.image ? await resolveAsset(opt.image) : undefined,
          })),
        )
      : undefined;

    questions.push({
      ...q,
      id: newQId,
      bankId: newBankId,
      images: images.length > 0 ? images : undefined,
      inlineImages,
      options: optionsResolved,
      updatedAt: Date.now(),
    });
  }

  const attempts: AttemptRecord[] = rawProgress.attempts
    .filter((a) => questionIdMap.has(a.questionId))
    .map((a) => ({
      ...a,
      id: remap ? createId('att') : a.id,
      questionId: questionIdMap.get(a.questionId)!,
      bankId: bankIdMap.get(a.bankId) ?? a.bankId,
    }));

  const reviewCards: ReviewCard[] = rawProgress.reviewCards
    .filter((c) => questionIdMap.has(c.questionId))
    .map((c) => ({
      ...c,
      questionId: questionIdMap.get(c.questionId)!,
      bankId: bankIdMap.get(c.bankId) ?? c.bankId,
    }));

  return { banks, questions, attempts, reviewCards, manifest };
}
