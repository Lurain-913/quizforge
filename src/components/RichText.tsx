import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

interface RichTextProps {
  text?: string;
  inlineImages?: Record<string, string>;
  className?: string;
}

const INLINE_IMG_SPLIT_REGEX = /(\[\[IMG:[a-zA-Z0-9_]+(?::\d+)?\]\])/g;
const INLINE_IMG_PARSE_REGEX = /^\[\[IMG:([a-zA-Z0-9_]+)(?::(\d+))?\]\]$/;

export const RichText: React.FC<RichTextProps> = ({
  text,
  inlineImages,
  className,
}) => {
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!lightboxSrc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setLightboxSrc(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxSrc]);

  if (!text) return null;

  const hasTokens = text.includes('[[IMG:') && inlineImages && Object.keys(inlineImages).length > 0;
  if (!hasTokens) {
    return <span className={className}>{text}</span>;
  }

  const parts = text.split(INLINE_IMG_SPLIT_REGEX);

  return (
    <>
      <span className={className}>
        {parts.map((part, idx) => {
          const match = INLINE_IMG_PARSE_REGEX.exec(part);
          if (!match) {
            return <React.Fragment key={idx}>{part}</React.Fragment>;
          }
          const src = inlineImages?.[match[1]];
          if (!src) return null;
          const heightPx = match[2] ? Number(match[2]) : null;
          return (
            <img
              key={idx}
              src={src}
              alt="公式或插图"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxSrc(src);
              }}
              style={
                heightPx && Number.isFinite(heightPx)
                  ? { height: `${heightPx}px`, width: 'auto' }
                  : { maxHeight: '2.2em', width: 'auto' }
              }
              className="inline-block align-middle mx-0.5 my-0.5 bg-white rounded-xs px-1 py-0.5 max-w-full object-contain cursor-zoom-in"
            />
          );
        })}
      </span>

      {lightboxSrc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxSrc(null);
          }}
          role="dialog"
          aria-modal="true"
          aria-label="原图预览"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxSrc(null);
            }}
            aria-label="关闭预览"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxSrc}
            alt="原图放大预览"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[92vw] object-contain rounded-lg shadow-2xl bg-white p-3"
          />
        </div>
      )}
    </>
  );
};
