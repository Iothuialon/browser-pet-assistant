/**
 * service-worker.js — Background service worker.
 * Single source of truth for all pet state. Handles persistence,
 * mood transitions, XP/leveling, achievements, daily streaks,
 * and message routing between content scripts and popup.
 */

// ---------------------------------------------------------------------------
// Inline constants (service worker cannot import shared modules in MV3
// without a bundler, so key constants are duplicated here)
// ---------------------------------------------------------------------------
const MOODS = Object.freeze({
  HAPPY: 'happy', SLEEPY: 'sleepy', EXCITED: 'excited',
  BORED: 'bored', CONCERNED: 'concerned', CURIOUS: 'curious',
});

const MESSAGE_TYPES = Object.freeze({
  PET_ACTION: 'PET_ACTION', PET_STATE_UPDATE: 'PET_STATE_UPDATE',
  PAGE_CONTEXT: 'PAGE_CONTEXT', USER_COMMAND: 'USER_COMMAND',
});

const ACTIONS = Object.freeze({
  UPDATE_MOOD: 'UPDATE_MOOD', UPDATE_POSITION: 'UPDATE_POSITION',
  GET_STATE: 'GET_STATE', TOGGLE_VISIBILITY: 'TOGGLE_VISIBILITY',
  RESET_PET: 'RESET_PET', CHANGE_PET: 'CHANGE_PET',
  ADD_XP: 'ADD_XP', GET_ACHIEVEMENTS: 'GET_ACHIEVEMENTS',
  SET_ONBOARDED: 'SET_ONBOARDED',
});

// ---------------------------------------------------------------------------
// XP & Leveling
// ---------------------------------------------------------------------------

/** XP required to reach each level (index = level, value = total XP needed). */
const LEVEL_THRESHOLDS = [
  0,    // Lv 1
  100,  // Lv 2
  250,  // Lv 3
  450,  // Lv 4
  700,  // Lv 5
  1000, // Lv 6
  1400, // Lv 7
  1900, // Lv 8
  2500, // Lv 9
  3200, // Lv 10
  4000, // Lv 11
  5000, // Lv 12
  6200, // Lv 13
  7600, // Lv 14
  9200, // Lv 15
  11000,// Lv 16
  13000,// Lv 17
  15500,// Lv 18
  18500,// Lv 19
  22000,// Lv 20
];

const MAX_LEVEL = 20;

/**
 * Returns the level for a given XP total.
 * @param {number} xp
 * @returns {number} 1-based level
 */
function xpToLevel(xp) {
  let level = 1;
  for (let i = 1; i < LEVEL_THRESHOLDS.length; i++) {
    if (xp >= LEVEL_THRESHOLDS[i]) level = i + 1;
    else break;
  }
  return Math.min(level, MAX_LEVEL);
}

/**
 * Returns the evolution stage for a given level.
 * @param {number} level
 * @returns {string}
 */
function levelToStage(level) {
  if (level <= 3)  return 'egg';
  if (level <= 8)  return 'baby';
  if (level <= 14) return 'teen';
  if (level <= 19) return 'adult';
  return 'legendary';
}

// ---------------------------------------------------------------------------
// XP rewards per trigger
// ---------------------------------------------------------------------------
const XP_REWARDS = {
  active:          2,
  rapid_scrolling: 0,   // no XP for doom-scrolling
  idle_medium:     0,
  idle_long:       0,
  page_change:     5,
  page_article:    8,   // reading bonus
  page_docs:       6,
  page_video:      3,
  page_social:     1,
  page_shopping:   2,
  page_news:       4,
  page_search:     3,
  pet_action:      10,  // user directly petting the pet
  reading_complete:20,  // finished reading an article
  streak_bonus:    15,  // daily streak bonus
};

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

const ACHIEVEMENTS = [
  { id: 'first_browse',      title: 'Hello World',       desc: 'Open any webpage with your pet.',                    check: (s, h) => h.pagesVisited >= 1 },
  { id: 'bookworm_10',       title: 'Bookworm',           desc: 'Read 10 articles.',                                  check: (s, h) => (h.articlesRead ?? 0) >= 10 },
  { id: 'bookworm_100',      title: 'Avid Reader',        desc: 'Read 100 articles.',                                 check: (s, h) => (h.articlesRead ?? 0) >= 100 },
  { id: 'video_watcher',     title: 'Couch Potato',       desc: 'Visit a video site 10 times.',                       check: (s, h) => (h.videoVisits ?? 0) >= 10 },
  { id: 'social_butterfly',  title: 'Social Butterfly',   desc: 'Visit a social media site 20 times.',                check: (s, h) => (h.socialVisits ?? 0) >= 20 },
  { id: 'speed_scroller',    title: 'Speed Scroller',     desc: 'Trigger rapid scrolling 50 times.',                  check: (s, h) => (h.rapidScrolls ?? 0) >= 50 },
  { id: 'focus_master',      title: 'Focus Master',       desc: 'Accumulate 60 minutes of reading time.',             check: (s, h) => (h.readingTimeMin ?? 0) >= 60 },
  { id: 'level_5',           title: 'Growing Up',         desc: 'Reach level 5.',                                     check: (s) => s.level >= 5 },
  { id: 'level_10',          title: 'Veteran',            desc: 'Reach level 10.',                                    check: (s) => s.level >= 10 },
  { id: 'level_20',          title: 'Legendary',          desc: 'Reach the maximum level 20.',                        check: (s) => s.level >= 20 },
  { id: 'streak_3',          title: 'Habit Forming',      desc: 'Maintain a 3-day browsing streak.',                  check: (s) => s.streak >= 3 },
  { id: 'streak_7',          title: 'Week Warrior',       desc: 'Maintain a 7-day browsing streak.',                  check: (s) => s.streak >= 7 },
  { id: 'streak_30',         title: 'Monthly Devotee',    desc: 'Maintain a 30-day browsing streak.',                 check: (s) => s.streak >= 30 },
  { id: 'pet_lover',         title: 'Pet Lover',          desc: 'Pet your companion 25 times.',                       check: (s, h) => (h.timesPetted ?? 0) >= 25 },
  { id: 'relationship_friend',title:'Best Friends',       desc: 'Reach the "friend" relationship level.',             check: (s) => ['friend','bestfriend'].includes(s.relationship) },
  { id: 'night_owl',         title: 'Night Owl',          desc: 'Browse past midnight 5 times.',                      check: (s, h) => (h.lateNightSessions ?? 0) >= 5 },
  { id: 'doc_reader',        title: 'RTFM',               desc: 'Visit documentation sites 15 times.',                check: (s, h) => (h.docsVisits ?? 0) >= 15 },
  { id: 'shopper',           title: 'Shopaholic',         desc: 'Visit shopping sites 15 times.',                     check: (s, h) => (h.shoppingVisits ?? 0) >= 15 },
];

/**
 * Checks all achievements against current state and history.
 * Returns an array of newly unlocked achievement IDs.
 * @param {Object} state - Current pet state
 * @param {Object} history - Lifetime history counters
 * @param {string[]} unlockedIds - Already unlocked IDs
 * @returns {Object[]} Newly unlocked achievements
 */
function checkAchievements(state, history, unlockedIds) {
  const newlyUnlocked = [];
  for (const ach of ACHIEVEMENTS) {
    if (unlockedIds.includes(ach.id)) continue;
    try {
      if (ach.check(state, history)) {
        newlyUnlocked.push(ach);
      }
    } catch (_) {}
  }
  return newlyUnlocked;
}

// ---------------------------------------------------------------------------
// Default state
// ---------------------------------------------------------------------------
const DEFAULT_PET_STATE = {
  petId: 'sparky',
  name: 'Sparky',
  mood: MOODS.HAPPY,
  animation: 'idle',
  position: { x: null, y: null },
  visible: true,
  level: 1,
  xp: 0,
  stage: 'egg',
  personality: 'playful',
  relationship: 'stranger',
  relationshipScore: 0,
  streak: 0,
  lastStreakDate: null,   // ISO date string YYYY-MM-DD
  lastActive: null,      // set to Date.now() at install time, not at parse time
  onboarded: false,
};

const DEFAULT_PREFERENCES = {
  silentSites: [],
};

const DEFAULT_HISTORY = {
  pagesVisited:      0,
  articlesRead:      0,
  videoVisits:       0,
  socialVisits:      0,
  docsVisits:        0,
  shoppingVisits:    0,
  rapidScrolls:      0,
  readingTimeMin:    0,
  timesPetted:       0,
  lateNightSessions: 0,
  lastLateNightDate: null,  // ISO date string, prevents multiple increments per night
};

// ---------------------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------------------

async function loadState() {
  try {
    const result = await chrome.storage.local.get(['petState', 'preferences', 'achievements', 'history']);
    return {
      petState:     { ...DEFAULT_PET_STATE,  ...(result.petState     ?? {}) },
      preferences:  { ...DEFAULT_PREFERENCES,...(result.preferences  ?? {}) },
      achievements: result.achievements ?? [],
      history:      { ...DEFAULT_HISTORY,    ...(result.history      ?? {}) },
    };
  } catch (error) {
    console.warn('[BrowserPet SW] loadState failed:', error.message);
    return {
      petState: { ...DEFAULT_PET_STATE },
      preferences: { ...DEFAULT_PREFERENCES },
      achievements: [],
      history: { ...DEFAULT_HISTORY },
    };
  }
}

// ---------------------------------------------------------------------------
// In-memory state cache — avoids a storage read on every message
// ---------------------------------------------------------------------------
let _stateCache = null;

async function getCachedState() {
  if (_stateCache) return _stateCache;
  _stateCache = await loadState();
  return _stateCache;
}

function invalidateCache() {
  _stateCache = null;
}

async function saveState(state) {
  try {
    invalidateCache();
    await chrome.storage.local.set({ petState: state });
  } catch (error) {
    console.warn('[BrowserPet SW] saveState failed:', error.message);
  }
}

async function savePreferences(prefs) {
  try {
    invalidateCache();
    await chrome.storage.local.set({ preferences: prefs });
  } catch (error) {
    console.warn('[BrowserPet SW] savePreferences failed:', error.message);
  }
}

async function saveAchievements(achievements) {
  try {
    invalidateCache();
    await chrome.storage.local.set({ achievements });
  } catch (error) {
    console.warn('[BrowserPet SW] saveAchievements failed:', error.message);
  }
}

async function saveHistory(history) {
  try {
    invalidateCache();
    await chrome.storage.local.set({ history });
  } catch (error) {
    console.warn('[BrowserPet SW] saveHistory failed:', error.message);
  }
}

async function broadcastState(state, extras = {}) {
  try {
    const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
    for (const tab of tabs) {
      if (!tab.id) continue;
      chrome.tabs.sendMessage(tab.id, {
        type: MESSAGE_TYPES.PET_STATE_UPDATE,
        payload: { ...state, ...extras },
      }).catch(() => {});
    }
  } catch (error) {
    console.warn('[BrowserPet SW] broadcastState failed:', error.message);
  }
}

// ---------------------------------------------------------------------------
// Daily streak helper
// ---------------------------------------------------------------------------

/**
 * Updates the daily login streak.
 * @param {Object} state - Current pet state (mutated in place)
 * @returns {{ xpBonus: number, streakChanged: boolean }}
 */
function updateStreak(state) {
  const todayStr = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  if (state.lastStreakDate === todayStr) {
    return { xpBonus: 0, streakChanged: false };
  }

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toISOString().slice(0, 10);

  if (state.lastStreakDate === yesterdayStr) {
    state.streak = (state.streak ?? 0) + 1;
  } else {
    // Streak broken
    state.streak = 1;
  }
  state.lastStreakDate = todayStr;

  return { xpBonus: XP_REWARDS.streak_bonus, streakChanged: true };
}

// ---------------------------------------------------------------------------
// Relationship helper
// ---------------------------------------------------------------------------

function updateRelationship(state, xpGained) {
  let score = (state.relationshipScore ?? 0) + Math.floor(xpGained / 5);
  const thresholds = {
    stranger:     0,
    acquaintance: 50,
    friend:       200,
    bestfriend:   500,
  };
  let rel = 'stranger';
  if (score >= thresholds.bestfriend)   rel = 'bestfriend';
  else if (score >= thresholds.friend)  rel = 'friend';
  else if (score >= thresholds.acquaintance) rel = 'acquaintance';

  state.relationshipScore = Math.min(score, 999);
  state.relationship = rel;
}

// ---------------------------------------------------------------------------
// Mood resolution
// ---------------------------------------------------------------------------

/**
 * Derives mood and animation from a trigger, respecting personality.
 * @param {string} trigger
 * @param {Object} currentState
 * @returns {{ mood: string, animation: string }}
 */
function resolveMoodFromTrigger(trigger, currentState) {
  const personality = currentState.personality ?? 'playful';

  switch (trigger) {
    case 'rapid_scrolling':
      if (personality === 'zen') return { mood: MOODS.HAPPY, animation: 'idle' };
      return { mood: MOODS.EXCITED, animation: 'excited' };

    case 'idle_long':
      return { mood: MOODS.SLEEPY, animation: 'sleeping' };

    case 'idle_medium':
      if (personality === 'zen') return { mood: currentState.mood, animation: currentState.animation };
      return { mood: MOODS.BORED, animation: 'idle' };

    case 'active':
      return { mood: MOODS.HAPPY, animation: 'idle' };

    case 'page_change':
      return { mood: MOODS.CURIOUS, animation: 'curious' };

    case 'page_video':
      return { mood: MOODS.EXCITED, animation: 'excited' };

    case 'page_social':
      // Concerned on social if energetic or playful (doom-scroll risk)
      if (personality === 'energetic' || personality === 'playful') {
        return { mood: MOODS.CONCERNED, animation: 'idle' };
      }
      return { mood: MOODS.CURIOUS, animation: 'curious' };

    case 'page_docs':
      // Scholarly and zen stay happy+idle on docs
      return { mood: MOODS.HAPPY, animation: 'idle' };

    case 'page_shopping':
      if (personality === 'zen') return { mood: MOODS.CURIOUS, animation: 'curious' };
      return { mood: MOODS.EXCITED, animation: 'excited' };

    case 'page_news':
      return { mood: MOODS.CURIOUS, animation: 'curious' };

    case 'page_article':
      return { mood: MOODS.HAPPY, animation: 'idle' };

    case 'page_search':
      return { mood: MOODS.CURIOUS, animation: 'curious' };

    case 'pet_action':
      return { mood: MOODS.EXCITED, animation: 'excited' };

    case 'reading_complete':
      return { mood: MOODS.EXCITED, animation: 'excited' };

    default:
      return { mood: currentState.mood, animation: currentState.animation };
  }
}

// ---------------------------------------------------------------------------
// Message handler
// ---------------------------------------------------------------------------
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse).catch((error) => {
    console.warn('[BrowserPet SW] handleMessage error:', error.message);
    sendResponse({ ok: false, error: error.message });
  });
  return true;
});

async function handleMessage(message, sender) {
  const { type, action, payload } = message;
  const fullState = await getCachedState();
  const state = fullState.petState;
  const prefs = fullState.preferences;
  const achievements = fullState.achievements;
  const history = fullState.history;

  switch (type) {
    case MESSAGE_TYPES.PET_ACTION:
      return handlePetAction(action, payload, state, achievements, history);

    case MESSAGE_TYPES.PAGE_CONTEXT: {
      // Update history counters based on page type
      const { pageType } = payload ?? {};
      const updatedHistory = { ...history };
      updatedHistory.pagesVisited = (updatedHistory.pagesVisited ?? 0) + 1;

      if (pageType === 'video')    updatedHistory.videoVisits    = (updatedHistory.videoVisits    ?? 0) + 1;
      if (pageType === 'social')   updatedHistory.socialVisits   = (updatedHistory.socialVisits   ?? 0) + 1;
      if (pageType === 'docs')     updatedHistory.docsVisits     = (updatedHistory.docsVisits     ?? 0) + 1;
      if (pageType === 'shopping') updatedHistory.shoppingVisits = (updatedHistory.shoppingVisits ?? 0) + 1;
      // Note: articlesRead is incremented only on reading_complete, not on page visit

      // Late night tracking — once per calendar night (midnight–4am), not once per page
      const hour = new Date().getHours();
      if (hour >= 0 && hour < 4) {
        const todayStr = new Date().toISOString().slice(0, 10);
        if (updatedHistory.lastLateNightDate !== todayStr) {
          updatedHistory.lateNightSessions  = (updatedHistory.lateNightSessions ?? 0) + 1;
          updatedHistory.lastLateNightDate  = todayStr;
        }
      }

      await saveHistory(updatedHistory);

      // Check achievements after history update
      const newAchs = checkAchievements(state, updatedHistory, achievements.map(a => a.id));
      if (newAchs.length > 0) {
        const updatedAchs = [...achievements, ...newAchs.map(a => ({ id: a.id, unlockedAt: Date.now() }))];
        await saveAchievements(updatedAchs);
        await broadcastState(state, { achievementsUnlocked: newAchs });
      }

      return { ok: true };
    }

    case MESSAGE_TYPES.USER_COMMAND: {
      if (action === 'UPDATE_PREFERENCES') {
        const updatedPrefs = { ...prefs, ...payload };
        await savePreferences(updatedPrefs);
        return { ok: true, preferences: updatedPrefs };
      }
      return handleUserCommand(action, payload, state, achievements, history);
    }

    default:
      return { ok: false, error: `Unknown message type: ${type}` };
  }
}

async function handlePetAction(action, payload, state, achievements, history) {
  let updatedState = { ...state };
  let updatedHistory = { ...history };

  switch (action) {
    case ACTIONS.GET_STATE: {
  const freshFull = await getCachedState();
      return {
        ok: true,
        state: freshFull.petState,
        preferences: freshFull.preferences,
        achievements: freshFull.achievements,
        history: freshFull.history,
      };
    }

    case ACTIONS.UPDATE_MOOD: {
      const { trigger } = payload;
      const resolved = trigger
        ? resolveMoodFromTrigger(trigger, state)
        : { mood: payload.mood ?? state.mood, animation: state.animation };

      // XP gain
      const xpGain = XP_REWARDS[trigger] ?? 0;
      let newXP = (state.xp ?? 0) + xpGain;

      // Streak update (once per day on first activity)
      let streakXp = 0;
      if (trigger === 'active' || trigger?.startsWith('page_')) {
        const { xpBonus, streakChanged } = updateStreak(updatedState);
        if (streakChanged) {
          streakXp = xpBonus;
          newXP += xpBonus;
        }
      }

      // Doom-scroll tracking
      if (trigger === 'rapid_scrolling') {
        updatedHistory.rapidScrolls = (updatedHistory.rapidScrolls ?? 0) + 1;
        await saveHistory(updatedHistory);
      }

      // Article reading completion tracking
      if (trigger === 'reading_complete') {
        updatedHistory.articlesRead = (updatedHistory.articlesRead ?? 0) + 1;
        // Each reading_complete represents ~5 minutes of active reading
        updatedHistory.readingTimeMin = (updatedHistory.readingTimeMin ?? 0) + 5;
        await saveHistory(updatedHistory);
      }

      // Active reading time increments readingTimeMin via ADD_XP reason='reading_time' (every 30 s)

      // Leveling
      const newLevel = xpToLevel(newXP);
      const leveledUp = newLevel > (state.level ?? 1);
      const newStage = levelToStage(newLevel);

      // Relationship update
      updateRelationship(updatedState, xpGain);

      updatedState = {
        ...updatedState,
        ...resolved,
        xp: newXP,
        level: newLevel,
        stage: newStage,
        lastActive: Date.now(),
      };

      await saveState(updatedState);

      // Achievement check
      const newAchs = checkAchievements(updatedState, updatedHistory, achievements.map(a => a.id));
      if (newAchs.length > 0) {
        const updatedAchs = [...achievements, ...newAchs.map(a => ({ id: a.id, unlockedAt: Date.now() }))];
        await saveAchievements(updatedAchs);
        await broadcastState(updatedState, { achievementsUnlocked: newAchs, justLeveledUp: leveledUp, streakXp });
      } else {
        await broadcastState(updatedState, { justLeveledUp: leveledUp, streakXp });
      }

      return { ok: true, state: updatedState, leveledUp };
    }

      case ACTIONS.ADD_XP: {
        const amount = payload?.amount ?? 0;
        const reason = payload?.reason ?? 'manual';
        const newXP  = (state.xp ?? 0) + amount;
        const newLevel = xpToLevel(newXP);
        const leveledUp = newLevel > (state.level ?? 1);
        const newStage = levelToStage(newLevel);

        // pet_action tracking
        if (reason === 'pet_action') {
          updatedHistory.timesPetted = (updatedHistory.timesPetted ?? 0) + 1;
          await saveHistory(updatedHistory);
        }

        // reading_time fires every 30 s → 0.5 min each tick
        if (reason === 'reading_time') {
          updatedHistory.readingTimeMin = (updatedHistory.readingTimeMin ?? 0) + 0.5;
          await saveHistory(updatedHistory);
        }

        updateRelationship(updatedState, amount);
        updatedState = { ...updatedState, xp: newXP, level: newLevel, stage: newStage, lastActive: Date.now() };
        await saveState(updatedState);

        const newAchs = checkAchievements(updatedState, updatedHistory, achievements.map(a => a.id));
        if (newAchs.length > 0) {
          const updatedAchs = [...achievements, ...newAchs.map(a => ({ id: a.id, unlockedAt: Date.now() }))];
          await saveAchievements(updatedAchs);
          await broadcastState(updatedState, { justLeveledUp: leveledUp, achievementsUnlocked: newAchs });
        } else {
          await broadcastState(updatedState, { justLeveledUp: leveledUp });
        }
        return { ok: true, state: updatedState, leveledUp };
      }

    case ACTIONS.UPDATE_POSITION: {
      updatedState = { ...state, position: payload.position };
      await saveState(updatedState);
      return { ok: true };
    }

    case ACTIONS.TOGGLE_VISIBILITY: {
      updatedState = { ...state, visible: !state.visible };
      await saveState(updatedState);
      await broadcastState(updatedState);
      return { ok: true, state: updatedState };
    }

    case ACTIONS.CHANGE_PET: {
      const { petId, personality } = payload ?? {};
      // Canonical pet display names — only the 4 valid elemental pets
      const PET_NAMES = { sparky: 'Sparky', ember: 'Ember', aqua: 'Aqua', leafy: 'Leafy' };
      const newName = PET_NAMES[petId] ?? state.name;
      updatedState = {
        ...state,
        petId:       petId       ?? state.petId,
        name:        newName,
        personality: personality ?? state.personality,
      };
      await saveState(updatedState);
      await broadcastState(updatedState);
      return { ok: true, state: updatedState };
    }

    case ACTIONS.GET_ACHIEVEMENTS:
      return { ok: true, achievements };

    case ACTIONS.SET_ONBOARDED: {
      updatedState = { ...state, onboarded: true };
      await saveState(updatedState);
      return { ok: true };
    }

    default:
      return { ok: false, error: `Unknown action: ${action}` };
  }
}

async function handleUserCommand(action, payload, state, achievements, history) {
  switch (action) {
    case ACTIONS.CHANGE_PET:
      return handlePetAction(ACTIONS.CHANGE_PET, payload, state, achievements, history);
    case ACTIONS.TOGGLE_VISIBILITY:
      return handlePetAction(ACTIONS.TOGGLE_VISIBILITY, payload, state, achievements, history);
    case ACTIONS.RESET_PET: {
      const freshState = { ...DEFAULT_PET_STATE };
      await saveState(freshState);
      await saveAchievements([]);
      await saveHistory({ ...DEFAULT_HISTORY });
      await broadcastState(freshState);
      return { ok: true };
    }
    default:
      return { ok: false, error: `Unknown user command: ${action}` };
  }
}

// ---------------------------------------------------------------------------
// Lifecycle: initialize state on install
// ---------------------------------------------------------------------------
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') {
    invalidateCache();
    await saveState({ ...DEFAULT_PET_STATE, lastActive: Date.now() });
    await savePreferences({ ...DEFAULT_PREFERENCES });
    await saveAchievements([]);
    await saveHistory({ ...DEFAULT_HISTORY });
  }
});
