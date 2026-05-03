/**
 * constants.js — Shared constants and enums used across all modules.
 * @module constants
 */

// ---------------------------------------------------------------------------
// Mood states
// ---------------------------------------------------------------------------
const MOODS = Object.freeze({
  HAPPY:     'happy',
  SLEEPY:    'sleepy',
  EXCITED:   'excited',
  BORED:     'bored',
  CONCERNED: 'concerned',
  CURIOUS:   'curious',
});

// ---------------------------------------------------------------------------
// Animation states (maps to sprite sheet rows)
// ---------------------------------------------------------------------------
const ANIMATIONS = Object.freeze({
  IDLE:      'idle',
  WALKING:   'walking',
  SLEEPING:  'sleeping',
  EXCITED:   'excited',
  CURIOUS:   'curious',
});

// ---------------------------------------------------------------------------
// Message types (content script ↔ service worker)
// ---------------------------------------------------------------------------
const MESSAGE_TYPES = Object.freeze({
  PET_ACTION:       'PET_ACTION',
  PET_STATE_UPDATE: 'PET_STATE_UPDATE',
  PAGE_CONTEXT:     'PAGE_CONTEXT',
  USER_COMMAND:     'USER_COMMAND',
});

// ---------------------------------------------------------------------------
// Action identifiers
// ---------------------------------------------------------------------------
const ACTIONS = Object.freeze({
  UPDATE_MOOD:       'UPDATE_MOOD',
  UPDATE_POSITION:   'UPDATE_POSITION',
  GET_STATE:         'GET_STATE',
  TOGGLE_VISIBILITY: 'TOGGLE_VISIBILITY',
  RESET_PET:         'RESET_PET',
  CHANGE_PET:        'CHANGE_PET',
  ADD_XP:            'ADD_XP',
  GET_ACHIEVEMENTS:  'GET_ACHIEVEMENTS',
  SET_ONBOARDED:     'SET_ONBOARDED',
});

// ---------------------------------------------------------------------------
// Page types (for context-aware behavior)
// ---------------------------------------------------------------------------
const PAGE_TYPES = Object.freeze({
  ARTICLE:    'article',
  VIDEO:      'video',
  SOCIAL:     'social',
  DOCS:       'docs',
  SHOPPING:   'shopping',
  NEWS:       'news',
  SEARCH:     'search',
  UNKNOWN:    'unknown',
});

// ---------------------------------------------------------------------------
// Timing thresholds (ms)
// ---------------------------------------------------------------------------
const IDLE_THRESHOLD_MS        = 5 * 60 * 1000;  // 5 minutes → sleepy
const BORED_THRESHOLD_MS       = 2 * 60 * 1000;  // 2 minutes → bored
const RAPID_SCROLL_THRESHOLD   = 800;             // px/s → excited
const STORAGE_DEBOUNCE_MS      = 5000;            // max write frequency
const EVENT_DEBOUNCE_MS        = 150;             // scroll/mousemove debounce

// ---------------------------------------------------------------------------
// Pet display
// ---------------------------------------------------------------------------
const PET_SIZE_PX        = 64;
const SPRITE_FRAME_WIDTH = 64;   // px per frame
const SPRITE_FRAMES      = Object.freeze({
  idle:     4,
  walking:  4,
  sleeping: 2,
  excited:  4,
  curious:  4,
});

// ---------------------------------------------------------------------------
// Default state (used when storage is empty)
// ---------------------------------------------------------------------------
const DEFAULT_PET_STATE = Object.freeze({
  petId: 'sparky',
  name: 'Sparky',
  mood: MOODS.HAPPY,
  animation: ANIMATIONS.IDLE,
  position: { x: null, y: null },  // null = default bottom-right corner
  visible: true,
  level: 1,
  xp: 0,
  personality: 'playful',
  relationship: 'stranger',
});
