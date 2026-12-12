export interface StopWordHit {
  id: 'vpn' | 'mat' | 'adult' | 'scam' | 'custom';
  label: string;
}

const SEPARATOR = '[\\s.*_\\-·•|/\\\\+]*';

/**
 * Латиница, которой чаще всего подменяют кириллицу, плюс «vpn» → «впн».
 * Пробелы и точки между буквами не мешают: «v p n», «х.у.й».
 */
const FOLD: Record<string, string> = {
  a: 'а',
  b: 'б',
  c: 'с',
  d: 'д',
  e: 'е',
  f: 'ф',
  g: 'г',
  h: 'х',
  i: 'и',
  j: 'й',
  k: 'к',
  l: 'л',
  m: 'м',
  n: 'н',
  o: 'о',
  p: 'п',
  q: 'к',
  r: 'р',
  s: 'с',
  t: 'т',
  u: 'у',
  v: 'в',
  w: 'в',
  x: 'х',
  y: 'у',
  z: 'з',
  '0': 'о',
  '1': 'и',
  '3': 'з',
  '4': 'ч',
  '6': 'б',
};

export function foldModerationText(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[a-z0-9]/g, (ch) => FOLD[ch] || ch);
}

/** Корень с границей слова и необязательными разделителями между буквами. */
function rooted(root: string): RegExp {
  const parts = [...root].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?:^|[^a-zа-яё0-9])${parts.join(SEPARATOR)}`, 'i');
}

/** Слитно или через точку/дефис: vpn, впн, v.p.n. Пробел здесь не разделитель — иначе «в пн» ложно срабатывает. */
const VPN_GLUED = /(?:^|[^a-zа-яё0-9])[vв][.*_\-·•|/\\+]*[pп][.*_\-·•|/\\+]*[nн]/i;
/** Каждая буква отдельным словом: «v p n», «в п н». */
const VPN_SPACED = /(?:^|[^a-zа-яё0-9])[vв]\s+[pп]\s+[nн](?:[^a-zа-яё0-9]|$)/i;

function matchesVpn(text: string): boolean {
  return VPN_GLUED.test(text) || VPN_SPACED.test(text);
}

const RULES: Array<{ id: StopWordHit['id']; label: string; test: (folded: string, raw: string) => boolean }> = [
  {
    id: 'vpn',
    label: 'VPN',
    test: (folded, raw) =>
      matchesVpn(raw) ||
      matchesVpn(folded) ||
      rooted('прокси').test(folded) ||
      rooted('proxy').test(raw) ||
      /обход[\s.\-]*блокиров/i.test(folded) ||
      rooted('wireguard').test(raw) ||
      rooted('shadowsocks').test(raw) ||
      rooted('v2ray').test(raw) ||
      rooted('openvpn').test(raw),
  },
  {
    id: 'mat',
    label: 'мат',
    test: (folded) =>
      [
        'хуй',
        'хуе',
        'хуя',
        'хуи',
        'пизд',
        'пидор',
        'пидар',
        'пидр',
        'еба',
        'ебл',
        'ебу',
        'ебан',
        'бляд',
        'блят',
        'бля',
        'мудак',
        'мудил',
        'гондон',
        'шлюх',
        'заеб',
        'охуе',
        'охуи',
        'нахуй',
        'похуй',
        'долбоеб',
        'сука',
        'суки',
        'суку',
      ].some((root) => rooted(root).test(folded)) ||
      /(?:^|[^а-яё])хер(?!с)/i.test(folded),
  },
  {
    id: 'adult',
    label: '18+',
    test: (folded, raw) =>
      ['порно', 'порнух', 'эротик', 'интим', 'эскорт', 'онлифанс', 'нюдс', 'вебкам'].some((root) =>
        rooted(root).test(folded),
      ) ||
      rooted('секс').test(folded) ||
      rooted('onlyfans').test(raw) ||
      rooted('webcam').test(raw) ||
      /18\s*\+|18\s*плюс/i.test(raw),
  },
  {
    id: 'scam',
    label: 'скам/казино',
    test: (folded, raw) =>
      rooted('казино').test(folded) ||
      rooted('букмекер').test(folded) ||
      /1[\s.\-]*[xх][\s.\-]*bet/i.test(raw) ||
      rooted('1хбет').test(folded) ||
      /без[\s.\-]*вложен/i.test(folded) ||
      /ставк\p{L}*[\s.\-]*на[\s.\-]*спорт/iu.test(folded) ||
      /спортив\p{L}*[\s.\-]*ставк/iu.test(folded) ||
      /гарантирован\p{L}*[\s.\-]*(?:доход|заработок)/iu.test(folded),
  },
];

export function findStopWords(text: string, extra: string[] = []): StopWordHit[] {
  const raw = String(text || '').toLowerCase().replace(/ё/g, 'е');
  const folded = foldModerationText(text);
  const hits: StopWordHit[] = [];

  for (const rule of RULES) {
    if (rule.test(folded, raw)) hits.push({ id: rule.id, label: rule.label });
  }

  const custom = extra
    .map((word) => foldModerationText(word).trim())
    .filter((word) => word.length >= 3);
  if (custom.some((word) => rooted(word).test(folded))) {
    hits.push({ id: 'custom', label: 'стоп-слово' });
  }

  return hits;
}

export function stopWordLabels(text: string, extra: string[] = []): string[] {
  return findStopWords(text, extra).map((hit) => hit.label);
}
