/**
 * mood-engine.js — Derives mood and speech from activity metrics.
 * Applies personality-aware filtering and rich page-type context.
 * Sends mood update messages to the service worker.
 * @module MoodEngine
 */
const MoodEngine = (() => {

  // ---------------------------------------------------------------------------
  // Speech banks (mood → lines)
  // ---------------------------------------------------------------------------
  const SPEECH = {
    happy:     ['Hello there!', 'Having a good browse?', 'I\'m right here!', ':)', 'All good!'],
    sleepy:    ['*yawn*...', 'Zzz...', 'So quiet...', 'Taking a nap...', '...zzz...'],
    excited:   ['Whoa, so fast!', 'Slow down!', 'You\'re on fire!', 'Woohoo!', 'Zoom zoom!'],
    bored:     ['...', 'What are we doing?', 'Click something!', 'Bored...', '*fidgets*'],
    concerned: ['You okay?', 'Need a break?', 'That looks stressful.', 'Maybe take a rest?'],
    curious:   ['New page!', 'Interesting...', 'Where are we?', 'Exploring!', 'Ooh, what\'s this?'],
  };

  // Page-type contextual speech (used at 30% chance when mood is happy/curious)
  const PAGE_SPEECH = {
    video:    ['Pass the popcorn!', 'This looks like a good one.', 'Watching closely...', '*munches snacks*'],
    social:   ['So much scrolling...', 'Any good memes?', 'What\'s the latest?', 'The feed never ends...'],
    docs:     ['Time to learn!', 'Taking notes...', 'Very informative.', 'Focus mode activated.'],
    shopping: ['Do we really need this?', 'Ooh, shiny!', 'Add to cart?', 'Check the reviews first!'],
    news:     ['What\'s happening in the world?', 'Extra, extra!', 'Interesting read.', 'Stay informed!'],
    article:  ['A good read.', 'Keep it up!', 'So many words...', 'Almost done?'],
    search:   ['What are we looking for?', 'I can help!', 'Searching...', 'Good question!'],
  };

  // ---------------------------------------------------------------------------
  // Personality profiles
  // Each trait modifies:
  //   speechChance    — probability of saying something on mood change (0-1)
  //   excitedThreshold— scrolling speed multiplier before triggering excited
  //   idleMultiplier  — how quickly the pet gets bored/sleepy (1 = normal)
  //   contextChance   — probability of page-type contextual speech
  //   speechStyle     — optional prefix tag to pick from trait-specific overrides
  // ---------------------------------------------------------------------------
  const PERSONALITY_PROFILES = {
    playful: {
      speechChance:      0.45,
      excitedThreshold:  0.8,   // gets excited more easily
      idleMultiplier:    0.8,   // gets bored faster
      contextChance:     0.4,
      speechOverrides: {
        happy:   ['Hehe!', 'Yay!', 'Let\'s play!', 'This is fun!'],
        excited: ['YESSS!', 'So fast!!!', 'WOOOO!', 'Again again again!'],
        bored:   ['Pleeeease click something!', '*pokes you*', 'Entertain meee!'],
      },
    },
    scholarly: {
      speechChance:      0.2,
      excitedThreshold:  1.5,   // hard to excite
      idleMultiplier:    1.4,   // patient, slow to get bored
      contextChance:     0.5,
      speechOverrides: {
        happy:     ['Productive session.', 'Good progress.', 'Interesting.'],
        docs:      ['Taking notes...', 'Fascinating.', 'I\'ll remember that.'],
        article:   ['A well-structured piece.', 'Enlightening.'],
        curious:   ['I\'ll research this.', 'Intriguing.', 'Must investigate.'],
      },
    },
    shy: {
      speechChance:      0.1,
      excitedThreshold:  1.2,
      idleMultiplier:    1.0,
      contextChance:     0.15,
      speechOverrides: {
        happy:   ['...hi.', '*waves quietly*', 'H-hello.'],
        excited: ['Oh! Um...', '*blushes*', 'W-woah...'],
        curious: ['What\'s... that?', '*peeks curiously*'],
      },
    },
    energetic: {
      speechChance:      0.5,
      excitedThreshold:  0.6,   // gets excited very easily
      idleMultiplier:    0.6,   // gets bored very fast
      contextChance:     0.45,
      speechOverrides: {
        happy:    ['LET\'S GO!', 'So much energy!', 'What\'s next?!'],
        excited:  ['MAXIMUM SPEED!', 'GOGOGO!', 'Unstoppable!!!'],
        bored:    ['I NEED ACTION!', 'Let\'s do SOMETHING!', '*vibrates*'],
        sleepy:   ['Can\'t... sleep... too... wired...', '*bounces in sleep*'],
      },
    },
    zen: {
      speechChance:      0.15,
      excitedThreshold:  2.0,   // very hard to excite
      idleMultiplier:    2.0,   // very patient, barely gets bored
      contextChance:     0.2,
      speechOverrides: {
        happy:     ['All is well.', 'Peace.', '*breathes deeply*'],
        excited:   ['Interesting pace.', 'Flow.'],
        bored:     ['Stillness is good.', 'Patience.'],
        sleepy:    ['Rest is important.', '*meditates*'],
        concerned: ['Breathe.', 'Find your center.'],
      },
    },
  };

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  let _currentMood        = 'happy';
  let _currentPageType    = 'unknown';
  let _currentPersonality = 'playful';

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  function _getProfile() {
    return PERSONALITY_PROFILES[_currentPersonality] ?? PERSONALITY_PROFILES.playful;
  }

  /**
   * Picks a random item from an array.
   * @param {string[]} arr
   * @returns {string}
   */
  function _pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Sets the current page context type.
   * @param {string} pageType
   */
  function setPageType(pageType) {
    _currentPageType = pageType;
  }

  /**
   * Sets the current personality trait.
   * @param {string} personality
   */
  function setPersonality(personality) {
    if (PERSONALITY_PROFILES[personality]) {
      _currentPersonality = personality;
    }
  }

  /**
   * Returns the speech chance for the current personality.
   * @returns {number} 0-1
   */
  function getSpeechChance() {
    return _getProfile().speechChance;
  }

  /**
   * Returns the excited scroll threshold multiplier.
   * @returns {number}
   */
  function getExcitedThreshold() {
    return _getProfile().excitedThreshold;
  }

  /**
   * Returns the idle speed multiplier (lower = gets bored faster).
   * @returns {number}
   */
  function getIdleMultiplier() {
    return _getProfile().idleMultiplier;
  }

  /**
   * Resolves a speech line for the given mood and context,
   * applying personality-specific overrides and page-type lines.
   * @param {string} mood
   * @returns {string}
   */
  function getSpeechFor(mood) {
    const profile = _getProfile();

    // Check personality-specific page overrides (scholarly on docs, etc.)
    if (profile.speechOverrides?.[_currentPageType] && Math.random() < (profile.contextChance ?? 0.3)) {
      return _pick(profile.speechOverrides[_currentPageType]);
    }

    // Check personality mood override
    if (profile.speechOverrides?.[mood] && Math.random() < 0.6) {
      return _pick(profile.speechOverrides[mood]);
    }

    // Page-type contextual line (when mood is happy/curious)
    if ((mood === 'happy' || mood === 'curious') && _currentPageType !== 'unknown') {
      if (PAGE_SPEECH[_currentPageType] && Math.random() < (profile.contextChance ?? 0.3)) {
        return _pick(PAGE_SPEECH[_currentPageType]);
      }
    }

    // Default mood lines
    return _pick(SPEECH[mood] ?? SPEECH.happy);
  }

  /**
   * Sends a mood update to the service worker based on a trigger string.
   * Applies personality-based threshold adjustments before sending.
   * @param {string} trigger
   */
  async function triggerMood(trigger) {
    // Personality: zen ignores rapid scrolling; energetic gets bored faster
    if (trigger === 'rapid_scrolling' && _currentPersonality === 'zen') return;
    if (trigger === 'idle_medium' && _currentPersonality === 'zen') return; // zen doesn't get bored

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'PET_ACTION',
        action: 'UPDATE_MOOD',
        payload: { trigger, personality: _currentPersonality },
      });
      if (response?.state?.mood) {
        _currentMood = response.state.mood;
      }
    } catch (_) { /* navigation in progress */ }
  }

  /**
   * Triggers a page-type specific reaction (called once per page load).
   * @param {string} pageType
   */
  function reactToPageType(pageType) {
    _currentPageType = pageType;

    // Trigger mood change based on page type
    const pageTriggerMap = {
      video:    'page_video',
      social:   'page_social',
      docs:     'page_docs',
      shopping: 'page_shopping',
      news:     'page_news',
      article:  'page_article',
      search:   'page_search',
    };

    const trigger = pageTriggerMap[pageType];
    if (trigger) {
      triggerMood(trigger);
    } else {
      triggerMood('page_change');
    }
  }

  /** Returns the locally-cached current mood string. */
  function getCurrentMood() {
    return _currentMood;
  }

  /** Sets the cached mood (called when state broadcast arrives). */
  function setCurrentMood(mood) {
    _currentMood = mood;
  }

  return {
    triggerMood,
    reactToPageType,
    getSpeechFor,
    getSpeechChance,
    getExcitedThreshold,
    getIdleMultiplier,
    getCurrentMood,
    setCurrentMood,
    setPageType,
    setPersonality,
  };
})();
