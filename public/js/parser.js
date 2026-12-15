/**
 * Smart Chinese Note Parser for 笔记 · Bǐjì
 * Understands Christina's exact Obsidian format:
 *   - [c] (know word spoken, learn character), [r] (review), [n] (new)
 *   - Obsidian markdown tables (| word | def | ex | source |)
 *   - Media blocks with dates, creator titles, Comment:/评论： lines
 *   - Daily & family quotes (Mom: ..., Dad: ..., Mom to Dad: ...)
 *   - Auto-routes 4-char idioms → 成语, single chars / [c] → 汉字, etc.
 */

import { countHanzi, hasHanzi, normalizeDateWithYear } from './pinyin.js';

export function detectMediaTypeFromTitle(title) {
  const s = String(title || '').toLowerCase();
  if (/小红书|rednote|xhs/.test(s)) return 'rednote';
  if (/comment|评论/.test(s)) return 'comment';
  if (/podcast|播客|装腔/.test(s)) return 'podcast';
  if (/今日说法|《.*》|ep\b|episode|剧|电视/.test(s)) return 'tv';
  if (/baidu|百度|wikipedia|维基|starbucks|article|文章|新闻/.test(s)) return 'article';
  return 'youtube';
}

function extractTag(text) {
  const m = text.match(/\[(c|r|n)\]/i);
  const tag = m ? m[1].toLowerCase() : 'n';
  const cleaned = text.replace(/\[(c|r|n)\]/gi, '').trim();
  return { tag, cleaned };
}

/**
 * Parses pasted raw Chinese notes into structured items ready for preview & 1-click filing.
 */
export function parseChineseInput(rawText, defaultMediaType = 'auto') {
  const text = String(rawText || '').trim();
  const result = {
    characters: [],
    vocab: [],
    chengyu: [],
    colloquial: [],
    mediaNotes: [],
    dailyNotes: [],
  };
  if (!text) return result;

  const lines = text.split(/\r?\n/);

  // 1. Detect Markdown tables
  const tableLines = lines.filter((l) => l.trim().startsWith('|') && l.trim().endsWith('|'));
  if (tableLines.length >= 3) {
    const headerCells = tableLines[0].split('|').map((c) => c.trim().toLowerCase()).filter(Boolean);
    const dataRows = tableLines.slice(2).map((l) =>
      l.split('|').slice(1, -1).map((c) => c.trim())
    );

    const isCharTable = headerCells[0] === 'character' || headerCells.includes('pinyin');
    const isSayingTable = headerCells[0] === 'saying';

    for (const cells of dataRows) {
      if (!cells[0] || !hasHanzi(cells[0])) continue;
      if (isCharTable) {
        result.characters.push({
          character: cells[0],
          word: cells[1] || '',
          pinyin: cells[2] || '',
          meaning: '',
          tag: 'c',
          source: cells[3] || '',
        });
      } else if (isSayingTable) {
        const phrase = cells[0];
        if (countHanzi(phrase) === 4 && cells.length <= 3) {
          result.chengyu.push({
            chengyu: phrase,
            pinyin: '',
            meaning: (cells[1] || '').replace(/<br>/gi, ' ').trim(),
            example: '',
            source: cells[2] || '',
          });
        } else {
          result.colloquial.push({
            phrase,
            pinyin: '',
            meaning: cells[1] || '',
            category: 'Colloquial',
            example: cells[2] || '',
            source: cells[3] || '',
          });
        }
      } else {
        result.vocab.push({
          word: cells[0],
          pinyin: '',
          meaning: cells[1] || '',
          tag: 'n',
          example: cells[2] || '',
          source: cells[3] || '',
        });
      }
    }
    return result;
  }

  // 2. Check for Daily / Family lines (Mom:, Dad:, Mom to Dad:)
  const dailyRegex = /^(Mom(?:\s+to\s+Dad)?|Dad(?:\s+to\s+Mom)?|妈妈|爸爸|家人|Daily)\s*[:：]\s*(.+)$/i;
  let curDate = '';
  let curSource = '';
  let curMediaType = defaultMediaType === 'auto' ? 'youtube' : defaultMediaType;
  let pendingWords = [];
  let inComment = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Skip legend lines or tone helper line
    if (/^\[[crn]\]\s*=/.test(line) || /^[ǖǘǚǜ,\s]+$/.test(line)) continue;

    // Date line (e.g. 12/05 or 12/05/2026 or 10/31-11/)
    if (/^\d{1,2}\/\d{1,2}(?:\/\d{4})?(?:[-–]\d{0,2}\/?\d{0,2})?$/.test(line)) {
      curDate = normalizeDateWithYear(line);
      inComment = false;
      continue;
    }

    // Daily speaker line
    const dm = line.match(dailyRegex);
    if (dm) {
      result.dailyNotes.push({
        speaker: dm[1].trim(),
        dateLabel: curDate,
        quote: dm[2].trim(),
        notes: '',
      });
      continue;
    }

    // Comment marker
    if (/^(?:comment|评论)\s*[:：]?\s*(.*)$/i.test(line)) {
      const cm = line.match(/^(?:comment|评论)\s*[:：]?\s*(.*)$/i);
      inComment = true;
      if (cm[1] && cm[1].trim().length >= 4) {
        result.mediaNotes.push({
          mediaType: 'comment',
          sourceTitle: curSource ? `Comment — ${curSource}` : 'Internet Comment',
          dateLabel: curDate,
          quote: cm[1].trim(),
          notes: '',
          focusWords: [],
        });
        inComment = false;
      }
      continue;
    }

    // Strip markdown bold markers once so every rule below inspects clean text
    const stripped = line.replace(/^\*\*|\*\*$/g, '').trim();
    const { tag, cleaned } = extractTag(stripped);

    // Short word + definition line (e.g. "剐蹭 - to scrape", "剐蹭 = fender bender", "剐蹭：擦伤", "追溯 [n]")
    // Must run BEFORE looksLikeSource so "剐蹭 - to scrape" is NEVER mistaken for a YouTube creator title!
    const defMatch = /^([\u4e00-\u9fff·/（）()\s]{1,12}?)\s*(=|：|:|—|–|-)\s*(.+)$/.exec(cleaned);
    const leftClean = defMatch ? defMatch[1].replace(/\([^)]*\)/g, '').trim() : '';
    const sepChar = defMatch ? defMatch[2] : '';
    const rightClean = defMatch ? defMatch[3].trim() : '';
    const isExplicitDefSep = sepChar === '=' || sepChar === ':' || sepChar === '：';
    const rightIsEnglishOrPinyin = !hasHanzi(rightClean) || /[a-zA-Z]/.test(rightClean);
    const rightIsWordDef =
      Boolean(defMatch) &&
      hasHanzi(leftClean) &&
      countHanzi(leftClean) >= 1 &&
      countHanzi(leftClean) <= 6 &&
      (isExplicitDefSep || rightIsEnglishOrPinyin) &&
      !/^《/.test(stripped);

    if (rightIsWordDef) {
      pendingWords.push({ word: leftClean, meaning: rightClean, tag });
      continue;
    }

    // Chinese word followed directly by space + English/Pinyin definition (e.g. "剐蹭 to scrape / graze")
    const spaceDefMatch = /^([\u4e00-\u9fff]{1,6})\s+([a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ].+)$/.exec(cleaned);
    if (spaceDefMatch) {
      pendingWords.push({ word: spaceDefMatch[1].trim(), meaning: spaceDefMatch[2].trim(), tag });
      continue;
    }

    // Creator / Title line (e.g. "陈一枝 - 如何理财", "**夏冰雹 - ...**", "《今日说法》...")
    const looksLikeSource =
      (/^[^，。！？]{2,24}\s+[-—]\s+.+/.test(stripped) && stripped.length <= 100 && hasHanzi(stripped.split(/\s+[-—]\s+/)[1] || '')) ||
      /^《.+》/.test(stripped) ||
      /\((?:Baidu|Wikipedia|Starbucks|小红书|RedNote)\)/i.test(stripped);

    if (looksLikeSource && !/[。！？]$/.test(stripped)) {
      curSource = stripped;
      curMediaType = defaultMediaType === 'auto' ? detectMediaTypeFromTitle(stripped) : defaultMediaType;
      inComment = false;
      pendingWords = [];
      continue;
    }

    // Timestamp line
    if (/^\d{1,2}:\d{2}$/.test(line)) continue;

    const isShortWordLine =
      hasHanzi(cleaned) &&
      cleaned.length <= 16 &&
      !/[。！？.?!]/.test(cleaned) &&
      countHanzi(cleaned) <= 8;

    if (isShortWordLine) {
      const parts = cleaned.split(/[，,、/]+/).map((p) => p.trim()).filter(Boolean);
      for (const p of parts) {
        pendingWords.push({ word: p, meaning: '', tag });
      }
      continue;
    }

    // English/Pinyin definition on the line right after a Chinese word (e.g. "剐蹭\nto scrape")
    if (
      pendingWords.length > 0 &&
      !hasHanzi(stripped) &&
      !/^https?:\/\//i.test(stripped) &&
      stripped.length <= 120
    ) {
      const lastPw = pendingWords[pendingWords.length - 1];
      if (!lastPw.meaning) {
        lastPw.meaning = stripped;
        continue;
      }
    }

    // Otherwise, it's a full Chinese quote / example sentence!
    if (hasHanzi(line)) {
      const focusWords = pendingWords.map((p) => p.word);
      const mType = inComment ? 'comment' : curMediaType;
      const src = inComment && curSource ? `Comment — ${curSource}` : (curSource || 'Chinese Note');

      result.mediaNotes.push({
        mediaType: mType,
        sourceTitle: src,
        dateLabel: curDate,
        quote: line.replace(/\*\*/g, ''),
        notes: focusWords.length ? `Focus: ${focusWords.join(' · ')}` : '',
        focusWords,
      });

      // Route each pending word into Characters / Chengyu / Vocab
      for (const pw of pendingWords) {
        const cleanW = pw.word.replace(/\(.*?\)/g, '').trim();
        const parenMeaning = (pw.word.match(/\(([^)]+)\)/) || [])[1] || '';
        const meaning = pw.meaning || parenMeaning;
        const hCount = countHanzi(cleanW);

        if (hCount === 1) {
          result.characters.push({
            character: cleanW,
            word: '',
            pinyin: '',
            meaning,
            tag: pw.tag || 'c',
            source: curSource ? `${curSource}${curDate ? ' (' + curDate + ')' : ''}` : curDate,
            notes: line.replace(/\*\*/g, ''),
          });
        } else if (hCount === 4) {
          result.chengyu.push({
            chengyu: cleanW,
            pinyin: '',
            meaning,
            example: line.replace(/\*\*/g, ''),
            source: curSource ? `${curSource}${curDate ? ' (' + curDate + ')' : ''}` : curDate,
          });
        } else if (hCount >= 2) {
          result.vocab.push({
            word: cleanW,
            pinyin: '',
            meaning,
            tag: pw.tag || 'n',
            example: line.replace(/\*\*/g, ''),
            source: curSource ? `${curSource}${curDate ? ' (' + curDate + ')' : ''}` : curDate,
          });
          // If tagged [c], ALSO add a Character Recognition reminder!
          if (pw.tag === 'c') {
            result.characters.push({
              character: cleanW[0],
              word: cleanW,
              pinyin: '',
              meaning,
              tag: 'c',
              source: curSource ? `${curSource}${curDate ? ' (' + curDate + ')' : ''}` : curDate,
              notes: 'Know spoken word — recognize characters [c]',
            });
          }
        }
      }

      pendingWords = [];
      inComment = false;
    }
  }

  // Flush any leftover standalone words without example quotes
  const pushStandalone = (pw, src) => {
    const cleanW = pw.word.replace(/\(.*?\)/g, '').trim();
    const parenMeaning = (pw.word.match(/\(([^)]+)\)/) || [])[1] || '';
    const meaning = pw.meaning || parenMeaning;
    const hCount = countHanzi(cleanW);
    if (hCount === 1) {
      result.characters.push({ character: cleanW, word: '', pinyin: '', meaning, tag: pw.tag || 'c', source: src });
    } else if (hCount === 4) {
      result.chengyu.push({ chengyu: cleanW, pinyin: '', meaning, example: '', source: src });
    } else if (hCount >= 2) {
      result.vocab.push({ word: cleanW, pinyin: '', meaning, tag: pw.tag || 'n', example: '', source: src });
      if (pw.tag === 'c') {
        result.characters.push({
          character: cleanW[0],
          word: cleanW,
          pinyin: '',
          meaning,
          tag: 'c',
          source: src,
          notes: 'Know spoken word — recognize characters [c]',
        });
      }
    }
  };

  for (const pw of pendingWords) {
    pushStandalone(pw, curSource || curDate);
  }

  // Fallback: if nothing was detected because a single "word - Chinese definition" line was treated as curSource
  const totalParsed =
    result.characters.length +
    result.vocab.length +
    result.chengyu.length +
    result.colloquial.length +
    result.mediaNotes.length +
    result.dailyNotes.length;

  if (totalParsed === 0 && curSource) {
    const fb = /^([\u4e00-\u9fff·/（）()\s]{1,12}?)\s*[-—–]\s*(.+)$/.exec(curSource);
    if (fb && countHanzi(fb[1]) >= 1 && countHanzi(fb[1]) <= 6) {
      pushStandalone({ word: fb[1].trim(), meaning: fb[2].trim(), tag: 'n' }, curDate);
    }
  }

  return result;
}
