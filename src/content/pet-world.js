/**
 * PetWorld — World objects: sleeping pod and throwable ball.
 *
 * Sleeping pod:
 *   - Rendered in the bottom-left corner of the viewport.
 *   - When the pet's mood is sleepy/sleeping, the pet walks to the pod and
 *     sleeps inside it.  When the pet wakes (mood changes) it walks back out.
 *
 * Ball:
 *   - Rendered near the pet.
 *   - User can drag-and-release to throw; the pet chases, catches, and returns.
 *   - A plain click also throws (to opposite side from pet).
 *   - Automatic throw every 60–120 s when the pet is idle.
 *
 * Designed for use with PetRenderer (must be loaded first).
 * All world objects are fixed-position elements injected into document.body.
 *
 * @module PetWorld
 */
const PetWorld = (() => {
  // ---------------------------------------------------------------------------
  // Private state
  // ---------------------------------------------------------------------------
  let _podEl          = null;
  let _ballEl         = null;
  let _initialized    = false;
  let _ballInFlight   = false;
  let _ballFlightTimer = null;   // safety-reset timer for M-6
  let _petAtPod       = false;
  let _autoThrowTimer = null;

  // Ball current resting position (tracked so throw is always from correct origin)
  let _ballX = 0;
  let _ballY = 0;

  // Ball drag state
  let _ballDragging   = false;
  let _ballWasDragged = false;  // suppresses synthetic click after a real drag
  let _ballDragOffX   = 0;
  let _ballDragOffY   = 0;
  let _ballDragStartX = 0;      // position at mousedown — used for distance guard
  let _ballDragStartY = 0;
  let _ballLastX      = 0;
  let _ballLastY      = 0;      // H-1 fix: separate Y tracking variable
  let _ballLastT      = 0;

  // Pod geometry — all pod-related Y values derive from this single constant
  // evaluated at init() time (not module parse time) to get correct viewport height
  const POD_X = 20;
  let   _podY = 0;   // set in init() via window.innerHeight

  // ---------------------------------------------------------------------------
  // CSS
  // ---------------------------------------------------------------------------
  const CSS = [
    /* ── sleeping pod ─────────────────────────────────────────────────────── */
    '@keyframes bpw-pod-glow {',
    '  0%,100% { box-shadow: 0 0 8px 2px rgba(147,112,219,0.4); }',
    '  50%     { box-shadow: 0 0 16px 6px rgba(147,112,219,0.7); }',
    '}',
    '.browser-pet-world__pod {',
    '  position: fixed;',
    '  width: 72px;',
    '  height: 40px;',
    '  border-radius: 50% 50% 8px 8px;',
    '  background: linear-gradient(160deg,#2e1a47 0%,#4a2d6f 60%,#7b4fa0 100%);',
    '  border: 2px solid rgba(147,112,219,0.6);',
    '  z-index: 2147483640;',
    '  pointer-events: none;',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  font-size: 18px;',
    '  user-select: none;',
    '  transition: opacity 0.4s ease;',
    '}',
    '.browser-pet-world__pod--active {',
    '  animation: bpw-pod-glow 2s ease-in-out infinite;',
    '}',
    '.browser-pet-world__pod--hidden { opacity: 0; pointer-events: none; }',

    /* ── ball ──────────────────────────────────────────────────────────────── */
    '@keyframes bpw-ball-bounce {',
    '  0%,100% { transform: translateY(0)   scaleY(1);    }',
    '  40%     { transform: translateY(-8px) scaleY(1.05); }',
    '  55%     { transform: translateY(-8px) scaleY(1.05); }',
    '  80%     { transform: translateY(2px)  scaleY(0.92); }',
    '}',
    '@keyframes bpw-ball-spin {',
    '  from { transform: rotate(0deg); }',
    '  to   { transform: rotate(360deg); }',
    '}',
    '.browser-pet-world__ball {',
    '  position: fixed;',
    '  width: 24px;',
    '  height: 24px;',
    '  border-radius: 50%;',
    '  background: radial-gradient(circle at 35% 35%, #ff6b6b, #c0392b);',
    '  border: 2px solid rgba(0,0,0,0.25);',
    '  box-shadow: 2px 2px 4px rgba(0,0,0,0.3);',
    '  z-index: 2147483641;',
    '  cursor: grab;',
    '  user-select: none;',
    '  animation: bpw-ball-bounce 1.0s ease-in-out infinite;',
    '}',
    '.browser-pet-world__ball--flying {',
    '  animation: bpw-ball-spin 0.4s linear infinite;',
    '  cursor: default;',
    '}',
    '.browser-pet-world__ball--dragging {',
    '  cursor: grabbing;',
    '  animation: none;',
    '  box-shadow: 4px 4px 10px rgba(0,0,0,0.4);',
    '}',
    '.browser-pet-world__ball--hidden { opacity: 0; pointer-events: none; }',
  ].join('\n');

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------

  function init() {
    if (_initialized) return;

    // Evaluate pod Y at init time so window.innerHeight is correct
    _podY = window.innerHeight - 64;  // pod sits at bottom; pet walks to _podY - 4

    // Inject stylesheet
    const styleEl = document.createElement('style');
    styleEl.id = 'browserPetWorldStyles';
    styleEl.textContent = CSS;
    (document.head || document.documentElement).appendChild(styleEl);

    // Build sleeping pod — vertically centred on _podY
    _podEl = document.createElement('div');
    _podEl.className = 'browser-pet-world__pod';
    _podEl.setAttribute('aria-hidden', 'true');
    _podEl.textContent = '💤';
    _podEl.style.left = POD_X + 'px';
    _podEl.style.top  = _podY + 'px';
    document.body.appendChild(_podEl);

    // Build ball — starts near center-bottom
    _ballEl = document.createElement('div');
    _ballEl.className = 'browser-pet-world__ball';
    _ballEl.setAttribute('role', 'button');
    _ballEl.setAttribute('aria-label', 'Throw ball to pet');
    _ballX = window.innerWidth  / 2 - 12;
    _ballY = window.innerHeight - 80;
    _ballEl.style.left = _ballX + 'px';
    _ballEl.style.top  = _ballY + 'px';
    _ballEl.addEventListener('mousedown', _onBallMouseDown);
    _ballEl.addEventListener('click',     _onBallClick);
    document.body.appendChild(_ballEl);

    _initialized = true;
  }

  // ---------------------------------------------------------------------------
  // Sleeping pod
  // ---------------------------------------------------------------------------

  /**
   * Returns the coordinate the pet walks to when entering the pod.
   * The pod visual top is at _podY; the pet (64px tall) should sit just above it.
   * @returns {{ x: number, y: number }}
   */
  function getSleepingPodPosition() {
    return {
      x: POD_X + 4,   // slight inset — pet center aligns with pod center
      y: _podY - 4,   // pet bottom sits at pod top
    };
  }

  /**
   * Walks the pet to the sleeping pod, glows it, plays sleeping animation.
   */
  function petGoToSleep() {
    if (!_initialized || _petAtPod) return;
    _petAtPod = true;
    const dest = getSleepingPodPosition();
    _podEl.classList.add('browser-pet-world__pod--active');
    PetRenderer.walkTo(dest.x, dest.y, function () {
      PetRenderer.setAnimation('sleeping');
    });
  }

  /**
   * Wakes the pet — deactivates pod glow, pet walks to center of viewport.
   */
  function petWakeUp() {
    if (!_initialized || !_petAtPod) return;
    _petAtPod = false;
    _podEl.classList.remove('browser-pet-world__pod--active');
    const wakeX = window.innerWidth  / 2 - 32;
    const wakeY = window.innerHeight - 100;
    PetRenderer.walkTo(wakeX, wakeY);
  }

  // ---------------------------------------------------------------------------
  // Ball — drag-to-throw
  // ---------------------------------------------------------------------------

  function _onBallMouseDown(e) {
    if (e.button !== 0 || _ballInFlight) return;
    e.preventDefault();
    e.stopPropagation();

    _ballDragging   = true;
    _ballWasDragged = false;
    _ballDragOffX   = e.clientX - _ballX;
    _ballDragOffY   = e.clientY - _ballY;
    _ballDragStartX = _ballX;
    _ballDragStartY = _ballY;
    _ballLastX      = e.clientX;
    _ballLastY      = e.clientY;   // H-1 fix: use dedicated Y variable
    _ballLastT      = Date.now();

    _ballEl.style.transition = 'none';
    _ballEl.classList.remove('browser-pet-world__ball--flying');
    _ballEl.classList.add('browser-pet-world__ball--dragging');

    document.addEventListener('mousemove', _onBallMouseMove);
    document.addEventListener('mouseup',   _onBallMouseUp);
  }

  function _onBallMouseMove(e) {
    if (!_ballDragging) return;
    const now = Date.now();
    const dt  = now - _ballLastT || 1;

    // Track velocity for potential future physics; both axes now correct
    _ballLastX = e.clientX;
    _ballLastY = e.clientY;   // H-1 fix
    _ballLastT = now;

    _ballX = e.clientX - _ballDragOffX;
    _ballY = e.clientY - _ballDragOffY;

    // Mark as a real drag once moved more than 8px from start
    if (!_ballWasDragged &&
        (Math.abs(_ballX - _ballDragStartX) > 8 ||
         Math.abs(_ballY - _ballDragStartY) > 8)) {
      _ballWasDragged = true;
    }

    _ballEl.style.left = _ballX + 'px';
    _ballEl.style.top  = _ballY + 'px';
  }

  function _onBallMouseUp(e) {
    if (!_ballDragging) return;
    _ballDragging = false;
    document.removeEventListener('mousemove', _onBallMouseMove);
    document.removeEventListener('mouseup',   _onBallMouseUp);

    _ballEl.classList.remove('browser-pet-world__ball--dragging');
    _ballEl.style.transition = '';

    // H-2 fix: only throw if the ball was moved at least 20px from its start position
    const dist = Math.hypot(_ballX - _ballDragStartX, _ballY - _ballDragStartY);
    if (!_ballWasDragged || dist < 20) {
      // Snap back to start — treat as a click, not a throw
      _ballX = _ballDragStartX;
      _ballY = _ballDragStartY;
      _ballEl.style.left = _ballX + 'px';
      _ballEl.style.top  = _ballY + 'px';
      return;  // browser will fire 'click' event next
    }

    // Suppress the synthetic click that follows mouseup
    _ballWasDragged = true;
    throwBall(_ballX, _ballY);
  }

  function _onBallClick(e) {
    if (_ballWasDragged) { _ballWasDragged = false; return; }  // drag already handled it
    e.stopPropagation();
    if (_ballInFlight) return;

    // Click throw: opposite side from pet, random Y
    let petX = window.innerWidth / 2;
    const pos = PetRenderer.getPosition();
    if (pos && pos.x !== null) petX = pos.x;

    const throwX = petX > window.innerWidth / 2
      ? 40  + Math.random() * (window.innerWidth  * 0.3)
      : window.innerWidth * 0.6 + Math.random() * (window.innerWidth * 0.3);
    const throwY = 60 + Math.random() * (window.innerHeight - 160);
    throwBall(throwX, throwY);
  }

  /**
   * Throws the ball to (targetX, targetY) and makes the pet chase + return it.
   * @param {number} targetX
   * @param {number} targetY
   */
  function throwBall(targetX, targetY) {
    if (!_initialized || _ballInFlight) return;
    _ballInFlight = true;

    // Clamp inside viewport
    targetX = Math.max(12, Math.min(targetX, window.innerWidth  - 36));
    targetY = Math.max(12, Math.min(targetY, window.innerHeight - 36));

    // M-6: safety-reset — if the whole chase sequence takes longer than 30s, unlock the ball
    clearTimeout(_ballFlightTimer);
    _ballFlightTimer = setTimeout(function () {
      _ballInFlight = false;
      if (_ballEl) {
        _ballEl.classList.remove('browser-pet-world__ball--flying');
        _ballEl.style.transition = '';
      }
    }, 30000);

    // Fly ball to target
    _ballEl.classList.add('browser-pet-world__ball--flying');
    _ballEl.classList.remove('browser-pet-world__ball--hidden');
    _ballEl.style.transition = 'left 0.5s cubic-bezier(0.25,0.46,0.45,0.94), top 0.5s cubic-bezier(0.25,0.46,0.45,0.94)';
    _ballEl.style.left = targetX + 'px';
    _ballEl.style.top  = targetY + 'px';
    _ballX = targetX;
    _ballY = targetY;

    // Pet chases ball
    PetRenderer.setAnimation('excited');
    const arrivalMs = PetRenderer.walkTo(targetX - 20, targetY - 20, function () {
      PetRenderer.setAnimation('excited');
      _ballEl.classList.remove('browser-pet-world__ball--flying');

      setTimeout(function () {
        // Return ball to center-bottom with random jitter
        const homeX = window.innerWidth  / 2 - 12 + (Math.random() - 0.5) * 120;
        const homeY = window.innerHeight - 80;
        _ballEl.style.transition = 'left 0.8s cubic-bezier(0.25,0.46,0.45,0.94), top 0.8s cubic-bezier(0.25,0.46,0.45,0.94)';
        _ballEl.style.left = homeX + 'px';
        _ballEl.style.top  = homeY + 'px';
        _ballX = homeX;
        _ballY = homeY;

        PetRenderer.walkTo(homeX + 20, homeY - 20, function () {
          clearTimeout(_ballFlightTimer);
          _ballInFlight = false;
          PetRenderer.setAnimation('idle');
          _scheduleAutoThrow();
        });
      }, 600);
    });

    if (arrivalMs === 0) {
      clearTimeout(_ballFlightTimer);
      _ballInFlight = false;
    }
  }

  /**
   * Schedules an automatic ball throw when the pet is idle and not at the pod.
   */
  function _scheduleAutoThrow() {
    clearTimeout(_autoThrowTimer);
    const delay = 60000 + Math.random() * 60000;
    _autoThrowTimer = setTimeout(function () {
      const anim = PetRenderer.getCurrentAnimation();
      if (anim === 'idle' && !_ballInFlight && !_petAtPod) {
        const throwX = 60 + Math.random() * (window.innerWidth  - 180);
        const throwY = 60 + Math.random() * (window.innerHeight - 200);
        throwBall(throwX, throwY);
      } else {
        _scheduleAutoThrow();
      }
    }, delay);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------
  return {
    init:                   init,
    petGoToSleep:           petGoToSleep,
    petWakeUp:              petWakeUp,
    throwBall:              throwBall,
    getSleepingPodPosition: getSleepingPodPosition,
  };
})();
