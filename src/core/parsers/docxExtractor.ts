import JSZip from 'jszip';

export interface DocxExtractResult {
  text: string;
  paragraphs: string[];
  images: string[]; // data URLs extracted from word/media/*
  imageMap: Record<string, string>; // base token ([[QF_IMG_0]]) -> data URL
}

function guessMime(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/png';
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function normalizeRelTarget(target: string): string {
  const cleaned = target.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (cleaned.startsWith('word/')) return cleaned;
  return `word/${cleaned.replace(/^\.\//, '')}`;
}

function emuCyToDisplayHeightPx(cyRaw: string | null | undefined): number | null {
  if (!cyRaw) return null;
  const cy = Number(cyRaw);
  if (!Number.isFinite(cy) || cy <= 0) return null;
  // 1 inch = 914400 EMU = 96 px -> 1 px = 9525 EMU. Scale up slightly for comfortable reading.
  const px = Math.round((cy / 9525) * 1.35);
  return Math.min(260, Math.max(15, px));
}

function formatInlineToken(baseToken: string, heightPx: number | null): string {
  if (!heightPx) return baseToken;
  // [[QF_IMG_0]] -> [[QF_IMG_0:18]]
  return `${baseToken.slice(0, -2)}:${heightPx}]]`;
}

async function buildRelImageMap(
  zip: JSZip,
): Promise<{
  ridToToken: Map<string, string>;
  imageMap: Record<string, string>;
  images: string[];
}> {
  const ridToToken = new Map<string, string>();
  const imageMap: Record<string, string> = {};
  const images: string[] = [];
  const pathToToken = new Map<string, string>();

  const loadMedia = async (zipPath: string): Promise<string | null> => {
    const existing = pathToToken.get(zipPath);
    if (existing) return existing;
    const file = zip.file(zipPath);
    if (!file || file.dir) return null;
    if (!/\.(png|jpe?g|webp|gif|bmp)$/i.test(zipPath)) return null;
    const base64 = await file.async('base64');
    const dataUrl = `data:${guessMime(zipPath)};base64,${base64}`;
    const token = `[[QF_IMG_${images.length}]]`;
    images.push(dataUrl);
    imageMap[token] = dataUrl;
    pathToToken.set(zipPath, token);
    return token;
  };

  const relsFile = zip.file('word/_rels/document.xml.rels');
  if (relsFile) {
    const relsXml = await relsFile.async('string');
    const relRegex = /<Relationship\b[^>]*>/g;
    let m: RegExpExecArray | null;
    while ((m = relRegex.exec(relsXml)) !== null) {
      const tag = m[0];
      const idMatch = /\bId="([^"]+)"/.exec(tag);
      const targetMatch = /\bTarget="([^"]+)"/.exec(tag);
      const typeMatch = /\bType="([^"]+)"/.exec(tag);
      if (!idMatch || !targetMatch) continue;
      if (typeMatch && !/\/image$/i.test(typeMatch[1]) && !/\bmedia\//i.test(targetMatch[1])) {
        continue;
      }
      const zipPath = normalizeRelTarget(targetMatch[1]);
      const token = await loadMedia(zipPath);
      if (token) {
        ridToToken.set(idMatch[1], token);
      }
    }
  }

  // Also include any unreferenced media files (do not cap low so formula-heavy exams stay complete)
  const mediaEntries = Object.keys(zip.files)
    .filter(
      (k) =>
        k.startsWith('word/media/') &&
        /\.(png|jpe?g|webp|gif|bmp)$/i.test(k) &&
        !zip.files[k].dir,
    )
    .sort();
  for (const key of mediaEntries.slice(0, 500)) {
    await loadMedia(key);
  }

  return { ridToToken, imageMap, images };
}

function readDrawingTokensFromElement(
  el: Element,
  ridToToken: Map<string, string>,
): string[] {
  const extents = Array.from(el.getElementsByTagName('wp:extent'));
  const heightPx =
    extents.length > 0
      ? emuCyToDisplayHeightPx(extents[0].getAttribute('cy'))
      : null;

  const tokens: string[] = [];
  const seen = new Set<string>();

  const pushRid = (rid: string | null) => {
    if (!rid) return;
    const base = ridToToken.get(rid);
    if (!base || seen.has(base)) return;
    seen.add(base);
    tokens.push(formatInlineToken(base, heightPx));
  };

  const blips = Array.from(el.getElementsByTagName('a:blip'));
  for (const b of blips) {
    pushRid(b.getAttribute('r:embed') ?? b.getAttribute('embed'));
  }
  const vmls = Array.from(el.getElementsByTagName('v:imagedata'));
  for (const v of vmls) {
    pushRid(v.getAttribute('r:id') ?? v.getAttribute('id'));
  }
  return tokens;
}

function readParagraphContent(
  p: Element,
  ridToToken: Map<string, string>,
): string {
  const parts: string[] = [];
  const walk = (el: Node) => {
    if (el.nodeType !== 1) return;
    const elem = el as Element;
    const tag = elem.tagName;
    if (tag === 'w:t' || tag === 't') {
      parts.push(elem.textContent ?? '');
      return;
    }
    if (tag === 'w:tab' || tag === 'tab') {
      parts.push('\t');
      return;
    }
    if (tag === 'w:br' || tag === 'br' || tag === 'w:cr' || tag === 'cr') {
      parts.push('\n');
      return;
    }
    if (tag === 'w:del' || tag === 'del') {
      return; // Skip tracked deletions
    }
    if (tag === 'w:drawing' || tag === 'drawing' || tag === 'w:pict' || tag === 'pict') {
      const toks = readDrawingTokensFromElement(elem, ridToToken);
      for (const t of toks) parts.push(t);
      return;
    }
    for (let i = 0; i < elem.childNodes.length; i++) {
      walk(elem.childNodes[i]);
    }
  };
  walk(p);
  return parts.join('').replace(/\u00a0/g, ' ');
}

function readDrawingTokensFromXml(
  drawXml: string,
  ridToToken: Map<string, string>,
): string[] {
  const extMatch = /<wp:extent\b[^>]*\bcy="(\d+)"/.exec(drawXml);
  const heightPx = extMatch ? emuCyToDisplayHeightPx(extMatch[1]) : null;
  const tokens: string[] = [];
  const seen = new Set<string>();
  const pushRid = (rid: string) => {
    const base = ridToToken.get(rid);
    if (!base || seen.has(base)) return;
    seen.add(base);
    tokens.push(formatInlineToken(base, heightPx));
  };
  const blipRegex = /<a:blip\b[^>]*\br:embed="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = blipRegex.exec(drawXml)) !== null) pushRid(m[1]);
  const vmlRegex = /<v:imagedata\b[^>]*\br:id="([^"]+)"/g;
  while ((m = vmlRegex.exec(drawXml)) !== null) pushRid(m[1]);
  return tokens;
}

function readParagraphContentFromXml(
  pXml: string,
  ridToToken: Map<string, string>,
): string {
  // Remove tracked deletions first
  const cleaned = pXml
    .replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '')
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:br\b[^>]*\/>/g, '\n');

  const parts: string[] = [];
  const tokenRegex =
    /<w:drawing\b[^>]*>[\s\S]*?<\/w:drawing>|<w:pict\b[^>]*>[\s\S]*?<\/w:pict>|<w:t\b[^>]*>([\s\S]*?)<\/w:t>|\n|\t/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(cleaned)) !== null) {
    const full = m[0];
    if (full.startsWith('<w:drawing') || full.startsWith('<w:pict')) {
      const toks = readDrawingTokensFromXml(full, ridToToken);
      for (const tok of toks) parts.push(tok);
    } else if (m[1] !== undefined) {
      parts.push(decodeXmlEntities(m[1]));
    } else {
      parts.push(full);
    }
  }
  return parts.join('').replace(/\u00a0/g, ' ').trim();
}

function extractParagraphsFromXmlString(
  xml: string,
  ridToToken: Map<string, string>,
): string[] {
  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(xml, 'application/xml');
      const parseErr = doc.getElementsByTagName('parsererror');
      if (parseErr.length === 0) {
        const body =
          doc.getElementsByTagName('w:body')[0] ??
          doc.getElementsByTagName('body')[0];
        if (body) {
          const lines: string[] = [];
          const walkChildren = (parent: Element) => {
            for (let i = 0; i < parent.children.length; i++) {
              const node = parent.children[i];
              const tag = node.tagName;
              if (tag === 'w:p' || tag === 'p') {
                const text = readParagraphContent(node, ridToToken).trim();
                if (text) lines.push(text);
              } else if (tag === 'w:tbl' || tag === 'tbl') {
                const rows = Array.from(node.children).filter(
                  (c) => c.tagName === 'w:tr' || c.tagName === 'tr',
                );
                for (const row of rows) {
                  const cells = Array.from(row.children).filter(
                    (c) => c.tagName === 'w:tc' || c.tagName === 'tc',
                  );
                  const cellTexts = cells.map((cell) => {
                    const ps = Array.from(cell.getElementsByTagName('w:p'));
                    return ps
                      .map((p) => readParagraphContent(p, ridToToken).trim())
                      .filter(Boolean)
                      .join(' / ');
                  });
                  const rowLine = cellTexts.filter(Boolean).join(' | ');
                  if (rowLine) lines.push(rowLine);
                }
              } else if (
                tag === 'w:sdt' ||
                tag === 'sdt' ||
                tag === 'w:sdtContent' ||
                tag === 'sdtContent'
              ) {
                walkChildren(node);
              }
            }
          };
          walkChildren(body);
          if (lines.length > 0) return lines;
        }
      }
    } catch {
      // Fallback to table-aware regex extractor
    }
  }

  // Table-aware regex fallback for pure Node.js smoke tests or malformed XML
  const paragraphs: string[] = [];
  const blockRegex = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  let bm: RegExpExecArray | null;
  while ((bm = blockRegex.exec(xml)) !== null) {
    const block = bm[0];
    if (block.startsWith('<w:tbl')) {
      const rows = block.match(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g) ?? [];
      for (const rowXml of rows) {
        const cells = rowXml.match(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g) ?? [];
        const cellTexts = cells.map((cellXml) => {
          const ps = cellXml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) ?? [];
          return ps
            .map((pXml) => readParagraphContentFromXml(pXml, ridToToken))
            .filter(Boolean)
            .join(' / ');
        });
        const rowLine = cellTexts.filter(Boolean).join(' | ');
        if (rowLine) paragraphs.push(rowLine);
      }
    } else {
      const text = readParagraphContentFromXml(block, ridToToken);
      if (text) {
        for (const sub of text.split('\n')) {
          if (sub.trim()) paragraphs.push(sub.trim());
        }
      }
    }
  }
  return paragraphs;
}

export async function extractDocx(
  data: ArrayBuffer | Uint8Array,
): Promise<DocxExtractResult> {
  const zip = await JSZip.loadAsync(data);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('无效的 .docx 文件：未找到 word/document.xml');
  }

  const { ridToToken, imageMap, images } = await buildRelImageMap(zip);
  const xml = await docFile.async('string');
  const rawParagraphs = extractParagraphsFromXmlString(xml, ridToToken);
  const paragraphs: string[] = [];
  for (const p of rawParagraphs) {
    for (const line of p.split('\n')) {
      const trimmed = line.trim();
      if (trimmed) paragraphs.push(trimmed);
    }
  }

  return {
    text: paragraphs.join('\n'),
    paragraphs,
    images,
    imageMap,
  };
}
