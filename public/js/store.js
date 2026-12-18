/**
 * Store & Persistence Layer for 笔记 · Bǐjì
 * Syncs with Supabase (zh_* tables) when signed in, or local Python /api/state + localStorage offline.
 * Includes instant Apple-Notes-style Scratchpad local backup & duplicate-safe smart merging.
 */

import { createInitialSrs, reviewItemSrs, startOfDay, DAY_MS } from './srs.js';
import { loadCloudState, saveCloudState } from './supabaseClient.js';
import { normalizeDateWithYear, isShorthandYtSource } from './pinyin.js';

const STORAGE_KEY = 'biji_chinese_state_v1';
const SCRATCHPAD_BACKUP_KEY = 'biji_scratchpad_backup_v1';

export const MEDIA_TYPES = [
  { id: 'youtube', label: 'YouTube', icon: '▶' },
  { id: 'rednote', label: 'RedNote 小红书', icon: '📕' },
  { id: 'tv', label: 'TV Shows', icon: '📺' },
  { id: 'podcast', label: 'Podcasts', icon: '🎙' },
  { id: 'article', label: 'Articles & Wiki', icon: '📰' },
  { id: 'comment', label: 'Comments 评论', icon: '💬' },
];

export const TAG_META = {
  c: { label: '[c] Know Spoken · Learn 字', short: '[c] 认字', cls: 'badge-c' },
  r: { label: '[r] Review', short: '[r] Review', cls: 'badge-r' },
  n: { label: '[n] New', short: '[n] New', cls: 'badge-n' },
};

export const COLLOQ_CATEGORIES = [
  'Colloquial',
  'Internet / 梗',
  'Spoken Idiom',
  'Regional',
];

function createEmptyState() {
  return {
    characters: [],
    vocab: [],
    chengyu: [],
    colloquial: [],
    mediaNotes: [],
    dailyNotes: [],
    scratchpad: [
      {
        id: 'zh_scratch_main',
        title: '随手记 Scratchpad',
        content: '',
        filedChunks: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ],
    settings: {
      dailyReviewGoal: 10,
      reminderDaysThreshold: 7,
      streakDays: 0,
      lastStudyDate: null,
      reviewedTodayCount: 0,
    },
  };
}

let state = createEmptyState();
let cloudUser = null;
let listeners = new Set();
let saveTimer = null;

function notify() {
  for (const fn of listeners) fn(state);
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getState() {
  return state;
}

export function getCloudUser() {
  return cloudUser;
}

export function genId(prefix = 'zh') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function saveScratchpadBackup(notes) {
  try {
    localStorage.setItem(SCRATCHPAD_BACKUP_KEY, JSON.stringify({ updatedAt: Date.now(), notes }));
  } catch (_) {}
}

function reconcileScratchpadWithBackup(currentNotes) {
  try {
    const raw = localStorage.getItem(SCRATCHPAD_BACKUP_KEY);
    if (!raw) return currentNotes;
    const backup = JSON.parse(raw);
    if (!backup || !Array.isArray(backup.notes) || !backup.notes.length) return currentNotes;
    const curById = new Map((currentNotes || []).map((n) => [n.id, n]));
    let changed = false;
    for (const b of backup.notes) {
      const ex = curById.get(b.id);
      if (!ex && (b.content || '').trim()) {
        curById.set(b.id, b);
        changed = true;
      } else if (ex && (b.updatedAt || 0) > (ex.updatedAt || 0) && (b.content || '').trim()) {
        curById.set(b.id, b);
        changed = true;
      }
    }
    return changed ? Array.from(curById.values()) : currentNotes;
  } catch (_) {
    return currentNotes;
  }
}

function persistLocal() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (_) {}
}

export async function flushSaveNow() {
  persistLocal();
  clearTimeout(saveTimer);
  if (cloudUser) {
    await saveCloudState(cloudUser.id, state);
  } else {
    try {
      await fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      });
    } catch (_) {}
  }
}

function scheduleSave() {
  persistLocal();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (cloudUser) {
      try {
        await saveCloudState(cloudUser.id, state);
      } catch (err) {
        console.warn('[Biji] Cloud save error:', err);
      }
    } else {
      try {
        await fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(state),
        });
      } catch (_) {}
    }
  }, 450);
}

function normalizeStateDatesAndSources(st) {
  if (!st) return st;
  const cleanSrc = (src) => {
    const s = String(src || '').trim();
    if (!s || isShorthandYtSource(s)) return '';
    return normalizeDateWithYear(s);
  };
  (st.mediaNotes || []).forEach((m) => {
    if (m.dateLabel) m.dateLabel = normalizeDateWithYear(m.dateLabel);
  });
  (st.dailyNotes || []).forEach((d) => {
    if (d.dateLabel) d.dateLabel = normalizeDateWithYear(d.dateLabel);
  });
  (st.characters || []).forEach((c) => {
    if (c.source) c.source = cleanSrc(c.source);
  });
  (st.vocab || []).forEach((v) => {
    if (v.source) v.source = cleanSrc(v.source);
  });
  (st.chengyu || []).forEach((c) => {
    if (c.source) c.source = cleanSrc(c.source);
  });
  (st.colloquial || []).forEach((c) => {
    if (c.source) c.source = cleanSrc(c.source);
  });
  return st;
}

export async function initStore() {
  // Try local /api/state first, then localStorage
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (res.ok) {
      const remote = await res.json();
      if (remote && (remote.vocab?.length || remote.characters?.length || remote.mediaNotes?.length)) {
        state = { ...createEmptyState(), ...remote };
      }
    }
  } catch (_) {}

  if (!state.vocab.length && !state.characters.length && !state.mediaNotes.length) {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed) state = { ...createEmptyState(), ...parsed };
      }
    } catch (_) {}
  }

  normalizeStateDatesAndSources(state);
  state.scratchpad = reconcileScratchpadWithBackup(state.scratchpad);
  if (!state.scratchpad.length) state.scratchpad = createEmptyState().scratchpad;
  notify();
  return state;
}

export async function hydrateForSignedInUser(user) {
  cloudUser = user;
  if (!user) {
    notify();
    return;
  }
  const cloud = await loadCloudState(user.id);
  if (cloud) {
    state = normalizeStateDatesAndSources({
      characters: cloud.characters || [],
      vocab: cloud.vocab || [],
      chengyu: cloud.chengyu || [],
      colloquial: cloud.colloquial || [],
      mediaNotes: cloud.mediaNotes || [],
      dailyNotes: cloud.dailyNotes || [],
      scratchpad: reconcileScratchpadWithBackup(
        cloud.scratchpad?.length ? cloud.scratchpad : createEmptyState().scratchpad
      ),
      settings: cloud.settings || createEmptyState().settings,
    });
    persistLocal();
    notify();
  }
}

export function clearCloudUser() {
  cloudUser = null;
  notify();
}

// ============================================================================
// Duplicate-safe CRUD operations
// ============================================================================

const normKey = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, '');

export function upsertCharacter(data) {
  const char = String(data.character || '').trim();
  if (!char) return { item: null, merged: false };
  const ex = state.characters.find((c) => c.character === char);
  if (ex) {
    ex.word = ex.word || data.word || '';
    ex.pinyin = data.pinyin || ex.pinyin || '';
    ex.meaning = data.meaning || ex.meaning || '';
    ex.source = ex.source || data.source || '';
    if (data.notes && !ex.notes.includes(data.notes)) {
      ex.notes = ex.notes ? `${ex.notes}\n${data.notes}` : data.notes;
    }
    ex.updatedAt = Date.now();
    scheduleSave();
    notify();
    return { item: ex, merged: true };
  }
  const item = {
    id: data.id || genId('zhc'),
    character: char,
    word: (data.word || '').trim(),
    pinyin: (data.pinyin || '').trim(),
    meaning: (data.meaning || '').trim(),
    tag: data.tag || 'c',
    source: (data.source || '').trim(),
    notes: (data.notes || '').trim(),
    status: data.status || 'new',
    srs: data.srs || createInitialSrs(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  state.characters.unshift(item);
  scheduleSave();
  notify();
  return { item, merged: false };
}

export function updateCharacter(id, patch) {
  const item = state.characters.find((c) => c.id === id);
  if (!item) return;
  Object.assign(item, patch, { updatedAt: Date.now() });
  scheduleSave();
  notify();
}

export function deleteCharacter(id) {
  state.characters = state.characters.filter((c) => c.id !== id);
  scheduleSave();
  notify();
}

export function upsertVocab(data) {
  const word = String(data.word || '').trim();
  if (!word) return { item: null, merged: false };
  const ex = state.vocab.find((v) => normKey(v.word) === normKey(word));
  if (ex) {
    ex.pinyin = data.pinyin || ex.pinyin || '';
    ex.meaning = data.meaning || ex.meaning || '';
    ex.example = ex.example || data.example || '';
    ex.source = ex.source || data.source || '';
    if (data.notes && !ex.notes.includes(data.notes)) {
      ex.notes = ex.notes ? `${ex.notes}\n${data.notes}` : data.notes;
    }
    ex.updatedAt = Date.now();
    scheduleSave();
    notify();
    return { item: ex, merged: true };
  }
  const item = {
    id: data.id || genId('zhv'),
    word,
    pinyin: (data.pinyin || '').trim(),
    meaning: (data.meaning || '').trim(),
    tag: data.tag || 'n',
    example: (data.example || '').trim(),
    source: (data.source || '').trim(),
    notes: (data.notes || '').trim(),
    status: data.status || 'new',
    srs: data.srs || createInitialSrs(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  state.vocab.unshift(item);
  scheduleSave();
  notify();
  return { item, merged: false };
}

export function updateVocab(id, patch) {
  const item = state.vocab.find((v) => v.id === id);
  if (!item) return;
  Object.assign(item, patch, { updatedAt: Date.now() });
  scheduleSave();
  notify();
}

export function deleteVocab(id) {
  state.vocab = state.vocab.filter((v) => v.id !== id);
  scheduleSave();
  notify();
}

export function upsertChengyu(data) {
  const chengyu = String(data.chengyu || '').trim();
  if (!chengyu) return { item: null, merged: false };
  const ex = state.chengyu.find((c) => normKey(c.chengyu) === normKey(chengyu));
  if (ex) {
    ex.pinyin = data.pinyin || ex.pinyin || '';
    ex.meaning = data.meaning || ex.meaning || '';
    ex.literalNote = data.literalNote || ex.literalNote || '';
    ex.example = ex.example || data.example || '';
    ex.source = ex.source || data.source || '';
    ex.updatedAt = Date.now();
    scheduleSave();
    notify();
    return { item: ex, merged: true };
  }
  const item = {
    id: data.id || genId('zhcy'),
    chengyu,
    pinyin: (data.pinyin || '').trim(),
    meaning: (data.meaning || '').trim(),
    literalNote: (data.literalNote || '').trim(),
    example: (data.example || '').trim(),
    source: (data.source || '').trim(),
    notes: (data.notes || '').trim(),
    status: data.status || 'new',
    srs: data.srs || createInitialSrs(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  state.chengyu.unshift(item);
  scheduleSave();
  notify();
  return { item, merged: false };
}

export function updateChengyu(id, patch) {
  const item = state.chengyu.find((c) => c.id === id);
  if (!item) return;
  Object.assign(item, patch, { updatedAt: Date.now() });
  scheduleSave();
  notify();
}

export function deleteChengyu(id) {
  state.chengyu = state.chengyu.filter((c) => c.id !== id);
  scheduleSave();
  notify();
}

export function upsertColloquial(data) {
  const phrase = String(data.phrase || '').trim();
  if (!phrase) return { item: null, merged: false };
  const ex = state.colloquial.find((c) => normKey(c.phrase) === normKey(phrase));
  if (ex) {
    ex.pinyin = data.pinyin || ex.pinyin || '';
    ex.meaning = data.meaning || ex.meaning || '';
    ex.example = ex.example || data.example || '';
    ex.source = ex.source || data.source || '';
    ex.updatedAt = Date.now();
    scheduleSave();
    notify();
    return { item: ex, merged: true };
  }
  const item = {
    id: data.id || genId('zhcol'),
    phrase,
    pinyin: (data.pinyin || '').trim(),
    meaning: (data.meaning || '').trim(),
    category: data.category || 'Colloquial',
    example: (data.example || '').trim(),
    source: (data.source || '').trim(),
    notes: (data.notes || '').trim(),
    status: data.status || 'new',
    srs: data.srs || createInitialSrs(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  state.colloquial.unshift(item);
  scheduleSave();
  notify();
  return { item, merged: false };
}

export function updateColloquial(id, patch) {
  const item = state.colloquial.find((c) => c.id === id);
  if (!item) return;
  Object.assign(item, patch, { updatedAt: Date.now() });
  scheduleSave();
  notify();
}

export function deleteColloquial(id) {
  state.colloquial = state.colloquial.filter((c) => c.id !== id);
  scheduleSave();
  notify();
}

export function upsertMediaNote(data) {
  const quote = String(data.quote || '').trim();
  if (!quote) return { item: null, merged: false };
  const qKey = normKey(quote).replace(/[，。！？、,.!?"'“”「」]/g, '');
  const ex = state.mediaNotes.find(
    (m) => normKey(m.quote).replace(/[，。！？、,.!?"'“”「」]/g, '') === qKey
  );
  if (ex) return { item: ex, merged: true };
  const item = {
    id: data.id || genId('zhm'),
    mediaType: data.mediaType || 'youtube',
    sourceTitle: (data.sourceTitle || 'Chinese Note').trim(),
    dateLabel: normalizeDateWithYear(data.dateLabel || ''),
    quote,
    notes: (data.notes || '').trim(),
    timestampLabel: (data.timestampLabel || '').trim(),
    url: (data.url || '').trim(),
    focusWords: Array.isArray(data.focusWords) ? data.focusWords : [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  state.mediaNotes.unshift(item);
  scheduleSave();
  notify();
  return { item, merged: false };
}

export function updateMediaNote(id, patch) {
  const item = state.mediaNotes.find((m) => m.id === id);
  if (!item) return null;
  const cleanPatch = { ...patch };
  if ('dateLabel' in cleanPatch) cleanPatch.dateLabel = normalizeDateWithYear(cleanPatch.dateLabel || '');
  Object.assign(item, cleanPatch, { updatedAt: Date.now() });
  scheduleSave();
  notify();
  return item;
}

export function updateMediaSourceGroup(oldTitle, newTitle, newMediaType) {
  let updated = 0;
  for (const m of state.mediaNotes) {
    if (m.sourceTitle === oldTitle) {
      if (newTitle) m.sourceTitle = newTitle.trim();
      if (newMediaType) m.mediaType = newMediaType;
      m.updatedAt = Date.now();
      updated++;
    }
  }
  if (updated) {
    scheduleSave();
    notify();
  }
  return updated;
}

export function deleteMediaNote(id) {
  state.mediaNotes = state.mediaNotes.filter((m) => m.id !== id);
  scheduleSave();
  notify();
}

export function upsertDailyNote(data) {
  const quote = String(data.quote || '').trim();
  if (!quote) return { item: null, merged: false };
  const ex = state.dailyNotes.find((d) => normKey(d.quote) === normKey(quote));
  if (ex) return { item: ex, merged: true };
  const item = {
    id: data.id || genId('zhd'),
    speaker: (data.speaker || 'Daily').trim(),
    dateLabel: normalizeDateWithYear(data.dateLabel || ''),
    quote,
    notes: (data.notes || '').trim(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  state.dailyNotes.unshift(item);
  scheduleSave();
  notify();
  return { item, merged: false };
}

export function updateDailyNote(id, patch) {
  const item = state.dailyNotes.find((d) => d.id === id);
  if (!item) return null;
  const cleanPatch = { ...patch };
  if ('dateLabel' in cleanPatch) cleanPatch.dateLabel = normalizeDateWithYear(cleanPatch.dateLabel || '');
  Object.assign(item, cleanPatch, { updatedAt: Date.now() });
  scheduleSave();
  notify();
  return item;
}

export function deleteDailyNote(id) {
  state.dailyNotes = state.dailyNotes.filter((d) => d.id !== id);
  scheduleSave();
  notify();
}

export function saveScratchpadContent(id, content, title) {
  let note = state.scratchpad.find((s) => s.id === id);
  if (!note) {
    note = {
      id: id || 'zh_scratch_main',
      title: title || '随手记 Scratchpad',
      content: '',
      filedChunks: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    state.scratchpad.unshift(note);
  }
  note.content = content;
  if (title !== undefined) note.title = title;
  note.updatedAt = Date.now();
  saveScratchpadBackup(state.scratchpad);
  scheduleSave();
}

export function recordStudyReview(kind, id, quality) {
  const lists = {
    character: state.characters,
    vocab: state.vocab,
    chengyu: state.chengyu,
    colloquial: state.colloquial,
  };
  const arr = lists[kind];
  if (!arr) return;
  const item = arr.find((x) => x.id === id);
  if (!item) return;

  item.srs = reviewItemSrs(item.srs, quality);
  if (quality === 1) {
    item.status = 'learning';
  } else if (quality >= 3 && (item.srs.repetitions || 0) >= 3) {
    item.status = 'mastered';
  } else if (item.status === 'new') {
    item.status = 'learning';
  }
  item.updatedAt = Date.now();

  // Update streak
  const today = startOfDay(Date.now());
  const last = state.settings.lastStudyDate ? startOfDay(state.settings.lastStudyDate) : null;
  if (last === today) {
    state.settings.reviewedTodayCount = (state.settings.reviewedTodayCount || 0) + 1;
  } else {
    state.settings.reviewedTodayCount = 1;
    if (last && today - last === DAY_MS) {
      state.settings.streakDays = (state.settings.streakDays || 0) + 1;
    } else {
      state.settings.streakDays = 1;
    }
    state.settings.lastStudyDate = today;
  }

  scheduleSave();
  notify();
}

export function getAllReviewableItems() {
  const out = [];
  for (const c of state.characters) out.push({ kind: 'character', label: '汉字', front: c.character, sub: c.word, pinyin: c.pinyin, meaning: c.meaning, example: c.notes, source: c.source, tag: c.tag, item: c });
  for (const v of state.vocab) out.push({ kind: 'vocab', label: '词汇', front: v.word, sub: '', pinyin: v.pinyin, meaning: v.meaning, example: v.example, source: v.source, tag: v.tag, item: v });
  for (const cy of state.chengyu) out.push({ kind: 'chengyu', label: '成语', front: cy.chengyu, sub: '', pinyin: cy.pinyin, meaning: cy.meaning, example: cy.example, source: cy.source, tag: 'n', item: cy });
  for (const col of state.colloquial) out.push({ kind: 'colloquial', label: '口语', front: col.phrase, sub: col.category, pinyin: col.pinyin, meaning: col.meaning, example: col.example, source: col.source, tag: 'n', item: col });
  return out;
}
