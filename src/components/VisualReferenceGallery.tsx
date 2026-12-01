import React, { useState } from 'react';
import { ExternalLink, X, ZoomIn, Image as ImageIcon } from 'lucide-react';
import { VisualReferenceImage } from '../types/chat.ts';
import { apiUrl } from '../utils/apiBase.ts';

interface VisualReferenceGalleryProps {
  images: VisualReferenceImage[];
}

interface ImageTileProps {
  image: VisualReferenceImage;
  onOpen: (image: VisualReferenceImage, resolvedSrc: string) => void;
  onHide: (id: string) => void;
}

const VisualImageTile: React.FC<ImageTileProps> = ({ image, onOpen, onHide }) => {
  const [stage, setStage] = useState<'primary' | 'thumbnail' | 'proxy' | 'failed'>('primary');

  const currentSrc =
    stage === 'primary'
      ? image.imageUrl
      : stage === 'thumbnail' && image.thumbnailUrl
      ? image.thumbnailUrl
      : stage === 'proxy'
      ? apiUrl(`/api/image-proxy?url=${encodeURIComponent(image.imageUrl)}`)
      : '';

  if (stage === 'failed' || !currentSrc) return null;

  const handleError = () => {
    if (stage === 'primary' && image.thumbnailUrl && image.thumbnailUrl !== image.imageUrl) {
      setStage('thumbnail');
    } else if (stage === 'primary' || stage === 'thumbnail') {
      setStage('proxy');
    } else {
      setStage('failed');
      onHide(image.id);
    }
  };

  return (
    <button
      type="button"
      onClick={() => onOpen(image, currentSrc)}
      className="group relative flex w-[210px] sm:w-[225px] shrink-0 flex-col overflow-hidden rounded-2xl border border-[#E7E5E4] dark:border-white/12 bg-white dark:bg-[#141820] text-left shadow-xs hover:shadow-md hover:border-[var(--nova-accent-border)] transition-all cursor-pointer"
    >
      {/* Light neutral canvas behind scientific diagrams so transparent PNG/SVG labels stay 100% legible in Dark Mode */}
      <div className="relative h-[132px] w-full overflow-hidden bg-[#F8FAFC] dark:bg-[#F3F4F6] flex items-center justify-center p-1.5">
        <img
          src={currentSrc}
          alt={image.title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={handleError}
          className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <span className="pointer-events-none absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-xs">
          <ZoomIn className="h-3.5 w-3.5" />
        </span>
      </div>
      <div className="flex flex-col gap-0.5 px-3 py-2 bg-white dark:bg-[#141820]">
        <span className="line-clamp-1 text-[12px] font-medium text-[#18181B] dark:text-[#F4F4F5]">
          {image.title}
        </span>
        <span className="line-clamp-1 text-[10.5px] text-[#71717A] dark:text-[#9CA3AF]">
          {image.sourceName}
        </span>
      </div>
    </button>
  );
};

/**
 * Clean horizontal visual reference & diagram strip fetched live from Google/Bing/Wikimedia
 * to make educational, scientific, and conceptual explanations immediately clear.
 */
export const VisualReferenceGallery: React.FC<VisualReferenceGalleryProps> = ({ images }) => {
  const [hiddenIds, setHiddenIds] = useState<Record<string, boolean>>({});
  const [lightbox, setLightbox] = useState<{ image: VisualReferenceImage; src: string } | null>(null);

  const visibleImages = images.filter((img) => !hiddenIds[img.id]);
  if (visibleImages.length === 0) return null;

  return (
    <>
      <div data-testid="visual-reference-gallery" className="mb-3.5 mt-0.5">
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-[#71717A] dark:text-[#9CA3AF]">
          <ImageIcon className="h-3.5 w-3.5 nova-accent-text" />
          <span>Visual Diagrams &amp; Reference</span>
        </div>

        <div className="flex gap-2.5 overflow-x-auto pb-1.5 -mx-1 px-1 [scrollbar-width:thin]">
          {visibleImages.map((img) => (
            <VisualImageTile
              key={img.id}
              image={img}
              onOpen={(selected, src) => setLightbox({ image: selected, src })}
              onHide={(id) => setHiddenIds((prev) => ({ ...prev, [id]: true }))}
            />
          ))}
        </div>
      </div>

      {/* Tap-to-zoom Lightbox Modal */}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.image.title}
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-white/15 bg-white dark:bg-[#12161E] shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#E7E5E4] dark:border-white/10 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[#18181B] dark:text-white">
                  {lightbox.image.title}
                </p>
                <p className="truncate text-xs text-[#71717A] dark:text-[#9CA3AF]">
                  {lightbox.image.sourceName}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={lightbox.image.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E7E5E4] dark:border-white/15 px-3 py-1.5 text-xs font-medium text-[#18181B] dark:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.08] transition-colors"
                >
                  <span>Source</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  aria-label="Close image preview"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[#71717A] hover:bg-black/[0.06] dark:text-white/80 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-1 items-center justify-center overflow-auto bg-[#F8FAFC] dark:bg-[#F3F4F6] p-4">
              <img
                src={lightbox.src}
                alt={lightbox.image.title}
                referrerPolicy="no-referrer"
                className="max-h-[72vh] w-auto max-w-full object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
