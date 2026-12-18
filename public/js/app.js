/**
 * 笔记 · Bǐjì — Chinese Learning Notebook Application Controller
 */

import {
  escapeHtml,
  renderColoredPinyin,
  stripPinyinTones,
  speakChinese,
  highlightChineseQuote,
  countHanzi,
  normalizeDateWithYear,
  isShorthandYtSource,
  TONE_KEYS,
} from './pinyin.js';
import { isDueForReview, formatRelativeDate } from './srs.js';
import { parseChineseInput } from './parser.js';
import {
  initSupabase,
  onAuthStateChange,
  signIn,
  signUp,
  signOut,
} from './supabaseClient.js';
import {
  MEDIA_TYPES,
  initStore,
  subscribe,
  getState,
  getCloudUser,
  hydrateForSignedInUser,
  clearCloudUser,
  upsertCharacter,
  updateCharacter,
  deleteCharacter,
  upsertVocab,
  updateVocab,
  deleteVocab,
  upsertChengyu,
  updateChengyu,
  deleteChengyu,
  upsertColloquial,
  updateColloquial,
  deleteColloquial,
  upsertMediaNote,
  updateMediaNote,
  updateMediaSourceGroup,
  deleteMediaNote,
  upsertDailyNote,
  updateDailyNote,
  deleteDailyNote,
  saveScratchpadContent,
  flushSaveNow,
  recordStudyReview,
  getAllReviewableItems,
} from './store.js';

const ui = {
  view: 'characters',
  search: '',
  charFilter: 'all',
  vocabFilter: 'all',
  chengyuFilter: 'all',
  colloqFilter: 'all',
  mediaFilter: 'all',
  mediaGroupMode: 'by_source',
  dailySpeakerFilter: 'all',
  triagePool: 'all_new',
  triageIdx: 0,
  inputDraft: '',
  inputMediaType: 'auto',
  inputPreview: null,
  lastSavedSummary: null, // { added, merged, destinations: [{ view, label, items }] }
  highlightedCardKey: null, // e.g. 'vocab:zhv_...'
  jumpBack: null, // { view, id, label }
  practiceMode: 'flashcard', // 'flashcard' | 'quiz'
  practiceDeck: 'due', // 'due' | 'char_c' | 'characters' | 'vocab' | 'chengyu' | 'colloquial'
  practiceIdx: 0,
  practiceFlipped: false,
  practiceQueue: [],
  quizAnswered: null,
  quizScore: { right: 0, total: 0 },
  supabaseEnabled: false,
};

function toast(msg) {
  const host = document.getElementById('toast-container');
  if (!host) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function toneBarHtml(targetInputId) {
  return `
    <div class="tone-bar" data-tone-target="${targetInputId}">
      ${TONE_KEYS.map((k) => `<button type="button" class="tone-key" data-insert-tone="${k}">${k}</button>`).join('')}
    </div>
  `;
}

function wireToneBars(root) {
  root.querySelectorAll('[data-insert-tone]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bar = btn.closest('[data-tone-target]');
      const input = document.getElementById(bar?.dataset.toneTarget);
      if (!input) return;
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      const ch = btn.dataset.insertTone;
      input.value = input.value.slice(0, start) + ch + input.value.slice(end);
      input.focus();
      input.setSelectionRange(start + ch.length, start + ch.length);
    });
  });
}

function wireAudioButtons(root) {
  root.querySelectorAll('[data-speak]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      speakChinese(btn.dataset.speak, Number(btn.dataset.rate || 0.9));
    });
  });
}

function openModal(title, html, onMount) {
  const backdrop = document.getElementById('modal-backdrop');
  document.getElementById('modal-title').textContent = title;
  const body = document.getElementById('modal-body');
  body.innerHTML = html;
  backdrop.classList.remove('hidden');
  wireToneBars(body);
  wireAudioButtons(body);
  if (onMount) onMount(body);
}

function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
}

function openAuthModal() {
  const backdrop = document.getElementById('auth-modal-backdrop');
  const body = document.getElementById('auth-modal-body');
  body.innerHTML = `
    <p class="meta-text" style="margin-top:0;">
      Sign in with your email &amp; password to sync all your Chinese notes in the cloud.
    </p>
    <form id="auth-form">
      <div class="form-group">
        <label class="form-label">Email</label>
        <input class="input" type="email" id="auth-email" required placeholder="you@example.com" />
      </div>
      <div class="form-group">
        <label class="form-label">Password</label>
        <input class="input" type="password" id="auth-password" required placeholder="••••••••" />
      </div>
      <div id="auth-error" class="meta-text" style="color:var(--accent-vermilion);margin-bottom:10px;"></div>
      <div class="flex-row">
        <button type="submit" class="btn btn-primary" style="flex:1;">Sign In</button>
        <button type="button" class="btn btn-secondary" id="btn-auth-signup">Create Account</button>
      </div>
    </form>
  `;
  backdrop.classList.remove('hidden');

  const form = body.querySelector('#auth-form');
  const errEl = body.querySelector('#auth-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    try {
      await signIn(body.querySelector('#auth-email').value.trim(), body.querySelector('#auth-password').value);
      backdrop.classList.add('hidden');
      toast('Signed in! Syncing your Chinese notebook...');
    } catch (err) {
      errEl.textContent = err.message || 'Sign in failed.';
    }
  });
  body.querySelector('#btn-auth-signup').addEventListener('click', async () => {
    errEl.textContent = '';
    try {
      await signUp(body.querySelector('#auth-email').value.trim(), body.querySelector('#auth-password').value);
      backdrop.classList.add('hidden');
      toast('Account created! Check email or sign in.');
    } catch (err) {
      errEl.textContent = err.message || 'Sign up failed.';
    }
  });
}

function updateSidebarAndBanner() {
  const s = getState();
  const setTxt = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(v);
  };

  setTxt('badge-characters', s.characters.length);
  setTxt('badge-vocab', s.vocab.length);
  setTxt('badge-chengyu', s.chengyu.length);
  setTxt('badge-colloquial', s.colloquial.length);
  setTxt('badge-media', s.mediaNotes.length);
  setTxt('badge-daily', s.dailyNotes.length);

  const allItems = getAllReviewableItems();
  const unsortedCount = allItems.filter((x) => x.item.status === 'new').length;
  const triageBadge = document.getElementById('badge-triage');
  if (triageBadge) {
    triageBadge.textContent = String(unsortedCount);
    triageBadge.classList.toggle('hidden', unsortedCount === 0);
  }

  const dueCount = allItems.filter((x) => isDueForReview(x.item)).length;
  setTxt('badge-reviews', dueCount);

  setTxt('sidebar-streak', `${s.settings?.streakDays || 0} day streak`);
  setTxt('sidebar-reviewed-today', `${s.settings?.reviewedTodayCount || 0} reviewed today`);
  setTxt('sidebar-due-summary', dueCount > 0 ? `${dueCount} due for review` : 'All caught up!');

  // Active nav highlight
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === ui.view);
  });

  // Auth widget
  const authWidget = document.getElementById('auth-widget');
  if (authWidget) {
    if (!ui.supabaseEnabled) {
      authWidget.classList.add('hidden');
    } else {
      authWidget.classList.remove('hidden');
      const user = getCloudUser();
      if (user) {
        authWidget.innerHTML = `
          <div class="auth-email" title="${escapeHtml(user.email || '')}">☁ ${escapeHtml(user.email || 'Signed in')}</div>
          <div class="auth-status-row">
            <span class="badge badge-jade">Synced</span>
            <button type="button" class="btn btn-ghost btn-xs" id="btn-sign-out">Sign out</button>
          </div>
        `;
        authWidget.querySelector('#btn-sign-out')?.addEventListener('click', async () => {
          await signOut();
          clearCloudUser();
          toast('Signed out.');
        });
      } else {
        authWidget.innerHTML = `
          <div class="meta-text" style="margin-bottom:6px;">Cloud Sync Ready</div>
          <button type="button" class="btn btn-primary btn-sm" id="btn-open-auth" style="width:100%;">Sign in to Sync</button>
        `;
        authWidget.querySelector('#btn-open-auth')?.addEventListener('click', openAuthModal);
      }
    }
  }

  // Reminder banner
  const banner = document.getElementById('reminder-banner');
  if (banner) {
    if (dueCount > 0 && ui.view !== 'practice' && ui.view !== 'reviews') {
      banner.classList.remove('hidden');
      banner.innerHTML = `
        <div><strong>◷ ${dueCount} Chinese items</strong> ready for spaced review.</div>
        <button type="button" class="btn btn-primary btn-sm" id="banner-start-review">Review Now</button>
      `;
      banner.querySelector('#banner-start-review')?.addEventListener('click', () => {
        ui.practiceDeck = 'due';
        ui.practiceQueue = [];
        switchView('practice');
      });
    } else {
      banner.classList.add('hidden');
    }
  }
}

function switchView(view) {
  ui.view = view;
  ui.highlightedCardKey = null;
  ui.jumpBack = null;
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// ============================================================================
// Bidirectional Cross-Links (汉字 Characters ↔ 词汇 Vocabulary & 成语 Chengyu)
// ============================================================================
function getRelatedForCharacter(charItem, s) {
  const ch = String(charItem?.character || '').trim();
  const linkedWord = String(charItem?.word || '').trim();
  const isSingleChar = ch && countHanzi(ch) === 1;

  const vocab = s.vocab.filter((v) => {
    if (!v.word) return false;
    if (isSingleChar && v.word.includes(ch)) return true;
    if (linkedWord && v.word === linkedWord) return true;
    return false;
  });

  const chengyu = s.chengyu.filter((cy) => {
    if (!cy.chengyu) return false;
    if (isSingleChar && cy.chengyu.includes(ch)) return true;
    if (linkedWord && cy.chengyu === linkedWord) return true;
    return false;
  });

  return { vocab, chengyu };
}

function getRelatedCharsForText(text, s) {
  const t = String(text || '').trim();
  if (!t) return [];
  const seen = new Set();
  const matches = [];
  for (const c of s.characters) {
    if (seen.has(c.id)) continue;
    const ch = String(c.character || '').trim();
    const isSingleChar = ch && countHanzi(ch) === 1;
    if ((isSingleChar && t.includes(ch)) || (c.word && c.word === t)) {
      seen.add(c.id);
      matches.push(c);
    }
  }
  return matches;
}

function findNotebookTargetForTerm(term, s) {
  const t = String(term || '').trim();
  if (!t) return null;
  const v = s.vocab.find((x) => x.word === t);
  if (v) return { view: 'vocab', id: v.id, icon: '▤', cls: 'cross-link-vocab', label: v.word };
  const cy = s.chengyu.find((x) => x.chengyu === t);
  if (cy) return { view: 'chengyu', id: cy.id, icon: '❝', cls: 'cross-link-chengyu', label: cy.chengyu };
  const ch = s.characters.find((x) => x.character === t || x.word === t);
  if (ch) return { view: 'characters', id: ch.id, icon: '字', cls: 'cross-link-char', label: ch.character };
  const col = s.colloquial.find((x) => x.phrase === t);
  if (col) return { view: 'colloquial', id: col.id, icon: '⚡', cls: 'cross-link-colloq', label: col.phrase };
  return null;
}

function findSourceTarget(item, s) {
  const rawSource = String(item?.source || '').trim();
  const rawEx = String(item?.example || item?.notes || '').trim();
  const cleanSource = rawSource
    .replace(/\s*\(\d{1,2}\/\d{1,2}(?:\/\d{4})?[^)]*\)\s*$/, '')
    .trim();
  const norm = (str) => String(str || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const cNorm = norm(cleanSource);

  // 1. Exact quote match in Media Notes (preferring one whose sourceTitle also matches)
  if (rawEx.length >= 6) {
    const quoteHits = s.mediaNotes.filter((m) => m.quote && (m.quote.includes(rawEx) || rawEx.includes(m.quote)));
    if (quoteHits.length) {
      const exactHit = cNorm
        ? quoteHits.find((m) => norm(m.sourceTitle) === cNorm || norm(m.sourceTitle).includes(cNorm) || cNorm.includes(norm(m.sourceTitle)))
        : null;
      const chosen = exactHit || quoteHits[0];
      return { view: 'media', id: chosen.id, icon: '▶', title: chosen.sourceTitle, dateLabel: normalizeDateWithYear(chosen.dateLabel || ''), quote: chosen.quote || '' };
    }
  }

  // 2. Match Media Notes by sourceTitle (exact, then partial)
  if (cNorm.length >= 2 && !isShorthandYtSource(rawSource)) {
    const exactTitle = s.mediaNotes.find((m) => norm(m.sourceTitle) === cNorm);
    if (exactTitle) return { view: 'media', id: exactTitle.id, icon: '▶', title: exactTitle.sourceTitle, dateLabel: normalizeDateWithYear(exactTitle.dateLabel || ''), quote: exactTitle.quote || '' };

    if (cNorm.length >= 3) {
      const partialTitle = s.mediaNotes.find((m) => {
        const mn = norm(m.sourceTitle);
        return mn.length >= 3 && (mn.includes(cNorm) || cNorm.includes(mn));
      });
      if (partialTitle) return { view: 'media', id: partialTitle.id, icon: '▶', title: partialTitle.sourceTitle, dateLabel: normalizeDateWithYear(partialTitle.dateLabel || ''), quote: partialTitle.quote || '' };
    }
  }

  // 3. Match Daily & Family Notes by quote or speaker
  if (rawEx.length >= 6) {
    const dailyQuote = s.dailyNotes.find((d) => d.quote && (d.quote.includes(rawEx) || rawEx.includes(d.quote)));
    if (dailyQuote) return { view: 'daily', id: dailyQuote.id, icon: '☀', title: dailyQuote.speaker, dateLabel: normalizeDateWithYear(dailyQuote.dateLabel || ''), quote: dailyQuote.quote || '' };
  }
  if (cNorm) {
    const dailySpeaker = s.dailyNotes.find((d) => norm(d.speaker) === cNorm || (cNorm.includes(norm(d.speaker)) && norm(d.speaker).length >= 3));
    if (dailySpeaker) return { view: 'daily', id: dailySpeaker.id, icon: '☀', title: dailySpeaker.speaker, dateLabel: normalizeDateWithYear(dailySpeaker.dateLabel || ''), quote: dailySpeaker.quote || '' };
  }

  return null;
}

function getRelatedMediaForItem(kind, item, s) {
  if (!item) return [];
  if (kind === 'character') {
    return getRelatedMediaForCharacter(item, getRelatedForCharacter(item, s), s);
  }
  const results = [];
  const seen = new Set();
  const addMedia = (m) => {
    if (!m) return;
    const key = `media:${m.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      view: 'media',
      id: m.id,
      icon: '▶',
      title: m.sourceTitle || 'Chinese Note',
      dateLabel: normalizeDateWithYear(m.dateLabel || ''),
      quote: m.quote || '',
    });
  };
  const addDaily = (d) => {
    if (!d) return;
    const key = `daily:${d.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      view: 'daily',
      id: d.id,
      icon: '☀',
      title: d.speaker || 'Daily',
      dateLabel: normalizeDateWithYear(d.dateLabel || ''),
      quote: d.quote || '',
    });
  };
  const direct = findSourceTarget(item, s);
  if (direct) {
    if (direct.view === 'media') addMedia(s.mediaNotes.find((m) => m.id === direct.id));
    else if (direct.view === 'daily') addDaily(s.dailyNotes.find((d) => d.id === direct.id));
  }
  const term = String(item.word || item.chengyu || item.phrase || '').trim();
  if (term.length >= 2) {
    s.mediaNotes.forEach((m) => {
      if ((m.focusWords || []).includes(term) || (m.quote && m.quote.includes(term))) addMedia(m);
    });
    s.dailyNotes.forEach((d) => {
      if (d.quote && d.quote.includes(term)) addDaily(d);
    });
  }
  return results;
}

function getExistingMediaSources(s) {
  const existingSources = [];
  const seenSrc = new Set();
  for (const m of (s.mediaNotes || [])) {
    const t = (m.sourceTitle || '').trim();
    if (!t || seenSrc.has(t)) continue;
    seenSrc.add(t);
    existingSources.push({
      sourceTitle: t,
      mediaType: m.mediaType || 'youtube',
      dateLabel: normalizeDateWithYear(m.dateLabel || ''),
    });
  }
  return existingSources;
}

function formatSourceLabel(title, dateLabel) {
  const t = String(title || '').trim();
  const d = normalizeDateWithYear(dateLabel || '');
  if (!t) return d;
  return d ? `${t} (${d})` : t;
}

function renderModalLinkedMediaSection(kind, existing, s) {
  const linkedMedia = existing ? getRelatedMediaForItem(kind, existing, s) : [];
  const existingSources = getExistingMediaSources(s);
  const rawSrc = String(existing?.source || '').trim();
  const cleanExistingSrc = rawSrc && !isShorthandYtSource(rawSrc) ? normalizeDateWithYear(rawSrc) : '';
  const effectiveSource =
    cleanExistingSrc ||
    (linkedMedia.length ? formatSourceLabel(linkedMedia[0].title, linkedMedia[0].dateLabel) : '');

  const linkedBoxHtml = linkedMedia.length
    ? `
      <div class="modal-linked-media">
        <div class="form-label" style="margin:0;">Linked Media Source${linkedMedia.length > 1 ? 's' : ''} (${linkedMedia.length})</div>
        ${linkedMedia.slice(0, 4).map((lm) => `
          <div class="modal-linked-media-item">
            <div class="flex-between">
              <strong style="font-size:13px;">${lm.icon} ${escapeHtml(formatSourceLabel(lm.title, lm.dateLabel))}</strong>
              <button type="button" class="btn btn-ghost btn-xs" data-modal-jump-view="${lm.view}" data-modal-jump-id="${escapeHtml(lm.id)}">Open Quote ↗</button>
            </div>
            ${lm.quote ? `<div class="modal-linked-media-quote">“${escapeHtml(lm.quote.slice(0, 140))}${lm.quote.length > 140 ? '…' : ''}”</div>` : ''}
          </div>
        `).join('')}
      </div>
    `
    : '';

  const pickerHtml = existingSources.length
    ? `
      <div class="form-group">
        <label class="form-label">Link / Pick Media Source</label>
        <select class="select" id="f-pick-source">
          <option value="">— Keep custom source below or pick a media source —</option>
          ${existingSources.map((src, idx) => {
            const label = formatSourceLabel(src.sourceTitle, src.dateLabel);
            const ti = MEDIA_TYPES.find((t) => t.id === src.mediaType) || MEDIA_TYPES[0];
            const sel = effectiveSource && effectiveSource.startsWith(src.sourceTitle) ? 'selected' : '';
            return `<option value="${idx}" ${sel}>${ti.icon} ${escapeHtml(label)}</option>`;
          }).join('')}
        </select>
      </div>
    `
    : '';

  return {
    effectiveSource,
    existingSources,
    html: `
      ${linkedBoxHtml}
      ${pickerHtml}
      <div class="form-group">
        <label class="form-label">Source</label>
        <input class="input" id="f-source" value="${escapeHtml(effectiveSource)}" placeholder="e.g. 陈一枝 - ... (11/18/2026)" />
      </div>
    `,
  };
}

function wireModalLinkedMedia(body, existingSources) {
  const picker = body.querySelector('#f-pick-source');
  const srcInput = body.querySelector('#f-source');
  if (picker && srcInput) {
    picker.addEventListener('change', () => {
      if (picker.value === '') return;
      const picked = existingSources[Number(picker.value)];
      if (!picked) return;
      srcInput.value = formatSourceLabel(picked.sourceTitle, picked.dateLabel);
    });
  }
  body.querySelectorAll('[data-modal-jump-view][data-modal-jump-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetView = btn.dataset.modalJumpView;
      const targetId = btn.dataset.modalJumpId;
      closeModal();
      jumpToCard(targetView, targetId);
    });
  });
}

function getRelatedMediaForCharacter(charItem, rel, s) {
  const results = [];
  const seen = new Set();

  const addMedia = (m) => {
    if (!m) return;
    const key = `media:${m.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      view: 'media',
      id: m.id,
      icon: '▶',
      title: m.sourceTitle || 'Chinese Note',
      dateLabel: m.dateLabel || '',
      quote: m.quote || '',
    });
  };

  const addDaily = (d) => {
    if (!d) return;
    const key = `daily:${d.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      view: 'daily',
      id: d.id,
      icon: '☀',
      title: d.speaker || 'Daily',
      dateLabel: d.dateLabel || '',
      quote: d.quote || '',
    });
  };

  const addTarget = (t) => {
    if (!t) return;
    if (t.view === 'media') addMedia(s.mediaNotes.find((m) => m.id === t.id));
    else if (t.view === 'daily') addDaily(s.dailyNotes.find((d) => d.id === t.id));
  };

  // 1. Direct match from character's own source / notes
  addTarget(findSourceTarget(charItem, s));

  // 2. Inherited media quote from linked Vocabulary & Chengyu (e.g. 酬 ← 薪酬 ← media quote)
  for (const v of (rel?.vocab || [])) {
    addTarget(findSourceTarget(v, s));
    if (v.word && v.word.length >= 2) {
      s.mediaNotes.forEach((m) => {
        if ((m.focusWords || []).includes(v.word) || (m.quote && m.quote.includes(v.word))) addMedia(m);
      });
    }
  }
  for (const cy of (rel?.chengyu || [])) {
    addTarget(findSourceTarget(cy, s));
    if (cy.chengyu) {
      s.mediaNotes.forEach((m) => {
        if ((m.focusWords || []).includes(cy.chengyu) || (m.quote && m.quote.includes(cy.chengyu))) addMedia(m);
      });
    }
  }

  // 3. Any Media or Daily quote directly containing this character
  const ch = String(charItem?.character || '').trim();
  if (ch) {
    s.mediaNotes.forEach((m) => {
      if ((m.quote && m.quote.includes(ch)) || (m.focusWords || []).includes(ch)) addMedia(m);
    });
    s.dailyNotes.forEach((d) => {
      if (d.quote && d.quote.includes(ch)) addDaily(d);
    });
  }

  return results;
}

function renderSourceLinkHtml(item, backView, backId, backLabel, s, prefix = '') {
  let target = findSourceTarget(item, s);
  if (!target) {
    const term = String(item?.word || item?.chengyu || item?.phrase || '').trim();
    if (term.length >= 2) {
      const mHit = s.mediaNotes.find((m) => (m.focusWords || []).includes(term) || (m.quote && m.quote.includes(term)));
      if (mHit) target = { view: 'media', id: mHit.id, icon: '▶', title: mHit.sourceTitle, dateLabel: normalizeDateWithYear(mHit.dateLabel || '') };
      else {
        const dHit = s.dailyNotes.find((d) => d.quote && d.quote.includes(term));
        if (dHit) target = { view: 'daily', id: dHit.id, icon: '☀', title: dHit.speaker, dateLabel: normalizeDateWithYear(dHit.dateLabel || '') };
      }
    }
  }
  if (target) {
    const displayLabel = formatSourceLabel(target.title, target.dateLabel);
    return `
      <button type="button" class="source-link-btn"
        data-jump-view="${target.view}" data-jump-id="${escapeHtml(target.id)}"
        data-back-view="${backView}" data-back-id="${escapeHtml(backId)}" data-back-label="${escapeHtml(backLabel)}"
        title="Open in ${target.view === 'daily' ? 'Daily & Family' : 'Notes from Media'}: ${escapeHtml(target.title)}">
        <span>${target.icon}</span>
        <span>${prefix ? escapeHtml(prefix) : ''}${escapeHtml(displayLabel)}</span>
        <span style="opacity:0.7;">↗</span>
      </button>
    `;
  }
  const rawSrc = String(item?.source || '').trim();
  if (!rawSrc || isShorthandYtSource(rawSrc)) return '';
  return `<span class="meta-text">${prefix ? escapeHtml(prefix) : ''}${escapeHtml(normalizeDateWithYear(rawSrc))}</span>`;
}

function jumpToCard(targetView, targetId, backInfo = null) {
  if (targetView === 'characters') ui.charFilter = 'all';
  else if (targetView === 'vocab') ui.vocabFilter = 'all';
  else if (targetView === 'chengyu') ui.chengyuFilter = 'all';
  else if (targetView === 'colloquial') ui.colloqFilter = 'all';
  else if (targetView === 'media') ui.mediaFilter = 'all';
  else if (targetView === 'daily') ui.dailySpeakerFilter = 'all';

  ui.view = targetView;
  ui.highlightedCardKey = targetId ? `${targetView}:${targetId}` : null;
  ui.jumpBack = backInfo;
  render();

  if (targetId) {
    requestAnimationFrame(() => {
      const card = document.querySelector(`[data-card-key="${CSS.escape(`${targetView}:${targetId}`)}"]`);
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  } else {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

function renderJumpBackBar() {
  if (!ui.jumpBack) return '';
  return `
    <div class="jump-back-bar">
      <div class="flex-row">
        <button type="button" class="btn btn-secondary btn-xs" id="btn-jump-back">← Back to ${escapeHtml(ui.jumpBack.label)}</button>
        <span class="meta-text">Jumped from linked notebook entry</span>
      </div>
      <button type="button" class="btn btn-ghost btn-xs" id="btn-dismiss-jump-back" aria-label="Dismiss">✕</button>
    </div>
  `;
}

function wireJumpButtons(root) {
  root.querySelectorAll('[data-jump-view][data-jump-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const backInfo = btn.dataset.backView
        ? { view: btn.dataset.backView, id: btn.dataset.backId || '', label: btn.dataset.backLabel || 'Previous' }
        : null;
      jumpToCard(btn.dataset.jumpView, btn.dataset.jumpId, backInfo);
    });
  });

  root.querySelector('#btn-jump-back')?.addEventListener('click', () => {
    if (!ui.jumpBack) return;
    const prev = ui.jumpBack;
    // Allow ping-ponging back and forth cleanly!
    const currentKey = ui.highlightedCardKey || '';
    const [curV, curId] = currentKey.split(':');
    const curCardEl = curId ? document.querySelector(`[data-card-key="${CSS.escape(currentKey)}"]`) : null;
    const curLabel = curCardEl?.dataset.cardLabel || '';
    const nextBack = curV && curId && curLabel ? { view: curV, id: curId, label: curLabel } : null;
    jumpToCard(prev.view, prev.id, nextBack);
  });

  root.querySelector('#btn-dismiss-jump-back')?.addEventListener('click', () => {
    ui.jumpBack = null;
    ui.highlightedCardKey = null;
    render();
  });
}

// ============================================================================
// VIEW 1: Input & Organize
// ============================================================================
function renderInputView(root) {
  const p = ui.inputPreview;
  const totalDetected = p
    ? p.characters.length + p.vocab.length + p.chengyu.length + p.colloquial.length + p.mediaNotes.length + p.dailyNotes.length
    : 0;

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">✦ Input &amp; Organize</h1>
        <p class="page-subtitle">Paste raw Chinese notes from YouTube, 小红书 (RedNote), articles, Obsidian tables, or family quotes—auto-sorted with duplicate protection.</p>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="flex-between" style="margin-bottom:10px;">
          <strong>1. Paste Chinese Notes</strong>
          <select class="select" id="inp-media-type" style="width:auto;padding:5px 10px;font-size:12.5px;">
            <option value="auto" ${ui.inputMediaType === 'auto' ? 'selected' : ''}>Auto-detect Source</option>
            ${MEDIA_TYPES.map((t) => `<option value="${t.id}" ${ui.inputMediaType === t.id ? 'selected' : ''}>${t.icon} ${t.label}</option>`).join('')}
          </select>
        </div>
        <textarea class="textarea" id="inp-raw" style="min-height:260px;" placeholder="Examples:
12/05/2026
陈一枝 - 如何理财
生搬硬套，纸上谈兵
所以不难发现生搬硬套的理财建议多少有些纸上谈兵

OR:
剐蹭 - to scrape / minor fender-bender

OR:
Mom: 鹰需要一片辽阔的地方来飞">${escapeHtml(ui.inputDraft)}</textarea>

        <div class="flex-between" style="margin-top:12px;">
          <span class="meta-text">Supports words, definitions, quotes &amp; Markdown tables</span>
          <div class="flex-row">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-clear-input">Clear</button>
            <button type="button" class="btn btn-primary" id="btn-analyze-input">✦ Analyze &amp; Sort</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="flex-between" style="margin-bottom:10px;">
          <strong>2. Smart Filing Preview</strong>
          ${p ? `<span class="badge badge-jade">${totalDetected} items detected</span>` : '<span class="badge badge-muted">Waiting for input</span>'}
        </div>
        ${
          !p
            ? (ui.lastSavedSummary
                ? `<div class="card" style="background:var(--accent-jade-soft);border-color:#b2d6cb;padding:18px;">
                    <strong style="color:var(--accent-jade);display:block;margin-bottom:8px;">✓ Saved ${ui.lastSavedSummary.added} new item${ui.lastSavedSummary.added === 1 ? '' : 's'}${ui.lastSavedSummary.merged ? ` (${ui.lastSavedSummary.merged} updated)` : ''}!</strong>
                    <div style="display:flex;flex-direction:column;gap:8px;">
                      ${ui.lastSavedSummary.destinations.map((d) => `
                        <div class="flex-between" style="background:#fff;padding:8px 11px;border-radius:8px;border:1px solid var(--border-light);">
                          <div>
                            <strong>${d.label}</strong>
                            <span class="meta-text" style="margin-left:6px;">${escapeHtml(d.items.slice(0, 5).join(' · '))}${d.items.length > 5 ? '…' : ''}</span>
                          </div>
                          <button type="button" class="btn btn-sm btn-jade" data-jump-saved="${d.view}">Open →</button>
                        </div>
                      `).join('')}
                    </div>
                  </div>`
                : `<div class="empty-state" style="padding:36px 16px;">
                    Paste any Chinese notes on the left and click <strong>Analyze &amp; Sort</strong>.<br/><br/>
                    • Single characters → <strong>字 汉字 Characters</strong><br/>
                    • 4-char idioms → <strong>❝ 成语 Chengyu</strong><br/>
                    • Words &amp; definitions (e.g. <code>剐蹭 - to scrape</code>) → <strong>▤ Vocabulary</strong><br/>
                    • YouTube / RedNote / Comments → <strong>▶ Notes from Media</strong><br/>
                    • <code>Mom:</code> / <code>Dad:</code> quotes → <strong>☀ Daily &amp; Family</strong>
                  </div>`)
            : `
              <div style="max-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;">
                ${p.characters.length ? `<div><span class="badge badge-c">字 汉字 (${p.characters.length})</span> ${p.characters.map((c) => escapeHtml(c.character + (c.word ? ` (${c.word})` : ''))).join(' · ')}</div>` : ''}
                ${p.vocab.length ? `<div><span class="badge badge-n">▤ 词汇 (${p.vocab.length})</span> ${p.vocab.map((v) => escapeHtml(v.word)).join(' · ')}</div>` : ''}
                ${p.chengyu.length ? `<div><span class="badge badge-jade">❝ 成语 (${p.chengyu.length})</span> ${p.chengyu.map((c) => escapeHtml(c.chengyu)).join(' · ')}</div>` : ''}
                ${p.colloquial.length ? `<div><span class="badge badge-r">⚡ 口语 (${p.colloquial.length})</span> ${p.colloquial.map((c) => escapeHtml(c.phrase)).join(' · ')}</div>` : ''}
                ${p.mediaNotes.length ? `<div><span class="badge badge-muted">▶ Media Quotes (${p.mediaNotes.length})</span><div class="meta-text" style="margin-top:4px;">${p.mediaNotes.slice(0, 4).map((m) => `• [${escapeHtml(m.sourceTitle)}] ${escapeHtml(m.quote.slice(0, 50))}...`).join('<br/>')}</div></div>` : ''}
                ${p.dailyNotes.length ? `<div><span class="badge badge-c">☀ Daily/Family (${p.dailyNotes.length})</span><div class="meta-text" style="margin-top:4px;">${p.dailyNotes.map((d) => `• ${escapeHtml(d.speaker)}: ${escapeHtml(d.quote)}`).join('<br/>')}</div></div>` : ''}
              </div>
              <div style="margin-top:16px;">
                <button type="button" class="btn btn-jade" id="btn-commit-import" style="width:100%;">✓ Save All ${totalDetected} Items to Notebook (Duplicate-Safe)</button>
              </div>
            `
        }
      </div>
    </div>

    <!-- Quick Manual Entry Bar -->
    <div class="card" style="margin-top:18px;">
      <strong style="display:block;margin-bottom:10px;">Quick Add Single Item</strong>
      <div class="flex-row">
        <button type="button" class="btn btn-secondary btn-sm" data-quick-modal="character">+ 字 Character</button>
        <button type="button" class="btn btn-secondary btn-sm" data-quick-modal="vocab">+ ▤ Vocab Word</button>
        <button type="button" class="btn btn-secondary btn-sm" data-quick-modal="chengyu">+ ❝ 成语 Chengyu</button>
        <button type="button" class="btn btn-secondary btn-sm" data-quick-modal="colloquial">+ ⚡ 口语 Slang</button>
        <button type="button" class="btn btn-secondary btn-sm" data-quick-modal="media">+ ▶ Media Quote</button>
        <button type="button" class="btn btn-secondary btn-sm" data-quick-modal="daily">+ ☀ Daily / Family Quote</button>
      </div>
    </div>
  `;

  root.querySelector('#inp-media-type').addEventListener('change', (e) => {
    ui.inputMediaType = e.target.value;
  });
  root.querySelector('#inp-raw').addEventListener('input', (e) => {
    ui.inputDraft = e.target.value;
  });
  root.querySelector('#btn-clear-input').addEventListener('click', () => {
    ui.inputDraft = '';
    ui.inputPreview = null;
    render();
  });
  root.querySelector('#btn-analyze-input').addEventListener('click', () => {
    ui.inputDraft = root.querySelector('#inp-raw').value;
    ui.inputPreview = parseChineseInput(ui.inputDraft, ui.inputMediaType);
    render();
  });
  root.querySelector('#btn-commit-import')?.addEventListener('click', async () => {
    if (!ui.inputPreview) return;
    let added = 0;
    let merged = 0;
    const destinations = [];
    const track = (res) => {
      if (!res.item) return;
      if (res.merged) merged++;
      else added++;
    };
    if (ui.inputPreview.characters.length) {
      ui.inputPreview.characters.forEach((x) => track(upsertCharacter(x)));
      destinations.push({ view: 'characters', label: '字 汉字 Characters', items: ui.inputPreview.characters.map((x) => x.character) });
    }
    if (ui.inputPreview.vocab.length) {
      ui.inputPreview.vocab.forEach((x) => track(upsertVocab(x)));
      destinations.push({ view: 'vocab', label: '▤ Vocabulary 词汇', items: ui.inputPreview.vocab.map((x) => x.word) });
    }
    if (ui.inputPreview.chengyu.length) {
      ui.inputPreview.chengyu.forEach((x) => track(upsertChengyu(x)));
      destinations.push({ view: 'chengyu', label: '❝ 成语 Chengyu', items: ui.inputPreview.chengyu.map((x) => x.chengyu) });
    }
    if (ui.inputPreview.colloquial.length) {
      ui.inputPreview.colloquial.forEach((x) => track(upsertColloquial(x)));
      destinations.push({ view: 'colloquial', label: '⚡ Colloquial 口语', items: ui.inputPreview.colloquial.map((x) => x.phrase) });
    }
    if (ui.inputPreview.mediaNotes.length) {
      ui.inputPreview.mediaNotes.forEach((x) => track(upsertMediaNote(x)));
      destinations.push({ view: 'media', label: '▶ Notes from Media', items: ui.inputPreview.mediaNotes.map((x) => x.sourceTitle) });
    }
    if (ui.inputPreview.dailyNotes.length) {
      ui.inputPreview.dailyNotes.forEach((x) => track(upsertDailyNote(x)));
      destinations.push({ view: 'daily', label: '☀ Daily & Family', items: ui.inputPreview.dailyNotes.map((x) => x.speaker) });
    }

    try {
      await flushSaveNow();
    } catch (err) {
      console.warn('[Biji] Cloud flush warning:', err);
    }

    ui.lastSavedSummary = { added, merged, destinations };
    ui.inputDraft = '';
    ui.inputPreview = null;
    toast(`Saved ${added} new items (${merged} existing updated/skipped).`);
    render();
  });

  root.querySelectorAll('[data-jump-saved]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.jumpSaved));
  });

  root.querySelectorAll('[data-quick-modal]').forEach((btn) => {
    btn.addEventListener('click', () => openQuickAddModal(btn.dataset.quickModal));
  });
}

// ============================================================================
// VIEW 2: Scratchpad 随手记
// ============================================================================
function renderScratchpadView(root) {
  const s = getState();
  const note = s.scratchpad[0] || { id: 'zh_scratch_main', title: '随手记 Scratchpad', content: '' };

  function buildConnectionsHtml(text) {
    const t = String(text || '').trim();
    if (!t) return '<div class="meta-text">Type or paste anything Chinese on the left—matching 汉字, 词汇, 成语, 口语, and Media quotes from your notebook will light up automatically here.</div>';
    const hits = [];
    for (const c of s.characters) {
      if (c.character && t.includes(c.character)) {
        hits.push(`<div class="search-result-item" data-jump="characters"><strong>字 ${escapeHtml(c.character)}</strong> ${renderColoredPinyin(c.pinyin)} <span class="meta-text">${escapeHtml(c.word || c.meaning)}</span></div>`);
      }
    }
    for (const v of s.vocab) {
      if (v.word && v.word.length >= 2 && t.includes(v.word)) {
        hits.push(`<div class="search-result-item" data-jump="vocab"><strong>▤ ${escapeHtml(v.word)}</strong> ${renderColoredPinyin(v.pinyin)} <span class="meta-text">${escapeHtml(v.meaning)}</span></div>`);
      }
    }
    for (const cy of s.chengyu) {
      if (cy.chengyu && t.includes(cy.chengyu)) {
        hits.push(`<div class="search-result-item" data-jump="chengyu"><strong>❝ ${escapeHtml(cy.chengyu)}</strong> ${renderColoredPinyin(cy.pinyin)} <div class="meta-text">${escapeHtml(cy.meaning)}</div></div>`);
      }
    }
    for (const col of s.colloquial) {
      if (col.phrase && t.includes(col.phrase)) {
        hits.push(`<div class="search-result-item" data-jump="colloquial"><strong>⚡ ${escapeHtml(col.phrase)}</strong> <span class="meta-text">${escapeHtml(col.meaning)}</span></div>`);
      }
    }
    if (!hits.length) {
      return '<div class="meta-text">No existing notebook matches yet—looks like fresh Chinese material! Click <strong>Send to Input &amp; Organize</strong> whenever you want to file it.</div>';
    }
    return hits.slice(0, 18).join('');
  }

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">◫ Scratchpad 随手记</h1>
        <p class="page-subtitle">Stress-free Chinese scratchpad that auto-saves like Apple Notes and connects to your existing notebook.</p>
      </div>
      <div class="flex-row">
        <span class="badge badge-jade" id="scratch-save-badge">✓ Saved</span>
        <button type="button" class="btn btn-primary btn-sm" id="btn-scratch-to-input">✦ Send to Input &amp; Organize</button>
      </div>
    </div>

    <div class="scratchpad-layout">
      <div class="card">
        <textarea class="textarea scratchpad-editor" id="scratch-textarea" placeholder="Jot down overheard phrases, RedNote words, characters you forgot how to write, or random thoughts...">${escapeHtml(note.content || '')}</textarea>
      </div>
      <div class="card">
        <strong style="display:block;margin-bottom:10px;">✦ Connected in Your Notebook</strong>
        <div id="scratch-connections">${buildConnectionsHtml(note.content)}</div>
      </div>
    </div>
  `;

  const ta = root.querySelector('#scratch-textarea');
  const connBox = root.querySelector('#scratch-connections');
  const saveBadge = root.querySelector('#scratch-save-badge');

  ta.addEventListener('input', () => {
    saveBadge.textContent = 'Saving...';
    saveScratchpadContent(note.id, ta.value, note.title);
    connBox.innerHTML = buildConnectionsHtml(ta.value);
    connBox.querySelectorAll('[data-jump]').forEach((el) => {
      el.addEventListener('click', () => switchView(el.dataset.jump));
    });
    setTimeout(() => {
      if (saveBadge) saveBadge.textContent = '✓ Saved';
    }, 300);
  });

  connBox.querySelectorAll('[data-jump]').forEach((el) => {
    el.addEventListener('click', () => switchView(el.dataset.jump));
  });

  root.querySelector('#btn-scratch-to-input').addEventListener('click', () => {
    if (!ta.value.trim()) return toast('Scratchpad is empty!');
    ui.inputDraft = ta.value;
    ui.inputPreview = parseChineseInput(ta.value, 'auto');
    switchView('input');
  });
}

// ============================================================================
// VIEW 3: To Be Learned (Triage)
// ============================================================================
function renderTriageView(root) {
  const all = getAllReviewableItems();
  const pools = {
    all_new: all.filter((x) => x.item.status === 'new'),
    learning: all.filter((x) => x.item.status === 'learning'),
    mastered: all.filter((x) => x.item.status === 'mastered'),
  };
  const list = pools[ui.triagePool] || pools.all_new;
  if (ui.triageIdx >= list.length) ui.triageIdx = 0;
  const cur = list[ui.triageIdx];

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">◎ To Be Learned</h1>
        <p class="page-subtitle">Sort through your Chinese characters, vocab, 成语, and 口语 one by one into <strong>Learning</strong> or <strong>Mastered</strong>.</p>
      </div>
    </div>

    <div class="filter-bar">
      <button class="filter-chip ${ui.triagePool === 'all_new' ? 'active' : ''}" data-pool="all_new">○ New (${pools.all_new.length})</button>
      <button class="filter-chip ${ui.triagePool === 'learning' ? 'active' : ''}" data-pool="learning">◎ Learning (${pools.learning.length})</button>
      <button class="filter-chip ${ui.triagePool === 'mastered' ? 'active' : ''}" data-pool="mastered">✓ Mastered (${pools.mastered.length})</button>
    </div>

    ${
      !cur
        ? `<div class="empty-state">Nothing left in this bucket—great work! 🎉</div>`
        : `
          <div class="flashcard-stage">
            <div class="flashcard">
              <div class="flex-row">
                <span class="badge badge-muted">${cur.label}</span>
                <span class="meta-text">${ui.triageIdx + 1} / ${list.length}</span>
              </div>
              <div class="${cur.kind === 'character' ? 'flashcard-hanzi' : 'flashcard-word'}">${escapeHtml(cur.front)}</div>
              ${cur.sub ? `<div class="char-word-title" style="color:var(--ink-secondary);">${escapeHtml(cur.sub)}</div>` : ''}
              ${cur.pinyin ? `<div style="font-size:18px;">${renderColoredPinyin(cur.pinyin)}</div>` : ''}
              ${cur.meaning ? `<div style="font-size:15.5px;color:var(--ink-primary);max-width:480px;">${escapeHtml(cur.meaning)}</div>` : ''}
              ${cur.example ? `<div class="quote-box" style="text-align:left;width:100%;">${escapeHtml(cur.example)}</div>` : ''}
              ${cur.source ? `<div class="meta-text">Source: ${escapeHtml(cur.source)}</div>` : ''}
              <div class="flex-row" style="margin-top:8px;">
                <button type="button" class="audio-btn" data-speak="${escapeHtml(cur.sub || cur.front)}">🔊 Listen (中文)</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-triage-prev">← Prev</button>
                <button type="button" class="btn btn-primary" id="btn-triage-learn">◎ To Be Learned</button>
                <button type="button" class="btn btn-jade" id="btn-triage-acquired">✓ Acquired</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-triage-next">Skip →</button>
              </div>
            </div>
          </div>
        `
    }
  `;

  wireAudioButtons(root);
  root.querySelectorAll('[data-pool]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.triagePool = btn.dataset.pool;
      ui.triageIdx = 0;
      render();
    });
  });

  if (cur) {
    const setStatus = (st) => {
      if (cur.kind === 'character') updateCharacter(cur.item.id, { status: st });
      else if (cur.kind === 'vocab') updateVocab(cur.item.id, { status: st });
      else if (cur.kind === 'chengyu') updateChengyu(cur.item.id, { status: st });
      else if (cur.kind === 'colloquial') updateColloquial(cur.item.id, { status: st });
      render();
    };
    root.querySelector('#btn-triage-learn')?.addEventListener('click', () => setStatus('learning'));
    root.querySelector('#btn-triage-acquired')?.addEventListener('click', () => setStatus('mastered'));
    root.querySelector('#btn-triage-next')?.addEventListener('click', () => {
      ui.triageIdx = (ui.triageIdx + 1) % list.length;
      render();
    });
    root.querySelector('#btn-triage-prev')?.addEventListener('click', () => {
      ui.triageIdx = (ui.triageIdx - 1 + list.length) % list.length;
      render();
    });
  }
}

// ============================================================================
// VIEW 4: 汉字 Characters (汉语一级字 + [c] Recognition)
// ============================================================================
function renderCharactersView(root) {
  const s = getState();
  if (!['all', 'new', 'learning', 'mastered'].includes(ui.charFilter)) ui.charFilter = 'all';
  const list = s.characters.filter((c) => ui.charFilter === 'all' || c.status === ui.charFilter);

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">字 汉字 Characters (汉语一级字)</h1>
        <p class="page-subtitle">Characters you're learning to recognize—with tone-colored Pinyin, linked compound words, and audio.</p>
      </div>
      <div class="flex-row">
        <div class="tone-legend">
          <span class="tone-1">1 ā</span>
          <span class="tone-2">2 á</span>
          <span class="tone-3">3 ǎ</span>
          <span class="tone-4">4 à</span>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-char">+ Add 汉字</button>
      </div>
    </div>

    ${renderJumpBackBar()}

    <div class="filter-bar">
      <button class="filter-chip ${ui.charFilter === 'all' ? 'active' : ''}" data-cf="all">All (${s.characters.length})</button>
      <button class="filter-chip ${ui.charFilter === 'new' ? 'active' : ''}" data-cf="new">○ New (${s.characters.filter((x) => x.status === 'new').length})</button>
      <button class="filter-chip ${ui.charFilter === 'learning' ? 'active' : ''}" data-cf="learning">◎ Learning (${s.characters.filter((x) => x.status === 'learning').length})</button>
      <button class="filter-chip ${ui.charFilter === 'mastered' ? 'active' : ''}" data-cf="mastered">✓ Mastered (${s.characters.filter((x) => x.status === 'mastered').length})</button>
    </div>

    ${
      !list.length
        ? `<div class="empty-state">No characters in this filter yet.</div>`
        : `
          <div class="char-grid">
            ${list.map((c) => {
              const rel = getRelatedForCharacter(c, s);
              const linkedMedia = getRelatedMediaForCharacter(c, rel, s);
              const rawSrc = String(c.source || '').trim();
              const showPlainSource = !linkedMedia.length && rawSrc && !isShorthandYtSource(rawSrc);
              const cardKey = `characters:${c.id}`;
              const isHighlighted = ui.highlightedCardKey === cardKey;
              return `
                <div class="card card-hover char-card ${isHighlighted ? 'card-jump-highlight' : ''}" data-card-key="${escapeHtml(cardKey)}" data-card-label="字 ${escapeHtml(c.character)}">
                  <div class="char-hero-row">
                    <div class="char-glyph">${escapeHtml(c.character)}</div>
                    <div class="char-meta">
                      <div class="char-word-title">${escapeHtml(c.word || c.character)}</div>
                      <div class="char-pinyin">${renderColoredPinyin(c.pinyin) || '<span class="meta-text">Add pinyin</span>'}</div>
                      ${c.meaning ? `<div class="meta-text" style="color:var(--ink-secondary);margin-top:2px;">${escapeHtml(c.meaning)}</div>` : ''}
                    </div>
                  </div>
                  <div class="flex-row">
                    <button type="button" class="badge ${c.status === 'mastered' ? 'badge-jade' : 'badge-muted'}" style="border:none;cursor:pointer;" data-toggle-char="${c.id}">
                      ${c.status === 'mastered' ? '✓ Mastered' : c.status === 'learning' ? '◎ Learning' : '○ New'}
                    </button>
                    ${
                      linkedMedia.length
                        ? `<button type="button" class="source-link-btn" style="padding:1px 6px;font-size:12px;"
                            data-jump-view="${linkedMedia[0].view}" data-jump-id="${escapeHtml(linkedMedia[0].id)}"
                            data-back-view="characters" data-back-id="${escapeHtml(c.id)}" data-back-label="字 ${escapeHtml(c.character)}"
                            title="Jump to quote: ${escapeHtml(linkedMedia[0].quote.slice(0, 80))}">
                            ${linkedMedia[0].icon} ${linkedMedia.length} quote${linkedMedia.length > 1 ? 's' : ''} ↗
                          </button>`
                        : ''
                    }
                  </div>
                  ${
                    rel.vocab.length || rel.chengyu.length
                      ? `<div class="cross-links-row">
                          <span class="cross-links-label">In Vocab / 成语:</span>
                          ${rel.vocab.map((v) => `
                            <button type="button" class="cross-link-pill cross-link-vocab"
                              data-jump-view="vocab" data-jump-id="${escapeHtml(v.id)}"
                              data-back-view="characters" data-back-id="${escapeHtml(c.id)}" data-back-label="字 ${escapeHtml(c.character)}"
                              title="Jump to Vocabulary: ${escapeHtml(v.word)}">
                              ▤ ${escapeHtml(v.word)}
                            </button>
                          `).join('')}
                          ${rel.chengyu.map((cy) => `
                            <button type="button" class="cross-link-pill cross-link-chengyu"
                              data-jump-view="chengyu" data-jump-id="${escapeHtml(cy.id)}"
                              data-back-view="characters" data-back-id="${escapeHtml(c.id)}" data-back-label="字 ${escapeHtml(c.character)}"
                              title="Jump to 成语: ${escapeHtml(cy.chengyu)}">
                              ❝ ${escapeHtml(cy.chengyu)}
                            </button>
                          `).join('')}
                        </div>`
                      : ''
                  }
                  ${
                    linkedMedia.length
                      ? `<div class="cross-links-row" style="margin-top:6px;">
                          ${linkedMedia.slice(0, 2).map((lm) => `
                            <button type="button" class="source-link-btn"
                              data-jump-view="${lm.view}" data-jump-id="${escapeHtml(lm.id)}"
                              data-back-view="characters" data-back-id="${escapeHtml(c.id)}" data-back-label="字 ${escapeHtml(c.character)}"
                              title="${escapeHtml(lm.quote)}">
                              <span>${lm.icon}</span>
                              <span>${escapeHtml(formatSourceLabel(lm.title, lm.dateLabel))}</span>
                              <span style="opacity:0.7;">↗</span>
                            </button>
                          `).join('')}
                        </div>`
                      : (showPlainSource ? `<div class="meta-text">Source: ${escapeHtml(normalizeDateWithYear(rawSrc))}</div>` : '')
                  }
                  <div class="flex-between" style="margin-top:auto;padding-top:6px;border-top:1px solid var(--border-light);">
                    <button type="button" class="audio-btn" data-speak="${escapeHtml(c.word || c.character)}">🔊 读音</button>
                    <div class="flex-row">
                      <button type="button" class="btn btn-ghost btn-xs" data-edit-char="${c.id}">Edit</button>
                      <button type="button" class="btn btn-danger-ghost btn-xs" data-del-char="${c.id}">Delete</button>
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `
    }
  `;

  wireAudioButtons(root);
  wireJumpButtons(root);
  root.querySelector('#btn-add-char').addEventListener('click', () => openQuickAddModal('character'));
  root.querySelectorAll('[data-cf]').forEach((b) => b.addEventListener('click', () => { ui.charFilter = b.dataset.cf; render(); }));
  root.querySelectorAll('[data-toggle-char]').forEach((b) => b.addEventListener('click', () => {
    const c = s.characters.find((x) => x.id === b.dataset.toggleChar);
    if (!c) return;
    const next = c.status === 'new' ? 'learning' : c.status === 'learning' ? 'mastered' : 'new';
    updateCharacter(c.id, { status: next });
    render();
  }));
  root.querySelectorAll('[data-edit-char]').forEach((b) => b.addEventListener('click', () => {
    const c = s.characters.find((x) => x.id === b.dataset.editChar);
    if (c) openQuickAddModal('character', c);
  }));
  root.querySelectorAll('[data-del-char]').forEach((b) => b.addEventListener('click', () => {
    deleteCharacter(b.dataset.delChar);
    toast('Character deleted.');
    render();
  }));
}

// ============================================================================
// VIEW 5: Vocabulary (词汇)
// ============================================================================
function renderVocabView(root) {
  const s = getState();
  if (!['all', 'new', 'learning', 'mastered'].includes(ui.vocabFilter)) ui.vocabFilter = 'all';
  const list = s.vocab.filter((v) => ui.vocabFilter === 'all' || v.status === ui.vocabFilter);

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">▤ Vocabulary 词汇</h1>
        <p class="page-subtitle">Your Chinese vocabulary deck with tone-colored Pinyin, context quotes, and linked 汉字 Characters.</p>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="btn-add-vocab">+ Add Word</button>
    </div>

    ${renderJumpBackBar()}

    <div class="filter-bar">
      <button class="filter-chip ${ui.vocabFilter === 'all' ? 'active' : ''}" data-vf="all">All (${s.vocab.length})</button>
      <button class="filter-chip ${ui.vocabFilter === 'new' ? 'active' : ''}" data-vf="new">○ New (${s.vocab.filter((x) => x.status === 'new').length})</button>
      <button class="filter-chip ${ui.vocabFilter === 'learning' ? 'active' : ''}" data-vf="learning">◎ Learning (${s.vocab.filter((x) => x.status === 'learning').length})</button>
      <button class="filter-chip ${ui.vocabFilter === 'mastered' ? 'active' : ''}" data-vf="mastered">✓ Mastered (${s.vocab.filter((x) => x.status === 'mastered').length})</button>
    </div>

    ${
      !list.length
        ? `<div class="empty-state">No vocabulary words in this filter yet.</div>`
        : `
          <div class="grid-2">
            ${list.map((v) => {
              const relChars = getRelatedCharsForText(v.word, s);
              const cardKey = `vocab:${v.id}`;
              const isHighlighted = ui.highlightedCardKey === cardKey;
              return `
              <div class="card card-hover ${isHighlighted ? 'card-jump-highlight' : ''}" data-card-key="${escapeHtml(cardKey)}" data-card-label="▤ ${escapeHtml(v.word)}">
                <div class="flex-between">
                  <div class="flex-row">
                    <span style="font-family:var(--font-hanzi);font-size:22px;font-weight:700;">${escapeHtml(v.word)}</span>
                    ${v.pinyin ? renderColoredPinyin(v.pinyin) : ''}
                  </div>
                  <div class="flex-row">
                    <button type="button" class="badge ${v.status === 'mastered' ? 'badge-jade' : 'badge-muted'}" style="border:none;cursor:pointer;" data-toggle-vocab="${v.id}">
                      ${v.status === 'mastered' ? '✓ Mastered' : v.status === 'learning' ? '◎ Learning' : '○ New'}
                    </button>
                  </div>
                </div>
                ${v.meaning ? `<div style="margin-top:6px;font-size:14.5px;font-weight:500;">${escapeHtml(v.meaning)}</div>` : ''}
                ${v.example ? `<div class="quote-box">${escapeHtml(v.example)}</div>` : ''}
                ${
                  relChars.length
                    ? `<div class="cross-links-row">
                        <span class="cross-links-label">汉字 Characters:</span>
                        ${relChars.map((ch) => `
                          <button type="button" class="cross-link-pill cross-link-char"
                            data-jump-view="characters" data-jump-id="${escapeHtml(ch.id)}"
                            data-back-view="vocab" data-back-id="${escapeHtml(v.id)}" data-back-label="▤ ${escapeHtml(v.word)}"
                            title="Jump to 汉字 Character: ${escapeHtml(ch.character)}">
                            字 ${escapeHtml(ch.character)}${ch.pinyin ? ` <span class="cross-link-sub">${escapeHtml(ch.pinyin)}</span>` : ''}
                          </button>
                        `).join('')}
                      </div>`
                    : ''
                }
                <div class="flex-between" style="margin-top:8px;">
                  <div class="flex-row">
                    <button type="button" class="audio-btn" data-speak="${escapeHtml(v.word)}">🔊 Word</button>
                    ${v.example ? `<button type="button" class="audio-btn" data-speak="${escapeHtml(v.example)}">🔊 Sentence</button>` : ''}
                    ${renderSourceLinkHtml(v, 'vocab', v.id, `▤ ${v.word}`, s)}
                  </div>
                  <div class="flex-row">
                    <button type="button" class="btn btn-ghost btn-xs" data-edit-vocab="${v.id}">Edit</button>
                    <button type="button" class="btn btn-danger-ghost btn-xs" data-del-vocab="${v.id}">Delete</button>
                  </div>
                </div>
              </div>
              `;
            }).join('')}
          </div>
        `
    }
  `;

  wireAudioButtons(root);
  wireJumpButtons(root);
  root.querySelector('#btn-add-vocab').addEventListener('click', () => openQuickAddModal('vocab'));
  root.querySelectorAll('[data-vf]').forEach((b) => b.addEventListener('click', () => { ui.vocabFilter = b.dataset.vf; render(); }));
  root.querySelectorAll('[data-toggle-vocab]').forEach((b) => b.addEventListener('click', () => {
    const v = s.vocab.find((x) => x.id === b.dataset.toggleVocab);
    if (!v) return;
    updateVocab(v.id, { status: v.status === 'new' ? 'learning' : v.status === 'learning' ? 'mastered' : 'new' });
    render();
  }));
  root.querySelectorAll('[data-edit-vocab]').forEach((b) => b.addEventListener('click', () => {
    const v = s.vocab.find((x) => x.id === b.dataset.editVocab);
    if (v) openQuickAddModal('vocab', v);
  }));
  root.querySelectorAll('[data-del-vocab]').forEach((b) => b.addEventListener('click', () => {
    deleteVocab(b.dataset.delVocab);
    toast('Word deleted.');
    render();
  }));
}

// ============================================================================
// VIEW 6: 成语 Chengyu
// ============================================================================
function renderChengyuView(root) {
  const s = getState();
  const list = s.chengyu.filter((c) => ui.chengyuFilter === 'all' || c.status === ui.chengyuFilter);

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">❝ 成语 Chengyu</h1>
        <p class="page-subtitle">Four-character Chinese idioms with meanings, real video/article examples, and cross-language parallels.</p>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="btn-add-chengyu">+ Add 成语</button>
    </div>

    ${renderJumpBackBar()}

    <div class="filter-bar">
      <button class="filter-chip ${ui.chengyuFilter === 'all' ? 'active' : ''}" data-cyf="all">All (${s.chengyu.length})</button>
      <button class="filter-chip ${ui.chengyuFilter === 'new' ? 'active' : ''}" data-cyf="new">○ New (${s.chengyu.filter((x) => x.status === 'new').length})</button>
      <button class="filter-chip ${ui.chengyuFilter === 'learning' ? 'active' : ''}" data-cyf="learning">◎ Learning (${s.chengyu.filter((x) => x.status === 'learning').length})</button>
      <button class="filter-chip ${ui.chengyuFilter === 'mastered' ? 'active' : ''}" data-cyf="mastered">✓ Mastered (${s.chengyu.filter((x) => x.status === 'mastered').length})</button>
    </div>

    <div class="grid-2">
      ${list.map((c) => {
        const relChars = getRelatedCharsForText(c.chengyu, s);
        const cardKey = `chengyu:${c.id}`;
        const isHighlighted = ui.highlightedCardKey === cardKey;
        return `
        <div class="card card-hover ${isHighlighted ? 'card-jump-highlight' : ''}" data-card-key="${escapeHtml(cardKey)}" data-card-label="❝ ${escapeHtml(c.chengyu)}">
          <div class="flex-between">
            <div>
              <div style="font-family:var(--font-hanzi);font-size:24px;font-weight:700;letter-spacing:0.06em;color:var(--accent-jade);">${escapeHtml(c.chengyu)}</div>
              ${c.pinyin ? `<div style="margin-top:2px;">${renderColoredPinyin(c.pinyin)}</div>` : ''}
            </div>
            <button type="button" class="badge ${c.status === 'mastered' ? 'badge-jade' : 'badge-muted'}" style="border:none;cursor:pointer;" data-toggle-cy="${c.id}">
              ${c.status === 'mastered' ? '✓ Mastered' : c.status === 'learning' ? '◎ Learning' : '○ New'}
            </button>
          </div>
          ${c.meaning ? `<div style="margin-top:8px;font-size:14.5px;font-weight:500;">${escapeHtml(c.meaning)}</div>` : ''}
          ${c.literalNote ? `<div class="meta-text" style="margin-top:4px;">✦ ${escapeHtml(c.literalNote)}</div>` : ''}
          ${c.example ? `<div class="quote-box" style="border-left-color:var(--accent-jade);">${escapeHtml(c.example)}</div>` : ''}
          ${
            relChars.length
              ? `<div class="cross-links-row">
                  <span class="cross-links-label">汉字 Characters:</span>
                  ${relChars.map((ch) => `
                    <button type="button" class="cross-link-pill cross-link-char"
                      data-jump-view="characters" data-jump-id="${escapeHtml(ch.id)}"
                      data-back-view="chengyu" data-back-id="${escapeHtml(c.id)}" data-back-label="❝ ${escapeHtml(c.chengyu)}"
                      title="Jump to 汉字 Character: ${escapeHtml(ch.character)}">
                      字 ${escapeHtml(ch.character)}${ch.pinyin ? ` <span class="cross-link-sub">${escapeHtml(ch.pinyin)}</span>` : ''}
                    </button>
                  `).join('')}
                </div>`
              : ''
          }
          <div class="flex-between" style="margin-top:8px;">
            <div class="flex-row">
              <button type="button" class="audio-btn" data-speak="${escapeHtml(c.chengyu)}">🔊 成语</button>
              ${renderSourceLinkHtml(c, 'chengyu', c.id, `❝ ${c.chengyu}`, s)}
            </div>
            <div class="flex-row">
              <button type="button" class="btn btn-ghost btn-xs" data-edit-cy="${c.id}">Edit</button>
              <button type="button" class="btn btn-danger-ghost btn-xs" data-del-cy="${c.id}">Delete</button>
            </div>
          </div>
        </div>
        `;
      }).join('')}
    </div>
  `;

  wireAudioButtons(root);
  wireJumpButtons(root);
  root.querySelector('#btn-add-chengyu').addEventListener('click', () => openQuickAddModal('chengyu'));
  root.querySelectorAll('[data-cyf]').forEach((b) => b.addEventListener('click', () => { ui.chengyuFilter = b.dataset.cyf; render(); }));
  root.querySelectorAll('[data-toggle-cy]').forEach((b) => b.addEventListener('click', () => {
    const c = s.chengyu.find((x) => x.id === b.dataset.toggleCy);
    if (!c) return;
    updateChengyu(c.id, { status: c.status === 'new' ? 'learning' : c.status === 'learning' ? 'mastered' : 'new' });
    render();
  }));
  root.querySelectorAll('[data-edit-cy]').forEach((b) => b.addEventListener('click', () => {
    const c = s.chengyu.find((x) => x.id === b.dataset.editCy);
    if (c) openQuickAddModal('chengyu', c);
  }));
  root.querySelectorAll('[data-del-cy]').forEach((b) => b.addEventListener('click', () => {
    deleteChengyu(b.dataset.delCy);
    toast('成语 deleted.');
    render();
  }));
}

// ============================================================================
// VIEW 7: Colloquial & Internet Slang (口语 / 梗)
// ============================================================================
function renderColloquialView(root) {
  const s = getState();
  if (!['all', 'new', 'learning', 'mastered'].includes(ui.colloqFilter)) ui.colloqFilter = 'all';
  const list = s.colloquial.filter((c) => ui.colloqFilter === 'all' || c.status === ui.colloqFilter);

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">⚡ Colloquial 口语 / 梗</h1>
        <p class="page-subtitle">Natural spoken expressions, internet slang (地狱笑话, 拿捏, 碾压, 裸辞, 兜底), and vivid everyday phrases.</p>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="btn-add-colloq">+ Add 口语</button>
    </div>

    ${renderJumpBackBar()}

    <div class="filter-bar">
      <button class="filter-chip ${ui.colloqFilter === 'all' ? 'active' : ''}" data-colf="all">All (${s.colloquial.length})</button>
      <button class="filter-chip ${ui.colloqFilter === 'new' ? 'active' : ''}" data-colf="new">○ New (${s.colloquial.filter((x) => x.status === 'new').length})</button>
      <button class="filter-chip ${ui.colloqFilter === 'learning' ? 'active' : ''}" data-colf="learning">◎ Learning (${s.colloquial.filter((x) => x.status === 'learning').length})</button>
      <button class="filter-chip ${ui.colloqFilter === 'mastered' ? 'active' : ''}" data-colf="mastered">✓ Mastered (${s.colloquial.filter((x) => x.status === 'mastered').length})</button>
    </div>

    ${
      !list.length
        ? `<div class="empty-state">No colloquial expressions in this filter yet.</div>`
        : `
          <div class="grid-2">
            ${list.map((c) => {
              const relChars = getRelatedCharsForText(c.phrase, s);
              const cardKey = `colloquial:${c.id}`;
              const isHighlighted = ui.highlightedCardKey === cardKey;
              return `
              <div class="card card-hover ${isHighlighted ? 'card-jump-highlight' : ''}" data-card-key="${escapeHtml(cardKey)}" data-card-label="⚡ ${escapeHtml(c.phrase)}">
                <div class="flex-between">
                  <div class="flex-row">
                    <span style="font-family:var(--font-hanzi);font-size:21px;font-weight:700;">${escapeHtml(c.phrase)}</span>
                    ${c.pinyin ? renderColoredPinyin(c.pinyin) : ''}
                  </div>
                  <div class="flex-row">
                    <button type="button" class="badge ${c.status === 'mastered' ? 'badge-jade' : 'badge-muted'}" style="border:none;cursor:pointer;" data-toggle-col="${c.id}">
                      ${c.status === 'mastered' ? '✓ Mastered' : c.status === 'learning' ? '◎ Learning' : '○ New'}
                    </button>
                  </div>
                </div>
                ${c.meaning ? `<div style="margin-top:6px;font-size:14.5px;font-weight:500;">${escapeHtml(c.meaning)}</div>` : ''}
                ${c.example ? `<div class="quote-box">${escapeHtml(c.example)}</div>` : ''}
                ${
                  relChars.length
                    ? `<div class="cross-links-row">
                        <span class="cross-links-label">汉字 Characters:</span>
                        ${relChars.map((ch) => `
                          <button type="button" class="cross-link-pill cross-link-char"
                            data-jump-view="characters" data-jump-id="${escapeHtml(ch.id)}"
                            data-back-view="colloquial" data-back-id="${escapeHtml(c.id)}" data-back-label="⚡ ${escapeHtml(c.phrase)}"
                            title="Jump to 汉字 Character: ${escapeHtml(ch.character)}">
                            字 ${escapeHtml(ch.character)}${ch.pinyin ? ` <span class="cross-link-sub">${escapeHtml(ch.pinyin)}</span>` : ''}
                          </button>
                        `).join('')}
                      </div>`
                    : ''
                }
                <div class="flex-between" style="margin-top:8px;">
                  <div class="flex-row">
                    <button type="button" class="audio-btn" data-speak="${escapeHtml(c.phrase)}">🔊 Speak</button>
                    ${renderSourceLinkHtml(c, 'colloquial', c.id, `⚡ ${c.phrase}`, s)}
                  </div>
                  <div class="flex-row">
                    <button type="button" class="btn btn-ghost btn-xs" data-edit-col="${c.id}">Edit</button>
                    <button type="button" class="btn btn-danger-ghost btn-xs" data-del-col="${c.id}">Delete</button>
                  </div>
                </div>
              </div>
              `;
            }).join('')}
          </div>
        `
    }
  `;

  wireAudioButtons(root);
  wireJumpButtons(root);
  root.querySelector('#btn-add-colloq').addEventListener('click', () => openQuickAddModal('colloquial'));
  root.querySelectorAll('[data-colf]').forEach((b) => b.addEventListener('click', () => { ui.colloqFilter = b.dataset.colf; render(); }));
  root.querySelectorAll('[data-toggle-col]').forEach((b) => b.addEventListener('click', () => {
    const c = s.colloquial.find((x) => x.id === b.dataset.toggleCol);
    if (!c) return;
    updateColloquial(c.id, { status: c.status === 'new' ? 'learning' : c.status === 'learning' ? 'mastered' : 'new' });
    render();
  }));
  root.querySelectorAll('[data-edit-col]').forEach((b) => b.addEventListener('click', () => {
    const c = s.colloquial.find((x) => x.id === b.dataset.editCol);
    if (c) openQuickAddModal('colloquial', c);
  }));
  root.querySelectorAll('[data-del-col]').forEach((b) => b.addEventListener('click', () => {
    deleteColloquial(b.dataset.delCol);
    toast('Expression deleted.');
    render();
  }));
}

// ============================================================================
// VIEW 8: Notes from Media (YouTube, RedNote, TV, Podcasts, Articles, Comments)
// ============================================================================
function renderMediaView(root) {
  const s = getState();
  const filtered = s.mediaNotes.filter((m) => ui.mediaFilter === 'all' || m.mediaType === ui.mediaFilter);

  // Group by sourceTitle
  const groups = new Map();
  for (const m of filtered) {
    const key = m.sourceTitle || 'Chinese Note';
    if (!groups.has(key)) groups.set(key, { sourceTitle: key, mediaType: m.mediaType, dateLabel: m.dateLabel, items: [] });
    groups.get(key).items.push(m);
  }

  const typeInfo = (id) => MEDIA_TYPES.find((t) => t.id === id) || MEDIA_TYPES[0];

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">▶ Notes from Media</h1>
        <p class="page-subtitle">Quotes from YouTube, 小红书 (RedNote), 《今日说法》 TV, podcasts, articles, and comments—auto-highlighting your saved 汉字, 词汇, and 成语.</p>
      </div>
      <div class="flex-row">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-media-bulk">+ Bulk Paste Doc</button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-media">+ Add Media Quote</button>
      </div>
    </div>

    ${renderJumpBackBar()}

    <div class="filter-bar">
      <button class="filter-chip ${ui.mediaFilter === 'all' ? 'active' : ''}" data-mf="all">All (${s.mediaNotes.length})</button>
      ${MEDIA_TYPES.map((t) => {
        const cnt = s.mediaNotes.filter((m) => m.mediaType === t.id).length;
        return `<button class="filter-chip ${ui.mediaFilter === t.id ? 'active' : ''}" data-mf="${t.id}">${t.icon} ${t.label} (${cnt})</button>`;
      }).join('')}
    </div>

    ${
      !filtered.length
        ? `<div class="empty-state">No media notes in this category yet.</div>`
        : Array.from(groups.values()).map((g) => {
            const ti = typeInfo(g.mediaType);
            return `
              <div class="source-group">
                <div class="source-group-header">
                  <div class="source-group-title">
                    <span>${ti.icon}</span>
                    <span>${escapeHtml(g.sourceTitle)}</span>
                    ${g.dateLabel ? `<span class="badge badge-muted">${escapeHtml(g.dateLabel)}</span>` : ''}
                    <span class="badge badge-muted">${g.items.length} quote${g.items.length > 1 ? 's' : ''}</span>
                  </div>
                  <div class="flex-row">
                    <button type="button" class="btn btn-jade btn-xs"
                      data-add-to-group="${escapeHtml(g.sourceTitle)}"
                      data-group-type="${escapeHtml(g.mediaType)}"
                      data-group-date="${escapeHtml(g.dateLabel || '')}">+ Add Quote</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-edit-group="${escapeHtml(g.sourceTitle)}" data-group-type="${g.mediaType}">✎ Edit Source</button>
                  </div>
                </div>
                <div class="source-group-body">
                  ${g.items.map((m) => {
                    const cardKey = `media:${m.id}`;
                    const isHighlighted = ui.highlightedCardKey === cardKey;
                    const seenTargets = new Set();
                    const focusPillsArr = [];
                    for (const fw of (m.focusWords || [])) {
                      const target = findNotebookTargetForTerm(fw, s);
                      if (target) {
                        const tKey = `${target.view}:${target.id}`;
                        if (!seenTargets.has(tKey)) {
                          seenTargets.add(tKey);
                          focusPillsArr.push(`<button type="button" class="cross-link-pill ${target.cls}" data-jump-view="${target.view}" data-jump-id="${escapeHtml(target.id)}" data-back-view="media" data-back-id="${escapeHtml(m.id)}" data-back-label="▶ ${escapeHtml(g.sourceTitle.slice(0, 22))}">${target.icon} ${escapeHtml(fw)}</button>`);
                        }
                      } else {
                        focusPillsArr.push(`<span class="badge badge-muted">${escapeHtml(fw)}</span>`);
                      }
                      // Also link any saved single 汉字 inside this focus word (e.g. 薪酬 → 字 酬)
                      for (const ch of getRelatedCharsForText(fw, s)) {
                        const cKey = `characters:${ch.id}`;
                        if (!seenTargets.has(cKey)) {
                          seenTargets.add(cKey);
                          focusPillsArr.push(`<button type="button" class="cross-link-pill cross-link-char" data-jump-view="characters" data-jump-id="${escapeHtml(ch.id)}" data-back-view="media" data-back-id="${escapeHtml(m.id)}" data-back-label="▶ ${escapeHtml(g.sourceTitle.slice(0, 22))}">字 ${escapeHtml(ch.character)}</button>`);
                        }
                      }
                    }
                    const focusPills = focusPillsArr.join('');
                    return `
                    <div class="${isHighlighted ? 'card-jump-highlight' : ''}" style="${isHighlighted ? 'padding:8px;border-radius:10px;border:1px solid var(--accent-vermilion);' : ''}" data-card-key="${escapeHtml(cardKey)}" data-card-label="▶ ${escapeHtml(g.sourceTitle.slice(0, 22))}">
                      <div class="quote-box">${highlightChineseQuote(m.quote, s)}</div>
                      <div class="flex-between">
                        <div class="flex-row">
                          <button type="button" class="audio-btn" data-speak="${escapeHtml(m.quote)}">🔊 Listen</button>
                          ${focusPills}
                          ${m.notes && !/^Focus:\s*/.test(m.notes) ? `<span class="meta-text">${escapeHtml(m.notes)}</span>` : (!focusPills && m.notes ? `<span class="meta-text">${escapeHtml(m.notes)}</span>` : '')}
                        </div>
                        <div class="flex-row">
                          <button type="button" class="btn btn-ghost btn-xs" data-edit-media="${m.id}">Edit</button>
                          <button type="button" class="btn btn-danger-ghost btn-xs" data-del-media="${m.id}">Delete</button>
                        </div>
                      </div>
                    </div>
                    `;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('')
    }
  `;

  wireAudioButtons(root);
  wireJumpButtons(root);
  root.querySelector('#btn-add-media').addEventListener('click', () => openQuickAddModal('media'));
  root.querySelector('#btn-media-bulk').addEventListener('click', () => switchView('input'));
  root.querySelectorAll('[data-add-to-group]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    openQuickAddModal('media', null, {
      sourceTitle: b.dataset.addToGroup,
      mediaType: b.dataset.groupType || 'youtube',
      dateLabel: b.dataset.groupDate || '',
    });
  }));
  root.querySelectorAll('[data-mf]').forEach((b) => b.addEventListener('click', () => { ui.mediaFilter = b.dataset.mf; render(); }));
  root.querySelectorAll('[data-edit-media]').forEach((b) => b.addEventListener('click', () => {
    const m = s.mediaNotes.find((x) => x.id === b.dataset.editMedia);
    if (m) openQuickAddModal('media', m);
  }));
  root.querySelectorAll('[data-del-media]').forEach((b) => b.addEventListener('click', () => {
    deleteMediaNote(b.dataset.delMedia);
    toast('Quote deleted.');
    render();
  }));
  root.querySelectorAll('[data-edit-group]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const oldTitle = b.dataset.editGroup;
    const oldType = b.dataset.groupType;
    openModal('Edit Media Source Group', `
      <form id="edit-group-form">
        <div class="form-group">
          <label class="form-label">Source Title</label>
          <input class="input" id="eg-title" value="${escapeHtml(oldTitle)}" required />
        </div>
        <div class="form-group">
          <label class="form-label">Source Type</label>
          <select class="select" id="eg-type">
            ${MEDIA_TYPES.map((t) => `<option value="${t.id}" ${t.id === oldType ? 'selected' : ''}>${t.icon} ${t.label}</option>`).join('')}
          </select>
        </div>
        <button type="submit" class="btn btn-primary">Save Changes</button>
      </form>
    `, (body) => {
      body.querySelector('#edit-group-form').addEventListener('submit', (ev) => {
        ev.preventDefault();
        const cnt = updateMediaSourceGroup(oldTitle, body.querySelector('#eg-title').value, body.querySelector('#eg-type').value);
        closeModal();
        toast(`Updated ${cnt} quote(s).`);
        render();
      });
    });
  }));
}

// ============================================================================
// VIEW 9: Daily & Family (日常 / 家人)
// ============================================================================
function parseDailyFocusAndNotes(rawNotes = '') {
  const txt = String(rawNotes || '').trim();
  if (!txt) return { focusWords: [], extraNotes: '' };
  const m = txt.match(/^Focus:\s*([^|]+?)(?:\s*\|\s*(.*))?$/);
  if (!m) return { focusWords: [], extraNotes: txt };
  const focusWords = m[1]
    .split(/[·,，、]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const extraNotes = (m[2] || '').trim();
  return { focusWords, extraNotes };
}

function formatDailyNotes(focusWords = [], extraNotes = '') {
  const f = (focusWords || []).filter(Boolean);
  const ex = String(extraNotes || '').trim();
  if (f.length && ex) return `Focus: ${f.join(' · ')} | ${ex}`;
  if (f.length) return `Focus: ${f.join(' · ')}`;
  return ex;
}

function renderDailyView(root) {
  const s = getState();
  const speakers = Array.from(new Set(s.dailyNotes.map((d) => d.speaker || 'Daily')));
  const list = s.dailyNotes.filter((d) => ui.dailySpeakerFilter === 'all' || d.speaker === ui.dailySpeakerFilter);

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">☀ Daily &amp; Family 日常</h1>
        <p class="page-subtitle">Memorable phrases from Mom, Dad, and everyday life—automatically connected to your Vocabulary &amp; 口语.</p>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="btn-add-daily">+ Add Daily Quote</button>
    </div>

    ${renderJumpBackBar()}

    <div class="filter-bar">
      <button class="filter-chip ${ui.dailySpeakerFilter === 'all' ? 'active' : ''}" data-df="all">All (${s.dailyNotes.length})</button>
      ${speakers.map((sp) => `<button class="filter-chip ${ui.dailySpeakerFilter === sp ? 'active' : ''}" data-df="${escapeHtml(sp)}">${escapeHtml(sp)} (${s.dailyNotes.filter((d) => d.speaker === sp).length})</button>`).join('')}
    </div>

    ${
      !list.length
        ? `<div class="empty-state">No daily notes yet.</div>`
        : `
          <div style="display:flex;flex-direction:column;gap:12px;">
            ${list.map((d) => {
              const cardKey = `daily:${d.id}`;
              const isHighlighted = ui.highlightedCardKey === cardKey;
              const { focusWords, extraNotes } = parseDailyFocusAndNotes(d.notes);
              const seenTargets = new Set();
              const focusPillsArr = [];
              for (const fw of focusWords) {
                const target = findNotebookTargetForTerm(fw, s);
                if (target) {
                  const tKey = `${target.view}:${target.id}`;
                  if (!seenTargets.has(tKey)) {
                    seenTargets.add(tKey);
                    focusPillsArr.push(`<button type="button" class="cross-link-pill ${target.cls}" data-jump-view="${target.view}" data-jump-id="${escapeHtml(target.id)}" data-back-view="daily" data-back-id="${escapeHtml(d.id)}" data-back-label="☀ ${escapeHtml(d.speaker)}">${target.icon} ${escapeHtml(fw)}</button>`);
                  }
                } else {
                  focusPillsArr.push(`<span class="badge badge-muted">${escapeHtml(fw)}</span>`);
                }
                for (const ch of getRelatedCharsForText(fw, s)) {
                  const cKey = `characters:${ch.id}`;
                  if (!seenTargets.has(cKey)) {
                    seenTargets.add(cKey);
                    focusPillsArr.push(`<button type="button" class="cross-link-pill cross-link-char" data-jump-view="characters" data-jump-id="${escapeHtml(ch.id)}" data-back-view="daily" data-back-id="${escapeHtml(d.id)}" data-back-label="☀ ${escapeHtml(d.speaker)}">字 ${escapeHtml(ch.character)}</button>`);
                  }
                }
              }
              const focusPills = focusPillsArr.join('');
              return `
              <div class="card card-hover ${isHighlighted ? 'card-jump-highlight' : ''}" data-card-key="${escapeHtml(cardKey)}" data-card-label="☀ ${escapeHtml(d.speaker)}">
                <div class="flex-between">
                  <div class="flex-row">
                    <span class="badge badge-c">${escapeHtml(d.speaker)}</span>
                    ${d.dateLabel ? `<span class="meta-text">${escapeHtml(d.dateLabel)}</span>` : ''}
                  </div>
                  <div class="flex-row">
                    <button type="button" class="audio-btn" data-speak="${escapeHtml(d.quote)}">🔊 Listen</button>
                    <button type="button" class="btn btn-ghost btn-xs" data-edit-daily="${d.id}">Edit</button>
                    <button type="button" class="btn btn-danger-ghost btn-xs" data-del-daily="${d.id}">Delete</button>
                  </div>
                </div>
                <div class="quote-box">${highlightChineseQuote(d.quote, s)}</div>
                ${
                  focusPills || extraNotes
                    ? `<div class="flex-row" style="margin-top:6px;">
                        ${focusPills}
                        ${extraNotes ? `<span class="meta-text">${escapeHtml(extraNotes)}</span>` : ''}
                      </div>`
                    : ''
                }
              </div>
              `;
            }).join('')}
          </div>
        `
    }
  `;

  wireAudioButtons(root);
  wireJumpButtons(root);
  root.querySelector('#btn-add-daily').addEventListener('click', () => openQuickAddModal('daily'));
  root.querySelectorAll('[data-df]').forEach((b) => b.addEventListener('click', () => { ui.dailySpeakerFilter = b.dataset.df; render(); }));
  root.querySelectorAll('[data-edit-daily]').forEach((b) => b.addEventListener('click', () => {
    const d = s.dailyNotes.find((x) => x.id === b.dataset.editDaily);
    if (d) openQuickAddModal('daily', d);
  }));
  root.querySelectorAll('[data-del-daily]').forEach((b) => b.addEventListener('click', () => {
    deleteDailyNote(b.dataset.delDaily);
    toast('Daily note deleted.');
    render();
  }));
}

// ============================================================================
// VIEW 10: Review Reminders
// ============================================================================
function renderReviewsView(root) {
  const all = getAllReviewableItems();
  const due = all.filter((x) => isDueForReview(x.item));
  const upcoming = all.filter((x) => !isDueForReview(x.item)).sort((a, b) => (a.item.srs?.nextReview || 0) - (b.item.srs?.nextReview || 0)).slice(0, 20);

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">◷ Review Reminders</h1>
        <p class="page-subtitle">Spaced repetition schedule across your 汉字 Characters, 词汇 Vocabulary, 成语 Chengyu, and 口语 Colloquialisms.</p>
      </div>
      ${due.length ? `<button type="button" class="btn btn-primary" id="btn-review-all-due">Start Review Session (${due.length})</button>` : ''}
    </div>

    <div class="grid-2">
      <div class="card">
        <strong style="display:block;margin-bottom:10px;">Due Now (${due.length})</strong>
        ${
          !due.length
            ? `<div class="empty-state">All caught up! 🎉</div>`
            : `<div style="display:flex;flex-direction:column;gap:8px;max-height:460px;overflow-y:auto;">
                ${due.slice(0, 40).map((x) => `
                  <div class="flex-between" style="padding:8px 10px;border:1px solid var(--border-light);border-radius:8px;">
                    <div class="flex-row">
                      <span class="badge badge-muted">${x.label}</span>
                      <strong style="font-family:var(--font-hanzi);font-size:17px;">${escapeHtml(x.front)}</strong>
                      ${x.pinyin ? renderColoredPinyin(x.pinyin) : ''}
                    </div>
                    <span class="meta-text">${formatRelativeDate(x.item.srs?.nextReview)}</span>
                  </div>
                `).join('')}
              </div>`
        }
      </div>

      <div class="card">
        <strong style="display:block;margin-bottom:10px;">Scheduled Upcoming (${upcoming.length})</strong>
        ${
          !upcoming.length
            ? `<div class="meta-text">Complete a review session to schedule upcoming intervals.</div>`
            : `<div style="display:flex;flex-direction:column;gap:8px;max-height:460px;overflow-y:auto;">
                ${upcoming.map((x) => `
                  <div class="flex-between" style="padding:8px 10px;border:1px solid var(--border-light);border-radius:8px;">
                    <div class="flex-row">
                      <span class="badge badge-jade">${x.label}</span>
                      <strong style="font-family:var(--font-hanzi);font-size:17px;">${escapeHtml(x.front)}</strong>
                    </div>
                    <span class="meta-text">${formatRelativeDate(x.item.srs?.nextReview)}</span>
                  </div>
                `).join('')}
              </div>`
        }
      </div>
    </div>
  `;

  root.querySelector('#btn-review-all-due')?.addEventListener('click', () => {
    ui.practiceDeck = 'due';
    ui.practiceQueue = [];
    switchView('practice');
  });
}

// ============================================================================
// VIEW 11: Flashcards & Character Quiz
// ============================================================================
function buildPracticeQueue() {
  const all = getAllReviewableItems();
  let items = [];
  if (ui.practiceDeck === 'due') {
    items = all.filter((x) => isDueForReview(x.item));
    if (!items.length) {
      ui.practiceDeck = 'characters';
      items = all.filter((x) => x.kind === 'character');
    }
  }
  else if (ui.practiceDeck === 'characters') items = all.filter((x) => x.kind === 'character');
  else if (ui.practiceDeck === 'vocab') items = all.filter((x) => x.kind === 'vocab');
  else if (ui.practiceDeck === 'chengyu') items = all.filter((x) => x.kind === 'chengyu');
  else if (ui.practiceDeck === 'colloquial') items = all.filter((x) => x.kind === 'colloquial');
  else items = all;

  // Shuffle gently
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  ui.practiceQueue = copy;
  ui.practiceIdx = 0;
  ui.practiceFlipped = false;
  ui.quizAnswered = null;
}

function renderPracticeView(root) {
  if (!ui.practiceQueue.length) buildPracticeQueue();
  const cur = ui.practiceQueue[ui.practiceIdx];
  const all = getAllReviewableItems();

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">◧ Flashcards &amp; Character Quiz</h1>
        <p class="page-subtitle">Practice reading <strong>汉字</strong> aloud, drill <strong>词汇</strong> &amp; <strong>成语</strong>, and review with spaced repetition.</p>
      </div>
      <div class="flex-row">
        <button class="filter-chip ${ui.practiceMode === 'flashcard' ? 'active' : ''}" data-pmode="flashcard">Flashcards</button>
        <button class="filter-chip ${ui.practiceMode === 'quiz' ? 'active' : ''}" data-pmode="quiz">Multiple-Choice Quiz</button>
      </div>
    </div>

    <div class="filter-bar">
      <button class="filter-chip ${ui.practiceDeck === 'due' ? 'active' : ''}" data-pdeck="due">◷ Due (${all.filter((x) => isDueForReview(x.item)).length})</button>
      <button class="filter-chip ${ui.practiceDeck === 'characters' ? 'active' : ''}" data-pdeck="characters">字 汉字 (${all.filter((x) => x.kind === 'character').length})</button>
      <button class="filter-chip ${ui.practiceDeck === 'vocab' ? 'active' : ''}" data-pdeck="vocab">▤ 词汇 Vocab (${all.filter((x) => x.kind === 'vocab').length})</button>
      <button class="filter-chip ${ui.practiceDeck === 'chengyu' ? 'active' : ''}" data-pdeck="chengyu">❝ 成语 (${all.filter((x) => x.kind === 'chengyu').length})</button>
      <button class="filter-chip ${ui.practiceDeck === 'colloquial' ? 'active' : ''}" data-pdeck="colloquial">⚡ 口语 (${all.filter((x) => x.kind === 'colloquial').length})</button>
    </div>

    ${
      !cur
        ? `<div class="empty-state">No cards in this deck right now! Try switching to another deck above.</div>`
        : ui.practiceMode === 'flashcard'
        ? `
          <div class="flashcard-stage">
            <div class="flashcard">
              <div class="flex-row">
                <span class="badge badge-muted">${cur.label}</span>
                <span class="meta-text">Card ${ui.practiceIdx + 1} of ${ui.practiceQueue.length}</span>
              </div>
              <div class="${cur.kind === 'character' ? 'flashcard-hanzi' : 'flashcard-word'}">${escapeHtml(cur.front)}</div>
              ${!ui.practiceFlipped && cur.kind === 'character' && cur.sub ? `<div class="meta-text">Try reading this character aloud first!</div>` : ''}
              ${
                !ui.practiceFlipped
                  ? `<button type="button" class="btn btn-primary" id="btn-flip-card">Reveal Pinyin &amp; Meaning</button>`
                  : `
                    <div class="flashcard-answer">
                      ${cur.sub ? `<div class="char-word-title">${escapeHtml(cur.sub)}</div>` : ''}
                      ${cur.pinyin ? `<div style="font-size:20px;">${renderColoredPinyin(cur.pinyin)}</div>` : ''}
                      ${cur.meaning ? `<div style="font-size:16px;font-weight:600;">${escapeHtml(cur.meaning)}</div>` : ''}
                      ${cur.example ? `<div class="quote-box" style="text-align:left;">${escapeHtml(cur.example)}</div>` : ''}
                      <div class="flex-row" style="justify-content:center;margin-top:4px;">
                        <button type="button" class="audio-btn" data-speak="${escapeHtml(cur.sub || cur.front)}">🔊 Listen (中文)</button>
                        ${cur.source ? `<span class="meta-text">${escapeHtml(cur.source)}</span>` : ''}
                      </div>
                    </div>
                  `
              }
            </div>
            ${
              ui.practiceFlipped
                ? `
                  <div class="rating-row">
                    <button type="button" class="btn btn-secondary" data-rate="1">1 · Again</button>
                    <button type="button" class="btn btn-secondary" data-rate="2">2 · Hard</button>
                    <button type="button" class="btn btn-jade" data-rate="3">3 · Good</button>
                    <button type="button" class="btn btn-primary" data-rate="4">4 · Easy</button>
                  </div>
                `
                : ''
            }
          </div>
        `
        : renderQuizCardHtml(cur, all)
    }
  `;

  wireAudioButtons(root);
  root.querySelectorAll('[data-pmode]').forEach((b) => b.addEventListener('click', () => {
    ui.practiceMode = b.dataset.pmode;
    ui.quizAnswered = null;
    render();
  }));
  root.querySelectorAll('[data-pdeck]').forEach((b) => b.addEventListener('click', () => {
    ui.practiceDeck = b.dataset.pdeck;
    buildPracticeQueue();
    render();
  }));
  root.querySelector('#btn-flip-card')?.addEventListener('click', () => {
    ui.practiceFlipped = true;
    render();
  });
  root.querySelectorAll('[data-rate]').forEach((b) => b.addEventListener('click', () => {
    recordStudyReview(cur.kind, cur.item.id, Number(b.dataset.rate));
    ui.practiceFlipped = false;
    ui.practiceIdx = (ui.practiceIdx + 1) % Math.max(1, ui.practiceQueue.length);
    if (ui.practiceIdx === 0) {
      toast('Deck round complete! 🎉');
      buildPracticeQueue();
    }
    render();
  }));

  // Quiz option wiring
  root.querySelectorAll('[data-quiz-opt]').forEach((b) => b.addEventListener('click', () => {
    if (ui.quizAnswered !== null) return;
    const isCorrect = b.dataset.quizCorrect === 'true';
    ui.quizAnswered = { chosen: b.dataset.quizOpt, isCorrect };
    ui.quizScore.total += 1;
    if (isCorrect) ui.quizScore.right += 1;
    recordStudyReview(cur.kind, cur.item.id, isCorrect ? 3 : 1);
    render();
  }));
  root.querySelector('#btn-quiz-next')?.addEventListener('click', () => {
    ui.quizAnswered = null;
    ui.practiceIdx = (ui.practiceIdx + 1) % Math.max(1, ui.practiceQueue.length);
    render();
  });
}

function renderQuizCardHtml(cur, all) {
  const answerText = cur.meaning || cur.pinyin || cur.sub || '—';
  const pool = all
    .filter((x) => x.item.id !== cur.item.id && (x.meaning || x.pinyin))
    .map((x) => x.meaning || x.pinyin);
  const distractors = [];
  for (const cand of pool) {
    if (cand !== answerText && !distractors.includes(cand)) distractors.push(cand);
    if (distractors.length === 3) break;
  }
  // Deterministic option order per card index so clicks don't reshuffle
  const options = [answerText, ...distractors].sort((a, b) => (a.length + cur.front.charCodeAt(0)) % 7 - (b.length + cur.front.charCodeAt(0)) % 7);

  return `
    <div class="flashcard-stage">
      <div class="flashcard">
        <div class="flex-row">
          <span class="badge badge-muted">${cur.label}</span>
          <span class="meta-text">Score: ${ui.quizScore.right}/${ui.quizScore.total}</span>
        </div>
        <div class="${cur.kind === 'character' ? 'flashcard-hanzi' : 'flashcard-word'}">${escapeHtml(cur.front)}</div>
        <button type="button" class="audio-btn" data-speak="${escapeHtml(cur.sub || cur.front)}">🔊 Listen</button>
        <div style="width:100%;display:flex;flex-direction:column;gap:8px;margin-top:8px;">
          ${options.map((opt) => {
            const isCorrect = opt === answerText;
            let cls = 'btn btn-secondary';
            if (ui.quizAnswered) {
              if (isCorrect) cls = 'btn btn-jade';
              else if (ui.quizAnswered.chosen === opt) cls = 'btn btn-primary';
            }
            return `<button type="button" class="${cls}" style="width:100%;justify-content:flex-start;text-align:left;" data-quiz-opt="${escapeHtml(opt)}" data-quiz-correct="${isCorrect}">${escapeHtml(opt)}</button>`;
          }).join('')}
        </div>
        ${
          ui.quizAnswered
            ? `<div style="margin-top:10px;">
                ${cur.pinyin ? `<div style="margin-bottom:6px;">${renderColoredPinyin(cur.pinyin)}</div>` : ''}
                <button type="button" class="btn btn-primary btn-sm" id="btn-quiz-next">Next Question →</button>
              </div>`
            : ''
        }
      </div>
    </div>
  `;
}

// ============================================================================
// Quick Add / Edit Modals
// ============================================================================
function statusSelectHtml(currentStatus = 'new') {
  return `
    <select class="select" id="f-status">
      <option value="new" ${currentStatus === 'new' ? 'selected' : ''}>○ New</option>
      <option value="learning" ${currentStatus === 'learning' ? 'selected' : ''}>◎ Learning</option>
      <option value="mastered" ${currentStatus === 'mastered' ? 'selected' : ''}>✓ Mastered</option>
    </select>
  `;
}

function openQuickAddModal(kind, existing = null, prefill = null) {
  const isEdit = Boolean(existing);
  const curStoreState = getState();

  if (kind === 'character') {
    const mediaSec = renderModalLinkedMediaSection('character', existing, curStoreState);
    openModal(isEdit ? `Edit 汉字: ${existing.character}` : 'Add 汉字 Character', `
      <form id="q-form">
        <div class="grid-2">
          <div class="form-group"><label class="form-label">Character (汉字) *</label><input class="input" id="f-char" value="${escapeHtml(existing?.character || '')}" required maxlength="4" /></div>
          <div class="form-group"><label class="form-label">Linked Word (词语)</label><input class="input" id="f-word" value="${escapeHtml(existing?.word || '')}" placeholder="e.g. 追溯" /></div>
        </div>
        <div class="form-group">
          <label class="form-label">Pinyin (with tone marks)</label>
          <input class="input" id="f-pinyin" value="${escapeHtml(existing?.pinyin || '')}" placeholder="e.g. zhuī sù" />
          ${toneBarHtml('f-pinyin')}
        </div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label">Meaning</label><input class="input" id="f-meaning" value="${escapeHtml(existing?.meaning || '')}" /></div>
          <div class="form-group"><label class="form-label">Status</label>${statusSelectHtml(existing?.status || 'new')}</div>
        </div>
        ${mediaSec.html}
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Add Character'}</button>
      </form>
    `, (body) => {
      wireModalLinkedMedia(body, mediaSec.existingSources);
      body.querySelector('#q-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const rawSrc = body.querySelector('#f-source').value.trim();
        const payload = {
          character: body.querySelector('#f-char').value.trim(),
          word: body.querySelector('#f-word').value.trim(),
          pinyin: body.querySelector('#f-pinyin').value.trim(),
          meaning: body.querySelector('#f-meaning').value.trim(),
          status: body.querySelector('#f-status').value,
          source: isShorthandYtSource(rawSrc) ? '' : normalizeDateWithYear(rawSrc),
        };
        if (isEdit) updateCharacter(existing.id, payload);
        else upsertCharacter(payload);
        closeModal();
        toast(isEdit ? 'Character updated.' : 'Character added!');
        render();
      });
    });
    return;
  }

  if (kind === 'vocab') {
    const mediaSec = renderModalLinkedMediaSection('vocab', existing, curStoreState);
    openModal(isEdit ? `Edit Word: ${existing.word}` : 'Add Vocabulary Word', `
      <form id="q-form">
        <div class="grid-2">
          <div class="form-group"><label class="form-label">Chinese Word *</label><input class="input" id="f-word" value="${escapeHtml(existing?.word || '')}" required /></div>
          <div class="form-group"><label class="form-label">Status</label>${statusSelectHtml(existing?.status || 'new')}</div>
        </div>
        <div class="form-group">
          <label class="form-label">Pinyin</label>
          <input class="input" id="f-pinyin" value="${escapeHtml(existing?.pinyin || '')}" />
          ${toneBarHtml('f-pinyin')}
        </div>
        <div class="form-group"><label class="form-label">English Meaning</label><input class="input" id="f-meaning" value="${escapeHtml(existing?.meaning || '')}" /></div>
        <div class="form-group"><label class="form-label">Example Sentence</label><textarea class="textarea" id="f-ex" style="min-height:70px;">${escapeHtml(existing?.example || '')}</textarea></div>
        ${mediaSec.html}
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Add Word'}</button>
      </form>
    `, (body) => {
      wireModalLinkedMedia(body, mediaSec.existingSources);
      body.querySelector('#q-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const rawSrc = body.querySelector('#f-source').value.trim();
        const payload = {
          word: body.querySelector('#f-word').value.trim(),
          status: body.querySelector('#f-status').value,
          pinyin: body.querySelector('#f-pinyin').value.trim(),
          meaning: body.querySelector('#f-meaning').value.trim(),
          example: body.querySelector('#f-ex').value.trim(),
          source: isShorthandYtSource(rawSrc) ? '' : normalizeDateWithYear(rawSrc),
        };
        if (isEdit) updateVocab(existing.id, payload);
        else upsertVocab(payload);
        closeModal();
        toast(isEdit ? 'Word updated.' : 'Word added!');
        render();
      });
    });
    return;
  }

  if (kind === 'chengyu') {
    const mediaSec = renderModalLinkedMediaSection('chengyu', existing, curStoreState);
    openModal(isEdit ? `Edit 成语: ${existing.chengyu}` : 'Add 成语 Chengyu', `
      <form id="q-form">
        <div class="grid-2">
          <div class="form-group"><label class="form-label">成语 *</label><input class="input" id="f-cy" value="${escapeHtml(existing?.chengyu || '')}" required /></div>
          <div class="form-group"><label class="form-label">Status</label>${statusSelectHtml(existing?.status || 'new')}</div>
        </div>
        <div class="form-group">
          <label class="form-label">Pinyin</label>
          <input class="input" id="f-pinyin" value="${escapeHtml(existing?.pinyin || '')}" />
          ${toneBarHtml('f-pinyin')}
        </div>
        <div class="form-group"><label class="form-label">Meaning</label><input class="input" id="f-meaning" value="${escapeHtml(existing?.meaning || '')}" /></div>
        <div class="form-group"><label class="form-label">Literal Breakdown / Spanish Parallel</label><input class="input" id="f-lit" value="${escapeHtml(existing?.literalNote || '')}" placeholder="e.g. tener mucho mundo" /></div>
        <div class="form-group"><label class="form-label">Example in Context</label><textarea class="textarea" id="f-ex" style="min-height:70px;">${escapeHtml(existing?.example || '')}</textarea></div>
        ${mediaSec.html}
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Add 成语'}</button>
      </form>
    `, (body) => {
      wireModalLinkedMedia(body, mediaSec.existingSources);
      body.querySelector('#q-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const rawSrc = body.querySelector('#f-source').value.trim();
        const payload = {
          chengyu: body.querySelector('#f-cy').value.trim(),
          status: body.querySelector('#f-status').value,
          pinyin: body.querySelector('#f-pinyin').value.trim(),
          meaning: body.querySelector('#f-meaning').value.trim(),
          literalNote: body.querySelector('#f-lit').value.trim(),
          example: body.querySelector('#f-ex').value.trim(),
          source: isShorthandYtSource(rawSrc) ? '' : normalizeDateWithYear(rawSrc),
        };
        if (isEdit) updateChengyu(existing.id, payload);
        else upsertChengyu(payload);
        closeModal();
        toast(isEdit ? '成语 updated.' : '成语 added!');
        render();
      });
    });
    return;
  }

  if (kind === 'colloquial') {
    const mediaSec = renderModalLinkedMediaSection('colloquial', existing, curStoreState);
    openModal(isEdit ? `Edit 口语: ${existing.phrase}` : 'Add Colloquial / Slang (口语)', `
      <form id="q-form">
        <div class="grid-2">
          <div class="form-group"><label class="form-label">Expression *</label><input class="input" id="f-phrase" value="${escapeHtml(existing?.phrase || '')}" required /></div>
          <div class="form-group"><label class="form-label">Status</label>${statusSelectHtml(existing?.status || 'new')}</div>
        </div>
        <div class="form-group">
          <label class="form-label">Pinyin</label>
          <input class="input" id="f-pinyin" value="${escapeHtml(existing?.pinyin || '')}" />
          ${toneBarHtml('f-pinyin')}
        </div>
        <div class="form-group"><label class="form-label">Meaning / Vibe</label><input class="input" id="f-meaning" value="${escapeHtml(existing?.meaning || '')}" /></div>
        <div class="form-group"><label class="form-label">Example</label><textarea class="textarea" id="f-ex" style="min-height:70px;">${escapeHtml(existing?.example || '')}</textarea></div>
        ${mediaSec.html}
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Add 口语'}</button>
      </form>
    `, (body) => {
      wireModalLinkedMedia(body, mediaSec.existingSources);
      body.querySelector('#q-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const rawSrc = body.querySelector('#f-source').value.trim();
        const payload = {
          phrase: body.querySelector('#f-phrase').value.trim(),
          status: body.querySelector('#f-status').value,
          pinyin: body.querySelector('#f-pinyin').value.trim(),
          meaning: body.querySelector('#f-meaning').value.trim(),
          example: body.querySelector('#f-ex').value.trim(),
          source: isShorthandYtSource(rawSrc) ? '' : normalizeDateWithYear(rawSrc),
        };
        if (isEdit) updateColloquial(existing.id, payload);
        else upsertColloquial(payload);
        closeModal();
        toast(isEdit ? '口语 updated.' : '口语 added!');
        render();
      });
    });
    return;
  }

  if (kind === 'media') {
    const resolveFocusKind = (text, chosenKind) => {
      if (chosenKind && chosenKind !== 'auto') return chosenKind;
      const hc = countHanzi(text);
      if (hc === 1) return 'character';
      if (hc === 4) return 'chengyu';
      return 'vocab';
    };
    const kindMeta = {
      character: { label: '字 汉字', full: '字 汉字 Characters', cls: 'cross-link-char' },
      vocab: { label: '▤ 词汇', full: '▤ Vocabulary 词汇', cls: 'cross-link-vocab' },
      chengyu: { label: '❝ 成语', full: '❝ 成语 Chengyu', cls: 'cross-link-chengyu' },
      colloquial: { label: '⚡ 口语', full: '⚡ Colloquial 口语', cls: 'cross-link-colloq' },
    };
    const curState = getState();
    const detectExistingKind = (w) => {
      if (curState.colloquial.some((x) => x.phrase === w)) return 'colloquial';
      if (curState.chengyu.some((x) => x.chengyu === w)) return 'chengyu';
      if (curState.vocab.some((x) => x.word === w)) return 'vocab';
      if (curState.characters.some((x) => x.character === w || x.word === w)) return 'character';
      return resolveFocusKind(w, 'auto');
    };
    const initialItems = (existing?.focusWords || []).map((w) => ({
      text: w,
      kind: detectExistingKind(w),
      meaning: '',
    }));

    const initMediaType = existing?.mediaType || prefill?.mediaType || 'youtube';
    const initDate = existing?.dateLabel || prefill?.dateLabel || '';
    const initSourceTitle = existing?.sourceTitle || prefill?.sourceTitle || '';

    // Build deduplicated list of existing media sources for 1-click selection
    const existingSources = [];
    const seenSrc = new Set();
    for (const m of getState().mediaNotes) {
      const t = (m.sourceTitle || '').trim();
      if (!t || seenSrc.has(t)) continue;
      seenSrc.add(t);
      existingSources.push({ sourceTitle: t, mediaType: m.mediaType || 'youtube', dateLabel: m.dateLabel || '' });
    }

    const modalHeading = isEdit
      ? 'Edit Media Quote'
      : (prefill?.sourceTitle ? `Add Quote · ${prefill.sourceTitle.slice(0, 36)}${prefill.sourceTitle.length > 36 ? '…' : ''}` : 'Add Media Quote');

    openModal(modalHeading, `
      <form id="q-form">
        ${
          !isEdit && existingSources.length
            ? `<div class="form-group">
                <label class="form-label">Use Existing Source (optional)</label>
                <select class="select" id="f-existing-src">
                  <option value="">— New source / type title below —</option>
                  ${existingSources.map((src, idx) => {
                    const selected = initSourceTitle && src.sourceTitle === initSourceTitle ? 'selected' : '';
                    const ti = MEDIA_TYPES.find((t) => t.id === src.mediaType) || MEDIA_TYPES[0];
                    return `<option value="${idx}" ${selected}>${ti.icon} ${escapeHtml(src.sourceTitle)}${src.dateLabel ? ` (${escapeHtml(src.dateLabel)})` : ''}</option>`;
                  }).join('')}
                </select>
              </div>`
            : ''
        }
        <div class="grid-2">
          <div class="form-group"><label class="form-label">Source Type</label>
            <select class="select" id="f-mtype">
              ${MEDIA_TYPES.map((t) => `<option value="${t.id}" ${initMediaType === t.id ? 'selected' : ''}>${t.icon} ${t.label}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label class="form-label">Date</label><input class="input" id="f-date" value="${escapeHtml(normalizeDateWithYear(initDate))}" placeholder="e.g. 12/15/2026" /></div>
        </div>
        <div class="form-group"><label class="form-label">Creator / Video / Post Title *</label><input class="input" id="f-src" value="${escapeHtml(initSourceTitle)}" required placeholder="e.g. 陈一枝 - ..., 今日说法《...》" /></div>
        <div class="form-group"><label class="form-label">Chinese Quote *</label><textarea class="textarea" id="f-quote" required style="min-height:84px;">${escapeHtml(existing?.quote || '')}</textarea></div>

        <div class="focus-composer">
          <label class="form-label" style="margin-bottom:6px;">Focus Characters / Words / 成语 / 口语</label>
          <div class="focus-composer-row">
            <input class="input" id="f-focus-text" placeholder="e.g. 蒸馏, 馏, 画蛇添足, 拿捏" />
            <select class="select" id="f-focus-kind">
              <option value="auto">Auto-detect</option>
              <option value="character">字 汉字 Character</option>
              <option value="vocab">▤ Vocabulary 词汇</option>
              <option value="chengyu">❝ 成语 Chengyu</option>
              <option value="colloquial">⚡ Colloquial 口语</option>
            </select>
            <input class="input" id="f-focus-meaning" placeholder="Meaning (optional)" />
            <button type="button" class="btn btn-secondary btn-sm" id="btn-add-focus-item">+ Add</button>
          </div>
          <div id="focus-live-hint" class="meta-text" style="margin-top:6px;">
            1 character → <strong>字 汉字</strong> · word → <strong>▤ 词汇</strong> · 4-char idiom → <strong>❝ 成语</strong> · or pick <strong>⚡ 口语</strong> (click any badge to switch).
          </div>
          <div class="focus-chip-list" id="focus-chip-list"></div>
          <label style="display:flex;align-items:center;gap:7px;margin-top:10px;font-size:12.5px;cursor:pointer;">
            <input type="checkbox" id="f-focus-autosave" checked />
            <span>Also save focus items directly into <strong>汉字 Characters / Vocabulary 词汇 / 成语 / 口语</strong></span>
          </label>
        </div>

        <div class="form-group"><label class="form-label">Extra Notes (optional)</label><input class="input" id="f-notes" value="${escapeHtml(existing?.notes && !/^Focus:\s*/.test(existing.notes) ? existing.notes : '')}" placeholder="Context, timestamp, etc." /></div>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Save Quote & Focus Items'}</button>
      </form>
    `, (body) => {
      const existingSelect = body.querySelector('#f-existing-src');
      const mtypeSelect = body.querySelector('#f-mtype');
      const dateInput = body.querySelector('#f-date');
      const srcInput = body.querySelector('#f-src');
      const quoteTextarea = body.querySelector('#f-quote');

      if (existingSelect) {
        existingSelect.addEventListener('change', () => {
          const val = existingSelect.value;
          if (val === '') return;
          const picked = existingSources[Number(val)];
          if (!picked) return;
          srcInput.value = picked.sourceTitle;
          mtypeSelect.value = picked.mediaType;
          if (picked.dateLabel) dateInput.value = picked.dateLabel;
          quoteTextarea.focus();
        });
      }

      if (prefill?.sourceTitle) {
        requestAnimationFrame(() => quoteTextarea.focus());
      }

      const focusItems = [...initialItems];
      const textInput = body.querySelector('#f-focus-text');
      const kindSelect = body.querySelector('#f-focus-kind');
      const meaningInput = body.querySelector('#f-focus-meaning');
      const chipList = body.querySelector('#focus-chip-list');
      const liveHint = body.querySelector('#focus-live-hint');

      const parseDraftInput = () => {
        const raw = textInput.value.trim();
        if (!raw) return [];
        const chosen = kindSelect.value;
        const meaning = meaningInput.value.trim();
        return raw
          .split(/[,，、;；]+/)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t) => ({ text: t, kind: resolveFocusKind(t, chosen), meaning }));
      };

      const renderChips = () => {
        if (!focusItems.length) {
          chipList.innerHTML = '';
          return;
        }
        chipList.innerHTML = focusItems.map((it, idx) => {
          const meta = kindMeta[it.kind] || kindMeta.vocab;
          return `
            <span class="focus-chip">
              <strong style="font-family:var(--font-hanzi);">${escapeHtml(it.text)}</strong>
              ${it.meaning ? `<span class="meta-text">(${escapeHtml(it.meaning)})</span>` : ''}
              <button type="button" class="focus-chip-type ${meta.cls}" data-cycle-focus="${idx}" title="Click to change destination notebook">${meta.label}</button>
              <button type="button" class="focus-chip-remove" data-remove-focus="${idx}" aria-label="Remove">×</button>
            </span>
          `;
        }).join('');

        chipList.querySelectorAll('[data-cycle-focus]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.cycleFocus);
            const order = ['character', 'vocab', 'chengyu', 'colloquial'];
            const next = order[(order.indexOf(focusItems[idx].kind) + 1) % order.length];
            focusItems[idx].kind = next;
            renderChips();
          });
        });
        chipList.querySelectorAll('[data-remove-focus]').forEach((btn) => {
          btn.addEventListener('click', () => {
            focusItems.splice(Number(btn.dataset.removeFocus), 1);
            renderChips();
          });
        });
      };

      const updateHint = () => {
        const draft = parseDraftInput();
        if (!draft.length) {
          liveHint.innerHTML = '1 character → <strong>字 汉字</strong> · word → <strong>▤ 词汇</strong> · 4-char idiom → <strong>❝ 成语</strong> · or pick <strong>⚡ 口语</strong> (click any badge to switch).';
          return;
        }
        liveHint.innerHTML = `Ready to file: ${draft.map((d) => `<strong style="font-family:var(--font-hanzi);">${escapeHtml(d.text)}</strong> → <strong>${kindMeta[d.kind].full}</strong>`).join(' · ')}`;
      };

      const addCurrentInput = () => {
        const parsed = parseDraftInput();
        if (!parsed.length) return;
        for (const item of parsed) {
          const existingIdx = focusItems.findIndex((x) => x.text === item.text);
          if (existingIdx >= 0) {
            focusItems[existingIdx].kind = item.kind;
            if (item.meaning) focusItems[existingIdx].meaning = item.meaning;
          } else {
            focusItems.push(item);
          }
        }
        textInput.value = '';
        meaningInput.value = '';
        renderChips();
        updateHint();
      };

      renderChips();
      textInput.addEventListener('input', updateHint);
      kindSelect.addEventListener('change', updateHint);
      textInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          addCurrentInput();
        }
      });
      body.querySelector('#btn-add-focus-item').addEventListener('click', addCurrentInput);

      body.querySelector('#q-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        // Capture anything still typed in the focus box even if user didn't click "+ Add"
        addCurrentInput();

        const mediaType = body.querySelector('#f-mtype').value;
        const dateLabel = normalizeDateWithYear(body.querySelector('#f-date').value.trim());
        const sourceTitle = body.querySelector('#f-src').value.trim();
        const quote = body.querySelector('#f-quote').value.trim();
        const extraNotes = body.querySelector('#f-notes').value.trim();
        const autoSaveFocus = body.querySelector('#f-focus-autosave').checked;
        const focusWords = focusItems.map((x) => x.text);
        const notes = extraNotes || (focusWords.length ? `Focus: ${focusWords.join(' · ')}` : '');
        const srcLabel = sourceTitle ? `${sourceTitle}${dateLabel ? ` (${dateLabel})` : ''}` : dateLabel;

        if (isEdit) {
          updateMediaNote(existing.id, { mediaType, dateLabel, sourceTitle, quote, notes, focusWords });
        } else {
          upsertMediaNote({ mediaType, dateLabel, sourceTitle, quote, notes, focusWords });
        }

        const filedSummary = [];
        if (autoSaveFocus && focusItems.length) {
          for (const fi of focusItems) {
            if (fi.kind === 'character') {
              const singleChar = countHanzi(fi.text) === 1 ? fi.text : fi.text[0];
              upsertCharacter({
                character: singleChar,
                word: countHanzi(fi.text) > 1 ? fi.text : '',
                pinyin: '',
                meaning: fi.meaning,
                tag: 'c',
                source: srcLabel,
                notes: quote,
              });
              filedSummary.push(`${fi.text} → 字 汉字`);
            } else if (fi.kind === 'chengyu') {
              upsertChengyu({
                chengyu: fi.text,
                pinyin: '',
                meaning: fi.meaning,
                example: quote,
                source: srcLabel,
              });
              filedSummary.push(`${fi.text} → ❝ 成语`);
            } else if (fi.kind === 'colloquial') {
              upsertColloquial({
                phrase: fi.text,
                pinyin: '',
                meaning: fi.meaning,
                category: 'Colloquial',
                example: quote,
                source: srcLabel,
              });
              filedSummary.push(`${fi.text} → ⚡ 口语`);
            } else {
              upsertVocab({
                word: fi.text,
                pinyin: '',
                meaning: fi.meaning,
                tag: 'n',
                example: quote,
                source: srcLabel,
              });
              filedSummary.push(`${fi.text} → ▤ 词汇`);
            }
          }
        }

        try {
          await flushSaveNow();
        } catch (err) {
          console.warn('[Biji] Cloud flush warning:', err);
        }

        closeModal();
        toast(
          filedSummary.length
            ? `Media quote saved + filed: ${filedSummary.join(', ')}`
            : (isEdit ? 'Media quote updated!' : 'Media quote saved!')
        );
        render();
      });
    });
    return;
  }

  if (kind === 'daily') {
    const resolveFocusKind = (text, chosenKind) => {
      if (chosenKind && chosenKind !== 'auto') return chosenKind;
      const hc = countHanzi(text);
      if (hc === 1) return 'character';
      if (hc === 4) return 'chengyu';
      return 'vocab';
    };
    const kindMeta = {
      character: { label: '字 汉字', full: '字 汉字 Characters', cls: 'cross-link-char' },
      vocab: { label: '▤ 词汇', full: '▤ Vocabulary 词汇', cls: 'cross-link-vocab' },
      chengyu: { label: '❝ 成语', full: '❝ 成语 Chengyu', cls: 'cross-link-chengyu' },
      colloquial: { label: '⚡ 口语', full: '⚡ Colloquial 口语', cls: 'cross-link-colloq' },
    };
    const curState = getState();
    const detectExistingKind = (w) => {
      if (curState.colloquial.some((x) => x.phrase === w)) return 'colloquial';
      if (curState.chengyu.some((x) => x.chengyu === w)) return 'chengyu';
      if (curState.vocab.some((x) => x.word === w)) return 'vocab';
      if (curState.characters.some((x) => x.character === w || x.word === w)) return 'character';
      return resolveFocusKind(w, 'auto');
    };
    const parsedExisting = parseDailyFocusAndNotes(existing?.notes || '');
    const initialItems = parsedExisting.focusWords.map((w) => ({
      text: w,
      kind: detectExistingKind(w),
      meaning: '',
    }));

    openModal(isEdit ? 'Edit Daily / Family Quote' : 'Add Daily / Family Quote', `
      <form id="q-form">
        <div class="grid-2">
          <div class="form-group"><label class="form-label">Speaker</label><input class="input" id="f-speaker" value="${escapeHtml(existing?.speaker || 'Mom')}" placeholder="Mom, Dad, Friend, Daily..." /></div>
          <div class="form-group"><label class="form-label">Date</label><input class="input" id="f-date" value="${escapeHtml(normalizeDateWithYear(existing?.dateLabel || ''))}" placeholder="e.g. 12/18/2026" /></div>
        </div>
        <div class="form-group"><label class="form-label">Quote *</label><textarea class="textarea" id="f-quote" required style="min-height:84px;">${escapeHtml(existing?.quote || '')}</textarea></div>

        <div class="focus-composer">
          <label class="form-label" style="margin-bottom:6px;">Focus Characters / Words / 成语 / 口语</label>
          <div class="focus-composer-row">
            <input class="input" id="f-focus-text" placeholder="e.g. 蒸馏, 馏, 画蛇添足, 拿捏" />
            <select class="select" id="f-focus-kind">
              <option value="auto">Auto-detect</option>
              <option value="character">字 汉字 Character</option>
              <option value="vocab">▤ Vocabulary 词汇</option>
              <option value="chengyu">❝ 成语 Chengyu</option>
              <option value="colloquial">⚡ Colloquial 口语</option>
            </select>
            <input class="input" id="f-focus-meaning" placeholder="Meaning (optional)" />
            <button type="button" class="btn btn-secondary btn-sm" id="btn-add-focus-item">+ Add</button>
          </div>
          <div id="focus-live-hint" class="meta-text" style="margin-top:6px;">
            1 character → <strong>字 汉字</strong> · word → <strong>▤ 词汇</strong> · 4-char idiom → <strong>❝ 成语</strong> · or pick <strong>⚡ 口语</strong> (click any badge to switch).
          </div>
          <div class="focus-chip-list" id="focus-chip-list"></div>
          <label style="display:flex;align-items:center;gap:7px;margin-top:10px;font-size:12.5px;cursor:pointer;">
            <input type="checkbox" id="f-focus-autosave" checked />
            <span>Also save focus items directly into <strong>汉字 Characters / Vocabulary 词汇 / 成语 / 口语</strong></span>
          </label>
        </div>

        <div class="form-group"><label class="form-label">Extra Notes (optional)</label><input class="input" id="f-notes" value="${escapeHtml(parsedExisting.extraNotes)}" placeholder="Context, who was there, etc." /></div>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Save Daily Quote & Focus Items'}</button>
      </form>
    `, (body) => {
      const focusItems = [...initialItems];
      const textInput = body.querySelector('#f-focus-text');
      const kindSelect = body.querySelector('#f-focus-kind');
      const meaningInput = body.querySelector('#f-focus-meaning');
      const chipList = body.querySelector('#focus-chip-list');
      const liveHint = body.querySelector('#focus-live-hint');

      const parseDraftInput = () => {
        const raw = textInput.value.trim();
        if (!raw) return [];
        const chosen = kindSelect.value;
        const meaning = meaningInput.value.trim();
        return raw
          .split(/[,，、;；]+/)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t) => ({ text: t, kind: resolveFocusKind(t, chosen), meaning }));
      };

      const renderChips = () => {
        if (!focusItems.length) {
          chipList.innerHTML = '';
          return;
        }
        chipList.innerHTML = focusItems.map((it, idx) => {
          const meta = kindMeta[it.kind] || kindMeta.vocab;
          return `
            <span class="focus-chip">
              <strong style="font-family:var(--font-hanzi);">${escapeHtml(it.text)}</strong>
              ${it.meaning ? `<span class="meta-text">(${escapeHtml(it.meaning)})</span>` : ''}
              <button type="button" class="focus-chip-type ${meta.cls}" data-cycle-focus="${idx}" title="Click to change destination notebook">${meta.label}</button>
              <button type="button" class="focus-chip-remove" data-remove-focus="${idx}" aria-label="Remove">×</button>
            </span>
          `;
        }).join('');

        chipList.querySelectorAll('[data-cycle-focus]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.cycleFocus);
            const order = ['character', 'vocab', 'chengyu', 'colloquial'];
            const next = order[(order.indexOf(focusItems[idx].kind) + 1) % order.length];
            focusItems[idx].kind = next;
            renderChips();
          });
        });
        chipList.querySelectorAll('[data-remove-focus]').forEach((btn) => {
          btn.addEventListener('click', () => {
            focusItems.splice(Number(btn.dataset.removeFocus), 1);
            renderChips();
          });
        });
      };

      const updateHint = () => {
        const draft = parseDraftInput();
        if (!draft.length) {
          liveHint.innerHTML = '1 character → <strong>字 汉字</strong> · word → <strong>▤ 词汇</strong> · 4-char idiom → <strong>❝ 成语</strong> · or pick <strong>⚡ 口语</strong> (click any badge to switch).';
          return;
        }
        liveHint.innerHTML = `Ready to file: ${draft.map((d) => `<strong style="font-family:var(--font-hanzi);">${escapeHtml(d.text)}</strong> → <strong>${kindMeta[d.kind].full}</strong>`).join(' · ')}`;
      };

      const addCurrentInput = () => {
        const parsed = parseDraftInput();
        if (!parsed.length) return;
        for (const item of parsed) {
          const existingIdx = focusItems.findIndex((x) => x.text === item.text);
          if (existingIdx >= 0) {
            focusItems[existingIdx].kind = item.kind;
            if (item.meaning) focusItems[existingIdx].meaning = item.meaning;
          } else {
            focusItems.push(item);
          }
        }
        textInput.value = '';
        meaningInput.value = '';
        renderChips();
        updateHint();
      };

      renderChips();
      textInput.addEventListener('input', updateHint);
      kindSelect.addEventListener('change', updateHint);
      textInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          addCurrentInput();
        }
      });
      body.querySelector('#btn-add-focus-item').addEventListener('click', addCurrentInput);

      body.querySelector('#q-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        addCurrentInput();

        const speaker = body.querySelector('#f-speaker').value.trim() || 'Daily';
        const dateLabel = normalizeDateWithYear(body.querySelector('#f-date').value.trim());
        const quote = body.querySelector('#f-quote').value.trim();
        const extraNotes = body.querySelector('#f-notes').value.trim();
        const autoSaveFocus = body.querySelector('#f-focus-autosave').checked;
        const focusWords = focusItems.map((x) => x.text);
        const notes = formatDailyNotes(focusWords, extraNotes);
        const srcLabel = `Daily ${dateLabel ? `${dateLabel} ` : ''}(${speaker})`;

        if (isEdit) {
          updateDailyNote(existing.id, { speaker, dateLabel, quote, notes });
        } else {
          upsertDailyNote({ speaker, dateLabel, quote, notes });
        }

        const filedSummary = [];
        if (autoSaveFocus && focusItems.length) {
          for (const fi of focusItems) {
            if (fi.kind === 'character') {
              const singleChar = countHanzi(fi.text) === 1 ? fi.text : fi.text[0];
              upsertCharacter({
                character: singleChar,
                word: countHanzi(fi.text) > 1 ? fi.text : '',
                pinyin: '',
                meaning: fi.meaning,
                tag: 'c',
                source: srcLabel,
                notes: quote,
              });
              filedSummary.push(`${fi.text} → 字 汉字`);
            } else if (fi.kind === 'chengyu') {
              upsertChengyu({
                chengyu: fi.text,
                pinyin: '',
                meaning: fi.meaning,
                example: quote,
                source: srcLabel,
              });
              filedSummary.push(`${fi.text} → ❝ 成语`);
            } else if (fi.kind === 'colloquial') {
              upsertColloquial({
                phrase: fi.text,
                pinyin: '',
                meaning: fi.meaning,
                category: 'Colloquial',
                example: quote,
                source: srcLabel,
              });
              filedSummary.push(`${fi.text} → ⚡ 口语`);
            } else {
              upsertVocab({
                word: fi.text,
                pinyin: '',
                meaning: fi.meaning,
                tag: 'n',
                example: quote,
                source: srcLabel,
              });
              filedSummary.push(`${fi.text} → ▤ 词汇`);
            }
          }
        }

        try {
          await flushSaveNow();
        } catch (err) {
          console.warn('[Biji] Cloud flush warning:', err);
        }

        closeModal();
        toast(
          filedSummary.length
            ? `Daily quote saved + filed: ${filedSummary.join(', ')}`
            : (isEdit ? 'Daily quote updated!' : 'Daily quote saved!')
        );
        render();
      });
    });
  }
}

// ============================================================================
// Global Instant Search (Hanzi, Pinyin with or without tones, English, Quotes)
// ============================================================================
function renderGlobalSearch() {
  const overlay = document.getElementById('search-results-overlay');
  const clearBtn = document.getElementById('global-search-clear');
  const q = ui.search.trim();
  clearBtn.classList.toggle('hidden', !q);

  if (!q) {
    overlay.classList.add('hidden');
    return;
  }

  const qNorm = stripPinyinTones(q);
  const qCompact = qNorm.replace(/\s+/g, '');
  const matches = (str) => {
    const sNorm = stripPinyinTones(str || '');
    return (
      sNorm.includes(qNorm) ||
      (qCompact.length >= 2 && sNorm.replace(/\s+/g, '').includes(qCompact)) ||
      String(str || '').toLowerCase().includes(q.toLowerCase())
    );
  };
  const s = getState();
  const rows = [];

  for (const c of s.characters) {
    if (matches(c.character) || matches(c.word) || matches(c.pinyin) || matches(c.meaning)) {
      rows.push({ view: 'characters', id: c.id, badge: '字 汉字', title: `${c.character}${c.word ? ' · ' + c.word : ''}`, sub: `${c.pinyin} ${c.meaning}` });
    }
  }
  for (const v of s.vocab) {
    if (matches(v.word) || matches(v.pinyin) || matches(v.meaning) || matches(v.example)) {
      rows.push({ view: 'vocab', id: v.id, badge: '▤ 词汇', title: v.word, sub: `${v.pinyin} — ${v.meaning}` });
    }
  }
  for (const c of s.chengyu) {
    if (matches(c.chengyu) || matches(c.pinyin) || matches(c.meaning) || matches(c.example)) {
      rows.push({ view: 'chengyu', id: c.id, badge: '❝ 成语', title: c.chengyu, sub: `${c.pinyin} — ${c.meaning}` });
    }
  }
  for (const c of s.colloquial) {
    if (matches(c.phrase) || matches(c.pinyin) || matches(c.meaning) || matches(c.example)) {
      rows.push({ view: 'colloquial', id: c.id, badge: '⚡ 口语', title: c.phrase, sub: `${c.meaning}` });
    }
  }
  for (const m of s.mediaNotes) {
    if (matches(m.quote) || matches(m.sourceTitle) || matches(m.notes)) {
      rows.push({ view: 'media', id: m.id, badge: '▶ Media', title: m.sourceTitle, sub: m.quote.slice(0, 90) });
    }
  }
  for (const d of s.dailyNotes) {
    if (matches(d.quote) || matches(d.speaker)) {
      rows.push({ view: 'daily', id: d.id, badge: `☀ ${d.speaker}`, title: d.quote.slice(0, 80), sub: d.dateLabel });
    }
  }

  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="flex-between" style="margin-bottom:10px;">
      <strong>Search Results for “${escapeHtml(q)}” (${rows.length})</strong>
      <button type="button" class="btn btn-ghost btn-xs" id="btn-close-search">Close</button>
    </div>
    ${
      !rows.length
        ? '<div class="meta-text">No matches found. Try searching by 汉字, Pinyin (with or without tones), or English meaning.</div>'
        : rows.slice(0, 25).map((r) => `
            <div class="search-result-item" data-sr-view="${r.view}" data-sr-id="${escapeHtml(r.id || '')}">
              <span class="badge badge-muted">${escapeHtml(r.badge)}</span>
              <strong style="margin-left:6px;font-family:var(--font-hanzi);">${escapeHtml(r.title)}</strong>
              <div class="meta-text" style="margin-top:3px;">${escapeHtml(r.sub)}</div>
            </div>
          `).join('')
    }
  `;
  overlay.querySelector('#btn-close-search')?.addEventListener('click', () => {
    ui.search = '';
    document.getElementById('global-search').value = '';
    renderGlobalSearch();
  });
  overlay.querySelectorAll('[data-sr-view]').forEach((el) => el.addEventListener('click', () => {
    const target = el.dataset.srView;
    const targetId = el.dataset.srId || '';
    ui.search = '';
    document.getElementById('global-search').value = '';
    renderGlobalSearch();
    if (targetId && ['characters', 'vocab', 'chengyu', 'media'].includes(target)) {
      jumpToCard(target, targetId);
    } else {
      switchView(target);
    }
  }));
}

function render() {
  updateSidebarAndBanner();
  const root = document.getElementById('view-root');
  if (!root) return;

  switch (ui.view) {
    case 'input': renderInputView(root); break;
    case 'scratchpad': renderScratchpadView(root); break;
    case 'triage': renderTriageView(root); break;
    case 'characters': renderCharactersView(root); break;
    case 'vocab': renderVocabView(root); break;
    case 'chengyu': renderChengyuView(root); break;
    case 'colloquial': renderColloquialView(root); break;
    case 'media': renderMediaView(root); break;
    case 'daily': renderDailyView(root); break;
    case 'reviews': renderReviewsView(root); break;
    case 'practice': renderPracticeView(root); break;
    default: renderCharactersView(root);
  }
}

async function boot() {
  // Navigation
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('btn-quick-add')?.addEventListener('click', () => switchView('input'));
  document.getElementById('modal-close')?.addEventListener('click', closeModal);
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.getElementById('auth-modal-close')?.addEventListener('click', () => {
    document.getElementById('auth-modal-backdrop').classList.add('hidden');
  });

  // Global search
  const searchInput = document.getElementById('global-search');
  searchInput?.addEventListener('input', (e) => {
    ui.search = e.target.value;
    renderGlobalSearch();
  });
  document.getElementById('global-search-clear')?.addEventListener('click', () => {
    ui.search = '';
    searchInput.value = '';
    renderGlobalSearch();
  });

  // Export backup
  document.getElementById('btn-export-data')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(getState(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `biji-chinese-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    toast('Backup JSON downloaded!');
  });

  subscribe(() => {
    // Re-render sidebar counts whenever store updates (avoid clobbering active scratchpad typing)
    if (ui.view === 'scratchpad') updateSidebarAndBanner();
    else render();
  });

  await initStore();
  render();

  // Initialize Supabase cloud sync
  const { enabled, user } = await initSupabase();
  ui.supabaseEnabled = enabled;
  if (enabled) {
    if (user) {
      await hydrateForSignedInUser(user);
    }
    onAuthStateChange(async (_event, nextUser) => {
      if (nextUser) await hydrateForSignedInUser(nextUser);
      else clearCloudUser();
    });
    render();
  }
}

boot();
