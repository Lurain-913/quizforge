import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfExtractResult {
  pageCount: number;
  pagesText: string[];
  text: string;
  avgCharsPerPage: number;
  isLikelyScanned: boolean;
  images: string[];
  imageMap: Record<string, string>;
}

type Matrix6 = [number, number, number, number, number, number];

function multiplyMatrix(a: Matrix6, b: Matrix6): Matrix6 {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

interface PdfImageObjectLike {
  width?: number;
  height?: number;
  kind?: number;
  data?: Uint8Array | Uint8ClampedArray;
  bitmap?: ImageBitmap;
}

function pdfImageObjToDataUrl(raw: unknown): string | null {
  if (!raw || typeof document === 'undefined') return null;
  const img = raw as PdfImageObjectLike;
  const width = img.width ?? img.bitmap?.width ?? 0;
  const height = img.height ?? img.bitmap?.height ?? 0;
  if (width < 48 || height < 48) return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (img.bitmap) {
    ctx.drawImage(img.bitmap, 0, 0);
  } else if (raw instanceof ImageBitmap || raw instanceof HTMLImageElement || raw instanceof HTMLCanvasElement) {
    ctx.drawImage(raw as CanvasImageSource, 0, 0);
  } else if (img.data && img.data.length > 0) {
    const imageData = ctx.createImageData(width, height);
    const dst = imageData.data;
    const src = img.data;
    const pixelCount = width * height;
    const kind = img.kind ?? 2;

    if (kind === 3 || src.length === pixelCount * 4) {
      // RGBA
      dst.set(src.subarray(0, pixelCount * 4));
    } else if (kind === 2 || src.length === pixelCount * 3) {
      // RGB
      for (let i = 0, j = 0; i < pixelCount; i++, j += 3) {
        const d = i * 4;
        dst[d] = src[j];
        dst[d + 1] = src[j + 1];
        dst[d + 2] = src[j + 2];
        dst[d + 3] = 255;
      }
    } else if (kind === 1 || src.length === pixelCount) {
      // Grayscale
      for (let i = 0; i < pixelCount; i++) {
        const d = i * 4;
        const v = src[i];
        dst[d] = v;
        dst[d + 1] = v;
        dst[d + 2] = v;
        dst[d + 3] = 255;
      }
    } else {
      return null;
    }
    ctx.putImageData(imageData, 0, 0);
  } else {
    return null;
  }

  // Use JPEG for large photos/screenshots to keep IndexedDB lean, PNG for crisp diagrams
  if (width > 800) {
    return canvas.toDataURL('image/jpeg', 0.85);
  }
  return canvas.toDataURL('image/png');
}

export async function extractPdfText(
  data: ArrayBuffer | Uint8Array,
): Promise<PdfExtractResult> {
  const bytes = data instanceof Uint8Array ? data.slice() : new Uint8Array(data.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const pdf = await loadingTask.promise;

  const pagesText: string[] = [];
  const images: string[] = [];
  const imageMap: Record<string, string> = {};
  let totalChars = 0;

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const positionedItems: Array<{ y: number; order: number; text: string }> = [];
    let order = 0;

    let currentLine = '';
    let lineY = 0;
    let lastY: number | null = null;

    const flushLine = () => {
      const trimmed = currentLine.trim();
      if (trimmed) {
        positionedItems.push({ y: lineY, order: order++, text: trimmed });
      }
      currentLine = '';
    };

    for (const item of content.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      const transform = item.transform;
      const y = Array.isArray(transform) ? transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        flushLine();
        currentLine = str;
        lineY = y;
      } else {
        if (currentLine === '' && y !== null) lineY = y;
        currentLine +=
          currentLine && str && !currentLine.endsWith(' ') && !str.startsWith(' ')
            ? ` ${str}`
            : str;
      }
      if (y !== null) lastY = y;
      if ('hasEOL' in item && item.hasEOL) {
        flushLine();
        lastY = null;
      }
    }
    flushLine();

    const pageTextChars = positionedItems.reduce(
      (sum, it) => sum + it.text.replace(/\s+/g, '').length,
      0,
    );
    totalChars += pageTextChars;

    // Extract embedded images on hybrid text+image PDF pages
    if (typeof document !== 'undefined' && pageTextChars >= 20) {
      try {
        const opList = await page.getOperatorList();
        const OPS = pdfjsLib.OPS;
        const ctmStack: Matrix6[] = [];
        let ctm: Matrix6 = [1, 0, 0, 1, 0, 0];
        const seenNames = new Set<string>();

        for (let i = 0; i < opList.fnArray.length; i++) {
          const fn = opList.fnArray[i];
          const args = opList.argsArray[i];

          if (fn === OPS.save) {
            ctmStack.push([...ctm]);
          } else if (fn === OPS.restore) {
            const popped = ctmStack.pop();
            if (popped) ctm = popped;
          } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
            ctm = multiplyMatrix(ctm, args.slice(0, 6) as Matrix6);
          } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
            if (images.length >= 40) continue;
            let rawObj: unknown = null;
            if (fn === OPS.paintInlineImageXObject) {
              rawObj = args?.[0];
            } else {
              const name = args?.[0];
              if (typeof name !== 'string' || seenNames.has(name)) continue;
              seenNames.add(name);
              try {
                rawObj = page.objs.get(name);
              } catch {
                try {
                  rawObj = page.commonObjs.get(name);
                } catch {
                  rawObj = null;
                }
              }
            }

            const dataUrl = pdfImageObjToDataUrl(rawObj);
            if (!dataUrl) continue;

            const token = `[[QF_IMG_${images.length}]]`;
            images.push(dataUrl);
            imageMap[token] = dataUrl;
            // In PDF coordinates, image y anchor is ctm[5] (bottom-left); use top of image box for reading order
            const imgTopY = ctm[5] + Math.max(0, ctm[3]);
            positionedItems.push({ y: imgTopY, order: order++, text: token });
          }
        }
      } catch {
        // Never fail PDF text extraction because of an unusual embedded image
      }
    }

    // Sort top-to-bottom (higher PDF y appears earlier on page)
    positionedItems.sort((a, b) => (Math.abs(b.y - a.y) > 6 ? b.y - a.y : a.order - b.order));
    const pageStr = positionedItems.map((it) => it.text).join('\n');
    pagesText.push(pageStr);
  }

  const avgCharsPerPage = pdf.numPages > 0 ? totalChars / pdf.numPages : 0;
  const isLikelyScanned = avgCharsPerPage < 30;

  return {
    pageCount: pdf.numPages,
    pagesText,
    text: pagesText.join('\n\n'),
    avgCharsPerPage,
    isLikelyScanned,
    images,
    imageMap,
  };
}

export async function renderPdfPagesToImages(
  data: ArrayBuffer | Uint8Array,
  options?: { maxPages?: number; scale?: number; quality?: number },
): Promise<string[]> {
  const maxPages = options?.maxPages ?? 20;
  const scale = options?.scale ?? 1.6;
  const quality = options?.quality ?? 0.85;

  const bytes = data instanceof Uint8Array ? data.slice() : new Uint8Array(data.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const pdf = await loadingTask.promise;

  const count = Math.min(pdf.numPages, maxPages);
  const images: string[] = [];

  for (let pageNum = 1; pageNum <= count; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;
    images.push(canvas.toDataURL('image/jpeg', quality));
  }

  return images;
}
