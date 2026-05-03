/**
 * popup.js — Extension popup logic.
 * Fetches pet state from service worker and wires up action buttons.
 * Shows XP, level, stage, streak, achievements, and relationship.
 */
(async () => {
  'use strict';

  // ---------------------------------------------------------------------------
  // XP level thresholds (mirrored from service-worker.js)
  // ---------------------------------------------------------------------------
  const LEVEL_THRESHOLDS = [
    0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200,
    4000, 5000, 6200, 7600, 9200, 11000, 13000, 15500, 18500, 22000,
  ];
  const MAX_LEVEL = 20;

  function xpToLevel(xp) {
    let level = 1;
    for (let i = 1; i < LEVEL_THRESHOLDS.length; i++) {
      if (xp >= LEVEL_THRESHOLDS[i]) level = i + 1;
      else break;
    }
    return Math.min(level, MAX_LEVEL);
  }

  function xpForLevel(level) {
    return LEVEL_THRESHOLDS[Math.min(level - 1, LEVEL_THRESHOLDS.length - 1)] ?? 0;
  }

  function xpForNextLevel(level) {
    return LEVEL_THRESHOLDS[Math.min(level, LEVEL_THRESHOLDS.length - 1)] ?? LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1];
  }

  const MOOD_EMOJI = {
    happy: '😊', sleepy: '😴', excited: '🤩', bored: '😐', concerned: '😟', curious: '🧐',
  };

  // Achievement title lookup — mirrors ACHIEVEMENTS array in service-worker.js (M-8)
  const ACHIEVEMENT_TITLES = {
    first_browse:        'Hello World',
    bookworm_10:         'Bookworm',
    bookworm_100:        'Avid Reader',
    video_watcher:       'Couch Potato',
    social_butterfly:    'Social Butterfly',
    speed_scroller:      'Speed Scroller',
    focus_master:        'Focus Master',
    level_5:             'Growing Up',
    level_10:            'Veteran',
    level_20:            'Legendary',
    streak_3:            'Habit Forming',
    streak_7:            'Week Warrior',
    streak_30:           'Monthly Devotee',
    pet_lover:           'Pet Lover',
    relationship_friend: 'Best Friends',
    night_owl:           'Night Owl',
    doc_reader:          'RTFM',
    shopper:             'Shopaholic',
  };

  const STAGE_LABEL = {
    egg: 'Egg 🥚', baby: 'Baby 🐣', teen: 'Teen 🐥', adult: 'Adult 🐔', legendary: 'Legendary 🦅',
  };

  const RELATIONSHIP_LABEL = {
    stranger: 'Stranger', acquaintance: 'Acquaintance', friend: 'Friend ❤️', bestfriend: 'Best Friend 💛',
  };

  // ---------------------------------------------------------------------------
  // Element refs
  // ---------------------------------------------------------------------------
  const petNameEl      = document.getElementById('popupPetName');
  const petMoodEl      = document.getElementById('popupPetMood');
  const relationshipEl = document.getElementById('popupRelationship');
  const levelEl        = document.getElementById('popupLevel');
  const stageEl        = document.getElementById('popupStage');
  const streakEl       = document.getElementById('popupStreak');
  const xpFillEl       = document.getElementById('popupXpFill');
  const xpTextEl       = document.getElementById('popupXpText');
  const petSelect      = document.getElementById('popupPetSelect');
  const popupSprite    = document.getElementById('popupSprite');
  const toggleBtn      = document.getElementById('btnToggleVisibility');
  const petBtn         = document.getElementById('btnPet');
  const optionsBtn     = document.getElementById('btnOptions');
  const versionEl      = document.getElementById('popupVersion');
  const achCountEl     = document.getElementById('popupAchCount');
  const achListEl      = document.getElementById('popupAchList');

  // Show extension version from manifest
  const manifest = chrome.runtime.getManifest();
  if (versionEl) versionEl.textContent = `v${manifest.version}`;

  // ---------------------------------------------------------------------------
  // Load state
  // ---------------------------------------------------------------------------
  let state        = null;
  let achievements = [];

  async function loadState() {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'PET_ACTION', action: 'GET_STATE', payload: {},
      });
      state        = response?.state ?? null;
      achievements = response?.achievements ?? [];
    } catch (error) {
      console.warn('[BrowserPet Popup] Could not load state:', error.message);
    }
  }

  function renderState() {
    if (!state) return;

    // Name & mood
    if (petNameEl) petNameEl.textContent = state.name ?? 'Sparky';
    if (petMoodEl) {
      const mood = state.mood ?? 'happy';
      petMoodEl.textContent = `${MOOD_EMOJI[mood] ?? '😊'} ${mood.charAt(0).toUpperCase() + mood.slice(1)}`;
    }
    if (relationshipEl) {
      relationshipEl.textContent = RELATIONSHIP_LABEL[state.relationship] ?? 'Stranger';
    }

    // Level & XP
    const level  = state.level ?? 1;
    const xp     = state.xp ?? 0;
    const xpMin  = xpForLevel(level);
    const xpMax  = xpForNextLevel(level);
    const xpPct  = level >= MAX_LEVEL ? 100 : Math.round(((xp - xpMin) / (xpMax - xpMin)) * 100);
    const xpLeft = level >= MAX_LEVEL ? 'MAX' : `${xp - xpMin} / ${xpMax - xpMin} XP`;

    if (levelEl)  levelEl.textContent  = level;
    if (stageEl)  stageEl.textContent  = STAGE_LABEL[state.stage] ?? 'Egg 🥚';
    if (xpFillEl) xpFillEl.style.width = `${Math.min(xpPct, 100)}%`;
    if (xpTextEl) xpTextEl.textContent = xpLeft;

    // Streak
    if (streakEl) streakEl.textContent = `🔥 ${state.streak ?? 0}`;

    // Sprite — use live animation state (idle/walking/excited/sleeping → png filename)
    if (popupSprite && state.petId) {
      const animMap = { idle: 'idle', walking: 'walk', excited: 'excited', sleeping: 'sleep', curious: 'curious' };
      const spriteFile = animMap[state.animation] ?? 'idle';
      const url = chrome.runtime.getURL('assets/sprites/' + state.petId + '/' + spriteFile + '.png');
      popupSprite.style.backgroundImage = 'url(\'' + url + '\')';
      // Drive CSS animation speed via data attribute
      popupSprite.dataset.animation = state.animation ?? 'idle';
    }

    // Pet type select
    if (petSelect && state.petId) petSelect.value = state.petId;

    // Toggle button label
    if (toggleBtn) toggleBtn.textContent = state.visible ? 'Hide Pet' : 'Show Pet';

    // Achievements
    renderAchievements();
  }

  function renderAchievements() {
    if (!achListEl) return;
    if (achCountEl) achCountEl.textContent = achievements.length;

    achListEl.innerHTML = '';

    if (achievements.length === 0) {
      const empty = document.createElement('span');
      empty.className = 'popup__ach-empty';
      empty.textContent = 'No achievements yet — keep browsing!';
      achListEl.appendChild(empty);
      return;
    }

    // Show last 3 achievements (most recently unlocked first)
    const sorted = [...achievements].sort((a, b) => b.unlockedAt - a.unlockedAt).slice(0, 3);
    for (const a of sorted) {
      const item = document.createElement('div');
      item.className = 'popup__ach-item';
      item.title = 'Unlocked: ' + new Date(a.unlockedAt).toLocaleDateString();

      const icon = document.createElement('span');
      icon.className = 'popup__ach-icon';
      icon.textContent = '🏆';

      const name = document.createElement('span');
      name.className = 'popup__ach-name';
      name.textContent = ACHIEVEMENT_TITLES[a.id] ?? a.id.replace(/_/g, ' ');

      item.appendChild(icon);
      item.appendChild(name);
      achListEl.appendChild(item);
    }
  }

  await loadState();
  document.body.classList.add('is-loaded');
  renderState();

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  toggleBtn?.addEventListener('click', async () => {
    // Optimistically flip the label immediately so there's no flash
    if (toggleBtn) toggleBtn.textContent = state?.visible ? 'Show Pet' : 'Hide Pet';
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'USER_COMMAND', action: 'TOGGLE_VISIBILITY', payload: {},
      });
      if (response?.state) { state = response.state; renderState(); }
    } catch (error) {
      console.warn('[BrowserPet Popup] Toggle failed:', error.message);
      // Revert label on failure
      if (toggleBtn) toggleBtn.textContent = state?.visible ? 'Hide Pet' : 'Show Pet';
    }
  });

  petBtn?.addEventListener('click', async () => {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'PET_ACTION', action: 'ADD_XP', payload: { amount: 10, reason: 'pet_action' },
      });
      if (response?.state) {
        state = response.state;
        renderState();
      }
      petBtn.textContent = 'Petted! 💛';
      setTimeout(() => { petBtn.textContent = 'Pet ✋'; }, 1500);
    } catch (error) {
      console.warn('[BrowserPet Popup] Pet action failed:', error.message);
    }
  });

  petSelect?.addEventListener('change', async (e) => {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'PET_ACTION', action: 'CHANGE_PET', payload: { petId: e.target.value },
      });
      if (response?.state) { state = response.state; renderState(); }
    } catch (error) {
      console.warn('[BrowserPet Popup] Change pet failed:', error.message);
    }
  });

  optionsBtn?.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

})();
