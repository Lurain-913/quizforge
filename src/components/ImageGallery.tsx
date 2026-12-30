import React, { useEffect, useState } from 'react';
import { X, ZoomIn } from 'lucide-react';

interface ImageGalleryProps {
  images: string[];
  compact?: boolean;
  onRemove?: (index: number) => void;
}

export const ImageGallery: React.FC<ImageGalleryProps> = ({
  images,
  compact = false,
  onRemove,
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

  if (!images || images.length === 0) return null;

  return (
    <>
      <div className="flex flex-wrap gap-2.5">
        {images.map((src, i) => (
          <div
            key={`${i}-${src.slice(-16)}`}
            className="relative group rounded-xl bg-white p-1.5 overflow-hidden"
          >
            <button
              type="button"
              onClick={() => setLightboxSrc(src)}
              className="block cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-indigo-500 rounded-lg bg-white"
              title="点击放大查看原图"
            >
              <img
                src={src}
                alt={`题目配图 ${i + 1}`}
                className={`${compact ? 'max-h-32 max-w-[220px]' : 'max-h-64 max-w-full'} object-contain block bg-white`}
              />
              <span className="absolute bottom-2 right-2 p-1 rounded-md bg-slate-900/60 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                <ZoomIn className="w-3.5 h-3.5" />
              </span>
            </button>

            {onRemove && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(i);
                }}
                aria-label={`删除配图 ${i + 1}`}
                title="删除配图"
                className="absolute top-1 right-1 p-1 rounded-full bg-rose-600/90 hover:bg-rose-700 text-white shadow-xs transition-opacity"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ))}
      </div>

      {lightboxSrc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxSrc(null)}
          role="dialog"
          aria-modal="true"
          aria-label="原图预览"
        >
          <button
            type="button"
            onClick={() => setLightboxSrc(null)}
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
