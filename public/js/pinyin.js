/**
 * Pinyin tone-colorizer, Mandarin TTS speaker, and Chinese text helpers
 */

const TONE_1 = /[āēīōūǖĀĒĪŌŪǕ]/;
const TONE_2 = /[áéíóúǘÁÉÍÓÚǗ]/;
const TONE_3 = /[ǎěǐǒǔǚǍĚǏǑǓǙ]/;
const TONE_4 = /[àèìòùǜÀÈÌÒÙǛ]/;

export const TONE_KEYS = [
  'ā', 'á', 'ǎ', 'à',
  'ē', 'é', 'ě', 'è',
  'ī', 'í', 'ǐ', 'ì',
  'ō', 'ó', 'ǒ', 'ò',
  'ū', 'ú', 'ǔ', 'ù',
  'ǖ', 'ǘ', 'ǚ', 'ǜ',
];

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function detectTone(syllable) {
  if (TONE_1.test(syllable)) return 1;
  if (TONE_2.test(syllable)) return 2;
  if (TONE_3.test(syllable)) return 3;
  if (TONE_4.test(syllable)) return 4;
  return 5;
}

/**
 * Renders Pinyin string with each syllable colored by its Mandarin tone (1-4 + neutral).
 */
export function renderColoredPinyin(pinyin) {
  const raw = String(pinyin || '').trim();
  if (!raw) return '';
  const tokens = raw.split(/(\s+|[,/·;]+)/);
  const html = tokens.map((tok) => {
    if (!tok || /^(\s+|[,/·;]+)$/.test(tok)) return escapeHtml(tok);
    const tone = detectTone(tok);
    return `<span class="tone-${tone}">${escapeHtml(tok)}</span>`;
  }).join('');
  return `<span class="pinyin-text">${html}</span>`;
}

/**
 * Strips diacritics from Pinyin for forgiving search (e.g. searching "niujin" or "diyu" matches "dì yù").
 */
export function stripPinyinTones(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function hasHanzi(str) {
  return /[\u4e00-\u9fff]/.test(String(str || ''));
}

export function countHanzi(str) {
  const m = String(str || '').match(/[\u4e00-\u9fff]/g);
  return m ? m.length : 0;
}

/**
 * Ensures MM/DD dates include a 4-digit year (defaults to 2026, e.g. "11/12" -> "11/12/2026").
 * Leaves dates that already have a year (e.g. "11/12/2026" or "12/05/2025") untouched.
 */
export function normalizeDateWithYear(str, defaultYear = '2026') {
  const raw = String(str ?? '').trim();
  if (!raw) return '';
  return raw.replace(/(^|[^0-9/])(\d{1,2}\/\d{1,2})(?=$|[^0-9/])/g, `$1$2/${defaultYear}`);
}

/**
 * Detects legacy Obsidian shorthand sources like "Yt 11/18", "Yt 11/18/2026", "Yt Comment 11/11".
 */
export function isShorthandYtSource(str) {
  return /^(?:yt|youtube)(?:\s+comment)?\s+\d{1,2}\/\d{1,2}/i.test(String(str || '').trim());
}

/**
 * Speaks Mandarin Chinese using Web Speech API (prefers zh-CN / Ting-Ting / Meijia voices).
 */
export function speakChinese(text, rate = 0.9) {
  if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(String(text));
    utter.lang = 'zh-CN';
    utter.rate = rate;
    const voices = window.speechSynthesis.getVoices() || [];
    const zhVoice =
      voices.find((v) => /^zh[-_]CN/i.test(v.lang)) ||
      voices.find((v) => /^zh/i.test(v.lang));
    if (zhVoice) utter.voice = zhVoice;
    window.speechSynthesis.speak(utter);
  } catch (err) {
    console.warn('[Biji] TTS error:', err);
  }
}

/**
 * Highlights saved Chinese vocab / chengyu / characters inside a quote.
 */
export function highlightChineseQuote(quote, { vocab = [], chengyu = [], colloquial = [], characters = [] } = {}) {
  const text = String(quote || '');
  if (!text) return '';

  // Collect terms sorted longest-first so 4-char chengyu match before 1-char hanzi
  const matches = [];
  const seen = new Set();

  for (const c of chengyu) {
    const t = (c.chengyu || '').trim();
    if (t.length >= 2 && !seen.has(t)) {
      seen.add(t);
      matches.push({ term: t, cls: 'zh-hl-chengyu', title: `成语: ${t}${c.meaning ? ' — ' + c.meaning : ''}` });
    }
  }
  for (const v of vocab) {
    const t = (v.word || '').trim();
    if (t.length >= 2 && !seen.has(t)) {
      seen.add(t);
      matches.push({ term: t, cls: 'zh-hl', title: `${t}${v.pinyin ? ' (' + v.pinyin + ')' : ''}${v.meaning ? ' — ' + v.meaning : ''}` });
    }
  }
  for (const col of colloquial) {
    const t = (col.phrase || '').trim();
    if (t.length >= 2 && !seen.has(t)) {
      seen.add(t);
      matches.push({ term: t, cls: 'zh-hl', title: `口语: ${t}${col.meaning ? ' — ' + col.meaning : ''}` });
    }
  }
  for (const ch of characters) {
    const t = (ch.character || '').trim();
    if (t.length === 1 && !seen.has(t) && text.includes(t)) {
      seen.add(t);
      matches.push({ term: t, cls: 'zh-hl', title: `汉字: ${t}${ch.pinyin ? ' (' + ch.pinyin + ')' : ''}${ch.word ? ' · ' + ch.word : ''}` });
    }
  }

  if (!matches.length) return escapeHtml(text);

  // Only match terms actually present in this quote
  const present = matches
    .filter((m) => text.includes(m.term))
    .sort((a, b) => b.term.length - a.term.length)
    .slice(0, 20);

  if (!present.length) return escapeHtml(text);

  const byTerm = new Map(present.map((m) => [m.term, m]));
  const pattern = new RegExp(
    present.map((m) => m.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
    'g'
  );

  let out = '';
  let lastIdx = 0;
  for (const m of text.matchAll(pattern)) {
    const idx = m.index ?? 0;
    if (idx > lastIdx) out += escapeHtml(text.slice(lastIdx, idx));
    const info = byTerm.get(m[0]);
    out += `<span class="${info.cls}" title="${escapeHtml(info.title)}">${escapeHtml(m[0])}</span>`;
    lastIdx = idx + m[0].length;
  }
  if (lastIdx < text.length) out += escapeHtml(text.slice(lastIdx));
  return out;
}
