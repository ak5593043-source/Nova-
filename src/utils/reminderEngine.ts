/**
 * Persistent reminder scheduler for both Web (localStorage + Notifications + voice alert)
 * and Android APK (AlarmManager + BroadcastReceiver local notification even when closed).
 */

export interface StoredReminder {
  id: string;
  title: string;
  triggerAtMs: number;
  createdAtMs: number;
  fired: boolean;
}

const STORAGE_PREFIX = 'xenosh_reminders_v1:';

function storageKey(uid?: string | null): string {
  return `${STORAGE_PREFIX}${uid || 'guest'}`;
}

export function loadReminders(uid?: string | null): StoredReminder[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(storageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is StoredReminder =>
        Boolean(r) &&
        typeof r.id === 'string' &&
        typeof r.title === 'string' &&
        typeof r.triggerAtMs === 'number'
    );
  } catch {
    return [];
  }
}

export function saveReminders(reminders: StoredReminder[], uid?: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(storageKey(uid), JSON.stringify(reminders.slice(-100)));
  } catch {}
}

export function addReminder(
  title: string,
  triggerAtMs: number,
  uid?: string | null
): StoredReminder {
  const reminder: StoredReminder = {
    id: `rem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: title.trim() || 'Scheduled Reminder',
    triggerAtMs,
    createdAtMs: Date.now(),
    fired: false,
  };
  const current = loadReminders(uid).filter((r) => !r.fired || Date.now() - r.triggerAtMs < 86_400_000);
  current.push(reminder);
  saveReminders(current, uid);

  // Request web notification permission gently (non-blocking)
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }

  // Schedule native Android AlarmManager notification so reminder fires even if app is closed
  try {
    const bridge = (window as any)?.NovaAndroidBridge;
    if (bridge && typeof bridge.scheduleReminder === 'function') {
      bridge.scheduleReminder(reminder.id, reminder.title, reminder.triggerAtMs);
    }
  } catch {}

  return reminder;
}

export function clearAllReminders(uid?: string | null): void {
  const existing = loadReminders(uid);
  try {
    const bridge = (window as any)?.NovaAndroidBridge;
    if (bridge && typeof bridge.cancelReminder === 'function') {
      for (const r of existing) {
        bridge.cancelReminder(r.id);
      }
    }
  } catch {}
  saveReminders([], uid);
}

export function getUpcomingReminders(uid?: string | null): StoredReminder[] {
  const now = Date.now();
  return loadReminders(uid)
    .filter((r) => !r.fired && r.triggerAtMs > now - 60_000)
    .sort((a, b) => a.triggerAtMs - b.triggerAtMs);
}

export function checkAndMarkDueReminders(uid?: string | null): StoredReminder[] {
  const all = loadReminders(uid);
  const now = Date.now();
  const due: StoredReminder[] = [];
  let changed = false;

  for (const r of all) {
    if (!r.fired && r.triggerAtMs <= now) {
      r.fired = true;
      due.push(r);
      changed = true;
    }
  }

  if (changed) {
    saveReminders(all, uid);
  }
  return due;
}
