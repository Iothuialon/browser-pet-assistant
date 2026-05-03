/**
 * options.js — Settings page logic.
 * Displays pet status, achievements, and saves preferences.
 */
(async () => {
  'use strict';

  // ---------------------------------------------------------------------------
  // XP helpers (mirrored from service-worker.js)
  // ---------------------------------------------------------------------------
  const LEVEL_THRESHOLDS = [
    0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200,
    4000, 5000, 6200, 7600, 9200, 11000, 13000, 15500, 18500, 22000,
  ];
  const MAX_LEVEL = 20;

  function xpForLevel(level) {
    return LEVEL_THRESHOLDS[Math.min(level - 1, LEVEL_THRESHOLDS.length - 1)] ?? 0;
  }
  function xpForNextLevel(level) {
    return LEVEL_THRESHOLDS[Math.min(level, LEVEL_THRESHOLDS.length - 1)] ?? LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1];
  }

  const STAGE_LABEL = {
    egg: 'Egg 🥚', baby: 'Baby 🐣', teen: 'Teen 🐥', adult: 'Adult 🐔', legendary: 'Legendary 🦅',
  };

  const RELATIONSHIP_LABEL = {
    stranger: 'Stranger', acquaintance: 'Acquaintance ✨',
    friend: 'Friend ❤️', bestfriend: 'Best Friend 💛',
  };

  // All achievement definitions (for showing locked ones too)
  const ALL_ACHIEVEMENTS = [
    { id: 'first_browse',       title: 'Hello World',      desc: 'Open any webpage with your pet.' },
    { id: 'bookworm_10',        title: 'Bookworm',         desc: 'Read 10 articles.' },
    { id: 'bookworm_100',       title: 'Avid Reader',      desc: 'Read 100 articles.' },
    { id: 'video_watcher',      title: 'Couch Potato',     desc: 'Visit a video site 10 times.' },
    { id: 'social_butterfly',   title: 'Social Butterfly', desc: 'Visit social media 20 times.' },
    { id: 'speed_scroller',     title: 'Speed Scroller',   desc: 'Trigger rapid scrolling 50 times.' },
    { id: 'focus_master',       title: 'Focus Master',     desc: 'Accumulate 60 minutes of reading.' },
    { id: 'level_5',            title: 'Growing Up',       desc: 'Reach level 5.' },
    { id: 'level_10',           title: 'Veteran',          desc: 'Reach level 10.' },
    { id: 'level_20',           title: 'Legendary',        desc: 'Reach the maximum level.' },
    { id: 'streak_3',           title: 'Habit Forming',    desc: 'Maintain a 3-day streak.' },
    { id: 'streak_7',           title: 'Week Warrior',     desc: 'Maintain a 7-day streak.' },
    { id: 'streak_30',          title: 'Monthly Devotee',  desc: 'Maintain a 30-day streak.' },
    { id: 'pet_lover',          title: 'Pet Lover',        desc: 'Pet your companion 25 times.' },
    { id: 'relationship_friend',title: 'Best Friends',     desc: 'Reach the "friend" relationship.' },
    { id: 'night_owl',          title: 'Night Owl',        desc: 'Browse past midnight 5 times.' },
    { id: 'doc_reader',         title: 'RTFM',             desc: 'Visit docs sites 15 times.' },
    { id: 'shopper',            title: 'Shopaholic',       desc: 'Visit shopping sites 15 times.' },
  ];

  // ---------------------------------------------------------------------------
  // Element refs
  // ---------------------------------------------------------------------------
  const petIdSelect       = document.getElementById('petId');
  const personalitySelect = document.getElementById('personality');
  const silentSitesArea   = document.getElementById('silentSites');
  const btnSave           = document.getElementById('btnSave');
  const btnReset          = document.getElementById('btnReset');
  const saveStatus        = document.getElementById('saveStatus');

  // Status card
  const optionsSprite       = document.getElementById('optionsSprite');
  const optionsName         = document.getElementById('optionsName');
  const optionsStage        = document.getElementById('optionsStage');
  const optionsRel          = document.getElementById('optionsRelationship');
  const optionsLevel        = document.getElementById('optionsLevel');
  const optionsXP           = document.getElementById('optionsXP');
  const optionsStreak       = document.getElementById('optionsStreak');
  const optionsXpFill       = document.getElementById('optionsXpFill');
  const optionsAchCount     = document.getElementById('optionsAchCount');
  const optionsAchGrid      = document.getElementById('optionsAchGrid');

  // ---------------------------------------------------------------------------
  // Load state
  // ---------------------------------------------------------------------------
  let state        = {};
  let prefs        = {};
  let achievements = [];

  try {
    const response = await chrome.runtime.sendMessage({
      type: 'PET_ACTION', action: 'GET_STATE', payload: {},
    });
    state        = response?.state        ?? {};
    prefs        = response?.preferences  ?? {};
    achievements = response?.achievements ?? [];
  } catch (error) {
    console.warn('[Options] Failed to load settings:', error);
  }

  // Populate form
  if (state.petId)       petIdSelect.value       = state.petId;
  if (state.personality) personalitySelect.value = state.personality;
  if (prefs.silentSites) silentSitesArea.value   = prefs.silentSites.join('\n');

  // Status card
  function renderStatusCard() {
    if (!state) return;

    const level  = state.level ?? 1;
    const xp     = state.xp ?? 0;
    const xpMin  = xpForLevel(level);
    const xpMax  = xpForNextLevel(level);
    const xpPct  = level >= MAX_LEVEL ? 100 : Math.round(((xp - xpMin) / (xpMax - xpMin)) * 100);

    if (optionsName)   optionsName.textContent  = state.name        ?? 'Sparky';
    if (optionsStage)  optionsStage.textContent = STAGE_LABEL[state.stage] ?? 'Egg 🥚';
    if (optionsRel)    optionsRel.textContent   = RELATIONSHIP_LABEL[state.relationship] ?? 'Stranger';
    if (optionsLevel)  optionsLevel.textContent = level;
    if (optionsXP)     optionsXP.textContent    = xp;
    if (optionsStreak) optionsStreak.textContent= `🔥 ${state.streak ?? 0}`;
    if (optionsXpFill) optionsXpFill.style.width= `${Math.min(xpPct, 100)}%`;

    if (optionsSprite && state.petId) {
      const animMap = { idle: 'idle', walking: 'walk', excited: 'excited', sleeping: 'sleep', curious: 'curious' };
      const spriteFile = animMap[state.animation] ?? 'idle';
      const url = chrome.runtime.getURL('assets/sprites/' + state.petId + '/' + spriteFile + '.png');
      optionsSprite.style.backgroundImage = 'url(\'' + url + '\')';
      optionsSprite.dataset.animation = state.animation ?? 'idle';
    }
  }

  function renderAchievements() {
    if (!optionsAchGrid) return;
    const unlockedIds = new Set(achievements.map(a => a.id));
    const unlockedMap = Object.fromEntries(achievements.map(a => [a.id, a.unlockedAt]));

    if (optionsAchCount) optionsAchCount.textContent = unlockedIds.size;

    optionsAchGrid.innerHTML = '';
    for (const ach of ALL_ACHIEVEMENTS) {
      const unlocked = unlockedIds.has(ach.id);

      const card = document.createElement('div');
      card.className = 'ach-card' + (unlocked ? '' : ' ach-card--locked');

      const title = document.createElement('div');
      title.className = 'ach-card-title';
      title.textContent = (unlocked ? '🏆 ' : '🔒 ') + ach.title;

      const desc = document.createElement('div');
      desc.className = 'ach-card-desc';
      desc.textContent = ach.desc;

      card.appendChild(title);
      card.appendChild(desc);

      if (unlocked) {
        const date = document.createElement('div');
        date.className = 'ach-card-date';
        date.textContent = 'Unlocked ' + new Date(unlockedMap[ach.id]).toLocaleDateString();
        card.appendChild(date);
      }

      optionsAchGrid.appendChild(card);
    }
  }

  renderStatusCard();
  renderAchievements();

  // ---------------------------------------------------------------------------
  // Save settings
  // ---------------------------------------------------------------------------
  btnSave?.addEventListener('click', async () => {
    try {
      const petId       = petIdSelect.value;
      const personality = personalitySelect.value;
      const silentSites = silentSitesArea.value
        .split('\n')
        .map(line => line.trim().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0])
        .filter(d => d.length > 0);

      const changeRes = await chrome.runtime.sendMessage({
        type: 'PET_ACTION', action: 'CHANGE_PET', payload: { petId, personality },
      });

      await chrome.runtime.sendMessage({
        type: 'USER_COMMAND', action: 'UPDATE_PREFERENCES', payload: { silentSites },
      });

      // L-10: refresh status card so name/sprite reflect the new pet immediately
      if (changeRes?.state) {
        state = changeRes.state;
        renderStatusCard();
      }

      saveStatus.textContent = 'Settings saved!';
      saveStatus.style.color = '';
      saveStatus.classList.add('show');
      setTimeout(() => saveStatus.classList.remove('show'), 3000);
    } catch (error) {
      console.error('[Options] Error saving settings:', error);
      saveStatus.textContent = 'Failed to save settings.';
      saveStatus.style.color = 'var(--danger, #e74c3c)';
      saveStatus.classList.add('show');
      setTimeout(() => saveStatus.classList.remove('show'), 3000);
    }
  });

  // ---------------------------------------------------------------------------
  // Reset (two-step inline confirmation — no native alert/confirm dialogs)
  // ---------------------------------------------------------------------------
  const resetStatus = document.getElementById('resetStatus');
  let _resetPending = false;
  let _resetTimer   = null;

  btnReset?.addEventListener('click', async () => {
    if (!_resetPending) {
      // First click — ask for confirmation inline
      _resetPending = true;
      btnReset.textContent = 'Confirm Reset?';
      btnReset.classList.add('btn-danger-confirm');
      if (resetStatus) {
        resetStatus.textContent = 'Click again to permanently erase all pet data.';
        resetStatus.style.color = 'var(--danger, #e74c3c)';
        resetStatus.classList.add('show');
      }
      // Auto-cancel after 5 seconds
      _resetTimer = setTimeout(() => {
        _resetPending = false;
        btnReset.textContent = 'Reset Pet Data';
        btnReset.classList.remove('btn-danger-confirm');
        if (resetStatus) resetStatus.classList.remove('show');
      }, 5000);
      return;
    }

    // Second click — execute reset
    clearTimeout(_resetTimer);
    _resetPending = false;
    btnReset.textContent = 'Reset Pet Data';
    btnReset.classList.remove('btn-danger-confirm');

    try {
      await chrome.runtime.sendMessage({
        type: 'USER_COMMAND', action: 'RESET_PET', payload: {},
      });
      if (resetStatus) {
        resetStatus.textContent = 'Pet reset! Reloading...';
        resetStatus.style.color = '';
        resetStatus.classList.add('show');
      }
      setTimeout(() => window.location.reload(), 1200);
    } catch (error) {
      console.error('[Options] Error resetting pet:', error);
      if (resetStatus) {
        resetStatus.textContent = 'Reset failed. Try again.';
        resetStatus.style.color = 'var(--danger, #e74c3c)';
        resetStatus.classList.add('show');
        setTimeout(() => resetStatus.classList.remove('show'), 3000);
      }
    }
  });
})();
