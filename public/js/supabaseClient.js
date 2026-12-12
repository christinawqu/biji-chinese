/**
 * Supabase Cloud Sync & Auth Adapter for 笔记 · Bǐjì
 * Shares the same Supabase project & user account as Cuaderno (Spanish),
 * reading/writing cleanly isolated public.zh_* tables.
 */

const SUPABASE_ESM_URL = 'https://esm.sh/@supabase/supabase-js@2.49.4';

let client = null;
let enabled = false;

export async function initSupabase() {
  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (!res.ok) return { enabled: false, user: null };
    const cfg = await res.json();
    if (!cfg.supabaseEnabled || !cfg.supabaseUrl || !cfg.supabaseKey) {
      return { enabled: false, user: null };
    }

    const { createClient } = await import(SUPABASE_ESM_URL);
    client = createClient(cfg.supabaseUrl, cfg.supabaseKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    enabled = true;

    const { data, error } = await client.auth.getSession();
    const user = !error && data?.session?.user ? data.session.user : null;
    return { enabled: true, user };
  } catch (err) {
    console.warn('[Biji] Supabase initialization skipped:', err);
    return { enabled: false, user: null };
  }
}

export function isSupabaseEnabled() {
  return enabled && Boolean(client);
}

export function onAuthStateChange(cb) {
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((event, session) => {
    cb(event, session?.user || null);
  });
  return () => data?.subscription?.unsubscribe();
}

export async function signIn(email, password) {
  if (!client) throw new Error('Cloud sync is not configured.');
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signUp(email, password) {
  if (!client) throw new Error('Cloud sync is not configured.');
  const { data, error } = await client.auth.signUp({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  if (!client) return;
  const { error } = await client.auth.signOut();
  if (error) throw error;
}

const ts = (v) => (v ? new Date(v).getTime() : Date.now());
const iso = (v) => new Date(v || Date.now()).toISOString();

export async function loadCloudState(userId) {
  if (!client || !userId) return null;

  const [
    charsRes,
    vocabRes,
    chengyuRes,
    colloqRes,
    mediaRes,
    dailyRes,
    scratchRes,
    settingsRes,
  ] = await Promise.all([
    client.from('zh_characters').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    client.from('zh_vocab').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    client.from('zh_chengyu').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    client.from('zh_colloquial').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    client.from('zh_media_notes').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    client.from('zh_daily_notes').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    client.from('zh_scratchpad').select('*').eq('user_id', userId).order('updated_at', { ascending: false }),
    client.from('zh_settings').select('*').eq('user_id', userId).maybeSingle(),
  ]);

  const firstErr = [charsRes, vocabRes, chengyuRes, colloqRes, mediaRes, dailyRes, scratchRes].find((r) => r.error)?.error;
  if (firstErr) {
    console.warn('[Biji] Cloud load warning:', firstErr);
  }

  return {
    characters: (charsRes.data || []).map((r) => ({
      id: r.id,
      character: r.character,
      word: r.word || '',
      pinyin: r.pinyin || '',
      meaning: r.meaning || '',
      tag: r.tag || 'c',
      source: r.source || '',
      notes: r.notes || '',
      status: r.status || 'new',
      srs: r.srs || {},
      createdAt: ts(r.created_at),
      updatedAt: ts(r.updated_at),
    })),
    vocab: (vocabRes.data || []).map((r) => ({
      id: r.id,
      word: r.word,
      pinyin: r.pinyin || '',
      meaning: r.meaning || '',
      tag: r.tag || 'n',
      example: r.example || '',
      source: r.source || '',
      notes: r.notes || '',
      status: r.status || 'new',
      srs: r.srs || {},
      createdAt: ts(r.created_at),
      updatedAt: ts(r.updated_at),
    })),
    chengyu: (chengyuRes.data || []).map((r) => ({
      id: r.id,
      chengyu: r.chengyu,
      pinyin: r.pinyin || '',
      meaning: r.meaning || '',
      literalNote: r.literal_note || '',
      example: r.example || '',
      source: r.source || '',
      notes: r.notes || '',
      status: r.status || 'new',
      srs: r.srs || {},
      createdAt: ts(r.created_at),
      updatedAt: ts(r.updated_at),
    })),
    colloquial: (colloqRes.data || []).map((r) => ({
      id: r.id,
      phrase: r.phrase,
      pinyin: r.pinyin || '',
      meaning: r.meaning || '',
      category: r.category || 'Colloquial',
      example: r.example || '',
      source: r.source || '',
      notes: r.notes || '',
      status: r.status || 'new',
      srs: r.srs || {},
      createdAt: ts(r.created_at),
      updatedAt: ts(r.updated_at),
    })),
    mediaNotes: (mediaRes.data || []).map((r) => ({
      id: r.id,
      mediaType: r.media_type || 'youtube',
      sourceTitle: r.source_title || '',
      dateLabel: r.date_label || '',
      quote: r.quote,
      notes: r.notes || '',
      timestampLabel: r.timestamp_label || '',
      url: r.url || '',
      focusWords: Array.isArray(r.focus_words) ? r.focus_words : [],
      createdAt: ts(r.created_at),
      updatedAt: ts(r.updated_at),
    })),
    dailyNotes: (dailyRes.data || []).map((r) => ({
      id: r.id,
      speaker: r.speaker || 'Daily',
      dateLabel: r.date_label || '',
      quote: r.quote,
      notes: r.notes || '',
      createdAt: ts(r.created_at),
      updatedAt: ts(r.updated_at),
    })),
    scratchpad: (scratchRes.data || []).map((r) => ({
      id: r.id,
      title: r.title || '随手记 Scratchpad',
      content: r.content || '',
      filedChunks: Array.isArray(r.filed_chunks) ? r.filed_chunks : [],
      createdAt: ts(r.created_at),
      updatedAt: ts(r.updated_at),
    })),
    settings: settingsRes.data
      ? {
          dailyReviewGoal: settingsRes.data.daily_review_goal ?? 10,
          reminderDaysThreshold: settingsRes.data.reminder_days_threshold ?? 7,
          streakDays: settingsRes.data.streak_days ?? 0,
          lastStudyDate: settingsRes.data.last_study_date ?? null,
          reviewedTodayCount: settingsRes.data.reviewed_today_count ?? 0,
        }
      : null,
  };
}

async function syncTable(table, userId, rows) {
  if (!client || !userId) return;
  if (rows.length > 0) {
    const { error } = await client.from(table).upsert(rows, { onConflict: 'user_id,id' });
    if (error) console.warn(`[Biji] Upsert ${table} failed:`, error);
  }
  // Remove rows deleted locally
  const { data: existing } = await client.from(table).select('id').eq('user_id', userId);
  const keepIds = new Set(rows.map((r) => r.id));
  const toDelete = (existing || []).map((r) => r.id).filter((id) => !keepIds.has(id));
  if (toDelete.length > 0) {
    await client.from(table).delete().eq('user_id', userId).in('id', toDelete);
  }
}

export async function saveCloudState(userId, state) {
  if (!client || !userId || !state) return;

  await Promise.all([
    syncTable(
      'zh_characters',
      userId,
      (state.characters || []).map((c) => ({
        user_id: userId,
        id: c.id,
        character: c.character,
        word: c.word || '',
        pinyin: c.pinyin || '',
        meaning: c.meaning || '',
        tag: c.tag || 'c',
        source: c.source || '',
        notes: c.notes || '',
        status: c.status || 'new',
        srs: c.srs || {},
        created_at: iso(c.createdAt),
        updated_at: iso(c.updatedAt),
      }))
    ),
    syncTable(
      'zh_vocab',
      userId,
      (state.vocab || []).map((v) => ({
        user_id: userId,
        id: v.id,
        word: v.word,
        pinyin: v.pinyin || '',
        meaning: v.meaning || '',
        tag: v.tag || 'n',
        example: v.example || '',
        source: v.source || '',
        notes: v.notes || '',
        status: v.status || 'new',
        srs: v.srs || {},
        created_at: iso(v.createdAt),
        updated_at: iso(v.updatedAt),
      }))
    ),
    syncTable(
      'zh_chengyu',
      userId,
      (state.chengyu || []).map((c) => ({
        user_id: userId,
        id: c.id,
        chengyu: c.chengyu,
        pinyin: c.pinyin || '',
        meaning: c.meaning || '',
        literal_note: c.literalNote || '',
        example: c.example || '',
        source: c.source || '',
        notes: c.notes || '',
        status: c.status || 'new',
        srs: c.srs || {},
        created_at: iso(c.createdAt),
        updated_at: iso(c.updatedAt),
      }))
    ),
    syncTable(
      'zh_colloquial',
      userId,
      (state.colloquial || []).map((c) => ({
        user_id: userId,
        id: c.id,
        phrase: c.phrase,
        pinyin: c.pinyin || '',
        meaning: c.meaning || '',
        category: c.category || 'Colloquial',
        example: c.example || '',
        source: c.source || '',
        notes: c.notes || '',
        status: c.status || 'new',
        srs: c.srs || {},
        created_at: iso(c.createdAt),
        updated_at: iso(c.updatedAt),
      }))
    ),
    syncTable(
      'zh_media_notes',
      userId,
      (state.mediaNotes || []).map((m) => ({
        user_id: userId,
        id: m.id,
        media_type: m.mediaType || 'youtube',
        source_title: m.sourceTitle || '',
        date_label: m.dateLabel || '',
        quote: m.quote,
        notes: m.notes || '',
        timestamp_label: m.timestampLabel || '',
        url: m.url || '',
        focus_words: Array.isArray(m.focusWords) ? m.focusWords : [],
        created_at: iso(m.createdAt),
        updated_at: iso(m.updatedAt),
      }))
    ),
    syncTable(
      'zh_daily_notes',
      userId,
      (state.dailyNotes || []).map((d) => ({
        user_id: userId,
        id: d.id,
        speaker: d.speaker || 'Daily',
        date_label: d.dateLabel || '',
        quote: d.quote,
        notes: d.notes || '',
        created_at: iso(d.createdAt),
        updated_at: iso(d.updatedAt),
      }))
    ),
    syncTable(
      'zh_scratchpad',
      userId,
      (state.scratchpad || []).map((s) => ({
        user_id: userId,
        id: s.id,
        title: s.title || '随手记 Scratchpad',
        content: s.content || '',
        filed_chunks: Array.isArray(s.filedChunks) ? s.filedChunks : [],
        created_at: iso(s.createdAt),
        updated_at: iso(s.updatedAt),
      }))
    ),
    client.from('zh_settings').upsert(
      {
        user_id: userId,
        daily_review_goal: state.settings?.dailyReviewGoal ?? 10,
        reminder_days_threshold: state.settings?.reminderDaysThreshold ?? 7,
        streak_days: state.settings?.streakDays ?? 0,
        last_study_date: state.settings?.lastStudyDate ?? null,
        reviewed_today_count: state.settings?.reviewedTodayCount ?? 0,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    ),
  ]);
}
