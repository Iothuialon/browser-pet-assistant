/**
 * event-handler.js — Wires together PageObserver, MoodEngine, and PetRenderer.
 * Translates raw activity triggers into mood changes and speech.
 * Handles reading progress, idle nudges, and personality-aware speech.
 * @module EventHandler
 */
const EventHandler = (() => {
  // Minimum time between mood changes (ms) to avoid rapid flicker
  const MOOD_COOLDOWN_MS         = 3000;
  const READING_CHECK_INTERVAL   = 10000;  // check reading progress every 10s
  const DOOM_SCROLL_THRESHOLD    = 5;      // rapid scrolls within cooldown = doom-scroll nudge

  let _lastMoodChange    = 0;
  let _initialized       = false;
  let _readingTimer      = null;
  let _rapidScrollCount  = 0;
  let _rapidScrollWindow = 0;  // timestamp of first rapid scroll in window

  // ---------------------------------------------------------------------------
  // Activity handler
  // ---------------------------------------------------------------------------

  /**
   * Handles an activity trigger from PageObserver.
   * @param {string} trigger
   */
  async function _onActivity(trigger) {
    const now = Date.now();

    // Track rapid scrolling for doom-scroll nudge
    if (trigger === 'rapid_scrolling') {
      if (now - _rapidScrollWindow > 30000) {
        // Reset window every 30s
        _rapidScrollCount  = 0;
        _rapidScrollWindow = now;
      }
      _rapidScrollCount++;

      if (_rapidScrollCount >= DOOM_SCROLL_THRESHOLD) {
        _rapidScrollCount  = 0;
        _rapidScrollWindow = 0;  // reset window so next burst starts a fresh 30s window
        _nudge('doom_scroll');
        return;
      }
    }

    // Handle idle nudges with dedicated speech (bypass mood cooldown)
    if (trigger === 'idle_long') {
      _nudge('idle_long');
      PetRenderer.setAnimation('sleeping');
      return;
    }
    if (trigger === 'idle_medium') {
      _nudge('idle_medium');
      PetRenderer.setAnimation('bored');
      return;
    }

    // Apply mood cooldown
    if (now - _lastMoodChange < MOOD_COOLDOWN_MS) return;
    _lastMoodChange = now;

    await MoodEngine.triggerMood(trigger);

    // Mood-reactive behavior: drive world/renderer based on new mood
    const mood = MoodEngine.getCurrentMood();
    _reactToMood(mood, trigger);

    // Personality-aware speech chance
    const speechChance = MoodEngine.getSpeechChance();
    if (Math.random() < speechChance) {
      const currentMood = MoodEngine.getCurrentMood();
      SpeechBubble.say(MoodEngine.getSpeechFor(currentMood));
    }
  }

  // ---------------------------------------------------------------------------
  // Mood-reactive behavior
  // ---------------------------------------------------------------------------

  let _currentMood   = 'happy';
  let _boredWalkTimer = null;

  /**
   * Drives PetRenderer / PetWorld in response to mood transitions.
   * @param {string} mood
   * @param {string} trigger
   */
  function _reactToMood(mood, trigger) {
    if (mood === _currentMood) return;  // no transition, skip
    const previous = _currentMood;
    _currentMood   = mood;

    // Clear any bored-pacing timer whenever mood changes
    clearTimeout(_boredWalkTimer);

    switch (mood) {
      case 'excited':
        // Pet does a quick excited sprint — animation set to excited on arrival
        _doExcitedSprint();
        break;

      case 'bored':
        // Pet uses bored animation and starts pacing more frequently
        PetRenderer.setAnimation('bored');
        _scheduleBoredomWalk();
        break;

      case 'concerned':
        // Pet uses anxious pacing animation
        PetRenderer.setAnimation('concerned');
        break;

      case 'sleepy':
      case 'sleeping':
        // Pet walks to sleeping pod (if PetWorld is available)
        if (typeof PetWorld !== 'undefined') {
          PetWorld.petGoToSleep();
        } else {
          PetRenderer.setAnimation('sleeping');
        }
        break;

      default:
        // Waking up from sleep
        if ((previous === 'sleepy' || previous === 'sleeping') && typeof PetWorld !== 'undefined') {
          PetWorld.petWakeUp();
        }
        break;
    }
  }

  /**
   * Short excited sprint: walk to a random nearby point quickly.
   */
  function _doExcitedSprint() {
    const pos  = PetRenderer.getPosition();
    if (!pos || pos.x === null) return;
    const sprintX = Math.max(0, Math.min(pos.x + (Math.random() < 0.5 ? -80 : 80), window.innerWidth  - 64));
    const sprintY = Math.max(0, Math.min(pos.y + (Math.random() < 0.5 ? -40 : 40), window.innerHeight - 64));
    PetRenderer.walkTo(sprintX, sprintY, function () {
      PetRenderer.setAnimation('excited');
    });
  }

  /**
   * When bored, schedule shorter random walks with a faster interval.
   */
  function _scheduleBoredomWalk() {
    _boredWalkTimer = setTimeout(function () {
      if (_currentMood !== 'bored') return;
      const pos = PetRenderer.getPosition();
      if (!pos || pos.x === null) { _scheduleBoredomWalk(); return; }
      const tx = Math.max(0, Math.min(pos.x + (Math.random() - 0.5) * 160, window.innerWidth  - 64));
      const ty = Math.max(0, Math.min(pos.y + (Math.random() - 0.5) * 80,  window.innerHeight - 64));
      PetRenderer.walkTo(tx, ty, function () {
        if (_currentMood === 'bored') {
          PetRenderer.setAnimation('bored');
          _scheduleBoredomWalk();
        }
      });
    }, 5000 + Math.random() * 5000);  // bored pacing every 5–10 s
  }

  // ---------------------------------------------------------------------------
  // Idle nudges
  // ---------------------------------------------------------------------------

  const NUDGE_LINES = {
    idle_long:   ['Still there?', 'You seem idle...', 'Taking a break?', 'I\'ll wait here. 💤'],
    idle_medium: ['Getting a bit quiet...', 'Need something to do?', 'Bored too...'],
    doom_scroll: [
      'Whoa, slow down!',
      'You\'ve been scrolling a lot...',
      'Maybe take a quick break?',
      'Doom-scrolling detected! 😬',
      'Your thumbs need rest too!',
    ],
    level_up:  ['Level up! 🎉', 'You\'re growing! ⬆️', 'New level reached!'],
    streak:    ['Streak bonus! 🔥', 'Another day, another streak!', 'Consistency pays off!'],
    achievement: ['Achievement unlocked! 🏆', 'You did it!', 'New badge earned!'],
  };

  function _pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  /**
   * Shows a nudge speech bubble for a given nudge type.
   * @param {string} nudgeType
   */
  function _nudge(nudgeType) {
    const lines = NUDGE_LINES[nudgeType];
    if (lines) SpeechBubble.say(_pick(lines));
  }

  // ---------------------------------------------------------------------------
  // Reading progress tracker
  // ---------------------------------------------------------------------------

  /**
   * Starts tracking reading progress on article/docs pages.
   * Reports XP and triggers "reading_complete" when the user scrolls to the bottom.
   */
  function _startReadingTracker() {
    // Guard: clear any existing timer to prevent interval leak on double-init
    _stopReadingTracker();

    let _reportedComplete = false;
    let _readingSeconds   = 0;

    _readingTimer = setInterval(() => {
      if (document.hidden) return;
      _readingSeconds += READING_CHECK_INTERVAL / 1000;

      // Award reading XP every 30 seconds
      if (_readingSeconds % 30 === 0) {
        chrome.runtime.sendMessage({
          type: 'PET_ACTION',
          action: 'ADD_XP',
          payload: { amount: 5, reason: 'reading_time' },
        }).catch(() => {});
      }

      // Check if the user has scrolled to near the bottom (≥85%)
      if (!_reportedComplete) {
        const scrolled = window.scrollY + window.innerHeight;
        const total    = document.documentElement.scrollHeight;
        if (total > window.innerHeight * 2 && scrolled / total >= 0.85) {
          _reportedComplete = true;
          MoodEngine.triggerMood('reading_complete');
          SpeechBubble.say('You finished reading! 📖 Great job!');
          chrome.runtime.sendMessage({
            type: 'PET_ACTION',
            action: 'ADD_XP',
            payload: { amount: 20, reason: 'reading_complete' },
          }).catch(() => {});
        }
      }
    }, READING_CHECK_INTERVAL);
  }

  function _stopReadingTracker() {
    if (_readingTimer) {
      clearInterval(_readingTimer);
      _readingTimer = null;
    }
  }

  // ---------------------------------------------------------------------------
  // State broadcast listener (level-ups, achievements, streaks)
  // ---------------------------------------------------------------------------

  function _onStateUpdate(message) {
    if (message.type !== 'PET_STATE_UPDATE') return;
    const payload = message.payload;

    if (payload.justLeveledUp) {
      _nudge('level_up');
      PetRenderer.setAnimation('excited');
    }

    if (payload.achievementsUnlocked && payload.achievementsUnlocked.length > 0) {
      _nudge('achievement');
      PetRenderer.setAnimation('excited');
    }

    if (payload.streakXp > 0) {
      _nudge('streak');
    }
  }

  // ---------------------------------------------------------------------------
  // Init / Destroy
  // ---------------------------------------------------------------------------

  /**
   * Initializes the event handler and starts page observation.
   * @param {string} pageType - Current page type from content.js
   * @param {string} personality - Current pet personality
   * @param {string} [initialMood] - Mood loaded from persisted state
   */
  function init(pageType, personality, initialMood) {
    if (_initialized) return;

    // Sync _currentMood from persisted state so first mood transition is correct (M-1)
    if (initialMood) _currentMood = initialMood;

    // Apply personality to mood engine
    MoodEngine.setPersonality(personality ?? 'playful');

    // Wire up page observer with personality-scaled thresholds
    PageObserver.init(_onActivity, {
      excitedThreshold: MoodEngine.getExcitedThreshold(),
      idleMultiplier:   MoodEngine.getIdleMultiplier(),
    });

    // Start reading tracker on article/docs pages
    if (pageType === 'article' || pageType === 'docs') {
      _startReadingTracker();
    }

    // Listen for service worker broadcasts (level-ups, achievements)
    chrome.runtime.onMessage.addListener(_onStateUpdate);

    _initialized = true;
  }

  function destroy() {
    PageObserver.destroy();
    _stopReadingTracker();
    chrome.runtime.onMessage.removeListener(_onStateUpdate);
    _initialized = false;
  }

  return { init, destroy };
})();
