/**
 * NOVA AI — Intelligence & Response Engine 2.0
 * Advanced Intent, Context, Curriculum & Topic Understanding Engine.
 *
 * Pure deterministic, zero-extra-LLM-call analyzer supporting English, Hindi, and Hinglish:
 * - Resolves exact NCERT Class 9–12 chapters so NOVA NEVER confuses chapters (e.g. Class 12 Physics Ch 12 = Atoms).
 * - Flags non-NCERT / state-board / unmapped chapters for live web syllabus verification.
 * - Resolves conversational follow-ups ("Neutron kisne discover kiya?" -> Atoms) using recent chat history.
 * - Detects genuine ambiguity and asks 1 short clarification only when truly needed.
 * - Extracts voter list / electoral roll & government portal parameters (state, district, block, village, year).
 * - Builds tailored Complete Answer Engine directives and clean conversation topic titles.
 */

export type QueryIntentCategory =
  | 'educational'
  | 'voter_electoral'
  | 'government_info'
  | 'deep_research'
  | 'realtime_fact'
  | 'comparison'
  | 'practical_task'
  | 'coding'
  | 'math_science'
  | 'shopping'
  | 'news'
  | 'casual';

export interface AcademicContext {
  classLevel: string | null;
  board: string | null;
  subject: string | null;
  chapterNumber: number | null;
  verifiedChapterTitle: string | null;
  needsSyllabusVerification: boolean;
  syllabusSearchQuery: string | null;
}

export interface VoterElectoralContext {
  isVoterList: boolean;
  state: string | null;
  district: string | null;
  block: string | null;
  village: string | null;
  year: string | null;
  officialQueries: string[];
  officialPortals: Array<{ name: string; url: string }>;
}

export interface QueryUnderstandingResult {
  intent: QueryIntentCategory;
  detectedScript: 'hindi' | 'hinglish' | 'english';
  academic: AcademicContext;
  voter: VoterElectoralContext;
  isGovernmentInfo: boolean;
  isLatestTechOrAI: boolean;
  isScientificResearch: boolean;
  isDetailedComparison: boolean;
  isPracticalMultiStep: boolean;
  shouldAutoDeepResearch: boolean;
  autoDeepResearchReason: string | null;
  isFollowUp: boolean;
  resolvedContextTopic: string | null;
  needsClarification: boolean;
  clarificationHint: string | null;
  suggestedTopicTitle: string | null;
}

// ============================================================================
// VERIFIED NCERT CURRICULUM CHAPTER MAP (Official NCERT Textbooks)
// ============================================================================
const NCERT_CHAPTER_MAP: Record<string, Record<number, string>> = {
  '12:physics': {
    1: 'Electric Charges and Fields',
    2: 'Electrostatic Potential and Capacitance',
    3: 'Current Electricity',
    4: 'Moving Charges and Magnetism',
    5: 'Magnetism and Matter',
    6: 'Electromagnetic Induction',
    7: 'Alternating Current',
    8: 'Electromagnetic Waves',
    9: 'Ray Optics and Optical Instruments',
    10: 'Wave Optics',
    11: 'Dual Nature of Radiation and Matter',
    12: 'Atoms',
    13: 'Nuclei',
    14: 'Semiconductor Electronics: Materials, Devices and Simple Circuits',
  },
  '11:physics': {
    1: 'Units and Measurements',
    2: 'Motion in a Straight Line',
    3: 'Motion in a Plane',
    4: 'Laws of Motion',
    5: 'Work, Energy and Power',
    6: 'System of Particles and Rotational Motion',
    7: 'Gravitation',
    8: 'Mechanical Properties of Solids',
    9: 'Mechanical Properties of Fluids',
    10: 'Thermal Properties of Matter',
    11: 'Thermodynamics',
    12: 'Kinetic Theory',
    13: 'Oscillations',
    14: 'Waves',
  },
  '12:chemistry': {
    1: 'Solutions',
    2: 'Electrochemistry',
    3: 'Chemical Kinetics',
    4: 'The d- and f-Block Elements',
    5: 'Coordination Compounds',
    6: 'Haloalkanes and Haloarenes',
    7: 'Alcohols, Phenols and Ethers',
    8: 'Aldehydes, Ketones and Carboxylic Acids',
    9: 'Amines',
    10: 'Biomolecules',
  },
  '11:chemistry': {
    1: 'Some Basic Concepts of Chemistry',
    2: 'Structure of Atom',
    3: 'Classification of Elements and Periodicity in Properties',
    4: 'Chemical Bonding and Molecular Structure',
    5: 'Thermodynamics',
    6: 'Equilibrium',
    7: 'Redox Reactions',
    8: 'Organic Chemistry – Some Basic Principles and Techniques',
    9: 'Hydrocarbons',
  },
  '12:biology': {
    1: 'Sexual Reproduction in Flowering Plants',
    2: 'Human Reproduction',
    3: 'Reproductive Health',
    4: 'Principles of Inheritance and Variation',
    5: 'Molecular Basis of Inheritance',
    6: 'Evolution',
    7: 'Human Health and Disease',
    8: 'Microbes in Human Welfare',
    9: 'Biotechnology: Principles and Processes',
    10: 'Biotechnology and its Applications',
    11: 'Organisms and Populations',
    12: 'Ecosystem',
    13: 'Biodiversity and Conservation',
  },
  '12:mathematics': {
    1: 'Relations and Functions',
    2: 'Inverse Trigonometric Functions',
    3: 'Matrices',
    4: 'Determinants',
    5: 'Continuity and Differentiability',
    6: 'Application of Derivatives',
    7: 'Integrals',
    8: 'Application of Integrals',
    9: 'Differential Equations',
    10: 'Vector Algebra',
    11: 'Three Dimensional Geometry',
    12: 'Linear Programming',
    13: 'Probability',
  },
  '11:mathematics': {
    1: 'Sets',
    2: 'Relations and Functions',
    3: 'Trigonometric Functions',
    4: 'Complex Numbers and Quadratic Equations',
    5: 'Linear Inequalities',
    6: 'Permutations and Combinations',
    7: 'Binomial Theorem',
    8: 'Sequences and Series',
    9: 'Straight Lines',
    10: 'Conic Sections',
    11: 'Introduction to Three Dimensional Geometry',
    12: 'Limits and Derivatives',
    13: 'Statistics',
    14: 'Probability',
  },
  '10:science': {
    1: 'Chemical Reactions and Equations',
    2: 'Acids, Bases and Salts',
    3: 'Metals and Non-metals',
    4: 'Carbon and its Compounds',
    5: 'Life Processes',
    6: 'Control and Coordination',
    7: 'How do Organisms Reproduce?',
    8: 'Heredity',
    9: 'Light – Reflection and Refraction',
    10: 'The Human Eye and the Colourful World',
    11: 'Electricity',
    12: 'Magnetic Effects of Electric Current',
    13: 'Our Environment',
  },
  '10:mathematics': {
    1: 'Real Numbers',
    2: 'Polynomials',
    3: 'Pair of Linear Equations in Two Variables',
    4: 'Quadratic Equations',
    5: 'Arithmetic Progressions',
    6: 'Triangles',
    7: 'Coordinate Geometry',
    8: 'Introduction to Trigonometry',
    9: 'Some Applications of Trigonometry',
    10: 'Circles',
    11: 'Areas Related to Circles',
    12: 'Surface Areas and Volumes',
    13: 'Statistics',
    14: 'Probability',
  },
  '9:science': {
    1: 'Matter in Our Surroundings',
    2: 'Is Matter Around Us Pure?',
    3: 'Atoms and Molecules',
    4: 'Structure of the Atom',
    5: 'The Fundamental Unit of Life',
    6: 'Tissues',
    7: 'Motion',
    8: 'Force and Laws of Motion',
    9: 'Gravitation',
    10: 'Work and Energy',
    11: 'Sound',
    12: 'Improvement in Food Resources',
  },
};

// Official Indian State Chief Electoral Officer (CEO) Portals
const STATE_CEO_PORTALS: Record<string, { name: string; url: string; domain: string }> = {
  bihar: { name: 'CEO Bihar Official Portal', url: 'https://ceobihar.nic.in/', domain: 'ceobihar.nic.in' },
  'uttar pradesh': { name: 'CEO Uttar Pradesh Official Portal', url: 'https://ceouttarpradesh.nic.in/', domain: 'ceouttarpradesh.nic.in' },
  up: { name: 'CEO Uttar Pradesh Official Portal', url: 'https://ceouttarpradesh.nic.in/', domain: 'ceouttarpradesh.nic.in' },
  maharashtra: { name: 'CEO Maharashtra Official Portal', url: 'https://ceo.maharashtra.gov.in/', domain: 'ceo.maharashtra.gov.in' },
  delhi: { name: 'CEO Delhi Official Portal', url: 'https://ceodelhi.gov.in/', domain: 'ceodelhi.gov.in' },
  'madhya pradesh': { name: 'CEO Madhya Pradesh Official Portal', url: 'https://ceomadhyapradesh.nic.in/', domain: 'ceomadhyapradesh.nic.in' },
  mp: { name: 'CEO Madhya Pradesh Official Portal', url: 'https://ceomadhyapradesh.nic.in/', domain: 'ceomadhyapradesh.nic.in' },
  rajasthan: { name: 'CEO Rajasthan Official Portal', url: 'https://ceorajasthan.nic.in/', domain: 'ceorajasthan.nic.in' },
  'west bengal': { name: 'CEO West Bengal Official Portal', url: 'https://ceowestbengal.nic.in/', domain: 'ceowestbengal.nic.in' },
  jharkhand: { name: 'CEO Jharkhand Official Portal', url: 'https://ceo.jharkhand.gov.in/', domain: 'ceo.jharkhand.gov.in' },
  gujarat: { name: 'CEO Gujarat Official Portal', url: 'https://ceo.gujarat.gov.in/', domain: 'ceo.gujarat.gov.in' },
  haryana: { name: 'CEO Haryana Official Portal', url: 'https://ceoharyana.gov.in/', domain: 'ceoharyana.gov.in' },
  punjab: { name: 'CEO Punjab Official Portal', url: 'https://ceopunjab.gov.in/', domain: 'ceopunjab.gov.in' },
  karnataka: { name: 'CEO Karnataka Official Portal', url: 'https://ceo.karnataka.gov.in/', domain: 'ceo.karnataka.gov.in' },
  'tamil nadu': { name: 'CEO Tamil Nadu Official Portal', url: 'https://elections.tn.gov.in/', domain: 'elections.tn.gov.in' },
  kerala: { name: 'CEO Kerala Official Portal', url: 'https://www.ceo.kerala.gov.in/', domain: 'ceo.kerala.gov.in' },
  odisha: { name: 'CEO Odisha Official Portal', url: 'https://ceoodisha.nic.in/', domain: 'ceoodisha.nic.in' },
  assam: { name: 'CEO Assam Official Portal', url: 'https://ceoassam.nic.in/', domain: 'ceoassam.nic.in' },
  chhattisgarh: { name: 'CEO Chhattisgarh Official Portal', url: 'https://ceochhattisgarh.nic.in/', domain: 'ceochhattisgarh.nic.in' },
  uttarakhand: { name: 'CEO Uttarakhand Official Portal', url: 'https://ceo.uk.gov.in/', domain: 'ceo.uk.gov.in' },
  telangana: { name: 'CEO Telangana Official Portal', url: 'https://ceotelangana.nic.in/', domain: 'ceotelangana.nic.in' },
  'andhra pradesh': { name: 'CEO Andhra Pradesh Official Portal', url: 'https://ceoandhra.nic.in/', domain: 'ceoandhra.nic.in' },
};

const INDIAN_STATES_RE =
  /\b(bihar|uttar\s*pradesh|maharashtra|madhya\s*pradesh|rajasthan|west\s*bengal|jharkhand|gujarat|haryana|punjab|karnataka|tamil\s*nadu|kerala|odisha|orissa|assam|chhattisgarh|uttarakhand|telangana|andhra\s*pradesh|himachal\s*pradesh|jammu\s*and\s*kashmir|goa|tripura|manipur|meghalaya|nagaland|arunachal\s*pradesh|mizoram|sikkim|delhi|chandigarh|puducherry|ladakh)\b/i;

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const HINGLISH_MARKERS_RE =
  /\b(kya|kaise|kaisa|kaisi|kaun|kon|kab|kaha|kahan|kyu|kyun|kyon|samjhao|samjha|batao|bataiye|batana|karo|karna|chahiye|hai|hain|tha|thi|the|mera|meri|mere|mujhe|aap|tum|hum|mein|me|par|pe|se|ke|ki|ka|aur|ya|lekin|nahi|nahin|mat|bhai|yaar|dost|kisne|kiska|kiski|iska|iski|iske|uske|uska|padhao|sikhao|dikhao|dhundh|khoj|pata|kitna|kitne|kaunsa|konsa)\b/i;

const VOTER_ELECTORAL_RE =
  /\b(voter\s*(?:list|id|roll|card|slip|portal|search|name|status)|electoral\s*(?:roll|list|search|portal)|matdata\s*(?:suchi|soochi|list|pehchan)|epic\s*(?:number|no|card|download)|polling\s*(?:booth|station|part|center)|booth\s*(?:number|list|level)|blo\s*(?:name|number|list)|gram\s*panchayat\s*(?:voter|election|list)|ward\s*(?:voter|list)|ceo\s*(?:bihar|up|maharashtra|delhi|rajasthan|mp|jharkhand)|voters\.eci\.gov\.in|eci\.gov\.in|nvsp|chunav\s*(?:list|ayog|aayog))\b|मतदाता\s*सूची|वोटर\s*लिस्ट|निर्वाचन\s*नामावली|पोलिंग\s*बूथ|चुनाव\s*आयोग/i;

const GOVERNMENT_INFO_RE =
  /\b(government\s*(?:scheme|portal|website|job|vacancy|notification|record|order|rule|guideline|policy|subsidy|pension|scholarship)|sarkari\s*(?:yojana|result|naukri|job|portal|website|scheme|form)|pm\s*(?:kisan|awas|ujjwala|ayushman|mudra|vishwakarma|jan\s*dhan|surya\s*ghar)|ayushman\s*bharat|ration\s*card|aadhaar|aadhar|pan\s*card|passport\s*(?:seva|apply|status)|driving\s*licen[cs]e|parivahan|digilocker|epfo|pf\s*(?:balance|claim|withdrawal)|income\s*tax|gst\s*(?:portal|return|rate|slab)|rti\s*(?:apply|online|act)|bhu\s*naksha|bhulekh|jamabandi|khasra|khatauni|caste\s*certificate|income\s*certificate|domicile\s*certificate|birth\s*certificate|pension\s*(?:list|status|yojana)|scholarship\s*(?:portal|status|form)|upsc|ssc\s*(?:cgl|chsl|gd|mts)|rrb\s*(?:ntpc|group\s*d)|ibps|nda\s*exam|rbi\s*(?:circular|guideline|repo\s*rate)|ministry\s*of|budget\s*202[4-9]|supreme\s*court\s*(?:verdict|judgment|order)|parliament\s*(?:bill|act))\b|सरकारी\s*(?:योजना|नौकरी|पोर्टल|वेबसाइट)|राशन\s*कार्ड|आधार\s*कार्ड|पैन\s*कार्ड|आयुष्मान|पीएम\s*किसान|भूलेख|जमाबंदी|जाति\s*प्रमाण/i;

const LATEST_TECH_AI_RE =
  /\b(latest\s*(?:ai|llm|gpt|gemini|claude|llama|mistral|groq|deepseek|qwen|openai|anthropic|nvidia|gpu|chip|processor|android|ios|iphone|samsung|pixel|tech|technology|framework|release|benchmark)|new\s*(?:ai\s*model|llm|release|update|version)|gpt-?5|gemini\s*(?:2\.5|3|4)|claude\s*(?:3\.7|4)|llama\s*4|deepseek\s*(?:r1|r2|v3|v4)|sora|veo|quantum\s*computing\s*(?:breakthrough|news|202[5-9])|ai\s*(?:trends|agents?|news|breakthroughs?|models?)\s*(?:in\s*)?202[5-9]|state\s+of\s+ai)\b/i;

const SCIENTIFIC_RESEARCH_RE =
  /\b(scientific\s*(?:research|study|paper|evidence|breakthrough|discovery)|clinical\s*trial|peer[- ]reviewed|meta[- ]analysis|research\s*(?:paper|findings|study|evidence)\s+(?:on|about|into)|latest\s*(?:study|research|discovery|findings)\s+(?:on|about)|nasa|isro\s*(?:mission|gaganyaan|chandrayaan|aditya|launch|update)|cern|james\s*webb|jwst|crispr|mrna\s*(?:vaccine|therapy)|nuclear\s*fusion|solid[- ]state\s*batter(?:y|ies)|room[- ]temperature\s*superconductor|climate\s*change\s*(?:report|ipcc|data))\b|वैज्ञानिक\s*(?:शोध|रिसर्च|खोज)/i;

const DETAILED_COMPARISON_RE =
  /\b(compare\s+.+\s+(?:vs\.?|versus|and|with)\s+.+|.+\s+(?:vs\.?|versus)\s+.+\s+(?:which\s+is\s+better|comparison|difference|pros\s+and\s+cons|kaun\s+better|kaunsa\s+achha|detailed|in\s+detail)|detailed\s*comparison|in[- ]depth\s*comparison|difference\s+between\s+.+\s+and\s+.+\s+(?:in\s+detail|with\s+examples|table)|pros\s+and\s+cons\s+of)\b|तुलना\s*(?:करो|कीजिए)|अंतर\s*बताओ/i;

const PRACTICAL_MULTISTEP_RE =
  /\b(how\s+to\s+(?:apply|register|download|check|verify|build|create|start|prepare|crack|plan|file|claim|link|update|renew|get)|step[- ]by[- ]step\s+(?:guide|process|roadmap|plan|tutorial|method)|complete\s*(?:guide|roadmap|plan|process|checklist)|full\s*(?:process|procedure|guide|roadmap)|kaise\s*(?:kare|karein|karna\s*hai|banaye|nikale|check\s*kare|download\s*kare|apply\s*kare|taiyari\s*kare)|roadmap\s*(?:for|to))\b|कैसे\s*(?:करें|बनाएं|निकालें|चेक\s*करें|डाउनलोड\s*करें|अप्लाई\s*करें)/i;

const EXPLICIT_DEEP_RESEARCH_RE =
  /\b(deep\s*research|in[- ]depth\s*(?:research|analysis|report|study|guide)|comprehensive\s*(?:research|report|analysis|comparison|overview)|detailed\s*(?:research|report|analysis|market\s*analysis)|full\s*research|fact[- ]check|investigate|multi[- ]step\s*research)\b|गहराई\s*से\s*रिसर्च|विस्तार\s*से\s*रिसर्च|डिटेल\s*रिपोर्ट/i;

const EDUCATIONAL_QUERY_RE =
  /\b(class\s*(?:[6-9]|1[0-2])|kaksha\s*(?:[6-9]|1[0-2])|chapter\s*\d+|ch\.?\s*\d+|unit\s*\d+|adhyay\s*\d+|lesson\s*\d+|ncert|cbse|icse|isc|up\s*board|bihar\s*board|bseb|rbse|mp\s*board|maharashtra\s*board|state\s*board|jee\s*(?:main|advanced)?|neet|board\s*exam|physics|chemistry|biology|mathematics|maths?|science|history|geography|civics|polity|economics|sociology|accountancy|business\s*studies|explain\s*(?:karo|kijiye|from\s*basics|in\s*detail)?|samjhao|samjha\s*do|padhao|derivation|derive|formula|formulas|numericals?|theorem|law\s+of|principle\s+of|mechanism\s+of|definition\s+of|notes\s+(?:of|for|on)|revision\s*notes|important\s*questions|exam\s*(?:points|important|prep)|mcq|mcqs|quiz|atoms?|nuclei|electromagnetic|thermodynamics|optics|electrostatics|magnetism|gravitation|kinematics|photosynthesis|genetics|mitosis|meiosis|organic\s*chemistry|electrochemistry|chemical\s*kinetics|coordination\s*compounds|biomolecules|neutron|proton|electron|bohr'?s?\s*model|rutherford|thomson|de\s*broglie|heisenberg|schrodinger)\b|कक्षा|अध्याय|पाठ|भौतिकी|रसायन|जीव\s*विज्ञान|गणित|समझाओ|समझाइए|नोट्स|सूत्र|व्युत्पत्ति/i;

const CASUAL_ONLY_RE =
  /^(?:(?:hi+|hello+|hey+|hii+|namaste|namaskar|pranam|yo|bro|bhai|yaar|dost|nova|dear|good\s*(?:morning|afternoon|evening|night)|thanks?|thank\s*you|shukriya|dhanyavaad|ok|okay|thik\s*hai|theek\s*hai|accha|achha|bye+|good\s*bye|see\s*you|kaise\s*ho|kaisi\s*ho|kya\s*haal(?:\s*hai)?|how\s*are\s*you|what'?s\s*up|sup|who\s*are\s*you|tum\s*kaun\s*ho|aap\s*kaun\s*(?:ho|hain)|hanji|haan|ji|hmm+|nice|cool|awesome|great)[\s?!.,]*)+$/i;

const FOLLOWUP_PRONOUN_OR_SHORT_RE =
  /\b(iska|iski|iske|isme|ismein|isse|uska|uski|uske|usme|usmein|yeh|ye|woh|wo|this|that|it|its|these|those|them|above|previous|next|more|again|aur\s*(?:batao|explain|examples?|numericals?|detail|samjhao)|fir\s*se|phir\s*se|dobara|short\s*me|in\s*short|summary\s*do|formula\s*batao|formulas?\s*(?:batao|do|likho)|derivation\s*(?:batao|karo|do)|numericals?\s*(?:karo|karao|do|batao)|examples?\s*(?:do|batao)|applications?\s*(?:batao|do)|exam\s*points|important\s*questions|mcq|quiz|kisne\s*discover\s*kiya|who\s*discovered|kab\s*discover\s*hua|when\s*was\s*it\s*discovered|how\s*does\s*it\s*work|why\s*does\s*it\s*happen|step\s*\d+)\b|इसका|इसकी|इसके|इसमें|उसका|उसकी|और\s*बताओ|फिर\s*से|किसने\s*(?:खोजा|डिस्कवर)/i;

const SUBJECT_NORMALIZER: Array<{ canonical: string; key: string; re: RegExp }> = [
  { canonical: 'Physics', key: 'physics', re: /\b(physics|bhautiki|bhautik\s*vigyan)\b|भौतिकी|भौतिक\s*विज्ञान/i },
  { canonical: 'Chemistry', key: 'chemistry', re: /\b(chemistry|rasayan(?:\s*vigyan)?)\b|रसायन/i },
  { canonical: 'Biology', key: 'biology', re: /\b(biology|bio|jeev\s*vigyan)\b|जीव\s*विज्ञान/i },
  { canonical: 'Mathematics', key: 'mathematics', re: /\b(mathematics|maths?|ganit)\b|गणित/i },
  { canonical: 'Science', key: 'science', re: /\b(science|vigyan)\b|विज्ञान/i },
  { canonical: 'History', key: 'history', re: /\b(history|itihas)\b|इतिहास/i },
  { canonical: 'Geography', key: 'geography', re: /\b(geography|bhugol)\b|भूगोल/i },
  { canonical: 'Economics', key: 'economics', re: /\b(economics|arthshastra)\b|अर्थशास्त्र/i },
  { canonical: 'Political Science', key: 'polity', re: /\b(political\s*science|polity|civics|rajniti)\b|राजनीति/i },
  { canonical: 'English', key: 'english', re: /\b(english(?:\s*literature|\s*grammar)?)\b|अंग्रेजी/i },
  { canonical: 'Hindi', key: 'hindi', re: /\b(hindi(?:\s*literature|\s*grammar|\s*vyakaran)?)\b|हिंदी\s*(?:व्याकरण|साहित्य)/i },
  { canonical: 'Accountancy', key: 'accountancy', re: /\b(accountancy|accounts)\b/i },
  { canonical: 'Computer Science', key: 'computer', re: /\b(computer\s*science|informatics\s*practices)\b/i },
];

function extractBoard(text: string): string | null {
  if (/\b(ncert)\b/i.test(text)) return 'NCERT';
  if (/\b(cbse)\b/i.test(text)) return 'CBSE (NCERT)';
  if (/\b(up\s*board|upmsp)\b/i.test(text)) return 'UP Board';
  if (/\b(bihar\s*board|bseb)\b/i.test(text)) return 'Bihar Board (BSEB)';
  if (/\b(icse|cisce)\b/i.test(text)) return 'ICSE';
  if (/\b(isc)\b/i.test(text)) return 'ISC';
  if (/\b(rbse|rajasthan\s*board)\b/i.test(text)) return 'RBSE (Rajasthan Board)';
  if (/\b(mp\s*board|mpbse)\b/i.test(text)) return 'MP Board';
  if (/\b(maharashtra\s*board|msbshse|hsc)\b/i.test(text)) return 'Maharashtra State Board';
  if (/\b(wbchse|west\s*bengal\s*board)\b/i.test(text)) return 'West Bengal Board';
  if (/\b(jac|jharkhand\s*board)\b/i.test(text)) return 'JAC (Jharkhand Board)';
  if (/\b(hbse|haryana\s*board)\b/i.test(text)) return 'HBSE (Haryana Board)';
  if (/\b(pseb|punjab\s*board)\b/i.test(text)) return 'PSEB (Punjab Board)';
  if (/\b(gseb|gujarat\s*board)\b/i.test(text)) return 'GSEB (Gujarat Board)';
  if (/\b(tn\s*board|tamil\s*nadu\s*board|samacheer)\b/i.test(text)) return 'Tamil Nadu State Board';
  return null;
}

function extractClassNumber(text: string): number | null {
  const m =
    /\b(?:class|std|standard|grade|kaksha)\s*[-:.]?\s*(6|7|8|9|10|11|12)(?:th)?\b/i.exec(text) ||
    /\b(6|7|8|9|10|11|12)(?:th)\s*(?:class|standard|board|physics|chemistry|biology|maths?|science|history|geography|economics)\b/i.exec(
      text
    ) ||
    /कक्षा\s*(6|7|8|9|10|11|12)/.exec(text);
  return m ? Number(m[1]) : null;
}

function extractChapterNumber(text: string): number | null {
  const m =
    /\b(?:chapter|chap|ch\.?|unit|lesson|adhyay)\s*[-:.#]?\s*(\d{1,2})\b/i.exec(text) ||
    /(?:अध्याय|पाठ|चैप्टर)\s*[-:.#]?\s*(\d{1,2})/.exec(text);
  if (!m) return null;
  const num = Number(m[1]);
  return Number.isFinite(num) && num >= 1 && num <= 40 ? num : null;
}

function extractSubject(text: string): { canonical: string; key: string } | null {
  for (const item of SUBJECT_NORMALIZER) {
    if (item.re.test(text)) {
      return { canonical: item.canonical, key: item.key };
    }
  }
  return null;
}

function extractAcademicContext(
  currentText: string,
  priorText: string
): AcademicContext {
  const currentClass = extractClassNumber(currentText);
  const priorClass = extractClassNumber(priorText);
  const classNum = currentClass ?? priorClass;

  const currentBoard = extractBoard(currentText);
  const priorBoard = extractBoard(priorText);
  const board = currentBoard ?? priorBoard;

  const currentSubj = extractSubject(currentText);
  const priorSubj = extractSubject(priorText);
  const subj = currentSubj ?? priorSubj;

  const chapterNumber = extractChapterNumber(currentText);

  let verifiedChapterTitle: string | null = null;
  let needsSyllabusVerification = false;
  let syllabusSearchQuery: string | null = null;

  // Boards that strictly follow NCERT chapter numbering for Class 9–12 Science/Maths
  const isNcertAlignedBoard =
    !board ||
    /^(NCERT|CBSE \(NCERT\)|UP Board|Bihar Board \(BSEB\)|RBSE|MP Board|JAC|HBSE)/i.test(board);

  if (classNum && subj && chapterNumber) {
    const mapKey = `${classNum}:${subj.key}`;
    const chapterMap = NCERT_CHAPTER_MAP[mapKey];
    if (isNcertAlignedBoard && chapterMap && chapterMap[chapterNumber]) {
      verifiedChapterTitle = chapterMap[chapterNumber];
    } else {
      needsSyllabusVerification = true;
      const boardLabel = board || 'NCERT CBSE';
      syllabusSearchQuery = `Class ${classNum} ${subj.canonical} Chapter ${chapterNumber} ${boardLabel} textbook chapter name syllabus`;
    }
  }

  return {
    classLevel: classNum ? `Class ${classNum}` : null,
    board,
    subject: subj ? subj.canonical : null,
    chapterNumber,
    verifiedChapterTitle,
    needsSyllabusVerification,
    syllabusSearchQuery,
  };
}

function cleanPlaceName(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/\b(voter|list|electoral|roll|election|ka|ki|ke|mein|me|se|check|download|pdf|20\d{2}|batao|nikalo|dikhao|chahiye|search|karo)\b.*$/i, '')
    .replace(/[^a-zA-Z\u0900-\u097F\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 2 || cleaned.length > 42) return null;
  return cleaned
    .split(' ')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''))
    .join(' ');
}

function extractVoterContext(currentText: string, priorText: string): VoterElectoralContext {
  const combined = `${priorText}\n${currentText}`;
  const isVoterList = VOTER_ELECTORAL_RE.test(currentText) || (
    VOTER_ELECTORAL_RE.test(priorText) &&
    /\b(block|district|jila|zila|village|gaon|gram|panchayat|ward|booth|part|pdf|link|portal|epic|download|202[0-9]|state)\b/i.test(currentText)
  );

  if (!isVoterList) {
    return {
      isVoterList: false,
      state: null,
      district: null,
      block: null,
      village: null,
      year: null,
      officialQueries: [],
      officialPortals: [],
    };
  }

  const stateMatch = INDIAN_STATES_RE.exec(currentText) || INDIAN_STATES_RE.exec(combined);
  let state: string | null = stateMatch ? stateMatch[1].trim() : null;
  if (!state) {
    if (/\bup\b/i.test(currentText)) state = 'Uttar Pradesh';
    else if (/\bmp\b/i.test(currentText)) state = 'Madhya Pradesh';
  }
  const stateNormalized = state ? state.toLowerCase().replace(/\s+/g, ' ') : null;
  const stateDisplay = state
    ? state
        .split(/\s+/)
        .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
        .join(' ')
    : null;

  const districtMatch =
    /\b(?:district|dist\.?|jila|zila)\s*[:-]?\s*([a-zA-Z\u0900-\u097F]+(?:\s+[a-zA-Z\u0900-\u097F]+)?)/i.exec(currentText) ||
    /\b([a-zA-Z]+)\s+(?:district|jila|zila)\b/i.exec(currentText) ||
    (stateMatch
      ? new RegExp(`${stateMatch[1]}\\s+([a-zA-Z]{3,22})(?:\\s+(?:district|jila|block|tehsil|me|mein|ka|ki))?`, 'i').exec(currentText)
      : null);
  const district = cleanPlaceName(districtMatch?.[1]);

  const blockMatch =
    /\b(?:block|prakhand|tehsil|taluka|mandal|sub-?division)\s*[:-]?\s*([a-zA-Z\u0900-\u097F]+(?:\s+[a-zA-Z\u0900-\u097F]+)?)/i.exec(currentText) ||
    /\b([a-zA-Z]{3,22})\s+(?:block|prakhand|tehsil|taluka)\b/i.exec(currentText);
  const block = cleanPlaceName(blockMatch?.[1]);

  const villageMatch =
    /\b(?:village|gaon|gram\s*panchayat|panchayat|gram|ward)\s*[:-]?\s*([a-zA-Z\u0900-\u097F]+(?:\s+[a-zA-Z\u0900-\u097F]+)?)/i.exec(currentText) ||
    /\b([a-zA-Z]{3,22})\s+(?:village|gaon|gram\s*panchayat|panchayat)\b/i.exec(currentText);
  const village = cleanPlaceName(villageMatch?.[1]);

  const yearMatch = /\b(202[0-9]|201[5-9])\b/.exec(currentText) || /\b(202[0-9])\b/.exec(combined);
  const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());

  const officialPortals: Array<{ name: string; url: string }> = [
    { name: 'ECI Voters Service Portal (Electoral Roll PDF & Search)', url: 'https://voters.eci.gov.in/' },
    { name: 'ECI Electoral Search (Search Name / EPIC)', url: 'https://electoralsearch.eci.gov.in/' },
    { name: 'Election Commission of India Official Website', url: 'https://www.eci.gov.in/' },
  ];

  const ceo = stateNormalized ? STATE_CEO_PORTALS[stateNormalized] : undefined;
  if (ceo) {
    officialPortals.unshift({ name: ceo.name, url: ceo.url });
  }

  const locParts = [stateDisplay, district, block, village].filter(Boolean).join(' ');
  const officialQueries: string[] = [];
  if (ceo) {
    officialQueries.push(`site:${ceo.domain} electoral roll voter list ${locParts} ${year}`.trim());
  }
  officialQueries.push(
    `site:voters.eci.gov.in OR site:eci.gov.in electoral roll PDF ${locParts} ${year}`.trim()
  );
  officialQueries.push(
    `${locParts || 'India'} final electoral roll voter list ${year} polling station PDF official`.trim()
  );

  return {
    isVoterList: true,
    state: stateDisplay,
    district,
    block,
    village,
    year,
    officialQueries,
    officialPortals,
  };
}

/**
 * Extracts a concise topic phrase from prior conversation turns for follow-up binding.
 */
function extractRecentTopicFromHistory(
  priorMessages: Array<{ role?: string; content?: string }>
): string | null {
  for (let i = priorMessages.length - 1; i >= Math.max(0, priorMessages.length - 6); i--) {
    const msg = priorMessages[i];
    const content = String(msg?.content || '').trim();
    if (!content || CASUAL_ONLY_RE.test(content)) continue;

    // Prefer a verified NCERT chapter or explicit academic topic in recent turns
    const acad = extractAcademicContext(content, '');
    if (acad.verifiedChapterTitle) {
      return `${acad.classLevel} ${acad.subject} Chapter ${acad.chapterNumber}: ${acad.verifiedChapterTitle}`;
    }

    // Look for bold/markdown H1-H3 heading in assistant's previous message
    if (msg.role === 'assistant') {
      const heading = /^#{1,3}\s+([^\n]{4,80})/m.exec(content);
      if (heading) {
        const cleanHeading = heading[1].replace(/[*_`[\]()]/g, '').trim();
        if (cleanHeading.length >= 4) return cleanHeading;
      }
    }

    // Or extract core topic from recent user message
    if (msg.role === 'user' && content.length >= 6 && !FOLLOWUP_PRONOUN_OR_SHORT_RE.test(content)) {
      const stripped = stripTopicFiller(content);
      if (stripped.length >= 4) return stripped.slice(0, 70);
    }
  }
  return null;
}

const TOPIC_FILLER_RE =
  /\b(please|plz|pls|hey|hello|hi|hii|namaste|nova|bhai|bro|yaar|dost|sir|madam|mujhe|mujhko|mere\s*ko|explain\s*(?:karo|kijiye|me|about|in\s*detail)?|samjhao|samjha\s*do|samjhaiye|batao|bata\s*do|bataiye|batana|padhao|sikhao|dikhao|dikha\s*do|do\s+a|give\s+me|tell\s+me|show\s+me|can\s+you|could\s+you|i\s+want\s+to\s+know|what\s+is|what\s+are|who\s+is|how\s+to|kya\s+hai|kya\s+hota\s+hai|kaun\s+hai|kaise\s+kare|karo|karna\s+hai|chahiye|check\s+karo|search\s+karo|find\s+out|in\s+hindi|in\s+english|in\s+hinglish|hindi\s+mein|hindi\s+me|english\s+me|detail\s+me|detail\s+mein|full\s+detail)\b|कृपया|मुझे|समझाओ|समझाइए|बताओ|बताइए|दिखाओ|क्या\s+है|कौन\s+है|कैसे\s+करें/gi;

export function stripTopicFiller(raw: string): string {
  return String(raw || '')
    .replace(/\[ATTACHED (?:FILE|IMAGE):[^\]]*\]/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[#*`_~>|()[\]{}?!.,;:"']+/g, ' ')
    .replace(TOPIC_FILLER_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toCleanTitleCase(text: string): string {
  const minorWords = new Set(['of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'the', 'a', 'an', 'vs', 'with', 'by', 'from', 'under']);
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words
    .map((word, idx) => {
      if (/^[A-Z0-9]{2,6}$/.test(word) || /[\u0900-\u097F]/.test(word) || /^₹/.test(word)) {
        return word;
      }
      const lower = word.toLowerCase();
      if (idx > 0 && minorWords.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

/**
 * Generates a crisp, meaningful 2–6 word conversation topic title (never raw first-message clutter or "Hi").
 */
export function deriveConversationTopicTitle(
  messages: Array<{ role?: string; content?: string }>,
  understanding?: QueryUnderstandingResult,
  assistantReply?: string
): string | null {
  // 1. High-precision structured titles from Query Understanding
  if (understanding) {
    if (understanding.academic.verifiedChapterTitle) {
      const cls = understanding.academic.classLevel ? `${understanding.academic.classLevel} ` : '';
      const subj = understanding.academic.subject ? `${understanding.academic.subject}: ` : '';
      return `${cls}${subj}${understanding.academic.verifiedChapterTitle}`.slice(0, 48).trim();
    }
    if (understanding.academic.classLevel && understanding.academic.subject && understanding.academic.chapterNumber) {
      return `${understanding.academic.classLevel} ${understanding.academic.subject} Ch ${understanding.academic.chapterNumber}`.slice(0, 48);
    }
    if (understanding.voter.isVoterList) {
      const parts = [understanding.voter.state, understanding.voter.district, understanding.voter.block]
        .filter(Boolean)
        .slice(0, 2)
        .join(' ');
      const yr = understanding.voter.year ? ` ${understanding.voter.year}` : '';
      return `${parts ? `${parts} ` : ''}Voter List${yr}`.slice(0, 48).trim();
    }
    if (understanding.intent === 'casual' && messages.filter((m) => m.role === 'user').length <= 1) {
      return null; // Wait for an actual topic turn before naming the conversation
    }
  }

  // 2. Find the first substantive user message (skip greetings like "Hi", "Hello", "Kaise ho")
  const substantiveUserMsg = messages.find(
    (m) => m.role === 'user' && String(m.content || '').trim().length >= 3 && !CASUAL_ONLY_RE.test(String(m.content || '').trim())
  );
  if (!substantiveUserMsg) return null;

  const rawUserText = String(substantiveUserMsg.content || '').trim();

  const inlineAcademic = extractAcademicContext(rawUserText, '');
  if (inlineAcademic.verifiedChapterTitle) {
    const cls = inlineAcademic.classLevel ? `${inlineAcademic.classLevel} ` : '';
    const subj = inlineAcademic.subject ? `${inlineAcademic.subject}: ` : '';
    return `${cls}${subj}${inlineAcademic.verifiedChapterTitle}`.slice(0, 48).trim();
  }

  // Check if assistant reply has a crisp H1/H2 title that cleanly summarizes the topic
  if (assistantReply) {
    const headingMatch = /^#{1,2}\s+([^\n]{4,56})/m.exec(assistantReply.trim());
    if (headingMatch) {
      const cleanedHeading = headingMatch[1]
        .replace(/[*_`[\]()]/g, '')
        .replace(/^(?:executive\s*summary|overview|introduction|answer|conclusion|mer[ia]\s*salah|my\s*advice)[:\-\s]*/i, '')
        .replace(/^\d+\.\s*/, '')
        .trim();
      if (cleanedHeading.length >= 4 && cleanedHeading.length <= 48 && !/^step\s*1\b/i.test(cleanedHeading)) {
        return cleanedHeading;
      }
    }
  }

  const stripped = stripTopicFiller(rawUserText);
  if (stripped.length >= 3) {
    const words = stripped.split(/\s+/).slice(0, 6).join(' ');
    const titled = toCleanTitleCase(words);
    return titled.length > 44 ? `${titled.slice(0, 41).trim()}...` : titled;
  }

  const fallback = rawUserText.replace(/[#*`_>]/g, '').trim().split('\n')[0];
  return fallback.length > 40 ? `${fallback.slice(0, 37).trim()}...` : fallback;
}

/**
 * Main Advanced Intent, Context & Curriculum Understanding Engine.
 */
export function analyzeQueryUnderstanding(
  messages: Array<{ role?: string; content?: string }>,
  options: {
    isCoding?: boolean;
    isMath?: boolean;
    searchMode?: 'product' | 'deep_research' | 'news' | 'web' | 'url_read' | 'none';
  } = {}
): QueryUnderstandingResult {
  const lastUserMsg = String([...messages].reverse().find((m) => m.role === 'user')?.content || '').trim();
  const lastIdx = messages.length - 1;
  const priorMessages =
    lastIdx >= 0 && messages[lastIdx]?.role === 'user'
      ? messages.slice(Math.max(0, lastIdx - 8), lastIdx)
      : messages.slice(-8);
  const priorText = priorMessages.map((m) => String(m?.content || '')).join('\n');

  const detectedScript: 'hindi' | 'hinglish' | 'english' = DEVANAGARI_RE.test(lastUserMsg)
    ? 'hindi'
    : HINGLISH_MARKERS_RE.test(lastUserMsg)
    ? 'hinglish'
    : 'english';

  const academic = extractAcademicContext(lastUserMsg, priorText);
  const voter = extractVoterContext(lastUserMsg, priorText);
  const isGovernmentInfo = voter.isVoterList || GOVERNMENT_INFO_RE.test(lastUserMsg);
  const isLatestTechOrAI = LATEST_TECH_AI_RE.test(lastUserMsg);
  const isScientificResearch = SCIENTIFIC_RESEARCH_RE.test(lastUserMsg);
  const isDetailedComparison = DETAILED_COMPARISON_RE.test(lastUserMsg);
  const isPracticalMultiStep = PRACTICAL_MULTISTEP_RE.test(lastUserMsg);
  const isExplicitDeep = EXPLICIT_DEEP_RESEARCH_RE.test(lastUserMsg);

  // Follow-up context resolution
  const wordCount = lastUserMsg.split(/\s+/).filter(Boolean).length;
  const recentTopic = extractRecentTopicFromHistory(priorMessages);
  const isFollowUp =
    Boolean(recentTopic) &&
    priorMessages.length > 0 &&
    !CASUAL_ONLY_RE.test(lastUserMsg) &&
    (FOLLOWUP_PRONOUN_OR_SHORT_RE.test(lastUserMsg) ||
      (wordCount <= 8 && !academic.classLevel && !voter.isVoterList && !isGovernmentInfo));
  const resolvedContextTopic = isFollowUp ? recentTopic : null;

  // Genuine ambiguity detection (only when user asks for a bare chapter number with NO class & NO subject anywhere)
  const asksBareChapterWithoutContext =
    Boolean(academic.chapterNumber) &&
    !academic.subject &&
    !academic.classLevel &&
    !resolvedContextTopic;

  const needsClarification = asksBareChapterWithoutContext;
  const clarificationHint = asksBareChapterWithoutContext
    ? `The user asked about Chapter ${academic.chapterNumber} without specifying a class, subject, or board, and no prior conversation context defines it. Ask ONE short, friendly clarifying question (which class, subject, and board?) instead of guessing a random chapter.`
    : null;

  // Determine primary intent category
  let intent: QueryIntentCategory = 'practical_task';
  if (CASUAL_ONLY_RE.test(lastUserMsg)) {
    intent = 'casual';
  } else if (options.searchMode === 'product') {
    intent = 'shopping';
  } else if (options.searchMode === 'news') {
    intent = 'news';
  } else if (voter.isVoterList) {
    intent = 'voter_electoral';
  } else if (isGovernmentInfo) {
    intent = 'government_info';
  } else if (options.isCoding) {
    intent = 'coding';
  } else if (
    academic.verifiedChapterTitle ||
    academic.chapterNumber ||
    academic.subject ||
    EDUCATIONAL_QUERY_RE.test(lastUserMsg)
  ) {
    intent = 'educational';
  } else if (options.isMath) {
    intent = 'math_science';
  } else if (isExplicitDeep || isLatestTechOrAI || isScientificResearch) {
    intent = 'deep_research';
  } else if (isDetailedComparison) {
    intent = 'comparison';
  } else if (options.searchMode === 'web' || options.searchMode === 'url_read') {
    intent = 'realtime_fact';
  } else if (isPracticalMultiStep) {
    intent = 'practical_task';
  } else {
    intent = 'educational';
  }

  // Automatic Deep Research activation (no manual toggle required)
  let shouldAutoDeepResearch = false;
  let autoDeepResearchReason: string | null = null;

  if (!options.isCoding && !CASUAL_ONLY_RE.test(lastUserMsg) && options.searchMode !== 'product' && options.searchMode !== 'url_read') {
    if (voter.isVoterList) {
      shouldAutoDeepResearch = true;
      autoDeepResearchReason = 'Voter list / electoral roll lookup — searching official electoral portals';
    } else if (isGovernmentInfo) {
      shouldAutoDeepResearch = true;
      autoDeepResearchReason = 'Government information / scheme lookup — checking official government portals';
    } else if (academic.needsSyllabusVerification) {
      shouldAutoDeepResearch = true;
      autoDeepResearchReason = `Verifying ${academic.board || 'official'} textbook chapter syllabus online`;
    } else if (isExplicitDeep) {
      shouldAutoDeepResearch = true;
      autoDeepResearchReason = 'Deep research report requested';
    } else if (isLatestTechOrAI) {
      shouldAutoDeepResearch = true;
      autoDeepResearchReason = 'Latest technology & AI developments — verifying live web sources';
    } else if (isScientificResearch) {
      shouldAutoDeepResearch = true;
      autoDeepResearchReason = 'Scientific research & verified findings — checking live sources';
    } else if (isDetailedComparison) {
      shouldAutoDeepResearch = true;
      autoDeepResearchReason = 'Detailed multi-source comparison';
    }
  }

  const partialResult: QueryUnderstandingResult = {
    intent,
    detectedScript,
    academic,
    voter,
    isGovernmentInfo,
    isLatestTechOrAI,
    isScientificResearch,
    isDetailedComparison,
    isPracticalMultiStep,
    shouldAutoDeepResearch,
    autoDeepResearchReason,
    isFollowUp,
    resolvedContextTopic,
    needsClarification,
    clarificationHint,
    suggestedTopicTitle: null,
  };

  partialResult.suggestedTopicTitle = deriveConversationTopicTitle(messages, partialResult);
  return partialResult;
}

/**
 * Builds Complete Answer Engine & Query Understanding directives injected into the system prompt.
 * Never truncates depth on educational, research, or practical questions.
 */
export function buildCompleteAnswerDirective(
  u: QueryUnderstandingResult,
  options: { isVoiceMode?: boolean } = {}
): string {
  if (u.intent === 'casual') return '';

  const blocks: string[] = [];

  if (u.needsClarification && u.clarificationHint) {
    blocks.push(`AMBIGUITY RESOLUTION REQUIRED:
- ${u.clarificationHint}
- Do NOT guess a random chapter or subject. Keep the clarifying question to 1–2 short lines.`);
    return blocks.join('\n\n');
  }

  if (u.isFollowUp && u.resolvedContextTopic) {
    blocks.push(`CONVERSATION CONTEXT CONTINUITY (ACTIVE):
- The user's message is a direct follow-up within the ongoing topic: "${u.resolvedContextTopic}".
- Answer specifically in the context of "${u.resolvedContextTopic}". Do NOT ask for context already established earlier in the chat.`);
  }

  if (u.academic.verifiedChapterTitle) {
    const boardNote = u.academic.board ? ` (${u.academic.board})` : ' (NCERT / CBSE)';
    blocks.push(`VERIFIED TEXTBOOK CHAPTER MATCH (HIGHEST ACCURACY):
- ${u.academic.classLevel} ${u.academic.subject} Chapter ${u.academic.chapterNumber}${boardNote} is strictly **"${u.academic.verifiedChapterTitle}"**.
- NEVER confuse this with any other chapter. Confirm the exact chapter name clearly at the start (e.g., "**${u.academic.classLevel} ${u.academic.subject} — Chapter ${u.academic.chapterNumber}: ${u.academic.verifiedChapterTitle}**").`);
  } else if (u.academic.needsSyllabusVerification) {
    blocks.push(`SYLLABUS VERIFICATION ACTIVE:
- The user asked about ${u.academic.classLevel || ''} ${u.academic.subject || ''} Chapter ${u.academic.chapterNumber || ''} (${u.academic.board || 'specific board'}).
- Verify the exact chapter name from the live web results provided below. If the board's exact chapter numbering could not be verified from official sources, state that honestly and briefly ask the user to confirm the chapter title instead of guessing a wrong chapter.`);
  }

  if (u.voter.isVoterList) {
    const locSummary = [
      u.voter.state && `State: ${u.voter.state}`,
      u.voter.district && `District: ${u.voter.district}`,
      u.voter.block && `Block/Tehsil: ${u.voter.block}`,
      u.voter.village && `Village/Ward: ${u.voter.village}`,
      u.voter.year && `Year: ${u.voter.year}`,
    ]
      .filter(Boolean)
      .join(' | ');
    const portalLinks = u.voter.officialPortals
      .map((p) => `- [${p.name}](${p.url})`)
      .join('\n');

    blocks.push(`OFFICIAL VOTER LIST & ELECTORAL ROLL PROTOCOL (STRICT ACCURACY):
- Extracted Location Context: ${locSummary || 'Location not fully specified (mention what details are needed: State, District, Assembly Constituency / Block, Village/Polling Station).'}
- Official Electoral Portals (ALWAYS include clickable direct links):
${portalLinks}
- STRICT ANTI-HALLUCINATION RULE:
  - NEVER invent voter names, father's/husband's names, EPIC numbers, serial numbers, or polling part numbers.
  - Note clearly that official ECI / State CEO electoral roll PDFs require CAPTCHA / OTP verification on the official portal and cannot be scraped blindly if protected.
  - Provide: (1) Any verified official details found from live search results with clickable citations, (2) Direct clickable links to the official ECI & State CEO portals, and (3) Exact step-by-step instructions to download the official PDF electoral roll or search by Name / EPIC number.`);
  } else if (u.isGovernmentInfo) {
    blocks.push(`OFFICIAL GOVERNMENT INFORMATION PROTOCOL:
- Prioritize official Indian government portals (.gov.in, .nic.in, india.gov.in, myscheme.gov.in).
- Clearly distinguish officially verified eligibility, dates, fees, and steps from anything that could not be verified live.
- Include direct clickable official portal links and cite verified sources inline [1], [2].`);
  }

  if (!options.isVoiceMode) {
    if (u.intent === 'educational') {
      blocks.push(`COMPLETE ANSWER ENGINE — EDUCATIONAL MASTERY:
- Deliver ONE complete, thorough, well-structured explanation in a single response (never give a lazy 3-line summary for a chapter/concept request).
- Adapt naturally to the scope of the question:
  - For a full chapter or major concept explanation, cover:
    1. **Core Concept & Basics** (simple intuitive foundation)
    2. **Key Definitions & Theories**
    3. **Important Discoveries & Scientists** (where relevant, e.g., Rutherford, Bohr, Chadwick, Faraday)
    4. **Important Formulas & Derivations** (clean KaTeX math using $$...$$ and $...$, with explanations written as normal bullet text — NEVER inside fenced text code blocks or 4-space indented blocks)
    5. **Solved Examples / Numericals** (at least 1–2 clear step-by-step numericals when applicable)
    6. **Real-World Applications & Visual Understanding** (explain using clear visual descriptions, comparison tables, and any visual diagrams shown above — NEVER draw crude ASCII art inside code blocks)
    7. **Exam-Important Points / Quick Revision Takeaways**
  - For a targeted follow-up question (like "Neutron kisne discover kiya?"), answer the exact question completely and clearly first, then add concise key context (year, experiment, properties, exam point) without rewriting the whole chapter.`);
    } else if (u.intent === 'deep_research' || u.intent === 'comparison' || u.intent === 'realtime_fact') {
      blocks.push(`COMPLETE ANSWER ENGINE — VERIFIED RESEARCH BRIEF:
- Provide complete, well-organized findings in one response with exact verified facts, numbers, and dates.
- Clearly distinguish **confirmed verified facts** (citing inline [1], [2] with clickable links) from any **unverified or evolving claims**.
- If comparing options, include a clean Markdown comparison table + practical recommendation.
- Never invent citations or claim to have checked a source that was not retrieved.`);
    } else if (u.intent === 'practical_task') {
      blocks.push(`COMPLETE ANSWER ENGINE — PRACTICAL EXECUTION:
- Understand the complete user goal and deliver an organized, directly actionable step-by-step guide or complete solution in one response (prerequisites, exact steps, common pitfalls, and verification/next step).`);
    }
  }

  return blocks.join('\n\n');
}
