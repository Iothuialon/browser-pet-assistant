/**
 * speech-bubble.js — Speech bubble UI component.
 * Controls message display with auto-dismiss and spring animations.
 * @module SpeechBubble
 */
const SpeechBubble = (() => {
  let _bubble      = null;
  let _dismissTimer = null;
  let _hideTimer    = null;

  const DEFAULT_DURATION_MS = 4000;
  // Must match the browser-pet-bubble-out animation duration in pet-renderer.js CSS
  const HIDE_ANIM_MS = 200;

  /**
   * Connects the component to the bubble DOM element rendered by PetRenderer.
   * Must be called after PetRenderer.init().
   * @param {HTMLElement} bubbleEl
   */
  function connect(bubbleEl) {
    _bubble = bubbleEl;
  }

  /**
   * Shows a message in the speech bubble, then auto-dismisses.
   * @param {string} text
   * @param {number} [durationMs]
   */
  function say(text, durationMs = DEFAULT_DURATION_MS) {
    if (!_bubble) return;

    // Calculate duration based on word count — ~4 words/s, min 1.8s, max 8s
    // Use \S+ split to correctly count emoji and punctuation-adjacent tokens (L-8)
    if (durationMs === DEFAULT_DURATION_MS) {
      const words = (text.match(/\S+/g) || []).length;
      durationMs = Math.max(1800, Math.min(8000, words * 250));
    }

    // Cancel any in-flight dismiss
    clearTimeout(_dismissTimer);
    clearTimeout(_hideTimer);
    _bubble.classList.remove('browser-pet__speech-bubble--hiding');

    _bubble.textContent = text;
    // Force reflow so re-triggering the animation on the same element works
    void _bubble.offsetWidth;
    _bubble.classList.add('browser-pet__speech-bubble--visible');

    _dismissTimer = setTimeout(dismiss, durationMs);
  }

  /** Hides the speech bubble with an exit animation. */
  function dismiss() {
    if (!_bubble) return;
    clearTimeout(_dismissTimer);
    clearTimeout(_hideTimer);
    _bubble.classList.remove('browser-pet__speech-bubble--visible');
    _bubble.classList.add('browser-pet__speech-bubble--hiding');
    // Remove hiding class after animation completes so bubble is inert
    _hideTimer = setTimeout(() => {
      if (_bubble) _bubble.classList.remove('browser-pet__speech-bubble--hiding');
    }, HIDE_ANIM_MS);
  }

  return { connect, say, dismiss };
})();
