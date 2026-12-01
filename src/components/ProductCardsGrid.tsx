import React, { useState } from 'react';
import { ShoppingBag } from 'lucide-react';
import { ProductCardItem } from '../types/chat.ts';
import { FollowUpLanguage } from '../utils/followUpParser.ts';

interface ProductCardsGridProps {
  products: ProductCardItem[];
  languageHint?: FollowUpLanguage;
}

const ProductRow: React.FC<{
  product: ProductCardItem;
  index: number;
  languageHint: FollowUpLanguage;
}> = ({ product, index, languageHint }) => {
  const [imgError, setImgError] = useState(false);

  const isHindi = languageHint === 'hi';
  const hasNamedPlatform =
    Boolean(product.platform) &&
    product.platform !== 'Store' &&
    product.platform !== 'Official Store';

  const ctaLabel = isHindi
    ? hasNamedPlatform
      ? `${product.platform} पर देखें`
      : product.platform === 'Official Store'
      ? 'ऑफिशियल स्टोर पर देखें'
      : 'प्रोडक्ट देखें'
    : hasNamedPlatform
    ? `View on ${product.platform}`
    : product.platform === 'Official Store'
    ? 'View Official Store'
    : 'View Product';

  const badgeLabel =
    product.badge === 'BEST PICK'
      ? 'Best shortlist'
      : product.badge === 'BEST VALUE'
      ? 'Best value'
      : null;

  return (
    <div
      data-testid={`product-card-${index}`}
      className="flex items-start gap-4 py-4 first:pt-2 last:pb-3"
    >
      {/* Crisp Rounded White Product Image Tile (Left — matches editorial reference) */}
      <a
        href={product.productUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="flex h-[112px] w-[112px] sm:h-[124px] sm:w-[124px] shrink-0 items-center justify-center overflow-hidden rounded-[20px] bg-white p-2 border border-[#E7E5E4]/80 dark:border-white/10 shadow-xs transition-transform duration-200 hover:scale-[1.02]"
      >
        {product.imageUrl && !imgError ? (
          <img
            src={product.imageUrl}
            alt={product.name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 text-[#71717A]">
            <ShoppingBag className="h-7 w-7 opacity-60" />
            <span className="text-[10px] font-medium">{product.platform}</span>
          </div>
        )}
      </a>

      {/* Clean Editorial Product Details (Right) */}
      <div className="min-w-0 flex-1 space-y-1.5">
        <h4 className="text-[15.5px] sm:text-[16.5px] font-bold leading-[1.32] text-[#18181B] dark:text-white line-clamp-2">
          {index + 1}. {product.name}
        </h4>

        {badgeLabel && (
          <div className="pt-0.5">
            <span className="inline-block rounded-lg bg-emerald-500/18 px-2.5 py-0.5 text-[11.5px] font-semibold text-emerald-700 dark:text-[#22C55E]">
              {badgeLabel}
            </span>
          </div>
        )}

        {/* Verified Live Price in Bold Emerald Green (Never Fabricated) */}
        <div className="pt-0.5">
          {product.price ? (
            <span className="text-[18px] font-bold leading-none tabular-nums text-emerald-600 dark:text-[#22C55E]">
              {product.price}
            </span>
          ) : (
            <span className="text-[13px] font-medium text-emerald-600/90 dark:text-[#22C55E]/90">
              {isHindi
                ? `${product.platform} पर लाइव कीमत देखें`
                : `Check live price on ${product.platform}`}
            </span>
          )}
        </div>

        {/* Verified Rating & Review Count */}
        {product.rating && (
          <div className="text-[13.5px] leading-snug text-[#3F3F46] dark:text-[#E4E4E7]">
            <span>{product.rating}★</span>
            {product.reviewCount && (
              <span>
                {' '}
                · {product.reviewCount}
              </span>
            )}
          </div>
        )}

        {/* Verified Size / Variant Availability */}
        {product.variantInfo && (
          <div className="text-[13.5px] leading-snug text-[#52525B] dark:text-[#D4D4D8]">
            {product.variantInfo}
          </div>
        )}

        {/* Dotted-Underline Direct Shopping Link */}
        <div className="pt-1">
          <a
            href={product.productUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[14px] font-medium text-[#18181B] dark:text-[#F4F4F5] underline decoration-dotted underline-offset-[5px] decoration-[#71717A] dark:decoration-[#A1A1AA] hover:text-[var(--nova-accent-text)] transition-colors"
          >
            <span>{ctaLabel}</span>
            <span aria-hidden="true" className="text-[12px] no-underline">
              ↗
            </span>
          </a>
        </div>
      </div>
    </div>
  );
};

export const ProductCardsGrid: React.FC<ProductCardsGridProps> = ({
  products,
  languageHint = 'en',
}) => {
  if (!Array.isArray(products) || products.length === 0) return null;

  const displayed = products.slice(0, 4);
  const headingText =
    languageHint === 'hi'
      ? `मेरी Top ${displayed.length} पसंद`
      : `My Top ${displayed.length} Picks`;

  return (
    <div data-testid="product-cards-grid" className="my-2.5">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[18px] font-bold tracking-tight text-[#18181B] dark:text-white">
          {headingText}
        </h3>
        <ShoppingBag className="h-4.5 w-4.5 nova-accent-text shrink-0" />
      </div>

      <div className="divide-y divide-[#E7E5E4]/80 dark:divide-white/[0.1]">
        {displayed.map((product, idx) => (
          <ProductRow
            key={product.id || `${product.productUrl}-${idx}`}
            product={product}
            index={idx}
            languageHint={languageHint}
          />
        ))}
      </div>
    </div>
  );
};
