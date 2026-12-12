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
    | 'openrouter-web'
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
  /\b(search\s+(?:the\s+)?(?:web|online|internet|google|for|karo|kar|ke|karke)|google\s+(?:karo|kar|ke|it|this|for|pe|par|search)|web\s*(?:search|par|pe|se|me|mein)|net\s*(?:par|pe|se)|internet\s*(?:par|pe|se|me|mein)|online\s+(?:check|search|dekho|batao|pata|dhundh|dhoondh|dundh|find|mil|available)|check\s+online|look\s*up|find\s+(?:out\s+)?(?:online|me\s+(?:the\s+)?|the\s+(?:exact\s+)?(?:id|voice\s*id|link|url|number|code|price|rate|timing|schedule|address|website|site|status)|voice\s*id)|dhundh(?:o|ke|ne|na|kar|lo|do)?|dhoondh(?:o|ke|ne|na|kar|lo|do)?|dundh(?:o|ke|ne|na|kar|lo|do)?|dhundo|dhoondo|dundo|khoj(?:o|ke|ne|na|kar)?|nikal(?:o|ke|kar)?\s*(?:do|de|batao|ke\s*do)?|pata\s*(?:karo|kar|lagao|laga|karke)|check\s*kar(?:o|ke)|latest\s+(?:docs|documentation|release\s*notes|changelog|version\s+of|update|info|information)|fact[- ]check|verify\s+(?:this|online|if|whether)|sahi\s*jankari|accurate\s*(?:info|search|data|result))\b|इंटरनेट\s*(?:पर|पे|से)|वेब\s*(?:पर|पे|से|सर्च)|ऑनलाइन\s*(?:देखो|बताओ|सर्च|ढूंढ|खोज)|गूगल\s*(?:करो|सर्च|पर|पे)|ढूंढ(?:ो|कर|के|ने|ना|दो)?|खोज(?:ो|कर|के|ने)|पता\s*(?:करो|लगाओ)|निकाल\s*(?:दो|के\s*दो)|सर्च\s*करके/i;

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
  /\b(weather|mausam|barish|baarish|rain|tapman|temperature\s+(?:in|of|at)?|weather\s+forecast|aqi|live\s*score|match\s*score|cricket\s*score|who\s+won|winner\s+of|won\s+(?:the\s+)?(?:ipl|wpl|world\s*cup|t20|odi|champion|final|match|oscar|nobel|election|fifa|olympics)|(?:ipl|wpl|world\s*cup|icc|fifa|olympics|champions?\s*league)\s*(?:score|match|points?\s*table|schedule|winner|auction|final|202\d)|gold\s*(?:rate|price)|silver\s*(?:rate|price)|sone\s*ka\s*(?:bhav|rate|daam|price)|sona\s*(?:bhav|rate|price)|chandi\s*ka\s*(?:bhav|rate|daam|price)|petrol\s*(?:rate|price|ka\s*bhav)|diesel\s*(?:rate|price|ka\s*bhav)|bitcoin\s*price|btc\s*price|eth\s*price|crypto\s*price|share\s*price|stock\s*price|nifty\s*50|sensex|exchange\s*rate|usd\s*to\s*inr|dollar\s*(?:rate|price)|aaj\s*ka\s*(?:mausam|rate|bhav|score|sone|sona|chandi|petrol)|who\s+is\s+(?:the\s+)?(?:current|present|new)?\s*[a-z]{2,}|kaun\s*(?:hai|hain)|kon\s*(?:hai|hain)|(?:pm|cm|ceo|cfo|cto|president|vice\s*president|prime\s*minister|chief\s*minister|mukhyamantri|pradhanmantri|rashtrapati|rajyapal|captain|coach|minister|governor|chairman|founder|co-?founder|owner|director|author|rich(?:est)?)\s+(?:kaun|kon|of|in)?|(?:sabse\s+(?:jyada|zyada|bada|badi|lamba|lambi|uncha|ameer|amir|chota|chhota|tez|mahanga|sasta|pehle|pahle))|most\s+(?:subscribed|followed|watched|populated|expensive|valuable)|richest\s+(?:person|man|woman)|world'?s?\s+(?:largest|longest|tallest|biggest|richest|fastest|most)|world\s*record|top\s+\d+\s+(?:richest|youtube|channels?|movies?|countries?|cities|players?|companies|stocks?)|total\s+(?:centuries|runs|wickets|goals|medals|trophies|subscribers|followers|states|districts|population)|kitne\s+(?:rajya|states?|jile|districts?|centuries|runs|wickets|goals|subscribers|followers|saal|years?|km|kilometer)|kitni\s+(?:age|umar|population|jansankhya|height|lambai|duri|distance|kimat|keemat)|age\s+of\s+|net\s*worth|headquarters?\s+of|population\s+of|jansankhya|capital\s+of|rajdhani|distance\s+between|latest\s+(?:iphone|samsung|android|ios|gpu|cpu|ai\s*model|release|update|version|movie|box\s*office|match|price|tech|technology|vacancy|notification|result|cutoff|syllabus|scheme|yojana)|(?:chatgpt|gpt-?\d|claude|gemini|deepseek|grok|llama|openai|anthropic|iphone\s*\d+|samsung\s*s\d+|oneplus\s*\d+|pixel\s*\d+|android\s*\d+|ios\s*\d+|rtx\s*\d+|tesla|spacex|isro|nasa|starlink)\b.{0,40}\b(?:release|launch|price|specs?|features?|update|available|model|version|aaya|aayi|hua|hui|kab|kya|news|latest)?|release\s*(?:date|hua|hui|hoga|kab)|launch\s*(?:date|hua|hui|hoga|kab)|price\s+(?:of|in)\s+|ka\s+price\s+(?:kya|kitna)|price\s+kitna\s+hai|kitne\s+ka\s+hai|kimat\s+kitni|how\s+much\s+does\s+.+\s+cost|exam\s*(?:date|dates|kab|result|admit\s*card|cutoff|cut\s*off|notification|form|time\s*table|timetable|schedule)|board\s*exam|date\s*sheet|datesheet|time\s*table|timetable|(?:10th|12th|inter|matric)\s*(?:ka\s*|ki\s*)?(?:exam|board|date|result|time\s*table)|admit\s*card|cut\s*off|result\s*(?:kab|date|out|declared|check)|kab\s*(?:aayega|aayegi|launch|release|hoga|hogi|hua|hui|hai|se\s*hai|shuru|bana|paida)|kisne\s*(?:jeeta|jita|banaya|banwaya|launch|likha|khoja|discover|invent)|official\s*(?:website|site|portal|link)|download\s*link|specs?\s+of|specifications?\s+of|voice\s*id|eleven\s*labs?\s*(?:voice|id)|ifsc\s*code|pin\s*code|pincode|helpline\s*(?:number)?|customer\s*care\s*(?:number)?|toll\s*free|train\s*(?:number|time|timing|schedule|route|between)?|(?:se|to)\s+[a-z]{3,}\s+train|flight\s*(?:time|status|fare)|recharge\s*plan|jio\s*plan|airtel\s*plan|vi\s*plan|bank\s*holiday|nearest\s+\w+|near\s+me|202[4-9]|203[0-5]|currently|right\s+now|as\s+of\s+today|abhi\s+(?:ka|ki|ke|kya|kitna)|is\s+saal|this\s+year|recently)\b|मौसम|बारिश|तापमान|आज\s*का\s*(?:भाव|मौसम|स्कोर)|सोने\s*का\s*भाव|चांदी\s*का\s*भाव|लाइव\s*स्कोर|कीमत\s*(?:क्या|कितनी)\s*है|कब\s*(?:आएगा|आएगी|होगा|होगी|हुआ|हुई|है|से\s*है)|किसने\s*(?:जीता|बनाया|खोजा|लिखा)|कौन\s*(?:है|हैं)|सबसे\s*(?:ज्यादा|बड़ा|बड़ी|अमीर|लंबा|ऊंचा)|कितने\s*(?:राज्य|जिले|शतक)|मुख्यमंत्री|प्रधानमंत्री|राष्ट्रपति|राज्यपाल|राजधानी|जनसंख्या|रिजल्ट|एग्जाम\s*डेट|परीक्षा\s*कब|बोर्ड\s*एग्जाम|टाइम\s*टेबल|डेटशीट|ऑफिशियल\s*वेबसाइट|वॉइस\s*आईडी|पिन\s*कोड|हेल्पलाइन|रिलीज|लॉन्च/i;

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
    .replace(/<[^>]+>/g, ' ')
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

const TECH_OR_DEV_QUERY_RE =
  /\b(ai|llm|gpt|chatgpt|openai|claude|anthropic|gemini|deepseek|grok|llama|mistral|api|sdk|voice\s*id|elevenlabs|github|python|javascript|typescript|react|android|ios|iphone|samsung|apple|google|microsoft|nvidia|amd|intel|linux|firebase|cloud|software|app|model|release|changelog|update|version|bug|error|code|programming|startup|tech|tesla|spacex)\b/i;

const QUERY_STOPWORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'in', 'of', 'to', 'for', 'on', 'at', 'by', 'from', 'with',
  'a', 'an', 'and', 'or', 'who', 'what', 'when', 'where', 'how', 'why', 'ka', 'ki', 'ke', 'ko',
  'me', 'mein', 'se', 'par', 'pe', 'hai', 'hain', 'kaun', 'kon', 'kya', 'kab', 'hua', 'hui',
  'hoga', 'hogi', 'honge', 'batao', 'bata', 'bataiye', 'please', 'tell', 'about', 'kiske',
  'kiska', 'kiski', 'kitna', 'kitne', 'kitni', 'aaj', 'abhi', 'wala', 'wali', 'wale', 'sabse',
  'does', 'did', 'has', 'have', 'had', 'this', 'that', 'these', 'those', 'their', 'its', 'his',
  'her', 'your', 'my', 'our', 'can', 'will', 'would', 'should', 'much', 'many', 'most', 'more',
]);

const GENERIC_QUALIFIER_TERMS = new Set([
  'today', 'latest', 'current', 'now', 'news', 'update', 'updates', 'live', 'online', 'official',
  'facts', 'details', 'info', 'information', 'india', 'world', '2024', '2025', '2026', '2027',
  'price', 'rate', 'date', 'dates', 'list', 'full', 'new', 'check', 'report', 'overview',
]);

const FOLLOWUP_PRONOUN_RE =
  /\b(uska|uski|uske|unka|unki|unke|iska|iski|iske|inme|isme|usme|unhone|usne|wo|woh|ye|yeh|its|their|his|her|that|this|it)\b/i;

const FOLLOWUP_FACT_ASK_RE =
  /\b(price|rate|cost|kimat|keemat|daam|kitne\s*ka|kitna|kitni|kab|when|launch|release|date|age|umar|net\s*worth|founder|owner|ceo|winner|capital|population|specs?|specifications?|battery|camera|processor|mileage|review|height|weight|rank|ranking|records?|centuries|runs|wickets|goals|subscribers|followers|wife|husband|born|birth|death|headquarters?|official\s*website|train|distance|weather|mausam)\b/i;

const CLICKBAIT_HEADLINE_RE =
  /\b(check\s+(?:here|details|full\s+list|now)|know\s+(?:here|more|all\s+about)|read\s+more|click\s+here|all\s+you\s+need\s+to\s+know|everything\s+you\s+need\s+to\s+know|how\s+to\s+check|step[- ]by[- ]step\s+guide\s+to\s+check)\b|जानें\s+अपने\s+शहर|देखें\s+अपने\s+शहर|यहां\s+देखें|यहाँ\s+देखें|ऐसे\s+करें\s+चेक/i;

const DYNAMIC_YEAR_QUERY_RE =
  /\b(richest|most\s+subscribed|most\s+followed|chief\s+minister|prime\s+minister|governor|president|ceo|captain|coach|gold\s+rate|silver\s+rate|petrol|diesel|price\s+in\s+india|total\s+centuries|total\s+runs|total\s+wickets|total\s+goals|ranking|net\s+worth|current|latest|today|abhi|aaj|sone\s+ka\s+bhav|chandi\s+ka\s+bhav|sabse\s+ameer|sabse\s+jyada|sabse\s+zyada)\b/i;

function extractQueryTerms(query: string): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const w of String(query || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F\s-]/g, ' ')
    .split(/\s+/)) {
    if (w.length < 2 || QUERY_STOPWORDS.has(w) || seen.has(w)) continue;
    seen.add(w);
    terms.push(w);
    if (terms.length >= 12) break;
  }
  return terms;
}

/**
 * Strips the `"Source: X · Published: Y · "` metadata wrapper added by RSS parsers
 * so snippet richness and factual checks measure actual body text, not header boilerplate.
 */
function stripRssSnippetHeader(snippet: string): string {
  return String(snippet || '')
    .replace(/^Source:\s*[^·]+(?:·\s*Published:\s*[^·]+)?(?:·\s*)?/i, '')
    .trim();
}

/**
 * Resolves pronoun/anaphora follow-up queries (e.g. "uska price kitna hai?" after
 * "iPhone 17 Pro Max ke features batao") into a self-contained search query using
 * recent conversation turns so live engines never search bare pronouns.
 */
export function resolveFollowUpSearchQuery(
  rawQuery: string,
  recentMessages?: Array<{ role?: string; content?: string }>
): { resolvedQuery: string; wasResolved: boolean; subject: string | null } {
  const query = String(rawQuery || '').trim();
  if (!query || !Array.isArray(recentMessages) || recentMessages.length === 0) {
    return { resolvedQuery: query, wasResolved: false, subject: null };
  }

  const wordCount = query.split(/\s+/).filter(Boolean).length;
  const hasPronoun = FOLLOWUP_PRONOUN_RE.test(query);
  const looksLikeShortEllipsis = wordCount <= 6 && FOLLOWUP_FACT_ASK_RE.test(query);
  if (!hasPronoun && !looksLikeShortEllipsis) {
    return { resolvedQuery: query, wasResolved: false, subject: null };
  }

  // Already contains a clear multi-char proper entity (e.g. "iPhone 17 price kitna hai")?
  const ownCoreTerms = extractQueryTerms(query).filter(
    (t) => !GENERIC_QUALIFIER_TERMS.has(t) && !FOLLOWUP_FACT_ASK_RE.test(t) && !FOLLOWUP_PRONOUN_RE.test(t)
  );
  if (!hasPronoun && ownCoreTerms.length >= 2) {
    return { resolvedQuery: query, wasResolved: false, subject: null };
  }

  // Find the most recent substantive user message prior to the current one
  const candidates = recentMessages.slice(-8).reverse();
  let subject: string | null = null;
  for (const msg of candidates) {
    const content = String(msg?.content || '').trim();
    if (!content || content === query) continue;
    if (msg.role === 'user') {
      if (CASUAL_OR_PERSONAL_RE.test(content) || content.length < 4) continue;
      // Strip trailing follow-up/conversational noise to isolate the topic phrase
      const candidateClean = cleanSearchQuery(content)
        .replace(/\b(features?|specs?|specifications?|details?|explain|karo|samjhao|about|ke\s*bare\s*me(?:in)?|kaun|kya|kab|kaise|kitna|kitne|kitni)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const words = candidateClean.split(/\s+/).filter((w) => w.length >= 2 && !FOLLOWUP_PRONOUN_RE.test(w));
      if (words.length >= 1) {
        subject = words.slice(0, 6).join(' ');
        break;
      }
    }
  }

  if (!subject) {
    return { resolvedQuery: query, wasResolved: false, subject: null };
  }

  // Avoid duplicating if the subject is already inside the query
  if (query.toLowerCase().includes(subject.toLowerCase())) {
    return { resolvedQuery: query, wasResolved: false, subject };
  }

  const strippedPronounQuery = query
    .replace(/\b(uska|uski|uske|unka|unki|unke|iska|iski|iske|its|their|his|her)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    resolvedQuery: `${subject} ${strippedPronounQuery || query}`.trim(),
    wasResolved: true,
    subject,
  };
}

function parsePublishedTimestampMs(publishedAt?: string): number | null {
  if (!publishedAt) return null;
  const cleaned = publishedAt.replace(/\s+IST$/i, ' GMT+0530').trim();
  const parsed = Date.parse(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function scoreSourceAuthority(
  item: SearchResult,
  prioritizeOfficialGov = false,
  queryTerms: string[] = [],
  options: { wantsFresh?: boolean; explicitYear?: number | null } = {}
): number {
  const host = getHostname(item.url).toLowerCase();
  const sourceLower = String(item.source || '').toLowerCase();
  const titleLower = String(item.title || '').toLowerCase().trim();
  const rawBody = `${stripRssSnippetHeader(String(item.snippet || ''))} ${String(item.extractedContent || '')}`;
  const bodyLower = rawBody.toLowerCase();
  const urlLower = String(item.url || '').toLowerCase();
  let score = 0;

  const coreTerms = queryTerms.filter((t) => !GENERIC_QUALIFIER_TERMS.has(t));
  const effectiveTerms = coreTerms.length > 0 ? coreTerms : queryTerms;

  // 1. Relevance to the actual user query (highest priority — off-topic pages MUST NOT outrank direct answers)
  let titleMatches = 0;
  let bodyMatches = 0;
  let coreMatches = 0;
  if (queryTerms.length > 0) {
    for (const term of queryTerms) {
      const inTitle = titleLower.includes(term);
      const inBody = bodyLower.includes(term) || urlLower.includes(term);
      if (inTitle) titleMatches += 1;
      else if (inBody) bodyMatches += 1;
      if ((inTitle || inBody) && coreTerms.includes(term)) {
        coreMatches += 1;
      }
    }
    score += Math.min(54, titleMatches * 15);
    score += Math.min(20, bodyMatches * 6);

    if (coreTerms.length > 0 && coreMatches === 0) {
      // Hard penalty for completely off-topic results (prevents unrelated gov/wiki/news pages from ranking high)
      score -= 55;
    } else if (effectiveTerms.length >= 2 && titleMatches + bodyMatches === 0) {
      score -= 50;
    } else if (coreTerms.length >= 2) {
      const coreRatio = coreMatches / coreTerms.length;
      if (coreRatio >= 0.75) score += 18;
      else if (coreRatio >= 0.5) score += 8;
    }

    // Strong boost for exact entity page title match (e.g. "Elon Musk" over "Elon Musk controversy")
    const joinedQuery = effectiveTerms.join(' ');
    if (titleLower === joinedQuery || titleLower === `${joinedQuery} — wikidata`) {
      score += 24;
    }
  }

  // 2. Domain authority & editorial reliability (only granted fully when on-topic!)
  const isOnTopic = coreTerms.length === 0 || coreMatches > 0;
  if (isOnTopic) {
    if (/\.(?:gov\.in|nic\.in|gov)$/i.test(host)) score += prioritizeOfficialGov ? 52 : 36;
    else if (/\.(?:edu|edu\.in|ac\.in)$/i.test(host)) score += 20;
    else if (/(?:eci\.gov\.in|ncert\.nic\.in|cbse\.gov\.in|isro\.gov\.in|nasa\.gov|who\.int|pib\.gov\.in)/i.test(host)) score += 42;
    else if (
      /(?:reuters\.com|apnews\.com|bbc\.com|bbc\.co\.uk|thehindu\.com|indianexpress\.com|livemint\.com|hindustantimes\.com|timesofindia\.indiatimes\.com|ndtv\.com|espncricinfo\.com|cricbuzz\.com|arxiv\.org|nature\.com|science\.org|openai\.com|anthropic\.com|developers\.openai\.com|developer\.mozilla\.org|github\.com|stackoverflow\.com|arstechnica\.com|theverge\.com|techcrunch\.com|forbes\.com|bloomberg\.com|goodreturns\.in|moneycontrol\.com|economictimes\.indiatimes\.com|gsmarena\.com|91mobiles\.com)/i.test(
        host
      )
    ) {
      score += 18;
    } else if (/(?:wikipedia\.org|wikidata\.org)/i.test(host)) {
      // Wikipedia is great for encyclopedic / list queries, slightly lower than live news/price feeds for volatile live queries
      const isListOrYearWiki = /\b(list of|202[4-9]|final|election)\b/i.test(titleLower);
      score += options.wantsFresh && !isListOrYearWiki ? 6 : 16;
    }

    // Prefer direct readable URLs over opaque Google News redirect wrappers that can't be page-read
    if (!/news\.google\.com\/rss\/articles|vertexaisearch\.cloud\.google\.com/i.test(urlLower)) {
      score += 8;
    }
  }

  // 3. Recency, concrete date/number evidence & stale-article penalty
  const now = new Date();
  const currentYear = now.getFullYear();
  const nextYearStr = String(currentYear + 1);
  const currentYearStr = String(currentYear);
  const prevYearStr = String(currentYear - 1);
  const explicitYearStr = options.explicitYear ? String(options.explicitYear) : null;

  if (explicitYearStr) {
    if (titleLower.includes(explicitYearStr)) score += 20;
    else if (bodyLower.includes(explicitYearStr)) score += 10;
  } else {
    if (titleLower.includes(currentYearStr) || bodyLower.includes(currentYearStr)) score += 12;
    else if (titleLower.includes(nextYearStr) || bodyLower.includes(nextYearStr)) score += 10;
    else if (titleLower.includes(prevYearStr) || bodyLower.includes(prevYearStr)) score += 3;

    // Penalize clearly stale pre-(currentYear - 1) articles on live/current queries
    const staleYearMatch = `${titleLower} ${item.publishedAt || ''}`.match(/\b(201\d|202[0-4])\b/);
    if (staleYearMatch && Number(staleYearMatch[1]) <= currentYear - 2 && options.wantsFresh !== false) {
      score -= 22;
    }
  }

  // Boost truly recent published timestamps (especially for live prices, scores, officeholders, rankings)
  const pubMs = parsePublishedTimestampMs(item.publishedAt);
  if (pubMs) {
    const ageDays = (Date.now() - pubMs) / (1000 * 60 * 60 * 24);
    if (ageDays >= -2 && ageDays <= 14) score += 16;
    else if (ageDays > 14 && ageDays <= 90) score += 10;
    else if (ageDays > 90 && ageDays <= 365) score += 4;
    else if (ageDays > 450 && !explicitYearStr) score -= 14;
  }

  // Strongly prefer snippets/titles that actually contain concrete dates/schedules or numeric facts
  const hasConcreteDate =
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}\b|\b\d{1,2}\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i.test(
      `${titleLower} ${bodyLower}`
    );
  const wantsDateOrSchedule = queryTerms.some((t) =>
    /^(exam|date|dates|datesheet|timetable|schedule|result|board|12th|10th|release|launch|when|kab)$/i.test(t)
  );
  if (wantsDateOrSchedule && hasConcreteDate) {
    score += 24;
  }

  // Concrete numerical / currency / count evidence boost (actual gold price, subscriber count, centuries, price)
  const hasConcreteNumericAnswer =
    /(?:₹|rs\.?|\$|usd|inr)\s*\d[\d,]*(?:\.\d+)?|\b\d[\d,.]*\s*(?:million|billion|crore|lakh|k\b|centuries|runs|wickets|goals|subscribers|followers|states|districts|gram|grams|10\s*g|tola|%|°c|km)\b/i.test(
      rawBody
    );
  if (hasConcreteNumericAnswer && isOnTopic) {
    score += 14;
  }

  // Penalize clickbait headlines that hide the actual number behind "Check details / जानें अपने शहर का रेट"
  if (CLICKBAIT_HEADLINE_RE.test(`${titleLower} ${bodyLower}`) && !hasConcreteNumericAnswer && !item.extractedContent) {
    score -= 14;
  }

  const substantiveLen = stripRssSnippetHeader(item.snippet || '').length;
  if (substantiveLen >= 160) score += 8;
  else if (substantiveLen >= 70) score += 4;
  if (item.extractedContent && item.extractedContent.length >= 240) score += 14;

  // Penalize low-signal social/aggregator noise (including Google News RSS wrappers pointing to social posts)
  const queryMentionsYoutube = queryTerms.some((t) => /^youtube$/i.test(t));
  if (
    /pinterest\.|quora\.com|facebook\.com|instagram\.com|tiktok\.com/i.test(host) ||
    /^(facebook|instagram|tiktok|pinterest|quora|reddit)$/i.test(sourceLower) ||
    (!queryMentionsYoutube && (/youtube\.com|youtu\.be/i.test(host) || /^youtube$/i.test(sourceLower))) ||
    (queryMentionsYoutube && /youtube\.com\/watch|youtu\.be/i.test(urlLower))
  ) {
    score -= 34;
  }
  return score;
}

/**
 * Filters out clearly off-topic / spam search hits before ranking & injecting into the LLM prompt
 * so unrelated articles (e.g. random YouTube vlogs or 1989 movie dialogues) never pollute factual answers.
 */
export function filterRelevantSearchResults(
  items: SearchResult[],
  queryTerms: string[],
  options: { strict?: boolean } = {}
): SearchResult[] {
  if (items.length === 0) return [];
  const coreTerms = queryTerms.filter((t) => !GENERIC_QUALIFIER_TERMS.has(t));
  if (coreTerms.length === 0) return items;

  const scored = items.map((item) => {
    const host = getHostname(item.url).toLowerCase();
    const sourceLower = String(item.source || '').toLowerCase();
    const haystack = `${item.title || ''} ${stripRssSnippetHeader(item.snippet || '')} ${item.extractedContent || ''}`.toLowerCase();
    let coreMatches = 0;
    for (const term of coreTerms) {
      if (haystack.includes(term)) coreMatches += 1;
    }
    const isSocialSpam =
      /facebook\.com|instagram\.com|tiktok\.com|pinterest\./i.test(host) ||
      /youtube\.com\/watch|youtu\.be/i.test(item.url) ||
      /^(facebook|instagram|tiktok|pinterest|youtube)$/i.test(sourceLower);
    return { item, coreMatches, isSocialSpam };
  });

  const minRequired = coreTerms.length >= 3 ? 2 : 1;
  const strong = scored.filter((s) => s.coreMatches >= minRequired && !s.isSocialSpam);
  if (strong.length >= 2) {
    return strong.map((s) => s.item);
  }

  const relaxed = scored.filter((s) => s.coreMatches >= 1 && !s.isSocialSpam);
  if (relaxed.length > 0) {
    return relaxed.map((s) => s.item);
  }

  if (options.strict) {
    return [];
  }
  return scored.filter((s) => !s.isSocialSpam).map((s) => s.item);
}

const CONCRETE_BOARD_RE =
  /\b(cbse|bseb|bihar\s*board|up\s*board|upmsp|icse|isc|cisce|rbse|rajasthan\s*board|mp\s*board|mpbse|maharashtra\s*board|msbshse|gseb|gujarat\s*board|jac|jharkhand\s*board|wbchse|west\s*bengal\s*board|chse|odisha\s*board|hbse|haryana\s*board|pseb|punjab\s*board|hbse|nios|tn\s*board|tamil\s*nadu\s*board|kseab|karnataka\s*board|kerala\s*board|ap\s*inter|ts\s*inter)\b/i;

/**
 * Translates common Hindi & Hinglish factual query phrases into crisp English search
 * terms so live web search engines (DuckDuckGo, Wikipedia, Bing News, Tavily, Brave)
 * return authoritative direct answers instead of off-topic Hinglish clickbait.
 */
export function translateHinglishSearchQuery(input: string): string {
  let q = String(input || '').trim();
  if (!q) return '';

  const replacements: Array<[RegExp, string]> = [
    // Commodity & daily rates
    [/\b(?:aaj\s*ka\s*)?sone\s*ka\s*(?:bhav|rate|daam|price)\b|सोने\s*का\s*(?:आज\s*का\s*)?भाव/gi, 'gold rate today India 24k 22k per 10 grams'],
    [/\b(?:aaj\s*ka\s*)?sona\s*(?:bhav|rate|price)\b/gi, 'gold rate today India 24k 22k per 10 grams'],
    [/\b(?:aaj\s*ka\s*)?chandi\s*ka\s*(?:bhav|rate|daam|price)\b|चांदी\s*का\s*(?:आज\s*का\s*)?भाव/gi, 'silver rate today India per kg'],
    [/\bpetrol\s*ka\s*(?:bhav|rate|price)\b/gi, 'petrol price today India'],
    [/\bdiesel\s*ka\s*(?:bhav|rate|price)\b/gi, 'diesel price today India'],

    // Superlatives & rankings
    [/\b(?:duniya|vishwa)\s*(?:ka|ke|ki)?\s*sabse\s*(?:ameer|amir)\s*(?:aadmi|insaan|vyakti|person)?\b|दुनिया\s*का\s*सबसे\s*अमीर\s*(?:आदमी|व्यक्ति)?/gi, 'richest person in the world net worth'],
    [/\b(?:bharat|india)\s*(?:ka|ke|ki)?\s*sabse\s*(?:ameer|amir)\s*(?:aadmi|insaan|vyakti|person)?\b|भारत\s*का\s*सबसे\s*अमीर/gi, 'richest person in India net worth'],
    [/\bsabse\s*(?:ameer|amir)\s*(?:aadmi|insaan|vyakti)?\b|सबसे\s*अमीर/gi, 'richest person net worth'],
    [/\byoutube\s*(?:par|pe|mein|me)?\s*sabse\s*(?:jyada|zyada)\s*subscribers?\b|यूट्यूब\s*पर\s*सबसे\s*ज्यादा\s*सब्सक्राइबर/gi, 'most subscribed YouTube channel worldwide'],
    [/\bsabse\s*(?:jyada|zyada)\s*subscribers?\b/gi, 'most subscribed YouTube channel'],
    [/\bsabse\s*(?:jyada|zyada)\s*followers?\b/gi, 'most followed account'],
    [/\bsabse\s*(?:jyada|zyada)\b|सबसे\s*ज्यादा/gi, 'most highest'],
    [/\bsabse\s*(?:bada|badi|bade)\b|सबसे\s*(?:बड़ा|बड़ी)/gi, 'largest biggest'],
    [/\bsabse\s*(?:lamba|lambi)\b|सबसे\s*(?:लंबा|लंबी)/gi, 'longest'],
    [/\bsabse\s*(?:uncha|unchi|ooncha)\b|सबसे\s*(?:ऊंचा|ऊंची)/gi, 'tallest highest'],
    [/\bsabse\s*(?:chota|chhota|choti|chhoti)\b|सबसे\s*(?:छोटा|छोटी)/gi, 'smallest'],
    [/\bsabse\s*tez\b|सबसे\s*तेज/gi, 'fastest'],

    // Winners, creators, actions
    [/\bkisne\s*(?:jeeta|jita)\b|किसने\s*जीता/gi, 'winner champion'],
    [/\bkisne\s*(?:banaya|banwaya)\b|किसने\s*(?:बनाया|बनवाया)/gi, 'who built creator'],
    [/\bkisne\s*(?:khoja|discover\s*kiya)\b|किसने\s*खोजा/gi, 'who discovered'],
    [/\bkisne\s*likha\b|किसने\s*लिखा/gi, 'author who wrote'],
    [/\bkab\s*(?:launch|release)\s*(?:hua|hui|hoga|hogi)\b/gi, 'release launch date'],
    [/\bkab\s*(?:paida|janam)\s*(?:hue|hua|hui)\b/gi, 'date of birth age'],

    // Officeholders, geography & stats
    [/\bmukhyamantri\b|मुख्यमंत्री/gi, 'Chief Minister'],
    [/\bpradhanmantri\b|प्रधानमंत्री/gi, 'Prime Minister'],
    [/\brashtrapati\b|राष्ट्रपति/gi, 'President'],
    [/\brajyapal\b|राज्यपाल/gi, 'Governor'],
    [/\brajdhani\b|राजधानी/gi, 'capital'],
    [/\bjansankhya\b|जनसंख्या/gi, 'population'],
    [/\bkitne\s*rajya\b|कितने\s*राज्य/gi, 'how many states'],
    [/\bkitne\s*(?:jile|zile|district)\b|कितने\s*जिले/gi, 'how many districts'],
    [/\b(?:umar|age)\s*kitni\b/gi, 'age date of birth'],
    [/\b(?:kimat|keemat|daam|kitne\s*ka)\b|कीमत/gi, 'price in India'],
    [/\b(?:barish|baarish)\s*(?:hogi|hai|ka)?\b|बारिश/gi, 'rain weather forecast'],
    [/\bmausam\b|मौसम/gi, 'weather forecast'],
    [/\btapman\b|तापमान/gi, 'temperature weather'],
    [/\bbharat\b|भारत/gi, 'India'],
    [/\bduniya\b|दुनिया/gi, 'world'],
    [/\b(?:ka\s*)?cm\b/gi, 'Chief Minister'],
    [/\b(?:ka\s*)?pm\b/gi, 'Prime Minister'],
    [/\bse\s+([a-z]{3,})\s+train\b/gi, 'to $1 trains schedule'],
  ];

  for (const [pattern, replacement] of replacements) {
    q = q.replace(pattern, ` ${replacement} `);
  }

  return q.replace(/\s+/g, ' ').trim();
}

/**
 * Reformulates natural Hindi/Hinglish/English factual & exam-schedule queries into
 * precision English search queries with the correct upcoming academic/calendar year
 * so live web engines return exact verified dates & facts instead of vague headlines.
 */
export function buildAccurateSearchQueries(
  rawQuery: string,
  cleanedQuery: string,
  now = new Date()
): { primaryQuery: string; subQueries: string[]; isExamDateQuery: boolean; targetExamYear: number } {
  const raw = String(rawQuery || '').trim();
  const base = String(cleanedQuery || raw).trim();
  const currentYear = now.getFullYear();
  // Board exams (CBSE/BSEB/UP/ISC) happen in Feb-Apr, so from August onward the upcoming session is currentYear + 1
  const upcomingExamYear = now.getMonth() >= 7 ? currentYear + 1 : currentYear;
  const explicitYearMatch = raw.match(/\b(202[4-9]|203[0-5])\b/);
  const targetExamYear = explicitYearMatch ? Number(explicitYearMatch[1]) : upcomingExamYear;

  const isExamDateQuery =
    /\b(10th|12th|class\s*10|class\s*12|inter(?:mediate)?|matric|board\s*exam|jee|neet|upsc|ssc|gate|cuet)\b/i.test(
      raw
    ) &&
    /\b(exam|date|dates|kab|date\s*sheet|datesheet|time\s*table|timetable|schedule|shuru|start|when|result)\b|कब|परीक्षा|तारीख|डेटशीट|टाइम\s*टेबल/i.test(
      raw
    );

  // Translate Hinglish/Hindi factual phrases into crisp English first, then strip filler particles
  const translated = translateHinglishSearchQuery(base);
  const englishNormalized = translated
    .replace(
      /\b(ka|ki|ke|ko|me|mein|par|pe|se|kab|kya|hai|hain|hoga|hogi|honge|hua|hui|aayega|aayegi|shuru|bataye|batao|bata|kiske|kiska|kiski|kitna|kitne|kitni|kaun|kon|aadmi|insaan|wala|wali|wale)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (!isExamDateQuery) {
    let primaryQuery = englishNormalized.length >= 3 ? englishNormalized : base;
    // Append current calendar year for volatile/live factual queries that didn't already name a year
    const hasYear = /\b(19\d{2}|20\d{2})\b/.test(primaryQuery);
    if (!hasYear && DYNAMIC_YEAR_QUERY_RE.test(`${raw} ${primaryQuery}`)) {
      primaryQuery = `${primaryQuery} ${currentYear}`;
    }

    const subQueries: string[] = [];
    // For sports/tournament winner queries, add an explicit "final winner result" angle
    if (/\b(world\s*cup|ipl|wpl|champions?\s*league|olympics|final|tournament)\b/i.test(primaryQuery) && /\b(winner|champion|won|jeeta)\b/i.test(`${raw} ${primaryQuery}`)) {
      subQueries.push(`${primaryQuery.replace(/\bchampion\b/gi, '').trim()} final match result`);
    }

    return {
      primaryQuery,
      subQueries,
      isExamDateQuery: false,
      targetExamYear,
    };
  }

  const is12th = /\b(12th|class\s*12|inter(?:mediate)?|plus\s*two|\+2)\b/i.test(raw);
  const is10th = /\b(10th|class\s*10|matric)\b/i.test(raw);
  const classLabel = is12th && !is10th ? 'Class 12' : is10th && !is12th ? 'Class 10' : 'Class 10 12';
  const boardMatch = raw.match(CONCRETE_BOARD_RE);

  if (boardMatch) {
    const board = boardMatch[0].trim();
    const primaryQuery = `${board} ${classLabel} board exam ${targetExamYear} date sheet schedule February`;
    const altQuery = `${board} ${classLabel} time table ${targetExamYear} exam dates start end`;
    return {
      primaryQuery,
      subQueries: [altQuery],
      isExamDateQuery: true,
      targetExamYear,
    };
  }

  // Competitive exams (JEE, NEET, UPSC, CUET, SSC, GATE)
  if (/\b(jee|neet|upsc|ssc|gate|cuet)\b/i.test(raw)) {
    const primaryQuery = `${englishNormalized || base} ${targetExamYear} official exam date schedule`;
    return {
      primaryQuery,
      subQueries: [`${englishNormalized || base} ${targetExamYear} dates notification`],
      isExamDateQuery: true,
      targetExamYear,
    };
  }

  // Generic "12th ka exam kab hai" (no specific board named) -> fetch exact verified dates for CBSE, Bihar Board (BSEB) & UP Board in parallel!
  return {
    primaryQuery: `CBSE ${classLabel} board exam ${targetExamYear} date sheet exam dates February`,
    subQueries: [
      `Bihar Board BSEB ${classLabel} exam ${targetExamYear} date sheet February start date`,
      `UP Board ${classLabel} time table ${targetExamYear} exam dates February`,
    ],
    isExamDateQuery: true,
    targetExamYear,
  };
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

  // Check recent conversation context (both for Shopping follow-ups AND factual pronoun resolution)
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

  // Resolve conversational follow-up pronouns ("uska price kitna hai?", "kab launch hua?")
  const followUpResolution = resolveFollowUpSearchQuery(query, priorMessages);
  const effectiveQueryForDetection = followUpResolution.wasResolved
    ? followUpResolution.resolvedQuery
    : query;

  const explicitSearch = EXPLICIT_SEARCH_RE.test(query);
  const isNews = NEWS_INTENT_RE.test(query);
  const isDeepResearch = Boolean(options.forceDeepResearch) || DEEP_RESEARCH_RE.test(query);
  const isRealtimeFact =
    REALTIME_OR_TECH_FACT_RE.test(query) ||
    (followUpResolution.wasResolved && REALTIME_OR_TECH_FACT_RE.test(effectiveQueryForDetection));
  const urlMatch = query.match(URL_IN_TEXT_RE);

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

  // 6. Suppress casual greetings, personal memory questions, and creative writing BEFORE general fact checks
  //    (so "who am i", "tum kaun ho", "mere bare me kya jante ho" never trigger web fetches)
  if (
    !explicitSearch &&
    !isNews &&
    (CASUAL_OR_PERSONAL_RE.test(query) || PERSONAL_OR_CREATIVE_TASK_RE.test(query))
  ) {
    return {
      shouldSearch: false,
      mode: 'none',
      cleanedQuery: '',
      isHindiScript,
      reason: 'Casual conversation, personal memory, or creative task — no web fetch needed',
    };
  }

  // 7. Auto-trigger Live News RSS
  if (isNews) {
    return {
      shouldSearch: true,
      mode: 'news',
      cleanedQuery: cleanSearchQuery(query),
      isHindiScript,
      reason: 'Live news intent auto-detected',
    };
  }

  // 8. Auto-trigger Real-Time Web Search (prices, weather, scores, winners, current leaders/entities/tech/events)
  if (isRealtimeFact) {
    const baseForCleaning = followUpResolution.wasResolved ? effectiveQueryForDetection : query;
    const cleaned = cleanSearchQuery(baseForCleaning) || baseForCleaning;
    return {
      shouldSearch: true,
      mode: 'web',
      cleanedQuery: cleaned,
      isHindiScript,
      reason: followUpResolution.wasResolved
        ? `Contextual follow-up fact search resolved (${followUpResolution.subject})`
        : 'Real-time fact/price/weather/tech/entity intent auto-detected',
    };
  }

  // 9. Explicit online search request
  if (explicitSearch) {
    const baseForCleaning = followUpResolution.wasResolved ? effectiveQueryForDetection : query;
    const cleaned = cleanSearchQuery(baseForCleaning) || baseForCleaning;
    return {
      shouldSearch: true,
      mode: 'web',
      cleanedQuery: cleaned,
      isHindiScript,
      reason: 'Explicit online search requested by user',
    };
  }

  // 10. Manual Web Search toggle for general informational/research questions
  if (options.enableWebSearch) {
    const baseForCleaning = followUpResolution.wasResolved ? effectiveQueryForDetection : query;
    const cleaned = cleanSearchQuery(baseForCleaning);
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
      rawDesc && rawDesc.toLowerCase() !== rawTitle.toLowerCase() ? rawDesc.slice(0, 420) : '';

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

      // Require at least one real URL citation so we never accept an ungrounded model guess
      if (results.length > 0) {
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
  const nextYear = currentYear + 1;
  const systemMsg = `You are a live web research agent. Today's date is ${todayIso}.
CRITICAL:
- Always execute browser_search with up-to-date search queries (include "${currentYear}" or "${nextYear}" for upcoming board exams, date sheets, leaders, officeholders, scores, prices, or recent events).
- Read the NEWEST authoritative search results and verify whether anything changed in ${currentYear}/${nextYear}. NEVER rely on outdated pre-2026 training memory.
- Provide concise, exact verified facts with dates, numbers, names, and official markdown links [Title](URL). Never fabricate facts or URLs.`;

  // Prefer 120B over 20B for higher factual verification precision; fallback to 20B if 120B is cooling down
  const allAttempts: Array<{ model: string; timeoutMs: number }> = [
    { model: 'openai/gpt-oss-120b', timeoutMs: 8_500 },
    { model: 'openai/gpt-oss-20b', timeoutMs: 6_500 },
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
            content: `Search the live web right now (checking latest ${currentYear}/${nextYear} updates) and provide verified, accurate facts with source links for: ${cleanQ}`,
          },
        ],
        tools: [{ type: 'browser_search' }],
        temperature: 0.1,
        max_completion_tokens: 1200,
      };

      const completion: any = await Promise.race([
        groq.chat.completions.create(payload),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Groq ${attempt.model} search timeout`)), attempt.timeoutMs)
        ),
      ]);

      const msg = completion?.choices?.[0]?.message;
      const summary = String(msg?.content || '').trim();
      const toolResults = extractResultsFromGroqExecutedTools(msg?.executed_tools, limit);
      const inlineResults = toolResults.length > 0 && toolResults.length < limit
        ? extractInlineUrlResults(summary, limit)
        : [];

      const merged: SearchResult[] = [];
      const seen = new Set<string>();
      for (const r of [...toolResults, ...inlineResults]) {
        const key = r.url.split('#')[0].replace(/\/+$/, '').toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push({ ...r, isOfficialSource: isOfficialAuthorityHost(r.url) });
        if (merged.length >= limit) break;
      }

      // STRICT ANTI-HALLUCINATION GATE: Only trust Groq's browser_search result when
      // executed_tools actually ran and returned at least one verified public URL!
      if (toolResults.length > 0 && merged.length > 0) {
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

  const todayIso = new Date().toISOString().slice(0, 10);
  const currentYear = new Date().getFullYear();
  const nextYear = currentYear + 1;

  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Today is ${todayIso}. Search the live web right now using Google Search for exact, verified, up-to-date ${currentYear}/${nextYear} facts about: ${query}.
CRITICAL ACCURACY RULES:
- Prioritize official websites (.gov.in, cbse.gov.in, biharboardonline.org, upmsp.edu.in, official newsrooms, official docs) and newest published schedules/releases.
- Cross-verify dates, prices, statistics, rankings, winners, officeholders, and specifications carefully — never fabricate or guess uncertain details.
- For board exam dates (10th/12th) or upcoming schedules when today is ${todayIso}, check the exact ${nextYear} date sheet/time table (exact start date, end date, practical dates, and board name).
- Give concise verified bullet points with exact dates, numbers, and official names. Never rely on outdated pre-${currentYear} memory when live search has newer info.`,
        config: {
          tools: [{ googleSearch: {} }],
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini Google Search timeout')), 10_500)
      ),
    ]);

    const summary = String(response.text || '').trim();
    const groundingMeta: any = response.candidates?.[0]?.groundingMetadata;
    const chunks: any[] = Array.isArray(groundingMeta?.groundingChunks)
      ? groundingMeta.groundingChunks
      : [];
    const webSearchQueries: string[] = Array.isArray(groundingMeta?.webSearchQueries)
      ? groundingMeta.webSearchQueries
      : [];
    const supports: any[] = Array.isArray(groundingMeta?.groundingSupports)
      ? groundingMeta.groundingSupports
      : [];

    // Build per-chunk supported text map so each source gets its own grounded excerpt instead of duplicate summary text
    const chunkSnippetMap = new Map<number, string[]>();
    for (const sup of supports) {
      const segText = String(sup?.segment?.text || '').trim();
      const indices: number[] = Array.isArray(sup?.groundingChunkIndices) ? sup.groundingChunkIndices : [];
      if (!segText || indices.length === 0) continue;
      for (const idx of indices) {
        const arr = chunkSnippetMap.get(idx) || [];
        arr.push(segText);
        chunkSnippetMap.set(idx, arr);
      }
    }

    const results: SearchResult[] = [];
    const seen = new Set<string>();

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const uri = String(chunk?.web?.uri || '').trim();
      const title = String(chunk?.web?.title || '').trim();
      if (!uri || !isSafePublicHttpUrl(uri) || seen.has(uri)) continue;
      seen.add(uri);
      const groundedExcerpt = (chunkSnippetMap.get(i) || []).join(' ').trim();
      results.push({
        title: title || getHostname(uri) || 'Verified Web Source',
        url: uri,
        snippet: groundedExcerpt
          ? groundedExcerpt.slice(0, 420)
          : title || getHostname(uri),
        source: getHostname(uri),
        isOfficialSource: isOfficialAuthorityHost(uri),
      });
      if (results.length >= limit) break;
    }

    // STRICT ANTI-HALLUCINATION GATE: Only trust Gemini's response as verified web search
    // if Google Search grounding actually ran (real groundingChunks or webSearchQueries present)!
    const actuallyGrounded = results.length > 0 || webSearchQueries.length > 0;
    if (!actuallyGrounded) return null;
    if (results.length === 0 && !summary) return null;
    return { results, summary };
  } catch (err) {
    recordGeminiGroundingFailure(err);
    return null;
  }
}

/**
 * Optional Free-Tier Dedicated Web Search Connectors (auto-enabled when server env keys are set):
 * - Tavily Search API (`TAVILY_API_KEY`, 1,000 free searches/month, full extracted excerpts + direct answer)
 * - Brave Web Search API (`BRAVE_SEARCH_API_KEY`, 2,000 free searches/month, full web index)
 */
async function queryTavilySearch(
  query: string,
  limit = 6
): Promise<{ results: SearchResult[]; summary?: string } | null> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey || apiKey.length < 8) return null;
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'advanced',
        include_answer: true,
        max_results: Math.min(8, Math.max(4, limit)),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const items: any[] = Array.isArray(data?.results) ? data.results : [];
    const results: SearchResult[] = [];
    for (const item of items) {
      const url = String(item?.url || '').trim();
      if (!url || !isSafePublicHttpUrl(url)) continue;
      const content = decodeHtmlEntities(String(item?.content || '')).slice(0, 900);
      results.push({
        title: decodeHtmlEntities(String(item?.title || getHostname(url))),
        url,
        snippet: content.slice(0, 420),
        extractedContent: content.length >= 180 ? content : undefined,
        source: getHostname(url),
        publishedAt: item?.published_date ? formatPublishedDate(String(item.published_date)) : undefined,
        isOfficialSource: isOfficialAuthorityHost(url),
      });
    }
    const summary = typeof data?.answer === 'string' && data.answer.trim().length > 15 ? data.answer.trim() : undefined;
    return results.length > 0 || summary ? { results, summary } : null;
  } catch {
    return null;
  }
}

async function queryBraveWebSearch(query: string, limit = 6): Promise<SearchResult[]> {
  const apiKey = process.env.BRAVE_SEARCH_API_KEY?.trim();
  if (!apiKey || apiKey.length < 8) return [];
  try {
    const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(
      query
    )}&count=${Math.min(10, Math.max(5, limit))}&country=IN`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'X-Subscription-Token': apiKey,
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    const webResults: any[] = Array.isArray(data?.web?.results) ? data.web.results : [];
    return webResults
      .filter((r) => r?.url && isSafePublicHttpUrl(String(r.url)))
      .slice(0, limit)
      .map((r) => ({
        title: decodeHtmlEntities(String(r.title || getHostname(String(r.url)))),
        url: String(r.url),
        snippet: decodeHtmlEntities(String(r.description || '')).slice(0, 450),
        source: getHostname(String(r.url)),
        publishedAt: r?.page_age ? formatPublishedDate(String(r.page_age)) : undefined,
        isOfficialSource: isOfficialAuthorityHost(String(r.url)),
      }));
  } catch {
    return [];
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

function parseDuckDuckGoLiteHtml(html: string, limit = 6): SearchResult[] {
  const results: SearchResult[] = [];
  const seen = new Set<string>();
  const linkMatches = [...String(html || '').matchAll(/<a[^>]*class=["']result-link["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const snippetMatches = [...String(html || '').matchAll(/<td[^>]*class=["']result-snippet["'][^>]*>([\s\S]*?)<\/td>/gi)];

  for (let i = 0; i < linkMatches.length && results.length < limit; i++) {
    let rawUrl = decodeHtmlEntities(linkMatches[i][1]);
    if (rawUrl.startsWith('//')) rawUrl = `https:${rawUrl}`;
    if (rawUrl.includes('uddg=')) {
      const m = rawUrl.match(/uddg=([^&]+)/);
      if (m) {
        try {
          rawUrl = decodeURIComponent(m[1]);
        } catch {
          // keep original
        }
      }
    }
    if (!isSafePublicHttpUrl(rawUrl)) continue;
    const normKey = rawUrl.split('#')[0].replace(/\/+$/, '').toLowerCase();
    if (seen.has(normKey)) continue;
    const title = decodeHtmlEntities(linkMatches[i][2]);
    const snippet = snippetMatches[i] ? decodeHtmlEntities(snippetMatches[i][1]) : '';
    if (!title) continue;
    seen.add(normKey);
    results.push({ title, url: rawUrl, snippet, source: getHostname(rawUrl) });
  }
  return results;
}

async function queryDuckDuckGo(query: string, limit: number): Promise<SearchResult[]> {
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-IN,en-US;q=0.8,en;q=0.7',
  };

  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(4500) });
    if (res.ok) {
      const parsed = parseDuckDuckGoHtml(await res.text(), limit);
      if (parsed.length > 0) return parsed;
    }
  } catch {
    // Fall through to DuckDuckGo Lite
  }

  const liteUrl = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`;
  const liteRes = await fetch(liteUrl, { headers, signal: AbortSignal.timeout(4000) });
  if (!liteRes.ok) {
    throw new Error(`DuckDuckGo HTTP ${liteRes.status}`);
  }
  return parseDuckDuckGoLiteHtml(await liteRes.text(), limit);
}

const WIKI_USER_AGENT = 'Xenosh-Assistant/2.1 (Educational/Personal Search)';

async function fetchWikipediaByLang(
  lang: 'en' | 'hi',
  query: string,
  limit: number
): Promise<SearchResult[]> {
  const wikiUrl =
    `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search` +
    `&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${limit}` +
    `&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exchars=1100&utf8=1&format=json`;
  const wikiRes = await fetch(wikiUrl, {
    headers: { 'User-Agent': WIKI_USER_AGENT },
    signal: AbortSignal.timeout(3500),
  });
  if (!wikiRes.ok) {
    throw new Error(`Wikipedia (${lang}) HTTP ${wikiRes.status}`);
  }
  const data: any = await wikiRes.json();
  const pagesObj = data?.query?.pages;
  if (!pagesObj || typeof pagesObj !== 'object') return [];
  const pages: any[] = Object.values(pagesObj).sort(
    (a: any, b: any) => Number(a?.index ?? 99) - Number(b?.index ?? 99)
  );
  return pages
    .map((page) => {
      const title = String(page?.title || '').trim();
      const extract = String(page?.extract || '').replace(/\s+/g, ' ').trim();
      const fullUrl =
        typeof page?.fullurl === 'string' && page.fullurl.startsWith('http')
          ? page.fullurl
          : `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
      return {
        title,
        url: fullUrl,
        snippet: extract.slice(0, 950) || title,
        extractedContent: extract.length >= 160 ? extract : undefined,
        source: `${lang}.wikipedia.org`,
        isOfficialSource: true,
      };
    })
    .filter((r) => Boolean(r.title));
}

async function queryWikipedia(
  query: string,
  limit: number,
  isHindiScript = false
): Promise<SearchResult[]> {
  if (!isHindiScript) {
    return fetchWikipediaByLang('en', query, limit);
  }
  const [hiRes, enRes] = await Promise.allSettled([
    fetchWikipediaByLang('hi', query, Math.min(2, limit)),
    fetchWikipediaByLang('en', query, limit),
  ]);
  const out: SearchResult[] = [];
  if (hiRes.status === 'fulfilled') out.push(...hiRes.value);
  if (enRes.status === 'fulfilled') out.push(...enRes.value);
  return out.slice(0, limit + 1);
}

/**
 * Wikidata structured entity search — returns authoritative up-to-date officeholders,
 * roles, companies, and entity facts in <300ms without CAPTCHA blocks.
 */
async function queryWikidataFacts(query: string, limit = 3): Promise<SearchResult[]> {
  const cleanQ = String(query || '').trim();
  if (!cleanQ || cleanQ.length < 2) return [];
  const url = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
    cleanQ
  )}&language=en&limit=${limit}&format=json`;
  const res = await fetch(url, {
    headers: { 'User-Agent': WIKI_USER_AGENT },
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) return [];
  const data: any = await res.json();
  const items: any[] = Array.isArray(data?.search) ? data.search : [];
  return items
    .filter((it) => it?.label && it?.description)
    .map((it) => {
      const id = String(it.id || '').trim();
      const pageUrl =
        typeof it?.concepturi === 'string' && it.concepturi.startsWith('http')
          ? it.concepturi.replace(/^http:\/\//, 'https://')
          : `https://www.wikidata.org/wiki/${encodeURIComponent(id)}`;
      return {
        title: `${String(it.label).trim()} — Wikidata`,
        url: pageUrl,
        snippet: `${String(it.label).trim()}: ${String(it.description).trim()}`,
        source: 'wikidata.org',
        isOfficialSource: true,
      };
    });
}

/**
 * DuckDuckGo Instant Answer JSON API (zero-CAPTCHA structured knowledge abstracts & official URLs).
 */
async function queryDuckDuckGoInstant(query: string, limit = 3): Promise<SearchResult[]> {
  const cleanQ = String(query || '').trim();
  if (!cleanQ) return [];
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(
    cleanQ
  )}&format=json&no_html=1&skip_disambig=1`;
  const res = await fetch(url, {
    headers: { 'User-Agent': WIKI_USER_AGENT },
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) return [];
  const data: any = await res.json();
  const out: SearchResult[] = [];
  const abstractText = decodeHtmlEntities(String(data?.AbstractText || '')).trim();
  const abstractUrl = String(data?.AbstractURL || '').trim();
  const heading = decodeHtmlEntities(String(data?.Heading || cleanQ)).trim();

  if (abstractText && abstractUrl && isSafePublicHttpUrl(abstractUrl)) {
    out.push({
      title: heading || getHostname(abstractUrl),
      url: abstractUrl,
      snippet: abstractText.slice(0, 700),
      source: getHostname(abstractUrl) || 'duckduckgo.com',
      isOfficialSource: isOfficialAuthorityHost(abstractUrl),
    });
  }

  const related: any[] = Array.isArray(data?.RelatedTopics) ? data.RelatedTopics : [];
  for (const item of related) {
    if (out.length >= limit) break;
    const text = decodeHtmlEntities(String(item?.Text || '')).trim();
    const firstUrl = String(item?.FirstURL || '').trim();
    if (text && firstUrl && isSafePublicHttpUrl(firstUrl)) {
      out.push({
        title: text.split(' - ')[0].slice(0, 120) || getHostname(firstUrl),
        url: firstUrl,
        snippet: text.slice(0, 320),
        source: getHostname(firstUrl),
      });
    }
  }
  return out;
}

/**
 * Hacker News Algolia live story search — fast (<300ms), authoritative real-time coverage of
 * AI models, software releases, official changelogs, hardware launches, and tech news.
 */
async function queryHackerNewsTech(query: string, limit = 4): Promise<SearchResult[]> {
  const cleanQ = String(query || '').trim();
  if (!cleanQ) return [];
  const url = `https://hn.algolia.com/api/v1/search?tags=story&query=${encodeURIComponent(
    cleanQ
  )}&hitsPerPage=${limit + 2}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': WIKI_USER_AGENT },
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return [];
  const data: any = await res.json();
  const hits: any[] = Array.isArray(data?.hits) ? data.hits : [];
  const out: SearchResult[] = [];
  for (const h of hits) {
    const title = decodeHtmlEntities(String(h?.title || '')).trim();
    const targetUrl = String(h?.url || '').trim();
    if (!title || !targetUrl || !isSafePublicHttpUrl(targetUrl)) continue;
    const publishedAt = h?.created_at ? formatPublishedDate(String(h.created_at)) : undefined;
    const host = getHostname(targetUrl);
    out.push({
      title,
      url: targetUrl,
      snippet: `${title}${publishedAt ? ` · Published: ${publishedAt}` : ''} (${host})`,
      source: host || 'news.ycombinator.com',
      publishedAt,
      isOfficialSource: isOfficialAuthorityHost(targetUrl),
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * StackOverflow Search API — verified developer/API/SDK/troubleshooting resources.
 */
async function queryStackOverflowApi(query: string, limit = 3): Promise<SearchResult[]> {
  const cleanQ = String(query || '').trim();
  if (!cleanQ) return [];
  const url = `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${encodeURIComponent(
    cleanQ
  )}&site=stackoverflow&pagesize=${limit}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': WIKI_USER_AGENT },
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return [];
  const data: any = await res.json();
  const items: any[] = Array.isArray(data?.items) ? data.items : [];
  return items
    .filter((i) => i?.title && i?.link && isSafePublicHttpUrl(String(i.link)))
    .map((i) => ({
      title: decodeHtmlEntities(String(i.title)),
      url: String(i.link),
      snippet: `StackOverflow (${Number(i.answer_count || 0)} answers, score ${Number(i.score || 0)}): ${decodeHtmlEntities(String(i.title))}`,
      source: 'stackoverflow.com',
      isOfficialSource: false,
    }));
}

/**
 * Extracts clean main article/body text from raw HTML while discarding navbars, headers, footers,
 * sidebars, forms, and scripts so the LLM receives actual verified facts instead of menu clutter.
 */
export function extractCleanWebpageText(html: string, maxChars = 6000): string {
  const metaDescMatch =
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']{20,400})["']/i.exec(html) ||
    /<meta[^>]+content=["']([^"']{20,400})["'][^>]+name=["']description["']/i.exec(html) ||
    /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']{20,400})["']/i.exec(html);
  const metaDesc = metaDescMatch ? decodeHtmlEntities(metaDescMatch[1]) : '';

  const withoutChrome = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<form[\s\S]*?<\/form>/gi, ' ');

  const articleMatch =
    /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(withoutChrome) ||
    /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(withoutChrome);
  const focusedHtml = articleMatch && articleMatch[1].length > 260 ? articleMatch[1] : withoutChrome;

  // Extract paragraphs, structured table rows (gold rates, rankings, exam date sheets, stats), and key list items
  const paragraphs = [...focusedHtml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => decodeHtmlEntities(m[1]))
    .filter((p) => p.length >= 28 && !/^(cookie|accept all|sign in|log in|subscribe|advertisement)/i.test(p));

  const tableRows = [...focusedHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((m) =>
      [...m[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)]
        .map((cell) => decodeHtmlEntities(cell[1]))
        .filter(Boolean)
        .join(' | ')
    )
    .filter((row) => row.length >= 8 && row.includes('|'))
    .slice(0, 18);

  const listItems = [...focusedHtml.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((m) => decodeHtmlEntities(m[1]))
    .filter(
      (li) =>
        li.length >= 24 &&
        li.length <= 280 &&
        !/^(home|about|contact|privacy|terms|login|sign in|subscribe|share|follow us)/i.test(li)
    )
    .slice(0, 14);

  const structuredParts: string[] = [];
  if (paragraphs.length > 0) structuredParts.push(paragraphs.join(' '));
  if (tableRows.length > 0) structuredParts.push(`Table Data: ${tableRows.join(' ; ')}`);
  if (paragraphs.length < 4 && listItems.length > 0) structuredParts.push(listItems.join(' · '));

  const bodyText =
    structuredParts.length > 0 ? structuredParts.join(' ') : decodeHtmlEntities(focusedHtml);

  const combined =
    metaDesc && !bodyText.toLowerCase().includes(metaDesc.toLowerCase().slice(0, 50))
      ? `${metaDesc} ${bodyText}`
      : bodyText;

  return combined.replace(/\s+/g, ' ').trim().slice(0, maxChars);
}

/**
 * SSRF-hardened live webpage reader for direct URL reading & fact checking.
 * Uses official Wikipedia Action API for wikipedia.org links and clean <article>/<main>/<p>
 * extraction for general websites.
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

  // Fast, 100%-reliable clean plaintext read for Wikipedia URLs (avoids 403 & sidebar HTML)
  const wikiMatch = /^https?:\/\/([a-z]{2,3})\.wikipedia\.org\/wiki\/([^?#]+)/i.exec(targetUrl);
  if (wikiMatch) {
    try {
      const lang = wikiMatch[1].toLowerCase();
      const rawTitle = decodeURIComponent(wikiMatch[2]).replace(/_/g, ' ');
      const apiUrl =
        `https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(rawTitle)}` +
        `&prop=extracts&explaintext=1&exchars=3600&redirects=1&format=json`;
      const res = await fetch(apiUrl, {
        headers: { 'User-Agent': WIKI_USER_AGENT },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data: any = await res.json();
        const page = Object.values(data?.query?.pages || {})[0] as any;
        const extract = String(page?.extract || '').replace(/\s+/g, ' ').trim();
        if (extract.length >= 40) {
          return {
            results: [
              {
                title: String(page?.title || rawTitle),
                url: targetUrl,
                snippet: extract,
                source: `${lang}.wikipedia.org`,
                isOfficialSource: true,
              },
            ],
            available: true,
            providerUsed: 'wikipedia',
          };
        }
      }
    } catch {
      // Fall through to standard HTTP fetch
    }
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

    const html = (await res.text()).slice(0, 260_000);
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]) : getHostname(finalUrl);
    const readableText = extractCleanWebpageText(html, 6000);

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

  const queryTerms = extractQueryTerms(`${baseQuery} ${naturalQuery}`);
  const isTechQuery = TECH_OR_DEV_QUERY_RE.test(`${baseQuery} ${naturalQuery}`);

  const [
    groqRes,
    openRouterRes,
    geminiRes,
    ddgRes1,
    ddgRes2,
    ddgInstantRes,
    gnewsMain,
    bnewsAnalysis,
    wikiRes,
    wikidataRes,
    hnRes,
  ] = await Promise.allSettled([
    queryGroqBrowserSearch(naturalQuery, 8, options.accountId),
    queryOpenRouterWebSearch(naturalQuery, 6),
    queryGeminiGoogleSearch(naturalQuery, 6, options.accountId),
    queryDuckDuckGo(ddgPrimaryQuery, 6),
    queryDuckDuckGo(ddgSecondaryQuery, 5),
    queryDuckDuckGoInstant(baseQuery, 3),
    queryGoogleNewsRss(baseQuery, 5, Boolean(options.isHindiScript)),
    queryBingNewsRss(`${baseQuery} latest report OR official`, 4),
    queryWikipedia(baseQuery, 4, Boolean(options.isHindiScript)),
    queryWikidataFacts(baseQuery, 3),
    isTechQuery ? queryHackerNewsTech(baseQuery, 4) : Promise.resolve([]),
  ]);

  const groqVal = groqRes.status === 'fulfilled' ? groqRes.value : null;
  const openRouterVal = openRouterRes.status === 'fulfilled' ? openRouterRes.value : null;
  const geminiVal = geminiRes.status === 'fulfilled' ? geminiRes.value : null;
  const combined: SearchResult[] = [
    ...(groqVal?.results || []),
    ...(openRouterVal?.results || []),
    ...(geminiVal?.results || []),
    ...(ddgRes1.status === 'fulfilled' ? ddgRes1.value : []),
    ...(ddgRes2.status === 'fulfilled' ? ddgRes2.value : []),
    ...(ddgInstantRes.status === 'fulfilled' ? ddgInstantRes.value : []),
    ...(gnewsMain.status === 'fulfilled' ? gnewsMain.value : []),
    ...(bnewsAnalysis.status === 'fulfilled' ? bnewsAnalysis.value : []),
    ...(wikiRes.status === 'fulfilled' ? wikiRes.value : []),
    ...(wikidataRes.status === 'fulfilled' ? wikidataRes.value : []),
    ...(hnRes.status === 'fulfilled' ? hnRes.value : []),
  ];

  // Deduplicate and rank by query relevance + authority + recency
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

  const explicitYearMatch = naturalQuery.match(/\b(19\d{2}|20[0-3]\d)\b/);
  const explicitYear = explicitYearMatch ? Number(explicitYearMatch[1]) : null;
  const wantsFresh = !explicitYear || explicitYear >= new Date().getFullYear();

  const relevantDeduped = filterRelevantSearchResults(deduped, queryTerms);
  relevantDeduped.sort(
    (a, b) =>
      scoreSourceAuthority(b, Boolean(options.prioritizeOfficialGov || options.isVoterList), queryTerms, {
        wantsFresh,
        explicitYear,
      }) -
      scoreSourceAuthority(a, Boolean(options.prioritizeOfficialGov || options.isVoterList), queryTerms, {
        wantsFresh,
        explicitYear,
      })
  );
  const topSources = relevantDeduped.slice(0, 10);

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
    [groqVal?.summary, openRouterVal?.summary, geminiVal?.summary].filter(Boolean).join('\n\n') || undefined;

  const response: WebSearchResponse =
    enrichedSources.length > 0 || combinedSummary
      ? {
          results: enrichedSources,
          available: true,
          providerUsed: groqVal
            ? 'groq-browser'
            : openRouterVal
            ? 'openrouter-web'
            : geminiVal
            ? 'google-search'
            : 'multi',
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

  // General Real-Time Web Search Pipeline:
  // Gemini Google Search Grounding + Groq browser_search + OpenRouter :online + Optional Tavily/Brave +
  // Precision Reformulated Bing News RSS (rich date excerpts) + Google News RSS + DDG HTML/Instant +
  // Wikipedia Full Lead + Wikidata + HN Tech + StackOverflow + Live Webpage Reading
  options.onProgress?.('Searching verified live web sources...');
  const effectiveQuery = cleaned || rawQuery;
  const reformulated = buildAccurateSearchQueries(rawQuery, effectiveQuery);
  const precisionQuery = reformulated.primaryQuery || effectiveQuery;
  const wikiSearchQuery = precisionQuery
    .replace(/\b(202[5-9]|203[0-5]|today|latest|current|price\s+in\s+india|per\s+10\s+grams|per\s+kg)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim() || effectiveQuery;
  const queryTerms = extractQueryTerms(`${precisionQuery} ${effectiveQuery}`);
  const explicitYearMatch = rawQuery.match(/\b(19\d{2}|20[0-3]\d)\b/);
  const explicitYear = explicitYearMatch ? Number(explicitYearMatch[1]) : null;
  const wantsFresh = !explicitYear || explicitYear >= new Date().getFullYear();
  const isTechQuery = TECH_OR_DEV_QUERY_RE.test(`${precisionQuery} ${effectiveQuery} ${rawQuery}`);
  const isDevApiQuery = /\b(api|sdk|voice\s*id|elevenlabs|firebase|android|react|error|bug|code|install|npm|gradle)\b/i.test(
    `${precisionQuery} ${effectiveQuery} ${rawQuery}`
  );

  const subBingNewsPromises = reformulated.subQueries.map((sq) => queryBingNewsRss(sq, 6));
  const subDdgPromises = reformulated.subQueries.slice(0, 1).map((sq) => queryDuckDuckGo(sq, 4));
  const groundedQueryText =
    precisionQuery.toLowerCase() !== rawQuery.toLowerCase()
      ? `${rawQuery} (Search focus: ${precisionQuery})`
      : rawQuery;

  const [
    geminiRes,
    groqRes,
    tavilyRes,
    braveRes,
    ddgRes,
    ddgInstantRes,
    gnewsRes,
    bnewsRes,
    wikiRes,
    wikidataRes,
    hnRes,
    soRes,
    ...subSettled
  ] = await Promise.allSettled([
    queryGeminiGoogleSearch(groundedQueryText, limit, options.accountId),
    queryGroqBrowserSearch(groundedQueryText, limit, options.accountId),
    queryTavilySearch(precisionQuery, limit),
    queryBraveWebSearch(precisionQuery, limit),
    queryDuckDuckGo(precisionQuery, Math.max(limit, 6)),
    queryDuckDuckGoInstant(wikiSearchQuery, 3),
    queryGoogleNewsRss(precisionQuery, Math.min(5, limit), isHindiScript),
    queryBingNewsRss(precisionQuery, 8),
    queryWikipedia(wikiSearchQuery, Math.min(4, limit), isHindiScript),
    queryWikidataFacts(wikiSearchQuery, 3),
    isTechQuery ? queryHackerNewsTech(precisionQuery, 4) : Promise.resolve([]),
    isDevApiQuery ? queryStackOverflowApi(precisionQuery, 3) : Promise.resolve([]),
    ...subBingNewsPromises,
    ...subDdgPromises,
  ]);

  const geminiVal = geminiRes.status === 'fulfilled' ? geminiRes.value : null;
  const groqVal = groqRes.status === 'fulfilled' ? groqRes.value : null;
  const tavilyVal = tavilyRes.status === 'fulfilled' ? tavilyRes.value : null;
  const braveItems = braveRes.status === 'fulfilled' ? braveRes.value : [];
  const subBingCount = subBingNewsPromises.length;
  const subNewsItems: SearchResult[] = [];
  const subDdgItems: SearchResult[] = [];
  for (let i = 0; i < subSettled.length; i++) {
    const s = subSettled[i];
    if (s.status === 'fulfilled' && Array.isArray(s.value)) {
      if (i < subBingCount) subNewsItems.push(...s.value);
      else subDdgItems.push(...s.value);
    }
  }
  const ddgItems = [
    ...(ddgRes.status === 'fulfilled' ? ddgRes.value : []),
    ...subDdgItems,
    ...(ddgInstantRes.status === 'fulfilled' ? ddgInstantRes.value : []),
  ];
  const newsItems = [
    ...(bnewsRes.status === 'fulfilled' ? bnewsRes.value : []),
    ...subNewsItems,
    ...(gnewsRes.status === 'fulfilled' ? gnewsRes.value : []),
  ];
  const wikiItems = [
    ...(wikiRes.status === 'fulfilled' ? wikiRes.value : []),
    ...(wikidataRes.status === 'fulfilled' ? wikidataRes.value : []),
  ];
  const techItems = [
    ...(hnRes.status === 'fulfilled' ? hnRes.value : []),
    ...(soRes.status === 'fulfilled' ? soRes.value : []),
  ];

  const deduped: SearchResult[] = [];
  const seenUrls = new Set<string>();

  for (const item of [
    ...(geminiVal?.results || []),
    ...(tavilyVal?.results || []),
    ...(groqVal?.results || []),
    ...braveItems,
    ...ddgItems,
    ...techItems,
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

  // Filter out off-topic / social-spam results BEFORE ranking so garbage never enters the prompt
  const relevantResults = filterRelevantSearchResults(deduped, queryTerms);
  relevantResults.sort(
    (a, b) =>
      scoreSourceAuthority(b, false, queryTerms, { wantsFresh, explicitYear }) -
      scoreSourceAuthority(a, false, queryTerms, { wantsFresh, explicitYear })
  );
  const topSources = relevantResults.slice(0, Math.max(limit, reformulated.isExamDateQuery ? 9 : 7));

  const groundedSummary =
    [geminiVal?.summary, tavilyVal?.summary, groqVal?.summary]
      .filter(Boolean)
      .join('\n\n') || undefined;

  // Read actual full webpage text (including tables & paragraphs) whenever we don't have a verified
  // grounded summary AND fewer than 2 top sources already contain real extracted body text.
  // (Never treat RSS "Source: ... · Published: ..." clickbait headlines as rich extracted content!)
  const alreadyExtractedCount = topSources
    .slice(0, 4)
    .filter((s) => Boolean(s.extractedContent && s.extractedContent.length >= 240)).length;
  const needsPageReads = topSources.length > 0 && !groundedSummary && alreadyExtractedCount < 2;

  let finalSources = topSources;
  let pagesReadCount = 0;
  if (needsPageReads) {
    options.onProgress?.('Reading & verifying top sources...');
    const readRes = await enrichTopSourcesWithPageReads(topSources, 3, 3200);
    finalSources = readRes.enriched;
    pagesReadCount = readRes.pagesReadCount;
  }

  if (finalSources.length > 0 || groundedSummary) {
    const out: WebSearchResponse = {
      results: finalSources,
      available: true,
      providerUsed: geminiVal
        ? 'google-search'
        : groqVal
        ? 'groq-browser'
        : tavilyVal || braveItems.length > 0 || ddgItems.length > 0 || techItems.length > 0 || subNewsItems.length > 0
        ? 'multi'
        : newsItems.length > 0
        ? 'bing-news'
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
