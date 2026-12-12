export const DEFAULT_DAILY_LISTING_LIMIT = 5;
export const DEFAULT_DUPLICATE_WINDOW_HOURS = 24;
export const DEFAULT_DAILY_WINDOW_HOURS = 24;

/** Нижний порог похожести заголовка (1 — полное совпадение). */
const SIMILARITY_THRESHOLD = 0.85;
/** «Реклама бота» внутри «Реклама бота 2», если длины близки. */
const CONTAINMENT_RATIO = 0.8;

export function normalizeListingTitle(title: string): string {
  return String(title || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let prev = new Array(b.length + 1);
  let curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[b.length];
}

export function titlesAreNearDuplicate(a: string, b: string): boolean {
  const na = normalizeListingTitle(a);
  const nb = normalizeListingTitle(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length < 3 || nb.length < 3) return false;

  const [shorter, longer] = na.length <= nb.length ? [na, nb] : [nb, na];
  if (longer.includes(shorter) && shorter.length / longer.length >= CONTAINMENT_RATIO) {
    return true;
  }
  if (longer.length > 200) return false;
  const dist = levenshtein(na, nb);
  return 1 - dist / longer.length >= SIMILARITY_THRESHOLD;
}

export function duplicateListingMessage(hours: number): string {
  const h = Math.max(1, Math.round(hours));
  return `Похожее объявление уже было опубликовано за последние ${h} ч. Измените заголовок или подождите.`;
}

export function dailyListingLimitMessage(limit: number): string {
  const n = Math.max(1, Math.round(limit));
  return `Можно опубликовать не больше ${n} объявлений за 24 часа. Попробуйте позже.`;
}

export interface RecentListingTitle {
  title: string;
  createdAt: Date | string;
}

export function listingSpamViolation(input: {
  title: string;
  recent: RecentListingTitle[];
  now?: Date;
  dailyLimit: number;
  duplicateWindowHours: number;
  dailyWindowHours?: number;
}): { code: 'duplicate' | 'daily_limit'; message: string } | null {
  const nowMs = (input.now ?? new Date()).getTime();
  const dailyWindowHours = input.dailyWindowHours ?? DEFAULT_DAILY_WINDOW_HOURS;
  const dupSince =
    input.duplicateWindowHours > 0 ? nowMs - input.duplicateWindowHours * 60 * 60 * 1000 : null;
  const daySince = dailyWindowHours > 0 ? nowMs - dailyWindowHours * 60 * 60 * 1000 : null;

  const inWindow = (createdAt: Date | string, since: number | null) => {
    if (since == null) return false;
    const ts = new Date(createdAt).getTime();
    return Number.isFinite(ts) && ts >= since;
  };

  if (dupSince != null) {
    const duplicate = input.recent.some(
      (item) => inWindow(item.createdAt, dupSince) && titlesAreNearDuplicate(input.title, item.title),
    );
    if (duplicate) {
      return {
        code: 'duplicate',
        message: duplicateListingMessage(input.duplicateWindowHours),
      };
    }
  }

  if (input.dailyLimit > 0 && daySince != null) {
    const postedToday = input.recent.filter((item) => inWindow(item.createdAt, daySince)).length;
    if (postedToday >= input.dailyLimit) {
      return {
        code: 'daily_limit',
        message: dailyListingLimitMessage(input.dailyLimit),
      };
    }
  }

  return null;
}
