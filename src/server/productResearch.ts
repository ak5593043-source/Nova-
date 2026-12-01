import type { ProductCardItem } from '../types/chat.ts';
import { getGeminiClient, getGroqClient } from './groq.ts';
import {
  type SearchResult,
  type BingProductImageHit,
  type BingShoppingHit,
  queryBingProductImages,
  queryBingShopping,
  queryGoogleNewsRss,
  queryBingNewsRss,
  getHostname,
  isSafePublicHttpUrl,
  isGeminiGroundingCoolingDown,
  recordGeminiGroundingFailure,
  isGroqSearchCoolingDown,
  recordGroqSearchFailure,
  extractResultsFromGroqExecutedTools,
} from './search.ts';

export interface ShoppingPreferences {
  productQuery: string;
  budgetText?: string;
  maxPriceInr?: number;
  preferredPlatform?: string;
  sizeOrVariant?: string;
  requiredFeatures: string[];
  rejectedProducts: string[];
}

export interface ProductResearchOutput {
  products: ProductCardItem[];
  sources: SearchResult[];
  verifiedContextText: string;
  preferences: ShoppingPreferences;
  available: boolean;
  notice?: string;
}

const TRUSTED_STORE_PATTERNS: Array<{ name: string; re: RegExp; priority: number }> = [
  { name: 'Flipkart', re: /(?:^|\.)flipkart\.com$/i, priority: 100 },
  { name: 'Amazon', re: /(?:^|\.)amazon\.in$/i, priority: 100 },
  { name: 'Myntra', re: /(?:^|\.)myntra\.com$/i, priority: 92 },
  { name: 'Croma', re: /(?:^|\.)croma\.com$/i, priority: 90 },
  { name: 'Reliance Digital', re: /(?:^|\.)reliancedigital\.in$/i, priority: 88 },
  { name: 'Ajio', re: /(?:^|\.)ajio\.com$/i, priority: 86 },
  { name: 'Tata CLiQ', re: /(?:^|\.)tatacliq\.com$/i, priority: 84 },
  { name: 'Nykaa', re: /(?:^|\.)nykaa(?:fashion)?\.com$/i, priority: 84 },
  { name: 'Vijay Sales', re: /(?:^|\.)vijaysales\.com$/i, priority: 82 },
  {
    name: 'Official Store',
    re: /(?:^|\.)(apple|samsung|oneplus|realme|mi|xiaomi|boat-lifestyle|noise|gonoise|boult|goboult|sony|jbl|bose|sennheiser|nike|adidas|puma|campusshoes|redtape|dell|hp|lenovo|asus|acer|nothing|motorola|vivo|oppo|iqoo|decathlon|casio|titan|fastrack)\.(?:com|in|co\.in)$/i,
    priority: 94,
  },
  { name: 'Amazon', re: /(?:^|\.)amazon\.com$/i, priority: 74 },
];

const REPUTABLE_BRANDS_RE =
  /\b(boat|boAt|oneplus|realme|noise|boult|jbl|sony|samsung|xiaomi|redmi|poco|nothing|cmf|apple|oppo|vivo|iqoo|motorola|mi\b|sennheiser|anker|soundcore|skullcandy|portronics|zebronics|hp|dell|lenovo|asus|acer|msi|nike|adidas|puma|campus|sparx|red\s*tape|skechers|asics|reebok|casio|titan|fastrack|timex|fire-?boltt|amazfit|garmin|philips|braun|panasonic|lg|whirlpool|godrej|haier|voltas|daikin|bajaj|prestige|havells|crompton|logitech|razer|hyperx|corsair|sandisk|wd|seagate|tp-?link|d-?link|canon|nikon|fujifilm|gopro)\b/i;

const NON_SHOPPING_BLOCKLIST_RE =
  /(?:^|\.)(youtube\.com|youtu\.be|instagram\.com|facebook\.com|pinterest\.[a-z.]+|reddit\.com|quora\.com|twitter\.com|x\.com|tiktok\.com|wikipedia\.org|indiatimes\.com|hindustantimes\.com|ndtv\.com|tv9hindi\.com|aajtak\.in|gadgets360\.com|91mobiles\.com|mysmartprice\.com|smartprix\.com|beebom\.com|timesofindia\.indiatimes\.com|financialexpress\.com|livemint\.com|jagran\.com|amarujala\.com|zeenews\.india\.com)$/i;

const FEATURE_KEYWORDS = [
  'ANC',
  'active noise cancellation',
  'ENC',
  '5G',
  'AMOLED',
  'OLED',
  '120Hz',
  'waterproof',
  'IPX5',
  'IPX7',
  'IP68',
  'wireless',
  'bluetooth',
  'gaming',
  'low latency',
  'fast charging',
  'cotton',
  'leather',
  'running',
  'gym',
  'lightweight',
  'battery',
  'camera',
  'backlit',
  'touchscreen',
  'stainless steel',
  'polarized',
];

function detectStoreFromUrl(url: string): { name: string; priority: number } {
  const host = getHostname(url);
  for (const store of TRUSTED_STORE_PATTERNS) {
    if (store.re.test(host)) {
      return { name: store.name, priority: store.priority };
    }
  }
  return { name: host ? host.split('.')[0].replace(/^./, (c) => c.toUpperCase()) : 'Store', priority: 30 };
}

function parseRupeeAmount(rawNum: string, hasK: boolean): number | undefined {
  const cleaned = Number(rawNum.replace(/,/g, ''));
  if (!Number.isFinite(cleaned) || cleaned <= 0) return undefined;
  return hasK ? Math.round(cleaned * 1000) : Math.round(cleaned);
}

/**
 * Smart Conversation Context Memory for Shopping:
 * Scans the active conversation history to retain budget, platform, product type,
 * size/variant, must-have features, and previously rejected brands/products so
 * follow-ups like "₹800 ke andar dikhao" or "Better options dikhao" preserve full context!
 */
export function extractShoppingPreferences(
  messages: Array<{ role?: string; content?: string }>
): ShoppingPreferences {
  const userMsgs = messages
    .filter((m) => m.role === 'user' && typeof m.content === 'string')
    .map((m) => String(m.content || '').trim())
    .filter(Boolean);

  let productQuery = '';
  let budgetText: string | undefined;
  let maxPriceInr: number | undefined;
  let preferredPlatform: string | undefined;
  let sizeOrVariant: string | undefined;
  const featureSet = new Set<string>();
  const rejectedSet = new Set<string>();

  const FOLLOWUP_ONLY_RE =
    /^(?:no\s+|not\s+|avoid\s+|skip\s+|except\s+|don'?t\s+(?:want|show|like)|only\s+(?:flipkart|amazon|myntra|croma)|better\s*options?|more\s*options?|aur\s*options?|show\s+(?:better|more|cheaper|options)|compare|in\s*products|best\s*deal|cheaper|sasta|under\s*(?:₹|rs\.?)?\s*\d[\d,k]*|(?:₹|rs\.?)?\s*\d[\d,k]*\s*(?:ke\s*andar|tak|dikhao|के\s*अंदर)|flipkart\s*(?:par|pe)|amazon\s*(?:par|pe))/i;

  for (const text of userMsgs) {
    // 1. Extract/update budget (later messages override earlier budget!)
    const budgetMatch =
      text.match(/(?:under|below|within|budget(?:\s*is)?|upto|up\s*to|less\s*than)\s*(?:₹|rs\.?|inr|rupees?)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/i) ||
      text.match(/(?:₹|rs\.?|inr)\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?\s*(?:ke\s*andar|tak|me|mein|under|budget|range|के\s*अंदर|तक)?/i) ||
      text.match(/\b(\d[\d,]*)\s*(k\b)?\s*(?:rupees?|rs\.?|₹|रुपये|रुपए)?\s*(?:ke\s*andar\b|tak(?:\s*(?:ka|ke|ki|me|mein))?\b|के\s*अंदर|तक)/i);

    if (budgetMatch) {
      const parsed = parseRupeeAmount(budgetMatch[1], Boolean(budgetMatch[2]));
      if (parsed && parsed >= 50 && parsed <= 10_000_000) {
        maxPriceInr = parsed;
        budgetText = `under ₹${parsed.toLocaleString('en-IN')}`;
      }
    }

    // 2. Extract preferred platform
    if (/\bflipkart\b|फ्लिपकार्ट/i.test(text)) preferredPlatform = 'Flipkart';
    else if (/\bamazon\b|अमेज़न|अमेजन/i.test(text)) preferredPlatform = 'Amazon';
    else if (/\bmyntra\b|मिंत्रा/i.test(text)) preferredPlatform = 'Myntra';
    else if (/\bcroma\b/i.test(text)) preferredPlatform = 'Croma';

    // 3. Extract size / variant
    const sizeMatch = text.match(
      /\b(size\s*(?:\d{1,2}|xs|s|m|l|xl|xxl|xxxl)|uk\s*\d{1,2}|\d{1,2}\s*gb\s*(?:ram|\/\s*\d+\s*gb)?|\d{2,3}\s*inch)\b|साइज\s*(\d{1,2})/i
    );
    if (sizeMatch) {
      sizeOrVariant = sizeMatch[1] ? sizeMatch[1].trim() : `Size ${sizeMatch[2]}`;
    }

    // 4. Extract required features
    for (const kw of FEATURE_KEYWORDS) {
      if (new RegExp(`\\b${kw.replace(/\s+/g, '\\s+')}\\b`, 'i').test(text)) {
        featureSet.add(kw);
      }
    }

    // 5. Extract explicitly rejected brands/products
    const rejectMatch = text.match(
      /\b(?:no|not|avoid|skip|don'?t\s*(?:want|like|show)|nahi\s*chahiye|mat\s*dikhao|except)\s+([a-zA-Z0-9][a-zA-Z0-9\s-]{1,28})/i
    );
    if (rejectMatch && rejectMatch[1]) {
      const rejected = rejectMatch[1].trim().split(/[,.!?]/)[0].trim();
      if (rejected.length >= 2 && !/^(expensive|costly|cheap|bad|fake)$/i.test(rejected)) {
        rejectedSet.add(rejected);
      }
    }

    // 6. Track core product subject (ignore pure refinement follow-ups so we keep original product!)
    if (!FOLLOWUP_ONLY_RE.test(text) && text.length >= 4) {
      productQuery = text;
    }
  }

  if (!productQuery && userMsgs.length > 0) {
    productQuery = userMsgs[userMsgs.length - 1];
  }

  return {
    productQuery,
    budgetText,
    maxPriceInr,
    preferredPlatform,
    sizeOrVariant,
    requiredFeatures: Array.from(featureSet).slice(0, 6),
    rejectedProducts: Array.from(rejectedSet).slice(0, 5),
  };
}

function extractCoreProductNoun(prefs: ShoppingPreferences): string {
  const core = prefs.productQuery
    .replace(
      /\b(please|plz|mujhe|batao|dikhao|suggest|recommend|find|me|for|buying|kharidna|kharidu|hai|kaunsa|kaunsi|best|good|top|3|5|products?|options?|under\s*(?:₹|rs\.?|inr|rupees?)?\s*\d[\d,k]*|below\s*(?:₹|rs\.?|inr)?\s*\d[\d,k]*|flipkart|amazon(?:\.in)?|myntra|croma|online|india|par|pe|ke\s*andar|tak|budget|range)\b|₹\s*\d[\d,k]*/gi,
      ' '
    )
    .replace(/[?!.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const parts: string[] = [core || prefs.productQuery];
  if (prefs.sizeOrVariant && !parts[0].toLowerCase().includes(prefs.sizeOrVariant.toLowerCase())) {
    parts.push(prefs.sizeOrVariant);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function buildFocusedProductSearchQuery(prefs: ShoppingPreferences): string {
  const base = extractCoreProductNoun(prefs);
  const parts: string[] = [base];
  if (prefs.maxPriceInr) {
    parts.push(`under ${prefs.maxPriceInr}`);
  }
  if (prefs.preferredPlatform) {
    parts.push(prefs.preferredPlatform);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function extractPriceFromText(text: string): string | undefined {
  const m =
    text.match(/₹\s?([0-9][0-9,]{1,7})/) ||
    text.match(/\b(?:Rs\.?|INR)\s?([0-9][0-9,]{1,7})\b/i);
  if (!m) return undefined;
  const num = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(num) || num < 49 || num > 10_000_000) return undefined;
  return `₹${num.toLocaleString('en-IN')}`;
}

function extractRatingFromText(text: string): { rating?: string; reviewCount?: string } {
  const ratingMatch = text.match(/\b([34]\.\d|5\.0)\s*(?:\/\s*5|stars?|out\s*of\s*5|★|⭐)/i);
  const countMatch = text.match(/\b(\d[\d,]*\+?\s*(?:ratings?|reviews?))\b/i);
  return {
    rating: ratingMatch ? ratingMatch[1] : undefined,
    reviewCount: countMatch ? countMatch[1] : undefined,
  };
}

function cleanProductTitle(rawTitle: string, storeName: string): string {
  let t = rawTitle
    .replace(/\s*[-|:]\s*(?:Amazon\.in|Flipkart\.com|Flipkart|Amazon|Myntra|Croma|Reliance Digital|Buy\s+.*|Price in India.*)$/gi, '')
    .replace(/\s*\|\s*.*$/i, '')
    .replace(new RegExp(`^${storeName}\\s*[-:|]\\s*`, 'i'), '')
    .replace(/\s+(?:for\s+(?:men|women|boys|girls|kids|unisex)|with\s+.*|ultimate\s+comfort.*|breathable\s+mesh.*)$/i, '')
    .replace(/\s*[-–]\s*(?:white|black|blue|grey|gray|red|green|navy|orange|pink|yellow|beige|olive|multi|uk\s*\d+|size\s*\d+).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (t.length > 58) {
    const cut = t.slice(0, 58);
    const lastSpace = cut.lastIndexOf(' ');
    t = (lastSpace > 24 ? cut.slice(0, lastSpace) : cut).replace(/[-–,:|]+$/, '').trim();
  }
  return t;
}

interface GroundedProductCandidate {
  name: string;
  brand?: string;
  price?: string;
  rating?: string;
  reviewCount?: string;
  variantInfo?: string;
  productUrl?: string;
  platform?: string;
  badge?: 'BEST PICK' | 'BEST VALUE';
  pros?: string;
  cons?: string;
}

function buildProductGroundingPrompt(prefs: ShoppingPreferences, isHindiScript: boolean): string {
  const constraints: string[] = [];
  if (prefs.budgetText) constraints.push(`Budget: ${prefs.budgetText}`);
  if (prefs.preferredPlatform) constraints.push(`Preferred store: ${prefs.preferredPlatform}`);
  if (prefs.sizeOrVariant) constraints.push(`Required Size/Variant: ${prefs.sizeOrVariant}`);
  if (prefs.requiredFeatures.length > 0) constraints.push(`Features: ${prefs.requiredFeatures.join(', ')}`);
  if (prefs.rejectedProducts.length > 0) constraints.push(`Exclude: ${prefs.rejectedProducts.join(', ')}`);

  return `Search live Indian e-commerce stores (Flipkart, Amazon.in, Myntra, Croma, official brand websites) for the best 3 to 4 real, currently listed products matching: "${prefs.productQuery}".
${constraints.length > 0 ? constraints.join('\n') : ''}

Use live web search to verify REAL current prices in INR, REAL customer ratings, REAL rating/review counts, and REAL product page URLs on Flipkart / Amazon.in / Myntra / official stores.

Return ONLY a valid JSON array (no markdown fences, no commentary before or after) of 3 to 4 objects with these exact keys:
- "name": clean concise real product name and model (e.g., "Sparx SM 676 Running Shoes", NOT a bloated 200-char spam title)
- "brand": brand name
- "price": verified live INR price like "₹998" or "₹829–999" ONLY if found in search results, otherwise ""
- "rating": verified numeric star rating like "4.2" ONLY if found in search results, otherwise ""
- "reviewCount": verified count like "19,793 ratings" or "2,400+ ratings" ONLY if found in search results, otherwise ""
- "variantInfo": ${
    prefs.sizeOrVariant
      ? isHindiScript
        ? `short Hindi status about ${prefs.sizeOrVariant} ONLY if verified (e.g. "${prefs.sizeOrVariant} की लिस्टिंग मिली है।"), otherwise ""`
        : `short status about ${prefs.sizeOrVariant} ONLY if verified (e.g. "${prefs.sizeOrVariant} listing available"), otherwise ""`
      : 'verified key variant/size if relevant, otherwise ""'
  }
- "platform": "Flipkart", "Amazon", "Myntra", "Croma", or official store name
- "productUrl": exact verified product page URL from your search results, otherwise ""
- "badge": "BEST PICK" for #1 overall best pick, "BEST VALUE" for #2 best value pick (only if clearly great value), or ""
- "pros": 1 short sentence
- "cons": 1 short sentence

CRITICAL: Never invent fake prices, fake ratings, fake review counts, or fake URLs. Respect the budget strictly. Leave a field as "" if not verified in live search results.`;
}

function parseGroundedCandidatesJson(rawText: string): GroundedProductCandidate[] {
  const cleaned = String(rawText || '')
    .replace(/```json\s*/gi, '')
    .replace(/```/g, '')
    .trim();

  // 1. Try JSON array extraction first
  const jsonMatch = cleaned.match(/\[[\s\S]*\]/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      if (Array.isArray(parsed)) {
        const items = parsed
          .filter((x) => x && typeof x.name === 'string' && x.name.trim().length > 2)
          .map((x) => ({
            name: String(x.name || '').trim(),
            brand: typeof x.brand === 'string' ? x.brand.trim() : undefined,
            price: typeof x.price === 'string' ? x.price.trim() : undefined,
            rating:
              typeof x.rating === 'string'
                ? x.rating.replace(/[★⭐]/g, '').trim()
                : typeof x.rating === 'number'
                ? String(x.rating)
                : undefined,
            reviewCount: typeof x.reviewCount === 'string' ? x.reviewCount.trim() : undefined,
            variantInfo: typeof x.variantInfo === 'string' ? x.variantInfo.trim() : undefined,
            productUrl: typeof x.productUrl === 'string' ? x.productUrl.trim() : undefined,
            platform: typeof x.platform === 'string' ? x.platform.trim() : undefined,
            badge: x.badge === 'BEST PICK' || x.badge === 'BEST VALUE' ? x.badge : undefined,
            pros: typeof x.pros === 'string' ? x.pros.trim() : undefined,
            cons: typeof x.cons === 'string' ? x.cons.trim() : undefined,
          }));
        if (items.length > 0) return items;
      }
    } catch {
      // Fall through to markdown parser
    }
  }

  // 2. Fallback: parse numbered markdown product blocks if browser_search answered in prose/list format
  const blocks = cleaned.split(/(?=(?:^|\n)\s*(?:\d+[.)]|###?\s*\d+[.)])\s+)/);
  const fallback: GroundedProductCandidate[] = [];
  for (const block of blocks) {
    const headingMatch = block.match(/^\s*(?:###?\s*)?\d+[.)]\s+\*{0,2}([^\n*]{4,100})\*{0,2}/);
    if (!headingMatch) continue;
    const rawName = headingMatch[1]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[:\-–—]+$/, '')
      .trim();
    if (rawName.length < 4) continue;

    const priceRangeMatch = block.match(/₹\s?([0-9][0-9,]*(?:\s*[–\-]\s*₹?\s*[0-9][0-9,]*)?)/);
    const price = priceRangeMatch ? `₹${priceRangeMatch[1].replace(/\s+/g, '')}` : extractPriceFromText(block);
    const { rating, reviewCount } = extractRatingFromText(block);
    const urlMatch = block.match(/https?:\/\/[^\s<>()[\]"']+/);
    const productUrl = urlMatch ? urlMatch[0].replace(/[.,;!?)\]]+$/, '') : undefined;
    const platform = productUrl
      ? detectStoreFromUrl(productUrl).name
      : /flipkart/i.test(block)
      ? 'Flipkart'
      : /amazon/i.test(block)
      ? 'Amazon'
      : /myntra/i.test(block)
      ? 'Myntra'
      : undefined;

    fallback.push({
      name: rawName,
      price,
      rating,
      reviewCount,
      productUrl,
      platform,
      badge: fallback.length === 0 ? 'BEST PICK' : undefined,
    });
    if (fallback.length >= 4) break;
  }

  return fallback;
}

async function structureBrowserProductNotes(
  groq: NonNullable<ReturnType<typeof getGroqClient>>,
  rawNotes: string,
  toolSnippets: SearchResult[],
  prefs: ShoppingPreferences,
  isHindiScript: boolean
): Promise<GroundedProductCandidate[]> {
  const sourceLines = toolSnippets
    .slice(0, 8)
    .map((s, i) => `[S${i + 1}] ${s.title} | URL: ${s.url} | Info: ${s.snippet}`)
    .join('\n');

  const extractPrompt = `Extract up to 4 real products strictly from the LIVE SEARCH NOTES and SOURCES below.
Return a JSON object: {"products": [{"name":"","brand":"","price":"","rating":"","reviewCount":"","variantInfo":"","platform":"","productUrl":"","badge":"","pros":"","cons":""}]}

STRICT RULES:
- Copy ONLY verified facts actually present in the notes/sources. NEVER invent a price, rating, reviewCount, or URL.
- "name": clean short product name & model (e.g. "Sparx SM 676 Running Shoes").
- "price": exact verified INR price like "₹998" or "₹829–999" if stated, else "".
- "rating": exact numeric star rating like "4.2" if stated, else "".
- "reviewCount": exact count like "19,793 ratings" or "2,400+ ratings" if stated, else "".
- "variantInfo": ${
    prefs.sizeOrVariant
      ? isHindiScript
        ? `short Hindi note about ${prefs.sizeOrVariant} if verified (e.g. "${prefs.sizeOrVariant} की लिस्टिंग मिली है।"), else ""`
        : `short note about ${prefs.sizeOrVariant} if verified (e.g. "${prefs.sizeOrVariant} listing available"), else ""`
      : 'verified key variant/size if stated, else ""'
  }
- "platform": "Flipkart", "Amazon", "Myntra", "Croma", or official store name.
- "productUrl": exact URL from the notes/sources if available, else "".
- "badge": "BEST PICK" for item #1, "BEST VALUE" for item #2 only if clearly best value, else "".

LIVE SEARCH NOTES:
${rawNotes.slice(0, 4500)}

LIVE SOURCES:
${sourceLines.slice(0, 2500)}`;

  try {
    const res: any = await Promise.race([
      groq.chat.completions.create({
        model: 'openai/gpt-oss-20b',
        messages: [
          { role: 'system', content: 'You are a strict JSON extractor. Output ONLY valid JSON matching the requested schema. Never fabricate data.' },
          { role: 'user', content: extractPrompt },
        ],
        response_format: { type: 'json_object' },
        temperature: 0,
        max_completion_tokens: 1200,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Extractor timeout')), 7_000)),
    ]);

    const content = String(res?.choices?.[0]?.message?.content || '').trim();
    const parsed = JSON.parse(content);
    const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.products) ? parsed.products : [];
    return arr
      .filter((x: any) => x && typeof x.name === 'string' && x.name.trim().length > 2)
      .map((x: any) => ({
        name: String(x.name || '').trim(),
        brand: typeof x.brand === 'string' ? x.brand.trim() : undefined,
        price: typeof x.price === 'string' ? x.price.trim() : undefined,
        rating:
          typeof x.rating === 'string'
            ? x.rating.replace(/[★⭐]/g, '').trim()
            : typeof x.rating === 'number'
            ? String(x.rating)
            : undefined,
        reviewCount: typeof x.reviewCount === 'string' ? x.reviewCount.trim() : undefined,
        variantInfo: typeof x.variantInfo === 'string' ? x.variantInfo.trim() : undefined,
        productUrl: typeof x.productUrl === 'string' ? x.productUrl.trim() : undefined,
        platform: typeof x.platform === 'string' ? x.platform.trim() : undefined,
        badge: x.badge === 'BEST PICK' || x.badge === 'BEST VALUE' ? x.badge : undefined,
        pros: typeof x.pros === 'string' ? x.pros.trim() : undefined,
        cons: typeof x.cons === 'string' ? x.cons.trim() : undefined,
      }));
  } catch {
    return [];
  }
}

/**
 * Primary Live Product Discovery via Groq's native server-side `browser_search`
 * (`openai/gpt-oss-120b`, fallback `openai/gpt-oss-20b`).
 * Uses the user's existing GROQ_API_KEY to browse Flipkart/Amazon.in/Myntra live
 * and extract verified INR prices, star ratings, review counts, variant info, and store links.
 */
async function queryGroqGroundedProducts(
  prefs: ShoppingPreferences,
  isHindiScript: boolean,
  accountId?: string
): Promise<{ candidates: GroundedProductCandidate[]; sources: SearchResult[] } | null> {
  if (isGroqSearchCoolingDown()) return null;
  const groq = getGroqClient(accountId);
  if (!groq) return null;

  const constraints: string[] = [];
  if (prefs.budgetText) constraints.push(`Budget: ${prefs.budgetText}`);
  if (prefs.preferredPlatform) constraints.push(`Preferred Store: ${prefs.preferredPlatform}`);
  if (prefs.sizeOrVariant) constraints.push(`Required Size/Variant: ${prefs.sizeOrVariant}`);
  if (prefs.requiredFeatures.length > 0) constraints.push(`Features: ${prefs.requiredFeatures.join(', ')}`);
  if (prefs.rejectedProducts.length > 0) constraints.push(`Exclude: ${prefs.rejectedProducts.join(', ')}`);

  const browsePrompt = `Search live Indian shopping stores (${prefs.preferredPlatform || 'Flipkart and Amazon.in'}) right now for the top 3 to 4 real, currently available products matching: "${prefs.productQuery}".
${constraints.length > 0 ? constraints.join('\n') : ''}

For each of the 3 to 4 best products you find on Flipkart / Amazon.in / Myntra / official stores, list:
1. Exact concise product name & model
2. Exact current verified price in INR (e.g. ₹998 or ₹829–999)
3. Exact verified star rating and rating/review count (e.g. 4.2★ · 19,793 ratings)
4. Size / variant availability if visible
5. Exact store name and direct product page URL
6. 1 short pro and 1 short con

Only report verified live numbers from search results. Never fabricate prices, ratings, or URLs.`;

  const attempts: Array<{ model: string }> = [
    { model: 'openai/gpt-oss-120b' },
    { model: 'openai/gpt-oss-20b' },
  ];

  for (const attempt of attempts) {
    try {
      const payload: any = {
        model: attempt.model,
        messages: [
          {
            role: 'system',
            content:
              'You are a live Indian e-commerce shopping researcher. Use browser_search to look up current listings on Flipkart, Amazon.in, Myntra, and official stores and report exact verified INR prices, customer star ratings, rating counts, variant availability, and direct product URLs.',
          },
          { role: 'user', content: browsePrompt },
        ],
        tools: [{ type: 'browser_search' }],
        temperature: 0.2,
        max_completion_tokens: 2048,
      };

      const completion: any = await Promise.race([
        groq.chat.completions.create(payload),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Groq ${attempt.model} product research timeout`)), 22_000)
        ),
      ]);

      const msg = completion?.choices?.[0]?.message;
      const rawText = String(msg?.content || '').trim();
      const sources = extractResultsFromGroqExecutedTools(msg?.executed_tools, 8);

      let candidates = parseGroundedCandidatesJson(rawText);
      const hasRichData = candidates.length >= 2 && candidates.some((c) => Boolean(c.price || c.rating));

      if (!hasRichData && (rawText.length > 40 || sources.length > 0)) {
        const extracted = await structureBrowserProductNotes(
          groq,
          rawText,
          sources,
          prefs,
          isHindiScript
        );
        if (extracted.length > 0) {
          candidates = extracted;
        }
      }

      // Enrich candidate URLs from executed_tools if model omitted direct URL
      for (const cand of candidates) {
        if (!cand.productUrl && sources.length > 0) {
          const words = cand.name.toLowerCase().split(/\s+/).filter((w) => w.length > 2).slice(0, 3);
          const matchedSource = sources.find((s) => {
            const hay = `${s.title} ${s.url}`.toLowerCase();
            return words.some((w) => hay.includes(w)) && detectStoreFromUrl(s.url).priority >= 70;
          });
          if (matchedSource) {
            cand.productUrl = matchedSource.url;
            if (!cand.platform) cand.platform = detectStoreFromUrl(matchedSource.url).name;
          }
        }
      }

      if (candidates.length > 0 || sources.length > 0) {
        return { candidates, sources };
      }
    } catch (err: any) {
      const errMsg = String(err?.message || err || '');
      if (attempt === attempts[attempts.length - 1]) {
        recordGroqSearchFailure(err);
      } else if (/401|invalid_api_key/i.test(errMsg)) {
        recordGroqSearchFailure(err);
        return null;
      }
    }
  }

  return null;
}

/**
 * Primary ChatGPT-grade Live Product Discovery via OpenRouter's native `:online` Web Search
 * (`plugins: [{ id: 'web' }]`). Searches live Flipkart / Amazon.in / Myntra listings and returns
 * concise model names, verified INR prices, customer star ratings, review counts, size availability,
 * and direct product page URLs.
 */
async function queryOpenRouterGroundedProducts(
  prefs: ShoppingPreferences,
  isHindiScript: boolean
): Promise<{ candidates: GroundedProductCandidate[]; sources: SearchResult[] } | null> {
  const apiKey = (process.env.OPENROUTER_API_KEY || '').trim();
  if (!apiKey) return null;

  const prompt = buildProductGroundingPrompt(prefs, isHindiScript);
  const models = ['google/gemini-2.5-flash:online', 'openai/gpt-4o-mini:online'];

  for (const model of models) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://nova-ai.local',
          'X-Title': 'NOVA AI Product Research',
        },
        body: JSON.stringify({
          model,
          plugins: [{ id: 'web', max_results: 6 }],
          messages: [
            {
              role: 'system',
              content:
                'You are an Indian e-commerce shopping researcher with live web search. Return ONLY a valid JSON array of 3-4 verified products currently available on Flipkart, Amazon.in, Myntra, or official Indian stores. Use short, crisp product names (like "KILLER Lightweight Running Shoes", "Sparx SM 676", "Campus Hurricane"). Include ONLY verified INR prices, star ratings, rating counts, size availability, and direct store URLs from your live search results. Never fabricate data.',
            },
            { role: 'user', content: prompt },
          ],
          temperature: 0.1,
          max_tokens: 1400,
        }),
        signal: AbortSignal.timeout(16_000),
      });

      if (!res.ok) continue;
      const json: any = await res.json();
      const msg = json?.choices?.[0]?.message;
      const rawText = String(msg?.content || '').trim();
      const annotations: any[] = Array.isArray(msg?.annotations) ? msg.annotations : [];

      const sources: SearchResult[] = [];
      const seen = new Set<string>();
      for (const ann of annotations) {
        const cite = ann?.url_citation || ann;
        const url = String(cite?.url || '').trim();
        if (!url || !isSafePublicHttpUrl(url)) continue;
        const key = url.split('#')[0].replace(/\/+$/, '').toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const title = String(cite?.title || getHostname(url)).slice(0, 180);
        const snippet = String(cite?.content || cite?.snippet || title).slice(0, 360);
        sources.push({ title, url, snippet, source: getHostname(url) });
      }

      const candidates = parseGroundedCandidatesJson(rawText);

      // Attach direct store URLs from OpenRouter annotations if candidate omitted or returned non-product URL
      for (const cand of candidates) {
        const hasDirect = cand.productUrl && isSafePublicHttpUrl(cand.productUrl) && isProductListingPage(cand.productUrl);
        if (!hasDirect && sources.length > 0) {
          const words = cand.name
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter((w) => w.length >= 3)
            .slice(0, 3);
          const match = sources.find((s) => {
            const hay = `${s.title} ${s.url}`.toLowerCase();
            return detectStoreFromUrl(s.url).priority >= 70 && words.some((w) => hay.includes(w));
          });
          if (match) {
            cand.productUrl = match.url;
            if (!cand.platform) cand.platform = detectStoreFromUrl(match.url).name;
          }
        }
      }

      if (candidates.length > 0) {
        return { candidates, sources };
      }
    } catch {
      // Try next OpenRouter model
    }
  }

  return null;
}

/**
 * Secondary Google Search Grounding via Gemini 4 Hydrogen (`tools: [{ googleSearch: {} }]`)
 * automatically used as backup when GEMINI_API_KEY is available and not cooling down.
 */
async function queryGeminiGroundedProducts(
  _prefs: ShoppingPreferences,
  _isHindiScript: boolean,
  _accountId?: string
): Promise<{ candidates: GroundedProductCandidate[]; sources: SearchResult[] } | null> {
  // Google Gemini engine removed per user request; product research runs on Bing Shopping India, OpenRouter :online & Groq Compound.
  return null;
}

async function _disabledQueryGeminiGroundedProducts(
  prefs: ShoppingPreferences,
  isHindiScript: boolean,
  accountId?: string
): Promise<{ candidates: GroundedProductCandidate[]; sources: SearchResult[] } | null> {
  if (isGeminiGroundingCoolingDown()) return null;
  const ai = getGeminiClient(accountId);
  if (!ai) return null;

  const prompt = buildProductGroundingPrompt(prefs, isHindiScript);

  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini product grounding timeout')), 13_000)
      ),
    ]);

    const rawText = String(response.text || '').trim();
    const candidates = parseGroundedCandidatesJson(rawText);

    const chunks: any[] = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const sources: SearchResult[] = [];
    const seen = new Set<string>();
    for (const c of chunks) {
      const uri = String(c?.web?.uri || '').trim();
      const title = String(c?.web?.title || '').trim();
      if (!uri || !uri.startsWith('http') || seen.has(uri)) continue;
      seen.add(uri);
      sources.push({
        title: title || getHostname(uri),
        url: uri,
        snippet: title,
        source: getHostname(uri),
      });
    }

    return { candidates, sources };
  } catch (err) {
    recordGeminiGroundingFailure(err);
    return null;
  }
}

function isProductListingPage(url: string): boolean {
  return (
    /amazon\.(?:in|com)\/.*\/dp\/[A-Z0-9]+/i.test(url) ||
    /flipkart\.com\/.+\/p\/itm/i.test(url) ||
    /myntra\.com\/.+\/\d+\/buy/i.test(url) ||
    /croma\.com\/.+\/p\/\d+/i.test(url) ||
    /reliancedigital\.in\/.+\/p\//i.test(url) ||
    /ajio\.com\/.+\/p\//i.test(url) ||
    /tatacliq\.com\/.+\/p-/i.test(url) ||
    /\/products?\//i.test(url)
  );
}

function scoreImageHit(hit: BingProductImageHit, prefs: ShoppingPreferences): number {
  const host = getHostname(hit.productUrl);
  if (NON_SHOPPING_BLOCKLIST_RE.test(host)) return -500;

  const store = detectStoreFromUrl(hit.productUrl);
  let score = store.priority;
  if (isProductListingPage(hit.productUrl)) score += 45;
  if (prefs.preferredPlatform && store.name.toLowerCase() === prefs.preferredPlatform.toLowerCase()) {
    score += 35;
  }
  if (/m\.media-amazon\.com|rukminim\d?\.flixcart\.com|assets\.myntassets\.com/i.test(hit.imageUrl)) {
    score += 25;
  }
  if (REPUTABLE_BRANDS_RE.test(hit.title)) {
    score += 30;
  }
  // Penalize rejected brands/products
  for (const rej of prefs.rejectedProducts) {
    if (hit.title.toLowerCase().includes(rej.toLowerCase())) {
      score -= 300;
    }
  }
  return score;
}

function scoreBingShoppingHit(hit: BingShoppingHit, prefs: ShoppingPreferences): number {
  let score = 0;

  // 1. Strict budget adherence (most important user preference)
  if (prefs.maxPriceInr) {
    if (hit.numPrice <= prefs.maxPriceInr) {
      score += 220;
      // Prefer strong options near the sweet spot of budget (not ultra-cheap low-quality outliers)
      if (hit.numPrice >= prefs.maxPriceInr * 0.45) score += 25;
    } else if (hit.numPrice <= prefs.maxPriceInr * 1.15) {
      score += 45;
    } else if (hit.numPrice <= prefs.maxPriceInr * 1.35) {
      score -= 40;
    } else {
      score -= 260;
    }
  }

  // 2. Verified customer ratings & review counts (heavily prioritize well-rated products!)
  if (hit.rating) {
    const r = Number(hit.rating);
    score += 120 + (Number.isFinite(r) ? Math.round((r - 3) * 25) : 0);
  } else {
    score -= 40;
  }
  if (hit.reviewCount) {
    score += 45;
  }

  // 3. Crisp product image availability
  if (hit.imageUrl) {
    score += 45;
  }

  // 4. Trusted Indian stores & preferred platform
  const sellerLower = hit.seller.toLowerCase();
  if (prefs.preferredPlatform && sellerLower.includes(prefs.preferredPlatform.toLowerCase())) {
    score += 65;
  }
  if (/flipkart|amazon/i.test(sellerLower)) {
    score += 45;
  } else if (/myntra|ajio|croma|reliance|tatacliq|nykaa|decathlon/i.test(sellerLower)) {
    score += 35;
  }

  // 5. Reputable brand boost & rejected brand filter
  if (REPUTABLE_BRANDS_RE.test(hit.title)) {
    score += 30;
  }
  for (const rej of prefs.rejectedProducts) {
    if (hit.title.toLowerCase().includes(rej.toLowerCase())) {
      score -= 500;
    }
  }

  // 6. Requested size/variant match inside listing title
  if (prefs.sizeOrVariant) {
    const sizeDigits = prefs.sizeOrVariant.match(/\d+/)?.[0];
    if (
      hit.title.toLowerCase().includes(prefs.sizeOrVariant.toLowerCase()) ||
      (sizeDigits && new RegExp(`\\b(?:size\\s*${sizeDigits}|${sizeDigits}\\s*uk|uk\\s*${sizeDigits})\\b`, 'i').test(hit.title))
    ) {
      score += 30;
    }
  }

  return score;
}

/**
 * Full Smart Product Research Engine (Free-First, Zero Fabrication):
 * Combines live Bing Shopping India (exact INR prices, customer star ratings, review counts,
 * real sellers & white-background product photos), Bing Product Images (direct Flipkart/Amazon.in
 * product page URLs), Groq browser_search / Gemini Google Search Grounding (when available),
 * and live review snippets to produce 3–4 genuine editorial ProductCardItems.
 */
export async function researchProducts(params: {
  query: string;
  messages: Array<{ role?: string; content?: string }>;
  accountId?: string;
}): Promise<ProductResearchOutput> {
  const preferences = extractShoppingPreferences(params.messages);
  const coreProduct = extractCoreProductNoun(preferences);
  const focusedQuery = buildFocusedProductSearchQuery(preferences);

  const isHindiScript = /[\u0900-\u097F]/.test(params.query || preferences.productQuery);

  // Separate clean per-store queries for Bing Images (direct Flipkart / Amazon.in product links)
  // AND Bing Shopping India (live verified INR prices, star ratings, review counts, white-bg photos!)
  const storeQueryA =
    preferences.preferredPlatform === 'Amazon'
      ? `${coreProduct} amazon.in`
      : preferences.preferredPlatform === 'Myntra'
      ? `${coreProduct} myntra`
      : preferences.preferredPlatform === 'Croma'
      ? `${coreProduct} croma`
      : `${coreProduct} flipkart`;

  const storeQueryB =
    preferences.preferredPlatform === 'Flipkart'
      ? `${coreProduct} flipkart price`
      : `${coreProduct} amazon.in`;

  const shopQueryA = preferences.maxPriceInr
    ? `${coreProduct} under ${preferences.maxPriceInr}`
    : focusedQuery;
  const shopQueryB = preferences.preferredPlatform
    ? `${coreProduct} ${preferences.preferredPlatform}${preferences.maxPriceInr ? ` under ${preferences.maxPriceInr}` : ''}`
    : `${coreProduct} best rated india`;

  const [
    openRouterRes,
    bingShopResA,
    bingShopResB,
    groqRes,
    geminiRes,
    storeImgResA,
    storeImgResB,
    reviewNewsRes,
    bingReviewRes,
  ] = await Promise.allSettled([
    queryOpenRouterGroundedProducts(preferences, isHindiScript),
    queryBingShopping(shopQueryA, 36),
    queryBingShopping(shopQueryB, 36),
    queryGroqGroundedProducts(preferences, isHindiScript, params.accountId),
    queryGeminiGroundedProducts(preferences, isHindiScript, params.accountId),
    queryBingProductImages(storeQueryA, 16),
    queryBingProductImages(storeQueryB, 16),
    queryGoogleNewsRss(`${focusedQuery} price review`, 4, false),
    queryBingNewsRss(`${focusedQuery} best price review`, 4),
  ]);

  const openRouterData = openRouterRes.status === 'fulfilled' ? openRouterRes.value : null;
  const bingShopHits: BingShoppingHit[] = [
    ...(bingShopResA.status === 'fulfilled' ? bingShopResA.value : []),
    ...(bingShopResB.status === 'fulfilled' ? bingShopResB.value : []),
  ];
  const groqData = groqRes.status === 'fulfilled' ? groqRes.value : null;
  const geminiData = geminiRes.status === 'fulfilled' ? geminiRes.value : null;
  const allImgHits: BingProductImageHit[] = [
    ...(storeImgResA.status === 'fulfilled' ? storeImgResA.value : []),
    ...(storeImgResB.status === 'fulfilled' ? storeImgResB.value : []),
  ];

  const reviewSnippets: SearchResult[] = [
    ...(openRouterData?.sources || []),
    ...(groqData?.sources || []),
    ...(geminiData?.sources || []),
    ...(reviewNewsRes.status === 'fulfilled' ? reviewNewsRes.value : []),
    ...(bingReviewRes.status === 'fulfilled' ? bingReviewRes.value : []),
  ];

  const products: ProductCardItem[] = [];
  const usedUrls = new Set<string>();
  const usedTitleFingerprints = new Set<string>();

  const fingerprint = (name: string) =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2)
      .slice(0, 4)
      .join(' ');

  // Helper: find matching direct store product URL & high-res photo from Bing Images for a given product title
  const findMatchingDirectStoreHit = (productName: string, preferredSeller?: string): BingProductImageHit | undefined => {
    const tokens = productName
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !/^(men|mens|women|womens|for|the|and|with|new|black|white|grey|blue|red|running|shoes|sports|mesh)$/i.test(w))
      .slice(0, 4);
    if (tokens.length === 0) return undefined;

    let best: { hit: BingProductImageHit; score: number } | null = null;
    for (const hit of allImgHits) {
      if (NON_SHOPPING_BLOCKLIST_RE.test(getHostname(hit.productUrl))) continue;
      if (!isProductListingPage(hit.productUrl)) continue;
      const hay = `${hit.title} ${hit.productUrl}`.toLowerCase();
      let overlap = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) overlap++;
      }
      if (overlap < Math.min(2, tokens.length)) continue;
      let s = overlap * 20;
      if (preferredSeller && detectStoreFromUrl(hit.productUrl).name.toLowerCase() === preferredSeller.toLowerCase()) {
        s += 25;
      }
      if (!best || s > best.score) {
        best = { hit, score: s };
      }
    }
    return best?.hit;
  };

  // 1. Primary: Enrich live grounded candidates (OpenRouter :online first, Groq browser_search, Gemini backup)
  //    with real product images + real store links!
  const groundedCandidates: GroundedProductCandidate[] = [
    ...(openRouterData?.candidates || []),
    ...(groqData?.candidates || []),
    ...(geminiData?.candidates || []),
  ];

  if (groundedCandidates.length > 0) {
    const topCandidates = groundedCandidates
      .filter((c) => {
        const lower = c.name.toLowerCase();
        return !preferences.rejectedProducts.some((r) => lower.includes(r.toLowerCase()));
      })
      .slice(0, 4);

    const imageLookups = await Promise.allSettled(
      topCandidates.map((c) =>
        queryBingProductImages(
          `${c.name} ${c.platform || 'flipkart amazon.in'}`,
          6
        )
      )
    );

    for (let i = 0; i < topCandidates.length; i++) {
      const cand = topCandidates[i];
      const lookup = imageLookups[i];
      const imgHits = lookup.status === 'fulfilled' ? lookup.value : [];
      const sortedHits = [...imgHits]
        .filter((h) => !NON_SHOPPING_BLOCKLIST_RE.test(getHostname(h.productUrl)))
        .sort((a, b) => scoreImageHit(b, preferences) - scoreImageHit(a, preferences));
      const bestHit = sortedHits[0] || imgHits[0];

      const validCandUrl =
        cand.productUrl && isSafePublicHttpUrl(cand.productUrl) ? cand.productUrl : '';
      const resolvedUrl =
        validCandUrl && isProductListingPage(validCandUrl)
          ? validCandUrl
          : bestHit && isProductListingPage(bestHit.productUrl)
          ? bestHit.productUrl
          : validCandUrl || bestHit?.productUrl || '';

      if (!resolvedUrl) continue;
      const store = detectStoreFromUrl(resolvedUrl);
      const fp = fingerprint(cand.name);
      if (usedTitleFingerprints.has(fp)) continue;
      usedTitleFingerprints.add(fp);
      usedUrls.add(resolvedUrl.toLowerCase());

      // Normalize clean verified price / rating / reviewCount (never invent)
      const cleanPrice = cand.price && /₹|\d/.test(cand.price) ? cand.price.trim() : undefined;
      const cleanRating =
        cand.rating && /^[1-5](?:\.\d)?$/.test(cand.rating.trim())
          ? cand.rating.trim()
          : undefined;
      const cleanReviewCount = cand.reviewCount?.trim() || undefined;

      products.push({
        id: `prod_${Date.now()}_${i}`,
        name: cand.name.trim().slice(0, 100),
        brand: cand.brand?.trim() || undefined,
        price: cleanPrice,
        rating: cleanRating,
        reviewCount: cleanReviewCount,
        badge:
          cand.badge === 'BEST PICK' || cand.badge === 'BEST VALUE'
            ? cand.badge
            : i === 0
            ? 'BEST PICK'
            : undefined,
        variantInfo: cand.variantInfo?.trim() || undefined,
        imageUrl: bestHit?.imageUrl || undefined,
        productUrl: resolvedUrl,
        platform: cand.platform?.trim() || store.name,
        snippet: [cand.pros, cand.cons ? `Con: ${cand.cons}` : ''].filter(Boolean).join(' · ') || undefined,
      });
    }
  }

  // 2. Primary Zero-Quota Live Store Engine: Bing Shopping India (EXACT verified INR prices, star ratings, review counts & white-bg product photos!)
  if (products.length < 3 && bingShopHits.length > 0) {
    const rankedShopHits = [...bingShopHits].sort(
      (a, b) => scoreBingShoppingHit(b, preferences) - scoreBingShoppingHit(a, preferences)
    );

    const shopBrandCounts = new Map<string, number>();

    for (const hit of rankedShopHits) {
      if (products.length >= 3) break;

      // If user explicitly specified a budget and we already have >= 1 in-budget pick, skip wildly overpriced items
      if (preferences.maxPriceInr && hit.numPrice > preferences.maxPriceInr * 1.4 && products.length >= 1) {
        continue;
      }

      const rejected = preferences.rejectedProducts.some((r) =>
        hit.title.toLowerCase().includes(r.toLowerCase())
      );
      if (rejected) continue;

      const cleanName = cleanProductTitle(hit.title, hit.seller);
      if (cleanName.length < 4) continue;

      const fp = fingerprint(cleanName);
      if (!fp || usedTitleFingerprints.has(fp)) continue;

      // Encourage strong brand diversity across the Top 3 picks (avoid repeating same brand)
      const firstWord = cleanName.split(/\s+/)[0].toLowerCase();
      const bCount = shopBrandCounts.get(firstWord) || 0;
      if (bCount >= 1 && rankedShopHits.length > 4) continue;

      const directStoreMatch = findMatchingDirectStoreHit(cleanName, hit.seller);
      const resolvedUrl = directStoreMatch?.productUrl || hit.productUrl;
      const resolvedPlatform = directStoreMatch
        ? detectStoreFromUrl(directStoreMatch.productUrl).name
        : hit.seller || 'Store';
      const resolvedImg = hit.imageUrl || directStoreMatch?.imageUrl;

      const urlKey = resolvedUrl.toLowerCase();
      if (usedUrls.has(urlKey)) continue;

      usedUrls.add(urlKey);
      usedTitleFingerprints.add(fp);
      shopBrandCounts.set(firstWord, bCount + 1);

      let variantInfo: string | undefined;
      if (preferences.sizeOrVariant) {
        const sizeDigits = preferences.sizeOrVariant.match(/\d+/)?.[0];
        const titleHasSize =
          hit.title.toLowerCase().includes(preferences.sizeOrVariant.toLowerCase()) ||
          Boolean(
            sizeDigits &&
              new RegExp(`\\b(?:size\\s*${sizeDigits}|${sizeDigits}\\s*uk|uk\\s*${sizeDigits})\\b`, 'i').test(
                hit.title
              )
          );
        if (titleHasSize) {
          variantInfo = isHindiScript
            ? `${preferences.sizeOrVariant} की लिस्टिंग मिली है।`
            : `${preferences.sizeOrVariant} listing available`;
        }
      }

      products.push({
        id: `prod_${Date.now()}_${products.length}`,
        name: cleanName,
        price: hit.price,
        rating: hit.rating,
        reviewCount: hit.reviewCount,
        badge:
          products.length === 0
            ? 'BEST PICK'
            : undefined,
        variantInfo,
        imageUrl: resolvedImg,
        productUrl: resolvedUrl,
        platform: resolvedPlatform,
        snippet: `${cleanName} — ${hit.price}${hit.rating ? ` (${hit.rating}★${hit.reviewCount ? ` · ${hit.reviewCount}` : ''})` : ''} on ${resolvedPlatform}`,
      });
    }
  }

  // 3. Fallback: Fill remaining slots (up to 3 cards) strictly from verified e-commerce store listings (never YouTube/news!)
  if (products.length < 3 && allImgHits.length > 0) {
    const trustedStoreHits = allImgHits
      .filter((h) => {
        const host = getHostname(h.productUrl);
        if (NON_SHOPPING_BLOCKLIST_RE.test(host)) return false;
        return detectStoreFromUrl(h.productUrl).priority >= 70;
      })
      .sort((a, b) => scoreImageHit(b, preferences) - scoreImageHit(a, preferences));

    const pool = trustedStoreHits;
    const brandCounts = new Map<string, number>();

    for (const hit of pool) {
      if (products.length >= 4) break;
      const urlKey = hit.productUrl.toLowerCase();
      if (usedUrls.has(urlKey)) continue;

      const store = detectStoreFromUrl(hit.productUrl);
      const cleanName = cleanProductTitle(hit.title || hit.description, store.name);
      if (cleanName.length < 5) continue;

      const fp = fingerprint(cleanName);
      if (!fp || usedTitleFingerprints.has(fp)) continue;

      // Avoid showing 4 identical-brand Amazon Basics cards if other brands exist
      const firstWord = cleanName.split(/\s+/)[0].toLowerCase();
      const bCount = brandCounts.get(firstWord) || 0;
      if (bCount >= 2 && pool.length > 5) continue;

      const rejected = preferences.rejectedProducts.some((r) =>
        cleanName.toLowerCase().includes(r.toLowerCase())
      );
      if (rejected) continue;

      usedUrls.add(urlKey);
      usedTitleFingerprints.add(fp);
      brandCounts.set(firstWord, bCount + 1);

      const combinedMeta = `${hit.title} ${hit.description}`;
      const price = extractPriceFromText(combinedMeta);
      const { rating, reviewCount } = extractRatingFromText(combinedMeta);

      products.push({
        id: `prod_${Date.now()}_${products.length}`,
        name: cleanName,
        price,
        rating,
        reviewCount,
        badge:
          products.length === 0
            ? 'BEST PICK'
            : products.length === 1
            ? 'BEST VALUE'
            : undefined,
        variantInfo: preferences.sizeOrVariant || undefined,
        imageUrl: hit.imageUrl,
        productUrl: hit.productUrl,
        platform: store.name,
        snippet: hit.description.slice(0, 180),
      });
    }
  }

  // Build deduplicated verified sources list for the Sources drawer
  const sources: SearchResult[] = [];
  const seenSourceUrls = new Set<string>();
  for (const p of products) {
    const key = p.productUrl.toLowerCase();
    if (!seenSourceUrls.has(key)) {
      seenSourceUrls.add(key);
      sources.push({
        title: `${p.name} (${p.platform})`,
        url: p.productUrl,
        snippet: [p.price, p.rating ? `★ ${p.rating}` : '', p.snippet].filter(Boolean).join(' · ') || p.name,
        source: getHostname(p.productUrl),
      });
    }
  }
  for (const s of reviewSnippets) {
    const key = s.url.toLowerCase();
    if (!seenSourceUrls.has(key) && sources.length < 8) {
      seenSourceUrls.add(key);
      sources.push(s);
    }
  }

  const prefSummaryLines: string[] = [
    `- Product Focus: ${preferences.productQuery}`,
    preferences.budgetText ? `- Budget Constraint: ${preferences.budgetText}` : '',
    preferences.preferredPlatform ? `- Preferred Store: ${preferences.preferredPlatform}` : '',
    preferences.sizeOrVariant ? `- Required Size / Variant: ${preferences.sizeOrVariant}` : '',
    preferences.requiredFeatures.length > 0
      ? `- Required Features: ${preferences.requiredFeatures.join(', ')}`
      : '',
    preferences.rejectedProducts.length > 0
      ? `- User Rejected / Avoid: ${preferences.rejectedProducts.join(', ')}`
      : '',
  ].filter(Boolean);

  const productContextLines = products.map((p, i) => {
    const parts = [
      `[${i + 1}] ${p.name}`,
      `Store: ${p.platform}`,
      p.badge ? `Badge: ${p.badge}` : '',
      p.price ? `Verified Price: ${p.price}` : 'Price: Check live store page (do NOT invent a price)',
      p.rating ? `Verified Rating: ${p.rating}${p.reviewCount ? ` (${p.reviewCount})` : ''}` : '',
      p.variantInfo ? `Variant: ${p.variantInfo}` : '',
      `Link: ${p.productUrl}`,
      p.snippet ? `Details: ${p.snippet}` : '',
    ].filter(Boolean);
    return parts.join(' | ');
  });

  const reviewContextLines = reviewSnippets
    .slice(0, 4)
    .map((r, i) => `[R${i + 1}] ${r.title} (${r.source || getHostname(r.url)}): ${r.snippet}`);

  const verifiedContextText = [
    `ACTIVE CONVERSATION SHOPPING PREFERENCES:\n${prefSummaryLines.join('\n')}`,
    productContextLines.length > 0
      ? `VERIFIED LIVE PRODUCTS DISPLAYED AS VISUAL CARDS ABOVE YOUR TEXT:\n${productContextLines.join('\n')}`
      : 'No verified live product cards could be extracted from shopping stores for this query.',
    reviewContextLines.length > 0
      ? `ADDITIONAL LIVE REVIEWS & BUYING CONTEXT:\n${reviewContextLines.join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    products,
    sources,
    verifiedContextText,
    preferences,
    available: products.length > 0 || sources.length > 0,
    notice:
      products.length === 0 && sources.length === 0
        ? 'Live shopping search is temporarily unreachable.'
        : undefined,
  };
}
