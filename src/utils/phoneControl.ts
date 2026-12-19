/**
 * Zero-extra-button natural-language Phone Control, WhatsApp & Reminder command engine.
 * Parses Hinglish, Hindi, and English voice/text commands cleanly and executes them via
 * the native Android bridge (when running in APK) or safe Web APIs / links (when in browser).
 */

export type PhoneCommandType =
  | 'reminder'
  | 'list_reminders'
  | 'clear_reminders'
  | 'alarm'
  | 'timer'
  | 'whatsapp'
  | 'call'
  | 'sms'
  | 'open_app'
  | 'open_settings'
  | 'flashlight'
  | 'volume'
  | 'accessibility_setup'
  | 'assistant_setup'
  | 'system_action';

export interface ParsedPhoneCommand {
  type: PhoneCommandType;
  /** Human-friendly confirmation text Xenosh speaks and displays immediately. */
  replyText: string;
  // Reminder
  reminderTitle?: string;
  triggerAtMs?: number;
  // Alarm
  hour?: number;
  minute?: number;
  label?: string;
  // Timer
  seconds?: number;
  // WhatsApp / Call / SMS
  phone?: string;
  contactName?: string;
  message?: string;
  // App / Settings / Accessibility action
  appKey?: string;
  appLabel?: string;
  settingKey?: string;
  systemActionKey?:
    | 'back'
    | 'home'
    | 'recents'
    | 'notifications'
    | 'quick_settings'
    | 'screenshot'
    | 'lock_screen'
    | 'power_dialog';
  // Flashlight / Volume
  enabled?: boolean;
  volumeAction?: 'up' | 'down' | 'mute' | 'unmute';
  // True when user wants the action but forgot required info (e.g. what message or time)
  needsFollowUp?: boolean;
}

const KNOWN_APPS: Array<{ key: string; label: string; aliases: RegExp }> = [
  { key: 'whatsapp', label: 'WhatsApp', aliases: /\b(whatsapp|watsep|watsapp|whatsap|whats\s*app)\b|व्हाट्सएप|व्हाट्सऐप/i },
  { key: 'youtube', label: 'YouTube', aliases: /\b(youtube|yt|you\s*tube)\b|यूट्यूब/i },
  { key: 'instagram', label: 'Instagram', aliases: /\b(instagram|insta)\b|इंस्टाग्राम/i },
  { key: 'spotify', label: 'Spotify', aliases: /\b(spotify)\b|स्पॉटिफाई/i },
  { key: 'maps', label: 'Google Maps', aliases: /\b(google\s*maps|maps|map)\b|मैप्स/i },
  { key: 'camera', label: 'Camera', aliases: /\b(camera|camra)\b|कैमरा/i },
  { key: 'clock', label: 'Clock', aliases: /\b(clock|alarm\s*app)\b|घड़ी|क्लॉक/i },
  { key: 'calendar', label: 'Calendar', aliases: /\b(calendar|calender)\b|कैलेंडर/i },
  { key: 'calculator', label: 'Calculator', aliases: /\b(calculator|calc)\b|कैलकुलेटर/i },
  { key: 'chrome', label: 'Chrome', aliases: /\b(chrome|browser)\b|क्रोम/i },
  { key: 'telegram', label: 'Telegram', aliases: /\b(telegram)\b|टेलीग्राम/i },
  { key: 'gallery', label: 'Gallery', aliases: /\b(gallery|photos)\b|गैलरी/i },
  { key: 'phone', label: 'Phone Dialer', aliases: /\b(dialer|phone\s*app)\b|डायलर/i },
  { key: 'messages', label: 'Messages', aliases: /\b(messages?\s*app|sms\s*app)\b|मैसेज/i },
  { key: 'playstore', label: 'Play Store', aliases: /\b(play\s*store|playstore)\b|प्ले\s*स्टोर/i },
  { key: 'files', label: 'Files', aliases: /\b(file\s*manager|files)\b|फ़ाइल/i },
  { key: 'settings', label: 'Settings', aliases: /\b(settings?)\b|सेटिंग्स|सेटिंग/i },
];

const SETTINGS_PANELS: Array<{ key: string; label: string; aliases: RegExp }> = [
  { key: 'wifi', label: 'Wi-Fi Settings', aliases: /\b(wi[- ]?fi|hotspot)\b|वाईफाई/i },
  { key: 'bluetooth', label: 'Bluetooth Settings', aliases: /\b(bluetooth|bt)\b|ब्लूटूथ/i },
  { key: 'display', label: 'Display / Brightness Settings', aliases: /\b(brightness|display|screen)\b|ब्राइटनेस|स्क्रीन/i },
  { key: 'sound', label: 'Sound Settings', aliases: /\b(sound\s*settings?|ringtone)\b|साउंड/i },
  { key: 'airplane', label: 'Airplane Mode Settings', aliases: /\b(airplane|flight)\s*mode\b|एयरप्लेन/i },
  { key: 'battery', label: 'Battery Settings', aliases: /\b(battery)\b|बैटरी/i },
  { key: 'apps', label: 'Apps Settings', aliases: /\b(app\s*settings?|apps\s*info)\b/i },
];

export function formatTimeFriendly(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow =
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate();

  const timeStr = d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  if (isToday) return `aaj ${timeStr}`;
  if (isTomorrow) return `kal ${timeStr}`;
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ${timeStr}`;
}

/**
 * Parses natural Hinglish/Hindi/English times such as:
 * - "10 minute baad", "2 ghante baad", "30 sec baad"
 * - "7 baje", "subah 6:30 baje", "shaam 5 baje", "raat 9 baje", "kal subah 7 baje"
 * - "8:15 pm", "6 am", "tomorrow 9 am"
 */
export function parseNaturalTime(
  text: string,
  now = new Date()
): { triggerAtMs: number; hour: number; minute: number; matchedSnippet: string } | null {
  const lower = text.toLowerCase();

  // 1. Relative durations ("10 minute baad", "in 2 hours", "30 second baad")
  const relMatch =
    /\b(?:in\s+)?(\d+(?:\.\d+)?)\s*(sec(?:ond)?s?|sekand|min(?:ute)?s?|mint|minte|hr|hrs|hour?s?|ghant[ea]|ghanton)\s*(?:baad|later|me|mein|ka|ke|ki)?\b/i.exec(
      lower
    );
  if (relMatch) {
    const val = Number.parseFloat(relMatch[1]);
    const unit = relMatch[2].toLowerCase();
    if (Number.isFinite(val) && val > 0) {
      let addMs = val * 60_000;
      if (/^(sec|sekand)/.test(unit)) addMs = val * 1000;
      else if (/^(hr|hour|ghant)/.test(unit)) addMs = val * 3_600_000;
      const target = new Date(now.getTime() + addMs);
      return {
        triggerAtMs: target.getTime(),
        hour: target.getHours(),
        minute: target.getMinutes(),
        matchedSnippet: relMatch[0],
      };
    }
  }

  // 2. Clock times ("subah 6:30 baje", "raat 9 baje", "7:15 pm", "tomorrow 8 am")
  const isTomorrow = /\b(kal|tomorrow|agla\s*din)\b|कल/i.test(lower);
  const isMorning = /\b(subah|morning|am|a\.m\.)\b|सुबह/i.test(lower);
  const isAfternoon = /\b(dopahar|afternoon)\b|दोपहर/i.test(lower);
  const isEveningOrNight = /\b(shaam|sham|evening|raat|rat|night|pm|p\.m\.)\b|शाम|रात/i.test(lower);

  const bajeMatch =
    /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(?:baje|bje|am|pm|a\.m\.|p\.m\.|बजे)\b/i.exec(lower);
  if (!bajeMatch) return null;

  let hour = Number.parseInt(bajeMatch[1], 10);
  const minute = bajeMatch[2] ? Number.parseInt(bajeMatch[2], 10) : 0;
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || hour > 23 || minute > 59) {
    return null;
  }

  const hasExplicitAm = /\b(?:am|a\.m\.)\b/i.test(bajeMatch[0]);
  const hasExplicitPm = /\b(?:pm|p\.m\.)\b/i.test(bajeMatch[0]);

  if (hasExplicitPm && hour < 12) hour += 12;
  else if (hasExplicitAm && hour === 12) hour = 0;
  else if (!hasExplicitAm && !hasExplicitPm && hour <= 12) {
    if (isMorning && hour === 12) hour = 0;
    else if ((isEveningOrNight || (isAfternoon && hour < 12)) && hour < 12) {
      if (isAfternoon && hour >= 1 && hour <= 5) hour += 12;
      else if (isEveningOrNight) hour += 12;
    }
  }

  const target = new Date(now);
  target.setSeconds(0, 0);
  target.setHours(hour, minute, 0, 0);

  if (isTomorrow) {
    target.setDate(target.getDate() + 1);
  } else if (target.getTime() <= now.getTime()) {
    // If ambiguous "7 baje" already passed in AM, try PM same day before rolling to tomorrow
    if (!hasExplicitAm && !hasExplicitPm && !isMorning && !isEveningOrNight && hour < 12) {
      const pmCandidate = new Date(target);
      pmCandidate.setHours(hour + 12, minute, 0, 0);
      if (pmCandidate.getTime() > now.getTime()) {
        return {
          triggerAtMs: pmCandidate.getTime(),
          hour: pmCandidate.getHours(),
          minute: pmCandidate.getMinutes(),
          matchedSnippet: bajeMatch[0],
        };
      }
    }
    target.setDate(target.getDate() + 1);
  }

  return {
    triggerAtMs: target.getTime(),
    hour: target.getHours(),
    minute: target.getMinutes(),
    matchedSnippet: bajeMatch[0],
  };
}

function cleanReminderTitle(raw: string): string {
  const cleaned = raw
    .replace(/\b(mujhe|muze|hamko|hume|please|plz|yaad\s*dila\s*dena|yaad\s*dilana|yaad\s*dila\s*do|remind\s*me|remind\s*karna|remind\s*karo|remind\s*kar\s*do|remind|reminde|reminder\s*laga\s*do|reminder\s*lagao|reminder\s*set\s*karo|reminder|set\s*a?|ki|ke|ka|ko|hai|hain|at|to|for|in|kal|aaj|subah|shaam|sham|raat|rat|dopahar|morning|evening|night|afternoon|tomorrow|today|baad|later|mein|me|lagao|laga\s*do|set\s*karo|dena)\b/gi, ' ')
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:baje|bje|am|pm|a\.m\.|p\.m\.)?\b/gi, ' ')
    .replace(/\b\d+\s*(?:sec(?:ond)?s?|sekand|min(?:ute)?s?|mint|minte|hr|hrs|hour?s?|ghant[ea]|ghanton)\b/gi, ' ')
    .replace(/[,.:;!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : 'Scheduled Reminder';
}

function extractPhoneDigits(text: string): string | undefined {
  const m = /(\+?\d[\d\s-]{8,14}\d)/.exec(text);
  if (!m) return undefined;
  const digits = m[1].replace(/[^\d+]/g, '');
  const rawOnly = digits.replace(/\+/g, '');
  if (rawOnly.length < 10) return undefined;
  if (rawOnly.length === 10 && !digits.startsWith('+')) {
    return `91${rawOnly}`;
  }
  return rawOnly;
}

/**
 * Parses a natural user message into an executable phone command if it clearly
 * asks to control the phone, send a WhatsApp message, or set a reminder/alarm/timer.
 * Returns null for regular Q&A / chat messages so normal AI conversation stays untouched.
 */
export function parsePhoneCommand(rawText: string, now = new Date()): ParsedPhoneCommand | null {
  const text = String(rawText || '').trim();
  if (!text || text.length < 4 || text.length > 260) return null;
  const lower = text.toLowerCase();

  // 1. List / clear reminders
  if (/\b(mere|my|all|saare|sare|sabhi)\s+reminders?\s*(dikhao|batao|list|show|check|kya\s*hai)\b/i.test(lower)) {
    return {
      type: 'list_reminders',
      replyText: 'Aapke active reminders check kar raha hoon.',
    };
  }
  if (/\b(clear|delete|hatao|hatado|cancel|remove)\s+(all\s+|saare\s+|sare\s+|sabhi\s+)?reminders?\b/i.test(lower)) {
    return {
      type: 'clear_reminders',
      replyText: 'Saare reminders hata diye gaye hain.',
    };
  }

  // 1b. Accessibility permission setup (spoken/typed, zero extra UI buttons)
  if (
    /\b(accessibility|acsebility|accesibility|accessiblity)\b|एक्सेसिबिलिटी/i.test(lower) &&
    /\b(on|enable|allow|permission|parmession|kholo|open|setup|set|do|karo|de|settings?)\b|चालू|खोलो|परमिशन/i.test(
      lower
    )
  ) {
    return {
      type: 'accessibility_setup',
      replyText:
        'Accessibility settings khol raha hoon. Wahan "Xenosh" ko On kar dijiye — phir Back, Home, Screenshot, Lock Screen aur dono Volume button dabakar voice mode turant start ho jayega!',
    };
  }

  // 1c. Power-button long-press Digital Assistant setup
  if (
    /\b(power\s*(?:button|bottom|btn)|default\s*assistant|digital\s*assistant)\b/i.test(lower) &&
    /\b(on|enable|setup|set|banao|karo|open|kholo|wake|long|press|tap|assistant)\b/i.test(lower)
  ) {
    return {
      type: 'assistant_setup',
      replyText:
        'Default Digital Assistant settings khol raha hoon. Wahan Xenosh ko Default Digital Assistant select kar dijiye — phir jab bhi aap Power button long-press karoge, Xenosh turant sunne ke liye ready open hoga!',
    };
  }

  // 1d. Accessibility global phone navigation actions
  if (/\b(screenshot|screen\s*shot)\s*(lo|le\s*lo|capture|take|karo|kheencho)?\b|स्क्रीनशॉट/i.test(lower)) {
    return {
      type: 'system_action',
      systemActionKey: 'screenshot',
      replyText: 'Screenshot le liya hai!',
    };
  }
  if (/\b(lock\s*screen|screen\s*lock|phone\s*lock\s*karo)\b|स्क्रीन\s*लॉक/i.test(lower)) {
    return {
      type: 'system_action',
      systemActionKey: 'lock_screen',
      replyText: 'Screen lock kar raha hoon.',
    };
  }
  if (/\b(quick\s*settings?|control\s*center|notification\s*panel|notifications?)\s*(kholo|open|dikhao|niche\s*karo)\b/i.test(lower)) {
    const isQuick = /quick|control/i.test(lower);
    return {
      type: 'system_action',
      systemActionKey: isQuick ? 'quick_settings' : 'notifications',
      replyText: isQuick ? 'Quick settings khol raha hoon.' : 'Notifications khol raha hoon.',
    };
  }
  if (/^(?:go\s+)?(?:back|peeche|piche)(?:\s+karo|\s+jao)?$/i.test(lower.trim())) {
    return {
      type: 'system_action',
      systemActionKey: 'back',
      replyText: 'Back kar diya.',
    };
  }
  if (/^(?:go\s+)?home(?:\s+screen|\s+jao|\s+karo|\s+pe\s+jao)?$/i.test(lower.trim())) {
    return {
      type: 'system_action',
      systemActionKey: 'home',
      replyText: 'Home screen par aa gaya.',
    };
  }
  if (/\b(recent\s*apps?|recents?)\s*(dikhao|kholo|open|karo)?\b/i.test(lower)) {
    return {
      type: 'system_action',
      systemActionKey: 'recents',
      replyText: 'Recent apps khol raha hoon.',
    };
  }

  // 2. Flashlight / Torch
  if (/\b(flashlight|flash\s*light|torch)\b|टॉर्च|फ्लैशलाइट/i.test(lower)) {
    const turnOff = /\b(off|band|bujha|stop|close|disable)\b|बंद/i.test(lower);
    const turnOn = /\b(on|chalu|jala|start|open|enable)\b|चालू|ऑन/i.test(lower);
    if (turnOff || turnOn) {
      const enabled = turnOn && !turnOff;
      return {
        type: 'flashlight',
        enabled,
        replyText: enabled ? 'Torch on kar diya hai!' : 'Torch band kar diya hai!',
      };
    }
  }

  // 3. Volume control
  if (/\b(volume|awaaz|awaz|sound)\b|आवाज़|वॉल्यूम/i.test(lower) && /\b(up|badhao|badha|tez|increase|high|down|kam|dheere|decrease|low|mute|unmute|chup|band)\b|बढ़ा|कम|म्यूट/i.test(lower)) {
    if (/\bunmute\b/i.test(lower)) {
      return { type: 'volume', volumeAction: 'unmute', replyText: 'Phone unmute kar diya hai.' };
    }
    if (/\b(mute|chup|band)\b|म्यूट/i.test(lower)) {
      return { type: 'volume', volumeAction: 'mute', replyText: 'Phone mute kar diya hai.' };
    }
    if (/\b(up|badhao|badha|tez|increase|high)\b|बढ़ा/i.test(lower)) {
      return { type: 'volume', volumeAction: 'up', replyText: 'Volume badha diya hai.' };
    }
    return { type: 'volume', volumeAction: 'down', replyText: 'Volume kam kar diya hai.' };
  }

  // 4. Reminder ("mujhe 7 baje remind karna ki padhai hai", "10 minute baad paani pina hai")
  if (/\b(remind|reminde|reminder|yaad\s*dila|yaaddila)\b|रिमाइंडर|याद\s*दिला/i.test(lower)) {
    const parsedTime = parseNaturalTime(text, now);
    if (!parsedTime) {
      return {
        type: 'reminder',
        needsFollowUp: true,
        replyText: 'Zaroor! Kitne baje aur kis kaam ke liye remind karna hai? Jaise bol sakte ho: "7 baje padhai ka reminder lagao".',
      };
    }
    const title = cleanReminderTitle(text);
    const whenStr = formatTimeFriendly(parsedTime.triggerAtMs);
    return {
      type: 'reminder',
      reminderTitle: title,
      triggerAtMs: parsedTime.triggerAtMs,
      hour: parsedTime.hour,
      minute: parsedTime.minute,
      replyText: `Done! Maine ${whenStr} ke liye reminder set kar diya hai: "${title}". Time hote hi main aapko remind kar dunga!`,
    };
  }

  // 5. Alarm ("subah 6 baje alarm lagao", "set alarm for 7 am")
  if (/\balarm\b|अलार्म/i.test(lower) && /\b(laga|lagao|set|baje|bje|am|pm|subah|raat|shaam|kal)\b|लगा|सेट/i.test(lower)) {
    const parsedTime = parseNaturalTime(text, now);
    if (!parsedTime) {
      return {
        type: 'alarm',
        needsFollowUp: true,
        replyText: 'Kitne baje ka alarm lagana hai? Jaise: "subah 6 baje alarm lagao".',
      };
    }
    const label = cleanReminderTitle(text.replace(/\balarm\b/gi, '')) || 'Xenosh Alarm';
    const whenStr = formatTimeFriendly(parsedTime.triggerAtMs);
    return {
      type: 'alarm',
      hour: parsedTime.hour,
      minute: parsedTime.minute,
      label: label === 'Scheduled Reminder' ? 'Xenosh Alarm' : label,
      triggerAtMs: parsedTime.triggerAtMs,
      replyText: `Done! ${whenStr} ka alarm set karne ke liye Clock khol diya hai.`,
    };
  }

  // 6. Timer ("5 minute ka timer lagao", "set 30 second timer")
  if (/\btimer\b|टाइमर/i.test(lower)) {
    const rel = /\b(\d+)\s*(sec(?:ond)?s?|sekand|min(?:ute)?s?|mint|hr|hrs|hour?s?|ghant[ea])\b/i.exec(lower);
    if (!rel) {
      return {
        type: 'timer',
        needsFollowUp: true,
        replyText: 'Kitne minute ya second ka timer lagana hai?',
      };
    }
    const val = Number.parseInt(rel[1], 10);
    const unit = rel[2].toLowerCase();
    const seconds = /^(sec|sekand)/.test(unit)
      ? val
      : /^(hr|hour|ghant)/.test(unit)
      ? val * 3600
      : val * 60;
    return {
      type: 'timer',
      seconds,
      label: 'Xenosh Timer',
      triggerAtMs: now.getTime() + seconds * 1000,
      replyText: `Done! ${val} ${/^(sec|sekand)/.test(unit) ? 'second' : /^(hr|hour|ghant)/.test(unit) ? 'ghante' : 'minute'} ka timer set kar diya hai.`,
    };
  }

  // 7. WhatsApp message ("Rahul ko WhatsApp pe message bhejo ki hello", "9876543210 pe WhatsApp bhejo hi")
  if (
    /\b(whatsapp|watsep|watsapp|whatsap|whats\s*app)\b|व्हाट्सएप|व्हाट्सऐप/i.test(lower) &&
    /\b(message|massage|msg|bhejo|bhej|send|karna|likho|text|bolo|bolna)\b|मैसेज|भेज/i.test(lower)
  ) {
    const phone = extractPhoneDigits(text);
    let messageBody = '';
    const msgSplit =
      /\b(?:message|massage|msg|bhejo|bhej\s*do|send|text|bolo|bolna|likho|ki|that)\b\s*[:,-]?\s+([\s\S]+)$/i.exec(
        text
      );
    if (msgSplit) {
      messageBody = msgSplit[1]
        .replace(/^(?:ki|that|karna\s*hai|bhejna\s*hai|kar\s*do|on\s*whatsapp|pe|par|se)\s+/i, '')
        .replace(/\b(?:on|pe|par|se)?\s*(?:whatsapp|watsep|watsapp|whatsap)\b/gi, '')
        .replace(/\b(?:karna|bhejna|bhejni|karni|likhna|kar\s*do|bhej\s*do|hai|he|h)\s*$/i, '')
        .replace(/^(?:karna|bhejna|hai|he|se|pe|par)\b\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
    }
    const contactMatch = /^([a-zA-Z\u0900-\u097F]+(?:\s+[a-zA-Z\u0900-\u097F]+)?)\s+ko\b/i.exec(text);
    const contactName =
      contactMatch && !/^(usko|use|unko|mujhe|whatsapp|watsep|watsapp)$/i.test(contactMatch[1])
        ? contactMatch[1].trim()
        : undefined;

    if (
      !messageBody ||
      messageBody.length < 2 ||
      /^(hai|he|karna|karna hai|bhejna|bhejna hai|message|massage|msg|whatsapp|watsep|watsapp|se|pe|par)$/i.test(
        messageBody
      )
    ) {
      return {
        type: 'whatsapp',
        phone,
        contactName,
        needsFollowUp: true,
        replyText: contactName
          ? `Zaroor! ${contactName} ko WhatsApp par kya message bhejna hai?`
          : 'Zaroor! Kisko aur kya WhatsApp message bhejna hai? Number aur message bol dijiye, main turant WhatsApp khol dunga!',
      };
    }

    return {
      type: 'whatsapp',
      phone,
      contactName,
      message: messageBody,
      replyText: phone
        ? `WhatsApp par "${messageBody}" ready hai — bas Send tap kar dijiye!`
        : contactName
        ? `${contactName} ke liye WhatsApp message "${messageBody}" ready hai — contact select karke Send tap kar dijiye!`
        : `WhatsApp message "${messageBody}" ready hai — contact select karke Send tap kar dijiye!`,
    };
  }

  // 8. Phone Call ("9876543210 pe call lagao")
  if (/\b(call|dial|phone\s*lagao)\b|कॉल/i.test(lower) && extractPhoneDigits(text)) {
    const phone = extractPhoneDigits(text)!;
    return {
      type: 'call',
      phone,
      replyText: `${phone} dialer mein khol diya hai.`,
    };
  }

  // 9. SMS ("9876543210 ko SMS bhejo hi")
  if (/\bsms\b/i.test(lower) && /\b(send|bhejo|message|msg)\b/i.test(lower)) {
    const phone = extractPhoneDigits(text);
    const msgMatch = /\b(?:bhejo|send|sms)\b\s*[:,-]?\s+([\s\S]+)$/i.exec(text);
    const message = msgMatch ? msgMatch[1].replace(/\b(?:ko|pe|par)\b/gi, '').trim() : '';
    return {
      type: 'sms',
      phone,
      message,
      replyText: 'SMS composer khol diya hai.',
    };
  }

  // 10. Open Settings panels ("Wi-Fi settings kholo", "Bluetooth open karo")
  const hasOpenVerb = /\b(open|kholo|khol|chalu|start|launch|show)\b|खोलो|खोल/i.test(lower);
  if (hasOpenVerb) {
    for (const sp of SETTINGS_PANELS) {
      if (sp.aliases.test(lower)) {
        return {
          type: 'open_settings',
          settingKey: sp.key,
          appLabel: sp.label,
          replyText: `${sp.label} khol raha hoon.`,
        };
      }
    }
    // 11. Open Known Apps ("YouTube kholo", "WhatsApp open karo", "Camera kholo")
    for (const app of KNOWN_APPS) {
      if (app.aliases.test(lower)) {
        return {
          type: 'open_app',
          appKey: app.key,
          appLabel: app.label,
          replyText: `${app.label} khol raha hoon.`,
        };
      }
    }
  }

  return null;
}

function getAndroidBridge(): any | null {
  if (typeof window === 'undefined') return null;
  return (window as any).NovaAndroidBridge || null;
}

/**
 * Executes a parsed phone command cleanly without extra buttons.
 * Uses native Android bridge inside the APK and safe Web fallbacks in the browser.
 */
export function executePhoneCommand(
  cmd: ParsedPhoneCommand,
  onScheduleReminder?: (title: string, triggerAtMs: number) => void,
  onClearReminders?: () => void
): { executed: boolean; detail?: string } {
  if (cmd.needsFollowUp) return { executed: false };
  const bridge = getAndroidBridge();

  switch (cmd.type) {
    case 'reminder': {
      if (cmd.reminderTitle && cmd.triggerAtMs) {
        onScheduleReminder?.(cmd.reminderTitle, cmd.triggerAtMs);
        return { executed: true };
      }
      return { executed: false };
    }
    case 'clear_reminders': {
      onClearReminders?.();
      return { executed: true };
    }
    case 'list_reminders':
      return { executed: true };

    case 'alarm': {
      if (bridge && typeof bridge.setAlarm === 'function' && cmd.hour !== undefined && cmd.minute !== undefined) {
        const ok = Boolean(bridge.setAlarm(cmd.hour, cmd.minute, cmd.label || 'Xenosh Alarm'));
        if (ok) return { executed: true };
      }
      // Web/fallback: also schedule an in-app Xenosh reminder so the user never misses it
      if (cmd.triggerAtMs) {
        onScheduleReminder?.(cmd.label || 'Xenosh Alarm', cmd.triggerAtMs);
      }
      return { executed: true };
    }

    case 'timer': {
      if (bridge && typeof bridge.setTimer === 'function' && cmd.seconds) {
        const ok = Boolean(bridge.setTimer(cmd.seconds, cmd.label || 'Xenosh Timer'));
        if (ok) return { executed: true };
      }
      if (cmd.triggerAtMs) {
        onScheduleReminder?.(cmd.label || 'Xenosh Timer', cmd.triggerAtMs);
      }
      return { executed: true };
    }

    case 'whatsapp': {
      const cleanPhone = (cmd.phone || '').replace(/[^\d]/g, '');
      const msg = cmd.message || '';
      if (bridge && typeof bridge.openWhatsApp === 'function') {
        const ok = Boolean(bridge.openWhatsApp(cleanPhone, msg));
        if (ok) return { executed: true };
      }
      const url = cleanPhone
        ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
        : `https://wa.me/?text=${encodeURIComponent(msg)}`;
      try {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } catch {}
      return { executed: true, detail: url };
    }

    case 'call': {
      const cleanPhone = (cmd.phone || '').replace(/[^\d+]/g, '');
      if (!cleanPhone) return { executed: false };
      if (bridge && typeof bridge.dialPhone === 'function') {
        const ok = Boolean(bridge.dialPhone(cleanPhone));
        if (ok) return { executed: true };
      }
      try {
        window.location.href = `tel:${cleanPhone}`;
      } catch {}
      return { executed: true };
    }

    case 'sms': {
      const cleanPhone = (cmd.phone || '').replace(/[^\d+]/g, '');
      const msg = cmd.message || '';
      if (bridge && typeof bridge.sendSms === 'function') {
        const ok = Boolean(bridge.sendSms(cleanPhone, msg));
        if (ok) return { executed: true };
      }
      try {
        window.location.href = `sms:${cleanPhone}?body=${encodeURIComponent(msg)}`;
      } catch {}
      return { executed: true };
    }

    case 'accessibility_setup': {
      if (bridge && typeof bridge.openAccessibilitySettings === 'function') {
        const ok = Boolean(bridge.openAccessibilitySettings());
        if (ok) return { executed: true };
      }
      return {
        executed: false,
        detail:
          'Accessibility permission Xenosh Android APK mein milti hai. APK mein bolkar "accessibility on karo" kaho.',
      };
    }

    case 'assistant_setup': {
      if (bridge && typeof bridge.openAssistantSettings === 'function') {
        const ok = Boolean(bridge.openAssistantSettings());
        if (ok) return { executed: true };
      }
      return {
        executed: false,
        detail:
          'Power-button long-press setup ke liye Android APK mein Settings → Apps → Default apps → Digital assistant app mein Xenosh select karo.',
      };
    }

    case 'system_action': {
      if (bridge && typeof bridge.performSystemAction === 'function' && cmd.systemActionKey) {
        const ok = Boolean(bridge.performSystemAction(cmd.systemActionKey));
        if (ok) return { executed: true };
        if (typeof bridge.isAccessibilityEnabled === 'function' && !bridge.isAccessibilityEnabled()) {
          bridge.openAccessibilitySettings?.();
          return {
            executed: false,
            detail:
              'Yeh action karne ke liye pehle Accessibility settings mein Xenosh ko On kar dijiye. Maine settings khol di hain!',
          };
        }
      }
      return {
        executed: false,
        detail: 'Yeh phone control action Xenosh Android APK mein Accessibility on karne ke baad kaam karta hai.',
      };
    }

    case 'flashlight': {
      if (bridge && typeof bridge.setFlashlight === 'function') {
        return { executed: Boolean(bridge.setFlashlight(Boolean(cmd.enabled))) };
      }
      return {
        executed: false,
        detail: 'Flashlight control Xenosh Android APK mein directly kaam karta hai.',
      };
    }

    case 'volume': {
      if (bridge && typeof bridge.adjustVolume === 'function' && cmd.volumeAction) {
        return { executed: Boolean(bridge.adjustVolume(cmd.volumeAction)) };
      }
      return {
        executed: false,
        detail: 'Volume control Xenosh Android APK mein directly kaam karta hai.',
      };
    }

    case 'open_settings': {
      if (bridge && typeof bridge.openSystemSettings === 'function' && cmd.settingKey) {
        return { executed: Boolean(bridge.openSystemSettings(cmd.settingKey)) };
      }
      return {
        executed: false,
        detail: 'Device settings Xenosh Android APK mein directly khulti hain.',
      };
    }

    case 'open_app': {
      if (bridge && typeof bridge.openApp === 'function' && cmd.appKey) {
        const ok = Boolean(bridge.openApp(cmd.appKey));
        if (ok) return { executed: true };
      }
      const webFallbacks: Record<string, string> = {
        whatsapp: 'https://web.whatsapp.com',
        youtube: 'https://www.youtube.com',
        instagram: 'https://www.instagram.com',
        spotify: 'https://open.spotify.com',
        maps: 'https://www.google.com/maps',
        telegram: 'https://web.telegram.org',
      };
      const fallbackUrl = cmd.appKey ? webFallbacks[cmd.appKey] : undefined;
      if (fallbackUrl) {
        try {
          const a = document.createElement('a');
          a.href = fallbackUrl;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        } catch {}
        return { executed: true, detail: fallbackUrl };
      }
      return {
        executed: false,
        detail: `${cmd.appLabel || 'Yeh app'} Xenosh Android APK mein directly khulta hai.`,
      };
    }
  }
}
