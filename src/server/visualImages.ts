import type { VisualReferenceImage } from '../types/chat.ts';
import type { QueryUnderstandingResult } from './queryUnderstanding.ts';
import { decodeHtmlEntities, getHostname, isSafePublicHttpUrl } from './search.ts';

interface VisualSearchCacheEntry {
  expiresAt: number;
  images: VisualReferenceImage[];
}

const VISUAL_CACHE_TTL_MS = 10 * 60 * 1000;
const VISUAL_CACHE_MAX = 80;
const visualCache = new Map<string, VisualSearchCacheEntry>();

function getCachedVisuals(key: string): VisualReferenceImage[] | null {
  const hit = visualCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    visualCache.delete(key);
    return null;
  }
  return hit.images;
}

function setCachedVisuals(key: string, images: VisualReferenceImage[]): void {
  if (images.length === 0) return;
  if (visualCache.size >= VISUAL_CACHE_MAX) {
    const oldest = visualCache.keys().next().value;
    if (oldest) visualCache.delete(oldest);
  }
  visualCache.set(key, { expiresAt: Date.now() + VISUAL_CACHE_TTL_MS, images });
}

const CASUAL_OR_NON_VISUAL_RE =
  /^(?:hi+|hello+|hey+|hii+|namaste|thanks?|thank\s*you|ok|okay|thik\s*hai|bye+|good\s*(?:morning|afternoon|evening|night)|kaise\s*ho|how\s*are\s*you|who\s*are\s*you|tum\s*kaun\s*ho)[\s?!.,]*$/i;

const NON_VISUAL_TASK_RE =
  /\b(translate|grammar|proofread|paraphrase|write\s+(?:a|an)\s+(?:email|letter|application|essay|poem|story|shayari|joke|bio|caption|speech|resume|cover\s*letter)|ek\s+(?:joke|shayari|kahani|kavita|letter|email)|voter\s*(?:list|roll|id)|matdata\s*suchi|my\s*name|mera\s*naam|remember\s*that|yaad\s*rakhna)\b/i;

const EXPLICIT_IMAGE_OR_DIAGRAM_REQUEST_RE =
  /\b(diagram|diagrams|labeled\s*diagram|schematic|flowchart|circuit\s+diagram|ray\s+diagram|block\s+diagram|show\s+(?:me\s+)?(?:a\s+|an\s+|the\s+)?(?:image|images|photo|photos|picture|pictures|diagram|diagrams|map|chart|visuals?)|with\s+(?:image|images|photo|photos|picture|pictures|diagram|diagrams|visuals?)|(?:image|images|photo|photos|picture|pictures|pic|pics|map|chart|diagram|visuals?)\s*(?:dikhao|dikha\s*do|bhejo|batao|ke\s*sath|saath|bhi|use\s*karo|chahiye|de\s*do)|visual\s*(?:explanation|reference|dikhao)|tasveer|chitra|चित्र|तस्वीर|फोटो\s*दिखाओ|डायग्राम)\b/i;

const VISUAL_CONCEPT_TOPIC_RE =
  /\b(explain|samjhao|samjha\s*do|batao|bataiye|what\s+is|what\s+are|how\s+does|how\s+do|kaise\s+kaam\s+karta|kya\s+hota\s+hai|kya\s+hai|working\s+of|mechanism\s+of|principle\s+of|parts\s+of|types\s+of|difference\s+between|structure|chapter|physics|chemistry|biology|science|atom|atoms|bohr|rutherford|nucleus|nuclei|electron|proton|neutron|spectrum|orbit|orbital|optics|lens|mirror|prism|refraction|reflection|diffraction|interference|wave|electromagnetic|induction|transformer|generator|motor|capacitor|resistor|diode|transistor|semiconductor|p-n\s*junction|circuit|gravitation|satellite|pendulum|thermodynamics|carnot|engine|heart|brain|kidney|lungs|liver|eye|ear|neuron|cell|mitosis|meiosis|dna|rna|photosynthesis|respiration|digestion|digestive|nervous\s*system|circulatory|skeleton|flower|pollination|chloroplast|mitochondria|ecosystem|food\s*chain|water\s*cycle|carbon\s*cycle|nitrogen\s*cycle|volcano|earthquake|tectonic|solar\s*system|planet|galaxy|black\s*hole|eclipse|moon\s*phases|atmosphere|monsoon|himalaya|river|monument|taj\s*mahal|pyramid|fort|temple|architecture|bridge|rocket|isro|chandrayaan|aircraft|jet\s*engine|battery|solar\s*panel|cpu|gpu|osi\s*model|tcp|neural\s*network|binary\s*tree|periodic\s*table|hybridization|benzene|covalent|ionic\s*bond|electrolysis|galvanic\s*cell)\b|समझाओ|कैसे\s*काम\s*करता|क्या\s*होता\s*है|संरचना|परमाणु|प्रकाश\s*संश्लेषण|हृदय|सौर\s*मंडल/i;

const SCIENCE_DIAGRAM_TOPIC_RE =
  /\b(physics|chemistry|biology|science|atom|atoms|bohr|rutherford|nuclei|nucleus|spectrum|optics|lens|mirror|prism|wave|electromagnetic|induction|transformer|generator|motor|capacitor|diode|transistor|semiconductor|circuit|thermodynamics|heart|brain|kidney|lungs|eye|ear|neuron|cell|mitosis|meiosis|dna|rna|photosynthesis|respiration|digestion|nervous|circulatory|chloroplast|mitochondria|water\s*cycle|carbon\s*cycle|nitrogen\s*cycle|solar\s*system|eclipse|tectonic|volcano|osi\s*model|neural\s*network|binary\s*tree|hybridization|electrolysis|galvanic|chapter)\b/i;

const BLOCKED_IMAGE_DOMAINS_RE =
  /(?:^|\.)(shutterstock\.com|istockphoto\.com|dreamstime\.com|123rf\.com|alamy\.com|gettyimages\.com|vecteezy\.com|freepik\.com|pinterest\.[a-z.]+|pinimg\.com|youtube\.com|youtu\.be|ytimg\.com|tiktok\.com|facebook\.com|fbcdn\.net|instagram\.com|cdninstagram\.com|twitter\.com|twimg\.com|reddit\.com|quora\.com|slidesharecdn\.com|scribd\.com|amazon\.[a-z.]+|flipkart\.com|ebay\.[a-z.]+|aliexpress\.com|etsy\.com|stock\.adobe\.com|depositphotos\.com|bigstockphoto\.com|canstockphoto\.com|clipartkey\.com|pngitem\.com|kindpng\.com|vhv\.rs|favpng\.com|cleanpng\.com)$/i;

const PREFERRED_EDU_DOMAINS_RE =
  /(?:^|\.)(wikimedia\.org|wikipedia\.org|britannica\.com|ncert\.nic\.in|khanacademy\.org|byjus\.com|toppr\.com|vedantu\.com|geeksforgeeks\.org|nasa\.gov|isro\.gov\.in|esa\.int|libretexts\.org|hyperphysics\.phy-astr\.gsu\.edu|physicsclassroom\.com|chemistrylearner\.com|biologydictionary\.net|sciencedirect\.com|nature\.com|nationalgeographic\.com|clevelandclinic\.org|mayoclinic\.org|bbc\.co\.uk|bbc\.com|openstax\.org|study\.com|thoughtco\.com|cuemath\.com|shaalaa\.com|learncbse\.in|geeksforgeeks\.org)$/i;

const QUERY_FILLER_RE =
  /\b(please|plz|pls|mujhe|mujhko|yaar|bhai|bro|nova|explain|samjhao|samjha\s*do|samjhaye|batao|bataiye|batana|dikhao|dikha\s*do|in\s*hindi|hindi\s*me|hindi\s*mein|hinglish\s*me|in\s*english|detail\s*me|details?\s*me|full\s*detail|poora|pura|achhe\s*se|ache\s*se|acche\s*se|with\s*example|with\s*examples|with\s*diagram|with\s*images?|kya\s*hai|kya\s*hota\s*hai|kaise\s*kaam\s*karta\s*hai|kaise\s*hota\s*hai|ke\s*bare\s*me|ke\s*baare\s*mein|what\s*is|what\s*are|how\s*does|how\s*do|class\s*\d{1,2}|ncert|cbse|board|chapter\s*\d{1,2})\b|समझाओ|बताओ|बताइए|दिखाओ|क्या\s*होता\s*है|कैसे\s*काम\s*करता\s*है|हिंदी\s*में|विस्तार\s*से/gi;

// Enrich well-known NCERT chapter titles with specific diagram search phrases
const CHAPTER_DIAGRAM_BOOST: Record<string, string[]> = {
  atoms: ['Bohr atomic model energy levels diagram', 'Rutherford alpha particle scattering experiment diagram'],
  nuclei: ['nuclear binding energy per nucleon curve diagram', 'nuclear fission chain reaction diagram'],
  'ray optics and optical instruments': ['compound microscope ray diagram', 'refraction through glass prism ray diagram'],
  'wave optics': ['Young double slit experiment interference diagram', 'single slit diffraction pattern diagram'],
  'electromagnetic induction': ['Faraday electromagnetic induction coil magnet diagram', 'AC generator working principle diagram'],
  'alternating current': ['LCR series circuit phasor diagram', 'step up step down transformer diagram'],
  'semiconductor electronics: materials, devices and simple circuits': ['p-n junction diode depletion region diagram', 'full wave bridge rectifier circuit diagram'],
  'dual nature of radiation and matter': ['photoelectric effect experimental setup diagram'],
  'electric charges and fields': ['electric field lines dipole diagram', 'Gauss law spherical shell diagram'],
  'moving charges and magnetism': ['moving coil galvanometer labeled diagram', 'magnetic field solenoid diagram'],
  'structure of atom': ['Bohr model hydrogen atom spectrum diagram', 'atomic orbitals s p d shapes diagram'],
  'chemical bonding and molecular structure': ['VSEPR molecular geometry shapes diagram', 'sp3 sp2 sp hybridization orbitals diagram'],
  'life processes': ['human heart anatomy labeled diagram', 'photosynthesis chloroplast diagram'],
  'the human eye and the colourful world': ['human eye anatomy labeled diagram', 'dispersion of white light through prism diagram'],
  'light – reflection and refraction': ['concave mirror ray diagram', 'convex lens ray diagram'],
  'human reproduction': ['human embryonic development diagram'],
  'molecular basis of inheritance': ['DNA double helix structure diagram', 'DNA replication fork diagram'],
};

const AUTO_HIGH_VISUAL_TOPIC_RE =
  /\b(anatomy|human\s+(?:heart|brain|eye|ear|kidney|lungs|skeleton|digestive|nervous|circulatory)|photosynthesis|mitosis|meiosis|dna\s+(?:structure|double\s*helix)|bohr\s*(?:model|atom)|rutherford\s*(?:model|experiment)|ray\s+diagram|prism\s+refraction|convex\s+lens|concave\s+mirror|solar\s+system|water\s+cycle|carbon\s+cycle|nitrogen\s+cycle|volcano\s+structure|tectonic\s+plates|p-n\s*junction|carnot\s+engine|ac\s+generator|transformer\s+working|moving\s+coil\s+galvanometer|compound\s+microscope)\b/i;

export interface VisualSearchIntent {
  mode: 'explicit' | 'auto' | 'none';
  maxImages: number;
  minScore: number;
}

export function resolveVisualSearchIntent(
  userQuery: string,
  understanding: QueryUnderstandingResult,
  options: {
    isVoiceMode?: boolean;
    isShopping?: boolean;
    isCoding?: boolean;
    isImageGen?: boolean;
    isPureMathEquation?: boolean;
  } = {}
): VisualSearchIntent {
  const q = String(userQuery || '').trim();
  if (!q || q.length < 4) return { mode: 'none', maxImages: 0, minScore: 0 };
  if (options.isVoiceMode || options.isShopping || options.isImageGen) {
    return { mode: 'none', maxImages: 0, minScore: 0 };
  }
  if (CASUAL_OR_NON_VISUAL_RE.test(q) || NON_VISUAL_TASK_RE.test(q)) {
    return { mode: 'none', maxImages: 0, minScore: 0 };
  }

  // 1. User explicitly asked to see visuals/photos/diagrams -> search web and return up to 3 clean results
  if (EXPLICIT_IMAGE_OR_DIAGRAM_REQUEST_RE.test(q)) {
    return { mode: 'explicit', maxImages: 3, minScore: 18 };
  }

  // 2. Automatic visual aid ONLY for strongly visual scientific/anatomical/geographic concepts -> strictly 1-2 top picks
  if (
    !options.isCoding &&
    !options.isPureMathEquation &&
    (AUTO_HIGH_VISUAL_TOPIC_RE.test(q) || Boolean(understanding.academic.verifiedChapterTitle))
  ) {
    return { mode: 'auto', maxImages: 2, minScore: 44 };
  }

  return { mode: 'none', maxImages: 0, minScore: 0 };
}

export function shouldFetchVisualImages(
  userQuery: string,
  understanding: QueryUnderstandingResult,
  options: {
    isVoiceMode?: boolean;
    isShopping?: boolean;
    isCoding?: boolean;
    isImageGen?: boolean;
    isPureMathEquation?: boolean;
  } = {}
): boolean {
  return resolveVisualSearchIntent(userQuery, understanding, options).mode !== 'none';
}

export function buildVisualSearchQueries(
  userQuery: string,
  understanding: QueryUnderstandingResult
): string[] {
  const queries: string[] = [];

  // 1. Verified textbook chapter gets super-precise scientific diagram queries
  if (understanding.academic.verifiedChapterTitle) {
    const chapterKey = understanding.academic.verifiedChapterTitle.toLowerCase().trim();
    const boosted = CHAPTER_DIAGRAM_BOOST[chapterKey];
    if (boosted && boosted.length > 0) {
      queries.push(...boosted);
    } else {
      const subj = understanding.academic.subject || '';
      queries.push(`${understanding.academic.verifiedChapterTitle} ${subj} labeled diagram`.trim());
      queries.push(`${understanding.academic.verifiedChapterTitle} ${subj} concept illustration`.trim());
    }
    return queries.slice(0, 2);
  }

  // 2. Follow-up question with resolved topic context
  const baseTopic =
    understanding.isFollowUp && understanding.resolvedContextTopic
      ? `${understanding.resolvedContextTopic} ${userQuery}`
      : userQuery;

  const cleaned = baseTopic
    .replace(/[?!.,;:()[\]{}"'`]+/g, ' ')
    .replace(QUERY_FILLER_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const coreTopic = cleaned.length >= 3 ? cleaned.slice(0, 90) : userQuery.slice(0, 80).trim();
  if (!coreTopic) return [];

  const isScienceOrTech =
    SCIENCE_DIAGRAM_TOPIC_RE.test(baseTopic) ||
    EXPLICIT_IMAGE_OR_DIAGRAM_REQUEST_RE.test(userQuery) ||
    understanding.intent === 'educational';

  if (isScienceOrTech) {
    queries.push(/\bdiagram\b/i.test(coreTopic) ? coreTopic : `${coreTopic} labeled diagram`);
    queries.push(`${coreTopic} diagram explanation`);
  } else {
    queries.push(coreTopic);
  }

  return Array.from(new Set(queries)).slice(0, 2);
}

interface RawWebImageHit {
  title: string;
  imageUrl: string;
  thumbnailUrl?: string;
  sourceUrl: string;
  sourceName: string;
  width?: number;
  height?: number;
  provider: 'google' | 'bing' | 'wikimedia' | 'wikipedia';
}

function isUsableImageUrl(url: string): boolean {
  if (!isSafePublicHttpUrl(url)) return false;
  const lower = url.toLowerCase();
  if (lower.startsWith('data:') || lower.includes('encrypted-tbn') && lower.includes('favicon')) return false;
  if (/\.(?:ico|gif|tif|tiff|bmp|webp\?.*width=16)(?:$|\?)/i.test(lower)) return false;
  if (/favicon|sprite|logo[-_]|icon[-_]|avatar|badge|placeholder|blank\.(?:png|jpg|gif)|1x1/i.test(lower)) {
    return false;
  }
  const host = getHostname(url);
  if (BLOCKED_IMAGE_DOMAINS_RE.test(host)) return false;
  return true;
}

function scoreImageHit(hit: RawWebImageHit, queryTokens: string[]): number {
  let score = 0;
  const srcHost = getHostname(hit.sourceUrl);
  const imgHost = getHostname(hit.imageUrl);

  if (BLOCKED_IMAGE_DOMAINS_RE.test(srcHost) || BLOCKED_IMAGE_DOMAINS_RE.test(imgHost)) {
    return -100;
  }

  if (PREFERRED_EDU_DOMAINS_RE.test(srcHost) || PREFERRED_EDU_DOMAINS_RE.test(imgHost)) {
    score += 36;
  }
  if (hit.provider === 'wikimedia' || hit.provider === 'wikipedia') {
    score += 24;
  } else if (hit.provider === 'google') {
    score += 18;
  } else if (hit.provider === 'bing') {
    score += 16;
  }

  const haystack = `${hit.title} ${hit.sourceUrl} ${hit.imageUrl}`.toLowerCase();
  let matched = 0;
  for (const tok of queryTokens) {
    if (tok.length >= 3 && haystack.includes(tok)) {
      matched++;
    }
  }
  score += Math.min(matched * 10, 40);

  if (/\b(diagram|model|structure|anatomy|experiment|spectrum|cycle|circuit|labeled|schematic|chart)\b/i.test(haystack)) {
    score += 14;
  }
  if (/\.(?:png|jpg|jpeg|webp|svg)(?:$|\?)/i.test(hit.imageUrl)) {
    score += 12;
  } else if (/\/question-sets\//i.test(hit.imageUrl)) {
    score -= 35;
  }
  // Prefer English/Hindi labeled scientific diagrams over unrelated foreign-language Wikimedia variants (az, fa, ru, etc.)
  if (/(?:[-_ ](?:en|eng|hi|hindi)(?:\.[a-z0-9]+|$))/i.test(hit.imageUrl) || /\b(?:en|english|hindi)\b/i.test(hit.title)) {
    score += 16;
  }
  if (/(?:[-_ ](?:az|fa|ar|ru|zh|ja|ko|de|fr|es|pt|pl|uk|tr|it|nl|sv|cs|hu|vi|th|id|he|el|bg|sr|ro|ca|fi|da|no|sk|sl|hr|ka|hy|kk|uz)(?:\.[a-z0-9]+|\b))/i.test(`${hit.title} ${hit.imageUrl}`)) {
    score -= 45;
  }
  if (hit.width && hit.height) {
    if (hit.width >= 350 && hit.height >= 220) score += 10;
    if (hit.width < 180 || hit.height < 140) score -= 30;
    const ratio = hit.width / Math.max(1, hit.height);
    if (ratio > 3.2 || ratio < 0.35) score -= 18; // avoid skinny banners
  }
  if (/cover|book|pdf|youtube|thumbnail|meme|wallpaper|question[-_ ]paper/i.test(haystack)) {
    score -= 22;
  }

  return score;
}

/**
 * Queries Bing Images HTML metadata (`m="{...}"`) for clean, full-resolution educational images & diagrams.
 */
async function queryBingEducationalImages(query: string, limit = 8): Promise<RawWebImageHit[]> {
  const url = `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&form=HDRSC2&mkt=en-IN&safeSearch=Strict`;
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-IN,en;q=0.9',
    },
    signal: AbortSignal.timeout(2400),
  });
  if (!res.ok) return [];
  const html = await res.text();
  const matches = [...html.matchAll(/m="(\{&quot;[^"<]+\})"/g)];

  const hits: RawWebImageHit[] = [];
  for (const m of matches) {
    try {
      const jsonStr = m[1]
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&#39;/g, "'");
      const obj = JSON.parse(jsonStr);
      const purl = typeof obj?.purl === 'string' ? obj.purl.trim() : '';
      const murl = typeof obj?.murl === 'string' ? obj.murl.trim() : '';
      const turl = typeof obj?.turl === 'string' ? obj.turl.trim() : undefined;
      const title = decodeHtmlEntities(String(obj?.t || obj?.desc || query))
        .replace(/\\+\[|\\+\]|\\+[a-zA-Z]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140);

      if (!murl || !isUsableImageUrl(murl)) continue;
      if (purl && (!isSafePublicHttpUrl(purl) || BLOCKED_IMAGE_DOMAINS_RE.test(getHostname(purl)))) continue;

      const sourceUrl = purl || murl;
      hits.push({
        title: title || query,
        imageUrl: murl,
        thumbnailUrl: turl && isSafePublicHttpUrl(turl) ? turl : undefined,
        sourceUrl,
        sourceName: getHostname(sourceUrl) || 'Web',
        provider: 'bing',
      });
      if (hits.length >= limit) break;
    } catch {
      // Skip malformed item
    }
  }
  return hits;
}

/**
 * Queries Google Images lightweight search page for direct educational image URLs when reachable.
 */
async function queryGoogleImagesLite(query: string, limit = 6): Promise<RawWebImageHit[]> {
  const url = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(query)}&hl=en&gl=in&safe=active`;
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'en-IN,en;q=0.9',
    },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return [];
  const html = await res.text();

  const hits: RawWebImageHit[] = [];
  const seen = new Set<string>();

  // Extract direct image URLs embedded in Google Images script/data payloads
  const imgUrlRegex = /"(https?:\/\/[^"\\\s]{12,420}\.(?:png|jpg|jpeg|webp)(?:\?[^"\\\s]{0,120})?)"/gi;
  let match: RegExpExecArray | null;
  while ((match = imgUrlRegex.exec(html)) !== null) {
    const rawUrl = match[1]
      .replace(/\\u003d/gi, '=')
      .replace(/\\u0026/gi, '&')
      .replace(/\\\//g, '/');
    if (seen.has(rawUrl)) continue;
    if (/gstatic\.com|googleusercontent\.com|google\.com\/images/i.test(rawUrl)) continue;
    if (!isUsableImageUrl(rawUrl)) continue;
    seen.add(rawUrl);

    const host = getHostname(rawUrl);
    hits.push({
      title: query.replace(/\blabeled\s*diagram\b/i, 'Diagram').trim(),
      imageUrl: rawUrl,
      sourceUrl: `https://${host}`,
      sourceName: host || 'Google Images',
      provider: 'google',
    });
    if (hits.length >= limit) break;
  }

  return hits;
}

/**
 * Queries Wikimedia Commons official MediaWiki API for high-res, watermark-free scientific diagrams & photos.
 */
async function queryWikimediaDiagrams(query: string, limit = 6): Promise<RawWebImageHit[]> {
  const cleanQ = query.replace(/\bexplanation\b/gi, '').trim();
  const apiUrl =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
    `&gsrsearch=${encodeURIComponent(cleanQ)}&gsrlimit=${limit}&prop=imageinfo` +
    `&iiprop=url|mime|size&iiurlwidth=860&format=json&origin=*`;

  const res = await fetch(apiUrl, {
    headers: {
      'User-Agent': 'NOVA-AI-Educational-Assistant/2.0 (https://nova.local)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(2400),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as any;
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];

  const hits: RawWebImageHit[] = [];
  for (const page of pages as any[]) {
    const info = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
    if (!info) continue;
    const mime = String(info.mime || '').toLowerCase();
    if (!/^(image\/png|image\/jpeg|image\/webp|image\/svg\+xml)$/.test(mime)) continue;

    // Prefer rendered PNG thumb (860px) for SVGs & huge files so Android/browsers render instantaneously
    const imgUrl = String(info.thumburl || info.url || '').trim();
    const pageUrl = String(info.descriptionurl || imgUrl).trim();
    if (!imgUrl || !isUsableImageUrl(imgUrl)) continue;

    const rawTitle = String(page.title || '')
      .replace(/^File:/i, '')
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();

    hits.push({
      title: rawTitle.slice(0, 120) || cleanQ,
      imageUrl: imgUrl,
      thumbnailUrl: typeof info.thumburl === 'string' ? info.thumburl : undefined,
      sourceUrl: isSafePublicHttpUrl(pageUrl) ? pageUrl : imgUrl,
      sourceName: 'Wikimedia Commons',
      width: typeof info.thumbwidth === 'number' ? info.thumbwidth : info.width,
      height: typeof info.thumbheight === 'number' ? info.thumbheight : info.height,
      provider: 'wikimedia',
    });
  }
  return hits;
}

/**
 * Queries English Wikipedia pageimages API for the primary encyclopedia diagram/photo of the topic.
 */
async function queryWikipediaLeadImages(query: string, limit = 4): Promise<RawWebImageHit[]> {
  const cleanQ = query.replace(/\b(labeled|diagram|explanation|concept|illustration)\b/gi, '').trim();
  if (!cleanQ) return [];
  const apiUrl =
    `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(cleanQ)}` +
    `&gsrlimit=${limit}&prop=pageimages|info&piprop=thumbnail&pithumbsize=800&inprop=url&format=json&origin=*`;

  const res = await fetch(apiUrl, {
    headers: {
      'User-Agent': 'NOVA-AI-Educational-Assistant/2.0 (https://nova.local)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(2200),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as any;
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];

  const hits: RawWebImageHit[] = [];
  for (const page of pages as any[]) {
    const thumb = page?.thumbnail;
    const imgUrl = typeof thumb?.source === 'string' ? thumb.source.trim() : '';
    const pageUrl = typeof page?.fullurl === 'string' ? page.fullurl.trim() : '';
    if (!imgUrl || !isUsableImageUrl(imgUrl)) continue;
    hits.push({
      title: String(page?.title || cleanQ).slice(0, 120),
      imageUrl: imgUrl,
      thumbnailUrl: imgUrl,
      sourceUrl: isSafePublicHttpUrl(pageUrl) ? pageUrl : imgUrl,
      sourceName: 'Wikipedia',
      width: thumb?.width,
      height: thumb?.height,
      provider: 'wikipedia',
    });
  }
  return hits;
}

/**
 * Fetches 2–4 clean, verified educational diagrams / web reference images in parallel
 * across Google Images, Bing Images, Wikimedia Commons, and Wikipedia.
 */
export async function fetchEducationalWebImages(
  userQuery: string,
  understanding: QueryUnderstandingResult,
  maxImages = 2,
  minScore = 18
): Promise<VisualReferenceImage[]> {
  const queries = buildVisualSearchQueries(userQuery, understanding);
  if (queries.length === 0) return [];

  const cacheKey = `${queries[0]}::${maxImages}::${minScore}`.toLowerCase();
  const cached = getCachedVisuals(cacheKey);
  if (cached) return cached;

  const primaryQuery = queries[0];

  // Lean 3-way parallel search (Wikimedia + Bing + Wikipedia) for fast response latency
  const tasks: Array<Promise<RawWebImageHit[]>> = [
    queryWikimediaDiagrams(primaryQuery, 5).catch(() => []),
    queryBingEducationalImages(primaryQuery, 6).catch(() => []),
    queryWikipediaLeadImages(primaryQuery, 3).catch(() => []),
  ];

  const batches = await Promise.all(tasks);
  const allHits = batches.flat();
  if (allHits.length === 0) return [];

  const queryTokens = queries
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !['the', 'and', 'for', 'with', 'labeled', 'diagram', 'explanation'].includes(t));

  // Deduplicate by normalized image URL and filter strictly by quality threshold
  const seenImg = new Set<string>();
  const scored: Array<{ hit: RawWebImageHit; score: number }> = [];

  for (const hit of allHits) {
    const normImg = hit.imageUrl.split('?')[0].toLowerCase();
    if (seenImg.has(normImg)) continue;
    const score = scoreImageHit(hit, queryTokens);
    if (score < minScore) continue;
    seenImg.add(normImg);
    scored.push({ hit, score });
  }

  scored.sort((a, b) => b.score - a.score);

  const chosen: VisualReferenceImage[] = [];
  const seenTitleKeys = new Set<string>();

  for (const item of scored) {
    const titleKey = item.hit.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 28);
    if (titleKey && seenTitleKeys.has(titleKey)) continue;
    if (titleKey) seenTitleKeys.add(titleKey);

    chosen.push({
      id: `vimg-${chosen.length + 1}-${Date.now().toString(36)}`,
      title: item.hit.title,
      imageUrl: item.hit.imageUrl,
      thumbnailUrl: item.hit.thumbnailUrl,
      sourceUrl: item.hit.sourceUrl,
      sourceName: item.hit.sourceName,
    });
    if (chosen.length >= maxImages) break;
  }

  setCachedVisuals(cacheKey, chosen);
  return chosen;
}
