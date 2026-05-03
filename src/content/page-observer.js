/**
 * page-observer.js — Tracks user activity on the page.
 * Emits activity metrics used by the mood engine.
 * All observers are disconnected when the tab is hidden.
 * @module PageObserver
 */
const PageObserver = (() => {
  const DEBOUNCE_MS            = 150;
  const IDLE_CHECK_INTERVAL_MS = 30_000;   // check every 30s
  const BORED_THRESHOLD_MS     = 2 * 60 * 1000;
  const IDLE_THRESHOLD_MS      = 5 * 60 * 1000;
  const SCROLL_EXCITED_PX_S    = 800;

  let _lastActivityTime  = Date.now();
  let _lastScrollY       = 0;
  let _lastScrollTime    = 0;
  let _idleCheckTimer    = null;
  let _initialized       = false;

  // Personality-scaled thresholds (set during init)
  let _excitedSpeedPxS  = SCROLL_EXCITED_PX_S;
  let _boredThresholdMs = BORED_THRESHOLD_MS;
  let _idleThresholdMs  = IDLE_THRESHOLD_MS;

  // Callback set by content.js
  let _onActivity = null;

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------

  const _handleScroll = debounce(function () {
    const now      = Date.now();
    const prevY    = _lastScrollY;
    const prevTime = _lastScrollTime;

    // Capture current values before updating state
    const dy    = Math.abs(window.scrollY - prevY);
    const dt    = (now - prevTime) / 1000 || 0.001;
    const speed = dy / dt;  // px/s

    _lastScrollY    = window.scrollY;
    _lastScrollTime = now;
    _lastActivityTime = now;

    if (speed > _excitedSpeedPxS) {
      _onActivity?.('rapid_scrolling');
    } else {
      _onActivity?.('active');
    }
  }, DEBOUNCE_MS);

  const _handleClick = debounce(function () {
    _lastActivityTime = Date.now();
    _onActivity?.('active');
  }, DEBOUNCE_MS);

  const _handleMousemove = debounce(function () {
    _lastActivityTime = Date.now();
  }, DEBOUNCE_MS);

  const _handleKeydown = debounce(function () {
    _lastActivityTime = Date.now();
    _onActivity?.('active');
  }, DEBOUNCE_MS);

  function _checkIdle() {
    const idle = Date.now() - _lastActivityTime;
    if (idle >= _idleThresholdMs) {
      _onActivity?.('idle_long');
    } else if (idle >= _boredThresholdMs) {
      _onActivity?.('idle_medium');
    }
  }

  // ---------------------------------------------------------------------------
  // Visibility API — disconnect observers when tab is hidden
  // ---------------------------------------------------------------------------
  function _handleVisibilityChange() {
    if (document.hidden) {
      _stopListeners();
    } else {
      _startListeners();
      _lastActivityTime = Date.now(); // reset idle on tab focus
    }
  }

  function _startListeners() {
    document.addEventListener('scroll',    _handleScroll,    { passive: true });
    document.addEventListener('click',     _handleClick);
    document.addEventListener('mousemove', _handleMousemove, { passive: true });
    document.addEventListener('keydown',   _handleKeydown);
    // Clear any existing timer before creating a new one to prevent interval accumulation
    clearInterval(_idleCheckTimer);
    _idleCheckTimer = setInterval(_checkIdle, IDLE_CHECK_INTERVAL_MS);
  }

  function _stopListeners() {
    document.removeEventListener('scroll',    _handleScroll);
    document.removeEventListener('click',     _handleClick);
    document.removeEventListener('mousemove', _handleMousemove);
    document.removeEventListener('keydown',   _handleKeydown);
    clearInterval(_idleCheckTimer);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Starts observing user activity.
   * @param {Function} onActivity - Callback receiving a trigger string.
   * @param {Object} [options] - Optional personality thresholds.
   * @param {number} [options.excitedThreshold=1] - Multiplier for excited scroll speed (higher = harder to excite).
   * @param {number} [options.idleMultiplier=1]   - Multiplier for idle/bored thresholds (higher = more patient).
   */
  function init(onActivity, options) {
    if (_initialized) return;
    _onActivity = onActivity;

    // Capture baseline at actual init time, not at script-parse time
    _lastScrollY    = window.scrollY;
    _lastScrollTime = Date.now();
    _lastActivityTime = Date.now();

    const excitedMult = (options && options.excitedThreshold) ? options.excitedThreshold : 1;
    const idleMult    = (options && options.idleMultiplier)   ? options.idleMultiplier   : 1;

    // Override module-level thresholds with personality-scaled values
    _excitedSpeedPxS   = SCROLL_EXCITED_PX_S * excitedMult;
    _boredThresholdMs  = BORED_THRESHOLD_MS  * idleMult;
    _idleThresholdMs   = IDLE_THRESHOLD_MS   * idleMult;

    _startListeners();
    document.addEventListener('visibilitychange', _handleVisibilityChange);
    _initialized = true;
  }

  function destroy() {
    _stopListeners();
    document.removeEventListener('visibilitychange', _handleVisibilityChange);
    _initialized = false;
  }

  return { init, destroy };
})();
