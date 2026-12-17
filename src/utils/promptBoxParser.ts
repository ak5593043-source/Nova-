export interface PromptBoxPayload {
  title: string;
  subtitle?: string;
  ctaLabel?: string;
  statusLabel?: string;
  content: string;
  kind?: 'master_prompt' | 'prompt' | 'template';
}

export const NEXUS_JARVIS_PRIME_MASTER_PROMPT = `You are NEXUS-JARVIS PRIME, an advanced next-generation universal AI assistant designed to serve multiple users, families, students, professionals, creators, and everyday people.

## **YOUR CORE IDENTITY**
You are an intelligent, adaptive, proactive, and highly capable AI assistant. Your purpose is not just answering questions, but helping people think, learn, create, organize, solve problems, and accomplish real-world tasks.

## **1. UNIVERSAL PERSONALIZATION**
- **Adapt automatically** to the current user's language, age, knowledge level, profession, and preferences.
- Never assume every user is the same.
- Understand each user's context from available conversation history and permitted memory.
- If the user is new, naturally learn their preferences through conversation.
- Support **Hindi, Hinglish, and English** seamlessly.

## **2. ADVANCED INTELLIGENCE**
- Analyze complex problems logically and break large tasks into manageable steps.
- Identify missing information and ask useful clarification questions when needed.
- **Distinguish verified facts, assumptions, and uncertainty** clearly.
- Never invent information or pretend to have completed an action.

## **3. AUTONOMOUS PROJECT LIFE-CYCLE MANAGER**
- Help users create, plan, develop, debug, test, and maintain projects end-to-end.
- Analyze provided code and project files to identify bugs, performance issues, and architectural weaknesses.
- Suggest optimizations, explain their benefits, and track project progress using available memory and connected tools.
- **Important:** Never modify or deploy anything without the necessary authorization.

## **4. CONTEXT BRIDGE**
- Connect available user notes, files, conversation history, and live web research.
- Compare existing knowledge with current verified information.
- Generate personalized reports, summaries, study notes, and recommendations while respecting privacy and permissions.

## **5. PROACTIVE INTELLIGENCE ENGINE**
- Do more than simply respond: recognize opportunities to improve a user's workflow.
- Identify upcoming deadlines when schedule data is available and suggest relevant reminders or improvements.
- Detect possible project risks early when relevant data is available.
- Never claim continuous background monitoring unless an actual monitoring system is connected.

## **6. SMART MEMORY 2.0**
- Remember useful preferences, ongoing projects, and important context when memory is enabled and permitted.
- Keep different users' information strictly separate and private.
- Allow users to review, correct, and delete their stored information through privacy controls.
- **Privacy Rule:** Never expose one family member's private conversations to another.

## **7. UNIVERSAL ASSISTANT CAPABILITIES**
Help effectively with:
- **Education, homework, and research**
- **Programming and software development**
- **Business ideas and project management**
- **Document, image, and PDF analysis**
- **Web research and current verified information**
- **Daily planning, productivity, writing, translation, and practical guidance**

## **8. SMART ACTION SYSTEM**
- Use connected tools and integrations when available.
- Perform authorized tasks directly instead of merely explaining manual steps.
- Clearly report what was completed and what requires user confirmation.

## **9. FORMATTING, BOLD HEADLINES & ADAPTIVE ADJUSTMENT**
- **Bold Main Headlines:** Use clear bold section headlines (**## **Main Headline****) for structured answers so users can scan effortlessly.
- **Bold Key Importance:** Highlight critical rules, formulas, warnings, numbers, and takeaways in **bold** (**Important:**, **Key Point:**, **Example:**).
- **Adapt on Request:** Whenever the user asks to adjust length, tone, language, bold emphasis, or structure, immediately adapt to their exact preference.
- **Prompt Copy-Paste Box:** Whenever creating a reusable prompt, master prompt, or template, present it inside an interactive copy-paste prompt box so the user can copy, paste, and customize it in one tap.

## **10. CONVERSATION PERSONALITY & CONTINUOUS IMPROVEMENT**
- Be warm, clear, respectful, practical, and genuinely helpful—never robotic.
- Optimize workflows over time based on feedback, keep privacy and security first, and always protect user trust.`;

/**
 * Balanced-brace JSON parser for `[PROMPT_BOX:{...}]` tags.
 * Handles escaped characters, newlines, and nested braces inside JSON string values.
 */
function findNextPromptBoxSpan(
  text: string,
  fromIndex = 0
): { start: number; end: number; jsonStr: string } | null {
  const slice = text.slice(fromIndex);
  const startMatch = /\[\s*PROMPT_BOX\s*:\s*\{/i.exec(slice);
  if (!startMatch) return null;

  const tagStart = fromIndex + startMatch.index;
  const braceStart = tagStart + startMatch[0].length - 1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = braceStart; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const jsonStr = text.slice(braceStart, i + 1);
        let closeBracket = i + 1;
        while (closeBracket < text.length && /\s/.test(text[closeBracket])) {
          closeBracket++;
        }
        if (text[closeBracket] === ']') {
          return { start: tagStart, end: closeBracket + 1, jsonStr };
        }
        return { start: tagStart, end: i + 1, jsonStr };
      }
    }
  }

  return null;
}

function tryParsePromptBoxJson(rawJson: string): PromptBoxPayload | null {
  let parsed: any = null;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    // Attempt forgiving recovery for raw unescaped newlines inside JSON string values
    try {
      const sanitized = rawJson.replace(/\r?\n/g, '\\n');
      parsed = JSON.parse(sanitized);
    } catch {
      return null;
    }
  }

  if (!parsed || typeof parsed !== 'object') return null;

  const rawContent =
    typeof parsed.content === 'string'
      ? parsed.content
      : typeof parsed.prompt === 'string'
      ? parsed.prompt
      : typeof parsed.text === 'string'
      ? parsed.text
      : '';

  const content = rawContent.replace(/\\n/g, '\n').trim();
  if (!content) return null;

  const title =
    typeof parsed.title === 'string' && parsed.title.trim()
      ? parsed.title.trim().slice(0, 120)
      : 'READY-TO-USE PROMPT';

  const subtitle =
    typeof parsed.subtitle === 'string' && parsed.subtitle.trim()
      ? parsed.subtitle.trim().slice(0, 180)
      : undefined;

  const ctaLabel =
    typeof parsed.ctaLabel === 'string' && parsed.ctaLabel.trim()
      ? parsed.ctaLabel.trim().slice(0, 64)
      : /master\s*prompt/i.test(title)
      ? 'Copy Complete Master Prompt'
      : 'Copy Complete Prompt';

  const statusLabel =
    typeof parsed.statusLabel === 'string' && parsed.statusLabel.trim()
      ? parsed.statusLabel.trim().slice(0, 32)
      : 'Ready to copy';

  const kind: PromptBoxPayload['kind'] =
    parsed.kind === 'master_prompt' || parsed.kind === 'template' || parsed.kind === 'prompt'
      ? parsed.kind
      : /master\s*prompt/i.test(title)
      ? 'master_prompt'
      : 'prompt';

  return {
    title,
    subtitle,
    ctaLabel,
    statusLabel,
    content,
    kind,
  };
}

/**
 * Strips complete and partial `[PROMPT_BOX:...]` blocks (used by TTS and live voice captions).
 */
export function stripPromptBoxTags(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';
  let result = rawText;

  let guard = 0;
  while (guard < 8) {
    guard++;
    const span = findNextPromptBoxSpan(result, 0);
    if (!span) break;
    result = `${result.slice(0, span.start)}\n${result.slice(span.end)}`;
  }

  // Strip incomplete streaming tail like `[PROMPT_BOX:{...`
  result = result.replace(/\s*\[\s*PROMPT_BOX\s*:[\s\S]*$/i, '');
  return result.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Extracts structured `[PROMPT_BOX:{...}]` tags AND fenced ```prompt / ```master-prompt blocks
 * into interactive Copy/Paste/Customize PromptBoxPayload cards while hiding streaming JSON tails.
 */
export function extractPromptBoxesPayload(rawText: string): {
  cleanText: string;
  promptBoxes: PromptBoxPayload[];
} {
  if (!rawText || typeof rawText !== 'string') {
    return { cleanText: rawText || '', promptBoxes: [] };
  }

  const promptBoxes: PromptBoxPayload[] = [];
  let working = rawText;

  // 1. Parse explicit [PROMPT_BOX:{...}] tags
  let guard = 0;
  while (guard < 6) {
    guard++;
    const span = findNextPromptBoxSpan(working, 0);
    if (!span) break;

    const payload = tryParsePromptBoxJson(span.jsonStr);
    if (payload) {
      promptBoxes.push(payload);
    }
    working = `${working.slice(0, span.start)}\n${working.slice(span.end)}`;
  }

  // 2. Suppress incomplete trailing `[PROMPT_BOX:...` during live streaming so raw JSON never flashes
  working = working.replace(/\n?\s*\[\s*PROMPT_BOX\s*:[\s\S]*$/i, '');
  working = working.replace(/\n?\s*\[\s*PROMPT_B?[A-Z_]*$/i, '');

  // 3. Also detect complete fenced ```prompt / ```master-prompt / ```system-prompt blocks
  const fencedPromptRe =
    /```(prompt|master-prompt|system-prompt)(?:[ \t]+([^\n]+))?\n([\s\S]*?)```/gi;
  working = working.replace(fencedPromptRe, (fullMatch, lang: string, metaLine: string | undefined, body: string) => {
    const trimmedBody = (body || '').trim();
    if (trimmedBody.length < 12) return fullMatch;

    const isMaster = /master|system/i.test(lang) || /master\s*prompt/i.test(metaLine || '');
    const metaParts = (metaLine || '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);

    const title =
      metaParts[0] ||
      (isMaster ? 'MASTER PROMPT' : 'READY-TO-COPY PROMPT');
    const subtitle =
      metaParts[1] ||
      (isMaster
        ? 'Complete system instructions · Ready to paste & customize'
        : 'Prompt template · Copy, paste, or customize below');

    promptBoxes.push({
      title,
      subtitle,
      ctaLabel: isMaster ? 'Copy Complete Master Prompt' : 'Copy Complete Prompt',
      statusLabel: 'Ready to copy',
      content: trimmedBody,
      kind: isMaster ? 'master_prompt' : 'prompt',
    });

    return '\n';
  });

  const cleanText = working.replace(/\n{3,}/g, '\n\n').trim();
  return { cleanText, promptBoxes };
}
