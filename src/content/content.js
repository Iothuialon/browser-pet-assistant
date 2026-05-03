/**
 * content.js — Main content script entry point.
 *
 *   Load order (all injected via manifest.json content_scripts array):
 *   constants.js → utils.js → speech-bubble.js → mood-engine.js →
 *   page-observer.js → event-handler.js → pet-renderer.js → pet-world.js → content.js
 *
 * Execution flow:
 *   1. Request current pet state from service worker
 *   2. Check silent sites list
 *   3. Inject pet overlay (Shadow DOM via PetRenderer)
 *   4. Connect SpeechBubble to the rendered element
 *   5. Classify page type and set mood/personality context
 *   6. Start EventHandler (PageObserver + MoodEngine)
 *   7. Listen for state broadcasts from service worker
 *   8. Report page context to service worker
 *   9. Show onboarding if first time
 */
(async () => {
  'use strict';

  // Guard: don't inject twice (e.g. if script re-runs on SPA navigation)
  if (window.__browserPetInitialized) return;
  window.__browserPetInitialized = true;

  // ---------------------------------------------------------------------------
  // 1. Fetch initial state & preferences
  // ---------------------------------------------------------------------------
  let initialState;
  let prefs;
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'PET_ACTION',
      action: 'GET_STATE',
      payload: {},
    });
    initialState = response?.state;
    prefs        = response?.preferences;
  } catch (error) {
    console.warn('[BrowserPet] Could not fetch initial state:', error.message);
  }

  // ---------------------------------------------------------------------------
  // 2. Silent sites check
  // ---------------------------------------------------------------------------
  const hostname = window.location.hostname.replace(/^www\./, '');
  if (prefs?.silentSites && prefs.silentSites.some(domain => hostname.includes(domain))) {
    return;
  }

  // Fallback defaults if service worker hasn't started yet
  initialState ??= {
    petId:        'sparky',
    name:         'Sparky',
    mood:         'happy',
    animation:    'idle',
    position:     { x: null, y: null },
    visible:      true,
    level:        1,
    xp:           0,
    personality:  'playful',
    relationship: 'stranger',
    onboarded:    false,
  };

  // ---------------------------------------------------------------------------
  // 3. Classify page type
  // ---------------------------------------------------------------------------
  let pageType = 'unknown';
  if (typeof classifyPageType === 'function') {
    pageType = classifyPageType(window.location.href);
  }

  // ---------------------------------------------------------------------------
  // 4. Render pet overlay
  // ---------------------------------------------------------------------------
  PetRenderer.init(initialState);

  // ---------------------------------------------------------------------------
  // 4b. Initialize world objects (sleeping pod + ball)
  // ---------------------------------------------------------------------------
  if (typeof PetWorld !== 'undefined') {
    PetWorld.init();
  }

  // ---------------------------------------------------------------------------
  // 5. Connect speech bubble
  // ---------------------------------------------------------------------------
  const hostEl   = document.getElementById('browserPetHost');
  const bubbleEl = hostEl?.shadowRoot?.querySelector('.browser-pet__speech-bubble');
  if (bubbleEl) {
    SpeechBubble.connect(bubbleEl);
  }

  // ---------------------------------------------------------------------------
  // 6. Set personality and page type in MoodEngine before EventHandler
  // ---------------------------------------------------------------------------
  MoodEngine.setPersonality(initialState.personality ?? 'playful');
  MoodEngine.setPageType(pageType);

  // ---------------------------------------------------------------------------
  // 7. Start event handling (passes pageType and personality)
  // ---------------------------------------------------------------------------
  EventHandler.init(pageType, initialState.personality ?? 'playful', initialState.mood ?? 'happy');

  // ---------------------------------------------------------------------------
  // 8. React to page type after a short delay (let the pet settle in)
  // ---------------------------------------------------------------------------
  setTimeout(() => {
    MoodEngine.reactToPageType(pageType);

    // Show a contextual speech bubble (~40% chance) — skip on first-ever load
    // since the onboarding message will appear at 2s and we don't want double bubbles.
    if (initialState.onboarded && Math.random() < 0.4) {
      const mood = MoodEngine.getCurrentMood();
      SpeechBubble.say(MoodEngine.getSpeechFor(mood));
    }
  }, 800);

  // ---------------------------------------------------------------------------
  // 9. Listen for state broadcasts from service worker
  //    (EventHandler's own listener handles level-up/achievement animations;
  //     this listener only syncs petId changes and visibility — M-2 guard)
  // ---------------------------------------------------------------------------
  chrome.runtime.onMessage.addListener((message) => {
    if (message.type !== 'PET_STATE_UPDATE') return;
    const state = message.payload;
    // Only apply petId / visibility — do NOT call setAnimation here to avoid
    // overwriting the excited/level-up animation fired by EventHandler.
    if (state.petId && state.petId !== PetRenderer.getCurrentPetId?.()) {
      PetRenderer.applyState(state);
    } else {
      PetRenderer.toggleVisibility?.(state.visible !== false);
    }
    MoodEngine.setCurrentMood(state.mood);
  });

  // ---------------------------------------------------------------------------
  // 10. Report page context to service worker (updates history counters)
  // ---------------------------------------------------------------------------
  try {
    chrome.runtime.sendMessage({
      type: 'PAGE_CONTEXT',
      action: 'REPORT',
      payload: { pageType, hostname },
    }).catch(() => {});
  } catch (_) {}

  // ---------------------------------------------------------------------------
  // 11. Onboarding — show a welcome message if first time
  // ---------------------------------------------------------------------------
  if (!initialState.onboarded) {
    setTimeout(() => {
      SpeechBubble.say(`Hi! I'm ${initialState.name} 👋 I'll keep you company while you browse!`);
      // Mark onboarded via service worker so the SW cache stays consistent
      chrome.runtime.sendMessage({
        type:    'PET_ACTION',
        action:  'SET_ONBOARDED',
        payload: {},
      }).catch(() => {});
    }, 2000);
  }

})();
