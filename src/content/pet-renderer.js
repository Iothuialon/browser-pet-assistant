/**
 * pet-renderer.js - Pet sprite rendering, Shadow DOM injection, and drag handling.
 * @module PetRenderer
 *
 * NOTE: This file intentionally avoids ALL template literals to prevent
 * Chrome content script SyntaxErrors caused by nested backtick expressions.
 */
/* jshint esversion: 6 */
const PetRenderer = (function () {
  'use strict';

  var _host        = null;
  var _shadow      = null;
  var _container   = null;
  var _sprite      = null;
  var _bubble      = null;
  var _initialized = false;
  var _currentPetId = null;

  // Drag state
  var _dragging    = false;
  var _dragOffsetX = 0;
  var _dragOffsetY = 0;

  // Position
  var _posX = null;
  var _posY = null;

  // Walk state
  var _walkTimer = null;
  var _isWalking = false;

  // ---------------------------------------------------------------------------
  // Sprite URL helpers - NO template literals, uses string concatenation only
  // ---------------------------------------------------------------------------

  function _getBase(petId) {
    return chrome.runtime.getURL('assets/sprites/' + petId + '/');
  }

  function _setSpriteVars(petId) {
    var base = _getBase(petId);
    _host.style.setProperty('--sprite-idle',    'url("' + base + 'idle.png")');
    _host.style.setProperty('--sprite-walk',    'url("' + base + 'walk.png")');
    _host.style.setProperty('--sprite-sleep',   'url("' + base + 'sleep.png")');
    _host.style.setProperty('--sprite-excited', 'url("' + base + 'excited.png")');
    _host.style.setProperty('--sprite-curious', 'url("' + base + 'curious.png")');
  }

  // ---------------------------------------------------------------------------
  // CSS - plain string, no interpolation
  // ---------------------------------------------------------------------------

  var CSS = [
    /* ── design tokens ─────────────────────────────────────────────────── */
    ':host, .browser-pet {',
    '  --pet-size: 64px;',
    '  --pet-z-index: 2147483647;',
    '  --pet-margin: 20px;',
    '  --pet-idle-duration: 1.4s;',
    '  --pet-walk-duration: 0.35s;',
    '  --pet-sleep-duration: 3s;',
    '  --pet-excited-duration: 0.25s;',
    '  --pet-curious-duration: 1.8s;',
    /* speech bubble */
    '  --bubble-bg: #ffffff;',
    '  --bubble-border: #4a4a6a;',
    '  --bubble-text: #1a1a2e;',
    '  --bubble-radius: 12px;',
    '  --bubble-font-size: 12px;',
    '  --bubble-padding: 8px 12px;',
    '  --bubble-max-width: 210px;',
    '  --bubble-shadow: 0 4px 16px rgba(0,0,0,0.18), 0 1px 4px rgba(0,0,0,0.10);',
    '  --bubble-transition-in:  0.28s cubic-bezier(0.34, 1.56, 0.64, 1);',
    '  --bubble-transition-out: 0.18s ease-in;',
    '}',
    /* dark-mode speech bubble overrides */
    '@media (prefers-color-scheme: dark) {',
    '  :host, .browser-pet {',
    '    --bubble-bg: #2a2a3e;',
    '    --bubble-border: #7c5cbf;',
    '    --bubble-text: #e0e0f0;',
    '    --bubble-shadow: 0 4px 16px rgba(0,0,0,0.5), 0 1px 4px rgba(0,0,0,0.3);',
    '  }',
    '}',
    /* ── host shell ─────────────────────────────────────────────────────── */
    ':host {',
    '  display: block;',
    '  position: fixed;',
    '  bottom: var(--pet-margin);',
    '  right: var(--pet-margin);',
    '  width: var(--pet-size);',
    '  z-index: var(--pet-z-index);',
    '  pointer-events: none;',
    '  user-select: none;',
    '}',
    '.browser-pet {',
    '  position: relative;',
    '  width: var(--pet-size);',
    '  height: var(--pet-size);',
    '  display: flex;',
    '  flex-direction: column;',
    '  align-items: center;',
    '  pointer-events: auto;',
    '  cursor: grab;',
    /* smooth landing after drag-release */
    '  transition: transform 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);',
    '}',
    '.browser-pet:active { cursor: grabbing; }',
    /* ── sprite base ────────────────────────────────────────────────────── */
    '.browser-pet__sprite {',
    '  display: block;',
    '  width: 64px;',
    '  height: 64px;',
    '  image-rendering: pixelated;',
    '  image-rendering: crisp-edges;',
    '  background-repeat: no-repeat;',
    '  background-color: transparent;',
    '  background-position: 0 0;',
    '  transition: filter 0.2s ease;',
    '}',
    /* ── sprite-sheet scrollers ─────────────────────────────────────────── */
    '@keyframes browser-pet-sprite-4 {',
    '  from { background-position: 0 0; }',
    '  to   { background-position: -256px 0; }',
    '}',
    '@keyframes browser-pet-sprite-3 {',
    '  from { background-position: 0 0; }',
    '  to   { background-position: -192px 0; }',
    '}',
    '@keyframes browser-pet-sprite-2 {',
    '  from { background-position: 0 0; }',
    '  to   { background-position: -128px 0; }',
    '}',
    /* ── motion keyframes ───────────────────────────────────────────────── */
    /* idle: gentle float with subtle squash on landing */
    '@keyframes browser-pet-idle-bob {',
    '  0%   { transform: translateY(0)   scaleY(1);    }',
    '  40%  { transform: translateY(-6px) scaleY(1.04); }',
    '  55%  { transform: translateY(-6px) scaleY(1.04); }',
    '  80%  { transform: translateY(1px)  scaleY(0.96); }',
    '  100% { transform: translateY(0)   scaleY(1);    }',
    '}',
    /* sleep: slow belly-breathing with micro head-drop */
    '@keyframes browser-pet-sleep-breathe {',
    '  0%   { transform: scaleY(1)    translateY(0);   }',
    '  30%  { transform: scaleY(1.04) translateY(-1px); }',
    '  60%  { transform: scaleY(0.94) translateY(2px);  }',
    '  100% { transform: scaleY(1)    translateY(0);   }',
    '}',
    /* excited: full-body bounce + rapid wiggle */
    '@keyframes browser-pet-excited-bounce {',
    '  0%   { transform: translateY(0)    rotate(0deg)   scale(1);    }',
    '  20%  { transform: translateY(-10px) rotate(-5deg)  scale(1.08); }',
    '  35%  { transform: translateY(-10px) rotate(5deg)   scale(1.08); }',
    '  50%  { transform: translateY(2px)   rotate(-2deg)  scale(0.96); }',
    '  65%  { transform: translateY(-6px)  rotate(3deg)   scale(1.04); }',
    '  80%  { transform: translateY(1px)   rotate(-1deg)  scale(0.98); }',
    '  100% { transform: translateY(0)    rotate(0deg)   scale(1);    }',
    '}',
    /* curious: slow head-tilt hold then snap back */
    '@keyframes browser-pet-curious-tilt {',
    '  0%   { transform: rotate(0deg)   translateY(0);    }',
    '  15%  { transform: rotate(-10deg) translateY(-2px); }',
    '  55%  { transform: rotate(-10deg) translateY(-2px); }',
    '  70%  { transform: rotate(2deg)   translateY(0);    }',
    '  100% { transform: rotate(0deg)   translateY(0);    }',
    '}',
    /* bored: slow droopy sag — head drops, slight slouch, long hold */
    '@keyframes browser-pet-bored-droop {',
    '  0%   { transform: translateY(0)  rotate(0deg)  scaleY(1);    }',
    '  20%  { transform: translateY(3px) rotate(-4deg) scaleY(0.96); }',
    '  50%  { transform: translateY(4px) rotate(-6deg) scaleY(0.94); }',
    '  70%  { transform: translateY(4px) rotate(-6deg) scaleY(0.94); }',
    '  88%  { transform: translateY(1px) rotate(-2deg) scaleY(0.98); }',
    '  100% { transform: translateY(0)  rotate(0deg)  scaleY(1);    }',
    '}',
    /* concerned: anxious micro-pacing side-to-side with nervous twist */
    '@keyframes browser-pet-concerned-pace {',
    '  0%   { transform: translateX(0)   rotate(0deg);  }',
    '  15%  { transform: translateX(-5px) rotate(-3deg); }',
    '  30%  { transform: translateX(0)   rotate(0deg);  }',
    '  45%  { transform: translateX(5px)  rotate(3deg);  }',
    '  60%  { transform: translateX(0)   rotate(0deg);  }',
    '  75%  { transform: translateX(-3px) rotate(-2deg); }',
    '  88%  { transform: translateX(0)   rotate(0deg);  }',
    '  100% { transform: translateX(0)   rotate(0deg);  }',
    '}',
    /* drag-lift: float up and enlarge */
    '@keyframes browser-pet-lift {',
    '  from { transform: scale(1)    translateY(0);   }',
    '  to   { transform: scale(1.15) translateY(-8px); }',
    '}',
    /* landing squash: quick squash then bounce to normal */
    '@keyframes browser-pet-land {',
    '  0%   { transform: scaleX(1.2) scaleY(0.8); }',
    '  50%  { transform: scaleX(0.9) scaleY(1.1); }',
    '  75%  { transform: scaleX(1.03) scaleY(0.98); }',
    '  100% { transform: scaleX(1) scaleY(1); }',
    '}',
    /* speech bubble pop-in: overshoot spring */
    '@keyframes browser-pet-bubble-in {',
    '  0%   { opacity: 0; transform: translateX(-50%) translateY(10px) scale(0.7); }',
    '  60%  { opacity: 1; transform: translateX(-50%) translateY(-3px)  scale(1.05); }',
    '  80%  { opacity: 1; transform: translateX(-50%) translateY(1px)  scale(0.98); }',
    '  100% { opacity: 1; transform: translateX(-50%) translateY(0)    scale(1);    }',
    '}',
    '@keyframes browser-pet-bubble-out {',
    '  0%   { opacity: 1; transform: translateX(-50%) translateY(0)   scale(1);   }',
    '  100% { opacity: 0; transform: translateX(-50%) translateY(8px) scale(0.85); }',
    '}',
    /* ── animation state classes ────────────────────────────────────────── */
    '.browser-pet__sprite--idle {',
    '  background-image: var(--sprite-idle);',
    '  animation:',
    '    browser-pet-sprite-4 var(--pet-idle-duration) steps(4) infinite,',
    '    browser-pet-idle-bob  var(--pet-idle-duration) ease-in-out infinite;',
    '}',
    '.browser-pet__sprite--walking {',
    '  background-image: var(--sprite-walk);',
    '  animation: browser-pet-sprite-4 var(--pet-walk-duration) steps(4) infinite;',
    '}',
    '.browser-pet__sprite--sleeping {',
    '  background-image: var(--sprite-sleep);',
    '  animation:',
    '    browser-pet-sprite-2 var(--pet-sleep-duration) steps(2) infinite,',
    '    browser-pet-sleep-breathe var(--pet-sleep-duration) ease-in-out infinite;',
    '}',
    '.browser-pet__sprite--excited {',
    '  background-image: var(--sprite-excited);',
    '  animation:',
    '    browser-pet-sprite-4 var(--pet-excited-duration) steps(4) infinite,',
    '    browser-pet-excited-bounce var(--pet-excited-duration) ease-in-out infinite;',
    '}',
    '.browser-pet__sprite--curious {',
    '  background-image: var(--sprite-curious);',
    '  animation:',
    '    browser-pet-sprite-4 var(--pet-curious-duration) steps(4) infinite,',
    '    browser-pet-curious-tilt var(--pet-curious-duration) ease-in-out infinite;',
    '}',
    '.browser-pet__sprite--bored {',
    '  background-image: var(--sprite-idle);',
    '  animation:',
    '    browser-pet-sprite-4 2.8s steps(4) infinite,',
    '    browser-pet-bored-droop 3.2s ease-in-out infinite;',
    '}',
    '.browser-pet__sprite--concerned {',
    '  background-image: var(--sprite-idle);',
    '  animation:',
    '    browser-pet-sprite-4 1.0s steps(4) infinite,',
    '    browser-pet-concerned-pace 1.4s ease-in-out infinite;',
    '}',
    /* flip for leftward walks — composited separately so it stacks safely */
    '.browser-pet__sprite--flip { transform: scaleX(-1); }',
    /* landing squash class toggled by JS */
    '.browser-pet--landing .browser-pet__sprite {',
    '  animation: browser-pet-land 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) both;',
    '}',
    /* ── drag states ────────────────────────────────────────────────────── */
    '.browser-pet--dragging {',
    '  transition: none;',   /* disable position transition during drag */
    '}',
    '.browser-pet--dragging .browser-pet__sprite {',
    '  animation: browser-pet-lift 0.2s ease-out forwards;',
    '  filter:',
    '    drop-shadow(0 8px 16px rgba(0,0,0,0.35))',
    '    drop-shadow(0 2px 4px rgba(0,0,0,0.20));',
    '}',
    /* ── speech bubble ──────────────────────────────────────────────────── */
    '.browser-pet__speech-bubble {',
    '  position: absolute;',
    '  bottom: calc(var(--pet-size) + 10px);',
    '  left: 50%;',
    '  transform: translateX(-50%) translateY(10px) scale(0.7);',
    '  background: var(--bubble-bg);',
    '  border: 2px solid var(--bubble-border);',
    '  border-radius: var(--bubble-radius);',
    '  padding: var(--bubble-padding);',
    '  font-family: "Segoe UI", system-ui, sans-serif;',
    '  font-size: var(--bubble-font-size);',
    '  line-height: 1.45;',
    '  color: var(--bubble-text);',
    '  width: max-content;',
    '  max-width: var(--bubble-max-width);',
    '  white-space: normal;',
    '  box-shadow: var(--bubble-shadow);',
    '  pointer-events: none;',
    '  opacity: 0;',
    '  transform-origin: bottom center;',
    '  z-index: 1;',
    '}',
    /* tail: outer border stroke */
    '.browser-pet__speech-bubble::after {',
    '  content: "";',
    '  position: absolute;',
    '  bottom: -11px;',
    '  left: 50%;',
    '  transform: translateX(-50%);',
    '  border-width: 9px 7px 0;',
    '  border-style: solid;',
    '  border-color: var(--bubble-border) transparent transparent;',
    '  filter: drop-shadow(0 2px 2px rgba(0,0,0,0.12));',
    '}',
    /* tail: inner fill */
    '.browser-pet__speech-bubble::before {',
    '  content: "";',
    '  position: absolute;',
    '  bottom: -8px;',
    '  left: 50%;',
    '  transform: translateX(-50%);',
    '  border-width: 7px 5px 0;',
    '  border-style: solid;',
    '  border-color: var(--bubble-bg) transparent transparent;',
    '  z-index: 1;',
    '}',
    '.browser-pet__speech-bubble--visible {',
    '  animation: browser-pet-bubble-in 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;',
    '}',
    '.browser-pet__speech-bubble--hiding {',
    '  animation: browser-pet-bubble-out 0.2s ease-in forwards;',
    '}',
    /* ── misc ───────────────────────────────────────────────────────────── */
    '.browser-pet--hidden { display: none; }',
  ].join('\n');

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------

  function init(state) {
    if (_initialized) return;

    _host   = document.createElement('div');
    _host.id = 'browserPetHost';
    _shadow = _host.attachShadow({ mode: 'open' });

    _currentPetId = (state && state.petId) ? state.petId : 'sparky';

    var styleEl = document.createElement('style');
    styleEl.textContent = CSS;
    _shadow.appendChild(styleEl);

    // Apply host styles directly (bypasses :host CSS which is unreliable on 3rd-party pages)
    _host.style.position      = 'fixed';
    _host.style.bottom        = '20px';
    _host.style.right         = '20px';
    _host.style.width         = '64px';
    _host.style.height        = '64px';
    _host.style.zIndex        = '2147483647';
    _host.style.pointerEvents = 'none';
    _host.style.userSelect    = 'none';
    _host.style.display       = 'block';

    // Set sprite image URLs as CSS custom properties
    _setSpriteVars(_currentPetId);

    // Build shadow DOM
    _container = document.createElement('div');
    _container.className = 'browser-pet';

    _sprite = document.createElement('div');
    _sprite.className = 'browser-pet__sprite';

    _bubble = document.createElement('div');
    _bubble.className = 'browser-pet__speech-bubble';
    _bubble.setAttribute('role', 'status');
    _bubble.setAttribute('aria-live', 'polite');

    _container.appendChild(_bubble);
    _container.appendChild(_sprite);
    _shadow.appendChild(_container);

    // Guard: document.body may be null on edge cases (e.g. XML documents, about:blank)
    if (!document.body) {
      console.warn('[BrowserPet] document.body not available — pet not injected.');
      // Reset partial state so a retry attempt starts clean
      _host   = null;
      _shadow = null;
      return;
    }
    document.body.appendChild(_host);

    _applyPosition(state.position);

    if (_posX === null || _posY === null) {
      setTimeout(function () {
        var rect = _host.getBoundingClientRect();
        _posX = rect.left;
        _posY = rect.top;
      }, 50);
    }

    setAnimation((state && state.animation) ? state.animation : 'idle');

    if (state && state.visible === false) hide();

    _setupDrag();
    _container.addEventListener('mouseenter', _onMouseEnter);
    _container.addEventListener('mouseleave', _onMouseLeave);
    _container.addEventListener('click',      _onContainerClick);
    _scheduleRandomWalk();

    _initialized = true;
  }

  // ---------------------------------------------------------------------------
  // Animation
  // ---------------------------------------------------------------------------

  function setAnimation(animation) {
    if (!_sprite) return;
    // M-5: preserve the --flip class so direction isn't wiped mid-walk
    var hasFlip = _sprite.classList.contains('browser-pet__sprite--flip');
    _sprite.className = 'browser-pet__sprite';
    _sprite.classList.add('browser-pet__sprite--' + animation);
    if (hasFlip && _isWalking) {
      _sprite.classList.add('browser-pet__sprite--flip');
    }
  }

  // ---------------------------------------------------------------------------
  // Visibility
  // ---------------------------------------------------------------------------

  function show() {
    if (_host) _host.style.display = 'block';
    if (_container) _container.classList.remove('browser-pet--hidden');
  }

  function hide() {
    if (_host) _host.style.display = 'none';
    if (_container) _container.classList.add('browser-pet--hidden');
  }

  function toggleVisibility(visible) {
    if (visible) { show(); } else { hide(); }
  }

  // ---------------------------------------------------------------------------
  // State updates
  // ---------------------------------------------------------------------------

  function applyState(state) {
    if (!_initialized) return;
    if (state.petId && state.petId !== _currentPetId) {
      _currentPetId = state.petId;
      _setSpriteVars(_currentPetId);
    }
    setAnimation(state.animation ? state.animation : 'idle');
    toggleVisibility(state.visible !== false);
  }

  // ---------------------------------------------------------------------------
  // Position helpers (used by PetWorld)
  // ---------------------------------------------------------------------------

  function getPosition() {
    if (_posX === null && _host) {
      var r = _host.getBoundingClientRect();
      return { x: r.left, y: r.top };
    }
    return { x: _posX, y: _posY };
  }

  /**
   * Walks the pet to an exact pixel coordinate, then fires an optional callback.
   * Returns the walk duration in ms so callers can chain.
   * @param {number} targetX
   * @param {number} targetY
   * @param {Function} [onArrival]
   * @returns {number} durationMs
   */
  function walkTo(targetX, targetY, onArrival) {
    if (!_initialized) return 0;
    // If position was never resolved yet, read it live from the DOM
    if (_posX === null || _posY === null) {
      if (!_host) return 0;
      var liveRect = _host.getBoundingClientRect();
      _posX = liveRect.left;
      _posY = liveRect.top;
      // Switch from right/bottom anchoring to left/top so CSS transition works
      _host.style.right  = 'auto';
      _host.style.bottom = 'auto';
      _host.style.left   = _posX + 'px';
      _host.style.top    = _posY + 'px';
    }
    _cancelWalk();
    _isWalking = true;

    var maxX = window.innerWidth  - 64;
    var maxY = window.innerHeight - 64;
    targetX = Math.max(0, Math.min(targetX, maxX));
    targetY = Math.max(0, Math.min(targetY, maxY));

    var dist        = Math.hypot(targetX - _posX, targetY - _posY);
    var durationSec = Math.max(0.4, dist / 130);  // slightly faster than random walks

    setAnimation('walking');
    _host.style.willChange = 'left, top';
    if (targetX < _posX) {
      _sprite.classList.add('browser-pet__sprite--flip');
    } else {
      _sprite.classList.remove('browser-pet__sprite--flip');
    }

    _host.style.transition = 'left ' + durationSec + 's cubic-bezier(0.45, 0, 0.55, 1), top ' + durationSec + 's cubic-bezier(0.45, 0, 0.55, 1)';
    _host.style.left = targetX + 'px';
    _host.style.top  = targetY + 'px';
    _posX = targetX;
    _posY = targetY;

    _walkTimer = setTimeout(function () {
      _isWalking = false;
      _host.style.willChange = 'auto';
      _host.style.transition = 'none';
      _sprite.classList.remove('browser-pet__sprite--flip');
      setAnimation('idle');
      _container.classList.add('browser-pet--landing');
      setTimeout(function () {
        if (_container) _container.classList.remove('browser-pet--landing');
      }, 400);
      _savePosition();
      if (typeof onArrival === 'function') onArrival();
    }, durationSec * 1000);

    return durationSec * 1000;
  }

  // ---------------------------------------------------------------------------
  // Position & Drag
  // ---------------------------------------------------------------------------

  function _applyPosition(position) {
    if (position && position.x != null && position.y != null) {
      _posX = position.x;
      _posY = position.y;
      _host.style.right  = 'auto';
      _host.style.bottom = 'auto';
      _host.style.left   = _posX + 'px';
      _host.style.top    = _posY + 'px';
    }
  }

  function _setupDrag() {
    _container.addEventListener('mousedown', _onDragStart);
    _container.addEventListener('touchstart', _onTouchStart, { passive: true });
  }

  function _onDragStart(e) {
    if (e.button !== 0) return;
    _cancelWalk();
    _dragging = true;
    var rect = _host.getBoundingClientRect();
    _dragOffsetX = e.clientX - rect.left;
    _dragOffsetY = e.clientY - rect.top;
    _container.classList.add('browser-pet--dragging');
    document.addEventListener('mousemove', _onDragMove);
    document.addEventListener('mouseup', _onDragEnd);
    e.preventDefault();
  }

  function _onDragMove(e) {
    if (!_dragging) return;
    _moveTo(e.clientX - _dragOffsetX, e.clientY - _dragOffsetY);
  }

  function _onDragEnd() {
    _dragging = false;
    _container.classList.remove('browser-pet--dragging');
    document.removeEventListener('mousemove', _onDragMove);
    document.removeEventListener('mouseup', _onDragEnd);
    // Landing squash on release
    _container.classList.add('browser-pet--landing');
    setTimeout(function () {
      if (_container) _container.classList.remove('browser-pet--landing');
    }, 400);
    _savePosition();
    _scheduleRandomWalk();
  }

  function _onTouchStart(e) {
    var touch = e.touches[0];
    var rect  = _host.getBoundingClientRect();
    _cancelWalk();
    _dragOffsetX = touch.clientX - rect.left;
    _dragOffsetY = touch.clientY - rect.top;
    _dragging = true;
    document.addEventListener('touchmove', _onTouchMove, { passive: false });
    document.addEventListener('touchend', _onTouchEnd);
  }

  function _onTouchMove(e) {
    if (!_dragging) return;
    e.preventDefault();
    var touch = e.touches[0];
    _moveTo(touch.clientX - _dragOffsetX, touch.clientY - _dragOffsetY);
  }

  function _onTouchEnd() {
    _dragging = false;
    document.removeEventListener('touchmove', _onTouchMove);
    document.removeEventListener('touchend', _onTouchEnd);
    // Landing squash on release
    _container.classList.add('browser-pet--landing');
    setTimeout(function () {
      if (_container) _container.classList.remove('browser-pet--landing');
    }, 400);
    _savePosition();
    _scheduleRandomWalk();
  }

  function _moveTo(x, y) {
    var maxX = window.innerWidth  - 64;
    var maxY = window.innerHeight - 64;
    _posX = Math.max(0, Math.min(x, maxX));
    _posY = Math.max(0, Math.min(y, maxY));
    _host.style.left   = _posX + 'px';
    _host.style.top    = _posY + 'px';
    _host.style.right  = 'auto';
    _host.style.bottom = 'auto';
  }

  function _savePosition() {
    try {
      chrome.runtime.sendMessage({
        type: 'PET_ACTION',
        action: 'UPDATE_POSITION',
        payload: { position: { x: _posX, y: _posY } },
      });
    } catch (e) { /* tab may be navigating */ }
  }

  // ---------------------------------------------------------------------------
  // Autonomous Walking
  // ---------------------------------------------------------------------------

  function _scheduleRandomWalk() {
    if (_walkTimer) clearTimeout(_walkTimer);
    var nextWalk = 10000 + Math.random() * 20000;
    _walkTimer = setTimeout(_performWalk, nextWalk);
  }

  function _performWalk() {
    if (_dragging) { _scheduleRandomWalk(); return; }
    // Resolve position lazily if not yet set
    if (_posX === null || _posY === null) {
      if (_host) {
        var r = _host.getBoundingClientRect();
        _posX = r.left; _posY = r.top;
        _host.style.right  = 'auto';
        _host.style.bottom = 'auto';
        _host.style.left   = _posX + 'px';
        _host.style.top    = _posY + 'px';
      } else { _scheduleRandomWalk(); return; }
    }
    _isWalking = true;

    var maxX     = window.innerWidth  - 64;
    var maxY     = window.innerHeight - 64;
    var angle    = Math.random() * Math.PI * 2;
    var distance = 100 + Math.random() * 200;

    var targetX = Math.max(0, Math.min(_posX + Math.cos(angle) * distance, maxX));
    var targetY = Math.max(0, Math.min(_posY + Math.sin(angle) * distance, maxY));

    var dist        = Math.hypot(targetX - _posX, targetY - _posY);
    var durationSec = dist / 100;

    setAnimation('walking');
    _host.style.willChange = 'left, top';  // hint compositor during walk
    if (targetX < _posX) {
      _sprite.classList.add('browser-pet__sprite--flip');
    } else {
      _sprite.classList.remove('browser-pet__sprite--flip');
    }

    _host.style.transition = 'left ' + durationSec + 's cubic-bezier(0.45, 0, 0.55, 1), top ' + durationSec + 's cubic-bezier(0.45, 0, 0.55, 1)';
    _host.style.left = targetX + 'px';
    _host.style.top  = targetY + 'px';

    _posX = targetX;
    _posY = targetY;

    _walkTimer = setTimeout(function () {
      _isWalking = false;
      _host.style.willChange = 'auto';
      _host.style.transition = 'none';
      _sprite.classList.remove('browser-pet__sprite--flip');
      setAnimation('idle');
      // Landing squash — add class, remove after animation
      _container.classList.add('browser-pet--landing');
      setTimeout(function () {
        if (_container) _container.classList.remove('browser-pet--landing');
      }, 400);
      _savePosition();
      _scheduleRandomWalk();
    }, durationSec * 1000);
  }

  function _cancelWalk() {
    if (_walkTimer) clearTimeout(_walkTimer);
    if (_isWalking) {
      _isWalking = false;
      _host.style.transition = 'none';
      _sprite.classList.remove('browser-pet__sprite--flip');
      var rect = _host.getBoundingClientRect();
      _posX = rect.left;
      _posY = rect.top;
      _host.style.left = _posX + 'px';
      _host.style.top  = _posY + 'px';
      setAnimation('idle');
    }
  }

  // ---------------------------------------------------------------------------
  // Cursor-look on hover
  // ---------------------------------------------------------------------------

  var _lookTimer = null;

  function _onMouseEnter() {
    // When the cursor enters the pet, briefly switch to curious + tilt toward cursor
    if (_isWalking || _dragging) return;
    clearTimeout(_lookTimer);
    setAnimation('curious');
    _lookTimer = setTimeout(function () {
      if (!_isWalking && !_dragging) setAnimation('idle');
    }, 2000);
  }

  function _onMouseLeave() {
    // L-9: immediately cancel curious on leave so the pet doesn't stay tilted
    if (_isWalking || _dragging) return;
    clearTimeout(_lookTimer);
    setAnimation('idle');
  }

  function _onContainerClick() {
    // Clicking the pet triggers an excited reaction for 1.2 s
    if (_isWalking || _dragging) return;
    clearTimeout(_lookTimer);
    setAnimation('excited');
    _lookTimer = setTimeout(function () {
      if (!_isWalking && !_dragging) setAnimation('idle');
    }, 1200);
  }

  // ---------------------------------------------------------------------------
  // Public helpers
  // ---------------------------------------------------------------------------

  function getCurrentAnimation() {
    if (!_sprite) return 'idle';
    var cls = _sprite.className;
    var m = cls.match(/browser-pet__sprite--(\w+)/);
    return m ? m[1] : 'idle';
  }

  function getCurrentPetId() {
    return _currentPetId;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------
  return {
    init:             init,
    setAnimation:     setAnimation,
    show:             show,
    hide:             hide,
    toggleVisibility: toggleVisibility,
    applyState:       applyState,
    getPosition:      getPosition,
    walkTo:           walkTo,
    getCurrentAnimation: getCurrentAnimation,
    getCurrentPetId:  getCurrentPetId,
  };

}());
