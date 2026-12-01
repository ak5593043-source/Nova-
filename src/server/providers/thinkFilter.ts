/**
 * Streaming sanitizer that strips private hidden chain-of-thought tags
 * (`<think>...</think>`, `<reasoning>...</reasoning>`) emitted by reasoning
 * models (DeepSeek R1, Qwen Thinking, OpenRouter reasoning models) even when
 * opening/closing tags span multiple SSE chunks.
 *
 * Ensures NOVA Thinking Mode never exposes raw private chain-of-thought.
 */
const OPEN_TAGS = ['<think>', '<reasoning>', '<thought>'];
const CLOSE_TAGS = ['</think>', '</reasoning>', '</thought>'];
const MAX_TAG_LEN = 12;

export class ThinkTagStreamFilter {
  private insideThink = false;
  private carry = '';
  private activeCloseTag = '</think>';
  private hasEmittedVisible = false;

  push(chunk: string): string {
    if (!chunk) return '';
    let buf = this.carry + chunk;
    this.carry = '';
    let out = '';

    while (buf.length > 0) {
      if (this.insideThink) {
        const closeIdx = buf.toLowerCase().indexOf(this.activeCloseTag);
        if (closeIdx !== -1) {
          buf = buf.slice(closeIdx + this.activeCloseTag.length);
          this.insideThink = false;
          // Trim immediate leading whitespace after </think> if nothing emitted yet
          if (!this.hasEmittedVisible) {
            buf = buf.replace(/^\s+/, '');
          }
          continue;
        }
        // Hold trailing characters in case the closing tag is split across chunks
        if (buf.length > MAX_TAG_LEN) {
          this.carry = buf.slice(-MAX_TAG_LEN);
        } else {
          this.carry = buf;
        }
        buf = '';
      } else {
        const lower = buf.toLowerCase();
        let earliestIdx = -1;
        let matchedIdx = -1;

        for (let i = 0; i < OPEN_TAGS.length; i++) {
          const idx = lower.indexOf(OPEN_TAGS[i]);
          if (idx !== -1 && (earliestIdx === -1 || idx < earliestIdx)) {
            earliestIdx = idx;
            matchedIdx = i;
          }
        }

        if (earliestIdx !== -1) {
          const visible = buf.slice(0, earliestIdx);
          if (visible) {
            out += visible;
            if (visible.trim()) this.hasEmittedVisible = true;
          }
          buf = buf.slice(earliestIdx + OPEN_TAGS[matchedIdx].length);
          this.insideThink = true;
          this.activeCloseTag = CLOSE_TAGS[matchedIdx];
          continue;
        }

        // Check for a possible partial `<` at the tail that might begin `<think>`
        const lastLt = buf.lastIndexOf('<');
        if (lastLt !== -1 && buf.length - lastLt < MAX_TAG_LEN) {
          const tail = buf.slice(lastLt).toLowerCase();
          const couldBeTag = OPEN_TAGS.some((t) => t.startsWith(tail));
          if (couldBeTag) {
            const safePrefix = buf.slice(0, lastLt);
            if (safePrefix) {
              out += safePrefix;
              if (safePrefix.trim()) this.hasEmittedVisible = true;
            }
            this.carry = buf.slice(lastLt);
            buf = '';
            break;
          }
        }

        out += buf;
        if (buf.trim()) this.hasEmittedVisible = true;
        buf = '';
      }
    }

    return out;
  }

  flush(): string {
    if (this.insideThink) {
      this.carry = '';
      return '';
    }
    const rem = this.carry;
    this.carry = '';
    return rem;
  }
}

export function stripPrivateReasoningTags(text: string): string {
  const filter = new ThinkTagStreamFilter();
  return (filter.push(text) + filter.flush()).trim();
}
