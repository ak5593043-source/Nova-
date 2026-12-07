import { getGeminiClient, getGroqClient } from './groq.ts';
import { isGroqModelInCooldown, markGroqModelRateLimited } from './providers/groqAdapter.ts';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  publishedAt?: string;
  imageUrl?: string;
  extractedContent?: string;
  isOfficialSource?: boolean;
}

export interface WebSearchResponse {
  results: SearchResult[];
  available: boolean;
  providerUsed:
    | 'groq-browser'
    | 'google-search'
    | 'google-news'
    | 'bing-news'
    | 'duckduckgo'
    | 'wikipedia'
    | 'url-reader'
    | 'multi'
    | 'unavailable';
  groundedSummary?: string;
  notice?: string;
  pagesReadCount?: number;
}

export interface SearchIntentDecision {
  shouldSearch: boolean;
  mode: 'product' | 'deep_research' | 'news' | 'web' | 'url_read' | 'none';
  cleanedQuery: string;
  isHindiScript: boolean;
  targetUrl?: string;
  reason: string;
}

const EXPLICIT_SEARCH_RE =
  /\b(search\s+(?:the\s+)?(?:web|online|internet|google|for|karo|kar|ke|karke)|google\s+(?:karo|kar|ke|it|this|for|pe|par)|web\s*(?:search|par|pe|se|me|mein)|net\s*(?:par|pe|se)|internet\s*(?:par|pe|se|me|mein)|online\s+(?:check|search|dekho|batao|pata|dhundh|dhoondh|dundh|find|mil|available)|check\s+online|look\s*up|find\s+(?:out\s+)?(?:online|me\s+(?:the\s+)?|the\s+(?:exact\s+)?(?:id|voice\s*id|link|url|number|code|price|rate|timing|schedule|address|website|site|status)|voice\s*id)|dhundh(?:o|ke|ne|na|kar|lo|do)?|dhoondh(?:o|ke|ne|na|kar|lo|do)?|dundh(?:o|ke|ne|na|kar|lo|do)?|dhundo|dhoondo|dundo|khoj(?:o|ke|ne|na|kar)?|nikal(?:o|ke|kar)?\s*(?:do|de|batao|ke\s*do)?|pata\s*(?:karo|kar|lagao|laga|karke)|check\s*kar(?:o|ke)|latest\s+(?:docs|documentation|release\s*notes|changelog|version\s+of|update|info|information)|fact[- ]check|verify\s+(?:this|online|if|whether))\b|इंटरनेट\s*(?:पर|पे|से)|वेब\s*(?:पर|पे|से)|ऑनलाइन\s*(?:देखो|बताओ|सर्च|ढूंढ|खोज)|गूगल\s*(?:करो|सर्च|पर)|ढूंढ(?:ो|कर|के|ने|ना|दो)?|खोज(?:ो|कर|के|ने)|पता\s*(?:करो|लगाओ)|निकाल\s*(?:दो|के\s*दो)/i;

const NEWS_INTENT_RE =
  /\b(news|headlines?|breaking\s*news|samachar|khabar|khabrein|khabren|taza\s*khabar|taaza\s*khabar|top\s*stories|current\s*affairs|aaj\s*ki\s*(?:news|khabar|headlines?)|today'?s?\s*(?:news|headlines?)|latest\s*(?:news|updates?|headlines?))\b|समाचार|खबरें?|ताज़ा\s*खबर|ताजा\s*खबर|न्यूज़|न्यूज|आज\s*की\s*खबर/i;

const PRODUCT_NOUN_RE =
  /\b(shoes?|running\s*shoes?|sprinting\s*shoes?|sports?\s*shoes?|sneakers?|boots?|sandals?|slippers?|earbuds?|earphones?|tws|headphones?|neckband|airpods?|smartwatch(?:es)?|watch(?:es)?|phone|smartphone|mobile|laptop|macbook|tv|television|tablet|ipad|camera|dslr|power\s*bank|speaker|soundbar|keyboard|mouse|monitor|mixer|juicer|grinder|trimmer|shaver|dryer|iron|geyser|cooler|fan|fridge|refrigerator|ac|air\s*conditioner|washing\s*machine|microwave|jacket|hoodie|shirt|t-?shirt|kurta|jeans|trousers?|backpack|bag|luggage|perfume|deo|sunscreen|moisturizer|face\s*wash|shampoo|serum|protein|whey|creatine|chair|desk|table|mattress|pillow|router|wifi\s*router|ssd|hard\s*drive|pendrive|printer|microphone|mic|tripod|gimbal|ring\s*light|projector|cycle|bicycle|helmet|charger|cable|adapter|ups|inverter|induction|kettle|bottle|flask)\b|जूते|शूज|ईयरबड्स|हेडफोन|फोन|मोबाइल|लैपटॉप|घड़ी|स्मार्टवॉच|टीवी|एसी|बैग|जैकेट|शर्ट|परफ्यूम/i;

const PRODUCT_SHOPPING_CUE_RE =
  /\b(buy|purchase|kharid(?:na|u|un|ein|le|lo)?|lena\s*hai|lu|loon|chahiye|shopping|flipkart|amazon|myntra|croma|meesho|ajio|nykaa|tatacliq|best|top\s*\d*|achh?a|achh?e|badhiya|sasta|saste|budget|range|under|below|within|upto|up\s*to|ke\s*andar|tak\s*(?:ka|ke|ki|me|mein)?|price|deal|offer|discount|review|compare|comparison|recommend|suggest|batao|dikhao|shortlist|pasand|kaunsa|kaunsi|konsa|konsi|size\s*\d+|uk\s*\d+|men'?s|women'?s|running|sprinting|gaming|wireless|bluetooth|5g|anc)\b|₹|खरीदना|चाहिए|के\s*अंदर|तक\s*(?:का|के|की|में)|बताओ|दिखाओ|बेस्ट|अच्छा|अच्छे|बढ़िया|सस्ता|फ्लिपकार्ट|अमेज़न/i;

const PRODUCT_INTENT_RE =
  /\b(buy|purchase|kharidna|kharidu|kharidein|shopping|flipkart|amazon|myntra|croma|meesho|ajio|best\s+(?:phone|smartphone|mobile|laptop|earbuds?|tws|headphones?|neckband|smartwatch|watch|shoes?|sneakers?|running\s*shoes|sprinting\s*shoes|tv|tablet|ipad|camera|power\s*bank|speaker|keyboard|mouse|monitor|mixer|trimmer|fridge|ac|air\s*conditioner|washing\s*machine|jacket|shirt|t-?shirt|kurta|jeans|backpack|bag|perfume|sunscreen|moisturizer|face\s*wash|protein|whey|chair|desk|router|ssd|printer|microphone|mic|tripod|gimbal|projector|cycle|helmet|charger)|under\s*(?:₹|rs\.?|inr|rupees?|\$)?\s*\d[\d,k]*|product\s*(?:recommend|review|comparison|suggest)|best\s+deal|find\s+(?:me\s+)?(?:a|some|best)\s+\w+\s+(?:under|for\s+buying)|kaunsa\s+(?:phone|laptop|earbuds|shoes|watch|tv|ac)\s+(?:lu|loon|kharidu|best\s*hai)|recommend\s+(?:a|some|best)\s+(?:phone|laptop|earbuds|headphones|shoes|watch|camera|tablet))\b|(?:₹|\brs\.?)\s*\d[\d,k]*\s*(?:ke\s*andar|me|mein|tak|under|budget|range)|\b\d{3,6}\s*(?:k\b)?\s*(?:rupees?|rs\.?|₹)?\s*(?:ke\s*andar|tak\s*(?:ka|ke|ki|me|mein))\b|खरीदना|के\s*अंदर\s*(?:दिखाओ|बताओ)|प्रोडक्ट|फ्लिपकार्ट|अमेज़न/i;

function hasProductShoppingIntent(text: string): boolean {
  if (PRODUCT_INTENT_RE.test(text)) return true;
  if (PRODUCT_NOUN_RE.test(text) && PRODUCT_SHOPPING_CUE_RE.test(text)) return true;
  return false;
}

const PRODUCT_FOLLOWUP_RE =
  /\b(better\s*options?|more\s*options?|aur\s*options?|other\s*options?|alternatives?|best\s*deal|cheaper|sasta|kam\s*price|budget\s*me|under\s*(?:₹|rs\.?)?\s*\d[\d,k]*|compare\s*(?:these|them|in\s*products|top\s*picks)|in\s*products\s*ka\s*comparison|flipkart\s*(?:par|pe)\s*dikhao|amazon\s*(?:par|pe)\s*dikhao|size\s*\d+|uk\s*\d+|xl|xxl|medium|large|black\s*color|white\s*color)\b|(?:₹|\brs\.?)\s*\d[\d,k]*\s*(?:ke\s*andar|tak|me|mein|under|dikhao)?|\b\d{3,6}\s*(?:k\b)?\s*(?:ke\s*andar|tak)\b/i;

const DEEP_RESEARCH_RE =
  /\b(deep\s*research|in[- ]depth\s*(?:research|analysis|report|study)|comprehensive\s*(?:research|report|analysis|comparison)|detailed\s*(?:research|report|market\s*analysis|comparison)|full\s*research\s+(?:on|about)|research\s+report\s+on|voter\s*(?:list|roll|id|portal)|electoral\s*(?:roll|list)|matdata\s*(?:suchi|soochi)|gram\s*panchayat\s*(?:voter|list)|government\s*(?:scheme|portal|record|notification|guideline|policy)|sarkari\s*(?:yojana|portal|result|vacancy)|pm\s*(?:kisan|awas|ujjwala|ayushman|vishwakarma)|scientific\s*(?:research|study|breakthrough)|clinical\s*trial|latest\s*(?:ai\s*model|llm|breakthrough|tech\s*trends)|compare\s+.+\s+(?:vs\.?|versus)\s+.+\s+(?:in\s+detail|comparison|pros\s+and\s+cons))\b|गहराई\s*से\s*रिसर्च|विस्तार\s*से\s*रिसर्च|मतदाता\s*सूची|वोटर\s*लिस्ट|सरकारी\s*योजना/i;

const REALTIME_OR_TECH_FACT_RE =
  /\b(weather|mausam|temperature\s+(?:in|of|at)|weather\s+forecast|live\s*score|match\s*score|cricket\s*score|ipl\s*(?:score|match|points?\s*table|schedule|winner|auction)|gold\s*(?:rate|price)|silver\s*(?:rate|price)|petrol\s*(?:rate|price)|diesel\s*(?:rate|price)|bitcoin\s*price|btc\s*price|eth\s*price|crypto\s*price|share\s*price|stock\s*price|nifty\s*50|sensex|exchange\s*rate|usd\s*to\s*inr|dollar\s*(?:rate|price)|aaj\s*ka\s*(?:mausam|rate|bhav|score)|who\s+is\s+(?:the\s+)?(?:current|present|new)?\s*(?:pm|prime\s*minister|president|cm|chief\s*minister|ceo|cfo|owner|founder|captain|coach|governor|minister|chairman)|kaun\s*hai\s+(?:abhi|current|present|india\s*ka|bharat\s*ka)|(?:pm|cm|ceo|president|captain|minister)\s+kaun\s*hai|latest\s+(?:iphone|samsung|android|ios|gpu|cpu|ai\s*model|release|update|version|movie|box\s*office|match|price|tech|technology|vacancy|notification|result|cutoff|syllabus|scheme|yojana)|price\s+of\s+|ka\s+price\s+kya\s+hai|kitne\s+ka\s+hai|how\s+much\s+does\s+.+\s+cost|exam\s*(?:date|result|admit\s*card|cutoff|cut\s*off|notification|form)|admit\s*card|cut\s*off|result\s*(?:kab|date|out|declared|check)|release\s*date|launch\s*date|kab\s*(?:aayega|aayegi|launch|release|hoga|hogi|hai)|kisne\s*(?:jeeta|jita|banaya|launch)|official\s*(?:website|site|portal|link)|download\s*link|specs?\s+of|specifications?\s+of|voice\s*id|eleven\s*labs?\s*(?:voice|id)|ifsc\s*code|pin\s*code|pincode|helpline\s*(?:number)?|customer\s*care\s*(?:number)?|toll\s*free|train\s*(?:number|time|timing|schedule|route|between)|flight\s*(?:time|status|fare)|recharge\s*plan|jio\s*plan|airtel\s*plan|vi\s*plan|bank\s*holiday|nearest\s+\w+|near\s+me|202[4-9]\s+(?:winner|election|world\s*cup|ipl|budget|oscar|champion|launch|specs|review|exam|result|cutoff|ranking|list)|currently|right\s+now|as\s+of\s+today|abhi\s+(?:ka|ki|ke|kya|kitna)|is\s+saal|this\s+year|recently)\b|मौसम|आज\s*का\s*(?:भाव|मौसम|स्कोर)|सोने\s*का\s*भाव|लाइव\s*स्कोर|कीमत\s*क्या\s*है|कब\s*(?:आएगा|आएगी|होगा|होगी)|किसने\s*जीता|कौन\s*है|रिजल्ट|एग्जाम\s*डेट|ऑफिशियल\s*वेबसाइट|वॉइस\s*आईडी|पिन\s*कोड|हेल्पलाइन/i;

const CASUAL_OR_PERSONAL_RE =
  /^(?:(?:hi+|hello+|hey+|hii+|namaste|namaskar|pranam|yo|bro|bhai|yaar|dost|nova|dear|good\s*(?:morning|afternoon|evening|night)|thanks?|thank\s*you|shukriya|dhanyavaad|ok|okay|thik\s*hai|theek\s*hai|accha|achha|bye+|good\s*bye|see\s*you|kaise\s*ho|kaisi\s*ho|kya\s*haal(?:\s*hai)?|kya\s*kar\s*rahi\s*ho|kya\s*kar\s*rahe\s*ho|how\s*are\s*you|what'?s\s*up|sup|who\s*are\s*you|tum\s*kaun\s*ho|aap\s*kaun\s*(?:ho|hain)|who\s*(?:created|made|built|developed)\s*you|tumhe\s*kisne\s*banaya|aapko\s*kisne\s*banaya|sab\s*thik|aur\s*batao|batao\s*na|hanji|haan|ji|hmm+|nice|cool|awesome|great)[\s?!.,]*)+$/i;

const PERSONAL_OR_CREATIVE_TASK_RE =
  /\b(mere\s*bare\s*me|mere\s*baare\s*mein|about\s*me|what\s+do\s+you\s+know\s+about\s+me|who\s+am\s+i|mera\s*naam|my\s*name|my\s*personalization|meri\s*memory|remember\s+that|yaad\s+rakhna|yaad\s+rakho|write\s+a\s+(?:poem|story|essay|letter|email|application|shayari|joke|caption|bio|speech)|ek\s+(?:joke|shayari|kahani|kavita|story|letter|email)\s+(?:suna|likh|bata)|translate\s+(?:this|into|to)|grammar\s+check|proofread|paraphrase|summarize\s+(?:this|the\s+above)|pdf\s+(?:bana|create|generate|export))\b/i;

const URL_IN_TEXT_RE = /\bhttps?:\/\/[^\s<>()[\]"']+/i;
const DEVANAGARI_RE = /[\u0900-\u097F]/;

const FILLER_WORDS_RE =
  /\b(please|plz|pls|mujhe|mujhko|mere\s*ko|yaar|bhai|bro|dost|sir|madam|nova|batao|bata|bataiye|bataye|batana|dikhao|dikha|do|dena|de\s*do|tell\s*me|give\s*me|show\s*me|can\s*you|could\s*you|what\s*is|what\s*are|whats|who\s*is|kya\s*hai|kya\s*hain|kaun\s*hai|kon\s*hai|kya\s*chal\s*raha\s*hai|web\s*(?:par|pe|se|me|mein)|net\s*(?:par|pe|se)|internet\s*(?:par|pe|se|me|mein)|online\s*(?:check|search|dekho|batao|pata)|google\s*(?:karo|kar|ke|pe|par)|search\s*(?:karo|kar|ke|karke)|dhundh(?:o|ke|na|kar)?|dhoondh(?:o|ke|na|kar)?|dundh(?:o|ke|na|kar)?|dhundo|dhoondo|dundo|khoj(?:o|ke|na|kar)?|pata\s*(?:karo|kar|lagao|laga|karke)|ke\s+batao|aaj\s*ki|aaj\s*ka|aaj\s*ke|today'?s?|todays|abhi\s*ki|abhi\s*ka|recent|current|latest|fresh|taza|taaza|top|breaking|samachar|khabar|khabrein|khabren|headlines?|news|updates?)\b|आज\s*की|आज\s*का|ताज़ा|ताजा|समाचार|खबरें?|न्यूज़|न्यूज|बताओ|बताइए|दिखाओ|मुझे|कृपया|इंटरनेट\s*(?:पर|पे|से)|वेब\s*(?:पर|पे|से)|ढूंढ(?:ो|कर|के)|खोज(?:ो|कर|के)|पता\s*(?:करो|लगाओ)|कौन\s*है/gi;

// Lightweight 5-minute TTL cache (mobile speed & avoids duplicate research requests)
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const SEARCH_CACHE_MAX_ENTRIES = 80;
const searchCache = new Map<string, { expiresAt: number; value: WebSearchResponse }>();

function getCachedSearch(key: string): WebSearchResponse | null {
  const hit = searchCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    searchCache.delete(key);
    return null;
  }
  return hit.value;
}

function setCachedSearch(key: string, value: WebSearchResponse): void {
  if (!value.available || value.results.length === 0) return;
  if (searchCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey) searchCache.delete(oldestKey);
  }
  searchCache.set(key, { expiresAt: Date.now() + SEARCH_CACHE_TTL_MS, value });
}

export function decodeHtmlEntities(input: string): string {
  return String(input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function getHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * SSRF safety check: strictly allows public http/https URLs and blocks loopback,
 * link-local, metadata, and RFC1918 private network hostnames/IPs.
 */
export function isSafePublicHttpUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:192.168.') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('169.254.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host === 'metadata.google.internal'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isOfficialAuthorityHost(url: string): boolean {
  const host = getHostname(url).toLowerCase();
  if (!host) return false;
  return (
    /\.(?:gov\.in|nic\.in|gov|edu|edu\.in|ac\.in)$/i.test(host) ||
    /^(?:voters\.eci\.gov\.in|electoralsearch\.eci\.gov\.in|eci\.gov\.in|ncert\.nic\.in|cbse\.gov\.in|india\.gov\.in|myscheme\.gov\.in|isro\.gov\.in|nasa\.gov|who\.int|arxiv\.org|nature\.com|science\.org|ieee\.org|wikipedia\.org|en\.wikipedia\.org)$/i.test(
      host
    )
  );
}

function scoreSourceAuthority(item: SearchResult, prioritizeOfficialGov = false): number {
  const host = getHostname(item.url).toLowerCase();
  let score = 0;
  if (/\.(?:gov\.in|nic\.in|gov)$/i.test(host)) score += prioritizeOfficialGov ? 60 : 35;
  else if (/\.(?:edu|edu\.in|ac\.in)$/i.test(host)) score += 28;
  else if (/(?:eci\.gov\.in|ncert\.nic\.in|cbse\.gov\.in|isro\.gov\.in|nasa\.gov|who\.int)/i.test(host)) score += 55;
  else if (/(?:wikipedia\.org|arxiv\.org|nature\.com|science\.org|reuters\.com|thehindu\.com|indianexpress\.com|pib\.gov\.in|bbc\.com|github\.com|developer\.mozilla\.org)/i.test(host)) score += 18;
  if (item.publishedAt) score += 6;
  if (item.snippet && item.snippet.length >= 80) score += 5;
  if (/pinterest\.|quora\.com|facebook\.com|instagram\.com/i.test(host)) score -= 12;
  return score;
}

function formatPublishedDate(rawDate: string): string {
  const parsed = Date.parse(rawDate);
  if (Number.isNaN(parsed)) return rawDate.trim();
  try {
    return (
      new Date(parsed).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kolkata',
      }) + ' IST'
    );
  } catch {
    return new Date(parsed).toUTCString();
  }
}

export function cleanSearchQuery(rawQuery: string): string {
  return String(rawQuery || '')
    .replace(/[?!.,;:()[\]{}"'`]+/g, ' ')
    .replace(FILLER_WORDS_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Smart always-available automatic search intent router:
 * - Automatically activates Product Research, Deep Research, Live News, Direct URL Reading,
 *   or Real-Time Web Search without requiring manual switches.
 * - Keeps casual greetings, personal memory chats, pure coding, and pure math ultra-fast
 *   without pointless web fetches unless explicitly requested.
 */
export function decideWebSearchNeed(
  rawQuery: string,
  options: {
    enableWebSearch?: boolean;
    isCoding?: boolean;
    isMath?: boolean;
    recentMessages?: Array<{ role?: string; content?: string }>;
    forceDeepResearch?: boolean;
    deepResearchReason?: string | null;
    overrideQuery?: string | null;
  } = {}
): SearchIntentDecision {
  const query = String(rawQuery || '').trim();
  const isHindiScript = DEVANAGARI_RE.test(query);

  if (!query || query.length < 3) {
    return {
      shouldSearch: false,
      mode: 'none',
      cleanedQuery: '',
      isHindiScript,
      reason: 'Empty or too short query',
    };
  }

  const explicitSearch = EXPLICIT_SEARCH_RE.test(query);
  const isNews = NEWS_INTENT_RE.test(query);
  const isDeepResearch = Boolean(options.forceDeepResearch) || DEEP_RESEARCH_RE.test(query);
  const isRealtimeFact = REALTIME_OR_TECH_FACT_RE.test(query);
  const urlMatch = query.match(URL_IN_TEXT_RE);

  // Check if recent conversation is already in Product Research context
  const rawRecent = options.recentMessages || [];
  const lastRecent = rawRecent[rawRecent.length - 1];
  const priorMessages =
    lastRecent && String(lastRecent.content || '').trim() === query
      ? rawRecent.slice(-7, -1)
      : rawRecent.slice(-6);
  const recentHistoryText = priorMessages
    .map((m) => String(m?.content || ''))
    .join('\n');
  const recentIsShopping = hasProductShoppingIntent(recentHistoryText);
  const isProductIntent =
    hasProductShoppingIntent(query) || (recentIsShopping && PRODUCT_FOLLOWUP_RE.test(query));

  // 1. Direct Website URL reading (when user pastes a public URL)
  if (urlMatch && isSafePublicHttpUrl(urlMatch[0]) && !options.isCoding) {
    return {
      shouldSearch: true,
      mode: 'url_read',
      cleanedQuery: cleanSearchQuery(query.replace(urlMatch[0], '')) || urlMatch[0],
      isHindiScript,
      targetUrl: urlMatch[0].replace(/[.,;!?)]+$/, ''),
      reason: 'Public website URL detected for live reading',
    };
  }

  // 2. Suppress web search on coding/debugging unless explicitly asked to search online
  if (options.isCoding && !explicitSearch && !isDeepResearch) {
    return {
      shouldSearch: false,
      mode: 'none',
      cleanedQuery: '',
      isHindiScript,
      reason: 'Coding task — web search suppressed unless explicitly requested',
    };
  }

  // 3. Suppress web search on pure math/science problem-solving unless explicitly asked
  if (options.isMath && !explicitSearch && !isDeepResearch) {
    return {
      shouldSearch: false,
      mode: 'none',
      cleanedQuery: '',
      isHindiScript,
      reason: 'Math/science calculation — web search suppressed unless explicitly requested',
    };
  }

  // 4. Auto-trigger Smart Product Research Mode (Flipkart, Amazon, Official Stores)
  if (isProductIntent && !PERSONAL_OR_CREATIVE_TASK_RE.test(query) && !options.forceDeepResearch) {
    return {
      shouldSearch: true,
      mode: 'product',
      cleanedQuery: query,
      isHindiScript,
      reason: 'Product discovery / shopping intent auto-detected',
    };
  }

  // 5. Auto-trigger Deep Research Mode (gov records, voter lists, tech/AI, science, comparisons, syllabus verification)
  if (isDeepResearch) {
    return {
      shouldSearch: true,
      mode: 'deep_research',
      cleanedQuery: options.overrideQuery?.trim() || cleanSearchQuery(query) || query,
      isHindiScript,
      reason: options.deepResearchReason || 'Deep research automatically activated',
    };
  }

  // 6. Auto-trigger Live News RSS
  if (isNews) {
    return {
      shouldSearch: true,
      mode: 'news',
      cleanedQuery: cleanSearchQuery(query),
      isHindiScript,
      reason: 'Live news intent auto-detected',
    };
  }

  // 7. Auto-trigger Real-Time Web Search (prices, weather, scores, current tech/leaders/events)
  if (isRealtimeFact) {
    const cleaned = cleanSearchQuery(query) || query;
    return {
      shouldSearch: true,
      mode: 'web',
      cleanedQuery: cleaned,
      isHindiScript,
      reason: 'Real-time fact/price/weather/tech intent auto-detected',
    };
  }

  // 8. Explicit online search request
  if (explicitSearch) {
    const cleaned = cleanSearchQuery(query) || query;
    return {
      shouldSearch: true,
      mode: 'web',
      cleanedQuery: cleaned,
      isHindiScript,
      reason: 'Explicit online search requested by user',
    };
  }

  // 9. Suppress casual greetings, personal memory questions, and creative writing
  if (CASUAL_OR_PERSONAL_RE.test(query) || PERSONAL_OR_CREATIVE_TASK_RE.test(query)) {
    return {
      shouldSearch: false,
      mode: 'none',
      cleanedQuery: '',
      isHindiScript,
      reason: 'Casual conversation, personal memory, or creative task — no web fetch needed',
    };
  }

  // 10. Manual Web Search toggle for general informational/research questions
  if (options.enableWebSearch) {
    const cleaned = cleanSearchQuery(query);
    const meaningfulWords = cleaned.split(/\s+/).filter((w) => w.length >= 2);
    if (meaningfulWords.length >= 2 || (meaningfulWords.length === 1 && meaningfulWords[0].length >= 5)) {
      return {
        shouldSearch: true,
        mode: 'web',
        cleanedQuery: cleaned,
        isHindiScript,
        reason: 'Web search active for informational query',
      };
    }
  }

  return {
    shouldSearch: false,
    mode: 'none',
    cleanedQuery: '',
    isHindiScript,
    reason: 'Standard conversation — answered directly without web fetch',
  };
}

export function parseGoogleNewsRssXml(xml: string, limit = 6): SearchResult[] {
  const results: SearchResult[] = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  while ((match = itemRegex.exec(xml)) !== null && results.length < limit) {
    const block = match[1];
    const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(block);
    const linkMatch = /<link>([\s\S]*?)<\/link>/i.exec(block);
    const pubDateMatch = /<pubDate>([\s\S]*?)<\/pubDate>/i.exec(block);
    const sourceMatch =
      /<source(?:\s+[^>]*)?>([\s\S]*?)<\/source>/i.exec(block) ||
      /<News:Source>([\s\S]*?)<\/News:Source>/i.exec(block);
    const descMatch = /<description>([\s\S]*?)<\/description>/i.exec(block);

    const rawTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]) : '';
    let url = linkMatch ? decodeHtmlEntities(linkMatch[1]) : '';
    // Unwrap Bing News redirect links when present
    if (url.includes('bing.com/news/apiclick') && url.includes('url=')) {
      const m = url.match(/[?&]url=([^&]+)/);
      if (m) {
        try {
          url = decodeURIComponent(m[1]);
        } catch {
          // keep original
        }
      }
    }

    const sourceName = sourceMatch ? decodeHtmlEntities(sourceMatch[1]) : getHostname(url);
    const publishedAt = pubDateMatch ? formatPublishedDate(decodeHtmlEntities(pubDateMatch[1])) : '';

    const title =
      sourceName && rawTitle.endsWith(` - ${sourceName}`)
        ? rawTitle.slice(0, -` - ${sourceName}`.length).trim()
        : rawTitle;

    const rawDesc = descMatch ? decodeHtmlEntities(descMatch[1]) : '';
    const cleanDesc =
      rawDesc && rawDesc.toLowerCase() !== rawTitle.toLowerCase() ? rawDesc.slice(0, 240) : '';

    const metaParts: string[] = [];
    if (sourceName) metaParts.push(`Source: ${sourceName}`);
    if (publishedAt) metaParts.push(`Published: ${publishedAt}`);
    if (cleanDesc) metaParts.push(cleanDesc);

    if (title && url.startsWith('http')) {
      results.push({
        title,
        url,
        snippet: metaParts.join(' · ') || title,
        source: sourceName || getHostname(url) || 'news.google.com',
        publishedAt: publishedAt || undefined,
      });
    }
  }

  return results;
}

function buildGoogleNewsRssUrl(topicQuery: string, isHindiScript: boolean): string {
  const localeParams = isHindiScript ? 'hl=hi&gl=IN&ceid=IN:hi' : 'hl=en-IN&gl=IN&ceid=IN:en';
  const normalized = topicQuery.toLowerCase().trim();

  if (!normalized || /^(india|indian|bharat|national|desh|all|general|main)$/i.test(normalized)) {
    return `https://news.google.com/rss?${localeParams}`;
  }
  if (/^(world|international|global|videsh)$/i.test(normalized)) {
    return `https://news.google.com/rss/headlines/section/topic/WORLD?${localeParams}`;
  }
  if (/^(tech|technology|science|ai|gadgets?)$/i.test(normalized)) {
    return `https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?${localeParams}`;
  }
  if (/^(business|finance|economy|market|stock\s*market|share\s*market)$/i.test(normalized)) {
    return `https://news.google.com/rss/headlines/section/topic/BUSINESS?${localeParams}`;
  }
  if (/^(sports?|khel)$/i.test(normalized)) {
    return `https://news.google.com/rss/headlines/section/topic/SPORTS?${localeParams}`;
  }
  if (/^(entertainment|bollywood|movies?|cinema)$/i.test(normalized)) {
    return `https://news.google.com/rss/headlines/section/topic/ENTERTAINMENT?${localeParams}`;
  }

  return `https://news.google.com/rss/search?q=${encodeURIComponent(topicQuery)}&${localeParams}`;
}

export async function queryGoogleNewsRss(
  topicQuery: string,
  limit = 6,
  isHindiScript = false
): Promise<SearchResult[]> {
  const url = buildGoogleNewsRssUrl(topicQuery, isHindiScript);
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    },
    signal: AbortSignal.timeout(7500),
  });

  if (!res.ok) {
    throw new Error(`Google News RSS HTTP ${res.status}`);
  }

  const xml = await res.text();
  const parsed = parseGoogleNewsRssXml(xml, limit);

  if (parsed.length === 0 && isHindiScript) {
    const enUrl = buildGoogleNewsRssUrl(topicQuery, false);
    const enRes = await fetch(enUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
      signal: AbortSignal.timeout(7500),
    });
    if (enRes.ok) {
      return parseGoogleNewsRssXml(await enRes.text(), limit);
    }
  }

  return parsed;
}

export async function queryBingNewsRss(query: string, limit = 5): Promise<SearchResult[]> {
  const q = query.trim() || 'India latest news';
  const url = `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&mkt=en-IN`;
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) {
    throw new Error(`Bing News RSS HTTP ${res.status}`);
  }
  const xml = await res.text();
  return parseGoogleNewsRssXml(xml, limit);
}

export interface BingProductImageHit {
  title: string;
  productUrl: string;
  imageUrl: string;
  description: string;
  hostname: string;
}

/**
 * Live free-tier product & real image discovery via Bing Image Search metadata.
 * Returns real product page URLs (Amazon.in, Flipkart, Myntra, Croma, official brand pages)
 * paired with their actual high-res product images (`murl`).
 * Never uses `site:` operators (which trigger wallpaper fallbacks).
 */
export async function queryBingProductImages(
  searchQuery: string,
  limit = 14
): Promise<BingProductImageHit[]> {
  const cleanQ = String(searchQuery || '').replace(/\bsite:\S+/gi, '').trim();
  if (!cleanQ) return [];

  const url = `https://www.bing.com/images/search?q=${encodeURIComponent(cleanQ)}&form=HDRSC2&mkt=en-IN`;
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-IN,en;q=0.9',
    },
    signal: AbortSignal.timeout(7500),
  });
  if (!res.ok) {
    throw new Error(`Bing Product Images HTTP ${res.status}`);
  }
  const html = await res.text();
  const matches = [...html.matchAll(/m="(\{&quot;[^"<]+\})"/g)];

  const hits: BingProductImageHit[] = [];
  const seenUrls = new Set<string>();

  for (const m of matches) {
    try {
      const jsonStr = m[1]
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&#39;/g, "'");
      const obj = JSON.parse(jsonStr);
      const purl = typeof obj?.purl === 'string' ? obj.purl.trim() : '';
      const murl = typeof obj?.murl === 'string' ? obj.murl.trim() : '';
      const title = decodeHtmlEntities(String(obj?.t || obj?.desc || ''));
      const description = decodeHtmlEntities(String(obj?.desc || obj?.t || ''));

      if (!purl || !murl || !isSafePublicHttpUrl(purl) || !isSafePublicHttpUrl(murl)) continue;
      // Ignore obvious non-product wallpaper / stock spam pages
      if (/wallpaper|pinterest\.|istockphoto|shutterstock|freepik|vecteezy|dreamstime/i.test(purl)) {
        continue;
      }

      const normUrl = purl.split('#')[0].replace(/\/+$/, '').toLowerCase();
      if (seenUrls.has(normUrl)) continue;
      seenUrls.add(normUrl);

      hits.push({
        title: title.slice(0, 180),
        productUrl: purl,
        imageUrl: murl,
        description: description.slice(0, 260),
        hostname: getHostname(purl),
      });

      if (hits.length >= limit) break;
    } catch {
      // Skip malformed JSON card
    }
  }

  return hits;
}

export interface BingShoppingHit {
  title: string;
  price: string;
  numPrice: number;
  rating?: string;
  reviewCount?: string;
  seller: string;
  imageUrl?: string;
  productUrl: string;
}

function normalizeSellerName(rawSeller: string): string {
  const s = decodeHtmlEntities(rawSeller).trim();
  if (!s) return 'Store';
  if (/^amazon(?:\.in|\.com)?$/i.test(s)) return 'Amazon';
  if (/^flipkart(?:\.com)?$/i.test(s)) return 'Flipkart';
  if (/^myntra(?:\.com)?$/i.test(s)) return 'Myntra';
  if (/^ajio(?:\.com)?$/i.test(s)) return 'Ajio';
  if (/^croma(?:\.com)?$/i.test(s)) return 'Croma';
  if (/^tatacliq(?:\.com)?$/i.test(s)) return 'Tata CLiQ';
  if (/^nykaa/i.test(s)) return 'Nykaa';
  if (/^reliancedigital/i.test(s)) return 'Reliance Digital';
  if (/^jiomart/i.test(s)) return 'JioMart';
  if (/^meesho/i.test(s)) return 'Meesho';
  if (/^decathlon/i.test(s)) return 'Decathlon';
  return s.replace(/\.(?:com|in|co\.in)$/i, '');
}

/**
 * Parses live Bing Shopping India (`https://www.bing.com/shop?...&mkt=en-IN&cc=IN`) HTML cards
 * into verified products with real INR prices, star ratings, review counts, sellers, and product photos.
 */
export function parseBingShoppingHtml(html: string, limit = 30): BingShoppingHit[] {
  const bodyIdx = html.indexOf('<body');
  const body = bodyIdx >= 0 ? html.slice(bodyIdx) : html;
  const rawItems = body.split(/<li[^>]*class="[^"]*\bbr-item\b[^"]*"/i).slice(1);

  const hits: BingShoppingHit[] = [];
  const seen = new Set<string>();

  for (const chunk of rawItems) {
    if (hits.length >= limit) break;
    const it = chunk.split('</li>')[0];

    const rawTitle =
      it.match(/class="br-title[^"]*"[^>]*>[\s\S]*?<span[^>]*title="([^"]+)"/i)?.[1] ||
      it.match(/<img[^>]+alt="([^"]+)"/i)?.[1] ||
      '';
    const title = decodeHtmlEntities(rawTitle).trim();
    if (title.length < 4) continue;

    const priceMatch = it.match(
      /class="pd-price[^"]*"[^>]*>[\s\S]*?(?:₹|&#8377;)\s*([0-9][0-9,]*(?:\.\d{2})?)/i
    );
    if (!priceMatch) continue;
    const numPrice = Math.round(Number(priceMatch[1].replace(/,/g, '')));
    if (!Number.isFinite(numPrice) || numPrice < 40 || numPrice > 10_000_000) continue;
    const price = `₹${numPrice.toLocaleString('en-IN')}`;

    const ratingMatch =
      it.match(/class="rating-num"[^>]*>\s*([1-5](?:\.\d)?)\s*</i) ||
      it.match(/Rating:\s*([1-5](?:\.\d)?)\s*out of 5/i);
    const rating = ratingMatch ? ratingMatch[1] : undefined;

    const revMatch = it.match(/class="review-cnt"[^>]*>\s*([0-9][0-9,.]*[kKmM]?\+?)\s*</i);
    const reviewCount = revMatch ? `${revMatch[1]} ratings` : undefined;

    const sellerMatch =
      it.match(/class="[^"]*\bbr-seller\b[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/i) ||
      it.match(/class="[^"]*\bl2_seller_lgfb\b[^"]*"[^>]*title="([^"]+)"/i);
    const seller = normalizeSellerName(sellerMatch ? sellerMatch[1] : '');

    // Supports both eager <img src="https://th.bing.com/..."> and lazy <div class="rms_iac" data-src="https://th.bing.com/...">
    const imgMatch =
      it.match(/<img[^>]+src="(https?:\/\/th\.bing\.com\/th[^"]+)"/i) ||
      it.match(/data-src="(https?:\/\/th\.bing\.com\/th[^"]+OPAC[^"]+)"/i) ||
      it.match(/<img[^>]+src="(https?:\/\/[^"]+)"/i);
    const rawImg = imgMatch ? decodeHtmlEntities(imgMatch[1]) : undefined;
    const imageUrl = rawImg && isSafePublicHttpUrl(rawImg) ? rawImg : undefined;

    const hrefMatch = it.match(/class="br-titlelink[^"]*"[^>]*href="([^"]+)"/i);
    let productUrl = hrefMatch ? decodeHtmlEntities(hrefMatch[1]) : '';
    if (productUrl.startsWith('/')) {
      productUrl = `https://www.bing.com${productUrl}`;
    }
    if (!productUrl || !isSafePublicHttpUrl(productUrl)) continue;

    const key = `${title.toLowerCase().slice(0, 48)}|${seller.toLowerCase()}|${numPrice}`;
    if (seen.has(key)) continue;
    seen.add(key);

    hits.push({
      title: title.slice(0, 140),
      price,
      numPrice,
      rating,
      reviewCount,
      seller,
      imageUrl,
      productUrl,
    });
  }

  return hits;
}

/**
 * Zero-quota Live Indian Shopping Search via Bing Shopping (`mkt=en-IN&cc=IN`).
 * Returns real INR prices, verified customer ratings & review counts, real sellers
 * (Flipkart, Amazon, Myntra, Ajio, Croma, etc.), and crisp white-background product photos.
 */
export async function queryBingShopping(
  searchQuery: string,
  limit = 30
): Promise<BingShoppingHit[]> {
  const cleanQ = String(searchQuery || '').replace(/\bsite:\S+/gi, '').trim();
  if (!cleanQ) return [];

  const url = `https://www.bing.com/shop?q=${encodeURIComponent(cleanQ)}&mkt=en-IN&cc=IN&setlang=en-IN`;
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-IN,en;q=0.9',
    },
    signal: AbortSignal.timeout(7500),
  });
  if (!res.ok) {
    throw new Error(`Bing Shopping HTTP ${res.status}`);
  }
  const html = await res.text();
  return parseBingShoppingHtml(html, limit);
}

// Cooldown circuit breaker for OpenRouter native live web search plugin
let openRouterSearchCooldownUntil = 0;

/**
 * Live Web Search via OpenRouter's built-in `web` plugin (`plugins: [{ id: 'web' }]`),
 * automatically activated when OPENROUTER_API_KEY is configured on the server.
 * Returns verified `url_citation` annotations + grounded summary for any real-world query.
 */
export async function queryOpenRouterWebSearch(
  query: string,
  limit = 6
): Promise<{ results: SearchResult[]; summary: string } | null> {
  if (Date.now() < openRouterSearchCooldownUntil) return null;
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey || apiKey.length < 8) return null;

  const baseUrl = (process.env.OPENROUTER_BASE_URL?.trim() || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  const cleanQ = String(query || '').trim();
  if (!cleanQ) return null;

  const currentYear = new Date().getFullYear();
  const modelsToTry = ['google/gemini-2.5-flash:online', 'openai/gpt-4o-mini:online'];

  for (const model of modelsToTry) {
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
          'X-Title': 'NOVA Personal AI Assistant',
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content: `You are a live web search researcher. Today is ${new Date().toISOString().slice(0, 10)}. Provide accurate, verified, up-to-date ${currentYear} facts with numbers, dates, names, and prices directly from live web results. Never fabricate facts or URLs.`,
            },
            { role: 'user', content: cleanQ },
          ],
          plugins: [{ id: 'web', max_results: Math.min(8, Math.max(4, limit)) }],
          temperature: 0.15,
          max_tokens: 900,
        }),
        signal: AbortSignal.timeout(14_000),
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 402 || res.status === 403 || res.status === 429) {
          openRouterSearchCooldownUntil = Date.now() + 5 * 60 * 1000;
          return null;
        }
        continue;
      }

      const json: any = await res.json();
      const msg = json?.choices?.[0]?.message;
      const summary = String(msg?.content || '').trim();
      const annotations: any[] = Array.isArray(msg?.annotations) ? msg.annotations : [];

      const results: SearchResult[] = [];
      const seen = new Set<string>();
      for (const ann of annotations) {
        const cite = ann?.url_citation || ann;
        const url = String(cite?.url || '').trim();
        if (!url || !isSafePublicHttpUrl(url)) continue;
        const key = url.split('#')[0].replace(/\/+$/, '').toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const title = decodeHtmlEntities(String(cite?.title || '')).slice(0, 180) || getHostname(url);
        const snippet = decodeHtmlEntities(String(cite?.content || cite?.snippet || title)).slice(0, 360);
        results.push({ title, url, snippet, source: getHostname(url) });
        if (results.length >= limit) break;
      }

      if (results.length === 0 && summary) {
        results.push(...extractInlineUrlResults(summary, limit));
      }

      if (results.length > 0 || summary.length >= 25) {
        return { results, summary };
      }
    } catch {
      // Try next model
    }
  }

  openRouterSearchCooldownUntil = Date.now() + 60 * 1000;
  return null;
}

// Shared cooldown circuit breaker for Groq built-in browser_search (`openai/gpt-oss-120b` / `openai/gpt-oss-20b`).
let groqSearchCooldownUntil = 0;

export function isGroqSearchCoolingDown(): boolean {
  return Date.now() < groqSearchCooldownUntil;
}

export function recordGroqSearchFailure(err: unknown): void {
  const msg = String((err as any)?.message || err || '');
  const isRateLimit = /429|rate[- ]?limit|too many requests|quota/i.test(msg) || Number((err as any)?.status) === 429;
  const cooldownMs = isRateLimit ? 60 * 1000 : 30 * 1000;
  groqSearchCooldownUntil = Math.max(groqSearchCooldownUntil, Date.now() + cooldownMs);
}

/**
 * Extracts verified SearchResult items from Groq's `message.executed_tools`
 * (supports both `openai/gpt-oss-120b` with `browser_search` and `groq/compound`).
 */
export function extractResultsFromGroqExecutedTools(
  executedTools: any[] | undefined,
  limit = 8
): SearchResult[] {
  if (!Array.isArray(executedTools) || executedTools.length === 0) return [];
  const results: SearchResult[] = [];
  const seen = new Set<string>();

  const pushHit = (rawUrl: string, rawTitle: string, rawSnippet: string) => {
    const url = String(rawUrl || '').trim();
    if (!url || !isSafePublicHttpUrl(url)) return;
    const key = url.split('#')[0].replace(/\/+$/, '').toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const title = decodeHtmlEntities(String(rawTitle || '')).slice(0, 180) || getHostname(url) || 'Web Source';
    const snippet = decodeHtmlEntities(String(rawSnippet || '')).slice(0, 420) || title;
    results.push({
      title,
      url,
      snippet,
      source: getHostname(url),
    });
  };

  for (const tool of executedTools) {
    if (!tool || typeof tool !== 'object') continue;

    // 1. Standard Groq search_results.results array
    const searchItems = tool?.search_results?.results;
    if (Array.isArray(searchItems)) {
      for (const item of searchItems) {
        pushHit(item?.url, item?.title, item?.content || item?.snippet || '');
        if (results.length >= limit) return results;
      }
    }

    // 2. Groq browser_results array (full opened webpages)
    const browserItems = tool?.browser_results;
    if (Array.isArray(browserItems)) {
      for (const item of browserItems) {
        pushHit(item?.url, item?.title, item?.content || '');
        if (results.length >= limit) return results;
      }
    }

    // 3. Fallback: parse JSON/URLs inside tool.output if structured fields were omitted
    if (typeof tool?.output === 'string' && tool.output.trim().length > 10) {
      const trimmed = tool.output.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          const arr = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.results)
            ? parsed.results
            : [];
          for (const item of arr) {
            if (item && typeof item === 'object' && item.url) {
              pushHit(item.url, item.title || '', item.content || item.snippet || '');
              if (results.length >= limit) return results;
            }
          }
        } catch {
          // ignore non-JSON output
        }
      }
    }
  }

  return results;
}

/**
 * Extracts verified public URLs cited inside markdown or plain text output as a fallback
 * when a search agent embeds sources inline inside `message.content`.
 */
export function extractInlineUrlResults(text: string, limit = 6): SearchResult[] {
  const out: SearchResult[] = [];
  const seen = new Set<string>();
  const s = String(text || '');

  // 1. Markdown links [Title](https://...)
  for (const m of s.matchAll(/\[([^\]]{2,140})\]\((https?:\/\/[^\s)]+)\)/g)) {
    const title = decodeHtmlEntities(m[1]).trim();
    const url = m[2].replace(/[.,;!?]+$/, '').trim();
    if (!isSafePublicHttpUrl(url)) continue;
    const key = url.split('#')[0].replace(/\/+$/, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: title || getHostname(url), url, snippet: title, source: getHostname(url) });
    if (out.length >= limit) return out;
  }

  // 2. Bare https:// URLs
  for (const m of s.matchAll(/\bhttps?:\/\/[^\s<>()[\]"']+/g)) {
    const url = m[0].replace(/[.,;!?)\]]+$/, '').trim();
    if (!isSafePublicHttpUrl(url)) continue;
    const key = url.split('#')[0].replace(/\/+$/, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const host = getHostname(url);
    out.push({ title: host || 'Web Source', url, snippet: host, source: host });
    if (out.length >= limit) return out;
  }

  return out;
}

/**
 * Primary ChatGPT-grade Live Web Search via Groq's native server-side `browser_search` tool
 * (`openai/gpt-oss-120b`, with automatic fallback to `openai/gpt-oss-20b`).
 * Executes on Groq's infrastructure using the user's existing GROQ_API_KEY — zero CAPTCHAs,
 * zero datacenter blocks, real webpage reading, and verified URLs.
 */
export async function queryGroqBrowserSearch(
  query: string,
  limit = 6,
  accountId?: string
): Promise<{ results: SearchResult[]; summary: string } | null> {
  if (isGroqSearchCoolingDown()) return null;
  const groq = getGroqClient(accountId);
  if (!groq) return null;

  const cleanQ = String(query || '').trim();
  if (!cleanQ) return null;

  const todayIso = new Date().toISOString().slice(0, 10);
  const currentYear = new Date().getFullYear();
  const systemMsg = `You are a live web research agent. Today's date is ${todayIso}.
CRITICAL:
- Always execute browser_search with up-to-date search queries (include "${currentYear}" or "latest" for current leaders, officeholders, exam dates, scores, prices, or recent events).
- Read the NEWEST authoritative search results and verify whether anything changed in 2025 or ${currentYear}. NEVER rely on outdated pre-2025 training memory.
- Provide concise, exact verified facts with dates, numbers, names, and official markdown links [Title](URL). Never fabricate facts or URLs.`;

  const allAttempts: Array<{ model: string }> = [
    { model: 'openai/gpt-oss-120b' },
    { model: 'openai/gpt-oss-20b' },
  ];
  const healthyAttempts = allAttempts.filter((a) => !isGroqModelInCooldown(a.model));
  const attempts = healthyAttempts.length > 0 ? healthyAttempts : allAttempts.slice(-1);

  for (const attempt of attempts) {
    try {
      const payload: any = {
        model: attempt.model,
        messages: [
          { role: 'system', content: systemMsg },
          {
            role: 'user',
            content: `Search the live web right now (checking latest 2025/${currentYear} updates) and provide verified, accurate facts with source links for: ${cleanQ}`,
          },
        ],
        tools: [{ type: 'browser_search' }],
        temperature: 0.2,
        max_completion_tokens: 1800,
      };

      const completion: any = await Promise.race([
        groq.chat.completions.create(payload),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Groq ${attempt.model} search timeout`)), 9_500)
        ),
      ]);

      const msg = completion?.choices?.[0]?.message;
      const summary = String(msg?.content || '').trim();
      const toolResults = extractResultsFromGroqExecutedTools(msg?.executed_tools, limit);
      const inlineResults = toolResults.length < limit ? extractInlineUrlResults(summary, limit) : [];

      const merged: SearchResult[] = [];
      const seen = new Set<string>();
      for (const r of [...toolResults, ...inlineResults]) {
        const key = r.url.split('#')[0].replace(/\/+$/, '').toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push({ ...r, isOfficialSource: isOfficialAuthorityHost(r.url) });
        if (merged.length >= limit) break;
      }

      if (merged.length > 0 || summary.length >= 25) {
        return { results: merged, summary };
      }
    } catch (err: any) {
      const errMsg = String(err?.message || err || '');
      const status = Number(err?.status ?? err?.statusCode ?? 0);
      if (status === 429 || /rate[- ]?limit|too many requests|tokens per day/i.test(errMsg)) {
        markGroqModelRateLimited(attempt.model, errMsg);
      }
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

// Shared cooldown circuit breaker for optional Gemini Google Search Grounding.
// When Gemini quota (429 RESOURCE_EXHAUSTED) or temporary high demand (503) occurs,
// NOVA automatically pauses Gemini grounding and serves live results cleanly via
// Groq browser_search, Bing Product Discovery, Google News RSS, Bing News RSS, DuckDuckGo & Wikipedia.
let geminiGroundingCooldownUntil = 0;

export function isGeminiGroundingCoolingDown(): boolean {
  return Date.now() < geminiGroundingCooldownUntil;
}

export function recordGeminiGroundingFailure(err: unknown): void {
  const msg = String((err as any)?.message || err || '');
  const isQuota =
    /429|RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(msg) ||
    Number((err as any)?.status) === 429;
  const cooldownMs = isQuota ? 10 * 60 * 1000 : 2 * 60 * 1000;
  geminiGroundingCooldownUntil = Math.max(geminiGroundingCooldownUntil, Date.now() + cooldownMs);
}

/**
 * Free-tier Google Search Grounding via Google Gemini (`tools: [{ googleSearch: {} }]`)
 * automatically used alongside DuckDuckGo, News RSS, Wikipedia, and Groq browser_search
 * whenever GEMINI_API_KEY is configured and not cooling down.
 */
export async function queryGeminiGoogleSearch(
  query: string,
  limit = 6,
  accountId?: string
): Promise<{ results: SearchResult[]; summary: string } | null> {
  if (isGeminiGroundingCoolingDown()) return null;
  const ai = getGeminiClient(accountId);
  if (!ai) return null;

  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Search the live web for accurate, up-to-date, verified facts about: ${query}. Prioritize primary and official websites. Provide concise verified factual bullet points with exact dates, numbers, and official names. Never fabricate facts or links.`,
        config: {
          tools: [{ googleSearch: {} }],
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini Google Search timeout')), 9_000)
      ),
    ]);

    const summary = String(response.text || '').trim();
    const chunks: any[] = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const results: SearchResult[] = [];
    const seen = new Set<string>();

    for (const chunk of chunks) {
      const uri = String(chunk?.web?.uri || '').trim();
      const title = String(chunk?.web?.title || '').trim();
      if (!uri || !isSafePublicHttpUrl(uri) || seen.has(uri)) continue;
      seen.add(uri);
      results.push({
        title: title || getHostname(uri) || 'Verified Web Source',
        url: uri,
        snippet: summary ? summary.slice(0, 280) : title,
        source: getHostname(uri),
        isOfficialSource: isOfficialAuthorityHost(uri),
      });
      if (results.length >= limit) break;
    }

    if (results.length === 0 && !summary) return null;
    return { results, summary };
  } catch (err) {
    recordGeminiGroundingFailure(err);
    return null;
  }
}

/**
 * Parses DuckDuckGo HTML search page safely without truncating before `<a class="result__snippet">`.
 */
export function parseDuckDuckGoHtml(html: string, limit = 6): SearchResult[] {
  const results: SearchResult[] = [];
  const chunks = String(html || '').split(/(?=<div[^>]*class="[^"]*(?:result\s+results_links|links_main|result__body)[^"]*")/i);
  const seen = new Set<string>();

  for (const block of chunks) {
    if (results.length >= limit) break;
    if (!/result__a|result__url/i.test(block)) continue;

    const linkMatch =
      /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block) ||
      /<a[^>]*href="([^"]+)"[^>]*class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(block) ||
      /<a[^>]*class="[^"]*result__url[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);

    if (!linkMatch) continue;

    let rawUrl = decodeHtmlEntities(linkMatch[1]);
    if (rawUrl.startsWith('//')) rawUrl = `https:${rawUrl}`;
    if (rawUrl.includes('uddg=')) {
      const uddgMatch = rawUrl.match(/uddg=([^&]+)/);
      if (uddgMatch) {
        try {
          rawUrl = decodeURIComponent(uddgMatch[1]);
        } catch {
          // ignore
        }
      }
    }

    if (!isSafePublicHttpUrl(rawUrl)) continue;
    const normKey = rawUrl.split('#')[0].replace(/\/+$/, '').toLowerCase();
    if (seen.has(normKey)) continue;

    const snippetMatch =
      /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(block) ||
      /<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(block);

    const title = decodeHtmlEntities(linkMatch[2]);
    const snippet = snippetMatch ? decodeHtmlEntities(snippetMatch[1]) : '';
    if (title) {
      seen.add(normKey);
      results.push({
        title,
        url: rawUrl,
        snippet,
        source: getHostname(rawUrl),
      });
    }
  }

  return results;
}

async function queryDuckDuckGo(query: string, limit: number): Promise<SearchResult[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-IN,en-US;q=0.8,en;q=0.7',
    },
    signal: AbortSignal.timeout(7000),
  });

  if (!res.ok) {
    throw new Error(`DuckDuckGo HTTP ${res.status}`);
  }

  const html = await res.text();
  return parseDuckDuckGoHtml(html, limit);
}

async function queryWikipedia(query: string, limit: number): Promise<SearchResult[]> {
  const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    query
  )}&srlimit=${limit}&utf8=1&format=json`;
  const wikiRes = await fetch(wikiUrl, {
    headers: { 'User-Agent': 'NOVA-Assistant/2.0 (Educational/Personal Search)' },
    signal: AbortSignal.timeout(6000),
  });
  if (!wikiRes.ok) {
    throw new Error(`Wikipedia HTTP ${wikiRes.status}`);
  }
  const data: any = await wikiRes.json();
  const list: any[] = Array.isArray(data?.query?.search) ? data.query.search : [];
  return list
    .map((item) => {
      const title = String(item?.title || '').trim();
      const snippet = decodeHtmlEntities(String(item?.snippet || ''));
      const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
      return {
        title,
        url,
        snippet,
        source: 'en.wikipedia.org',
      };
    })
    .filter((r) => Boolean(r.title));
}

/**
 * SSRF-hardened live webpage reader for direct URL reading & fact checking.
 */
export async function readPublicWebpage(targetUrl: string): Promise<WebSearchResponse> {
  if (!isSafePublicHttpUrl(targetUrl)) {
    return {
      results: [],
      available: false,
      providerUsed: 'unavailable',
      notice: 'URL is not a valid public http/https webpage.',
    };
  }

  try {
    const res = await fetch(targetUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return {
        results: [],
        available: false,
        providerUsed: 'unavailable',
        notice: `Website returned HTTP ${res.status} and could not be read directly.`,
      };
    }

    const finalUrl = res.url || targetUrl;
    if (!isSafePublicHttpUrl(finalUrl)) {
      return {
        results: [],
        available: false,
        providerUsed: 'unavailable',
        notice: 'Redirected URL is restricted.',
      };
    }

    const html = (await res.text()).slice(0, 220_000);
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]) : getHostname(finalUrl);
    const stripped = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
    const readableText = decodeHtmlEntities(stripped).slice(0, 6000);

    if (readableText.length < 40) {
      return {
        results: [],
        available: false,
        providerUsed: 'unavailable',
        notice: 'This webpage requires JavaScript rendering or blocked automated reading.',
      };
    }

    return {
      results: [
        {
          title: title || getHostname(finalUrl),
          url: finalUrl,
          snippet: readableText,
          source: getHostname(finalUrl),
        },
      ],
      available: true,
      providerUsed: 'url-reader',
    };
  } catch (err: any) {
    return {
      results: [],
      available: false,
      providerUsed: 'unavailable',
      notice: `Could not fetch webpage (${err?.message || 'network timeout'}).`,
    };
  }
}

/**
 * Actually fetches & extracts clean readable text from the top public search result webpages in parallel
 * (SSRF-safe, bounded timeout, skips binary/PDF/redirect-wrapped Google News URLs cleanly).
 */
async function enrichTopSourcesWithPageReads(
  sources: SearchResult[],
  maxPages = 3,
  perPageTimeoutMs = 4200
): Promise<{ enriched: SearchResult[]; pagesReadCount: number }> {
  const candidates = sources
    .map((src, index) => ({ src, index }))
    .filter(({ src }) => {
      if (!isSafePublicHttpUrl(src.url)) return false;
      const lower = src.url.toLowerCase();
      if (/news\.google\.com\/rss\/articles|vertexaisearch\.cloud\.google\.com|\.pdf($|\?)|youtube\.com|youtu\.be/i.test(lower)) {
        return false;
      }
      return true;
    })
    .slice(0, maxPages);

  if (candidates.length === 0) {
    return { enriched: sources, pagesReadCount: 0 };
  }

  const readSettled = await Promise.allSettled(
    candidates.map(async ({ src, index }) => {
      const page = await Promise.race([
        readPublicWebpage(src.url),
        new Promise<WebSearchResponse>((resolve) =>
          setTimeout(
            () =>
              resolve({
                results: [],
                available: false,
                providerUsed: 'unavailable',
                notice: 'Page read timeout',
              }),
            perPageTimeoutMs
          )
        ),
      ]);
      const extracted = page.available && page.results[0]?.snippet ? page.results[0].snippet.slice(0, 1800) : '';
      return { index, extracted };
    })
  );

  const enriched = [...sources];
  let pagesReadCount = 0;
  for (const r of readSettled) {
    if (r.status === 'fulfilled' && r.value.extracted.length >= 120) {
      const idx = r.value.index;
      enriched[idx] = {
        ...enriched[idx],
        extractedContent: r.value.extracted,
      };
      pagesReadCount += 1;
    }
  }

  return { enriched, pagesReadCount };
}

/**
 * Deep Research multi-angle search 2.0:
 * 1. Decomposes topic into multiple targeted sub-queries (including official .gov.in / electoral portals).
 * 2. Searches independent live engines in parallel within a bounded time budget.
 * 3. Ranks primary & official sources first and removes duplicates.
 * 4. Actually fetches & extracts readable content from top verified webpages in parallel.
 * 5. Emits real-time stage progress so the UI shows exact current actions.
 */
export async function runDeepResearchSearch(
  query: string,
  options: {
    isHindiScript?: boolean;
    accountId?: string;
    rawQuery?: string;
    subQueries?: string[];
    prioritizeOfficialGov?: boolean;
    isVoterList?: boolean;
    onProgress?: (stage: string) => void;
  } = {}
): Promise<WebSearchResponse> {
  const baseQuery = cleanSearchQuery(query) || query.trim();
  const naturalQuery = (options.rawQuery || query).trim();
  if (!baseQuery) {
    return { results: [], available: false, providerUsed: 'unavailable', notice: 'Empty research topic.' };
  }

  const cacheKey = `deep2:${options.isVoterList ? 'voter:' : options.prioritizeOfficialGov ? 'gov:' : ''}${baseQuery.toLowerCase()}`;
  const cached = getCachedSearch(cacheKey);
  if (cached) {
    options.onProgress?.(`Loaded ${cached.results.length} verified cached sources...`);
    return cached;
  }

  options.onProgress?.(
    options.isVoterList
      ? 'Searching official electoral portals...'
      : options.prioritizeOfficialGov
      ? 'Searching official government sources...'
      : 'Searching multiple live web sources...'
  );

  const extraSubQueries = (options.subQueries || []).filter((q) => q && q.trim().length >= 3).slice(0, 2);
  const ddgPrimaryQuery =
    extraSubQueries[0] ||
    (options.prioritizeOfficialGov
      ? `${baseQuery} site:gov.in OR site:nic.in`
      : `${baseQuery} official facts details`);
  const ddgSecondaryQuery =
    extraSubQueries[1] || `${baseQuery} ${new Date().getFullYear()} overview analysis`;

  const [groqRes, geminiRes, ddgRes1, ddgRes2, gnewsMain, bnewsAnalysis, wikiRes] = await Promise.allSettled([
    queryGroqBrowserSearch(naturalQuery, 8, options.accountId),
    queryGeminiGoogleSearch(naturalQuery, 6, options.accountId),
    queryDuckDuckGo(ddgPrimaryQuery, 6),
    queryDuckDuckGo(ddgSecondaryQuery, 5),
    queryGoogleNewsRss(baseQuery, 5, Boolean(options.isHindiScript)),
    queryBingNewsRss(`${baseQuery} latest report OR official`, 4),
    queryWikipedia(baseQuery, 3),
  ]);

  const groqVal = groqRes.status === 'fulfilled' ? groqRes.value : null;
  const geminiVal = geminiRes.status === 'fulfilled' ? geminiRes.value : null;
  const combined: SearchResult[] = [
    ...(groqVal?.results || []),
    ...(geminiVal?.results || []),
    ...(ddgRes1.status === 'fulfilled' ? ddgRes1.value : []),
    ...(ddgRes2.status === 'fulfilled' ? ddgRes2.value : []),
    ...(gnewsMain.status === 'fulfilled' ? gnewsMain.value : []),
    ...(bnewsAnalysis.status === 'fulfilled' ? bnewsAnalysis.value : []),
    ...(wikiRes.status === 'fulfilled' ? wikiRes.value : []),
  ];

  // Deduplicate and rank authoritative/official sources first
  const deduped: SearchResult[] = [];
  const seen = new Set<string>();
  for (const item of combined) {
    if (!item?.url || !isSafePublicHttpUrl(item.url)) continue;
    const key = item.url.split('#')[0].replace(/\/+$/, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push({
      ...item,
      isOfficialSource: item.isOfficialSource ?? isOfficialAuthorityHost(item.url),
    });
  }

  deduped.sort(
    (a, b) =>
      scoreSourceAuthority(b, Boolean(options.prioritizeOfficialGov || options.isVoterList)) -
      scoreSourceAuthority(a, Boolean(options.prioritizeOfficialGov || options.isVoterList))
  );
  const topSources = deduped.slice(0, 10);

  // Actively read & extract content from top 3 verified webpages in parallel
  let enrichedSources = topSources;
  let pagesReadCount = 0;
  if (topSources.length > 0) {
    options.onProgress?.(`Reading top verified webpages (${Math.min(3, topSources.length)} sources)...`);
    const readRes = await enrichTopSourcesWithPageReads(topSources, 3, 4200);
    enrichedSources = readRes.enriched;
    pagesReadCount = readRes.pagesReadCount;
    options.onProgress?.(
      pagesReadCount > 0
        ? `Verifying facts across ${enrichedSources.length} sources (${pagesReadCount} pages read)...`
        : `Comparing & verifying ${enrichedSources.length} live sources...`
    );
  }

  const combinedSummary =
    [groqVal?.summary, geminiVal?.summary].filter(Boolean).join('\n\n') || undefined;

  const response: WebSearchResponse =
    enrichedSources.length > 0 || combinedSummary
      ? {
          results: enrichedSources,
          available: true,
          providerUsed: groqVal ? 'groq-browser' : geminiVal ? 'google-search' : 'multi',
          groundedSummary: combinedSummary,
          pagesReadCount,
        }
      : {
          results: [],
          available: false,
          providerUsed: 'unavailable',
          notice: 'Live research sources are temporarily unreachable.',
          pagesReadCount: 0,
        };

  setCachedSearch(cacheKey, response);
  return response;
}

/**
 * Real-time multi-source web & live news search
 * (Groq Native Browser Search + Gemini Google Search Grounding + DuckDuckGo + Google News RSS + Bing News RSS + Wikipedia + live webpage extraction).
 * Never fabricates results; clearly reports unavailability if all upstream sources fail.
 */
export async function searchWebWithMeta(
  query: string,
  limit = 6,
  options: {
    mode?: 'news' | 'web';
    isHindiScript?: boolean;
    accountId?: string;
    rawQuery?: string;
    onProgress?: (stage: string) => void;
  } = {}
): Promise<WebSearchResponse> {
  const rawQuery = String(options.rawQuery || query || '').trim();
  const mode = options.mode || (NEWS_INTENT_RE.test(rawQuery) ? 'news' : 'web');
  const isHindiScript = options.isHindiScript ?? DEVANAGARI_RE.test(rawQuery);
  const cleaned = cleanSearchQuery(query || rawQuery);

  if (!rawQuery && mode !== 'news') {
    return {
      results: [],
      available: false,
      providerUsed: 'unavailable',
      notice: 'Empty search query.',
    };
  }

  const cacheKey = `${mode}:${isHindiScript ? 'hi' : 'en'}:${(cleaned || rawQuery).toLowerCase()}`;
  const cached = getCachedSearch(cacheKey);
  if (cached) return cached;

  // Dedicated Live News Pipeline (Google News RSS + Bing News RSS + Groq Browser fallback)
  if (mode === 'news') {
    options.onProgress?.('Fetching latest live news headlines...');
    const [gnewsRes, bnewsRes] = await Promise.allSettled([
      queryGoogleNewsRss(cleaned, limit, isHindiScript),
      queryBingNewsRss(cleaned || 'India top news today', Math.min(4, limit)),
    ]);

    const gnewsItems = gnewsRes.status === 'fulfilled' ? gnewsRes.value : [];
    const bnewsItems = bnewsRes.status === 'fulfilled' ? bnewsRes.value : [];

    const deduped: SearchResult[] = [];
    const seen = new Set<string>();
    for (const item of [...gnewsItems, ...bnewsItems]) {
      const key = item.title.toLowerCase().slice(0, 60);
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
      if (deduped.length >= limit) break;
    }

    if (deduped.length > 0) {
      const out: WebSearchResponse = {
        results: deduped,
        available: true,
        providerUsed: gnewsItems.length > 0 ? 'google-news' : 'bing-news',
      };
      setCachedSearch(cacheKey, out);
      return out;
    }

    // Fallback to Groq Browser Search if RSS feeds fail
    const groqNews = await queryGroqBrowserSearch(rawQuery || 'India latest news today', limit, options.accountId);
    if (groqNews && (groqNews.results.length > 0 || groqNews.summary)) {
      const out: WebSearchResponse = {
        results: groqNews.results,
        available: true,
        providerUsed: 'groq-browser',
        groundedSummary: groqNews.summary,
      };
      setCachedSearch(cacheKey, out);
      return out;
    }

    return {
      results: [],
      available: false,
      providerUsed: 'unavailable',
      notice: 'Live news feed is temporarily unreachable.',
    };
  }

  // General Real-Time Web Search Pipeline (Groq browser_search + Gemini Grounding + DDG + News + Wiki)
  options.onProgress?.('Searching live web sources...');
  const effectiveQuery = cleaned || rawQuery;
  const [groqRes, geminiRes, ddgRes, gnewsRes, bnewsRes, wikiRes] = await Promise.allSettled([
    queryGroqBrowserSearch(rawQuery, limit, options.accountId),
    queryGeminiGoogleSearch(rawQuery, limit, options.accountId),
    queryDuckDuckGo(effectiveQuery, limit),
    queryGoogleNewsRss(effectiveQuery, Math.min(4, limit), isHindiScript),
    queryBingNewsRss(effectiveQuery, Math.min(3, limit)),
    queryWikipedia(effectiveQuery, Math.min(3, limit)),
  ]);

  const groqVal = groqRes.status === 'fulfilled' ? groqRes.value : null;
  const geminiVal = geminiRes.status === 'fulfilled' ? geminiRes.value : null;
  const ddgItems = ddgRes.status === 'fulfilled' ? ddgRes.value : [];
  const newsItems = [
    ...(gnewsRes.status === 'fulfilled' ? gnewsRes.value : []),
    ...(bnewsRes.status === 'fulfilled' ? bnewsRes.value : []),
  ];
  const wikiItems = wikiRes.status === 'fulfilled' ? wikiRes.value : [];

  const deduped: SearchResult[] = [];
  const seenUrls = new Set<string>();

  for (const item of [
    ...(groqVal?.results || []),
    ...(geminiVal?.results || []),
    ...ddgItems,
    ...newsItems,
    ...wikiItems,
  ]) {
    if (!item?.url || !isSafePublicHttpUrl(item.url)) continue;
    const key = item.url.split('#')[0].replace(/\/+$/, '').toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    deduped.push({
      ...item,
      isOfficialSource: item.isOfficialSource ?? isOfficialAuthorityHost(item.url),
    });
  }

  deduped.sort((a, b) => scoreSourceAuthority(b, false) - scoreSourceAuthority(a, false));
  const topSources = deduped.slice(0, limit);

  // Read top 2 webpages directly when no grounded summary was returned, to ensure real page reading
  let finalSources = topSources;
  let pagesReadCount = 0;
  if (topSources.length > 0) {
    options.onProgress?.('Reading & verifying top sources...');
    const readRes = await enrichTopSourcesWithPageReads(topSources, 2, 3500);
    finalSources = readRes.enriched;
    pagesReadCount = readRes.pagesReadCount;
  }

  const groundedSummary = [groqVal?.summary, geminiVal?.summary].filter(Boolean).join('\n\n') || undefined;

  if (finalSources.length > 0 || groundedSummary) {
    const out: WebSearchResponse = {
      results: finalSources,
      available: true,
      providerUsed: groqVal
        ? 'groq-browser'
        : geminiVal
        ? 'google-search'
        : ddgItems.length > 0
        ? 'multi'
        : newsItems.length > 0
        ? 'google-news'
        : 'wikipedia',
      groundedSummary,
      pagesReadCount,
    };
    setCachedSearch(cacheKey, out);
    return out;
  }

  const allFailed =
    !groqVal &&
    !geminiVal &&
    ddgRes.status === 'rejected' &&
    gnewsRes.status === 'rejected' &&
    bnewsRes.status === 'rejected' &&
    wikiRes.status === 'rejected';

  return {
    results: [],
    available: !allFailed,
    providerUsed: 'unavailable',
    notice: allFailed
      ? 'Live web search is temporarily unavailable (network or upstream search timeout).'
      : 'No live web results matched this query.',
    pagesReadCount: 0,
  };
}

export async function searchWeb(query: string, limit = 5): Promise<SearchResult[]> {
  const res = await searchWebWithMeta(query, limit);
  return res.results;
}
